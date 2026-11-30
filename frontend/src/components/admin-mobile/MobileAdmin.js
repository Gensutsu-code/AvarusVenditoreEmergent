import { lazy, Suspense, useCallback, useState } from 'react';
import { useLocation } from 'react-router-dom';
import axios from 'axios';
import { API, useLiveNow } from './ui';
import { MobileShell } from './MobileShell';
import MobileHome from './MobileHome';
import { MobileOrders, MobileOrderDetail } from './MobileOrders';
import { MobileClients, MobileClientDetail } from './MobileClients';
import { MobileChats, MobileChatThread } from './MobileChats';
import MobileMore from './MobileMore';
import MobileLegacy from './MobileLegacy';

const AdminFeaturesPage = lazy(() => import('../../pages/AdminFeaturesPage'));
const Features = () => <div className="av-mobile-features -mx-4 -mt-4 sm:-mx-6"><Suspense fallback={null}><AdminFeaturesPage /></Suspense></div>;

function useBadges() {
  const [badges, setBadges] = useState({});
  const load = useCallback(() => Promise.all([
    axios.get(`${API}/admin/notifications`).then(r => r.data.unread_count || 0).catch(() => 0),
    axios.get(`${API}/admin/chats`).then(r => (r.data || []).filter(c => c.unread_count > 0).length).catch(() => 0),
  ]).then(([notifications, chats]) => setBadges(b => ({ ...b, notifications, chats }))), []);
  useLiveNow(load, 30000);
  return badges;
}

function route(path, params) {
  const sub = params.get('sub');
  if (path === '/admin/features') return { active: 'more', title: 'Функционал сайта', back: '/admin/more', View: Features };
  if (path === '/admin/more') return { active: 'more', title: 'Ещё', View: MobileMore };
  if (path === '/admin' && (!sub || sub === 'overview')) return { active: 'home', title: 'Главная', View: MobileHome };
  if (path === '/admin/orders' && (!sub || sub === 'orders')) {
    return params.get('order')
      ? { active: 'orders', title: 'Заказ', back: '/admin/orders?sub=orders', View: MobileOrderDetail }
      : { active: 'orders', title: 'Заказы', View: MobileOrders };
  }
  if (path === '/admin/crm' && (!sub || sub === 'clients')) {
    return params.get('client')
      ? { active: 'clients', title: 'Клиент', back: '/admin/crm?sub=clients', View: MobileClientDetail }
      : { active: 'clients', title: 'Клиенты', View: MobileClients };
  }
  if (path === '/admin/communications' && sub === 'chats') {
    return params.get('chat')
      ? { active: 'chats', back: '/admin/communications?sub=chats', View: MobileChatThread }
      : { active: 'chats', title: 'Чаты', View: MobileChats };
  }
  return { active: 'more', back: '/admin/more', View: MobileLegacy };
}

export default function MobileAdmin() {
  const location = useLocation();
  const badges = useBadges();
  const path = location.pathname.replace(/\/$/, '') || '/admin';
  const params = new URLSearchParams(location.search);
  const { View, title, ...shell } = route(path, params);
  const [legacyTitle, setLegacyTitle] = useState('');
  return <MobileShell {...shell} title={title || legacyTitle || 'Чат'} badges={badges}>
    <View key={location.pathname + location.search} params={params} path={path} setTitle={setLegacyTitle}/>
  </MobileShell>;
}
