import { useState, useEffect } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { motion } from 'framer-motion';
import { Warehouse, Package, TrendingUp, TrendingDown, Wallet, AlertTriangle, Plus, ArrowDownCircle, ArrowUpCircle, ShoppingCart, Trash2, Loader2, Coins, MapPin, Pencil, ArrowRightLeft, ClipboardCheck, RotateCcw, Scale } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { useAuth } from '../context/AuthContext';
import { toast } from 'sonner';
import { RegionsPanel } from '../components/admin/RegionsPanel';
import { LocationPicker } from '../components/WarehouseMap';
import { InventoryTab } from '../components/admin/InventoryTab';
import { ProductStockThresholds } from '../components/admin/ProductStockThresholds';
import { StockControl } from '../components/admin/StockControl';
import { SaveAdminList } from '../components/admin/AdminSavedLists';
import { OrderWarehouseReserve } from '../components/admin/OrderConnections';
import { useLive } from '../lib/live';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const DAY_KEYS = [['days_own_min', 1], ['days_own_max', 2], ['days_other_min', 3], ['days_other_max', 7]];
const fmt = (p) => new Intl.NumberFormat('ru-RU').format(Math.round(p || 0));

const DELIVERY_STATES = [
  { key: 'in_region', title: 'Свой регион', hint: 'Товар есть на складе в регионе клиента' },
  { key: 'other_region', title: 'Другой регион', hint: 'Товар есть на складе в другом регионе' },
  { key: 'out_of_stock', title: 'Нет в наличии', hint: 'Товара нет ни на одном складе' },
];

