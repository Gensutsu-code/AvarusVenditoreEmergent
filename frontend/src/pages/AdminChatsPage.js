import { FinderPhotos } from '../components/FinderHandoff';
import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { MessageCircle, Send, Paperclip, User, Clock, CheckCheck, Search, X, Play, Tag, Check, XCircle, Loader2, Package, Pin, Trash2, Copy, Pencil, Download, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { SaveAdminList } from '../components/admin/AdminSavedLists';
import { Textarea } from '../components/ui/textarea';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { toast } from 'sonner';
import { motion } from 'framer-motion';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

function mediaUrl(value) {
  if (!value) return '';
  if (value.startsWith('blob:' + window.location.origin + '/')) return value;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/') && !value.startsWith('//')) {
    return (process.env.REACT_APP_BACKEND_URL || '') + (value.startsWith('/uploads/') ? '/api' : '') + value;
  }
  return '';
}

function ImageLightbox({ src, onClose }) {
  const [scale, setScale] = useState(1);
  return <div role="dialog" aria-label="Изображение из чата" className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-black/90 p-4" onClick={onClose}>
    <img src={src} alt="Увеличенное вложение" style={{ transform: `scale(${scale})` }} className="max-h-[85vh] max-w-full object-contain" onClick={e => e.stopPropagation()} />
    <button type="button" className="absolute right-4 top-4 text-white" onClick={onClose} aria-label="Закрыть"><X /></button>
    <div className="absolute bottom-5 flex items-center gap-4 rounded-full bg-black/70 px-4 py-2 text-white" onClick={e => e.stopPropagation()}>
      <button aria-label="Уменьшить изображение" disabled={scale <= .5} onClick={() => setScale(Math.max(.5, scale - .25))}><ZoomOut size={18}/></button>
      {scale * 100}%
      <button aria-label="Увеличить изображение" disabled={scale >= 3} onClick={() => setScale(Math.min(3, scale + .25))}><ZoomIn size={18}/></button>
    </div>
  </div>;
}

