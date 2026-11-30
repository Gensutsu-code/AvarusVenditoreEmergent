import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { motion } from 'framer-motion';
import { ShoppingBag, CreditCard, RotateCcw, MessageCircle, Clock, Wallet, RefreshCw, Search, UserPlus, Boxes } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { API, rub, Card, useLiveNow } from './ui';

const count = (rows, status) => (Array.isArray(rows) ? rows : []).filter(r => r.status === status).length;

async function loadQueues() {
  const get = url => axios.get(`${API}${url}`).then(r => r.data).catch(() => null);
  const [dash, returns, credit, topups, chats] = await Promise.all([
    get('/admin/dashboard'), get('/admin/returns'), get('/admin/credit-requests'), get('/admin/balance-topups'), get('/admin/chats'),
  ]);
  return {
    dash,
    queues: {
      new_orders: dash?.totals?.pending_processing ?? 0,
      awaiting_payment: dash?.totals?.awaiting_payment ?? 0,
      returns: count(returns, 'pending'),
      chats: (chats || []).filter(c => c.unread_count > 0).length,
      credit: count(credit, 'pending'),
      topups: Array.isArray(topups) ? topups.filter(t => !t.status || t.status === 'pending').length : 0,
    },
  };
}

const TILES = [
  ['new_orders', 'Заказы в работе', ShoppingBag, 'bg-emerald-50 text-emerald-700', '/admin/orders?sub=orders&status=pending'],
  ['awaiting_payment', 'Ждут подтверждения оплаты', CreditCard, 'bg-amber-50 text-amber-700', '/admin/orders?sub=payments'],
  ['returns', 'Возвраты на рассмотрении', RotateCcw, 'bg-rose-50 text-rose-700', '/admin/orders?sub=returns'],
  ['chats', 'Чаты без ответа', MessageCircle, 'bg-indigo-50 text-indigo-700', '/admin/communications?sub=chats'],
  ['credit', 'Запросы отсрочки', Clock, 'bg-violet-50 text-violet-700', '/admin/crm?sub=credit'],
  ['topups', 'Пополнения баланса', Wallet, 'bg-sky-50 text-sky-700', '/admin/crm?sub=balance'],
];

const QUICK = [
  ['Найти заказ', Search, '/admin/orders?sub=orders'],
  ['Клиенты', UserPlus, '/admin/crm?sub=clients'],
  ['Остатки', Boxes, '/admin/warehouse?sub=stock'],
];

export default function MobileHome() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => { setBusy(true); return loadQueues().then(setData).finally(() => setBusy(false)); }, []);
  useLiveNow(refresh, 30000);
  const today = data?.dash?.today;
  return <div className="space-y-6" data-testid="mobile-home">
    <section className="rounded-3xl bg-[#173b32] p-5 text-white sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-emerald-100/80">{new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h2 className="mt-1 text-2xl font-extrabold tracking-tight">Здравствуйте{user?.name ? `, ${user.name.split(' ')[0]}` : ''}</h2>
        </div>
        <button type="button" onClick={refresh} aria-label="Обновить" data-testid="home-refresh-btn" className="grid h-12 w-12 place-items-center rounded-xl bg-white/10 active:bg-white/20">
          <RefreshCw size={20} className={busy ? 'animate-spin' : ''}/>
        </button>
      </div>
      <div className="mt-5 grid grid-cols-3 gap-3 text-center">
        {[['Выручка сегодня', rub(today?.revenue)], ['Заказов сегодня', today?.orders ?? '—'], ['Средний чек', rub(data?.dash?.totals?.avg_order_value)]].map(([label, value]) =>
          <div key={label} className="rounded-2xl bg-white/10 p-3"><p className="font-mono text-base font-bold sm:text-lg">{value}</p><p className="mt-1 text-[11px] text-emerald-100/80">{label}</p></div>)}
      </div>
    </section>

    <section>
      <h2 className="mb-3 text-lg font-bold text-slate-900">Требует внимания</h2>
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        {TILES.map(([id, label, Icon, tone, to], i) => <motion.div key={id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
          <Card onClick={() => navigate(to)} testid={`tile-queue-${id}`} className="h-full">
            <span className={`grid h-10 w-10 place-items-center rounded-xl ${tone}`}><Icon size={20}/></span>
            <p className="mt-3 font-mono text-2xl font-bold text-slate-900">{data ? data.queues[id] : '…'}</p>
            <p className="mt-1 text-xs font-medium leading-snug text-slate-600">{label}</p>
          </Card>
        </motion.div>)}
      </div>
    </section>

    <section>
      <h2 className="mb-3 text-lg font-bold text-slate-900">Быстрые действия</h2>
      <div className="grid grid-cols-3 gap-3">
        {QUICK.map(([label, Icon, to]) => <Card key={label} onClick={() => navigate(to)} testid={`quick-${to.split('?')[0].split('/').pop()}`} className="flex flex-col items-center gap-2 text-center">
          <Icon size={22} className="text-[#08775f]"/><span className="text-xs font-semibold text-slate-700">{label}</span>
        </Card>)}
      </div>
    </section>
  </div>;
}
