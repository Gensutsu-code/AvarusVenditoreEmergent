import '../pages/AdminWorkspace.css';
import { Link, useLocation } from 'react-router-dom';
import { ShoppingCart, User, LogOut, Heart, Package, Gift, Newspaper, MessageCircle, Bell, Wallet, CreditCard } from 'lucide-react';
import { AdminDesktopNav } from './admin/AdminNav';

import { RegionWarehouses } from './RegionWarehouses';
import { useFeatures } from '../context/FeaturesContext';
import { Sparkles as AiIcon, Briefcase as ManagerIcon, Warehouse as GarageIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { AdminNotifications } from './AdminNotifications';
import { Search } from 'lucide-react';
import { SearchDropdown } from './SearchDropdown';
import { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'sonner';
import axios from 'axios';
import { playNotificationSound, showPushNotification, requestNotificationPermission } from '../utils/notifications';

import AvoptBrand from './avopt-brand/AvoptBrand';
import { MiniCart } from './MiniCart';

const actionStyle = 'relative inline-flex h-10 items-center justify-center gap-2 rounded-xl px-2 text-sm font-semibold text-slate-700 hover:bg-teal-50 hover:text-teal-700';

const spring = { type: 'spring', stiffness: 400, damping: 17 };

// Header link with the icon hover animation of the original design
function AnimatedLink({ to, label, icon: Icon, tone, iconMotion, labelClass = 'hidden xl:inline', children, iconClass = '' }) {
  return <Link to={to} title={label} aria-label={label} className="relative" data-testid={`header-${to.slice(1)}-link`}>
    <motion.span className="flex h-10 items-center gap-2 rounded-xl px-2 text-sm font-semibold" initial="rest" whileHover="hover" whileTap={{ scale: 0.95 }}
      variants={{ rest: { scale: 1, backgroundColor: `rgba(${tone},0)` }, hover: { scale: 1.08, backgroundColor: `rgba(${tone},0.12)` } }} transition={spring}>
      <motion.span className={`relative ${iconClass}`} variants={iconMotion} transition={{ duration: 0.5 }}><Icon size={19}/>{children}</motion.span>
      <motion.span className={labelClass} variants={{ rest: { color: '#334155' }, hover: { color: `rgb(${tone})` } }}>{label}</motion.span>
    </motion.span>
  </Link>;
}
const wiggle = c => ({ rest: { rotate: 0, color: '#475569' }, hover: { rotate: [0, -10, 10, -10, 0], color: c } });

const countBadge = 'absolute -right-1 -top-1 min-w-[18px] rounded-full px-1 text-center text-[11px] font-bold leading-[18px] text-white';

function ProfileMenu({ logout, notifications, credit }) {
  const [open, setOpen] = useState(false);
  const panel = useRef(null);
  const trigger = useRef(null);
  useEffect(() => {
    if (!open) return;
    const outside = event => { if (!panel.current?.contains(event.target)) setOpen(false); };
    const escape = event => { if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  const money = value => Math.round(value).toLocaleString('ru-RU') + ' ₽';
  const rows = [
    ['/account','Личный кабинет',User], ['/orders','Заказы',Package],
    ['/favorites','Избранное',Heart], ['/notifications','Уведомления',Bell,notifications || ''],
    ...(credit ? [['/credit','Отсрочка',CreditCard,money(credit.available)]] : [])
  ];
  return <div ref={panel} className="relative">
    <button ref={trigger} type="button" aria-label="Профиль" aria-expanded={open} onClick={() => setOpen(!open)} className={actionStyle}>
      <span className="relative"><User size={19}/>
        {notifications > 0 && <span data-testid="profile-notifications-badge" aria-label={`Непрочитанных уведомлений: ${notifications}`} className={countBadge + ' bg-rose-600'}>{notifications > 99 ? '99+' : notifications}</span>}
      </span><span className="hidden 2xl:inline">Профиль</span>
    </button>
    {open && <nav aria-label="Меню профиля" className="absolute right-0 top-full mt-2 w-72 max-h-[75vh] overflow-y-auto rounded-2xl border bg-white p-2 shadow-xl">
      {rows.map(([to,label,Icon,value]) => <Link key={label} to={to} onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-teal-50">
        <Icon size={17}/>{label}<span className="ml-auto font-semibold text-teal-700">{value}</span>
      </Link>)}
      <button type="button" onClick={logout} className="flex w-full items-center gap-3 rounded-lg border-t px-3 py-2 text-sm hover:bg-slate-50"><LogOut size={17}/>Выйти</button>
    </nav>}
  </div>;
}

export const Header = () => {
  const { user, logout } = useAuth();
  const { cartCount } = useCart();
  const { isOn } = useFeatures();
  const showPartsHub = isOn('ai_assistant') || isOn('parts_finder');
  const location = useLocation();
  const [notificationCount, setNotificationCount] = useState(0);
  const [userBalance, setUserBalance] = useState(null);
  const [creditInfo, setCreditInfo] = useState(null);
  const [chatUnread, setChatUnread] = useState(0);
  const [pointsEarned, setPointsEarned] = useState(null);
  const lastSeenCountRef = useRef(0);
  const hasInitRef = useRef(false);
  const lastToastTimeRef = useRef(0);
  
  const isAdmin = user?.role === 'admin';

  // Floating "+N баллов" in the header right after an order is placed
  useEffect(() => {
    const handler = (e) => {
      const amount = Math.round(e.detail?.amount || 0);
      if (amount <= 0) return;
      setPointsEarned(amount);
      setTimeout(() => setPointsEarned(null), 3800);
    };
    window.addEventListener('bonus-points-earned', handler);
    return () => window.removeEventListener('bonus-points-earned', handler);
  }, []);

  // Global notification polling with sound + push
  useEffect(() => {
    if (user && !isAdmin) {
      requestNotificationPermission();
    }
  }, [user, isAdmin]);

  const clientNotifsEnabledRef = useRef(true);

  // Check if client notifications are enabled (once on mount + every 30s)
  useEffect(() => {
    if (isAdmin) return;
    const check = () => {
      axios.get(`${process.env.REACT_APP_BACKEND_URL}/api/client-notifications-enabled`)
        .then(r => { clientNotifsEnabledRef.current = r.data.enabled !== false; })
        .catch(() => {});
    };
    check();
    const interval = setInterval(check, 30000);
    return () => clearInterval(interval);
  }, [isAdmin]);

  const fetchUserData = useCallback(async () => {
    if (!user || isAdmin) return;
    try {
      const opts = { credentials: 'include' };

      // Always fetch balance regardless of notification settings
      const balanceRes = await fetch(`${process.env.REACT_APP_BACKEND_URL}/api/user/balance`, opts);
      const balanceData = await balanceRes.json();
      setUserBalance(balanceData.balance ?? 0);

      // Credit (deferral) info
      try {
        const creditRes = await fetch(`${process.env.REACT_APP_BACKEND_URL}/api/credit/my`, opts);
        const creditData = await creditRes.json();
        setCreditInfo(creditData && creditData.status === 'approved' ? creditData : null);
      } catch (e) { /* ignore */ }

      // Chat unread count (for "Связь" badge)
      try {
        const chatRes = await fetch(`${process.env.REACT_APP_BACKEND_URL}/api/chat/unread-count`, opts);
        const chatData = await chatRes.json();
        setChatUnread(chatData.count || 0);
      } catch (e) { /* ignore */ }

      // Skip notification polling if disabled by admin
      if (!clientNotifsEnabledRef.current) {
        setNotificationCount(0);
        return;
      }

      const notifRes = await fetch(`${process.env.REACT_APP_BACKEND_URL}/api/my-notifications`, opts);
      const notifData = await notifRes.json();
      const newCount = notifData.unread_count || 0;
      setNotificationCount(newCount);

      // On first load, just set the baseline
      if (!hasInitRef.current) {
        lastSeenCountRef.current = newCount;
        hasInitRef.current = true;
        return;
      }

      // If new unread notifications appeared since last poll
      if (newCount > lastSeenCountRef.current) {
        const now = Date.now();
        // Debounce: skip toast if another toast was shown in last 8 seconds
        const globalLastToast = window.__lastToastTime || 0;
        if (now - globalLastToast > 8000) {
          const notifs = notifData.notifications || [];
          const latest = notifs.find(n => !n.read);
          if (latest) {
            toast.info(latest.message || latest.title, { id: `client-${latest.id}`, duration: 5000 });
            lastToastTimeRef.current = now;
            window.__lastToastTime = now;
          }
          playNotificationSound();
        }
        // Push notification only when tab is hidden
        if (document.hidden) {
          const notifs = notifData.notifications || [];
          const latest = notifs.find(n => !n.read);
          showPushNotification(
            latest?.title || 'Новое уведомление',
            latest?.message || `У вас ${newCount - lastSeenCountRef.current} новых уведомлений`,
            { tag: 'global-notif' }
          );
        }
      }
      lastSeenCountRef.current = newCount;
    } catch (err) { console.error(err); }
  }, [user, isAdmin]);

  useEffect(() => {
    if (user && !isAdmin) {
      fetchUserData();
      const interval = setInterval(fetchUserData, 3000);
      return () => clearInterval(interval);
    }
  }, [user, isAdmin, fetchUserData]);

  // Managers work only in their cabinet, the AI assistant and their profile
  if (user?.role === 'manager') {
    const mLink = (to, label, Icon, testid) => (
      <Link to={to} aria-label={label} className={`h-10 px-2 sm:px-3 rounded-xl flex items-center gap-1.5 text-sm font-semibold transition-colors duration-200 ${(to === '/manager' ? location.pathname === to : location.pathname.startsWith(to)) ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`} data-testid={testid}>
        <Icon className="w-4 h-4" /><span className="hidden sm:inline">{label}</span>
      </Link>
    );
    return (
      <header className="sticky top-0 z-50 backdrop-blur-xl border-b bg-white/70 border-cyan-200/50" data-testid="manager-header">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center h-16 gap-1 sm:gap-2">
          <Link to="/manager" className="mr-auto text-base sm:text-xl font-bold uppercase tracking-tight bg-gradient-to-r from-emerald-500 to-teal-600 bg-clip-text text-transparent" data-testid="logo-link">avopt.store</Link>
          {mLink('/manager', 'Кабинет менеджера', ManagerIcon, 'manager-cabinet-link')}
          {mLink('/manager/showcase', 'Витрина', Package, 'manager-showcase-header-link')}
          {isOn('ai_assistant') && mLink('/parts', 'ИИ-помощник', AiIcon, 'parts-hub-link')}
          {mLink('/account', 'Профиль', User, 'manager-profile-link')}
          <button type="button" onClick={logout} className="p-2 rounded-xl text-slate-500 hover:text-red-500 hover:bg-red-100 transition-colors duration-200" title="Выйти" data-testid="logout-button">
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>
    );
  }

  if (isAdmin) return (
    <header className="av-admin-header" data-testid="header">
      <div className="av-admin-bar">
        <Link to="/admin" data-testid="logo-link" className="av-admin-wordmark">AVOPT<span>.STORE</span></Link>
        <AdminDesktopNav onLogout={logout} notifications={<AdminNotifications/>}/>
      </div>
    </header>
  );
  return (
    <header className="sticky top-0 z-50 border-b border-slate-200 bg-white" data-testid="header">
      <div className="mx-auto flex max-w-[1760px] flex-wrap items-center justify-between gap-x-1 gap-y-1 px-3 py-2 lg:flex-nowrap lg:gap-x-2 xl:px-5">
        <Link to={user ? '/catalog' : location.pathname === '/' ? '/login' : '/'} data-testid="logo-link" className="flex h-12 w-[110px] min-[390px]:w-[138px] shrink-0 items-center text-slate-900 sm:w-[150px] xl:w-[165px]">
          <AvoptBrand width={220} routeKey={location.key}/>
        </Link>
        {user ? <>
          <SearchDropdown compact headerSearch placeholder="Поиск детали" className="w-[140px] min-w-0 lg:w-[150px] xl:w-[165px] xl:shrink-0"/>
            <Link to="/catalog" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-teal-700 to-emerald-600 px-3 text-sm font-bold text-white shadow-sm hover:from-teal-800 sm:px-5"><Search size={18}/>Каталог</Link>
            <RegionWarehouses/>
            {showPartsHub && <Link to="/parts" className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-teal-50 px-2 text-sm font-semibold text-teal-800 hover:bg-teal-100 sm:px-3"><AiIcon size={16}/>Подбор</Link>}
            <AnimatedLink to="/garage" label="Гараж" icon={GarageIcon} tone="13,148,136" iconMotion={wiggle('#0d9488')}/>
            <span className="relative">
              <AnimatedLink to="/bonus" label="Бонусы" icon={Gift} tone="16,185,129" iconClass="text-emerald-600"
                iconMotion={{ rest: { rotate: 0, scale: 1 }, hover: { rotate: 360, scale: 1.2 } }}/>
              <AnimatePresence>{pointsEarned && <motion.span data-testid="header-points-earned" className="pointer-events-none absolute left-1/2 top-full z-50 -translate-x-1/2 whitespace-nowrap rounded-full bg-emerald-500 px-2 py-0.5 text-xs font-black text-white shadow-lg shadow-emerald-500/40"
                initial={{ opacity: 0, y: -4, scale: 0.7 }} animate={{ opacity: [0, 1, 1, 0], y: [-4, -14, -22, -34], scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 3.6, times: [0, 0.12, 0.7, 1], ease: 'easeOut' }}>
                +{pointsEarned.toLocaleString('ru-RU')} баллов</motion.span>}</AnimatePresence>
            </span>
            <AnimatedLink to="/news" label="Новости" icon={Newspaper} tone="59,130,246" labelClass="hidden sm:inline"
              iconMotion={{ rest: { y: 0, color: '#475569' }, hover: { y: [0, -4, 0, -4, 0], color: '#3b82f6' } }}/>
            <AnimatedLink to="/contact" label="Связь" icon={MessageCircle} tone="13,148,136" labelClass="hidden sm:inline" iconMotion={wiggle('#0d9488')}>
              {chatUnread > 0 && <span data-testid="contact-unread-badge" className={countBadge + ' bg-rose-500'}>{chatUnread > 9 ? '9+' : chatUnread}</span>}
            </AnimatedLink>
            {userBalance !== null && <Link to="/account" title="Баланс" data-testid="header-balance" aria-label={`Баланс: ${userBalance.toLocaleString('ru-RU')} ₽`}>
              <motion.span whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.97 }} className="inline-flex h-10 items-center gap-1 whitespace-nowrap rounded-xl border border-teal-200/60 bg-gradient-to-r from-teal-50 to-emerald-50 px-2 text-xs font-bold tabular-nums text-teal-800 sm:text-sm">
                <Wallet size={16} className="text-teal-500"/><span>{userBalance.toLocaleString('ru-RU')} ₽</span>
              </motion.span>
            </Link>}
            <MiniCart/>
            <ProfileMenu key={location.key} logout={logout} notifications={notificationCount} credit={creditInfo}/>
        </> : <Link to="/login" data-testid="login-link" className="ml-auto rounded-xl bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800">Войти</Link>}
      </div>
    </header>
  );
};