const VideoLightbox = ({ src, onClose }) => (
  <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4" onClick={onClose}>
    <button className="absolute top-4 right-4 text-white hover:text-zinc-300" onClick={onClose}>
      <X className="w-8 h-8" />
    </button>
    <div className="max-w-4xl w-full aspect-video" onClick={(e) => e.stopPropagation()}>
      {/^https:\/\/drive\.google\.com\/file\/d\/[\w-]+\/preview(?:[?#]|$)/.test(src)
        ? <iframe src={src} title="Видео из чата" className="h-full w-full" allowFullScreen />
        : <video src={src} controls autoPlay className="w-full h-full rounded-lg bg-black">
        Ваш браузер не поддерживает видео
      </video>}
    </div>
  </div>
);

export default function AdminChatsPage({ activeTab = 'chats' }) {
  const { user, loading: authLoading } = useAuth();
  const { isDark } = useTheme();
  const navigate = useNavigate();
  const [params,setParams] = useSearchParams();
  const chatId = params.get('chat') || params.get('chatId');
  const requestId = params.get('request') || params.get('requestId');
  
  const [chats, setChats] = useState([]);
  const [selectedChat, setSelectedChat] = useState(null);
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [discountRequests, setDiscountRequests] = useState([]);
  const waitingPrices=params.get('waiting')==='1';
  const visibleDiscounts=waitingPrices ? discountRequests.filter(req=>req.status==='pending' || req.status==='processing') : discountRequests;
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [adminResponse, setAdminResponse] = useState('');
  const [adminPrice, setAdminPrice] = useState('');
  const [processing, setProcessing] = useState(false);
  const [productRequests, setProductRequests] = useState([]);
  const [selectedProductReq, setSelectedProductReq] = useState(null);
  const [productReqResponse, setProductReqResponse] = useState('');
  const [offerPrice, setOfferPrice] = useState('');
  const [offerQty, setOfferQty] = useState('');
  const [offerDelivery, setOfferDelivery] = useState('');
  
  // Lightbox states
  const [lightboxImage, setLightboxImage] = useState(null);
  const [lightboxVideo, setLightboxVideo] = useState(null);
  
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const selectedChatId = useRef(null);
  const [attachment, setAttachment] = useState(null);
  const [labelMenu, setLabelMenu] = useState(false);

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
    const load = { chats: fetchChats, discounts: fetchDiscountRequests, products: fetchProductRequests }[activeTab];
    load().finally(() => setLoading(false));
  }, [user, authLoading, navigate, activeTab, chatId]);

  // Polling for new messages
  const fetchMessagesRef = useRef(null);
  useEffect(() => {
    if (!user || user.role !== 'admin' || activeTab !== 'chats') return;
    
    const interval = setInterval(() => {
      fetchChats();
      if (selectedChat) {
        fetchMessagesRef.current(selectedChat.id, false);
      }
    }, 5000);
    
    return () => clearInterval(interval);
  }, [user, selectedChat?.id, activeTab, chatId]);

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const fetchChats = async () => {
    try {
      const res = await axios.get(`${API}/admin/chats`);
      let rows = res.data;
      if (chatId && !rows.some(chat => chat.id === chatId)) {
        const linked = await axios.get(`${API}/admin/chats`, {params: {chat_id: chatId}});
        rows = [...rows, ...linked.data];
      }
      setChats(rows);
      setSelectedChat(prev => prev ? rows.find(chat => chat.id === prev.id) || null : null);
    } catch (err) {
      console.error('Failed to fetch chats', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchDiscountRequests = async () => {
    try {
      const res = await axios.get(`${API}/admin/discount-requests`);
      setDiscountRequests(res.data);
    } catch (err) {
      console.error('Failed to fetch discount requests', err);
    }
  };

  const handleApproveRequest = async (reqId) => {
    if (!adminPrice || parseFloat(adminPrice) <= 0) {
      toast.error('Укажите скидочную цену');
      return;
    }
    setProcessing(true);
    try {
      await axios.put(`${API}/admin/discount-requests/${reqId}/approve`, {
        individual_price: parseFloat(adminPrice),
        response_message: adminResponse
      });
      toast.success('Скидка одобрена');
      setSelectedRequest(null);
      setAdminResponse('');
      setAdminPrice('');
      fetchDiscountRequests();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Ошибка');
    } finally {
      setProcessing(false);
    }
  };

  const handleAccountDiscount = async (reqId, mode) => {
    if (!adminPrice || parseFloat(adminPrice) <= 0 || parseFloat(adminPrice) > 90) {
      toast.error('Укажите процент скидки (1–90)');
      return;
    }
    setProcessing(true);
    try {
      const ep = mode === 'offer' ? 'offer-discount' : 'approve-discount';
      await axios.put(`${API}/admin/discount-requests/${reqId}/${ep}`, {
        discount_percent: parseFloat(adminPrice),
        response_message: adminResponse,
      });
      toast.success(mode === 'offer' ? 'Предложение отправлено' : 'Скидка применена');
      setSelectedRequest(null); setAdminResponse(''); setAdminPrice('');
      fetchDiscountRequests();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Ошибка');
    } finally { setProcessing(false); }
  };

  const handleRejectRequest = async (reqId) => {
    setProcessing(true);
    try {
      await axios.put(`${API}/admin/discount-requests/${reqId}/reject`, {
        response_message: adminResponse
      });
      toast.success('Запрос отклонён');
      setSelectedRequest(null);
      setAdminResponse('');
      setAdminPrice('');
      fetchDiscountRequests();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Ошибка');
    } finally {
      setProcessing(false);
    }
  };

  const fetchProductRequests = async () => {
    try {
      const res = await axios.get(`${API}/admin/product-requests`);
      setProductRequests(res.data);
    } catch (err) {
      console.error('Failed to fetch product requests', err);
    }
  };

  const [aiDrafting, setAiDrafting] = useState(false);
  const generateAiDraft = async () => {
    if (!selectedChat || aiDrafting) return;
    if (newMessage.trim() && !window.confirm('Заменить набранный текст черновиком от ИИ?')) return;
    setAiDrafting(true);
    try {
      const res = await axios.post(`${API}/admin/ai/chat-draft`, { chat_id: selectedChat.id });
      setNewMessage(res.data.draft || '');
      toast.success('Черновик готов — проверьте и отправьте');
    } catch (e) { toast.error(e.response?.data?.detail || 'Не удалось получить черновик'); }
    finally { setAiDrafting(false); }
  };

  const handleSendOffer = async (reqId) => {
    if (!offerPrice || Number(offerPrice) <= 0) {
      toast.error('Укажите цену предложения');
      return;
    }
    setProcessing(true);
    try {
      await axios.put(`${API}/admin/product-requests/${reqId}/respond`, {
        response_message: productReqResponse,
        status: 'offered',
        offer_price: Number(offerPrice),
        offer_quantity: offerQty ? parseInt(offerQty, 10) : null,
        offer_delivery_days: offerDelivery !== '' ? parseInt(offerDelivery, 10) : null,
      });
      toast.success('Предложение отправлено клиенту');
      setSelectedProductReq({
        ...selectedProductReq,
        status: 'offered',
        admin_response: productReqResponse,
        offer_price: Number(offerPrice),
        offer_quantity: offerQty ? parseInt(offerQty, 10) : null,
        offer_delivery_days: offerDelivery !== '' ? parseInt(offerDelivery, 10) : null,
      });
      fetchProductRequests();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Ошибка');
    } finally {
      setProcessing(false);
    }
  };

  const handleRespondProductReq = async (reqId, status) => {
    if ((status === 'completed' || status === 'rejected') && !productReqResponse.trim()) {
      toast.error('Напишите ответ клиенту');
      return;
    }
    setProcessing(true);
    try {
      await axios.put(`${API}/admin/product-requests/${reqId}/respond`, {
        response_message: productReqResponse,
        status
      });
      toast.success(status === 'completed' ? 'Запрос выполнен' : status === 'rejected' ? 'Запрос отклонён' : status === 'processing' ? 'Запрос взят в обработку' : 'Статус обновлён');
      setSelectedProductReq(null);
      setProductReqResponse('');
      fetchProductRequests();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Ошибка');
    } finally {
      setProcessing(false);
    }
  };

  const fetchMessages = async (chatId, showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const res = await axios.get(`${API}/admin/chats/${chatId}/messages`);
      const msgs = Array.isArray(res.data) ? res.data : (res.data.messages || []);
      if (selectedChatId.current !== chatId) return;
      setMessages(msgs);
      // Mark as read via client endpoint  
      fetchChats(); // Refresh unread count
    } catch (err) {
      console.error('Failed to fetch messages', err);
    } finally {
      if (showLoading) setLoading(false);
    }
  };
  fetchMessagesRef.current = fetchMessages;

  const selectChat = (chat) => {
    if (selectedChatId.current !== chat.id) {
      selectedChatId.current = chat.id;
      setMessages([]);
      setNewMessage('');
      setAttachment(null);
      setLabelMenu(false);
    }
    setSelectedChat(chat);
    fetchMessages(chat.id);
  };

  const selectDiscountRequest = (req) => {
    setSelectedRequest(req);
    setAdminResponse(req.admin_response || '');
    setAdminPrice(req.product_id ? String(req.individual_price ?? '') : String(req.offered_discount ?? req.requested_discount ?? ''));
  };
  const selectProductRequest = (req) => {
    setSelectedProductReq(req);
    setProductReqResponse(req.admin_response || '');
    setOfferPrice(String(req.offer_price ?? ''));
    setOfferQty(String(req.offer_quantity ?? ''));
    setOfferDelivery(String(req.offer_delivery_days ?? ''));
  };

  const openedLink = useRef(null);
  useEffect(() => {
    const id = activeTab === 'chats' ? chatId : requestId;
    if (!id) {
      openedLink.current = null;
      return;
    }
    const link = activeTab + '/' + id;
    if (openedLink.current === link) return;
    const list = activeTab === 'chats' ? chats : activeTab === 'discounts' ? discountRequests : productRequests;
    const record = list.find(item => String(item.id) === id);
    if (!record) return;
    openedLink.current = link;
    if (activeTab === 'chats') {
      selectChat(record);
    } else if (activeTab === 'discounts') selectDiscountRequest(record);
    else selectProductRequest(record);
  }, [activeTab, chatId, requestId, chats, discountRequests, productRequests]);

  const sendMessage = async (e) => {
    e.preventDefault();
    if ((!newMessage.trim() && !attachment) || !selectedChat || sending) return;
    const destination = selectedChat.id;
    setSending(true);
    try {
      let attached = attachment;
      if (attached && !attached.url) {
        const form = new FormData();
        form.append('file', attached.file);
        const { data } = await axios.post(`${API}/chat/upload`, form);
        if (!/^https:\/\//i.test(data.url || '')) throw new Error('Не удалось загрузить файл');
        attached = { ...attached, url: data.url, messageType: data.is_image ? 'image' : data.is_video ? 'video' : 'file' };
        if (selectedChatId.current === destination) setAttachment(attached);
      }
      await axios.post(`${API}/admin/chats/${destination}/send`, {
        text: newMessage.trim(),
        ...(attached && {file_url: attached.url, filename: attached.file.name, message_type: attached.messageType}),
      });
      if (selectedChatId.current === destination) {
        setNewMessage('');
        setAttachment(null);
        fetchMessages(destination, false);
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Не удалось отправить сообщение');
    } finally {
      setSending(false);
    }
  };

  const selectAttachment = e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) return toast.error('Максимальный размер вложения — 20 МБ');
    setAttachment({ file });
  };

  const updateMessage = async (msg, remove = false) => {
    const chatId = selectedChat.id;
    const endpoint = `${API}/admin/chats/${chatId}/messages/${msg.id}`;
    try {
      if (remove) {
        if (!window.confirm('Удалить это сообщение?')) return;
        await axios.delete(endpoint);
      } else {
        const text = window.prompt('Редактировать сообщение', msg.text)?.trim();
        if (!text || text === msg.text) return;
        await axios.put(endpoint, { text });
      }
      if (selectedChatId.current === chatId) await fetchMessages(chatId, false);
    } catch { toast.error('Не удалось изменить сообщение'); }
  };

  const formatTime = (dateStr) => {
    const date = new Date(dateStr);
    return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  };

  const formatDate = (dateStr) => {
    const date = new Date(dateStr);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    
    if (date.toDateString() === today.toDateString()) {
      return 'Сегодня';
    } else if (date.toDateString() === yesterday.toDateString()) {
      return 'Вчера';
    } else {
      return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
    }
  };

  const togglePin = async (chatId) => {
    try {
      await axios.put(`${API}/admin/chats/${chatId}/pin`);
      fetchChats();
    } catch { toast.error('Ошибка'); }
  };

  const deleteChat = async (chatId) => {
    if (!window.confirm('Удалить чат?')) return;
    try {
      await axios.delete(`${API}/admin/chats/${chatId}`);
      if (selectedChat?.id === chatId) setSelectedChat(null);
      fetchChats();
      toast.success('Чат удалён');
    } catch { toast.error('Ошибка'); }
  };

  const updateLabel = async (chatId, label) => {
    try {
      await axios.put(`${API}/admin/chats/${chatId}/label?label=${encodeURIComponent(label)}`);
      setLabelMenu(false);
      fetchChats();
    } catch { toast.error('Ошибка'); }
  };

  const LABELS = [
    { value: 'important', label: 'Важный', color: 'bg-red-500' },
    { value: 'vip', label: 'VIP', color: 'bg-yellow-500' },
    { value: 'resolved', label: 'Решён', color: 'bg-green-500' },
    { value: 'waiting', label: 'Ожидание', color: 'bg-blue-500' },
  ];


  const filteredChats = chats.filter(chat => 
    !searchQuery || 
    chat.user_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    chat.user_email?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (authLoading || loading) {
    return (
      <div className={`min-h-48 flex items-center justify-center ${isDark ? 'bg-zinc-950' : ''}`}>
        <motion.div 
          className={`w-8 h-8 border-2 ${isDark ? 'border-orange-500' : 'border-teal-500'} border-t-transparent rounded-full`}
          animate={{ rotate: 360 }}
          transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
        />
      </div>
    );
  }

  return (
    <div className={`min-w-0 ${isDark ? 'bg-zinc-950' : ''}`} data-testid="admin-chats-page">
      <div className="min-w-0">
        {activeTab==='discounts' && <div className="mb-3 flex flex-wrap gap-3 items-center">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={waitingPrices} onChange={e=>{
            const next=new URLSearchParams(params);
            if(e.target.checked)next.set('waiting','1');else next.delete('waiting');
            next.delete('request');next.delete('requestId');setSelectedRequest(null);setParams(next,{replace:true});
          }}/>Только ожидающие ответа</label>
          <SaveAdminList href={'/admin/communications?sub=discounts&kind=prices'+(waitingPrices?'&waiting=1':'')} suggestedName={waitingPrices?'Клиенты ждут цену':''}/>
        </div>}
        {/* Discount Requests Tab */}
        {activeTab === 'discounts' && (
          <div className="glass-card overflow-hidden flex flex-col md:flex-row h-[calc(100vh-240px)] min-h-[500px]" data-testid="discount-requests-panel">
            {/* Requests List */}
            <div className={`w-full md:w-80 max-h-44 md:max-h-none flex-shrink-0 border-b md:border-b-0 md:border-r ${isDark ? 'border-zinc-800' : 'border-zinc-200'} flex flex-col overflow-y-auto`}>
              {visibleDiscounts.length === 0 ? (
                <div className="flex-1 flex items-center justify-center">
                  <p className={`text-sm ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>Нет запросов</p>
                </div>
              ) : (
                visibleDiscounts.map(req => (
                  <div
                    key={req.id}
                    onClick={() => selectDiscountRequest(req)}
                    className={`p-4 border-b cursor-pointer transition-colors ${
                      selectedRequest?.id === req.id
                        ? isDark ? 'bg-zinc-800' : 'bg-teal-50'
                        : isDark ? 'hover:bg-zinc-800/50' : 'hover:bg-slate-50'
                    } ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}
                    data-testid={`discount-request-${req.id}`}
                  >
                    <div className="flex items-start gap-3">
                      {req.product_image_url ? (
                        <img src={req.product_image_url} alt="" className="w-10 h-10 rounded-lg object-cover border flex-shrink-0" />
                      ) : (
                        <div className={`w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 ${isDark ? 'bg-zinc-700' : 'bg-slate-100'}`}>
                          <Tag className="w-4 h-4 text-slate-400" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-semibold truncate ${isDark ? 'text-zinc-100' : 'text-slate-800'}`}>
                          {req.user_name || req.user_email}
                        </p>
                        <p className={`text-xs truncate ${isDark ? 'text-zinc-500' : 'text-slate-500'}`}>
                          {req.product_name}
                        </p>
                        <p className={`text-xs font-mono ${isDark ? 'text-zinc-600' : 'text-slate-400'}`}>
                          {req.product_article} · {req.client_status === 'wholesale' ? 'опт ' : ''}{new Intl.NumberFormat('ru-RU').format(req.current_price)} ₽
                        </p>
                      </div>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex-shrink-0 ${
                        req.status === 'pending' ? 'bg-amber-100 text-amber-700' :
                        req.status === 'approved' ? 'bg-green-100 text-green-700' :
                        'bg-red-100 text-red-700'
                      }`}>
                        {req.status === 'pending' ? 'Ожидает' : req.status === 'approved' ? 'Одобрен' : req.status === 'used' ? 'Использован' : req.status === 'expired' ? 'Истёк' : 'Отклонён'}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Request Detail */}
            <div className="min-w-0 min-h-0 flex-1 flex flex-col">
              {selectedRequest ? (
                <>
                  <div className={`p-5 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                    <div className="flex items-center gap-4">
                      {selectedRequest.product_image_url && (
                        <img src={selectedRequest.product_image_url} alt="" className="w-16 h-16 rounded-xl object-cover border" />
                      )}
                      <div>
                        <h3 className={`font-bold ${isDark ? 'text-zinc-100' : 'text-slate-800'}`}>{selectedRequest.product_name}</h3>
                        <p className={`text-sm font-mono ${isDark ? 'text-zinc-500' : 'text-slate-500'}`}>{selectedRequest.product_article}</p>
                        <p className={`text-sm ${isDark ? 'text-zinc-400' : 'text-slate-600'}`}>
                          {selectedRequest.client_status === 'wholesale' ? 'Оптовая цена клиента' : 'Текущая цена'}: <span className="font-bold" data-testid="discount-request-current-price">{new Intl.NumberFormat('ru-RU').format(selectedRequest.current_price)} ₽</span>
                          {selectedRequest.client_status === 'wholesale' && selectedRequest.retail_price != null && <span className="ml-2 text-xs text-slate-400" data-testid="discount-request-retail-price">(розница {new Intl.NumberFormat('ru-RU').format(selectedRequest.retail_price)} ₽)</span>}
                        </p>
                      </div>
                    </div>
                    <div className={`mt-3 flex items-center gap-3 text-sm ${isDark ? 'text-zinc-500' : 'text-slate-500'}`}>
                      <User className="w-4 h-4" />
                      <span>{selectedRequest.user_name} ({selectedRequest.user_email})</span>
                      <Clock className="w-4 h-4 ml-2" />
                      <span>{new Date(selectedRequest.created_at).toLocaleString('ru-RU')}</span>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto p-5 space-y-4">
                    {/* Client message */}
                    <div className={`p-4 rounded-xl ${isDark ? 'bg-zinc-800/50 border border-zinc-700' : 'bg-slate-50 border border-slate-200'}`}>
                      <p className={`text-xs font-bold uppercase tracking-wider mb-2 ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>Сообщение клиента</p>
                      <p className={`text-sm leading-relaxed ${isDark ? 'text-zinc-300' : 'text-slate-700'}`}>{selectedRequest.message}</p>
                    </div>

                    {/* Attached image */}
                    {selectedRequest.image_url && (
                      <div>
                        <p className={`text-xs font-bold uppercase tracking-wider mb-2 ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>Прикреплённое фото</p>
                        <img
                          src={selectedRequest.image_url}
                          alt="Скриншот"
                          className="max-w-sm rounded-xl border cursor-pointer hover:opacity-90 transition-opacity"
                          onClick={() => setLightboxImage(selectedRequest.image_url)}
                        />
                      </div>
                    )}

                    {/* Already processed */}
                    {!['pending', 'offered'].includes(selectedRequest.status) && (
                      <div className={`p-4 rounded-xl ${
                        ['approved', 'accepted', 'used', 'expired'].includes(selectedRequest.status)
                          ? isDark ? 'bg-green-500/10 border border-green-500/30' : 'bg-green-50 border border-green-200'
                          : isDark ? 'bg-red-500/10 border border-red-500/30' : 'bg-red-50 border border-red-200'
                      }`}>
                        <p className={`text-sm font-bold ${
                          ['approved', 'accepted', 'used', 'expired'].includes(selectedRequest.status)
                            ? isDark ? 'text-green-400' : 'text-green-700'
                            : isDark ? 'text-red-400' : 'text-red-700'
                        }`}>
                          {selectedRequest.product_id
                            ? (['approved', 'used', 'expired'].includes(selectedRequest.status) ? `${{ approved: 'Одобрено', used: 'Использована в заказе', expired: 'Истекла (48 ч)' }[selectedRequest.status]} — скидочная цена: ${new Intl.NumberFormat('ru-RU').format(selectedRequest.individual_price)} ₽` : 'Отклонено')
                            : (selectedRequest.status === 'approved' ? `Скидка применена: ${selectedRequest.approved_discount}%`
                              : selectedRequest.status === 'accepted' ? `Клиент принял: ${selectedRequest.approved_discount || selectedRequest.offered_discount}%`
                              : selectedRequest.status === 'rejected_by_client' ? 'Клиент отклонил предложение'
                              : 'Отклонено')}
                        </p>
                        {selectedRequest.admin_response && (
                          <p className={`text-sm mt-1 ${isDark ? 'text-zinc-400' : 'text-slate-600'}`}>{selectedRequest.admin_response}</p>
                        )}
                      </div>
                    )}

                    {/* Admin action area */}
                    {(selectedRequest.status === 'pending' || selectedRequest.status === 'offered') && (
                      selectedRequest.product_id ? (
                      <div className={`p-4 rounded-xl space-y-3 ${isDark ? 'bg-zinc-800/30 border border-zinc-700/50' : 'bg-white border border-slate-200'}`}>
                        <p className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>Ваш ответ</p>
                        <div>
                          <label className={`text-xs font-semibold block mb-1 ${isDark ? 'text-zinc-400' : 'text-slate-600'}`}>Скидочная цена (₽)</label>
                          <Input type="number" value={adminPrice} onChange={(e) => setAdminPrice(e.target.value)} placeholder="Укажите цену..." className={`${isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-100' : ''}`} data-testid="admin-price-input" />
                        </div>
                        <div>
                          <label className={`text-xs font-semibold block mb-1 ${isDark ? 'text-zinc-400' : 'text-slate-600'}`}>Сообщение клиенту (необязательно)</label>
                          <Textarea value={adminResponse} onChange={(e) => setAdminResponse(e.target.value)} placeholder="Ваш комментарий..." className={`min-h-[60px] ${isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-100' : ''}`} data-testid="admin-response-input" />
                        </div>
                        <div className="flex gap-2">
                          <Button onClick={() => handleApproveRequest(selectedRequest.id)} disabled={processing || !adminPrice} className="flex-1 bg-green-500 hover:bg-green-600 text-white" data-testid="approve-discount-btn">
                            {processing ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Check className="w-4 h-4 mr-2" />}Одобрить
                          </Button>
                          <Button onClick={() => handleRejectRequest(selectedRequest.id)} disabled={processing} variant="outline" className="flex-1 border-red-300 text-red-600 hover:bg-red-50" data-testid="reject-discount-btn">
                            {processing ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <XCircle className="w-4 h-4 mr-2" />}Отклонить
                          </Button>
                        </div>
                      </div>
                      ) : (
                      <div className={`p-4 rounded-xl space-y-3 ${isDark ? 'bg-zinc-800/30 border border-zinc-700/50' : 'bg-white border border-slate-200'}`} data-testid="account-discount-actions">
                        <p className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>Индивидуальная скидка на все заказы{selectedRequest.status === 'offered' ? ' (предложено, ждём клиента)' : ''}</p>
                        <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-slate-500'}`}>Клиент запросил: <b>{selectedRequest.requested_discount}%</b>{selectedRequest.reason ? ` · «${selectedRequest.reason}»` : ''}</p>
                        <div>
                          <label className={`text-xs font-semibold block mb-1 ${isDark ? 'text-zinc-400' : 'text-slate-600'}`}>Ваш процент скидки, %</label>
                          <Input type="number" min="1" max="90" value={adminPrice} onChange={(e) => setAdminPrice(e.target.value)} placeholder="например, 5" className={`${isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-100' : ''}`} data-testid="account-discount-input" />
                        </div>
                        <div>
                          <label className={`text-xs font-semibold block mb-1 ${isDark ? 'text-zinc-400' : 'text-slate-600'}`}>Комментарий / обоснование (необязательно)</label>
                          <Textarea value={adminResponse} onChange={(e) => setAdminResponse(e.target.value)} placeholder="Ваш комментарий..." className={`min-h-[60px] ${isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-100' : ''}`} data-testid="account-discount-response" />
                        </div>
                        <div className="flex gap-2 flex-wrap">
                          <Button onClick={() => handleAccountDiscount(selectedRequest.id, 'approve')} disabled={processing || !adminPrice} className="flex-1 bg-green-500 hover:bg-green-600 text-white" data-testid="account-discount-approve-btn">
                            {processing ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Check className="w-4 h-4 mr-2" />}Применить сразу
                          </Button>
                          <Button onClick={() => handleAccountDiscount(selectedRequest.id, 'offer')} disabled={processing || !adminPrice} className="flex-1 bg-teal-500 hover:bg-teal-600 text-white" data-testid="account-discount-offer-btn">
                            {processing ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Send className="w-4 h-4 mr-2" />}Предложить
                          </Button>
                          <Button onClick={() => handleRejectRequest(selectedRequest.id)} disabled={processing} variant="outline" className="border-red-300 text-red-600 hover:bg-red-50" data-testid="account-discount-reject-btn">
                            <XCircle className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                      )
                    )}
                  </div>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center">
                  <div className="text-center">
                    <Tag className={`w-12 h-12 mx-auto mb-3 ${isDark ? 'text-zinc-700' : 'text-slate-300'}`} />
                    <p className={`text-sm ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>Выберите запрос для просмотра</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Product Requests Tab */}
        {activeTab === 'products' && (
          <div className="glass-card overflow-hidden flex flex-col md:flex-row h-[calc(100vh-240px)] min-h-[500px]" data-testid="product-requests-panel">
            {/* Requests List */}
            <div className={`w-full md:w-80 max-h-44 md:max-h-none flex-shrink-0 border-b md:border-b-0 md:border-r ${isDark ? 'border-zinc-800' : 'border-zinc-200'} flex flex-col overflow-y-auto`}>
              {productRequests.length === 0 ? (
                <div className="flex-1 flex items-center justify-center">
                  <p className={`text-sm ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>Нет запросов</p>
                </div>
              ) : (
                productRequests.map(req => (
                  <div
                    key={req.id}
                    onClick={() => selectProductRequest(req)}
                    className={`p-4 border-b cursor-pointer transition-colors ${
                      selectedProductReq?.id === req.id
                        ? isDark ? 'bg-zinc-800' : 'bg-blue-50'
                        : isDark ? 'hover:bg-zinc-800/50' : 'hover:bg-slate-50'
                    } ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}
                    data-testid={`product-request-${req.id}`}
                  >
                    <div className="flex items-start gap-3">
                      <div className={`w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 ${isDark ? 'bg-zinc-700' : 'bg-blue-100'}`}>
                        <Package className={`w-4 h-4 ${isDark ? 'text-blue-400' : 'text-blue-500'}`} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-semibold truncate ${isDark ? 'text-zinc-100' : 'text-slate-800'}`}>
                          {req.user_name || req.user_email}
                        </p>
                        <p className={`text-xs font-mono font-bold ${isDark ? 'text-zinc-400' : 'text-slate-600'}`}>
                          {req.article}
                        </p>
                        <p className={`text-xs ${isDark ? 'text-zinc-600' : 'text-slate-400'}`}>
                          Кол-во: {req.quantity} {req.product_name ? `· ${req.product_name.substring(0, 25)}...` : ''}
                        </p>
                      </div>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex-shrink-0 ${
                        req.status === 'pending' ? 'bg-amber-100 text-amber-700' :
                        req.status === 'completed' ? 'bg-green-100 text-green-700' :
                        req.status === 'processing' ? 'bg-blue-100 text-blue-700' :
                        req.status === 'offered' ? 'bg-teal-100 text-teal-700' :
                        req.status === 'accepted' ? 'bg-emerald-100 text-emerald-700' :
                        'bg-red-100 text-red-700'
                      }`}>
                        {req.status === 'pending' ? 'На рассмотрении' : req.status === 'completed' ? 'Выполнен' : req.status === 'processing' ? 'В обработке' : req.status === 'offered' ? 'Предложение' : req.status === 'accepted' ? 'Принято' : req.status === 'rejected_by_client' ? 'Отклонён клиентом' : 'Отклонён'}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Request Detail */}
            <div className="min-w-0 min-h-0 flex-1 flex flex-col">
              {selectedProductReq ? (
                <>
                  <div className={`p-5 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                    <div className="flex items-center gap-4">
                      <div className={`w-14 h-14 rounded-xl flex items-center justify-center ${isDark ? 'bg-blue-500/10 border border-blue-500/30' : 'bg-blue-100'}`}>
                        <Package className={`w-6 h-6 ${isDark ? 'text-blue-400' : 'text-blue-600'}`} />
                      </div>
                      <div>
                        <h3 className={`font-bold font-mono text-lg ${isDark ? 'text-zinc-100' : 'text-slate-800'}`}>{selectedProductReq.article}</h3>
                        {selectedProductReq.product_name && (
                          <p className={`text-sm ${isDark ? 'text-zinc-400' : 'text-slate-500'}`}>{selectedProductReq.product_name}</p>
                        )}
                        <p className={`text-sm font-semibold ${isDark ? 'text-blue-400' : 'text-blue-600'}`}>
                          Количество: {selectedProductReq.quantity} шт.
                        </p>
                      </div>
                    </div>
                    <div className={`mt-3 flex items-center gap-3 text-sm ${isDark ? 'text-zinc-500' : 'text-slate-500'}`}>
                      <User className="w-4 h-4" />
                      <span>{selectedProductReq.user_name} ({selectedProductReq.user_email})</span>
                      <Clock className="w-4 h-4 ml-2" />
                      <span>{new Date(selectedProductReq.created_at).toLocaleString('ru-RU')}</span>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto p-5 space-y-4">
                    {selectedProductReq.comment && (
                      <div className={`p-4 rounded-xl ${isDark ? 'bg-zinc-800/50 border border-zinc-700' : 'bg-slate-50 border border-slate-200'}`}>
                        <p className={`text-xs font-bold uppercase tracking-wider mb-2 ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>Комментарий клиента</p>
                        <p className={`text-sm leading-relaxed ${isDark ? 'text-zinc-300' : 'text-slate-700'}`}>{selectedProductReq.comment}</p>
                      </div>
                    )}

                    {(selectedProductReq.status === 'completed' || selectedProductReq.status === 'rejected') && (
                      <div className={`p-4 rounded-xl ${
                        selectedProductReq.status === 'completed'
                          ? isDark ? 'bg-green-500/10 border border-green-500/30' : 'bg-green-50 border border-green-200'
                          : isDark ? 'bg-red-500/10 border border-red-500/30' : 'bg-red-50 border border-red-200'
                      }`}>
                        <p className={`text-sm font-bold ${
                          selectedProductReq.status === 'completed' ? isDark ? 'text-green-400' : 'text-green-700'
                          : isDark ? 'text-red-400' : 'text-red-700'
                        }`}>
                          {selectedProductReq.status === 'completed' ? 'Запрос выполнен' : 'Запрос отклонён'}
                        </p>
                        {selectedProductReq.admin_response && (
                          <p className={`text-sm mt-1 ${isDark ? 'text-zinc-400' : 'text-slate-600'}`}>{selectedProductReq.admin_response}</p>
                        )}
                      </div>
                    )}

                    {(selectedProductReq.offer_price != null && ['offered', 'accepted', 'rejected_by_client'].includes(selectedProductReq.status)) && (
                      <div className={`p-4 rounded-xl ${
                        selectedProductReq.status === 'accepted'
                          ? isDark ? 'bg-emerald-500/10 border border-emerald-500/30' : 'bg-emerald-50 border border-emerald-200'
                          : selectedProductReq.status === 'rejected_by_client'
                          ? isDark ? 'bg-red-500/10 border border-red-500/30' : 'bg-red-50 border border-red-200'
                          : isDark ? 'bg-teal-500/10 border border-teal-500/30' : 'bg-teal-50 border border-teal-200'
                      }`} data-testid="admin-offer-summary">
                        <p className={`text-sm font-bold ${isDark ? 'text-teal-300' : 'text-teal-700'}`}>
                          {selectedProductReq.status === 'accepted' ? '✅ Клиент принял предложение' : selectedProductReq.status === 'rejected_by_client' ? '❌ Клиент отклонил предложение' : '⏳ Предложение отправлено, ждём решения клиента'}
                        </p>
                        <div className={`text-sm mt-2 flex flex-wrap gap-x-4 gap-y-1 ${isDark ? 'text-zinc-300' : 'text-slate-700'}`}>
                          <span>Цена: <b>{new Intl.NumberFormat('ru-RU').format(Math.round(selectedProductReq.offer_price))} ₽/шт</b></span>
                          {selectedProductReq.offer_quantity != null && <span>Кол-во: <b>{selectedProductReq.offer_quantity} шт</b></span>}
                          {selectedProductReq.offer_delivery_days != null && <span>Срок: <b>{selectedProductReq.offer_delivery_days} дн.</b></span>}
                        </div>
                        {selectedProductReq.admin_response && (
                          <p className={`text-sm mt-1 italic ${isDark ? 'text-zinc-400' : 'text-slate-600'}`}>«{selectedProductReq.admin_response}»</p>
                        )}
                        {selectedProductReq.client_reject_reason && (
                          <p className={`text-sm mt-1 ${isDark ? 'text-red-300' : 'text-red-600'}`}>Причина отказа: {selectedProductReq.client_reject_reason}</p>
                        )}
                      </div>
                    )}

                    {(selectedProductReq.status === 'pending' || selectedProductReq.status === 'processing' || selectedProductReq.status === 'offered') && (
                      <div className={`p-4 rounded-xl space-y-3 ${isDark ? 'bg-zinc-800/30 border border-zinc-700/50' : 'bg-white border border-slate-200'}`}>
                        {selectedProductReq.status === 'processing' && (
                          <p className={`text-xs font-bold ${isDark ? 'text-blue-400' : 'text-blue-600'}`}>Запрос в обработке</p>
                        )}
                        {selectedProductReq.status === 'offered' && (
                          <p className={`text-xs font-bold ${isDark ? 'text-teal-400' : 'text-teal-600'}`}>Можно изменить предложение</p>
                        )}
                        <p className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>Ваш ответ / сообщение</p>
                        <Textarea
                          value={productReqResponse}
                          onChange={(e) => setProductReqResponse(e.target.value)}
                          placeholder="Напишите ответ клиенту..."
                          className={`min-h-[60px] ${isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-100' : ''}`}
                          data-testid="product-req-response-input"
                        />
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className={`text-[11px] font-semibold ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>Цена ₽/шт</label>
                            <input type="number" min="0" value={offerPrice} onChange={(e) => setOfferPrice(e.target.value)} placeholder="0"
                              className={`w-full h-9 px-2 rounded-md border text-sm ${isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-100' : 'border-slate-200'}`} data-testid="offer-price-input" />
                          </div>
                          <div>
                            <label className={`text-[11px] font-semibold ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>Кол-во</label>
                            <input type="number" min="0" value={offerQty} onChange={(e) => setOfferQty(e.target.value)} placeholder={String(selectedProductReq.quantity || '')}
                              className={`w-full h-9 px-2 rounded-md border text-sm ${isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-100' : 'border-slate-200'}`} data-testid="offer-qty-input" />
                          </div>
                          <div>
                            <label className={`text-[11px] font-semibold ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>Срок, дн.</label>
                            <input type="number" min="0" value={offerDelivery} onChange={(e) => setOfferDelivery(e.target.value)} placeholder="—"
                              className={`w-full h-9 px-2 rounded-md border text-sm ${isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-100' : 'border-slate-200'}`} data-testid="offer-delivery-input" />
                          </div>
                        </div>
                        <Button
                          onClick={() => handleSendOffer(selectedProductReq.id)}
                          disabled={processing || !offerPrice}
                          className="w-full bg-teal-500 hover:bg-teal-600 text-white"
                          data-testid="send-offer-btn"
                        >
                          {processing ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Tag className="w-4 h-4 mr-2" />}
                          {selectedProductReq.status === 'offered' ? 'Обновить предложение' : 'Отправить предложение'}
                        </Button>
                        <div className="flex gap-2">
                          {selectedProductReq.status === 'pending' && (
                            <Button
                              onClick={() => handleRespondProductReq(selectedProductReq.id, 'processing')}
                              disabled={processing}
                              className="flex-1 bg-blue-500 hover:bg-blue-600 text-white"
                              data-testid="processing-product-req-btn"
                            >
                              {processing ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Clock className="w-4 h-4 mr-2" />}
                              В обработку
                            </Button>
                          )}
                          <Button
                            onClick={() => handleRespondProductReq(selectedProductReq.id, 'completed')}
                            disabled={processing || !productReqResponse.trim()}
                            className="flex-1 bg-green-500 hover:bg-green-600 text-white"
                            data-testid="complete-product-req-btn"
                          >
                            {processing ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Check className="w-4 h-4 mr-2" />}
                            Выполнен
                          </Button>
                          <Button
                            onClick={() => handleRespondProductReq(selectedProductReq.id, 'rejected')}
                            disabled={processing || !productReqResponse.trim()}
                            variant="outline"
                            className="border-red-300 text-red-600 hover:bg-red-50"
                            data-testid="reject-product-req-btn"
                          >
                            <XCircle className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center">
                  <div className="text-center">
                    <Package className={`w-12 h-12 mx-auto mb-3 ${isDark ? 'text-zinc-700' : 'text-slate-300'}`} />
                    <p className={`text-sm ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>Выберите запрос для просмотра</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Chats Tab */}
        {activeTab === 'chats' && (
        <div className={`glass-card overflow-hidden flex flex-col md:flex-row h-[calc(100vh-240px)] min-h-[500px]`}>
          {/* Chats List */}
          <div className={`w-full md:w-80 max-h-48 md:max-h-none flex-shrink-0 border-b md:border-b-0 md:border-r ${isDark ? 'border-zinc-800' : 'border-zinc-200'} flex flex-col`}>
            {/* Search */}
            <div className="p-4">
              <div className="relative">
                <Search className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 ${isDark ? 'text-zinc-500' : 'text-slate-400'}`} />
                <Input
                  placeholder="Поиск чатов..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10 glass-input"
                />
              </div>
            </div>
            
            {/* Chats */}
            <div className="flex-1 overflow-y-auto">
              {filteredChats.length === 0 ? (
                <div className={`text-center py-12 ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>
                  <MessageCircle className="w-12 h-12 mx-auto mb-2 opacity-30" />
                  <p>Чатов нет</p>
                </div>
              ) : (
                filteredChats.map(chat => (
                  <motion.button
                    key={chat.id}
                    onClick={() => selectChat(chat)}
                    className={`w-full p-4 flex items-center gap-3 transition-colors text-left ${
                      selectedChat?.id === chat.id 
                        ? isDark ? 'bg-orange-500/10 border-l-2 border-orange-500' : 'bg-teal-500/10 border-l-2 border-teal-500'
                        : isDark ? 'hover:bg-zinc-800/50' : 'hover:bg-white/50'
                    }`}
                    whileHover={{ x: 2 }}
                  >
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${isDark ? 'bg-zinc-800' : 'bg-slate-100'}`}>
                      <User className={`w-5 h-5 ${isDark ? 'text-zinc-400' : 'text-slate-500'}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {chat.pinned && <Pin className={`w-3 h-3 flex-shrink-0 ${isDark ? 'text-orange-400' : 'text-teal-500'}`} />}
                          <span className={`font-medium truncate ${isDark ? 'text-zinc-200' : 'text-slate-700'}`}>
                            {chat.user_name || 'Без имени'}
                          </span>
                          {chat.labels?.map(l => {
                            const labelDef = LABELS.find(lb => lb.value === l) || { label: l, color: 'bg-slate-600' };
                            return labelDef ? (
                              <span key={l} className={`w-2 h-2 rounded-full flex-shrink-0 ${labelDef.color}`} title={labelDef.label} />
                            ) : null;
                          })}
                        </div>
                        {chat.unread_count > 0 && (
                          <span className="w-5 h-5 bg-red-500 text-white text-xs rounded-full flex items-center justify-center flex-shrink-0">
                            {chat.unread_count}
                          </span>
                        )}
                      </div>
                      <p className={`text-xs truncate ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>
                        {chat.last_message || 'Нет сообщений'}
                      </p>
                    </div>
                  </motion.button>
                ))
              )}
            </div>
          </div>

          {/* Messages Area */}
          <div className="min-w-0 min-h-0 flex-1 flex flex-col">
            {selectedChat ? (
              <>
                {/* Chat Header */}
                <div className={`p-4 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-200'} flex items-center justify-between`}>
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center ${isDark ? 'bg-zinc-800' : 'bg-slate-100'}`}>
                      <User className={`w-5 h-5 ${isDark ? 'text-orange-400' : 'text-teal-600'}`} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className={`font-medium ${isDark ? 'text-zinc-200' : 'text-slate-700'}`}>
                          {selectedChat.user_name || 'Без имени'}
                        </h3>
                        {selectedChat.pinned && (
                          <Pin className={`w-3 h-3 ${isDark ? 'text-orange-400' : 'text-teal-500'}`} />
                        )}
                        {selectedChat.labels?.map(l => {
                          const labelDef = LABELS.find(lb => lb.value === l) || { label: l, color: 'bg-slate-600' };
                          return labelDef ? (
                            <span key={l} className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full text-white ${labelDef.color}`}>
                              {labelDef.label}
                            </span>
                          ) : null;
                        })}
                      </div>
                      <p className={`text-xs ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>
                        {selectedChat.user_email}
                      </p>
                    </div>
                  </div>
                  {/* Action Buttons */}
                  <div className="flex items-center gap-1">
                    <><Button
                      variant="ghost"
                      size="sm"
                      onClick={() => togglePin(selectedChat.id)}
                      title={selectedChat.pinned ? 'Открепить' : 'Закрепить'}
                      className={selectedChat.pinned ? (isDark ? 'text-orange-400' : 'text-teal-500') : (isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-slate-400 hover:text-slate-600')}
                      data-testid="chat-pin-btn"
                    >
                      <Pin className="w-4 h-4" />
                    </Button>
                    <Button variant="ghost" size="sm" aria-label="Скопировать ID чата" title="Скопировать ID чата" onClick={async () => {
                      try { await navigator.clipboard.writeText(selectedChat.id); toast.success('ID чата скопирован'); }
                      catch { window.prompt('ID чата', selectedChat.id); }
                    }}><Copy size={15} /></Button>
                    {/* Label dropdown */}
                    <div className="relative group">
                      <Button
                        variant="ghost"
                        size="sm"
                        className={isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-slate-400 hover:text-slate-600'}
                        type="button" aria-label="Метки чата" aria-expanded={labelMenu}
                        onClick={() => setLabelMenu(!labelMenu)}
                        data-testid="chat-label-btn"
                      >
                        <Tag className="w-4 h-4" />
                      </Button>
                      <div className={`absolute right-0 top-full mt-1 w-36 rounded-lg shadow-xl border z-50 ${labelMenu ? 'block' : 'hidden'} ${isDark ? 'bg-zinc-800 border-zinc-700' : 'bg-white border-zinc-200'}`}>
                        {[...LABELS, ...(selectedChat.labels || []).filter(label => label && !LABELS.some(l => l.value === label)).map(label => ({ value: label, label, color: 'bg-slate-600' }))].map(l => (
                          <button
                            key={l.value}
                            onClick={() => updateLabel(selectedChat.id, l.value)}
                            className={`w-full text-left px-3 py-2 text-xs flex items-center gap-2 transition-colors ${isDark ? 'hover:bg-zinc-700 text-zinc-300' : 'hover:bg-zinc-50 text-slate-700'}`}
                            data-testid={`chat-label-${l.value || 'none'}`}
                          >
                            {l.color && <span className={`w-2 h-2 rounded-full ${l.color}`} />}
                            {l.label}
                            {selectedChat.labels?.includes(l.value) && <Check className="w-3 h-3 ml-auto" />}
                          </button>
                        ))}
                        <button className="w-full px-3 py-2 text-left text-sm" onClick={() => {
                          const label = window.prompt('Название метки')?.trim();
                          if (label && !selectedChat.labels?.includes(label)) updateLabel(selectedChat.id, label);
                        }}>Своя метка…</button>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => deleteChat(selectedChat.id)}
                      className="text-red-400 hover:text-red-500"
                      data-testid="chat-delete-btn"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button></>
                  </div>
                </div>

                {/* Messages */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {messages.map((msg, index) => {
                    const isAdmin = msg.sender_type === 'admin';
                    const url = mediaUrl(msg.file_url || msg.text);
                    const showDate = index === 0 || 
                      formatDate(messages[index - 1].created_at) !== formatDate(msg.created_at);
                    
                    return (
                      <div key={msg.id}>
                        {showDate && (
                          <div className="text-center my-4">
                            <span className={`text-xs px-3 py-1 rounded-full ${isDark ? 'bg-zinc-800 text-zinc-500' : 'bg-slate-100 text-slate-400'}`}>
                              {formatDate(msg.created_at)}
                            </span>
                          </div>
                        )}
                        <motion.div
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          className={`flex ${isAdmin ? 'justify-end' : 'justify-start'}`}
                        >
                          <div className={`max-w-[70%] ${
                            isAdmin 
                              ? isDark ? 'bg-orange-500/20 text-orange-100' : 'bg-teal-500/20 text-green-900'
                              : isDark ? 'bg-zinc-800 text-zinc-200' : 'bg-white text-slate-700'
                          } rounded-2xl px-4 py-2 shadow-sm`}>
                            {msg.staff_label && <small className="mb-1 block font-semibold text-teal-800">{msg.staff_label}</small>}
                            {url && msg.message_type === 'image' && <button type="button" onClick={() => setLightboxImage(url)}><img src={url} alt={msg.filename || 'Изображение'} className="max-w-full rounded-lg"/></button>}
                            {url && msg.message_type === 'video' && <button type="button" className="flex items-center gap-2 underline" onClick={() => setLightboxVideo(url)}><Play size={16}/>Открыть видео</button>}
                            {url && msg.message_type === 'file' && <a href={url} className="flex items-center gap-2 underline" target="_blank" rel="noreferrer"><Download size={16}/>{msg.filename || 'Открыть файл'}</a>}
                            {msg.finder && <FinderPhotos message={msg}/>}
                            {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text.split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
                              /^https?:\/\//i.test(part) ? <a key={i} href={part} target="_blank" rel="noreferrer" className="underline">{part}</a> : part
                            )}</p>}
                            <div className={`flex items-center gap-1 justify-end mt-1`}>
                              <span className={`text-xs ${
                                isAdmin 
                                  ? isDark ? 'text-orange-300/60' : 'text-teal-600/60'
                                  : isDark ? 'text-zinc-500' : 'text-slate-400'
                              }`}>{formatTime(msg.created_at)}</span>
                              {msg.edited && <span className="text-xs">ред.</span>}
                              {isAdmin && <button type="button" aria-label="Редактировать сообщение" onClick={() => updateMessage(msg)}><Pencil size={13}/></button>}
                              <button type="button" aria-label="Удалить сообщение" onClick={() => updateMessage(msg, true)}><Trash2 size={13}/></button>
                              {isAdmin && (
                                msg.read 
                                  ? <CheckCheck className="w-3 h-3 text-blue-500" />
                                  : <Check className="w-3 h-3 text-zinc-400" />
                              )}
                            </div>
                          </div>
                        </motion.div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>

                {/* Input */}
                <form onSubmit={sendMessage} className={`p-4 border-t ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                  {attachment && <div className="mb-2 flex items-center gap-2 text-sm">Вложение: {attachment.file.name} <button type="button" disabled={sending} aria-label="Убрать вложение" onClick={() => setAttachment(null)}><X size={14}/></button></div>}
                  <div className="flex items-center gap-2">
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={selectAttachment}
                      accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.rar,.7z"
                      className="hidden"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={sending}
                      title="Прикрепить файл"
                      className={isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-slate-500 hover:text-slate-700'}
                    >
                      <Paperclip className="w-5 h-5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={generateAiDraft}
                      disabled={sending || aiDrafting}
                      title="Черновик ответа от ИИ — вы сможете отредактировать его перед отправкой"
                      className={isDark ? 'text-orange-400 hover:text-orange-300' : 'text-teal-600 hover:text-teal-700'}
                      data-testid="ai-draft-btn"
                    >
                      {aiDrafting ? <Loader2 className="w-5 h-5 animate-spin" /> : <span className="text-xs font-bold">ИИ</span>}
                    </Button>
                    <Input
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      data-testid="admin-chat-input"
                      placeholder="Напишите сообщение..."
                      className="flex-1 glass-input"
                      disabled={sending}
                    />
                    <Button
                      type="submit"
                      disabled={(!newMessage.trim() && !attachment) || sending}
                      className={`${isDark ? 'bg-orange-500 hover:bg-orange-600' : 'bg-green-500 hover:bg-green-600'} text-white`}
                    >
                      <Send className="w-5 h-5" />
                    </Button>
                  </div>
                </form>
              </>
            ) : (
              <div className={`flex-1 flex items-center justify-center ${isDark ? 'text-zinc-500' : 'text-slate-400'}`}>
                <div className="text-center">
                  <MessageCircle className="w-16 h-16 mx-auto mb-4 opacity-30" />
                  <p>Выберите чат для просмотра сообщений</p>
                </div>
              </div>
            )}
          </div>
        </div>
        )}
      </div>

      {/* Lightbox */}
      {lightboxImage && <ImageLightbox src={lightboxImage} onClose={() => setLightboxImage(null)} />}
      {lightboxVideo && <VideoLightbox src={lightboxVideo} onClose={() => setLightboxVideo(null)} />}
    </div>
  );
}
