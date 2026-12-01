import { getWorkspacePreferences } from '../lib/workspacePreferences';
import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { useLive } from '../lib/live';
import { motion } from 'framer-motion';
import { Users, Package, ShoppingBag, User, Plus, Pencil, Trash2, Save, Eye, FolderOpen, Megaphone, Upload, MessageCircle, Send, BarChart3, Download, Pin, Tag, X, Copy, Gift, ChevronDown, ChevronUp, Paperclip, Play, ZoomIn, ZoomOut, Settings, CreditCard, FileText, ScrollText, RotateCcw, Merge, Truck, ListChecks, Warehouse, LayoutDashboard, Search } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Tabs, TabsContent } from '../components/ui/tabs';
import { PaymentAdjustmentsSection } from '../components/admin/PaymentAdjustmentsSection';
import { AiBulkDescriptions } from '../components/admin/AiBulkDescriptions';
import RichTextEditor from '../components/RichTextEditor';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { toast } from 'sonner';
import UserAnalyticsModal from '../components/UserAnalyticsModal';
import { computeDiscount, formatDiscountBadge } from '../utils/productHelpers';

// Import admin tab components
import {
  PromoTab,
  TelegramTab,
  StatsTab,
  DiscountsTab,
  DiscountsPromoTab,
  TermsTab,
  NotificationsTab,
  PartnersTab,
  PaymentsTab,
  CRMTab,
  MarketingTab,
  SettingsTab,
  LogsTab,
  BonusTab
} from '../components/admin';
import NewsTab from '../components/admin/NewsTab';
import { SiteNotificationsTab } from '../components/admin/SettingsTab';
import AdminWarehousePage from './AdminWarehousePage';
import AdminDashboard from '../components/admin/AdminDashboard';
import AdminAnalyticsBar from '../components/admin/AdminAnalyticsBar';
import { AttentionBlock } from '../components/admin/AdminNav';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

// Admin Image Lightbox Component
const AdminImageLightbox = ({ src, onClose }) => {
  const [scale, setScale] = useState(1);
  
  const handleZoomIn = () => setScale(prev => Math.min(prev + 0.25, 3));
  const handleZoomOut = () => setScale(prev => Math.max(prev - 0.25, 0.5));
  
  return (
    <div 
      className="fixed inset-0 bg-black/90 z-[100] flex items-center justify-center"
      onClick={onClose}
    >
      <button 
        onClick={onClose}
        className="absolute top-4 right-4 text-white hover:bg-white/20 p-2 rounded-full transition-colors z-10"
      >
        <X className="w-8 h-8" />
      </button>
      
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-3 bg-white/10 backdrop-blur-sm px-4 py-2 rounded-full z-10">
        <button 
          onClick={(e) => { e.stopPropagation(); handleZoomOut(); }}
          className="text-white hover:bg-white/20 p-2 rounded-full transition-colors"
          disabled={scale <= 0.5}
        >
          <ZoomOut className="w-5 h-5" />
        </button>
        <span className="text-white text-sm font-medium w-16 text-center">{Math.round(scale * 100)}%</span>
        <button 
          onClick={(e) => { e.stopPropagation(); handleZoomIn(); }}
          className="text-white hover:bg-white/20 p-2 rounded-full transition-colors"
          disabled={scale >= 3}
        >
          <ZoomIn className="w-5 h-5" />
        </button>
      </div>
      
      <img 
        src={src} 
        alt="Увеличенное изображение"
        className="max-w-[90vw] max-h-[85vh] object-contain transition-transform duration-200"
        style={{ transform: `scale(${scale})` }}
        onClick={(e) => e.stopPropagation()}
      />
    </div>
  );
};

// Admin Video Lightbox Component
const AdminVideoLightbox = ({ src, onClose }) => {
  return (
    <div 
      className="fixed inset-0 bg-black/90 z-[100] flex items-center justify-center"
      onClick={onClose}
    >
      <button 
        onClick={onClose}
        className="absolute top-4 right-4 text-white hover:bg-white/20 p-2 rounded-full transition-colors z-10"
      >
        <X className="w-8 h-8" />
      </button>
      
      <div 
        className="w-[90vw] max-w-4xl aspect-video"
        onClick={(e) => e.stopPropagation()}
      >
        <video 
          src={src} 
          controls
          autoPlay
          className="w-full h-full rounded-lg bg-black"
        >
          Ваш браузер не поддерживает видео
        </video>
      </div>
    </div>
  );
};