const coordinate = (value, limit) => {
  const n = value == null || value === '' ? NaN : Number(value);
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
};
const cfgColorFallback = (c) => (typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c)) ? c : '#000000';
const _d2 = (n) => { const d = new Date(); d.setDate(d.getDate() + (n || 0)); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`; };
const deliveryPreviewDate = (min, max) => (min === max ? _d2(min) : `${_d2(min)} – ${_d2(max)}`);

const MV = {
  receipt: { label: 'Приход', color: 'text-emerald-600 bg-emerald-50', icon: ArrowDownCircle, sign: '+' },
  writeoff: { label: 'Списание', color: 'text-rose-600 bg-rose-50', icon: ArrowUpCircle, sign: '−' },
  sale: { label: 'Продажа', color: 'text-indigo-600 bg-indigo-50', icon: ShoppingCart, sign: '−' },
  transfer: { label: 'Перемещение', color: 'text-blue-600 bg-blue-50', icon: ArrowRightLeft, sign: '' },
  inventory: { label: 'Инвентаризация', color: 'text-teal-600 bg-teal-50', icon: ClipboardCheck },
  adjustment: { label: 'Корректировка', color: 'text-slate-600 bg-slate-100', icon: Pencil },
  correction: { label: 'Сверка', color: 'text-slate-600 bg-slate-100', icon: Scale },
  return: { label: 'Возврат', color: 'text-teal-600 bg-teal-50', icon: RotateCcw, sign: '+' },
  cancel: { label: 'Отмена заказа', color: 'text-teal-600 bg-teal-50', icon: RotateCcw, sign: '+' },
};
const MV_FILTERS = [{ id: '', label: 'Все' }, { id: 'receipt', label: 'Приход' }, { id: 'writeoff', label: 'Списание' }, { id: 'sale', label: 'Продажи' }, { id: 'transfer', label: 'Перемещения' }, { id: 'inventory', label: 'Инвентаризация' }, { id: 'return', label: 'Возвраты' }, { id: 'cancel', label: 'Отмены' }, { id: 'adjustment', label: 'Корректировки' }];
// direction of a movement: explicit sign of its type, else the sign of the stock change
const mvSign = (m) => { const c = MV[m.type] || {}; if (c.sign !== undefined) return c.sign; return (m.delta ?? 0) >= 0 ? '+' : '−'; };

const firstOfMonth = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10); };
const today = () => new Date().toISOString().slice(0, 10);

export default function AdminWarehousePage({ embedded = true, sub = 'stock' }) {
  const [params] = useSearchParams();
  const location = useLocation();
  if (sub==='stock' && params.get('reserveOrder')) return <OrderWarehouseReserve id={params.get('reserveOrder')}/>;
  return <WarehousePanel key={sub==='stock' ? sub+location.key : sub} embedded={embedded} tab={sub} />;
}

function WarehousePanel({ embedded, tab }) {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);

  const [stockData, setStockData] = useState({ items: [], summary: {} });
  const [query] = useSearchParams();
  const [search, setSearch] = useState(()=>tab==='stock' ? query.get('search') || '' : '');
  const [whSort, setWhSort] = useState(()=>query.get('sort') || 'name');
  const [whHideOOS, setWhHideOOS] = useState(()=>query.get('available')==='1');
  const lowFilter = query.get('low') === '1';
  const [onlyLow, setOnlyLow] = useState(lowFilter);
  useEffect(() => { setOnlyLow(lowFilter); }, [lowFilter]);
  const [movements, setMovements] = useState([]);
  const [mvFilter, setMvFilter] = useState('');
  const [finance, setFinance] = useState(null);
  const [finStart, setFinStart] = useState(firstOfMonth());
  const [finEnd, setFinEnd] = useState(today());
  const [globalSync, setGlobalSync] = useState(true);

  const [mvModal, setMvModal] = useState(null); // { product, type } | { bulk:true, type }
  const [selected, setSelected] = useState([]);
  const [mvQty, setMvQty] = useState('');
  const [mvPrice, setMvPrice] = useState('');
  const [mvSupplier, setMvSupplier] = useState('');
  const [mvReason, setMvReason] = useState('');
  const [mvWarehouse, setMvWarehouse] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Warehouses (склады с регионами)
  const [warehouses, setWarehouses] = useState([]);
  const [whForm, setWhForm] = useState(null); // {id?, name, region, address}
  const [transferModal, setTransferModal] = useState(null); // { product }
  const [trFrom, setTrFrom] = useState('');
  const [trTo, setTrTo] = useState('');
  const [trQty, setTrQty] = useState('');

  const fetchWarehouses = async () => {
    const res = await axios.get(`${API}/admin/warehouses`);
    setWarehouses(res.data || []);
  };
  const [regionsDir, setRegionsDir] = useState([]);
  const fetchRegions = async () => {
    const res = await axios.get(`${API}/admin/regions`);
    setRegionsDir(res.data || []);
  };
  const reloadRegions = () => Promise.all([fetchRegions(), fetchWarehouses(), fetchStock()]);
  const saveWarehouse = async () => {
    if (!whForm?.name?.trim() || !whForm?.region?.trim()) { toast.error('Укажите название и выберите регион'); return; }
    const parseCoordinate = value => value == null || value === '' ? null : Number(value);
    const lat = parseCoordinate(whForm.lat);
    const lng = parseCoordinate(whForm.lng);
    if ((lat === null) !== (lng === null) || (lat !== null && (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180))) {
      toast.error('Проверьте широту и долготу точки');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        name: whForm.name, region: whForm.region, address: whForm.address || '',
        phone: whForm.phone || '', hours: whForm.hours || '',
        lat, lng,
        is_public: whForm.is_public !== false,
        ...Object.fromEntries(DAY_KEYS.map(([k, d]) => [k, whForm[k] === '' || whForm[k] == null ? d : Number(whForm[k])])),
      };
      if (whForm.id) await axios.put(`${API}/admin/warehouses/${whForm.id}`, payload);
      else await axios.post(`${API}/admin/warehouses`, payload);
      toast.success('Склад сохранён');
      window.dispatchEvent(new Event('avopt:warehouses-changed'));
      setWhForm(null);
      await Promise.all([fetchWarehouses(), fetchStock(), fetchRegions()]);
    } catch (e) { toast.error(e.response?.data?.detail || 'Ошибка'); } finally { setSubmitting(false); }
  };
  const deleteWarehouse = async (id) => {
    try {
      await axios.delete(`${API}/admin/warehouses/${id}`);
      toast.success('Склад удалён');
      window.dispatchEvent(new Event('avopt:warehouses-changed'));
      await Promise.all([fetchWarehouses(), fetchStock()]);
    } catch (e) { toast.error(e.response?.data?.detail || 'Ошибка'); }
  };
  const submitTransfer = async () => {
    const q = parseInt(trQty, 10);
    if (!trFrom || !trTo || !q || q <= 0) { toast.error('Заполните склады и количество'); return; }
    setSubmitting(true);
    try {
      await axios.post(`${API}/admin/warehouse/transfer`, { product_id: transferModal.product.id, from_warehouse_id: trFrom, to_warehouse_id: trTo, quantity: q });
      toast.success('Перемещено');
      setTransferModal(null); setTrFrom(''); setTrTo(''); setTrQty('');
      await fetchStock();
    } catch (e) { toast.error(e.response?.data?.detail || 'Ошибка'); } finally { setSubmitting(false); }
  };

  const [finModal, setFinModal] = useState(false);
  const [finType, setFinType] = useState('expense');
  const [finAmount, setFinAmount] = useState('');
  const [finCategory, setFinCategory] = useState('');
  const [finComment, setFinComment] = useState('');

  // Receipts (документы приёмки)
  const [receipts, setReceipts] = useState([]);
  const [receiptDetail, setReceiptDetail] = useState(null);
  const [showReceiptForm, setShowReceiptForm] = useState(false);
  const [rcSupplier, setRcSupplier] = useState('');
  const [rcComment, setRcComment] = useState('');
  const [rcDate, setRcDate] = useState(today());
  const [rcWarehouse, setRcWarehouse] = useState('');
  const [rcItems, setRcItems] = useState([]);
  const [rcSearch, setRcSearch] = useState('');
  const [rcResults, setRcResults] = useState([]);
  const [rcSearching, setRcSearching] = useState(false);

  // COGS / profit report
  const [cogs, setCogs] = useState(null);
  const [cogsStart, setCogsStart] = useState(firstOfMonth());
  const [cogsEnd, setCogsEnd] = useState(today());

  // Delivery display settings (3 states: свой регион / другой / нет в наличии)
  const [delivery, setDelivery] = useState(null);
  const fetchDelivery = async () => {
    const res = await axios.get(`${API}/delivery-display`);
    setDelivery(res.data);
  };
  const saveDelivery = async () => {
    for (const { key, title } of DELIVERY_STATES) {
      const row = delivery?.[key];
      if (!row?.label?.trim() || !/^#[0-9a-f]{6}$/i.test(row.color) || !Number.isSafeInteger(row.days_min) ||
        !Number.isSafeInteger(row.days_max) || row.days_min < 0 || row.days_max < row.days_min) {
        toast.error(`Проверьте название, цвет и диапазон дней для «${title}»`);
        return;
      }
    }
    setSubmitting(true);
    try {
      await axios.put(`${API}/admin/delivery-display`, delivery);
      window.dispatchEvent(new Event('avopt:delivery-settings-changed'));
      toast.success('Настройки доставки сохранены');
    } catch (e) { toast.error(e.response?.data?.detail || 'Ошибка'); } finally { setSubmitting(false); }
  };
  const updDelivery = (key, field, val) => setDelivery(prev => ({ ...prev, [key]: { ...prev[key], [field]: val } }));

  const fetchReceipts = async () => {
    const res = await axios.get(`${API}/admin/warehouse/receipts`);
    setReceipts(res.data || []);
  };
  const fetchCogs = async () => {
    const res = await axios.get(`${API}/admin/warehouse/cogs-report`, { params: { start: `${cogsStart}T00:00:00+00:00`, end: `${cogsEnd}T23:59:59+00:00` } });
    setCogs(res.data);
  };
  const rcSearchProducts = async () => {
    if (!rcSearch.trim()) { setRcResults([]); return; }
    setRcSearching(true);
    try {
      const res = await axios.get(`${API}/admin/warehouse/stock`, { params: { search: rcSearch } });
      setRcResults((res.data.items || []).slice(0, 20));
    } catch { toast.error('Ошибка поиска'); } finally { setRcSearching(false); }
  };
  const rcAddItem = (p) => {
    if (rcItems.some(i => i.product_id === p.id)) { toast.info('Товар уже добавлен'); return; }
    setRcItems(prev => [...prev, { product_id: p.id, name: p.name, article: p.article, quantity: 1, purchase_price: p.purchase_price || 0, min_price: p.min_price ?? '', price: p.price || '', wholesale_price: p.wholesale_price || '' }]);
    setRcSearch(''); setRcResults([]);
  };
  const rcUpdateItem = (idx, field, val) => setRcItems(prev => prev.map((it, i) => i === idx ? { ...it, [field]: val } : it));
  const rcRemoveItem = (idx) => setRcItems(prev => prev.filter((_, i) => i !== idx));
  const rcTotalCost = rcItems.reduce((s, it) => s + (Number(it.quantity) || 0) * (Number(it.purchase_price) || 0), 0);
  const submitReceipt = async () => {
    const valid = rcItems.filter(it => (Number(it.quantity) || 0) > 0);
    if (!rcWarehouse) { toast.error('Выберите склад приёмки'); return; }
    if (valid.length === 0) { toast.error('Добавьте товары с количеством > 0'); return; }
    if (valid.some(it => !(Number(it.price) > 0))) { toast.error('Укажите розничную цену для каждой позиции'); return; }
    setSubmitting(true);
    try {
      await axios.post(`${API}/admin/warehouse/receipts`, {
        supplier: rcSupplier, comment: rcComment, date: `${rcDate}T12:00:00+00:00`, warehouse_id: rcWarehouse,
        items: valid.map(it => ({ product_id: it.product_id, quantity: Number(it.quantity), purchase_price: it.purchase_price === '' ? null : Number(it.purchase_price), min_price: it.min_price === '' || it.min_price === null || it.min_price === undefined ? null : Number(it.min_price), price: Number(it.price), wholesale_price: it.wholesale_price === '' ? null : Number(it.wholesale_price) })),
      });
      toast.success('Приёмка оформлена');
      setShowReceiptForm(false);
      setRcSupplier(''); setRcComment(''); setRcDate(today()); setRcWarehouse(''); setRcItems([]); setRcSearch(''); setRcResults([]);
      await Promise.all([fetchReceipts(), fetchStock(), fetchMovements(), fetchFinance(), fetchWarehouses()]);
    } catch (e) { toast.error(e.response?.data?.detail || 'Ошибка'); } finally { setSubmitting(false); }
  };

  const fetchStock = async (s = search) => {
    const res = await axios.get(`${API}/admin/warehouse/stock`, { params: s ? { search: s } : {} });
    setStockData(res.data);
  };
  const fetchMovements = async (f = mvFilter) => {
    const res = await axios.get(`${API}/admin/warehouse/movements`, { params: f ? { type: f } : {} });
    setMovements(res.data);
  };
  const fetchFinance = async (start = finStart, end = finEnd) => {
    const res = await axios.get(`${API}/admin/finance`, { params: { start: `${start}T00:00:00+00:00`, end: `${end}T23:59:59+00:00` } });
    setFinance(res.data);
  };

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== 'admin') { if (!embedded) navigate('/login'); return; }
    const loadStockSettings = [fetchStock, () => axios.get(`${API}/stock-sync-settings`).then(r => setGlobalSync(r.data.stock_sync_enabled))];
    const loaders = {
      stock: loadStockSettings,
      'stock-settings': loadStockSettings,
      moves: [fetchStock, fetchWarehouses],
      inventory: [fetchStock, fetchWarehouses],
      history: [fetchMovements],
      warehouses: [fetchWarehouses, fetchRegions],
      'map-settings': [fetchWarehouses, fetchRegions],
      receipts: [fetchReceipts, fetchWarehouses, fetchStock],
      analytics: [fetchStock, fetchCogs, fetchFinance],
      finance: [fetchFinance],
      delivery: [fetchDelivery],
    };
    let active = true;
    Promise.all((loaders[tab] || []).map(load => load()))
      .catch(() => { if (active) toast.error('Ошибка загрузки'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, user, authLoading, navigate, embedded]);

  useLive(() => {
    if (tab === 'history') return fetchMovements().catch(() => {});
    return fetchStock().catch(() => {});
  }, 15000, !loading && ['stock', 'moves', 'history'].includes(tab));

  const saveMinStock = async (it, raw) => {
    const value = raw === '' ? null : Number(raw);
    if (value === (it.min_stock ?? null)) return;
    try {
      await axios.put(`${API}/admin/warehouse/min-stock`, { product_ids: [it.id], min_stock: value });
      toast.success(value === null ? 'Используется минимум по умолчанию' : 'Минимальный остаток сохранён');
    } catch (e) { toast.error(e.response?.data?.detail || 'Ошибка'); }
  };

  const toggleGlobalSync = async () => {
    const next = !globalSync;
    setGlobalSync(next);
    try {
      await axios.put(`${API}/admin/stock-sync-settings`, { stock_sync_enabled: next });
      toast.success(next ? 'Синхронизация включена' : 'Синхронизация выключена');
      fetchStock();
    } catch { toast.error('Ошибка'); setGlobalSync(!next); }
  };

  const openMv = (product, type) => {
    setMvModal({ product, type });
    setMvQty(''); setMvPrice(String(product.purchase_price || '')); setMvSupplier(''); setMvReason('');
    setMvWarehouse(warehouses[0]?.id || '');
  };

  const openBulkMv = (type) => {
    if (selected.length === 0) { toast.error('Выберите товары'); return; }
    setMvModal({ bulk: true, type });
    setMvQty(''); setMvPrice(''); setMvSupplier(''); setMvReason('');
    setMvWarehouse(warehouses[0]?.id || '');
  };

  const toggleSelect = (id) => setSelected((s) => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);
  const displayedStockItems = [...(stockData.items || [])]
    .filter(it => (!whHideOOS || it.stock > 0) && (!onlyLow || it.is_low))
    .sort((a, b) => {
      switch (whSort) {
        case 'stock': return (b.stock || 0) - (a.stock || 0);
        case 'stock_asc': return (a.stock || 0) - (b.stock || 0);
        case 'purchase': return (b.purchase_price || 0) - (a.purchase_price || 0);
        case 'cost': return (b.stock_cost_value || 0) - (a.stock_cost_value || 0);
        case 'margin': return (b.margin || 0) - (a.margin || 0);
        default: return (a.name || '').localeCompare(b.name || '', 'ru');
      }
    });
  const allVisibleSelected = displayedStockItems.length > 0 && displayedStockItems.every(it => selected.includes(it.id));
  const toggleSelectAll = () => setSelected(allVisibleSelected ? [] : displayedStockItems.map(it => it.id));

  const submitMv = async () => {
    const qty = parseInt(mvQty, 10);
    if (!qty || qty <= 0) { toast.error('Укажите количество'); return; }
    if (!mvWarehouse) { toast.error('Выберите склад'); return; }
    setSubmitting(true);
    try {
      if (mvModal.bulk) {
        const payload = { product_ids: selected, type: mvModal.type, quantity: qty, warehouse_id: mvWarehouse, comment: '' };
        if (mvModal.type === 'receipt') { payload.purchase_price = mvPrice === '' ? undefined : Number(mvPrice); payload.supplier = mvSupplier; }
        else { payload.reason = mvReason; }
        const res = await axios.post(`${API}/admin/warehouse/movements/bulk`, payload);
        const sk = res.data.skipped || [];
        toast.success(`Обработано: ${res.data.processed}${sk.length ? `, пропущено: ${sk.length}` : ''}`);
        setMvModal(null); setSelected([]);
        await Promise.all([fetchStock(), fetchMovements(), fetchFinance(), fetchWarehouses()]);
        return;
      }
      const payload = { product_id: mvModal.product.id, type: mvModal.type, quantity: qty, warehouse_id: mvWarehouse, comment: '' };
      if (mvModal.type === 'receipt') { payload.purchase_price = mvPrice === '' ? undefined : Number(mvPrice); payload.supplier = mvSupplier; }
      else { payload.reason = mvReason; }
      await axios.post(`${API}/admin/warehouse/movement`, payload);
      toast.success(mvModal.type === 'receipt' ? 'Приход оформлен' : 'Списание оформлено');
      setMvModal(null);
      await Promise.all([fetchStock(), fetchMovements(), fetchFinance(), fetchWarehouses()]);
    } catch (e) { toast.error(e.response?.data?.detail || 'Ошибка'); } finally { setSubmitting(false); }
  };

  const submitFin = async () => {
    const amt = Number(finAmount);
    if (!amt || amt <= 0) { toast.error('Укажите сумму'); return; }
    setSubmitting(true);
    try {
      await axios.post(`${API}/admin/finance/entry`, { type: finType, amount: amt, category: finCategory, comment: finComment, date: `${today()}T12:00:00+00:00` });
      toast.success('Запись добавлена');
      setFinModal(false); setFinAmount(''); setFinCategory(''); setFinComment('');
      fetchFinance();
    } catch (e) { toast.error(e.response?.data?.detail || 'Ошибка'); } finally { setSubmitting(false); }
  };

  const deleteFin = async (id) => {
    if (!window.confirm('Удалить запись?')) return;
    try { await axios.delete(`${API}/admin/finance/entry/${id}`); toast.success('Удалено'); fetchFinance(); }
    catch { toast.error('Ошибка'); }
  };

  if (!user || user.role !== 'admin') return null;
  const s = stockData.summary || {};
  const preset = new URLSearchParams({sub:'stock'});
  if(search.trim()) preset.set('search',search.trim());
  if(whSort!=='name') preset.set('sort',whSort);
  if(onlyLow) preset.set('low','1');
  if(whHideOOS) preset.set('available','1');

  const operationProducts = (tab === 'moves' || tab === 'receipts') && (
    <div className="space-y-3">
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); fetchStock().catch(() => toast.error('Ошибка поиска')); }}>
        <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Название, артикул или бренд" className="max-w-md" aria-label="Поиск товара" />
        <Button type="submit" variant="outline">Найти</Button>
      </form>
      {selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-teal-50 p-3">
          <span>Выбрано товаров: {selected.length}</span>
          {tab === 'receipts' ? (
            <Button onClick={() => openBulkMv('receipt')} data-testid="bulk-receipt-btn">Массовая приёмка</Button>
          ) : (
            <Button onClick={() => openBulkMv('writeoff')} data-testid="bulk-writeoff-btn">Массовое списание</Button>
          )}
          <Button variant="ghost" onClick={() => setSelected([])}>Сбросить</Button>
        </div>
      )}
      <div className="overflow-x-auto rounded-xl border bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="p-3"><input type="checkbox" checked={allVisibleSelected} onChange={toggleSelectAll} aria-label="Выбрать все показанные товары" /></th>
              <th className="p-3">Товар</th>
              <th className="p-3">Остаток</th>
              <th className="p-3 text-right">Действия</th>
            </tr>
          </thead>
          <tbody>
            {displayedStockItems.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-slate-500">Товары не найдены</td></tr>}
            {displayedStockItems.map(it => (
              <tr key={it.id} className="border-t">
                <td className="p-3"><input type="checkbox" checked={selected.includes(it.id)} onChange={() => toggleSelect(it.id)} aria-label={`Выбрать ${it.name}`} /></td>
                <td className="p-3"><span className="font-medium">{it.name}</span><div className="text-xs text-slate-500">{it.manufacturer} · {it.article}</div></td>
                <td className="p-3">{fmt(it.stock)}</td>
                <td className="p-3">
                  <div className="flex flex-wrap justify-end gap-2">
                    {tab === 'receipts' ? (
                      <Button variant="outline" size="sm" onClick={() => openMv(it, 'receipt')} data-testid={`wh-receipt-${it.id}`}>Приход</Button>
                    ) : (
                      <>
                        <Button variant="outline" size="sm" onClick={() => {
                          setTransferModal({ product: it });
                          setTrFrom(it.warehouses?.[0]?.warehouse_id || ''); setTrTo(''); setTrQty('');
                        }} disabled={!it.warehouses?.length || warehouses.length < 2} data-testid={`wh-transfer-${it.id}`}>Переместить</Button>
                        <Button variant="outline" size="sm" onClick={() => openMv(it, 'writeoff')} data-testid={`wh-writeoff-${it.id}`}>Списать</Button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className={embedded ? '' : 'min-h-screen bg-slate-50'} data-testid="admin-warehouse-page">
      <div className={embedded ? '' : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8'}>
        {loading ? (
          <div className="flex justify-center py-20"><Loader2 className="w-7 h-7 animate-spin text-teal-500" /></div>
        ) : (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {/* STOCK TAB */}
            {(tab === 'stock' || tab === 'stock-settings') && (
              <>
                <div className="bg-white rounded-2xl p-4 shadow-sm mb-4 flex items-center justify-between gap-3 flex-wrap" data-testid="global-sync-card">
                  <div>
                    <p className="font-semibold text-slate-800 text-sm">Синхронизация наличия со складом</p>
                    <p className="text-xs text-slate-500">{globalSync ? 'Метка «В наличии / Нет в наличии» берётся из остатков склада (игнорируя ручную настройку «Наличие» в карточке товара)' : 'Метка наличия берётся из ручной настройки «Наличие» в карточке товара. Остатки списываются при заказах в любом случае.'}</p>
                  </div>
                  <button
                    type="button"
                    role="switch" aria-checked={globalSync} aria-label="Синхронизация наличия со складом"
                    onClick={toggleGlobalSync}
                    className={`relative inline-flex h-8 w-16 items-center rounded-full transition-colors duration-200 ${globalSync ? 'bg-emerald-500' : 'bg-slate-300'}`}
                    data-testid="global-sync-toggle"
                  >
                    <span className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-md transition-transform duration-200 ${globalSync ? 'translate-x-9' : 'translate-x-1'}`} />
                  </button>
                </div>
                <StockControl defaultMin={s.low_stock_threshold} onChanged={() => fetchStock()} />
                {tab === 'stock-settings' && <ProductStockThresholds items={stockData.items || []} defaultMin={s.low_stock_threshold} onChanged={fetchStock} />}
              </>
            )}
            {tab === 'stock' && (
              <>
                <div className="flex gap-2 mb-4 flex-wrap items-center">
                  <Input value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && fetchStock()} placeholder="Поиск по названию, артикулу, бренду..." className="rounded-xl max-w-md" data-testid="wh-search-input" />
                  <Button onClick={() => fetchStock()} className="bg-teal-500 hover:bg-teal-600 text-white rounded-xl" data-testid="wh-search-btn">Найти</Button>
                  <select
                    value={whSort}
                    onChange={(e) => setWhSort(e.target.value)}
                    className="border border-slate-200 rounded-xl px-2 h-10 text-sm bg-white focus:border-teal-400"
                    data-testid="wh-sort"
                  >
                    <option value="name">По названию</option>
                    <option value="stock">Остаток ↓</option>
                    <option value="stock_asc">Остаток ↑</option>
                    <option value="purchase">Цена закупки ↓</option>
                    <option value="cost">Стоимость остатка ↓</option>
                    <option value="margin">Маржа ↓</option>
                  </select>
                  <button
                    onClick={() => setWhHideOOS(v => !v)}
                    className={`px-3 h-10 rounded-xl text-sm font-medium border transition-all ${
                      whHideOOS ? 'bg-teal-500 text-white border-teal-500' : 'bg-white text-slate-600 border-slate-200 hover:border-teal-300'
                    }`}
                    data-testid="wh-hide-oos"
                  >
                    {whHideOOS ? 'Показать все' : 'Скрыть нет в наличии'}
                  </button>
                  <button
                    onClick={() => setOnlyLow(v => !v)}
                    className={`px-3 h-10 rounded-xl text-sm font-medium border transition-colors duration-200 ${
                      onlyLow ? 'bg-rose-500 text-white border-rose-500' : 'bg-white text-slate-600 border-slate-200 hover:border-rose-300'
                    }`}
                    data-testid="wh-only-low"
                  >
                    Пора заказать{s.low_stock_count > 0 ? ` (${s.low_stock_count})` : ''}
                  </button>
                  <SaveAdminList href={'/admin/warehouse?'+preset} suggestedName={onlyLow?'Пора заказать':''}/>
                </div>

                <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
                        <tr>
                          <th className="text-left px-4 py-3 font-medium">Товар</th>
                          <th className="text-right px-4 py-3 font-medium">Остаток</th>
                          <th className="text-right px-4 py-3 font-medium" title="Минимальный остаток. Пусто — по умолчанию, 0 — не отслеживать">Минимум</th>
                          <th className="text-right px-4 py-3 font-medium" title="В неоплаченных заказах, уже снято с остатка">В заказах</th>
                          <th className="text-right px-4 py-3 font-medium">Закуп.</th>
                          <th className="text-right px-4 py-3 font-medium">Продажа</th>
                          <th className="text-right px-4 py-3 font-medium">Маржа</th>
                          <th className="text-right px-4 py-3 font-medium">Стоимость</th>
                        </tr>
                      </thead>
                      <tbody>
                        {displayedStockItems.length === 0 ? (
                          <tr><td colSpan={8} className="text-center py-10 text-slate-400">Нет товаров</td></tr>
                        ) : displayedStockItems.map(it => (
                          <tr key={it.id} className="border-t border-slate-100 hover:bg-slate-50" data-testid={`wh-row-${it.id}`}>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-800">{it.name}</p>
                              <p className="text-xs text-slate-400">{it.manufacturer ? it.manufacturer + ' · ' : ''}{it.article}</p>
                              {it.regions?.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {it.warehouses.map(w => (
                                    <span key={w.warehouse_id} className="text-[10px] bg-teal-50 text-teal-700 border border-teal-100 rounded px-1.5 py-0.5" title={w.warehouse_name}>{w.region}: {w.quantity}</span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right"><span className={`font-bold ${it.is_low ? 'text-rose-600' : 'text-slate-800'}`}>{it.stock}</span>{it.is_low && <AlertTriangle className="w-3.5 h-3.5 text-rose-400 inline ml-1" />}</td>
                            <td className="px-4 py-3 text-right"><Input key={`${it.id}-${it.min_stock ?? 'd'}`} type="number" min="0" defaultValue={it.min_stock ?? ''} placeholder={String(s.low_stock_threshold ?? '')} onBlur={async (e) => { await saveMinStock(it, e.target.value); }} onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} className="rounded-lg h-8 w-20 ml-auto text-right" data-testid={`wh-min-${it.id}`} /></td>
                            <td className="px-4 py-3 text-right">{it.reserved > 0 ? <span className="font-medium text-indigo-600" data-testid={`wh-reserved-${it.id}`}>{it.reserved}</span> : <span className="text-slate-300">—</span>}</td>
                            <td className="px-4 py-3 text-right text-slate-600 whitespace-nowrap">{fmt(it.purchase_price)} ₽</td>
                            <td className="px-4 py-3 text-right text-slate-600 whitespace-nowrap">{fmt(it.price)} ₽</td>
                            <td className={`px-4 py-3 text-right font-medium whitespace-nowrap ${it.margin >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{fmt(it.margin)} ₽</td>
                            <td className="px-4 py-3 text-right text-slate-700 whitespace-nowrap">{fmt(it.stock_cost_value)} ₽</td>

                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {tab === 'moves' && operationProducts}

            {tab === 'inventory' && <InventoryTab warehouses={warehouses} items={stockData.items || []} onDone={() => { fetchStock(); fetchMovements(); }} />}

            {/* MOVEMENTS TAB */}
            {tab === 'history' && (
              <>
                <div className="flex gap-2 mb-4 flex-wrap">
                  {MV_FILTERS.map(f => (
                    <button key={f.id} onClick={() => { setMvFilter(f.id); fetchMovements(f.id); }}
                      className={`px-3 py-1.5 rounded-lg text-sm transition-all ${mvFilter === f.id ? 'bg-teal-500 text-white' : 'bg-white text-slate-600 hover:bg-slate-100'}`}
                      data-testid={`mv-filter-${f.id || 'all'}`}>{f.label}</button>
                  ))}
                </div>
                <div className="space-y-2">
                  {movements.length === 0 ? (
                    <div className="bg-white rounded-2xl p-10 text-center text-slate-400 shadow-sm">Движений нет</div>
                  ) : movements.map(m => {
                    const cfg = MV[m.type] || MV.writeoff; const Icon = cfg.icon;
                    return (
                      <div key={m.id} className="bg-white rounded-xl p-3 shadow-sm flex items-center justify-between gap-3 flex-wrap" data-testid={`movement-${m.id}`}>
                        <div className="flex items-center gap-3">
                          <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${cfg.color}`}><Icon className="w-5 h-5" /></div>
                          <div>
                            <p className="font-medium text-slate-800 text-sm">{m.product_name} <span className="text-xs text-slate-400">{m.product_article}</span></p>
                            <p className="text-xs text-slate-400">{cfg.label} · {String(m.created_at).slice(0, 16).replace('T', ' ')}{m.warehouse_name ? ` · ${m.warehouse_name}` : ''}{m.supplier ? ` · ${m.supplier}` : ''}{m.reason ? ` · ${m.reason}` : ''}{m.comment ? ` · ${m.comment}` : ''}</p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className={`font-bold ${mvSign(m) === '+' ? 'text-emerald-600' : mvSign(m) === '−' ? 'text-rose-600' : 'text-blue-600'}`}>{mvSign(m)}{m.quantity} шт.</p>
                          <p className="text-xs text-slate-400">{m.stock_before} → {m.stock_after}{m.total_cost ? ` · ${fmt(m.total_cost)} ₽` : ''}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* WAREHOUSES TAB */}
            {(tab === 'warehouses' || tab === 'map-settings') && (
              <>
                {tab === 'warehouses' && <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
                  <p className="text-sm text-slate-500">Склады с привязкой к региону. Регион определяет срок доставки для клиента. Товар попадает на склад при приёмке.</p>
                  <Button onClick={() => setWhForm({ name: '', region: '', address: '', phone: '', hours: '', lat: null, lng: null, is_public: true, ...Object.fromEntries(DAY_KEYS) })} className="bg-teal-500 hover:bg-teal-600 text-white rounded-xl" data-testid="new-warehouse-btn"><Plus className="w-4 h-4 mr-1.5" />Добавить склад</Button>
                </div>}
                {tab === 'warehouses' && <RegionsPanel regions={regionsDir} reload={reloadRegions} />}
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {warehouses.length === 0 ? (
                    <div className="col-span-full bg-white rounded-2xl p-10 text-center text-slate-400 shadow-sm">Складов пока нет. Добавьте первый склад.</div>
                  ) : warehouses.map(w => (
                    <div key={w.id} className="bg-white rounded-2xl p-4 shadow-sm" data-testid={`warehouse-card-${w.id}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center flex-shrink-0"><Warehouse className="w-5 h-5" /></div>
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-800 truncate">{w.name}</p>
                            <p className="text-xs text-teal-600 font-medium flex items-center gap-1"><MapPin className="w-3 h-3" />{w.region}</p>
                            <p className="text-[11px] text-slate-500" data-testid={`wh-days-${w.id}`}>Доставка: свой регион {w.days_own_min ?? 1}–{w.days_own_max ?? 2} дн., другие {w.days_other_min ?? 3}–{w.days_other_max ?? 7} дн.</p>
                          </div>
                        </div>
                        <div className="flex gap-1 flex-shrink-0">
                          <button onClick={() => setWhForm({ id: w.id, name: w.name, region: w.region, address: w.address || '', phone: w.phone || '', hours: w.hours || '', lat: w.lat ?? null, lng: w.lng ?? null, is_public: w.is_public !== false, ...Object.fromEntries(DAY_KEYS.map(([k, d]) => [k, w[k] ?? d])) })} className="text-slate-400 hover:text-teal-600 p-1" aria-label={`Настроить склад ${w.name}`} data-testid={`wh-edit-${w.id}`}><Pencil className="w-4 h-4" /></button>
                          {tab === 'warehouses' && <button onClick={() => deleteWarehouse(w.id)} className="text-slate-400 hover:text-rose-500 p-1" data-testid={`wh-delete-${w.id}`}><Trash2 className="w-4 h-4" /></button>}
                        </div>
                      </div>
                      {tab === 'map-settings' && <p className="mt-2 text-sm font-semibold text-teal-700">{w.is_public === false ? 'Скрыт от клиентов' : 'Виден клиентам'}</p>}
                      {w.address && <p className="text-xs text-slate-400 mt-2">{w.address}</p>}
                      {tab === 'map-settings' ? <div className="mt-2 text-xs text-slate-500">{w.hours} {w.phone}</div> : <div className="flex gap-4 mt-3 pt-3 border-t border-slate-100 text-sm">
                        <span className="text-slate-500">Единиц: <b className="text-slate-800">{fmt(w.total_units)}</b></span>
                        <span className="text-slate-500">Позиций: <b className="text-slate-800">{fmt(w.total_skus)}</b></span>
                      </div>}
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* RECEIPTS TAB (документы приёмки) */}
            {tab === 'receipts' && (
              <>
                <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
                  <p className="text-sm text-slate-500">Одна поставка = один документ с несколькими товарами. Проведение документа увеличивает остатки и создаёт движения прихода.</p>
                  {!showReceiptForm && (
                    <Button onClick={() => setShowReceiptForm(true)} className="bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl" data-testid="new-receipt-btn"><Plus className="w-4 h-4 mr-1.5" />Новая приёмка</Button>
                  )}
                </div>

                {showReceiptForm && (
                  <div className="bg-white rounded-2xl shadow-sm p-5 mb-6" data-testid="receipt-form">
                    <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
                      <div><label className="block text-xs text-slate-500 mb-1">Склад приёмки *</label>
                        <select value={rcWarehouse} onChange={(e) => setRcWarehouse(e.target.value)} className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:outline-none focus:border-emerald-400" data-testid="rc-warehouse">
                          <option value="">— выберите —</option>
                          {warehouses.map(w => <option key={w.id} value={w.id}>{w.name} ({w.region})</option>)}
                        </select>
                      </div>
                      <div><label className="block text-xs text-slate-500 mb-1">Поставщик</label><Input value={rcSupplier} onChange={(e) => setRcSupplier(e.target.value)} placeholder="ООО Автозапчасть..." className="rounded-xl" data-testid="rc-supplier" /></div>
                      <div><label className="block text-xs text-slate-500 mb-1">Дата</label><Input type="date" value={rcDate} onChange={(e) => setRcDate(e.target.value)} className="rounded-xl" data-testid="rc-date" /></div>
                      <div><label className="block text-xs text-slate-500 mb-1">Комментарий</label><Input value={rcComment} onChange={(e) => setRcComment(e.target.value)} placeholder="№ накладной, примечание" className="rounded-xl" data-testid="rc-comment" /></div>
                    </div>

                    {/* Product search */}
                    <div className="relative mb-3">
                      <div className="flex gap-2">
                        <Input value={rcSearch} onChange={(e) => setRcSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && rcSearchProducts()} placeholder="Найти товар по названию/артикулу для добавления..." className="rounded-xl" data-testid="rc-search" />
                        <Button onClick={rcSearchProducts} variant="outline" className="rounded-xl" data-testid="rc-search-btn">{rcSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Найти'}</Button>
                      </div>
                      {rcResults.length > 0 && (
                        <div className="absolute z-20 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-lg max-h-64 overflow-y-auto" data-testid="rc-results">
                          {rcResults.map(p => (
                            <button key={p.id} onClick={() => rcAddItem(p)} className="w-full text-left px-4 py-2 hover:bg-emerald-50 flex items-center justify-between gap-3 border-b border-slate-50 last:border-0" data-testid={`rc-result-${p.id}`}>
                              <div><p className="text-sm font-medium text-slate-800">{p.name}</p><p className="text-xs text-slate-400">{p.article} · остаток {p.stock}</p></div>
                              <Plus className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Items */}
                    {rcItems.length === 0 ? (
                      <div className="text-center py-8 text-slate-400 border border-dashed border-slate-200 rounded-xl">Добавьте товары в документ через поиск выше</div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead className="text-slate-500 text-xs uppercase"><tr><th className="text-left py-2">Товар</th><th className="text-right py-2 w-24">Кол-во</th><th className="text-right py-2 w-32">Розница ₽</th><th className="text-right py-2 w-32">Опт ₽</th><th className="text-right py-2 w-32">Закуп. ₽</th><th className="text-right py-2 w-32">Мин. цена ₽</th><th className="text-right py-2 w-28">Сумма</th><th className="w-10" /></tr></thead>
                          <tbody>
                            {rcItems.map((it, idx) => (
                              <tr key={it.product_id} className="border-t border-slate-100" data-testid={`rc-item-${it.product_id}`}>
                                <td className="py-2"><p className="font-medium text-slate-800">{it.name}</p><p className="text-xs text-slate-400">{it.article}</p></td>
                                <td className="py-2 text-right"><Input type="number" min="1" value={it.quantity} onChange={(e) => rcUpdateItem(idx, 'quantity', e.target.value)} className="rounded-lg h-9 text-right" data-testid={`rc-qty-${it.product_id}`} /></td>
                                <td className="py-2 text-right"><Input type="number" min="0" value={it.price} placeholder="обязательно" onChange={(e) => rcUpdateItem(idx, 'price', e.target.value)} className="rounded-lg h-9 text-right" data-testid={`rc-retail-${it.product_id}`} /></td>
                                <td className="py-2 text-right"><Input type="number" min="0" value={it.wholesale_price} placeholder="как розница" onChange={(e) => rcUpdateItem(idx, 'wholesale_price', e.target.value)} className="rounded-lg h-9 text-right" data-testid={`rc-wholesale-${it.product_id}`} /></td>
                                <td className="py-2 text-right"><Input type="number" min="0" value={it.purchase_price} onChange={(e) => rcUpdateItem(idx, 'purchase_price', e.target.value)} className="rounded-lg h-9 text-right" data-testid={`rc-price-${it.product_id}`} /></td>
                                <td className="py-2 text-right"><Input type="number" min="0" value={it.min_price} placeholder={`${Math.round((Number(it.purchase_price) || 0) * 1.3)}`} onChange={(e) => rcUpdateItem(idx, 'min_price', e.target.value)} className="rounded-lg h-9 text-right" data-testid={`rc-minprice-${it.product_id}`} /></td>
                                <td className="py-2 text-right font-medium text-slate-700 whitespace-nowrap">{fmt((Number(it.quantity) || 0) * (Number(it.purchase_price) || 0))} ₽</td>
                                <td className="py-2 text-right"><button onClick={() => rcRemoveItem(idx)} className="text-slate-300 hover:text-rose-500" data-testid={`rc-remove-${it.product_id}`}><Trash2 className="w-4 h-4" /></button></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    <div className="flex items-center justify-between mt-4 pt-4 border-t border-slate-100">
                      <div className="text-sm text-slate-500">Позиций: <b className="text-slate-800">{rcItems.length}</b> · Итого: <b className="text-emerald-600">{fmt(rcTotalCost)} ₽</b></div>
                      <div className="flex gap-2">
                        <Button variant="outline" onClick={() => { setShowReceiptForm(false); setRcItems([]); setRcSupplier(''); setRcComment(''); }} className="rounded-xl" data-testid="rc-cancel">Отмена</Button>
                        <Button onClick={submitReceipt} disabled={submitting || rcItems.length === 0} className="bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl" data-testid="rc-submit">{submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <ArrowDownCircle className="w-4 h-4 mr-2" />}Провести приёмку</Button>
                      </div>
                    </div>
                  </div>
                )}

                <details className="mb-5 rounded-xl border bg-white p-4">
                  <summary className="cursor-pointer font-medium">Приход и массовая приёмка по товарам</summary>
                  <div className="mt-4">{operationProducts}</div>
                </details>
                {/* Receipts list */}
                <div className="space-y-2">
                  {receipts.length === 0 ? (
                    <div className="bg-white rounded-2xl p-10 text-center text-slate-400 shadow-sm">Документов приёмки пока нет</div>
                  ) : receipts.map(r => (
                    <button key={r.id} onClick={async () => { try { const res = await axios.get(`${API}/admin/warehouse/receipts/${r.id}`); setReceiptDetail(res.data); } catch { toast.error('Ошибка'); } }}
                      className="w-full text-left bg-white rounded-xl p-3 shadow-sm flex items-center justify-between gap-3 flex-wrap hover:shadow-md transition-shadow" data-testid={`receipt-${r.id}`}>
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center"><ArrowDownCircle className="w-5 h-5" /></div>
                        <div>
                          <p className="font-semibold text-slate-800 text-sm">{r.number}{r.supplier ? ` · ${r.supplier}` : ''}</p>
                          <p className="text-xs text-slate-400">{String(r.date).slice(0, 10)} · {r.positions} поз. · {r.total_units} шт.{r.comment ? ` · ${r.comment}` : ''}</p>
                        </div>
                      </div>
                      <p className="font-bold text-slate-700">{fmt(r.total_cost)} ₽</p>
                    </button>
                  ))}
                </div>
              </>
            )}

            {/* COGS / PROFIT TAB */}
            {tab === 'analytics' && (
              <>
                <h3 className="text-lg font-semibold mb-3">Складские остатки</h3>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
                  <div className="bg-white rounded-2xl p-4 shadow-sm" data-testid="wh-stat-units"><div className="flex items-center gap-2 mb-1"><Package className="w-4 h-4 text-slate-400" /><p className="text-xs text-slate-500">Единиц на складе</p></div><p className="text-xl font-bold text-slate-800">{fmt(s.total_units)}</p></div>
                  <div className="bg-white rounded-2xl p-4 shadow-sm" data-testid="wh-stat-reserved"><div className="flex items-center gap-2 mb-1"><ShoppingCart className="w-4 h-4 text-indigo-400" /><p className="text-xs text-slate-500" title="Товары неоплаченных заказов. Они уже сняты с остатка при оформлении заказа.">В неоплаченных заказах</p></div><p className="text-xl font-bold text-indigo-600">{fmt(s.total_reserved)}</p></div>
                  <div className="bg-white rounded-2xl p-4 shadow-sm"><div className="flex items-center gap-2 mb-1"><Coins className="w-4 h-4 text-slate-400" /><p className="text-xs text-slate-500">Стоимость (закупка)</p></div><p className="text-xl font-bold text-slate-800">{fmt(s.total_cost_value)} ₽</p></div>
                  <div className="bg-white rounded-2xl p-4 shadow-sm"><div className="flex items-center gap-2 mb-1"><TrendingUp className="w-4 h-4 text-slate-400" /><p className="text-xs text-slate-500">Потенциальная выручка</p></div><p className="text-xl font-bold text-slate-800">{fmt(s.total_revenue_value)} ₽</p></div>
                  <div className="bg-gradient-to-br from-emerald-500 to-teal-600 text-white rounded-2xl p-4 shadow-sm" data-testid="wh-stat-profit"><div className="flex items-center gap-2 mb-1"><Wallet className="w-4 h-4 opacity-80" /><p className="text-xs opacity-80">Потенциальная прибыль</p></div><p className="text-xl font-bold">{fmt(s.potential_profit)} ₽</p></div>
                  <div className="bg-white rounded-2xl p-4 shadow-sm"><div className="flex items-center gap-2 mb-1"><AlertTriangle className="w-4 h-4 text-rose-400" /><p className="text-xs text-slate-500">Пора заказать</p></div><p className="text-xl font-bold text-rose-600" data-testid="wh-stat-low">{fmt(s.low_stock_count)}</p></div>
                </div>

                <h3 className="text-lg font-semibold mb-3">Финансы и себестоимость продаж</h3>
                <div className="flex items-end gap-3 mb-5 flex-wrap">
                  <div><label className="block text-xs text-slate-500 mb-1">С</label><Input type="date" value={cogsStart} onChange={(e) => setCogsStart(e.target.value)} className="rounded-xl" data-testid="cogs-start" /></div>
                  <div><label className="block text-xs text-slate-500 mb-1">По</label><Input type="date" value={cogsEnd} onChange={(e) => setCogsEnd(e.target.value)} className="rounded-xl" data-testid="cogs-end" /></div>
                  <Button onClick={() => Promise.all([fetchCogs(), fetchFinance(cogsStart, cogsEnd)]).catch(() => toast.error('Ошибка загрузки отчёта'))} className="bg-teal-500 hover:bg-teal-600 text-white rounded-xl" data-testid="cogs-apply">Применить</Button>
                </div>
                {finance && (
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-6">
                  <div className="bg-white rounded-2xl p-4 shadow-sm" data-testid="fin-income"><div className="flex items-center gap-2 mb-1"><TrendingUp className="w-4 h-4 text-emerald-500" /><p className="text-xs text-slate-500">Доходы</p></div><p className="text-2xl font-bold text-emerald-600">{fmt(finance.total_income)} ₽</p><p className="text-xs text-slate-400">автоматически {fmt(finance.auto_income)} · вручную {fmt(finance.manual_income)}</p></div>
                  <div className="bg-white rounded-2xl p-4 shadow-sm" data-testid="fin-expense"><div className="flex items-center gap-2 mb-1"><TrendingDown className="w-4 h-4 text-rose-500" /><p className="text-xs text-slate-500">Расходы</p></div><p className="text-2xl font-bold text-rose-600">{fmt(finance.total_expense)} ₽</p><p className="text-xs text-slate-400">закупки {fmt(finance.auto_expense)} · вручную {fmt(finance.manual_expense)}</p></div>
                  <div className={`rounded-2xl p-4 shadow-sm text-white ${finance.profit >= 0 ? 'bg-gradient-to-br from-emerald-500 to-teal-600' : 'bg-gradient-to-br from-rose-500 to-red-600'}`} data-testid="fin-profit"><div className="flex items-center gap-2 mb-1"><Wallet className="w-4 h-4 opacity-80" /><p className="text-xs opacity-80">Прибыль</p></div><p className="text-2xl font-bold">{fmt(finance.profit)} ₽</p><p className="text-xs opacity-80">{finance.paid_orders_count} оплач. заказов</p></div>
                </div>
                )}
                {cogs && (
                  <>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
                      <div className="bg-white rounded-2xl p-4 shadow-sm" data-testid="cogs-revenue"><div className="flex items-center gap-2 mb-1"><TrendingUp className="w-4 h-4 text-emerald-500" /><p className="text-xs text-slate-500">Выручка (продажи)</p></div><p className="text-2xl font-bold text-slate-800">{fmt(cogs.total_revenue)} ₽</p><p className="text-xs text-slate-400">{cogs.total_units} шт · {cogs.sales_count} продаж</p></div>
                      <div className="bg-white rounded-2xl p-4 shadow-sm" data-testid="cogs-cost"><div className="flex items-center gap-2 mb-1"><Coins className="w-4 h-4 text-rose-500" /><p className="text-xs text-slate-500">Себестоимость (COGS)</p></div><p className="text-2xl font-bold text-rose-600">{fmt(cogs.total_cogs)} ₽</p></div>
                      <div className={`rounded-2xl p-4 shadow-sm text-white ${cogs.profit >= 0 ? 'bg-gradient-to-br from-emerald-500 to-teal-600' : 'bg-gradient-to-br from-rose-500 to-red-600'}`} data-testid="cogs-profit"><div className="flex items-center gap-2 mb-1"><Wallet className="w-4 h-4 opacity-80" /><p className="text-xs opacity-80">Валовая прибыль</p></div><p className="text-2xl font-bold">{fmt(cogs.profit)} ₽</p></div>
                      <div className="bg-white rounded-2xl p-4 shadow-sm" data-testid="cogs-margin"><div className="flex items-center gap-2 mb-1"><TrendingUp className="w-4 h-4 text-indigo-500" /><p className="text-xs text-slate-500">Маржа</p></div><p className="text-2xl font-bold text-indigo-600">{cogs.margin_percent}%</p></div>
                    </div>

                    <h2 className="text-sm font-bold text-slate-700 mb-3">Прибыль по товарам</h2>
                    <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead className="bg-slate-50 text-slate-500 text-xs uppercase"><tr>
                            <th className="text-left px-4 py-3 font-medium">Товар</th>
                            <th className="text-right px-4 py-3 font-medium">Продано</th>
                            <th className="text-right px-4 py-3 font-medium">Выручка</th>
                            <th className="text-right px-4 py-3 font-medium">Себест.</th>
                            <th className="text-right px-4 py-3 font-medium">Прибыль</th>
                            <th className="text-right px-4 py-3 font-medium">Маржа</th>
                          </tr></thead>
                          <tbody>
                            {cogs.products.length === 0 ? (
                              <tr><td colSpan={6} className="text-center py-10 text-slate-400">Нет продаж за период</td></tr>
                            ) : cogs.products.map(p => (
                              <tr key={p.product_id} className="border-t border-slate-100 hover:bg-slate-50" data-testid={`cogs-row-${p.product_id}`}>
                                <td className="px-4 py-3"><p className="font-medium text-slate-800">{p.product_name}</p><p className="text-xs text-slate-400">{p.product_article}</p></td>
                                <td className="px-4 py-3 text-right text-slate-700">{p.quantity}</td>
                                <td className="px-4 py-3 text-right text-slate-700 whitespace-nowrap">{fmt(p.revenue)} ₽</td>
                                <td className="px-4 py-3 text-right text-slate-500 whitespace-nowrap">{fmt(p.cogs)} ₽</td>
                                <td className={`px-4 py-3 text-right font-semibold whitespace-nowrap ${p.profit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{fmt(p.profit)} ₽</td>
                                <td className="px-4 py-3 text-right text-indigo-600">{p.margin_percent}%</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}
              </>
            )}

            {/* DELIVERY DISPLAY SETTINGS TAB */}
            {tab === 'delivery' && delivery && (
              <>
                <p className="text-sm text-slate-500 mb-5">Настройте, как показывается срок доставки клиентам. Срок рассчитывается автоматически по региону клиента и наличию товара на складах. Даты формируются прибавлением указанных дней к дате заказа.</p>
                <div className="grid lg:grid-cols-3 gap-4">
                  {DELIVERY_STATES.map(st => {
                    const cfg = delivery[st.key] || {};
                    return (
                      <div key={st.key} className="bg-white rounded-2xl shadow-sm p-5" data-testid={`delivery-card-${st.key}`}>
                        <div className="flex items-center gap-2 mb-3">
                          <span className="w-4 h-4 rounded-full" style={{ background: cfg.color }} />
                          <div>
                            <p className="font-semibold text-slate-800">{st.title}</p>
                            <p className="text-[11px] text-slate-400">{st.hint}</p>
                          </div>
                        </div>
                        <label className="block text-xs text-slate-500 mb-1">Подпись (текст статуса)</label>
                        <Input value={cfg.label || ''} onChange={(e) => updDelivery(st.key, 'label', e.target.value)} className="rounded-xl mb-3" data-testid={`delivery-label-${st.key}`} />
                        <label className="block text-xs text-slate-500 mb-1">Цвет</label>
                        <div className="flex items-center gap-2 mb-3">
                          <input type="color" value={cfgColorFallback(cfg.color)} onChange={(e) => updDelivery(st.key, 'color', e.target.value)} className="w-10 h-10 rounded-lg border border-slate-200 cursor-pointer" data-testid={`delivery-color-${st.key}`} />
                          <Input value={cfg.color || ''} onChange={(e) => updDelivery(st.key, 'color', e.target.value)} className="rounded-xl flex-1" />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div><label className="block text-xs text-slate-500 mb-1">Дней (от)</label><Input type="number" min="0" value={cfg.days_min ?? 0} onChange={(e) => updDelivery(st.key, 'days_min', parseInt(e.target.value || '0', 10))} className="rounded-xl" data-testid={`delivery-min-${st.key}`} /></div>
                          <div><label className="block text-xs text-slate-500 mb-1">Дней (до)</label><Input type="number" min="0" value={cfg.days_max ?? 0} onChange={(e) => updDelivery(st.key, 'days_max', parseInt(e.target.value || '0', 10))} className="rounded-xl" data-testid={`delivery-max-${st.key}`} /></div>
                        </div>
                        <div className="mt-3 rounded-lg px-3 py-2 text-xs font-semibold inline-flex items-center gap-1.5" style={{ color: cfg.color, background: (cfg.color || '#000') + '14', border: `1px solid ${(cfg.color || '#000')}55` }}>
                          {cfg.label} · {deliveryPreviewDate(cfg.days_min, cfg.days_max)}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <Button onClick={saveDelivery} disabled={submitting} className="mt-5 bg-teal-500 hover:bg-teal-600 text-white rounded-xl" data-testid="delivery-save-btn">{submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}Сохранить настройки</Button>
              </>
            )}

            {/* FINANCE TAB */}
            {tab === 'finance' && finance && (
              <>
                <div className="flex items-end gap-3 mb-5 flex-wrap">
                  <div><label className="block text-xs text-slate-500 mb-1">С</label><Input type="date" value={finStart} onChange={(e) => setFinStart(e.target.value)} className="rounded-xl" data-testid="fin-start" /></div>
                  <div><label className="block text-xs text-slate-500 mb-1">По</label><Input type="date" value={finEnd} onChange={(e) => setFinEnd(e.target.value)} className="rounded-xl" data-testid="fin-end" /></div>
                  <Button onClick={() => fetchFinance().catch(() => toast.error('Ошибка загрузки финансовых записей'))} className="bg-teal-500 hover:bg-teal-600 text-white rounded-xl" data-testid="fin-apply">Применить</Button>
                  <Button onClick={() => { setFinType('expense'); setFinModal(true); }} variant="outline" className="rounded-xl ml-auto" data-testid="fin-add-btn"><Plus className="w-4 h-4 mr-1" />Запись</Button>
                </div>

                <h2 className="text-sm font-bold text-slate-700 mb-3">Ручные записи</h2>
                <div className="space-y-2">
                  {finance.entries.length === 0 ? (
                    <div className="bg-white rounded-2xl p-8 text-center text-slate-400 shadow-sm">Нет ручных записей за период</div>
                  ) : finance.entries.map(e => (
                    <div key={e.id} className="bg-white rounded-xl p-3 shadow-sm flex items-center justify-between gap-3" data-testid={`fin-entry-${e.id}`}>
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${e.type === 'income' ? 'text-emerald-600 bg-emerald-50' : 'text-rose-600 bg-rose-50'}`}>{e.type === 'income' ? <TrendingUp className="w-5 h-5" /> : <TrendingDown className="w-5 h-5" />}</div>
                        <div>
                          <p className="font-medium text-slate-800 text-sm">{e.category || (e.type === 'income' ? 'Доход' : 'Расход')}</p>
                          <p className="text-xs text-slate-400">{String(e.date).slice(0, 10)}{e.comment ? ` · ${e.comment}` : ''}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <p className={`font-bold ${e.type === 'income' ? 'text-emerald-600' : 'text-rose-600'}`}>{e.type === 'income' ? '+' : '−'}{fmt(e.amount)} ₽</p>
                        <button onClick={() => deleteFin(e.id)} className="text-slate-300 hover:text-rose-500" data-testid={`fin-delete-${e.id}`}><Trash2 className="w-4 h-4" /></button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </motion.div>
        )}
      </div>

      {/* Movement modal */}
      <Dialog open={!!mvModal} onOpenChange={(o) => !o && setMvModal(null)}>
        <DialogContent className="rounded-2xl" data-testid="movement-modal">
          <DialogTitle>{mvModal?.type === 'receipt' ? 'Приход товара' : 'Списание товара'}{mvModal?.bulk ? ' (массово)' : ''}</DialogTitle>
          <DialogDescription>{mvModal?.bulk ? `Будет применено к ${selected.length} товарам` : `${mvModal?.product?.name} · остаток ${mvModal?.product?.stock}`}</DialogDescription>
          <div className="space-y-3 mt-2">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Склад {mvModal?.type === 'writeoff' ? '(списание)' : '(приход)'}</label>
              <select value={mvWarehouse} onChange={(e) => setMvWarehouse(e.target.value)} className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:outline-none focus:border-teal-400" data-testid="mv-warehouse-select">
                <option value="">— выберите склад —</option>
                {warehouses.map(w => <option key={w.id} value={w.id}>{w.name} ({w.region})</option>)}
              </select>
              {mvModal && !mvModal.bulk && mvModal.type === 'writeoff' && mvModal.product?.warehouses?.length > 0 && (
                <p className="text-[11px] text-slate-400 mt-1">На складах: {mvModal.product.warehouses.map(w => `${w.warehouse_name}: ${w.quantity}`).join(', ')}</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Количество</label>
              <Input type="number" min="1" value={mvQty} onChange={(e) => setMvQty(e.target.value)} className="rounded-xl" data-testid="mv-qty-input" />
            </div>
            {mvModal?.type === 'receipt' ? (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Закупочная цена за ед., ₽</label>
                  <Input type="number" min="0" value={mvPrice} onChange={(e) => setMvPrice(e.target.value)} className="rounded-xl" data-testid="mv-price-input" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Поставщик (необязательно)</label>
                  <Input value={mvSupplier} onChange={(e) => setMvSupplier(e.target.value)} className="rounded-xl" data-testid="mv-supplier-input" />
                </div>
              </>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Причина (необязательно)</label>
                <Input value={mvReason} onChange={(e) => setMvReason(e.target.value)} placeholder="Брак, потеря, возврат поставщику..." className="rounded-xl" data-testid="mv-reason-input" />
              </div>
            )}
            <Button onClick={submitMv} disabled={submitting} className={`w-full text-white rounded-xl ${mvModal?.type === 'receipt' ? 'bg-emerald-500 hover:bg-emerald-600' : 'bg-rose-500 hover:bg-rose-600'}`} data-testid="mv-submit-btn">
              {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}{mvModal?.type === 'receipt' ? 'Оформить приход' : 'Списать'}
            </Button>
            <Button variant="outline" onClick={() => setMvModal(null)} className="w-full rounded-xl" data-testid="mv-cancel-btn">Отмена</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Finance entry modal */}
      <Dialog open={finModal} onOpenChange={setFinModal}>
        <DialogContent className="rounded-2xl" data-testid="finance-modal">
          <DialogTitle>Добавить запись</DialogTitle>
          <DialogDescription>Ручной доход или расход</DialogDescription>
          <div className="space-y-3 mt-2">
            <div className="flex gap-2">
              <button onClick={() => setFinType('expense')} className={`flex-1 py-2 rounded-xl text-sm font-medium ${finType === 'expense' ? 'bg-rose-500 text-white' : 'bg-slate-100 text-slate-600'}`} data-testid="fin-type-expense">Расход</button>
              <button onClick={() => setFinType('income')} className={`flex-1 py-2 rounded-xl text-sm font-medium ${finType === 'income' ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-600'}`} data-testid="fin-type-income">Доход</button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Сумма, ₽</label>
              <Input type="number" min="0" value={finAmount} onChange={(e) => setFinAmount(e.target.value)} className="rounded-xl" data-testid="fin-amount-input" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Категория</label>
              <Input value={finCategory} onChange={(e) => setFinCategory(e.target.value)} placeholder="Аренда, зарплата, реклама..." className="rounded-xl" data-testid="fin-category-input" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Комментарий</label>
              <Input value={finComment} onChange={(e) => setFinComment(e.target.value)} className="rounded-xl" data-testid="fin-comment-input" />
            </div>
            <Button onClick={submitFin} disabled={submitting} className="w-full bg-teal-500 hover:bg-teal-600 text-white rounded-xl" data-testid="fin-submit-btn">
              {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}Сохранить
            </Button>
            <Button variant="outline" onClick={() => setFinModal(false)} className="w-full rounded-xl" data-testid="fin-cancel-btn">Отмена</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Warehouse create/edit modal */}
      <Dialog open={!!whForm} onOpenChange={(o) => !o && setWhForm(null)}>
        <DialogContent className="rounded-2xl max-h-[92vh] overflow-y-auto" data-testid="warehouse-modal">
          <DialogTitle>{whForm?.id ? 'Редактировать склад' : 'Новый склад'}</DialogTitle>
          <DialogDescription>Регион обязателен — по нему рассчитывается срок доставки.</DialogDescription>
          <div className="space-y-3 mt-2">
            <div><label className="block text-xs font-medium text-slate-500 mb-1">Название *</label><Input value={whForm?.name || ''} onChange={(e) => setWhForm({ ...whForm, name: e.target.value })} placeholder="Основной склад" className="rounded-xl" data-testid="wh-name-input" /></div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Регион *</label>
              <select value={whForm?.region || ''} onChange={(e) => setWhForm({ ...whForm, region: e.target.value })} className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:outline-none focus:border-teal-400" data-testid="wh-region-select">
                <option value="">— выберите регион —</option>
                {regionsDir.map(r => <option key={r.id} value={r.name}>{r.name}</option>)}
              </select>
              {regionsDir.length === 0 && <p className="text-[11px] text-rose-500 mt-1">Сначала добавьте регион в «Справочник регионов» на вкладке «Склады».</p>}
            </div>
            <div className="rounded-xl border border-teal-100 bg-teal-50/40 p-3" data-testid="wh-delivery-days">
              <p className="text-xs font-semibold text-teal-800 mb-2">Срок доставки с этого склада, дней</p>
              {[['own', 'Клиентам своего региона'], ['other', 'Клиентам других регионов']].map(([k, label]) => (
                <div key={k} className="flex items-center gap-2 mb-1.5">
                  <span className="text-xs text-slate-600 flex-1">{label}</span>
                  <Input type="number" min="0" value={whForm?.[`days_${k}_min`] ?? ''} onChange={(e) => setWhForm({ ...whForm, [`days_${k}_min`]: e.target.value })} className="rounded-lg h-8 w-16 text-center" data-testid={`wh-days-${k}-min`} />
                  <span className="text-slate-400">–</span>
                  <Input type="number" min="0" value={whForm?.[`days_${k}_max`] ?? ''} onChange={(e) => setWhForm({ ...whForm, [`days_${k}_max`]: e.target.value })} className="rounded-lg h-8 w-16 text-center" data-testid={`wh-days-${k}-max`} />
                </div>
              ))}
            </div>
            <div><label className="block text-xs font-medium text-slate-500 mb-1">Адрес (необязательно)</label><Input value={whForm?.address || ''} onChange={(e) => setWhForm({ ...whForm, address: e.target.value })} placeholder="ул. Ленина, 1" className="rounded-xl" data-testid="wh-address-input" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block text-xs font-medium text-slate-500 mb-1">Телефон</label><Input value={whForm?.phone || ''} onChange={(e) => setWhForm({ ...whForm, phone: e.target.value })} placeholder="+7 900 000-00-00" className="rounded-xl" data-testid="wh-phone-input" /></div>
              <div><label className="block text-xs font-medium text-slate-500 mb-1">Часы работы</label><Input value={whForm?.hours || ''} onChange={(e) => setWhForm({ ...whForm, hours: e.target.value })} placeholder="Пн–Пт 9:00–18:00" className="rounded-xl" data-testid="wh-hours-input" /></div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-slate-500">Точка на карте — нажмите на карту</label>
                {(whForm?.lat != null || whForm?.lng != null) && (
                  <button type="button" onClick={() => setWhForm({ ...whForm, lat: null, lng: null })} className="text-[11px] text-rose-500 hover:underline" data-testid="wh-clear-point">Убрать точку</button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 mb-3">
                <label className="text-xs text-slate-600">Широта<Input type="number" step="any" min="-90" max="90" value={whForm?.lat ?? ''} onChange={e => setWhForm({ ...whForm, lat: e.target.value })} /></label>
                <label className="text-xs text-slate-600">Долгота<Input type="number" step="any" min="-180" max="180" value={whForm?.lng ?? ''} onChange={e => setWhForm({ ...whForm, lng: e.target.value })} /></label>
              </div>
              {whForm && <LocationPicker lat={coordinate(whForm.lat, 90)} lng={coordinate(whForm.lng, 180)} onChange={(lat, lng) => setWhForm(prev => ({ ...prev, lat, lng }))} />}
              <p className="text-[11px] text-slate-400 mt-1" data-testid="wh-coords">{coordinate(whForm?.lat, 90) !== null && coordinate(whForm?.lng, 180) !== null ? `Координаты: ${whForm.lat}, ${whForm.lng}` : 'Точка не выбрана — склад будет в списке без метки на карте'}</p>
            </div>
            <label className="flex items-center gap-2 cursor-pointer text-sm text-slate-700">
              <input type="checkbox" checked={whForm?.is_public !== false} onChange={(e) => setWhForm({ ...whForm, is_public: e.target.checked })} className="w-4 h-4 accent-teal-500" data-testid="wh-public-toggle" />
              Показывать клиентам на карте складов
            </label>
            <Button onClick={saveWarehouse} disabled={submitting} className="w-full bg-teal-500 hover:bg-teal-600 text-white rounded-xl" data-testid="wh-save-btn">{submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}Сохранить</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Transfer modal */}
      <Dialog open={!!transferModal} onOpenChange={(o) => !o && setTransferModal(null)}>
        <DialogContent className="rounded-2xl" data-testid="transfer-modal">
          <DialogTitle>Перемещение товара</DialogTitle>
          <DialogDescription>{transferModal?.product?.name}</DialogDescription>
          <div className="space-y-3 mt-2">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Со склада</label>
              <select value={trFrom} onChange={(e) => setTrFrom(e.target.value)} className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:outline-none focus:border-blue-400" data-testid="tr-from">
                <option value="">— откуда —</option>
                {(transferModal?.product?.warehouses || []).map(w => <option key={w.warehouse_id} value={w.warehouse_id}>{w.warehouse_name} ({w.region}) · {w.quantity} шт.</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">На склад</label>
              <select value={trTo} onChange={(e) => setTrTo(e.target.value)} className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:outline-none focus:border-blue-400" data-testid="tr-to">
                <option value="">— куда —</option>
                {warehouses.filter(w => w.id !== trFrom).map(w => <option key={w.id} value={w.id}>{w.name} ({w.region})</option>)}
              </select>
            </div>
            <div><label className="block text-xs font-medium text-slate-500 mb-1">Количество</label><Input type="number" min="1" value={trQty} onChange={(e) => setTrQty(e.target.value)} className="rounded-xl" data-testid="tr-qty" /></div>
            <Button onClick={submitTransfer} disabled={submitting} className="w-full bg-blue-500 hover:bg-blue-600 text-white rounded-xl" data-testid="tr-submit">{submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <ArrowRightLeft className="w-4 h-4 mr-2" />}Переместить</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Receipt detail modal */}
      <Dialog open={!!receiptDetail} onOpenChange={(o) => !o && setReceiptDetail(null)}>
        <DialogContent className="rounded-2xl max-w-2xl max-h-[85vh] overflow-y-auto" data-testid="receipt-detail-modal">
          <DialogTitle>Приёмка {receiptDetail?.number}</DialogTitle>
          <DialogDescription>{receiptDetail ? `${String(receiptDetail.date).slice(0, 10)}${receiptDetail.supplier ? ` · ${receiptDetail.supplier}` : ''}${receiptDetail.comment ? ` · ${receiptDetail.comment}` : ''}` : ''}</DialogDescription>
          {receiptDetail && (
            <div className="mt-2">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-slate-500 text-xs uppercase"><tr><th className="text-left py-2">Товар</th><th className="text-right py-2">Кол-во</th><th className="text-right py-2">Розница</th><th className="text-right py-2">Опт</th><th className="text-right py-2">Закуп.</th><th className="text-right py-2">Сумма</th></tr></thead>
                  <tbody>
                    {(receiptDetail.items || []).map((it, i) => (
                      <tr key={i} className="border-t border-slate-100">
                        <td className="py-2"><p className="font-medium text-slate-800">{it.product_name}</p><p className="text-xs text-slate-400">{it.product_article} · {it.stock_before} → {it.stock_after}</p></td>
                        <td className="py-2 text-right text-slate-700">{it.quantity}</td>
                        <td className="py-2 text-right text-slate-700 whitespace-nowrap">{it.price != null ? `${fmt(it.price)} ₽` : '—'}</td>
                        <td className="py-2 text-right text-slate-500 whitespace-nowrap">{it.wholesale_price != null ? `${fmt(it.wholesale_price)} ₽` : '—'}</td>
                        <td className="py-2 text-right text-slate-500 whitespace-nowrap">{fmt(it.unit_cost)} ₽</td>
                        <td className="py-2 text-right font-medium text-slate-700 whitespace-nowrap">{fmt(it.line_cost)} ₽</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between mt-4 pt-4 border-t border-slate-100 text-sm">
                <span className="text-slate-500">Позиций: <b className="text-slate-800">{receiptDetail.positions}</b> · Единиц: <b className="text-slate-800">{receiptDetail.total_units}</b></span>
                <span className="text-slate-500">Итого: <b className="text-emerald-600">{fmt(receiptDetail.total_cost)} ₽</b></span>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
