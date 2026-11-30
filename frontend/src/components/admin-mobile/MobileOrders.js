import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { toast } from 'sonner';
import { Phone, Mail, User, MapPin, MessageSquare, ChevronRight } from 'lucide-react';
import AdminCardPayment from '../AdminCardPayment';
import { API, rub, shortDate, orderNo, ORDER_STATUS, PAY_STATUS, Badge, Card, Chips, SearchField, Skeletons, Empty, Sheet, ActionBar, primaryBtn, secondaryBtn } from './ui';

const PAGE = 20;
const METHOD = { cash: 'Наличные', card: 'Карта', balance: 'С баланса', mixed: 'Смешанная', deferral: 'В отсрочку' };

function useDebounced(value, ms = 350) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

function OrderCard({ order, onOpen }) {
  const count = (order.items || []).reduce((s, i) => s + (i.quantity || 0), 0);
  return <Card onClick={onOpen} testid={`mobile-order-card-${order.id}`}>
    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
      <span className="font-mono font-semibold text-slate-800">№ {orderNo(order)}</span><span>{shortDate(order.created_at)}</span>
    </div>
    <p className="mt-2 truncate text-base font-semibold text-slate-900">{order.customer_name || order.full_name || 'Клиент'}</p>
    <p className="text-xs text-slate-500">{order.phone || order.customer_email} · {count} шт.</p>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <span className="mr-auto font-mono text-base font-bold text-slate-900">{rub(order.total)}</span>
      <Badge map={ORDER_STATUS} value={order.status}/><Badge map={PAY_STATUS} value={order.payment_status}/>
    </div>
  </Card>;
}

export function MobileOrders({ params }) {
  const navigate = useNavigate();
  const [status, setStatus] = useState(params.get('status') || 'all');
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim());
  const [state, setState] = useState({ items: [], total: 0, counts: {}, page: 0, loading: true });
  const seq = useRef(0);
  const load = async (page, reset) => {
    const id = ++seq.current;
    setState(s => ({ ...s, loading: true }));
    try {
      const { data } = await axios.get(`${API}/admin/orders`, { params: { page, page_size: PAGE, status, search: term || undefined } });
      if (id !== seq.current) return;
      setState(s => ({ items: reset ? data.items : [...s.items, ...data.items], total: data.total, counts: data.status_counts || {}, page, loading: false }));
    } catch { if (id === seq.current) { setState(s => ({ ...s, loading: false })); toast.error('Не удалось загрузить заказы'); } }
  };
  useEffect(() => { load(1, true); }, [status, term]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = Object.values(state.counts).reduce((s, n) => s + n, 0);
  const active = (state.counts.pending || 0) + (state.counts.processing || 0);
  const chips = [['all', 'Все', all || null], ['active', 'Активные', active], ...Object.entries(ORDER_STATUS).map(([id, [label]]) => [id, label, state.counts[id] ?? 0])];
  return <div className="space-y-4" data-testid="mobile-orders">
    <SearchField value={search} onChange={setSearch} placeholder="Номер, клиент, телефон, email" testid="mobile-orders-search"/>
    <Chips items={chips} value={status} onChange={setStatus} testid="mobile-orders-status"/>
    <p className="text-xs text-slate-500" data-testid="mobile-orders-total">Найдено: {state.total}</p>
    {state.loading && !state.items.length ? <Skeletons/> : !state.items.length ? <Empty text="Заказов не найдено"/> :
      <div className="space-y-3">{state.items.map(o => <OrderCard key={o.id} order={o} onOpen={() => navigate(`/admin/orders?sub=orders&order=${o.id}`)}/>)}</div>}
    {state.items.length < state.total && <button type="button" className={secondaryBtn + ' w-full'} disabled={state.loading} onClick={() => load(state.page + 1)} data-testid="mobile-orders-more">
      {state.loading ? 'Загрузка…' : `Показать ещё (${state.total - state.items.length})`}
    </button>}
  </div>;
}

function StatusSheet({ open, onClose, order, onSaved }) {
  const [busy, setBusy] = useState(false);
  const change = async value => {
    if (value === order.status) return onClose();
    if (value === 'cancelled' && !window.confirm('Отменить заказ? Оплаченная часть вернётся клиенту на баланс.')) return;
    setBusy(true);
    try { await axios.put(`${API}/admin/orders/${order.id}`, { status: value }); toast.success('Статус обновлён'); onSaved(); onClose(); }
    catch (err) { toast.error(err.response?.data?.detail || 'Не удалось изменить статус'); }
    finally { setBusy(false); }
  };
  return <Sheet open={open} onClose={onClose} title="Статус заказа" testid="mobile-status-sheet">
    <div className="space-y-2">{Object.entries(ORDER_STATUS).filter(([id]) => id !== 'partially_fulfilled').map(([id, [label]]) =>
      <button key={id} type="button" disabled={busy} onClick={() => change(id)} data-testid={`mobile-status-option-${id}`}
        className={`flex h-14 w-full items-center justify-between rounded-xl border px-4 text-sm font-semibold ${order.status === id ? 'border-[#08775f] bg-[#e8f7f0] text-[#173b32]' : 'border-slate-200 bg-white text-slate-800'}`}>
        {label}{order.status === id && <span className="text-xs">текущий</span>}
      </button>)}
    </div>
  </Sheet>;
}

