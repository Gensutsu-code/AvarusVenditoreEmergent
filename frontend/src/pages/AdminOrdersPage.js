import { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { ORDER_STATUSES as COMMON_STATUSES, getWorkspacePreferences } from '../lib/workspacePreferences';
import { Package, Search, Pencil, Trash2, Save, X, CheckCircle, XCircle, ChevronDown, ChevronLeft, ChevronRight, User, Phone, MapPin, Calendar, RefreshCw, AlertTriangle, Check, RotateCcw, Plus, GitMerge, PackageCheck, FileSpreadsheet } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { useAuth } from '../context/AuthContext';
import { toast } from 'sonner';
import AdminCardPayment from '../components/AdminCardPayment';
import { SaveAdminList } from '../components/admin/AdminSavedLists';
import { OrderConnections, orderListPosition } from '../components/admin/OrderConnections';
import { motion, AnimatePresence } from 'framer-motion';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const ORDER_STATUSES = [
  ...COMMON_STATUSES,
  {value:'partially_returned',label:'Частичный возврат',color:'bg-amber-100 text-amber-800 border-amber-200',icon:RotateCcw},
  {value:'returned',label:'Возвращён',color:'bg-slate-100 text-slate-700 border-slate-200',icon:RotateCcw},
];

const MERGEABLE_STATUSES = new Set(['pending', 'processing', 'partially_fulfilled']);

const ORDER_DOCUMENTS = [
  { path: 'invoice', label: 'Счёт', format: 'docx' },
  { path: 'return-document', label: 'Акт возврата', format: 'docx' },
  { path: 'invoice/docx', label: 'Товарная накладная', format: 'docx' },
  { path: 'invoice/pdf', label: 'Товарная накладная', format: 'pdf' },
  { path: 'receipt/docx', label: 'Чек', format: 'docx' },
  { path: 'receipt/pdf', label: 'Чек', format: 'pdf' },
];
const INVOICE_DOCUMENTS = ORDER_DOCUMENTS.filter(doc=>doc.path.startsWith('invoice'));
const PAYMENT_METHODS = { cash: 'Наличные', card: 'Карта', balance: 'С баланса', mixed: 'Смешанная', deferral: 'В отсрочку' };
const PAYMENT_STATUSES = { paid: 'Оплачен', awaiting_payment: 'Ожидает оплаты', pending: 'Ожидает оплаты', awaiting_confirmation: 'Ожидает подтверждения' };

const QUEUE_LABELS = {
  payments: 'Нет заказов, ожидающих оплаты',
  shipments: 'Нет заказов к отгрузке',
  documents: 'Нет заказов с документами',
  certificates: 'Нет заказов с сертификатами Ozon',
};

const workOperations = {paid_open: 'Оплачено, но не собрано', delivery_today: 'Доставка сегодня'};
const moscowDay = date => new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Moscow'}).format(date);
function matchesOperation(order, operation) {
  if (!operation) return true;
  if (!MERGEABLE_STATUSES.has(order.status)) return false;
  if (operation === 'paid_open') return order.payment_status === 'paid' || order.card_status === 'confirmed';
  const date = order.scheduled_delivery_at || order.delivery_date || order.scheduled_delivery_date;
  if (order.delivery_method === 'pickup' || !date) return false;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : !Number.isNaN(Date.parse(date)) && moscowDay(new Date(date));
  return day === moscowDay(new Date());
}
function queueIncludes(order, mode, operation) {
  if (!matchesOperation(order, operation)) return false;
  if (mode === 'certificates') return Number(order.ozon_certificate) > 0;
  if (mode === 'shipments') return MERGEABLE_STATUSES.has(order.status);
  if (mode !== 'payments') return true;
  if (order.status === 'cancelled') return false;
  return ['awaiting_requisites', 'awaiting_payment', 'receipt_uploaded'].includes(order.card_status)
    || ['awaiting_payment', 'awaiting_confirmation'].includes(order.payment_status);
}

// The orders API supports a single status, but has no payment/certificate filter.
// Scan its paged result before slicing a specialised queue so matches on later pages remain accessible.
async function loadQueue(params, mode, operation, signal) {
  const pageSize = 200;
  const matches = new Map();
  let managers = [];
  let page = 1;
  let total;
  do {
    const res = await axios.get(`${API}/admin/orders`, { params: { ...params, page, page_size: pageSize }, signal });
    const rows = Array.isArray(res.data) ? res.data : res.data.items || [];
    total = Array.isArray(res.data) ? rows.length : res.data.total;
    managers = res.data.managers || [];
    rows.filter(order => queueIncludes(order, mode, operation)).forEach(order => matches.set(order.id, order));
    if (!rows.length || Array.isArray(res.data)) break;
    page += 1;
  } while ((page - 1) * pageSize < total);
  return { items: [...matches.values()], managers };
}

export default function AdminOrdersPage({ mode = 'orders', orderId = '', returnId, initialStatus = 'all' }) {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const location = useLocation();
  const [params,setParams] = useSearchParams();
  const debouncedSearch = orderId || params.get('q') || params.get('search') || '';
  const [searchQuery,setSearchQuery] = useState(debouncedSearch);
  const searchTimer = useRef();
  const statusFilter = initialStatus === 'all' || ORDER_STATUSES.some(s => s.value === initialStatus) ? initialStatus : 'all';
  const managerFilter = params.get('manager') || 'all';
  const page = Math.max(1,parseInt(params.get('page'),10) || 1);
  const operation = mode==='orders' && Object.hasOwn(workOperations,params.get('operation')) ? params.get('operation') : '';
  const back = useRef(orderListPosition(location.state?.restoreOrderList || location.key));
  function changeFilters(changes) {
    clearTimeout(searchTimer.current);
    const next = new URLSearchParams(params);
    next.set('sub',mode);
    for (const [key,value] of Object.entries(changes)) {
      if (value===undefined || value==='') next.delete(key); else next.set(key,value);
    }
    if (!Object.hasOwn(changes,'page')) next.delete('page');
    setParams(next,{replace:true});
  }
  function searchChanged(value) {
    setSearchQuery(value);
    clearTimeout(searchTimer.current);
    searchTimer.current=setTimeout(()=>changeFilters({q:value.trim(),search:'',orderId:'',order:''}),350);
  }
  useEffect(()=>{setSearchQuery(debouncedSearch);},[debouncedSearch]);
  useEffect(()=>()=>clearTimeout(searchTimer.current),[]);
  const [pageSize] = useState(() => Number(getWorkspacePreferences('orders').pageSize));
  const [total, setTotal] = useState(0);
  const [error, setError] = useState(false);
  const scopedQueue = !orderId && (Boolean(operation) || ['shipments', 'payments', 'certificates'].includes(mode));
  const [managersList, setManagersList] = useState([]);
  const [expandedOrders, setExpandedOrders] = useState(()=>back.current ? {[back.current.id]:true} : {});
  const requestedOrder = useRef(orderId);
  const requestPage = scopedQueue ? 1 : page;
  const [editingOrderId, setEditingOrderId] = useState(null);
  const [editData, setEditData] = useState({});
  const [productSearch, setProductSearch] = useState('');
  const [productResults, setProductResults] = useState([]);
  const [searchingProducts, setSearchingProducts] = useState(false);
  // Selection + merge state
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [merging, setMerging] = useState(false);
  // Partial fulfillment state
  const [fulfillModal, setFulfillModal] = useState(null); // { order, draft: [{product_id, name, quantity, quantity_fulfilled, price}] }
  const [fulfilling, setFulfilling] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate('/login');
      return;
    }
    if (user.role !== 'admin') {
      navigate('/');
      return;
    }
  }, [user, authLoading, navigate]);

  // Guards against an older, slower request's response overwriting a newer one.
  const requestSeqRef = useRef(0);

  const abortRef = useRef(null);
  const fetchOrders = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const params = {};
      if (debouncedSearch) params.search = debouncedSearch;
      if (statusFilter !== 'all') params.status = statusFilter;
      if (managerFilter !== 'all') params.manager_id = managerFilter;
      let data;
      if (scopedQueue) {
        data = await loadQueue(params, mode, operation, controller.signal);
      } else {
        const res = await axios.get(`${API}/admin/orders`, { params: { ...params, page: requestPage, page_size: pageSize }, signal: controller.signal });
        data = Array.isArray(res.data) ? { items: res.data, total: res.data.length } : res.data;
      }
      if (seq !== requestSeqRef.current || controller.signal.aborted) return;
      const items = orderId ? (data.items || []).filter(row=>row.id===orderId || row.order_number===orderId) : data.items || [];
      setOrders(items);
      if (requestedOrder.current && items.length === 1 && (items[0].id===requestedOrder.current || items[0].order_number===requestedOrder.current)) {
        setExpandedOrders({ [items[0].id]: true });
        requestedOrder.current = '';
      }
      setTotal(orderId ? items.length : scopedQueue ? data.items.length : data.total || 0);
      setManagersList(data.managers || []);
      setError(false);
    } catch (err) {
      if (!controller.signal.aborted && seq === requestSeqRef.current) setError(true);
    } finally {
      if (!controller.signal.aborted && seq === requestSeqRef.current) setLoading(false);
    }
  }, [requestPage, debouncedSearch, statusFilter, managerFilter, mode, scopedQueue, pageSize, operation, orderId]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Keep the latest fetchOrders in a ref so the 10s poll always uses fresh filters/page
  // without re-creating the interval on every filter change.
  const fetchOrdersRef = useRef(fetchOrders);
  useEffect(() => { fetchOrdersRef.current = fetchOrders; }, [fetchOrders]);

  useEffect(() => {
    if (!user || user.role !== 'admin') return;
    fetchOrders();
  }, [user, fetchOrders]);

  useEffect(() => {
    if (!user || user.role !== 'admin') return;
    const interval = setInterval(() => { if (!document.hidden) fetchOrdersRef.current(); }, scopedQueue ? 60000 : 10000);
    return () => clearInterval(interval);
  }, [user, scopedQueue]);

  const formatPrice = (price) => new Intl.NumberFormat('ru-RU').format(price);
  const formatDate = (dateStr) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString('ru-RU', { 
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  };

  const getStatusInfo = (status) => ORDER_STATUSES.find(s => s.value === status) || ORDER_STATUSES[0];

  const handleStatusChange = async (orderId, newStatus, details = {}) => {
    try {
      await axios.put(`${API}/admin/orders/${orderId}`, { status: newStatus, ...details });
      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, status: newStatus } : o));
      fetchOrders(); // refresh counts/revenue/total now that a status actually changed
      toast.success('Статус обновлён');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Ошибка обновления статуса');
    }
  };

  const toggleOzonCertificate = async (order) => {
    const next = !order.ozon_certificate_issued;
    try {
      await axios.patch(`${API}/admin/orders/${order.id}/ozon-certificate`, { issued: next });
      setOrders(prev => prev.map(o => o.id === order.id ? { ...o, ozon_certificate_issued: next } : o));
      toast.success(next ? 'Сертификат Ozon отмечен как выданный' : 'Отметка о выдаче снята');
    } catch (err) {
      toast.error('Не удалось обновить статус сертификата');
    }
  };

  const downloadOrderDocument = async (id, doc) => {
    try {
      const selectedReturn = doc.path === 'return-document' && id === orderId && returnId;
      const res = await axios.get(`${API}/admin/orders/${encodeURIComponent(id)}/${doc.path}`, {
        responseType: 'blob',
        params: selectedReturn ? { return_id: selectedReturn } : undefined,
      });
      if (!(res.data instanceof Blob) || !res.data.size) {
        toast.error('Не удалось получить документ');
        return;
      }
      const url = URL.createObjectURL(res.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${doc.label}_${(selectedReturn || id).slice(0, 8)}.${doc.format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Не удалось скачать документ');
    }
  };

  const handleDeleteOrder = async (orderId) => {
    if (!window.confirm('Удалить заказ? Это действие нельзя отменить.')) return;
    try {
      await axios.delete(`${API}/admin/orders/${orderId}`);
      setOrders(prev => prev.filter(o => o.id !== orderId));
      fetchOrders(); // refresh counts/total/page now that an order is actually gone
      toast.success('Заказ удалён');
    } catch (err) {
      toast.error('Ошибка удаления');
    }
  };

  const handleRollbackStatus = async (orderId) => {
    try {
      const res = await axios.put(`${API}/admin/orders/${orderId}/rollback-status`);
      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, status: res.data.status, previous_status: res.data.previous_status } : o));
      toast.success(`Статус откачен на: ${ORDER_STATUSES.find(s => s.value === res.data.status)?.label || res.data.status}`);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Нет предыдущего статуса для отката');
    }
  };

  const startEditing = (order) => {
    setEditingOrderId(order.id);
    setEditData({
      full_name: order.full_name || '',
      phone: order.phone || '',
      address: order.address || '',
      comment: order.comment || '',
      status: order.status,
      created_at: order.created_at || '',
      items: order.items?.map(item => ({ ...item })) || []
    });
    setExpandedOrders(prev => ({ ...prev, [order.id]: true }));
  };

  const cancelEditing = () => {
    setEditingOrderId(null);
    setEditData({});
  };

  const handleSaveOrder = async (orderId) => {
    try {
      const res = await axios.put(`${API}/admin/orders/${orderId}`, {
        full_name: editData.full_name,
        address: editData.address,
        phone: editData.phone,
        comment: editData.comment,
        items: editData.items,
        created_at: editData.created_at
      });
      setOrders(prev => prev.map(o => o.id === orderId ? res.data : o));
      setEditingOrderId(null);
      setEditData({});
      toast.success('Заказ сохранён');
    } catch (err) {
      toast.error('Ошибка сохранения');
    }
  };

  const handleUpdateItem = (index, field, value) => {
    const newItems = [...editData.items];
    newItems[index] = { ...newItems[index], [field]: field === 'price' || field === 'quantity' ? Number(value) : value };
    setEditData({ ...editData, items: newItems });
  };

  const handleRemoveItem = (index) => {
    const newItems = editData.items.filter((_, i) => i !== index);
    setEditData({ ...editData, items: newItems });
  };

  const handleSearchProducts = async (query) => {
    setProductSearch(query);
    if (query.length < 2) { setProductResults([]); return; }
    setSearchingProducts(true);
    try {
      const res = await axios.get(`${API}/products?search=${encodeURIComponent(query)}&limit=5`);
      const products = res.data.products || res.data || [];
      setProductResults(products);
    } catch { setProductResults([]); }
    setSearchingProducts(false);
  };

  const handleAddProduct = (product) => {
    const newItem = {
      product_id: product.id,
      name: product.name,
      article: product.article || '',
      price: product.price,
      quantity: 1,
      image_url: product.image_url || ''
    };
    setEditData({ ...editData, items: [...editData.items, newItem] });
    setProductSearch('');
    setProductResults([]);
    toast.success(`${product.name} добавлен`);
  };

  const calculateTotal = (items) => items.reduce((sum, item) => sum + (item.price * item.quantity), 0);

  // ─── Selection + Merge ────────────────────────────────────────────────────
  const toggleSelect = (orderId, e) => {
    if (e) e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  // Selected orders that are mergeable + share the same user
  const selectedOrders = orders.filter((o) => selectedIds.has(o.id));
  const selectedUserIds = new Set(selectedOrders.map((o) => o.user_id));
  const allMergeable = selectedOrders.every((o) => MERGEABLE_STATUSES.has(o.status));
  const sameUser = selectedUserIds.size === 1;
  const canMerge = selectedOrders.length >= 2 && sameUser && allMergeable;

  const handleMerge = async () => {
    if (!canMerge || merging) return;
    if (!window.confirm(`Объединить ${selectedOrders.length} заказов в один? Исходные заказы будут удалены.`)) return;
    setMerging(true);
    try {
      const res = await axios.post(`${API}/admin/orders/merge`, {
        order_ids: Array.from(selectedIds),
      });
      toast.success(`Заказы объединены → #${res.data.order.id.slice(0, 8)}`);
      clearSelection();
      await fetchOrders();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Не удалось объединить заказы');
    } finally {
      setMerging(false);
    }
  };

  // ─── Partial Fulfillment ──────────────────────────────────────────────────
  const openFulfillModal = (order) => {
    const draft = (order.items || []).map((it) => ({
      product_id: it.product_id,
      name: it.name,
      article: it.article,
      image_url: it.image_url,
      price: Number(it.price) || 0,
      quantity: Number(it.quantity) || 0,
      quantity_fulfilled: Number(it.quantity_fulfilled) || 0,
    }));
    setFulfillModal({ order, draft });
  };

  const updateFulfillQty = (idx, value) => {
    const v = Math.max(0, Math.min(Number(value) || 0, fulfillModal.draft[idx].quantity));
    setFulfillModal((prev) => {
      if (!prev) return prev;
      const next = prev.draft.slice();
      next[idx] = { ...next[idx], quantity_fulfilled: v };
      return { ...prev, draft: next };
    });
  };

  const fulfillAllItems = () => {
    setFulfillModal((prev) => {
      if (!prev) return prev;
      return { ...prev, draft: prev.draft.map((it) => ({ ...it, quantity_fulfilled: it.quantity })) };
    });
  };

  const fulfilledTotal = fulfillModal
    ? fulfillModal.draft.reduce((s, it) => s + it.price * it.quantity_fulfilled, 0)
    : 0;
  const orderTotal = fulfillModal
    ? fulfillModal.draft.reduce((s, it) => s + it.price * it.quantity, 0)
    : 0;

  const handleFulfill = async () => {
    if (!fulfillModal || fulfilling) return;
    setFulfilling(true);
    try {
      const payload = {
        items: fulfillModal.draft.map((it) => ({
          product_id: it.product_id,
          quantity_fulfilled: it.quantity_fulfilled,
        })),
      };
      const res = await axios.patch(
        `${API}/admin/orders/${fulfillModal.order.id}/fulfill`,
        payload
      );
      toast.success(
        res.data.status === 'completed'
          ? 'Заказ полностью выполнен'
          : `Частичная отгрузка сохранена (${formatPrice(res.data.fulfilled_total)} ₽)`
      );
      if (res.data.refunded > 0) toast.info(`Клиенту возвращено на баланс ${formatPrice(res.data.refunded)} ₽, неотгруженный товар вернулся на склад`);
      if (res.data.refunded < 0) toast.info(`С баланса клиента списано ${formatPrice(-res.data.refunded)} ₽ за догрузку`);
      setFulfillModal(null);
      await fetchOrders();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Не удалось сохранить отгрузку');
    } finally {
      setFulfilling(false);
    }
  };

  const toggleExpand = (orderId) => {
    if (editingOrderId === orderId) return;
    setExpandedOrders(prev => ({ ...prev, [orderId]: !prev[orderId] }));
  };

  // Filtering/search now happens server-side (see fetchOrders) — `orders` is already just
  // the current, filtered page.
  const filteredOrders = scopedQueue ? orders.slice((page - 1) * pageSize, page * pageSize) : orders;
  const orderManagers = managersList.map((m) => [m.id, m.name]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  useEffect(()=>{
    if (loading || !back.current) return;
    const position=back.current;
    const frame=requestAnimationFrame(()=>window.scrollTo(0,position.y));
    const timer=setTimeout(()=>{window.scrollTo(0,position.y);back.current=null;},350);
    return ()=>{cancelAnimationFrame(frame);clearTimeout(timer);};
  },[loading]);
  const preset = new URLSearchParams({sub:mode});
  if (searchQuery.trim()) preset.set('q',searchQuery.trim());
  if (mode==='orders' || statusFilter!=='all') preset.set('status',statusFilter);
  if (managerFilter!=='all') preset.set('manager',managerFilter);
  if (operation) preset.set('operation',operation);


  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-teal-50/30 to-emerald-50/20 flex items-center justify-center">
        <motion.div className="flex flex-col items-center gap-3" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}>
          <div className="w-10 h-10 border-3 border-teal-500 border-t-transparent rounded-full animate-spin" />
          <span className="text-slate-500">Загрузка заказов...</span>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="w-full" data-testid="admin-orders-page">
      <div className="w-full">
        {/* Filters */}
        <motion.div className="bg-white/80 backdrop-blur-sm rounded-2xl border border-slate-200/50 shadow-sm mb-6" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
          <div className="p-4 flex flex-wrap items-center gap-3">
            <div className="relative min-w-[min(100%,15rem)] flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <Input placeholder="Поиск по номеру, имени, телефону..." value={searchQuery} onChange={(e) => searchChanged(e.target.value)} className="pl-10 rounded-xl border-slate-200 focus:border-teal-400" />
            </div>
            <select value={managerFilter} onChange={(e) => { changeFilters({manager:e.target.value==='all'?'':e.target.value,q:searchQuery.trim()}); }} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:outline-none focus:border-teal-400" data-testid="orders-manager-filter">
              <option value="all">Все менеджеры</option>
              <option value="none">Без менеджера</option>
              {orderManagers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
            {mode === 'orders' && <div className="flex gap-2 flex-wrap">
              <Button variant={statusFilter === 'all' ? 'default' : 'outline'} size="sm" onClick={() => { changeFilters({status:'all',q:searchQuery.trim()}); }} className={`rounded-xl ${statusFilter === 'all' ? 'bg-gradient-to-r from-teal-500 to-emerald-500 border-0' : 'border-slate-200'}`}>
                Все
              </Button>
              {ORDER_STATUSES.map(status => (
                <Button key={status.value} variant={statusFilter === status.value ? 'default' : 'outline'} size="sm" onClick={() => { changeFilters({status:status.value,q:searchQuery.trim()}); }} className={`rounded-xl ${statusFilter === status.value ? status.color : 'border-slate-200'}`}>
                  {status.label}
                </Button>
              ))}
            </div>}
            <Button size="sm" variant="outline" onClick={fetchOrders} aria-label="Обновить список" title="Обновить список"><RefreshCw className="h-4 w-4" /></Button>
          </div>
          {!orderId && <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-4 py-3">
            {mode==='orders' && <label className="flex flex-wrap items-center gap-2 text-sm text-slate-600">Рабочий фильтр
              <select value={operation} onChange={e=>changeFilters({operation:e.target.value,q:searchQuery.trim()})} className="rounded-lg border border-slate-200 px-3 py-2 text-slate-800">
                <option value="">Все заказы</option>
                {Object.entries(workOperations).map(([key,label])=><option key={key} value={key}>{label}</option>)}
              </select></label>}
            <SaveAdminList href={'/admin/orders?'+preset} suggestedName={workOperations[operation] || ''}/>
          </div>}
        </motion.div>

        {/* Orders List */}
        <div className="space-y-4">
          <AnimatePresence>
            {error ? (
              <p role="alert" className="rounded-xl border bg-white p-6 text-slate-700">Не удалось загрузить заказы. <button className="underline" onClick={fetchOrders}>Повторить</button></p>
            ) : filteredOrders.length === 0 ? (
              <motion.div className="bg-white/80 backdrop-blur-sm rounded-2xl border border-slate-200/50 p-12 text-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto mb-4">
                  <Package className="w-8 h-8 text-slate-400" />
                </div>
                <p className="text-slate-500">{QUEUE_LABELS[mode] || 'Заказы не найдены'}</p>
              </motion.div>
            ) : (
              filteredOrders.map((order, index) => {
                const statusInfo = getStatusInfo(order.status);
                const StatusIcon = statusInfo.icon;
                const isExpanded = expandedOrders[order.id];
                const isEditing = editingOrderId === order.id;
                const currentItems = isEditing ? editData.items : order.items;
                const currentTotal = isEditing ? calculateTotal(editData.items) : order.total;
                
                if (mode !== 'orders') {
                  return (
                    <section key={order.id} className="rounded-xl border border-slate-200 bg-white p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <Link className="font-semibold text-teal-800 hover:underline" to={`/admin/orders?sub=orders&orderId=${encodeURIComponent(order.id)}`}>Заказ #{order.order_number || order.id.slice(0, 8)}</Link>
                          <p className="text-sm text-slate-600">{order.full_name || order.customer_name} · {formatDate(order.created_at)}</p>
                        </div>
                        <span className="font-semibold">{formatPrice(currentTotal)} ₽</span>
                      </div>
                      {mode === 'payments' && <div className="mt-3">
                        <AdminCardPayment order={order} onUpdate={fetchOrders} />
                        {!order.card_status && <p className="text-sm text-slate-600">{PAYMENT_METHODS[order.payment_method] || 'Способ оплаты не указан'} · {PAYMENT_STATUSES[order.payment_status] || 'Статус оплаты не указан'}</p>}
                      </div>}
                      {mode === 'shipments' && <Button className="mt-3" size="sm" onClick={() => openFulfillModal(order)}><PackageCheck className="mr-2 h-4 w-4" />Отгрузить</Button>}
                      {mode === 'documents' && <div className="mt-3 flex flex-wrap gap-2">
                        {(params.get('kind')==='invoice' ? INVOICE_DOCUMENTS : ORDER_DOCUMENTS).map(doc => (
                          <Button key={doc.path} variant="outline" size="sm" onClick={() => downloadOrderDocument(order.id, doc)}>
                            {doc.label} · {doc.format === 'docx' ? 'Word' : 'PDF'}
                          </Button>
                        ))}
                      </div>}
                      {mode === 'certificates' && <Button className="mt-3" variant="outline" size="sm" onClick={() => toggleOzonCertificate(order)}>
                        {order.ozon_certificate_issued ? 'Снять отметку о выдаче' : 'Отметить сертификат выданным'} · {formatPrice(order.ozon_certificate)} ₽
                      </Button>}
                    </section>
                  );
                }
                return (
                  <motion.div 
                    key={order.id} 
                    className={`bg-white/80 backdrop-blur-sm rounded-2xl border shadow-sm overflow-hidden transition-shadow ${isEditing ? 'border-teal-400 shadow-lg shadow-teal-500/10' : selectedIds.has(order.id) ? 'border-teal-500 ring-2 ring-teal-300/60 shadow-md' : 'border-slate-200/50 hover:shadow-md'}`}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, delay: index * 0.05 }}
                  >
                    {/* Order Header */}
                    <div className={`p-4 cursor-pointer transition-colors ${isEditing ? 'bg-teal-50/50' : 'hover:bg-slate-50/50'}`} onClick={() => toggleExpand(order.id)}>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-4">
                          {/* Selection checkbox — only for mergeable statuses */}
                          {MERGEABLE_STATUSES.has(order.status) && !isEditing && (
                            <button
                              type="button"
                              onClick={(e) => toggleSelect(order.id, e)}
                              className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-all flex-shrink-0 ${selectedIds.has(order.id) ? 'bg-teal-500 border-teal-500' : 'bg-white border-slate-300 hover:border-teal-400'}`}
                              data-testid={`select-order-${order.id}`}
                              aria-label="Выбрать для объединения"
                              title="Выбрать для объединения"
                            >
                              {selectedIds.has(order.id) && <Check className="w-3.5 h-3.5 text-white" strokeWidth={3} />}
                            </button>
                          )}
                          <div className={`w-11 h-11 rounded-xl flex items-center justify-center border ${statusInfo.color}`}>
                            <StatusIcon className="w-5 h-5" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-slate-800">#{order.order_number || order.id?.slice(0, 8)}</span>
                              <span className={`px-2.5 py-1 rounded-lg text-xs font-medium border ${statusInfo.color}`}>{statusInfo.label}</span>
                              {order.awaiting_confirmation && (
                                <span className="px-2.5 py-1 rounded-lg text-xs font-medium bg-orange-100 text-orange-700 border border-orange-200 flex items-center gap-1">
                                  <AlertTriangle className="w-3 h-3" /> Ожидает подтверждения
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-3 text-sm text-slate-500 mt-1">
                              <span className="flex items-center gap-1"><User className="w-3.5 h-3.5" />{order.customer_name || order.full_name}{order.customer_email ? ` (${order.customer_email})` : ''}</span>
                              <span className="flex items-center gap-1"><Calendar className="w-3.5 h-3.5" />{formatDate(order.created_at)}</span>
                              {order.manager_name && <span className="px-2 py-0.5 rounded-full bg-slate-900 text-white text-[11px] font-semibold" data-testid={`order-manager-${order.id}`}>Менеджер: {order.manager_name}</span>}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-4">
                          <div className="text-right">
                            <p className="font-bold text-lg text-slate-800">{formatPrice(currentTotal)} ₽</p>
                            <p className="text-xs text-slate-400">{currentItems?.length || 0} товаров</p>
                          </div>
                          <motion.div animate={{ rotate: isExpanded ? 180 : 0 }} transition={{ duration: 0.2 }}>
                            <ChevronDown className="w-5 h-5 text-slate-400" />
                          </motion.div>
                        </div>
                      </div>
                    </div>

                    {/* Expanded Content */}
                    <AnimatePresence>
                      {isExpanded && (
                        <motion.div 
                          className="border-t border-slate-200/50"
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.3 }}
                        >
                          <OrderConnections order={order}/>
                          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-3" data-testid={`order-documents-${order.id}`}>
                            <span className="mr-1 text-sm font-semibold text-slate-800">Документы:</span>
                            {ORDER_DOCUMENTS.filter(doc => doc.path !== 'return-document' || (order.items || []).some(i => i.returned_quantity > 0)).map(doc => (
                              <Button key={doc.path} variant="outline" size="sm" onClick={() => downloadOrderDocument(order.id, doc)}
                                className="rounded-xl border-teal-200 text-teal-700 hover:bg-teal-50" data-testid={`download-${doc.path.replace('/', '-')}-${order.id}`}>
                                <FileSpreadsheet className="mr-1 h-4 w-4" />{doc.label} ({doc.format === 'docx' ? 'Word' : 'PDF'})
                              </Button>
                            ))}
                          </div>
                          {/* Customer Info */}
                          <div className="p-4 bg-gradient-to-r from-slate-50 to-teal-50/30">
                            {isEditing ? (
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div>
                                  <label className="text-xs font-bold uppercase text-teal-600 mb-1 block">Получатель</label>
                                  <Input value={editData.full_name} onChange={(e) => setEditData({...editData, full_name: e.target.value})} className="rounded-lg border-slate-200" />
                                </div>
                                <div>
                                  <label className="text-xs font-bold uppercase text-teal-600 mb-1 block">Телефон</label>
                                  <Input value={editData.phone} onChange={(e) => setEditData({...editData, phone: e.target.value})} className="rounded-lg border-slate-200" />
                                </div>
                                <div>
                                  <label className="text-xs font-bold uppercase text-teal-600 mb-1 block">Адрес</label>
                                  <Input value={editData.address} onChange={(e) => setEditData({...editData, address: e.target.value})} className="rounded-lg border-slate-200" />
                                </div>
                                <div>
                                  <label className="text-xs font-bold uppercase text-teal-600 mb-1 block">Дата и время заказа</label>
                                  <Input 
                                    type="datetime-local" 
                                    value={editData.created_at ? editData.created_at.slice(0, 16) : ''} 
                                    onChange={(e) => setEditData({...editData, created_at: e.target.value ? e.target.value + ':00' : editData.created_at})} 
                                    className="rounded-lg border-slate-200"
                                    data-testid="order-date-input"
                                  />
                                </div>
                                <label className="text-sm text-slate-700 md:col-span-3">
                                  Комментарий к заказу
                                  <Input value={editData.comment} onChange={e => setEditData({ ...editData, comment: e.target.value })} />
                                </label>
                              </div>
                            ) : (
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div className="flex items-center gap-2">
                                  <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center"><User className="w-4 h-4 text-teal-500" /></div>
                                  <span className="text-sm text-slate-700">{order.full_name || order.customer_name}</span>
                                </div>
                                {order.phone && <div className="flex items-center gap-2">
                                  <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center"><Phone className="w-4 h-4 text-teal-500" /></div>
                                  <span className="text-sm text-slate-700">{order.phone}</span>
                                </div>}
                                {order.address && <div className="flex items-center gap-2">
                                  <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center"><MapPin className="w-4 h-4 text-teal-500" /></div>
                                  <span className="text-sm truncate max-w-xs text-slate-700">{order.address}</span>
                                </div>}
                                {order.comment && <p className="text-sm text-slate-700 md:col-span-3">Комментарий: {order.comment}</p>}
                                {(order.payment_method || order.payment_status) && <p className="text-sm text-slate-700 md:col-span-3">
                                  Оплата: {[PAYMENT_METHODS[order.payment_method] || 'не указан', PAYMENT_STATUSES[order.payment_status]].filter(Boolean).join(' · ')}
                                </p>}
                              </div>
                            )}
                          </div>

                          {/* Items */}
                          <div className="p-4">
                            <p className="text-xs font-bold uppercase text-teal-600 mb-3">Товары</p>
                            <div className="space-y-2">
                              {currentItems?.map((item, idx) => (
                                <div key={idx} className={`flex items-center justify-between py-3 border-b border-slate-100 last:border-0 ${isEditing ? 'bg-slate-50 rounded-lg px-3 -mx-3' : ''}`}>
                                  <div className="flex items-center gap-3">
                                    {item.image_url && (
                                      <img src={item.image_url} alt="" className="w-12 h-12 object-cover rounded-lg border border-slate-200" />
                                    )}
                                    <div>
                                      <p className="font-medium text-sm text-slate-800">{item.name}</p>
                                      <p className="text-xs text-slate-400">{[item.manufacturer, item.article].filter(Boolean).join(' · ')}</p>
                                    </div>
                                  </div>
                                  {isEditing ? (
                                    <div className="flex items-center gap-3">
                                      <div>
                                        <label className="text-xs text-slate-500">Цена</label>
                                        <Input type="number" value={item.price} onChange={(e) => handleUpdateItem(idx, 'price', e.target.value)} className="w-24 h-8 text-sm rounded-lg" min={0} />
                                      </div>
                                      <div>
                                        <label className="text-xs text-slate-500">Кол-во</label>
                                        <Input type="number" value={item.quantity} onChange={(e) => handleUpdateItem(idx, 'quantity', e.target.value)} className="w-20 h-8 text-sm rounded-lg" min={1} />
                                      </div>
                                      <div>
                                        <label className="text-xs text-slate-500">Сумма</label>
                                        <p className="h-8 flex items-center text-sm font-bold text-teal-600">{formatPrice(item.price * item.quantity)} ₽</p>
                                      </div>
                                      <button
                                        onClick={() => handleRemoveItem(idx)}
                                        className="mt-4 p-1.5 rounded-lg text-red-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                                        title="Удалить товар"
                                        data-testid={`remove-item-${idx}`}
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="text-right">
                                      <p className="font-medium text-slate-700">{formatPrice(item.price)} ₽ × {item.quantity}</p>
                                      <p className="text-sm font-bold text-teal-600">{formatPrice(item.total ?? item.price * item.quantity)} ₽</p>
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>

                            {/* Add Product (only when editing) */}
                            {isEditing && (
                              <div className="mt-3 border-2 border-dashed border-teal-200 rounded-xl p-3" data-testid="add-product-section">
                                <label className="text-xs font-bold uppercase text-teal-600 mb-2 block">Добавить товар</label>
                                <div className="relative">
                                  <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                                  <Input
                                    value={productSearch}
                                    onChange={(e) => handleSearchProducts(e.target.value)}
                                    placeholder="Поиск по названию или артикулу..."
                                    className="pl-9 rounded-lg border-slate-200"
                                    data-testid="add-product-search"
                                  />
                                  {productResults.length > 0 && (
                                    <div className="absolute z-20 top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-48 overflow-y-auto">
                                      {productResults.map(p => (
                                        <button
                                          key={p.id}
                                          onClick={() => handleAddProduct(p)}
                                          className="w-full flex items-center gap-3 px-3 py-2 hover:bg-teal-50 transition-colors text-left"
                                          data-testid={`add-product-${p.id}`}
                                        >
                                          {p.image_url ? (
                                            <img src={p.image_url} alt="" className="w-8 h-8 rounded object-cover" />
                                          ) : (
                                            <div className="w-8 h-8 rounded bg-slate-100 flex items-center justify-center"><Package className="w-4 h-4 text-slate-400" /></div>
                                          )}
                                          <div className="flex-1 min-w-0">
                                            <p className="text-sm font-medium text-slate-800 truncate">{p.name}</p>
                                            <p className="text-xs text-slate-400">{p.article} — {formatPrice(p.price)} ₽</p>
                                          </div>
                                          <Plus className="w-4 h-4 text-teal-500 flex-shrink-0" />
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                  {searchingProducts && <p className="text-xs text-slate-400 mt-1">Поиск...</p>}
                                </div>
                              </div>
                            )}
                            
                            {/* Total */}
                            <div className="mt-4 p-3 bg-gradient-to-r from-teal-50 to-emerald-50 rounded-xl border border-teal-200">
                              <div className="flex justify-between items-center">
                                <span className="font-bold text-teal-700">Итого:</span>
                                <span className="text-xl font-bold text-teal-700">{formatPrice(currentTotal)} ₽</span>
                              </div>
                            </div>
                          </div>

                          {/* Actions */}
                          <div className="p-4 bg-gradient-to-r from-slate-50 to-teal-50/30 border-t border-slate-200/50">
                            {isEditing ? (
                              <div className="flex items-center justify-end gap-2">
                                <Button variant="outline" size="sm" onClick={cancelEditing} className="rounded-xl border-slate-200">
                                  <X className="w-4 h-4 mr-1" /> Отмена
                                </Button>
                                <Button size="sm" onClick={() => handleSaveOrder(order.id)} className="rounded-xl bg-gradient-to-r from-teal-500 to-emerald-500">
                                  <Save className="w-4 h-4 mr-1" /> Сохранить
                                </Button>
                              </div>
                            ) : (
                              <>

                              <div className="flex items-center justify-between">
                                <div className="flex flex-wrap items-center gap-2" data-testid={`order-status-actions-${order.id}`}>
                                  {order.status === 'pending' && (
                                    <Button size="sm" onClick={() => handleStatusChange(order.id, 'processing')} className="rounded-xl bg-blue-500 hover:bg-blue-600 text-white" data-testid={`accept-order-${order.id}`}>
                                      <Check className="w-4 h-4 mr-1" /> Принять
                                    </Button>
                                  )}
                                  {order.status === 'processing' && (
                                    <Button size="sm" onClick={() => handleStatusChange(order.id, 'completed')} className="rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white" data-testid={`complete-order-${order.id}`}>
                                      <CheckCircle className="w-4 h-4 mr-1" /> Выполнен
                                    </Button>
                                  )}
                                  {(order.status !== 'cancelled' && order.status !== 'completed') && (
                                    <Button variant="outline" size="sm" onClick={() => handleStatusChange(order.id, 'cancelled')} className="rounded-xl text-rose-500 border-rose-200 hover:bg-rose-50" data-testid={`cancel-order-${order.id}`}>
                                      <XCircle className="w-4 h-4 mr-1" /> Отменить
                                    </Button>
                                  )}
                                </div>
                                <div className="flex items-center gap-2">
                                  {['completed', 'processing'].includes(order.status) && (
                                    <Button variant="outline" size="sm" onClick={() => handleRollbackStatus(order.id)} className="rounded-xl text-amber-500 border-amber-200 hover:bg-amber-50" data-testid={`rollback-order-${order.id}`} title="Откатить статус">
                                      <RotateCcw className="w-4 h-4 mr-1" /> Откатить
                                    </Button>
                                  )}
                                  {order.status !== 'cancelled' && order.status !== 'completed' && (
                                    <Button variant="outline" size="sm" onClick={() => startEditing(order)} className="rounded-xl border-teal-200 text-teal-600 hover:bg-teal-50">
                                      <Pencil className="w-4 h-4 mr-1" /> Редактировать
                                    </Button>
                                  )}
                                  <Button variant="outline" size="sm" className="rounded-xl text-rose-500 border-rose-200 hover:bg-rose-50" onClick={() => handleDeleteOrder(order.id)} data-testid={`delete-order-${order.id}`}>
                                    <Trash2 className="w-4 h-4" />
                                  </Button>
                                </div>
                              </div>
                              </>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                );
              })
            )}
          </AnimatePresence>
        </div>

        {/* Pagination */}
        {total > pageSize && (
          <div className="flex items-center justify-center gap-3 mt-6" data-testid="orders-pagination">
            <Button
              variant="outline" size="sm" disabled={page <= 1}
              onClick={() => changeFilters({page:Math.max(1,page-1)})}
              className="rounded-xl border-slate-200"
              data-testid="orders-page-prev"
            >
              <ChevronLeft className="w-4 h-4 mr-1" /> Назад
            </Button>
            <span className="text-sm text-slate-500" data-testid="orders-page-info">
              Стр. {page} из {totalPages}
            </span>
            <Button
              variant="outline" size="sm" disabled={page >= totalPages}
              onClick={() => changeFilters({page:Math.min(totalPages,page+1)})}
              className="rounded-xl border-slate-200"
              data-testid="orders-page-next"
            >
              Далее <ChevronRight className="w-4 h-4 ml-1" />
            </Button>
          </div>
        )}
      </div>

      {/* ───── Sticky bar: Merge selected orders ───── */}
      <AnimatePresence>
        {selectedIds.size > 0 && (
          <motion.div
            key="merge-bar"
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 w-[min(640px,calc(100vw-2rem))]"
            data-testid="merge-bar"
          >
            <div className="bg-white border border-teal-200 rounded-2xl shadow-2xl shadow-teal-500/20 px-5 py-3 flex items-center gap-4">
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-500/10 flex items-center justify-center flex-shrink-0">
                  <GitMerge className="w-5 h-5 text-teal-600" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-800 truncate">
                    Выбрано: {selectedIds.size}
                  </p>
                  <p className="text-xs truncate">
                    {!sameUser ? (
                      <span className="text-rose-500">Заказы разных клиентов — объединение недоступно</span>
                    ) : !allMergeable ? (
                      <span className="text-rose-500">Есть завершённые/отменённые — объединение недоступно</span>
                    ) : selectedIds.size < 2 ? (
                      <span className="text-slate-400">Выберите минимум 2 заказа одного клиента</span>
                    ) : (
                      <span className="text-slate-500">
                        Клиент: {selectedOrders[0]?.customer_name || selectedOrders[0]?.full_name || '—'}
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={clearSelection}
                className="rounded-xl border-slate-200 flex-shrink-0"
                data-testid="merge-clear-btn"
              >
                Сбросить
              </Button>
              <Button
                size="sm"
                onClick={handleMerge}
                disabled={!canMerge || merging}
                className="rounded-xl bg-gradient-to-r from-teal-500 to-emerald-500 hover:from-teal-600 hover:to-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed flex-shrink-0"
                data-testid="merge-orders-btn"
              >
                <GitMerge className="w-4 h-4 mr-1.5" />
                {merging ? 'Объединение…' : 'Объединить'}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ───── Fulfill Modal ───── */}
      <AnimatePresence>
        {fulfillModal && (
          <motion.div
            key="fulfill-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => !fulfilling && setFulfillModal(null)}
            data-testid="fulfill-modal"
          >
            <motion.div
              initial={{ y: 30, opacity: 0, scale: 0.96 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 30, opacity: 0, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 280, damping: 26 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden border border-slate-200"
            >
              {/* Header */}
              <div className="px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-violet-50 to-fuchsia-50 flex items-center justify-between flex-shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-violet-500/10 flex items-center justify-center">
                    <PackageCheck className="w-5 h-5 text-violet-600" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-800">Отгрузка заказа</h3>
                    <p className="text-xs text-slate-500">
                      #{fulfillModal.order.id.slice(0, 8)} • {fulfillModal.order.full_name}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => !fulfilling && setFulfillModal(null)}
                  className="p-2 rounded-lg hover:bg-white/60 text-slate-400 hover:text-slate-700 transition-colors"
                  data-testid="fulfill-close-btn"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Items */}
              <div className="flex-1 overflow-y-auto p-5 space-y-3">
                <p className="text-xs text-slate-500 mb-2">
                  Укажите количество фактически отгруженных позиций. Если все позиции отгружены полностью — заказ автоматически перейдёт в статус «Выполнен», иначе «Частично выполнен».
                </p>
                {fulfillModal.draft.map((it, idx) => {
                  const full = it.quantity_fulfilled === it.quantity;
                  return (
                    <div
                      key={`${it.product_id}-${idx}`}
                      className={`flex items-center gap-3 p-3 rounded-xl border transition-colors ${full ? 'border-emerald-200 bg-emerald-50/40' : it.quantity_fulfilled > 0 ? 'border-violet-200 bg-violet-50/40' : 'border-slate-200 bg-slate-50/60'}`}
                      data-testid={`fulfill-item-${idx}`}
                    >
                      {it.image_url ? (
                        <img src={it.image_url} alt="" className="w-12 h-12 rounded-lg object-cover border border-slate-200 flex-shrink-0" />
                      ) : (
                        <div className="w-12 h-12 rounded-lg bg-white border border-slate-200 flex items-center justify-center flex-shrink-0">
                          <Package className="w-5 h-5 text-slate-400" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-slate-800 truncate">{it.name}</p>
                        <p className="text-xs text-slate-400 font-mono">{it.article}</p>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <Input
                          type="number"
                          min={0}
                          max={it.quantity}
                          value={it.quantity_fulfilled}
                          onChange={(e) => updateFulfillQty(idx, e.target.value)}
                          className="w-20 h-9 text-center rounded-lg border-slate-200"
                          data-testid={`fulfill-input-${idx}`}
                        />
                        <span className="text-sm text-slate-400 font-medium whitespace-nowrap">/ {it.quantity}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Footer */}
              <div className="px-5 py-4 border-t border-slate-200 bg-slate-50 flex-shrink-0">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <p className="text-xs text-slate-500">К оплате (отгружено)</p>
                    <p className="text-xl font-bold text-violet-600" data-testid="fulfill-total">
                      {formatPrice(fulfilledTotal)} ₽
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-400">из {formatPrice(orderTotal)} ₽</p>
                    <p className="text-xs text-slate-400">
                      {Math.round((fulfilledTotal / Math.max(orderTotal, 1)) * 100)}%
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={fulfillAllItems}
                    className="rounded-xl border-emerald-200 text-emerald-600 hover:bg-emerald-50 flex-1"
                    data-testid="fulfill-all-btn"
                  >
                    <CheckCircle className="w-4 h-4 mr-1.5" /> Отгрузить всё
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => !fulfilling && setFulfillModal(null)}
                    className="rounded-xl border-slate-200"
                  >
                    Отмена
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleFulfill}
                    disabled={fulfilling}
                    className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 hover:from-violet-600 hover:to-fuchsia-600 disabled:opacity-50"
                    data-testid="fulfill-save-btn"
                  >
                    <Save className="w-4 h-4 mr-1.5" />
                    {fulfilling ? 'Сохранение…' : 'Сохранить'}
                  </Button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function OrderCertificates() {
  return <AdminOrdersPage mode="certificates" />;
}