export default function AdminPage({ section = 'products', crmView, bonusView, notificationView = 'all' }) {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [categoriesColumns, setCategoriesColumns] = useState(4);
  const [selectedCategoryId, setSelectedCategoryId] = useState(null); // For filtering products by category
  // Admin catalog filter/sort
  const [catSearch, setCatSearch] = useState('');
  const [catSort, setCatSort] = useState('name');
  const [catFilters, setCatFilters] = useState({ inStock: false, discount: false, original: false, bonus: false, manufacturer: '' });
  const [users, setUsers] = useState([]);
  const [orders, setOrders] = useState([]);
  const [promoBanner, setPromoBanner] = useState({ enabled: false, text: '', link: '', bg_color: '#e8f7f0', repeat_interval_minutes: 1440, height: 40, image: null, image_position: 'left' });
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const productFileRef = useRef(null);
  const categoryFileRef = useRef(null);
  const promoFileRef = useRef(null);
  const importFileRef = useRef(null);
  const [editingCategory, setEditingCategory] = useState(null);
  const [isNewProduct, setIsNewProduct] = useState(false);
  const [isNewCategory, setIsNewCategory] = useState(false);
  const [viewingOrder, setViewingOrder] = useState(null);
  const [analyticsUser, setAnalyticsUser] = useState(null);
  
  // Theme
  const { isDark } = useTheme();
  

  
  // New states
  const [telegramSettings, setTelegramSettings] = useState({ enabled: false, bot_token: '', chat_id: '' });
  const [chats, setChats] = useState([]);
  const [selectedChat, setSelectedChat] = useState(null);
  const [chatMessages, setChatMessages] = useState([]);
  const [newAdminMessage, setNewAdminMessage] = useState('');
  const [extendedStats, setExtendedStats] = useState(null);
  const [statsPeriod, setStatsPeriod] = useState(() => getWorkspacePreferences('analytics').salesPeriod);
  
  // Lightbox states for admin chat
  const [adminLightboxImage, setAdminLightboxImage] = useState(null);
  const [adminLightboxVideo, setAdminLightboxVideo] = useState(null);
  
  // User management states
  const [editingUser, setEditingUser] = useState(null);
  const [isNewUser, setIsNewUser] = useState(false);
  
  // Order management states  
  const [editingOrder, setEditingOrder] = useState(null);
  const [selectedOrderIds, setSelectedOrderIds] = useState([]);
  const [fulfillingOrder, setFulfillingOrder] = useState(null);
  const [fulfillDraft, setFulfillDraft] = useState({});
  
  // Bonus program states - Multiple programs
  const [bonusPrograms, setBonusPrograms] = useState([]);
  const [editingProgram, setEditingProgram] = useState(null);
  const [isNewProgram, setIsNewProgram] = useState(false);
  const [selectedProgramId, setSelectedProgramId] = useState(null);
  const [programUsers, setProgramUsers] = useState([]);
  const [bonusHistory, setBonusHistory] = useState([]);
  
  // Bonus states
  const [prizeRedemptions, setPrizeRedemptions] = useState([]);
  const [pointsModal, setPointsModal] = useState(null); // { action: 'add'|'remove', userId, userName, programId }
  const bonusImageFileRef = useRef(null);
  const bonusBannerFileRef = useRef(null);
  
  // Partners states
  const [partners, setPartners] = useState([]);
  const [editingPartner, setEditingPartner] = useState(null);
  const [isNewPartner, setIsNewPartner] = useState(false);
  const partnerImageRef = useRef(null);
  const [partnerImageUploading, setPartnerImageUploading] = useState(false);
  
  // User details expansion
  const [expandedUserId, setExpandedUserId] = useState(null);
  const [paymentSettings, setPaymentSettings] = useState({ 
    card_discount: 0, cash_discount: 0,
    card_enabled: true, cash_enabled: true
  });
  const [newsList, setNewsList] = useState([]);
  const [editingNews, setEditingNews] = useState(null);
  const [newsForm, setNewsForm] = useState({ title: '', content: '', image_url: '' });
  const [userDetails, setUserDetails] = useState(null);
  const [loadingUserDetails, setLoadingUserDetails] = useState(false);
  
  // Admin chat file upload
  const adminChatFileRef = useRef(null);
  const [adminChatUploading, setAdminChatUploading] = useState(false);

  // Terms of Service state
  const [termsSections, setTermsSections] = useState([]);
  const [termsSaving, setTermsSaving] = useState(false);

  // Prepayment settings state
  const [prepaymentSettings, setPrepaymentSettings] = useState({
    prepayment_enabled: true,
    min_topup_amount: 500,
    max_topup_amount: 100000
  });

  // Email notifications state
  const [notificationSettings, setNotificationSettings] = useState({
    order_status_enabled: true,
    promotions_enabled: true,
    order_confirmation_enabled: true,
    resend_configured: false
  });
  const [testEmail, setTestEmail] = useState('');
  const [bulkEmailForm, setBulkEmailForm] = useState({ subject: '', html_content: '' });
  const [sendingEmail, setSendingEmail] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate('/login');
      return;
    }
    if (user.role !== 'admin') {
      toast.error('Доступ запрещён');
      navigate('/');
      return;
    }
    fetchData();
  }, [user, authLoading, section, notificationView]);

  const loadedOnceRef = useRef(false);
  const fetchData = async (refresh = false) => {
    const get = async (path, apply) => apply((await axios.get(API + path)).data);
    const requests = [];
    const load = (path, apply) => requests.push(get(path, apply));
    if (section === 'products') {
      load('/products', setProducts);
      load('/categories', setCategories);
      load('/categories/display-settings', data => setCategoriesColumns(data?.columns_count || 4));
    }
    if (['crm', 'bonus', 'notifications'].includes(section)) load('/admin/users', setUsers);
    if (section === 'crm') load('/admin/stats', setStats);
    if (section === 'bonus') {
      load('/admin/bonus/programs', data => setBonusPrograms(Array.isArray(data) ? data : data.programs || []));
      load('/admin/prize-redemptions', data => setPrizeRedemptions(data?.redemptions || []));
    }
    if (section === 'news') load('/admin/news', setNewsList);
    if (section === 'partners') load('/partners', setPartners);
    if (section === 'terms' && !refresh) load('/admin/terms', data => setTermsSections(data?.sections || []));
    if (section === 'promo' && !refresh) load('/promo-banner', setPromoBanner);
    if (['payments', 'promotions'].includes(section) && !refresh) load('/admin/payment-settings', setPaymentSettings);
    if (section === 'payments' && !refresh) load('/admin/prepayment-settings', setPrepaymentSettings);
    if (section === 'notifications' && !refresh) {
      load('/admin/notification-settings', setNotificationSettings);
      if (notificationView === 'channels') load('/admin/telegram-settings', setTelegramSettings);
    }
    const results = await Promise.allSettled(requests);
    if (!refresh && results.some(result => result.status === 'rejected')) toast.error('Не удалось загрузить часть данных');
    loadedOnceRef.current = true;
    setLoading(false);
  };
  useLive(() => { if (loadedOnceRef.current) fetchData(true); }, 15000, user?.role === 'admin');

  const formatPrice = (price) => new Intl.NumberFormat('ru-RU').format(price);
  
  const formatDate = (dateStr) => new Date(dateStr).toLocaleDateString('ru-RU', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });

  // Product handlers
  const handleSaveProduct = async () => {
    if (!editingProduct.name || !editingProduct.article || !editingProduct.price) {
      toast.error('Заполните обязательные поля');
      return;
    }

    // Discounts & promo are managed exclusively in the "Скидки и акции" tab.
    // Strip those fields here so a catalog save never overwrites them with stale values.
    const {
      discount_active, discount_type, discount_value, discount_label, discount_description,
      discount_until, discount_tiers, promo_allocated_stock, promo_remaining_stock,
      ...productFields
    } = editingProduct;

    const payload = {
      ...productFields,
      delivery_days: Math.max(0, parseInt(editingProduct.delivery_days) || 0),
    };

    try {
      if (isNewProduct) {
        const res = await axios.post(`${API}/products`, payload);
        // Real-time update: add to local state
        setProducts(prev => [...prev, res.data]);
        toast.success('Товар создан');
      } else {
        const res = await axios.put(`${API}/products/${editingProduct.id}`, payload);
        // Real-time update: update in local state
        setProducts(prev => prev.map(p => p.id === editingProduct.id ? res.data : p));
        toast.success('Товар обновлён');
      }
      setEditingProduct(null);
    } catch (err) {
      toast.error('Ошибка сохранения');
    }
  };

  const handleDeleteProduct = async (productId) => {
    if (!window.confirm('Удалить товар?')) return;
    
    try {
      await axios.delete(`${API}/products/${productId}`);
      // Real-time update: remove from local state
      setProducts(prev => prev.filter(p => p.id !== productId));
      toast.success('Товар удалён');
    } catch (err) {
      toast.error('Ошибка удаления');
    }
  };

  // File upload handler
  const handleFileUpload = async (file, type) => {
    if (!file) return null;
    
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      
      const res = await axios.post(`${API}/upload`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      
      // Cloudinary returns full URL, use it directly
      const url = res.data.url;
      toast.success('Изображение загружено');
      return url;
    } catch (err) {
      toast.error('Ошибка загрузки: ' + (err.response?.data?.detail || 'Неизвестная ошибка'));
      return null;
    } finally {
      setUploading(false);
    }
  };


  const handleCategoryImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (file) {
      const url = await handleFileUpload(file, 'category');
      if (url) {
        setEditingCategory({ ...editingCategory, image_url: url });
      }
    }
  };

  const handlePromoImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (file) {
      const url = await handleFileUpload(file, 'promo');
      if (url) {
        setPromoBanner({ ...promoBanner, image: url });
      }
    }
  };

  const openNewProduct = () => {
    setIsNewProduct(true);
    setEditingProduct({
      name: '',
      article: '',
      manufacturer: '',
      category_id: '',
      price: 0,
      purchase_price: 0,
      manual_available: true,
      stock: 0,
      delivery_days: 3,
      warehouse: '',
      description: '',
      image_url: '',
      images: [],
      cross_articles: '',
      is_original: false,
      has_guarantee: false,
      bonus_eligible: true,
      discount_active: false,
      discount_type: 'percent',
      discount_value: 0,
      discount_label: '',
      discount_description: '',
      discount_until: null
    });
  };

  const openEditProduct = (product) => {
    setIsNewProduct(false);
    setEditingProduct({ 
      ...product, 
      cross_articles: product.cross_articles || '',
      images: product.images || []
    });
  };

  // Multiple image upload handler
  const handleMultipleImageUpload = async (files) => {
    if (!files || files.length === 0) return;
    
    setUploading(true);
    const uploadedUrls = [];
    
    try {
      for (const file of files) {
        const formData = new FormData();
        formData.append('file', file);
        
        const res = await axios.post(`${API}/upload`, formData, {
          headers: { 'Content-Type': 'multipart/form-data' }
        });
        
        // Cloudinary returns full URL directly
        const url = res.data.url;
        uploadedUrls.push(url);
      }
      
      // Add to existing images
      const currentImages = editingProduct.images || [];
      const newImages = [...currentImages, ...uploadedUrls];
      
      // Set first image as main if none exists
      const mainImage = editingProduct.image_url || uploadedUrls[0];
      
      setEditingProduct({ 
        ...editingProduct, 
        images: newImages,
        image_url: mainImage
      });
      
      toast.success(`Загружено ${uploadedUrls.length} изображений`);
    } catch (err) {
      toast.error('Ошибка загрузки изображений');
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveImage = (imageUrl) => {
    const newImages = (editingProduct.images || []).filter(img => img !== imageUrl);
    const newMainImage = editingProduct.image_url === imageUrl 
      ? (newImages[0] || '') 
      : editingProduct.image_url;
    
    setEditingProduct({
      ...editingProduct,
      images: newImages,
      image_url: newMainImage
    });
  };

  const handleSetMainImage = (imageUrl) => {
    setEditingProduct({
      ...editingProduct,
      image_url: imageUrl
    });
    toast.success('Главное изображение установлено');
  };

  // User management handlers
  const openNewUser = () => {
    setIsNewUser(true);
    setEditingUser({
      email: '',
      password: '',
      name: '',
      phone: '',
      address: '',
      role: 'user'
    });
  };

  const openEditUser = (u) => {
    setIsNewUser(false);
    setEditingUser({ ...u, password: '', deferral_days: u.credit_term_days ?? u.deferral_days ?? null });
  };

  const handleSaveUser = async () => {
    try {
      if (isNewUser) {
        const res = await axios.post(`${API}/admin/users`, editingUser);
        setUsers([...users, { ...editingUser, id: res.data.id, total_orders: 0, total_spent: 0 }]);
        toast.success('Пользователь создан');
      } else {
        // Send only editable fields
        const { email, name, phone, address, address_comment, role, customer_status, password } = editingUser;
        const payload = { email, name, phone, address, address_comment, role, customer_status };
        if (password) payload.password = password;
        const res = await axios.put(`${API}/admin/users/${editingUser.id}`, payload);
        setUsers(users.map(u => u.id === editingUser.id ? { ...u, ...res.data } : u));
        toast.success('Пользователь обновлён');
      }
      setEditingUser(null);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Ошибка сохранения');
    }
  };

  const handleDeleteUser = async (userId) => {
    if (!window.confirm('Удалить пользователя?')) return;
    try {
      await axios.delete(`${API}/admin/users/${userId}`);
      setUsers(users.filter(u => u.id !== userId));
      toast.success('Пользователь удалён');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Ошибка удаления');
    }
  };

  const handleEditUser = (user) => {
    setEditingUser({ ...user });
  };

  const handleBlockUser = async (userId, currentBlocked) => {
    const action = currentBlocked ? 'разблокировать' : 'заблокировать';
    if (!window.confirm(`Вы уверены, что хотите ${action} пользователя?`)) return;
    try {
      const res = await axios.post(`${API}/admin/users/${userId}/block`);
      setUsers(users.map(u => u.id === userId ? { ...u, blocked: res.data.blocked } : u));
      toast.success(res.data.blocked ? 'Пользователь заблокирован' : 'Пользователь разблокирован');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Ошибка');
    }
  };

  // Order management handlers
  const openEditOrder = (order) => {
    setEditingOrder({ ...order });
  };

  const handleSaveOrder = async () => {
    try {
      const res = await axios.put(`${API}/admin/orders/${editingOrder.id}`, {
        status: editingOrder.status,
        full_name: editingOrder.full_name,
        address: editingOrder.address,
        phone: editingOrder.phone,
        comment: editingOrder.comment,
        created_at: editingOrder.created_at,
        items: editingOrder.items
      });
      setOrders(orders.map(o => o.id === editingOrder.id ? res.data : o));      setEditingOrder(null);
      toast.success('Заказ обновлён');
    } catch (err) {
      toast.error('Ошибка сохранения');
    }
  };

  const handleUpdateOrderItem = (index, field, value) => {
    const newItems = [...editingOrder.items];
    newItems[index] = { ...newItems[index], [field]: field === 'price' || field === 'quantity' ? Number(value) : value };
    setEditingOrder({ ...editingOrder, items: newItems });
  };

  const calculateOrderTotal = (items) => {
    return items.reduce((sum, item) => sum + (item.price * item.quantity), 0);
  };

  const handleDeleteOrder = async (orderId) => {
    if (!window.confirm('Удалить заказ?')) return;
    try {
      await axios.delete(`${API}/admin/orders/${orderId}`);
      setOrders(orders.filter(o => o.id !== orderId));
      setViewingOrder(null);
      toast.success('Заказ удалён');
    } catch (err) {
      toast.error('Ошибка удаления');
    }
  };

  const toggleOrderSelection = (id) => {
    setSelectedOrderIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const handleMergeOrders = async () => {
    if (selectedOrderIds.length < 2) {
      toast.error('Выберите минимум 2 заказа');
      return;
    }
    const selected = orders.filter(o => selectedOrderIds.includes(o.id));
    const userIds = new Set(selected.map(o => o.user_id));
    if (userIds.size !== 1) {
      toast.error('Заказы должны принадлежать одному клиенту');
      return;
    }
    const completed = selected.find(o => ['completed', 'выполнен', 'delivered'].includes((o.status || '').toLowerCase()));
    if (completed) {
      toast.error('Нельзя объединить выполненный заказ');
      return;
    }
    if (!window.confirm(`Объединить ${selectedOrderIds.length} заказов в один? Исходные будут удалены.`)) return;
    try {
      const res = await axios.post(`${API}/admin/orders/merge`, { order_ids: selectedOrderIds });
      toast.success(`Заказы объединены → #${res.data.order.id.slice(0, 8)}`);
      setSelectedOrderIds([]);
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Ошибка объединения');
    }
  };

  const openFulfillModal = (order) => {
    setFulfillingOrder(order);
    const draft = {};
    (order.items || []).forEach(it => {
      draft[it.product_id] = Number(it.quantity_fulfilled || 0);
    });
    setFulfillDraft(draft);
  };

  const handleSaveFulfill = async () => {
    if (!fulfillingOrder) return;
    const items = Object.entries(fulfillDraft).map(([pid, qf]) => ({ product_id: pid, quantity_fulfilled: Number(qf) || 0 }));
    try {
      const res = await axios.patch(`${API}/admin/orders/${fulfillingOrder.id}/fulfill`, { items });
      toast.success(`Сохранено. Статус: ${res.data.status}`);
      setFulfillingOrder(null);
      setFulfillDraft({});
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Ошибка сохранения');
    }
  };

  // Category handlers
  const handleSaveCategory = async () => {
    if (!editingCategory.name) {
      toast.error('Введите название категории');
      return;
    }

    try {
      if (isNewCategory) {
        const res = await axios.post(`${API}/categories`, editingCategory);
        // Real-time update: add to local state
        setCategories(prev => [...prev, res.data]);
        toast.success('Категория создана');
      } else {
        const res = await axios.put(`${API}/categories/${editingCategory.id}`, editingCategory);
        // Real-time update: update in local state
        setCategories(prev => prev.map(c => c.id === editingCategory.id ? res.data : c));
        toast.success('Категория обновлена');
      }
      setEditingCategory(null);
    } catch (err) {
      toast.error('Ошибка сохранения');
    }
  };

  const handleDeleteCategory = async (categoryId) => {
    if (!window.confirm('Удалить категорию? Товары из этой категории останутся без категории.')) return;
    
    try {
      await axios.delete(`${API}/categories/${categoryId}`);
      // Real-time update: remove from local state
      setCategories(prev => prev.filter(c => c.id !== categoryId));
      // Also update products to remove category reference
      setProducts(prev => prev.map(p => p.category_id === categoryId ? {...p, category_id: null} : p));
      toast.success('Категория удалена');
    } catch (err) {
      toast.error('Ошибка удаления');
    }
  };

  const persistCategoriesOrder = async (orderedIds, columnsCount = null) => {
    try {
      await axios.post(`${API}/categories/reorder`, {
        ordered_ids: orderedIds,
        columns_count: columnsCount,
      });
    } catch (err) {
      toast.error('Не удалось сохранить порядок');
    }
  };

  const moveCategory = (categoryId, direction) => {
    const list = [...categories];
    const idx = list.findIndex((c) => c.id === categoryId);
    if (idx < 0) return;
    const swap = direction === 'up' ? idx - 1 : idx + 1;
    if (swap < 0 || swap >= list.length) return;
    [list[idx], list[swap]] = [list[swap], list[idx]];
    list.forEach((c, i) => (c.display_order = i));
    setCategories(list);
    persistCategoriesOrder(list.map((c) => c.id));
  };

  const updateCategoriesColumns = (cols) => {
    setCategoriesColumns(cols);
    persistCategoriesOrder(categories.map((c) => c.id), cols);
  };

  const openNewCategory = () => {
    setIsNewCategory(true);
    setEditingCategory({ name: '', image_url: '' });
  };

  const openEditCategory = (category) => {
    setIsNewCategory(false);
    setEditingCategory({ ...category });
  };

  // Promo banner handler
  const handleSavePromoBanner = async () => {
    try {
      await axios.put(`${API}/admin/promo-banner`, promoBanner);
      toast.success('Баннер обновлён');
    } catch (err) {
      toast.error('Ошибка сохранения');
    }
  };

  // Telegram handlers
  const handleSaveTelegram = async () => {
    try {
      await axios.put(`${API}/admin/telegram-settings`, telegramSettings);
      toast.success('Настройки Telegram сохранены');
    } catch (err) {
      toast.error('Ошибка сохранения');
    }
  };

  const handleTestTelegram = async () => {
    try {
      await axios.post(`${API}/admin/telegram-test`);
      toast.success('Тестовое сообщение отправлено!');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Ошибка отправки');
    }
  };

  // Chat handlers
  const fetchChatMessages = async (chatId) => {
    try {
      const res = await axios.get(`${API}/admin/chats/${chatId}/messages`);
      setChatMessages(res.data.messages || []);
      // Refresh chats to update unread count
      const chatsRes = await axios.get(`${API}/admin/chats`);
      setChats(chatsRes.data);
    } catch (err) {
      console.error('Failed to fetch chat messages', err);
    }
  };

  const handleSelectChat = (chat) => {
    setSelectedChat(chat);
    fetchChatMessages(chat.id);
  };

  const handleSendAdminMessage = async () => {
    if (!newAdminMessage.trim() || !selectedChat) return;
    
    try {
      await axios.post(`${API}/admin/chats/${selectedChat.id}/send`, { text: newAdminMessage });
      setNewAdminMessage('');
      fetchChatMessages(selectedChat.id);
    } catch (err) {
      toast.error('Ошибка отправки');
    }
  };
  
  const handleAdminChatFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !selectedChat) return;

    setAdminChatUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const { data } = await axios.post(`${API}/chat/upload`, formData);
      await axios.post(`${API}/admin/chats/${selectedChat.id}/send`, {
        text: '', file_url: data.url, filename: data.filename,
        message_type: data.is_image ? 'image' : data.is_video ? 'video' : 'file',
      });
      fetchChatMessages(selectedChat.id);
      toast.success('Файл отправлен');
    } catch (err) {
      console.error('Failed to upload file', err);
      toast.error('Ошибка загрузки файла');
    } finally {
      setAdminChatUploading(false);
      if (adminChatFileRef.current) adminChatFileRef.current.value = '';
    }
  };

  // Partner image upload
  const handlePartnerImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setPartnerImageUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      
      const res = await axios.post(`${API}/admin/partners/upload-image`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      // Update editingPartner with new image URL
      setEditingPartner(prev => ({ ...prev, image_url: res.data.url }));
      toast.success('Изображение загружено');
    } catch (err) {
      console.error('Failed to upload partner image', err);
      toast.error('Ошибка загрузки изображения');
    } finally {
      setPartnerImageUploading(false);
      if (partnerImageRef.current) partnerImageRef.current.value = '';
    }
  };

  // Extended stats
  const fetchExtendedStats = async (period) => {
    try {
      const res = await axios.get(`${API}/admin/stats/extended?period=${period}`);
      setExtendedStats(Array.isArray(res.data) ? false : res.data);
    } catch (err) {
      setExtendedStats(false);
    }
  };

  useEffect(() => {
    if (user?.role === 'admin' && !authLoading && section === 'stats') {
      fetchExtendedStats(statsPeriod);
    }
  }, [statsPeriod, user, authLoading, section]);





  // Order handlers
  const handleUpdateOrderStatus = async (orderId, status) => {
    try {
      await axios.put(`${API}/admin/orders/${orderId}/status?status=${status}`);
      toast.success('Статус обновлён');
      
      // Update local state without full page reload
      setOrders(prevOrders => 
        prevOrders.map(order => 
          order.id === orderId ? { ...order, status } : order
        )
      );
      
      // Update viewing order if it's open
      if (viewingOrder?.id === orderId) {
        setViewingOrder({ ...viewingOrder, status });
      }
    } catch (err) {
      toast.error('Ошибка обновления статуса');
    }
  };

  const STATUS_OPTIONS = [
    { value: 'pending', label: 'Ожидает', color: 'bg-yellow-100 text-yellow-800' },
    { value: 'processing', label: 'В обработке', color: 'bg-blue-100 text-blue-800' },
    { value: 'shipped', label: 'Отправлен', color: 'bg-purple-100 text-purple-800' },
    { value: 'delivered', label: 'Доставлен', color: 'bg-green-100 text-green-800' },
    { value: 'cancelled', label: 'Отменён', color: 'bg-red-100 text-red-800' }
  ];


  // Handler functions for refactored components
  
  // Payment settings handlers
  const [aiDescLoading, setAiDescLoading] = useState(false);
  const generateAiDescription = async () => {
    if (!editingProduct?.name?.trim()) { toast.error('Сначала укажите название товара'); return; }
    if (editingProduct.description?.trim() && !window.confirm('Заменить текущее описание текстом от ИИ?')) return;
    setAiDescLoading(true);
    try {
      const res = await axios.post(`${API}/admin/ai/product-description`, {
        name: editingProduct.name, article: editingProduct.article || '', manufacturer: editingProduct.manufacturer || '',
        cross_articles: editingProduct.cross_articles || '',
        category: categories.find((c) => c.id === editingProduct.category_id)?.name || '',
      });
      setEditingProduct((prev) => ({ ...prev, description: res.data.description }));
      toast.success('Описание готово — проверьте текст перед сохранением');
    } catch (err) { toast.error(err.response?.data?.detail || 'Не удалось получить описание'); }
    finally { setAiDescLoading(false); }
  };

  const handleSavePaymentSettings = async () => {
    try {
      await axios.put(`${API}/admin/payment-settings`, paymentSettings);
      toast.success('Настройки оплаты сохранены');
    } catch (err) { toast.error('Ошибка сохранения'); }
  };

  // Terms handlers
  const handleSaveTerms = async () => {
    setTermsSaving(true);
    try {
      await axios.put(`${API}/admin/terms`, { sections: termsSections });
      toast.success('Правила сохранены');
    } catch (err) {
      toast.error('Ошибка сохранения');
    } finally {
      setTermsSaving(false);
    }
  };

  const handleResetTerms = async () => {
    if (window.confirm('Сбросить правила к значениям по умолчанию?')) {
      try {
        await axios.post(`${API}/admin/terms/reset`);
        const termsRes = await axios.get(`${API}/admin/terms`);
        setTermsSections(termsRes.data.sections || []);
        toast.success('Правила сброшены');
      } catch (err) {
        toast.error('Ошибка сброса');
      }
    }
  };

  // Prepayment settings handler
  const handleSavePrepaymentSettings = async () => {
    try {
      await axios.put(`${API}/admin/prepayment-settings`, prepaymentSettings);
      toast.success('Настройки предоплаты сохранены');
    } catch (err) {
      toast.error('Ошибка сохранения');
    }
  };

  // Notification handlers
  const handleSaveNotificationSettings = async () => {
    try {
      await axios.put(`${API}/admin/notification-settings`, {
        order_status_enabled: notificationSettings.order_status_enabled,
        promotions_enabled: notificationSettings.promotions_enabled,
        order_confirmation_enabled: notificationSettings.order_confirmation_enabled
      });
      toast.success('Настройки сохранены');
    } catch (err) {
      toast.error('Ошибка сохранения');
    }
  };

  const handleSendTestEmail = async () => {
    if (!testEmail) {
      toast.error('Введите email');
      return;
    }
    setSendingEmail(true);
    try {
      await axios.post(`${API}/admin/email/test`, { email: testEmail });
      toast.success(`Тестовое письмо отправлено на ${testEmail}`);
      setTestEmail('');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Ошибка отправки');
    } finally {
      setSendingEmail(false);
    }
  };

  const handleSendBulkEmail = async (userIds = null) => {
    if (!bulkEmailForm.subject || !bulkEmailForm.html_content) {
      toast.error('Заполните тему и содержание письма');
      return;
    }
    const count = userIds ? userIds.length : users.length;
    const label = userIds ? `выбранным пользователям (${count})` : `всем пользователям (${count})`;
    if (!window.confirm(`Отправить рассылку ${label}?`)) return;
    
    setSendingEmail(true);
    try {
      const payload = { ...bulkEmailForm };
      if (userIds && userIds.length > 0) {
        payload.user_ids = userIds;
      }
      const res = await axios.post(`${API}/admin/email/send-bulk`, payload);
      toast.success(res.data.message);
      setBulkEmailForm({ subject: '', html_content: '' });
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Ошибка рассылки');
    } finally {
      setSendingEmail(false);
    }
  };

  // Partners handlers
  const handleAddDefaultPartners = async () => {
    try {
      await axios.post(`${API}/admin/partners/seed`);
      toast.success('Партнёры по умолчанию добавлены');
      const partnersRes = await axios.get(`${API}/partners`);
      setPartners(partnersRes.data || []);
    } catch (err) {
      toast.error('Ошибка');
    }
  };

  const handleDeletePartner = async (partnerId) => {
    if (window.confirm('Удалить партнёра?')) {
      try {
        await axios.delete(`${API}/admin/partners/${partnerId}`);
        setPartners(prev => prev.filter(p => p.id !== partnerId));
        toast.success('Партнёр удалён');
      } catch (err) {
        toast.error('Ошибка удаления');
      }
    }
  };

  const handleSavePartner = async () => {
    if (!editingPartner?.name) {
      toast.error('Введите название партнёра');
      return;
    }
    try {
      if (isNewPartner) {
        const res = await axios.post(`${API}/admin/partners`, editingPartner);
        setPartners(prev => [...prev, res.data]);
        toast.success('Партнёр добавлен');
      } else {
        const res = await axios.put(`${API}/admin/partners/${editingPartner.id}`, editingPartner);
        setPartners(prev => prev.map(p => p.id === editingPartner.id ? res.data : p));
        toast.success('Партнёр обновлён');
      }
      setEditingPartner(null);
      setIsNewPartner(false);
    } catch (err) {
      toast.error('Ошибка сохранения');
    }
  };

  if (authLoading || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-zinc-500">Загрузка...</div>
      </div>
    );
  }

  return (
    <>
      {/* Admin Image Lightbox */}
      {adminLightboxImage && (
        <AdminImageLightbox 
          src={adminLightboxImage} 
          onClose={() => setAdminLightboxImage(null)} 
        />
      )}
      
      {/* Admin Video Lightbox */}
      {adminLightboxVideo && (
        <AdminVideoLightbox 
          src={adminLightboxVideo} 
          onClose={() => setAdminLightboxVideo(null)} 
        />
      )}
      
    <div data-testid="admin-page" className="min-w-0 bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div>
        <Tabs value={section}>
          {/* Products & Categories Tab (Каталог) - Modern Design */}
          <TabsContent value="products" className="p-6">
            <motion.div 
              className="space-y-8"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
            >
              {/* Categories Section */}
              <div className="bg-gradient-to-br from-teal-50/50 to-emerald-50/30 rounded-2xl p-6 border border-teal-100/50">
                <div className="flex justify-between items-center mb-6">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-500 flex items-center justify-center shadow-lg shadow-teal-500/20">
                      <FolderOpen className="w-5 h-5 text-white" />
                    </div>
                    <div>
                      <h2 className="text-lg font-bold text-slate-800">Категории</h2>
                      <p className="text-sm text-slate-500">{categories.length} категорий • Нажмите для фильтрации товаров</p>
                    </div>
                  </div>
                  <Button onClick={openNewCategory} className="bg-gradient-to-r from-teal-500 to-emerald-500 hover:from-teal-600 hover:to-emerald-600 text-white shadow-lg shadow-teal-500/20" data-testid="add-category-btn">
                    <Plus className="w-4 h-4 mr-2" />
                    Добавить
                  </Button>
                </div>

                <div className="flex items-center justify-between mb-4 gap-3 flex-wrap" data-testid="categories-display-settings">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="text-slate-500 font-medium">Колонок на странице поиска:</span>
                    <select
                      value={categoriesColumns}
                      onChange={(e) => updateCategoriesColumns(parseInt(e.target.value))}
                      className="border border-slate-200 rounded-lg px-2 py-1 text-sm bg-white focus:border-teal-400"
                      data-testid="categories-columns-select"
                    >
                      {[2,3,4,5,6].map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </div>
                  <p className="text-xs text-slate-400">Стрелки ↑↓ на карточках меняют порядок</p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
                  <div 
                    onClick={() => setSelectedCategoryId(null)}
                    className={`group relative cursor-pointer rounded-xl p-4 border transition-all duration-300 ${
                      selectedCategoryId === null 
                        ? 'bg-gradient-to-br from-teal-500 to-emerald-500 border-teal-500 shadow-xl shadow-teal-500/30 scale-105' 
                        : 'bg-white/80 backdrop-blur-sm border-white/50 shadow-sm hover:shadow-xl hover:shadow-teal-500/10 hover:-translate-y-1'
                    }`}
                  >
                    <div className={`aspect-square mb-3 overflow-hidden rounded-lg flex items-center justify-center ${
                      selectedCategoryId === null ? 'bg-white/20' : 'bg-gradient-to-br from-slate-100 to-slate-50'
                    }`}>
                      <Package className={`w-10 h-10 ${selectedCategoryId === null ? 'text-white' : 'text-slate-300'}`} />
                    </div>
                    <div className="text-center">
                      <h3 className={`font-semibold text-sm ${selectedCategoryId === null ? 'text-white' : 'text-slate-800'}`}>Все товары</h3>
                      <p className={`text-xs font-medium mt-0.5 ${selectedCategoryId === null ? 'text-teal-100' : 'text-teal-600'}`}>
                        {products.length} товаров
                      </p>
                    </div>
                  </div>

                  {categories.map((category) => (
                    <div 
                      key={category.id} 
                      onClick={() => setSelectedCategoryId(selectedCategoryId === category.id ? null : category.id)}
                      className={`group relative cursor-pointer rounded-xl p-4 border transition-all duration-300 ${
                        selectedCategoryId === category.id 
                          ? 'bg-gradient-to-br from-teal-500 to-emerald-500 border-teal-500 shadow-xl shadow-teal-500/30 scale-105' 
                          : 'bg-white/80 backdrop-blur-sm border-white/50 shadow-sm hover:shadow-xl hover:shadow-teal-500/10 hover:-translate-y-1'
                      }`}
                    >
                      <div className={`aspect-square mb-3 overflow-hidden rounded-lg ${
                        selectedCategoryId === category.id ? 'ring-2 ring-white/50' : ''
                      }`}>
                        {category.image_url ? (
                          <img src={category.image_url} alt={category.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                        ) : (
                          <div className={`w-full h-full flex items-center justify-center ${
                            selectedCategoryId === category.id ? 'bg-white/20' : 'bg-gradient-to-br from-slate-100 to-slate-50'
                          }`}>
                            <FolderOpen className={`w-10 h-10 ${selectedCategoryId === category.id ? 'text-white' : 'text-slate-300'}`} />
                          </div>
                        )}
                      </div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <h3 className={`font-semibold text-sm truncate ${selectedCategoryId === category.id ? 'text-white' : 'text-slate-800'}`}>{category.name}</h3>
                          <p className={`text-xs font-medium mt-0.5 ${selectedCategoryId === category.id ? 'text-teal-100' : 'text-teal-600'}`}>
                            {products.filter(p => p.category_id === category.id).length} товаров
                          </p>
                        </div>
                        <div className={`flex gap-1 transition-opacity ${selectedCategoryId === category.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                          <button
                            className={`p-1.5 rounded-lg transition-colors ${
                              selectedCategoryId === category.id 
                                ? 'bg-white/20 hover:bg-white/30 text-white' 
                                : 'bg-slate-100 hover:bg-teal-100 text-slate-500 hover:text-teal-600'
                            }`}
                            onClick={(e) => { e.stopPropagation(); moveCategory(category.id, 'up'); }}
                            title="Выше"
                            data-testid={`cat-up-${category.id}`}
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            className={`p-1.5 rounded-lg transition-colors ${
                              selectedCategoryId === category.id 
                                ? 'bg-white/20 hover:bg-white/30 text-white' 
                                : 'bg-slate-100 hover:bg-teal-100 text-slate-500 hover:text-teal-600'
                            }`}
                            onClick={(e) => { e.stopPropagation(); moveCategory(category.id, 'down'); }}
                            title="Ниже"
                            data-testid={`cat-down-${category.id}`}
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                          <button 
                            className={`p-1.5 rounded-lg transition-colors ${
                              selectedCategoryId === category.id 
                                ? 'bg-white/20 hover:bg-white/30 text-white' 
                                : 'bg-slate-100 hover:bg-teal-100 text-slate-500 hover:text-teal-600'
                            }`} 
                            onClick={(e) => { e.stopPropagation(); openEditCategory(category); }}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button 
                            className={`p-1.5 rounded-lg transition-colors ${
                              selectedCategoryId === category.id 
                                ? 'bg-white/20 hover:bg-red-400/50 text-white' 
                                : 'bg-slate-100 hover:bg-red-100 text-slate-500 hover:text-red-500'
                            }`} 
                            onClick={(e) => { e.stopPropagation(); handleDeleteCategory(category.id); }}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                  {categories.length === 0 && (
                    <div className="col-span-full text-center py-8 text-slate-400">
                      <FolderOpen className="w-12 h-12 mx-auto mb-2 opacity-50" />
                      <p>Категорий пока нет</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Products Section - Cards View */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="bg-gradient-to-r from-slate-50 to-white px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-500 flex items-center justify-center shadow-lg shadow-teal-500/20">
                      <Package className="w-5 h-5 text-white" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-slate-800">
                        Товары
                        {selectedCategoryId && (
                          <span className="ml-2 text-teal-600">
                            — {categories.find(c => c.id === selectedCategoryId)?.name}
                          </span>
                        )}
                      </h3>
                      <p className="text-sm text-slate-500">
                        {selectedCategoryId 
                          ? `${products.filter(p => p.category_id === selectedCategoryId).length} из ${products.length} товаров`
                          : `${products.length} позиций`
                        }
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {selectedCategoryId && (
                      <Button 
                        variant="outline" 
                        size="sm"
                        onClick={() => setSelectedCategoryId(null)}
                        className="text-slate-500"
                      >
                        <X className="w-4 h-4 mr-1" />
                        Сбросить фильтр
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      onClick={() => navigate('/admin?sub=catalog&view=bulk')}
                      className="border-teal-300 text-teal-600 hover:bg-teal-50"
                      data-testid="mass-edit-btn"
                    >
                      <ListChecks className="w-4 h-4 mr-2" />
                      Массовое редактирование
                    </Button>
                    <AiBulkDescriptions />
                    <Button onClick={openNewProduct} className="bg-gradient-to-r from-teal-500 to-emerald-500 hover:from-teal-600 hover:to-emerald-600 text-white shadow-lg shadow-teal-500/20" data-testid="add-product-btn">
                      <Plus className="w-4 h-4 mr-2" />
                      Добавить товар
                    </Button>
                  </div>
                </div>

                {/* Filter & Sort bar */}
                <div className="px-6 pt-4 flex flex-wrap items-center gap-2" data-testid="admin-catalog-filters">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <Input
                      value={catSearch}
                      onChange={(e) => setCatSearch(e.target.value)}
                      placeholder="Поиск: название / артикул / производитель"
                      className="pl-9 h-9"
                      data-testid="admin-catalog-search"
                    />
                  </div>
                  <select
                    value={catSort}
                    onChange={(e) => setCatSort(e.target.value)}
                    className="border border-slate-200 rounded-lg px-2 h-9 text-sm bg-white focus:border-teal-400"
                    data-testid="admin-catalog-sort"
                  >
                    <option value="name">По названию (А-Я)</option>
                    <option value="name_desc">По названию (Я-А)</option>
                    <option value="price">Цена ↑</option>
                    <option value="price_desc">Цена ↓</option>
                    <option value="article">По артикулу</option>
                    <option value="date">Сначала новые</option>
                    <option value="stock">По наличию (остаток)</option>
                  </select>
                  <select
                    value={catFilters.manufacturer}
                    onChange={(e) => setCatFilters({ ...catFilters, manufacturer: e.target.value })}
                    className="border border-slate-200 rounded-lg px-2 h-9 text-sm bg-white focus:border-teal-400"
                    data-testid="admin-catalog-manufacturer"
                  >
                    <option value="">Все производители</option>
                    {[...new Set(products.map(p => p.manufacturer).filter(Boolean))].sort().map(m => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                  {[
                    { key: 'inStock', label: 'В наличии' },
                    { key: 'discount', label: 'Со скидкой' },
                    { key: 'original', label: 'Оригинал' },
                    { key: 'bonus', label: 'Бонусы' },
                  ].map(f => (
                    <button
                      key={f.key}
                      onClick={() => setCatFilters({ ...catFilters, [f.key]: !catFilters[f.key] })}
                      className={`px-3 h-9 rounded-lg text-sm font-medium border transition-all ${
                        catFilters[f.key] ? 'bg-teal-500 text-white border-teal-500' : 'bg-white text-slate-600 border-slate-200 hover:border-teal-300'
                      }`}
                      data-testid={`admin-catalog-filter-${f.key}`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {/* Products Grid - Compact Cards like Categories */}
                <div className="p-6">
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
                    {products
                      .filter(p => selectedCategoryId ? p.category_id === selectedCategoryId : true)
                      .filter(p => {
                        const q = catSearch.trim().toLowerCase();
                        if (q && !(`${p.name || ''} ${p.article || ''} ${p.manufacturer || ''}`.toLowerCase().includes(q))) return false;
                        if (catFilters.manufacturer && p.manufacturer !== catFilters.manufacturer) return false;
                        if (catFilters.inStock && !p.in_stock) return false;
                        if (catFilters.discount && !(p.discount_active || (p.discount_tiers && p.discount_tiers.length))) return false;
                        if (catFilters.original && !p.is_original) return false;
                        if (catFilters.bonus && !p.bonus_eligible) return false;
                        return true;
                      })
                      .sort((a, b) => {
                        switch (catSort) {
                          case 'name_desc': return (b.name || '').localeCompare(a.name || '', 'ru');
                          case 'price': return (a.price || 0) - (b.price || 0);
                          case 'price_desc': return (b.price || 0) - (a.price || 0);
                          case 'article': return (a.article || '').localeCompare(b.article || '', 'ru');
                          case 'date': return new Date(b.created_at || 0) - new Date(a.created_at || 0);
                          case 'stock': return (b.stock || 0) - (a.stock || 0);
                          default: return (a.name || '').localeCompare(b.name || '', 'ru');
                        }
                      })
                      .map((product) => (
                        <motion.div 
                          key={product.id}
                          layout
                          initial={{ opacity: 0, scale: 0.9 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.9 }}
                          className="group relative bg-white/80 backdrop-blur-sm rounded-xl p-4 border border-white/50 shadow-sm hover:shadow-xl hover:shadow-teal-500/10 hover:-translate-y-1 transition-all duration-300 cursor-pointer"
                          onClick={() => openEditProduct(product)}
                        >
                          <div className="aspect-square bg-gradient-to-br from-slate-100 to-slate-50 mb-3 overflow-hidden rounded-lg relative">
                            {product.image_url ? (
                              <img src={product.image_url} alt={product.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <Package className="w-10 h-10 text-slate-300" />
                              </div>
                            )}
                            {/* Stock Badge — reflects effective availability (manual flag when sync OFF) */}
                            <div className={`absolute top-2 right-2 w-3 h-3 rounded-full shadow-sm ${
                              (product.in_stock !== undefined ? product.in_stock : product.stock > 0)
                                ? 'bg-emerald-500' 
                                : 'bg-red-500'
                            }`} title={(product.in_stock !== undefined ? product.in_stock : product.stock > 0) ? 'В наличии' : 'Нет в наличии'} />
                            {/* Badges top-left — only Bonus (full label) */}
                            {product.bonus_eligible !== false && (
                              <div className="absolute top-1.5 left-1.5">
                                <span className="inline-flex items-center gap-1 bg-emerald-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-md shadow whitespace-nowrap" title="Участвует в бонусной программе" data-testid={`admin-badge-bonus-${product.id}`}>
                                  <Gift className="w-3 h-3" />Бонусы
                                </span>
                              </div>
                            )}
                            {/* Discount badge top-right */}
                            {(() => {
                              const d = computeDiscount(product);
                              if (!d) return null;
                              return (
                                <div className="absolute bottom-1.5 left-1.5 right-1.5" data-testid={`admin-badge-discount-${product.id}`}>
                                  <div className="bg-gradient-to-r from-rose-500 to-pink-500 text-white text-[10px] font-bold px-2 py-0.5 rounded shadow truncate flex items-center justify-between gap-1">
                                    <span className="truncate">{d.label || 'Акция'}</span>
                                    <span className="flex-shrink-0">{formatDiscountBadge(d)}</span>
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="font-mono text-[11px] font-bold text-pink-600 break-all leading-tight mb-0.5" title={product.article} data-testid={`admin-product-article-${product.id}`}>
                                {product.article}
                              </p>
                              <h3 className="font-semibold text-sm text-slate-800 line-clamp-2 leading-tight">{product.name}</h3>
                              <p className="text-xs text-teal-600 font-bold mt-0.5" data-testid={`admin-product-retail-${product.id}`}>
                                Розница: {formatPrice(product.price)} ₽
                              </p>
                              <p className="text-xs text-indigo-600 font-bold" data-testid={`admin-product-wholesale-${product.id}`}>
                                Опт: {product.wholesale_price > 0 ? `${formatPrice(product.wholesale_price)} ₽` : <span className="font-normal text-slate-400">как розница</span>}
                              </p>
                            </div>
                            <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                              <button 
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-teal-100 text-slate-500 hover:text-teal-600 transition-colors" 
                                onClick={(e) => { e.stopPropagation(); openEditProduct(product); }}
                                data-testid={`edit-${product.id}`}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button 
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-red-100 text-slate-500 hover:text-red-500 transition-colors" 
                                onClick={(e) => { e.stopPropagation(); handleDeleteProduct(product.id); }}
                                data-testid={`delete-${product.id}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </motion.div>
                      ))}
                  </div>

                  {products.filter(p => selectedCategoryId ? p.category_id === selectedCategoryId : true).length === 0 && (
                    <div className="text-center py-12 text-slate-400">
                      <Package className="w-12 h-12 mx-auto mb-2 opacity-50" />
                      <p>{selectedCategoryId ? 'Нет товаров в этой категории' : 'Товаров пока нет'}</p>
                      {selectedCategoryId && (
                        <Button 
                          variant="outline" 
                          size="sm" 
                          className="mt-3"
                          onClick={() => setSelectedCategoryId(null)}
                        >
                          Показать все товары
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </TabsContent>

          {/* Warehouse Tab */}
          {/* Promo Banner Tab */}
          <TabsContent value="promo">
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
            >
            <PromoTab
              promoBanner={promoBanner}
              setPromoBanner={setPromoBanner}
              uploading={uploading}
              handlePromoImageUpload={handlePromoImageUpload}
              handleSavePromoBanner={handleSavePromoBanner}
            />
            </motion.div>
          </TabsContent>

          {/* Extended Statistics Tab */}
          <TabsContent value="stats">
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
            >
            <StatsTab
              statsPeriod={statsPeriod}
              setStatsPeriod={setStatsPeriod}
              extendedStats={extendedStats}
            />
            </motion.div>
          </TabsContent>

          {/* Bonus Program Tab - Multiple Programs */}
          {/* Bonus Program Tab - extracted to BonusTab component */}
          <BonusTab
            mode={bonusView || 'settings'}
            bonusPrograms={bonusPrograms}
            setBonusPrograms={setBonusPrograms}
            editingProgram={editingProgram}
            setEditingProgram={setEditingProgram}
            isNewProgram={isNewProgram}
            setIsNewProgram={setIsNewProgram}
            selectedProgramId={selectedProgramId}
            setSelectedProgramId={setSelectedProgramId}
            programUsers={programUsers}
            setProgramUsers={setProgramUsers}
            prizeRedemptions={prizeRedemptions}
            setPrizeRedemptions={setPrizeRedemptions}
            pointsModal={pointsModal}
            setPointsModal={setPointsModal}
            bonusImageFileRef={bonusImageFileRef}
            bonusBannerFileRef={bonusBannerFileRef}
            handleFileUpload={handleFileUpload}
            users={users}
            uploading={uploading}
          />

          <TabsContent value="news"><NewsTab newsList={newsList} setNewsList={setNewsList} /></TabsContent>
          <TabsContent value="partners">
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
            >
            <PartnersTab
              partners={partners}
              setPartners={setPartners}
              setIsNewPartner={setIsNewPartner}
              setEditingPartner={setEditingPartner}
              handleAddDefaultPartners={handleAddDefaultPartners}
              handleDeletePartner={handleDeletePartner}
            />
            </motion.div>
          </TabsContent>

          {/* Terms of Service Tab */}
          <TabsContent value="terms">
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
            >
            <TermsTab
              termsSections={termsSections}
              setTermsSections={setTermsSections}
              termsSaving={termsSaving}
              handleSaveTerms={handleSaveTerms}
              handleResetTerms={handleResetTerms}
            />
            </motion.div>
          </TabsContent>

          {/* Email Notifications Tab */}
          <TabsContent value="notifications">
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
            >
            <NotificationsTab
              mode={notificationView}
              isDark={isDark}
              notificationSettings={notificationSettings}
              setNotificationSettings={setNotificationSettings}
              testEmail={testEmail}
              setTestEmail={setTestEmail}
              bulkEmailForm={bulkEmailForm}
              setBulkEmailForm={setBulkEmailForm}
              sendingEmail={sendingEmail}
              users={users}
              handleSaveNotificationSettings={handleSaveNotificationSettings}
              handleSendTestEmail={handleSendTestEmail}
              handleSendBulkEmail={handleSendBulkEmail}
            />
            {notificationView === 'channels' && <div className="space-y-5 p-5">
              <SiteNotificationsTab isDark={isDark} />
              <TelegramTab telegramSettings={telegramSettings} setTelegramSettings={setTelegramSettings} handleSaveTelegram={handleSaveTelegram} handleTestTelegram={handleTestTelegram} isDark={isDark} />
            </div>}
            </motion.div>
          </TabsContent>

          {/* NEW COMBINED TABS */}
          
          {/* Payments Tab - combines payment methods and prepayment */}
          <TabsContent value="payments" className="p-6">
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
            >
            <PaymentsTab
              paymentSettings={paymentSettings}
              setPaymentSettings={setPaymentSettings}
              handleSavePaymentSettings={handleSavePaymentSettings}
              prepaymentSettings={prepaymentSettings}
              setPrepaymentSettings={setPrepaymentSettings}
              handleSavePrepaymentSettings={handleSavePrepaymentSettings}
              isDark={isDark}
            />
            </motion.div>
          </TabsContent>

          {/* CRM Tab - combines users and analytics */}
          <TabsContent value="crm" className="p-6">
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
            >
            <CRMTab
              mode={crmView}
              onAddUser={openNewUser}
              users={users}
              setUsers={setUsers}
              stats={stats}
              formatPrice={formatPrice}
              handleEditUser={openEditUser}
              handleDeleteUser={handleDeleteUser}
              handleBlockUser={handleBlockUser}
              onViewAnalytics={setAnalyticsUser}
              isDark={isDark}
            />
            </motion.div>
          </TabsContent>

          {/* Marketing Tab - combines promo, news, newsletters */}
          <TabsContent value="promotions" className="p-6">
            <DiscountsPromoTab
              isDark={isDark}
              showCart={false}
              promoLink="/admin?sub=loyalty&view=promo"
              paymentSlot={
                <PaymentAdjustmentsSection
                  isDark={isDark}
                  paymentSettings={paymentSettings}
                  setPaymentSettings={setPaymentSettings}
                  onSave={handleSavePaymentSettings}
                />
              }
            />
          </TabsContent>

          {/* Logs Tab - Action Logging & Developer Mode */}
          <TabsContent value="logs" className="p-6">
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
            >
            <LogsTab isDark={isDark} />
            </motion.div>
          </TabsContent>

        </Tabs>
      </div>

      {/* Edit Product Modal - Modern Design */}
      <Dialog open={!!editingProduct} onOpenChange={() => setEditingProduct(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto bg-gradient-to-br from-white to-slate-50" data-testid="product-edit-modal">
          <DialogHeader className="border-b border-slate-100 pb-4">
            <DialogTitle className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-500 flex items-center justify-center shadow-lg shadow-teal-500/20">
                <Package className="w-5 h-5 text-white" />
              </div>
              <span className="text-slate-800">{isNewProduct ? 'Добавить товар' : 'Редактировать товар'}</span>
            </DialogTitle>
          </DialogHeader>
          
          {editingProduct && (
            <div className="space-y-5 mt-4">
              <div>
                <Label className="text-xs font-semibold uppercase text-teal-600">Название *</Label>
                <Input
                  value={editingProduct.name}
                  onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                  className="mt-1.5 border-slate-200 focus:border-teal-500 focus:ring-teal-500"
                  data-testid="product-name-input"
                />
              </div>
              
              <div>
                <Label className="text-xs font-semibold uppercase text-teal-600">Артикул *</Label>
                <Input
                  value={editingProduct.article}
                  onChange={(e) => setEditingProduct({ ...editingProduct, article: e.target.value })}
                  className="mt-1.5 border-slate-200 focus:border-teal-500 focus:ring-teal-500 font-mono"
                  data-testid="product-article-input"
                />
              </div>

              <div>
                <Label className="text-xs font-semibold uppercase text-teal-600">Производитель</Label>
                <Input
                  value={editingProduct.manufacturer || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, manufacturer: e.target.value })}
                  placeholder="Например: SACHS, BPW, MAN"
                  className="mt-1.5 border-slate-200 focus:border-teal-500 focus:ring-teal-500"
                  data-testid="product-manufacturer-input"
                />
              </div>

              <div>
                <Label className="text-xs font-semibold uppercase text-teal-600">Категория</Label>
                <select
                  value={editingProduct.category_id || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, category_id: e.target.value || null })}
                  className="mt-1.5 w-full h-10 px-3 border border-slate-200 bg-white rounded-md focus:border-teal-500 focus:ring-1 focus:ring-teal-500 outline-none"
                  data-testid="product-category-select"
                >
                  <option value="">Без категории</option>
                  {categories.map(cat => (
                    <option key={cat.id} value={cat.id}>{cat.name}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-4 p-4 bg-slate-50 rounded-xl">
                <div>
                  <Label className="text-xs font-semibold uppercase text-teal-600">Цена *</Label>
                  <Input
                    type="number"
                    value={editingProduct.price}
                    onChange={(e) => setEditingProduct({ ...editingProduct, price: parseFloat(e.target.value) || 0 })}
                    className="mt-1.5 border-slate-200 focus:border-teal-500 focus:ring-teal-500"
                    data-testid="product-price-input"
                  />
                  <Label className="text-xs font-semibold uppercase text-teal-700 mt-2 block">Оптовая цена</Label>
                  <Input
                    type="number"
                    min="0"
                    value={editingProduct.wholesale_price || ''}
                    placeholder="как розничная"
                    onChange={(e) => setEditingProduct({ ...editingProduct, wholesale_price: parseFloat(e.target.value) || 0 })}
                    className="mt-1.5 border-slate-200 focus:border-teal-500 focus:ring-teal-500"
                    data-testid="product-wholesale-price-input"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">Видят только оптовые клиенты. Пусто — продаётся оптовикам по розничной цене</p>
                  <Label className="text-xs font-semibold uppercase text-amber-600 mt-2 block">Закупочная цена</Label>
                  <Input
                    type="number"
                    value={editingProduct.purchase_price ?? 0}
                    onChange={(e) => setEditingProduct({ ...editingProduct, purchase_price: parseFloat(e.target.value) || 0 })}
                    className="mt-1.5 border-slate-200 focus:border-amber-500 focus:ring-amber-500"
                    data-testid="product-purchase-price-input"
                  />
                  <Label className="text-xs font-semibold uppercase text-rose-600 mt-2 block">Минимальная цена (пол)</Label>
                  <Input
                    type="number"
                    value={editingProduct.min_price ?? ''}
                    placeholder={`по умолчанию ${Math.round((editingProduct.purchase_price || 0) * 1.3)} (закупка+30%)`}
                    onChange={(e) => setEditingProduct({ ...editingProduct, min_price: e.target.value === '' ? null : (parseFloat(e.target.value) || 0) })}
                    className="mt-1.5 border-slate-200 focus:border-rose-500 focus:ring-rose-500"
                    data-testid="product-min-price-input"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">Ниже этой цены товар не продаётся даже со скидкой на корзину</p>
                </div>
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between rounded-lg bg-orange-50 border border-orange-200 px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <Tag className="w-4 h-4 text-orange-500" />
                      <span className="text-sm font-semibold text-slate-700">Уценённый товар</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingProduct({ ...editingProduct, is_markdown: !editingProduct.is_markdown })}
                      className={`relative inline-flex h-7 w-14 items-center rounded-full transition-colors ${editingProduct.is_markdown ? 'bg-orange-500' : 'bg-slate-300'}`}
                      data-testid="product-markdown-toggle"
                    >
                      <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${editingProduct.is_markdown ? 'translate-x-8' : 'translate-x-1'}`} />
                    </button>
                  </div>
                  {editingProduct.is_markdown && (
                    <Input
                      value={editingProduct.markdown_comment || ''}
                      onChange={(e) => setEditingProduct({ ...editingProduct, markdown_comment: e.target.value })}
                      placeholder="Комментарий к уценке (напр. «вскрыта упаковка», «витринный образец»)"
                      className="mt-2 border-orange-200 focus:border-orange-500 focus:ring-orange-500"
                      data-testid="product-markdown-comment-input"
                    />
                  )}
                </div>
                <div className="sm:col-span-2">
                  <Label className="text-xs font-semibold uppercase text-teal-600">Наличие и доставка</Label>
                  <div className="mt-1.5 flex items-start gap-2 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2.5">
                    <Warehouse className="w-4 h-4 text-slate-400 mt-0.5 flex-shrink-0" />
                    <p className="text-[12px] text-slate-500 leading-relaxed">
                      Наличие и срок доставки определяются автоматически по складам. Товар поступает на склад через <b>приёмку</b> во вкладке «Склад», а срок доставки рассчитывается по региону клиента. Текущий остаток: <b className="text-slate-700">{editingProduct.stock ?? 0} шт.</b>
                      {editingProduct.stock_regions?.length ? <> · регионы: <b className="text-slate-700">{editingProduct.stock_regions.join(', ')}</b></> : null}
                    </p>
                  </div>
                </div>
              </div>

              {/* Badges */}
              <div className="flex items-center gap-6 flex-wrap">
                <label className="flex items-center gap-2 cursor-pointer" data-testid="product-original-toggle">
                  <input
                    type="checkbox"
                    checked={editingProduct.is_original || false}
                    onChange={(e) => setEditingProduct({ ...editingProduct, is_original: e.target.checked })}
                    className="w-4 h-4 accent-teal-500 rounded"
                  />
                  <span className="text-sm font-medium text-zinc-700">Оригинал</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer" data-testid="product-guarantee-toggle">
                  <input
                    type="checkbox"
                    checked={editingProduct.has_guarantee || false}
                    onChange={(e) => setEditingProduct({ ...editingProduct, has_guarantee: e.target.checked })}
                    className="w-4 h-4 accent-amber-500 rounded"
                  />
                  <span className="text-sm font-medium text-zinc-700">Гарантия</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer" data-testid="product-bonus-toggle">
                  <input
                    type="checkbox"
                    checked={editingProduct.bonus_eligible !== false}
                    onChange={(e) => setEditingProduct({ ...editingProduct, bonus_eligible: e.target.checked })}
                    className="w-4 h-4 accent-emerald-500 rounded"
                  />
                  <span className="text-sm font-medium text-zinc-700">Участвует в бонусной программе</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer" data-testid="product-isnew-toggle">
                  <input
                    type="checkbox"
                    checked={editingProduct.is_new === true}
                    onChange={(e) => setEditingProduct({ ...editingProduct, is_new: e.target.checked })}
                    className="w-4 h-4 accent-emerald-500 rounded"
                  />
                  <span className="text-sm font-medium text-zinc-700">Новинка (14 дней)</span>
                </label>
              </div>

              <div>
                <Label className="text-xs font-semibold uppercase text-teal-600">Изображения</Label>
                <div className="mt-1.5 space-y-3">
                  <input
                    type="file"
                    ref={productFileRef}
                    onChange={(e) => handleMultipleImageUpload(Array.from(e.target.files || []))}
                    accept="image/*"
                    multiple
                    className="hidden"
                  />
                  <Button 
                    type="button" 
                    variant="outline" 
                    onClick={() => productFileRef.current?.click()}
                    disabled={uploading}
                    className="w-full border-dashed border-2 border-teal-200 hover:border-teal-400 hover:bg-teal-50"
                  >
                    <Upload className="w-4 h-4 mr-2 text-teal-500" />
                    {uploading ? 'Загрузка...' : 'Загрузить изображения'}
                  </Button>
                  
                  {/* Image gallery */}
                  {(editingProduct.images?.length > 0 || editingProduct.image_url) && (
                    <div className="grid grid-cols-4 gap-2">
                      {/* Main image first */}
                      {editingProduct.image_url && (
                        <div className="relative group">
                          <div className="aspect-square bg-slate-100 overflow-hidden rounded-lg border-2 border-teal-500">
                            <img src={editingProduct.image_url} alt="Main" className="w-full h-full object-cover" />
                          </div>
                          <span className="absolute top-1 left-1 bg-teal-500 text-white text-[10px] px-1.5 py-0.5 rounded">
                            Главное
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveImage(editingProduct.image_url)}
                            className="absolute top-1 right-1 bg-red-500 text-white p-1 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                      
                      {/* Other images */}
                      {(editingProduct.images || [])
                        .filter(img => img !== editingProduct.image_url)
                        .map((img, idx) => (
                          <div key={idx} className="relative group">
                            <div className="aspect-square bg-slate-100 overflow-hidden rounded-lg border border-slate-200 hover:border-teal-300">
                              <img src={img} alt={`Product ${idx + 2}`} className="w-full h-full object-cover" />
                            </div>
                            <button
                              type="button"
                              onClick={() => handleSetMainImage(img)}
                              className="absolute bottom-1 left-1 bg-teal-500 text-white text-[10px] px-1.5 py-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity"
                            >
                              Главное
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveImage(img)}
                              className="absolute top-1 right-1 bg-red-500 text-white p-1 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                    </div>
                  )}
                  
                  <Input
                    placeholder="Или вставьте URL и нажмите Enter..."
                    className="text-sm border-slate-200 focus:border-teal-500 focus:ring-teal-500"
                    data-testid="product-image-input"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const url = e.target.value.trim();
                        if (url) {
                          const currentImages = editingProduct.images || [];
                          const mainImage = editingProduct.image_url || url;
                          setEditingProduct({
                            ...editingProduct,
                            images: [...currentImages, url],
                            image_url: mainImage
                          });
                          e.target.value = '';
                        }
                      }
                    }}
                  />
                  <p className="text-xs text-slate-400">Загрузите несколько изображений или добавьте URL</p>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-xs font-semibold uppercase text-teal-600">Описание</Label>
                  <Button type="button" variant="outline" size="sm" onClick={generateAiDescription} disabled={aiDescLoading} className="h-7 text-xs border-teal-200 text-teal-600 hover:bg-teal-50" data-testid="ai-generate-description-btn">
                    {aiDescLoading ? 'Пишу…' : 'Написать с ИИ'}
                  </Button>
                </div>
                <Textarea
                  value={editingProduct.description || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, description: e.target.value })}
                  className="mt-1.5 border-slate-200 focus:border-teal-500 focus:ring-teal-500"
                  rows={3}
                  data-testid="product-description-input"
                />
              </div>

              <div>
                <Label className="text-xs font-semibold uppercase text-teal-600">Кросс-номера (аналоги)</Label>
                <Textarea
                  value={editingProduct.cross_articles || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, cross_articles: e.target.value })}
                  placeholder="Артикулы аналогов через запятую или с новой строки"
                  className="mt-1.5 font-mono text-sm border-slate-200 focus:border-teal-500 focus:ring-teal-500"
                  rows={2}
                  data-testid="product-cross-articles-input"
                />
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
                <Button variant="outline" onClick={() => setEditingProduct(null)} className="border-slate-200">
                  Отмена
                </Button>
                <Button onClick={handleSaveProduct} className="bg-gradient-to-r from-teal-500 to-emerald-500 hover:from-teal-600 hover:to-emerald-600 shadow-lg shadow-teal-500/20" data-testid="save-product-btn">
                  <Save className="w-4 h-4 mr-2" />
                  Сохранить
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit Category Modal */}
      <Dialog open={!!editingCategory} onOpenChange={() => setEditingCategory(null)}>
        <DialogContent className="max-w-md" data-testid="category-edit-modal">
          <DialogHeader>
            <DialogTitle>{isNewCategory ? 'Добавить категорию' : 'Редактировать категорию'}</DialogTitle>
          </DialogHeader>
          
          {editingCategory && (
            <div className="space-y-4 mt-4">
              <div>
                <Label className="text-xs font-bold uppercase text-zinc-500">Название *</Label>
                <Input
                  value={editingCategory.name}
                  onChange={(e) => setEditingCategory({ ...editingCategory, name: e.target.value })}
                  className="mt-1"
                  data-testid="category-name-input"
                />
              </div>

              <div>
                <Label className="text-xs font-bold uppercase text-zinc-500">Изображение</Label>
                <div className="mt-1 space-y-2">
                  <input
                    type="file"
                    ref={categoryFileRef}
                    onChange={handleCategoryImageUpload}
                    accept="image/*"
                    className="hidden"
                  />
                  <Button 
                    type="button" 
                    variant="outline" 
                    onClick={() => categoryFileRef.current?.click()}
                    disabled={uploading}
                    className="w-full"
                  >
                    <Upload className="w-4 h-4 mr-2" />
                    {uploading ? 'Загрузка...' : 'Загрузить изображение'}
                  </Button>
                  <Input
                    value={editingCategory.image_url || ''}
                    onChange={(e) => setEditingCategory({ ...editingCategory, image_url: e.target.value })}
                    placeholder="Или вставьте URL: https://..."
                    className="text-sm"
                    data-testid="category-image-input"
                  />
                  {editingCategory.image_url && (
                    <div className="aspect-video w-full bg-zinc-100 overflow-hidden border">
                      <img src={editingCategory.image_url} alt="Preview" className="w-full h-full object-cover" />
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-4">
                <Button variant="outline" onClick={() => setEditingCategory(null)}>
                  Отмена
                </Button>
                <Button onClick={handleSaveCategory} className="bg-teal-500 hover:bg-teal-600" data-testid="save-category-btn">
                  <Save className="w-4 h-4 mr-2" />
                  Сохранить
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit User Modal */}
      <Dialog open={!!editingUser} onOpenChange={() => setEditingUser(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto" data-testid="user-edit-modal">
          <DialogHeader>
            <DialogTitle>{isNewUser ? 'Добавить пользователя' : 'Редактировать пользователя'}</DialogTitle>
          </DialogHeader>
          
          {editingUser && (
            <div className="space-y-4 mt-4">
              <div>
                <Label className="text-xs font-bold uppercase text-zinc-500">Имя *</Label>
                <Input
                  value={editingUser.name}
                  onChange={(e) => setEditingUser({ ...editingUser, name: e.target.value })}
                  className="mt-1"
                  data-testid="user-name-input"
                />
              </div>
              
              <div>
                <Label className="text-xs font-bold uppercase text-zinc-500">Email *</Label>
                <Input
                  type="email"
                  value={editingUser.email}
                  onChange={(e) => setEditingUser({ ...editingUser, email: e.target.value })}
                  className="mt-1"
                  data-testid="user-email-input"
                />
              </div>

              <div>
                <Label className="text-xs font-bold uppercase text-zinc-500">
                  Пароль {isNewUser ? '*' : '(оставьте пустым, чтобы не менять)'}
                </Label>
                <Input
                  type="text"
                  value={editingUser.password || ''}
                  onChange={(e) => setEditingUser({ ...editingUser, password: e.target.value })}
                  placeholder={isNewUser ? '' : 'Новый пароль...'}
                  className="mt-1 font-mono"
                  data-testid="user-password-input"
                />
              </div>

              <div>
                <Label className="text-xs font-bold uppercase text-zinc-500">Телефон</Label>
                <Input
                  value={editingUser.phone || ''}
                  onChange={(e) => setEditingUser({ ...editingUser, phone: e.target.value })}
                  placeholder="+7 (999) 123-45-67"
                  className="mt-1"
                  data-testid="user-phone-input"
                />
              </div>

              <div>
                <Label className="text-xs font-bold uppercase text-zinc-500">Адрес</Label>
                <Textarea
                  value={editingUser.address || ''}
                  onChange={(e) => setEditingUser({ ...editingUser, address: e.target.value })}
                  placeholder="Адрес доставки"
                  className="mt-1"
                  rows={2}
                  data-testid="user-address-input"
                />
              </div>

              <div>
                <Label className="text-xs font-bold uppercase text-zinc-500">Комментарий к адресу</Label>
                <Textarea
                  value={editingUser.address_comment || ''}
                  onChange={(e) => setEditingUser({ ...editingUser, address_comment: e.target.value })}
                  placeholder="Код домофона, этаж, ориентиры..."
                  className="mt-1"
                  rows={2}
                  data-testid="user-address-comment-input"
                />
              </div>

              <div>
                <Label className="text-xs font-bold uppercase text-zinc-500">Роль</Label>
                <select
                  value={editingUser.role || 'user'}
                  onChange={(e) => setEditingUser({ ...editingUser, role: e.target.value })}
                  className="mt-1 w-full h-10 px-3 border border-zinc-200 bg-white"
                  data-testid="user-role-select"
                >
                  <option value="user">Пользователь</option>
                  <option value="admin">Администратор</option>
                </select>
              </div>

              <div className="pt-3 mt-1 border-t border-zinc-200">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-[11px] font-semibold text-zinc-500">Статус клиента</Label>
                    <select
                      value={editingUser.customer_status || 'retail'}
                      onChange={(e) => setEditingUser({ ...editingUser, customer_status: e.target.value })}
                      className="mt-1 w-full h-10 px-3 border border-zinc-200 bg-white rounded-md text-sm"
                      data-testid="user-status-select"
                    >
                      <option value="retail">Розничный клиент</option>
                      <option value="wholesale">Оптовый клиент</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-4">
                <Button variant="outline" onClick={() => setEditingUser(null)}>
                  Отмена
                </Button>
                <Button 
                  onClick={handleSaveUser} 
                  className="bg-teal-500 hover:bg-teal-600" 
                  data-testid="save-user-btn"
                  disabled={!editingUser.name || !editingUser.email || (isNewUser && !editingUser.password)}
                >
                  <Save className="w-4 h-4 mr-2" />
                  Сохранить
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!editingPartner} onOpenChange={() => setEditingPartner(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto" data-testid="partner-edit-modal">
          <DialogHeader>
            <DialogTitle>{isNewPartner ? 'Добавить партнёра' : 'Редактировать партнёра'}</DialogTitle>
          </DialogHeader>
          
          {editingPartner && (
            <div className="space-y-4 mt-4">
              <div>
                <Label className="text-xs font-bold uppercase text-zinc-500">Название *</Label>
                <Input
                  value={editingPartner.name}
                  onChange={(e) => setEditingPartner({ ...editingPartner, name: e.target.value })}
                  placeholder="Например: MANN+HUMMEL"
                  className="mt-1"
                />
              </div>
              
              <div>
                <Label className="text-xs font-bold uppercase text-zinc-500">Описание</Label>
                <Input
                  value={editingPartner.description}
                  onChange={(e) => setEditingPartner({ ...editingPartner, description: e.target.value })}
                  placeholder="Например: Фильтры"
                  className="mt-1"
                />
              </div>

              <div>
                <Label className="text-xs font-bold uppercase text-zinc-500">Логотип партнёра</Label>
                <div className="mt-2 space-y-3">
                  {/* Current image preview */}
                  {editingPartner.image_url && (
                    <div className="h-20 bg-zinc-100 rounded-lg flex items-center justify-center p-2">
                      <img src={editingPartner.image_url} alt="Preview" className="max-h-full max-w-full object-contain" />
                    </div>
                  )}
                  
                  {/* Upload button */}
                  <div className="flex gap-2">
                    <input
                      ref={partnerImageRef}
                      type="file"
                      accept="image/*"
                      onChange={handlePartnerImageUpload}
                      className="hidden"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => partnerImageRef.current?.click()}
                      disabled={partnerImageUploading}
                      className="flex-1"
                    >
                      {partnerImageUploading ? (
                        <>
                          <div className="w-4 h-4 border-2 border-orange-500 border-t-transparent rounded-full animate-spin mr-2" />
                          Загрузка...
                        </>
                      ) : (
                        <>
                          <Upload className="w-4 h-4 mr-2" />
                          {editingPartner.image_url ? 'Заменить изображение' : 'Загрузить изображение'}
                        </>
                      )}
                    </Button>
                  </div>
                  
                  {/* URL input for external images */}
                  <div>
                    <Label className="text-[10px] text-zinc-400">Или вставьте URL</Label>
                    <Input
                      value={editingPartner.image_url}
                      onChange={(e) => setEditingPartner({ ...editingPartner, image_url: e.target.value })}
                      placeholder="https://example.com/logo.png"
                      className="mt-1 text-sm"
                    />
                  </div>
                </div>
              </div>

              <div>
                <Label className="text-xs font-bold uppercase text-zinc-500">Ссылка (необязательно)</Label>
                <Input
                  value={editingPartner.link}
                  onChange={(e) => setEditingPartner({ ...editingPartner, link: e.target.value })}
                  placeholder="https://partner-website.com"
                  className="mt-1"
                />
              </div>

              <div>
                <Label className="text-xs font-bold uppercase text-zinc-500">Порядок отображения</Label>
                <Input
                  type="number"
                  value={editingPartner.order}
                  onChange={(e) => setEditingPartner({ ...editingPartner, order: parseInt(e.target.value) || 0 })}
                  className="mt-1"
                />
              </div>

              <div className="flex justify-end gap-2 pt-4">
                <Button variant="outline" onClick={() => setEditingPartner(null)}>
                  Отмена
                </Button>
                <Button 
                  onClick={async () => {
                    if (!editingPartner.name) {
                      toast.error('Введите название');
                      return;
                    }
                    try {
                      if (isNewPartner) {
                        const res = await axios.post(`${API}/admin/partners`, editingPartner);
                        setPartners(prev => [...prev, res.data]);
                        toast.success('Партнёр добавлен');
                      } else {
                        const res = await axios.put(`${API}/admin/partners/${editingPartner.id}`, editingPartner);
                        setPartners(prev => prev.map(p => p.id === editingPartner.id ? res.data : p));
                        toast.success('Партнёр обновлён');
                      }
                      setEditingPartner(null);
                    } catch (err) {
                      toast.error('Ошибка сохранения');
                    }
                  }}
                  className="bg-teal-500 hover:bg-teal-600"
                  disabled={!editingPartner.name}
                >
                  <Save className="w-4 h-4 mr-2" />
                  Сохранить
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <UserAnalyticsModal
        userId={analyticsUser?.id}
        userName={analyticsUser?.name}
        open={!!analyticsUser}
        onClose={() => setAnalyticsUser(null)}
      />


    </div>
    </>
  );
}