const Row = ({ label, value }) => value ? <div className="flex justify-between gap-3 py-1.5 text-sm"><span className="text-slate-500">{label}</span><span className="text-right font-medium text-slate-900">{value}</span></div> : null;

export function MobileOrderDetail({ params }) {
  const id = params.get('order');
  const [order, setOrder] = useState(null);
  const [missing, setMissing] = useState(false);
  const [sheet, setSheet] = useState(false);
  const load = () => axios.get(`${API}/admin/orders`, { params: { page: 1, page_size: 5, search: id } })
    .then(({ data }) => { const o = data.items.find(x => x.id === id); setOrder(o || null); setMissing(!o); })
    .catch(() => setMissing(true));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (missing) return <Empty text="Заказ не найден"/>;
  if (!order) return <Skeletons count={3}/>;
  const closed = ['completed', 'cancelled'].includes(order.status);
  return <div className="space-y-4" data-testid="mobile-order-detail">
    <Card>
      <div className="flex items-center justify-between gap-2"><h2 className="font-mono text-lg font-bold">№ {orderNo(order)}</h2><Badge map={ORDER_STATUS} value={order.status} testid="mobile-order-status"/></div>
      <p className="mt-1 text-xs text-slate-500">{shortDate(order.created_at)}</p>
      <p className="mt-3 font-mono text-2xl font-bold text-slate-900">{rub(order.total)}</p>
      <div className="mt-2 flex flex-wrap gap-2"><Badge map={PAY_STATUS} value={order.payment_status}/>{METHOD[order.payment_method] && <span className="text-xs text-slate-500">Оплата: {METHOD[order.payment_method]}</span>}</div>
    </Card>

    <Card>
      <h3 className="text-sm font-bold text-slate-700">Клиент</h3>
      <p className="mt-2 text-base font-semibold">{order.customer_name || order.full_name}</p>
      {order.address && <p className="mt-1 flex gap-2 text-sm text-slate-600"><MapPin size={16} className="mt-0.5 shrink-0"/>{order.address}</p>}
      <div className="mt-3 grid grid-cols-3 gap-2">
        {order.phone && <a href={`tel:${order.phone}`} className={secondaryBtn + ' flex items-center justify-center gap-1.5'} data-testid="mobile-order-call"><Phone size={16}/>Звонок</a>}
        {order.customer_email && <a href={`mailto:${order.customer_email}`} className={secondaryBtn + ' flex items-center justify-center gap-1.5'} data-testid="mobile-order-mail"><Mail size={16}/>Почта</a>}
        {order.user_id && <Link to={`/admin/crm?sub=clients&client=${order.user_id}`} className={secondaryBtn + ' flex items-center justify-center gap-1.5'} data-testid="mobile-order-client"><User size={16}/>Карточка</Link>}
      </div>
      {order.comment && <p className="mt-3 flex gap-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-700"><MessageSquare size={16} className="mt-0.5 shrink-0"/>{order.comment}</p>}
    </Card>

    <Card>
      <h3 className="text-sm font-bold text-slate-700">Товары ({order.items?.length || 0})</h3>
      <ul className="mt-2 divide-y divide-slate-100">{(order.items || []).map((it, i) => <li key={i} className="py-3" data-testid={`mobile-order-item-${i}`}>
        <p className="text-sm font-semibold text-slate-900">{it.name}</p>
        <p className="text-xs text-slate-500">{it.article}{it.warehouse ? ` · ${it.warehouse}` : ''}</p>
        <div className="mt-1 flex justify-between text-sm"><span className="text-slate-600">{it.quantity} × {rub(it.price)}{it.quantity_fulfilled != null ? ` · отгружено ${it.quantity_fulfilled}` : ''}</span><span className="font-mono font-semibold">{rub(it.price * it.quantity)}</span></div>
      </li>)}</ul>
      <div className="mt-2 border-t border-slate-100 pt-2">
        <Row label="Доставка" value={order.delivery_fee ? rub(order.delivery_fee) : null}/>
        <Row label="С баланса" value={order.paid_from_balance ? rub(order.paid_from_balance) : null}/>
        <Row label="Промокод" value={order.promo_code}/>
        <Row label="Менеджер" value={order.manager_name}/>
      </div>
    </Card>

    {order.payment_method === 'card' && <Card testid="mobile-order-card-payment"><AdminCardPayment order={order} onUpdate={load}/></Card>}

    <Link to={`/admin/orders?sub=documents&orderId=${order.id}`} className="flex h-14 items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800" data-testid="mobile-order-documents">
      Документы, отгрузка и объединение<ChevronRight size={18}/>
    </Link>

    {!closed && <ActionBar><button type="button" className={primaryBtn} onClick={() => setSheet(true)} data-testid="mobile-order-change-status">Сменить статус</button></ActionBar>}
    <StatusSheet open={sheet} onClose={() => setSheet(false)} order={order} onSaved={load}/>
  </div>;
}
