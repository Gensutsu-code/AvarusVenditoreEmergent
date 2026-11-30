import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { toast } from 'sonner';
import { Phone, Mail, Wallet, ShieldBan } from 'lucide-react';
import { ClientSettingsPanel } from '../admin/ClientSettingsPanel';
import { API, rub, shortDate, orderNo, ORDER_STATUS, Badge, Card, Chips, SearchField, Skeletons, Empty, Sheet, primaryBtn, secondaryBtn } from './ui';

let cache = null;
const loadClients = (force) => {
  if (!cache || force) cache = axios.get(`${API}/admin/users`).then(r => (r.data || []).filter(u => !['admin', 'manager'].includes(u.role)));
  return cache.catch(err => { cache = null; throw err; });
};
const initials = name => (name || '?').split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase();
const STATUS = { wholesale: 'Опт', retail: 'Розница' };

function ClientRow({ client, onOpen }) {
  return <Card onClick={onOpen} testid={`mobile-client-card-${client.id}`} className="flex items-center gap-3">
    <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#e8f7f0] text-sm font-bold text-[#173b32]">{initials(client.name)}</span>
    <span className="min-w-0 flex-1">
      <span className="block truncate text-base font-semibold text-slate-900">{client.name || client.email}</span>
      <span className="block truncate text-xs text-slate-500">{client.phone || client.email}</span>
      <span className="mt-1 flex gap-1.5 text-[11px] font-semibold">
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{STATUS[client.customer_status] || 'Розница'}</span>
        {client.blocked && <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700">Заблокирован</span>}
      </span>
    </span>
    <span className={`shrink-0 font-mono text-sm font-bold ${(client.balance || 0) < 0 ? 'text-rose-600' : 'text-[#08775f]'}`}>{rub(client.balance)}</span>
  </Card>;
}

export function MobileClients() {
  const navigate = useNavigate();
  const [clients, setClients] = useState(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [limit, setLimit] = useState(30);
  useEffect(() => { loadClients().then(setClients).catch(() => { setClients([]); toast.error('Не удалось загрузить клиентов'); }); }, []);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (clients || []).filter(c => (filter === 'all' || (filter === 'blocked' ? c.blocked : (c.customer_status || 'retail') === filter))
      && (!q || [c.name, c.email, c.phone].some(v => String(v || '').toLowerCase().includes(q))));
  }, [clients, search, filter]);
  useEffect(() => setLimit(30), [search, filter]);
  return <div className="space-y-4" data-testid="mobile-clients">
    <SearchField value={search} onChange={setSearch} placeholder="Имя, телефон, email" testid="mobile-clients-search"/>
    <Chips items={[['all', 'Все'], ['retail', 'Розница'], ['wholesale', 'Опт'], ['blocked', 'Заблокированы']]} value={filter} onChange={setFilter} testid="mobile-clients-filter"/>
    {!clients ? <Skeletons/> : !rows.length ? <Empty text="Клиенты не найдены"/> : <>
      <p className="text-xs text-slate-500">Найдено: {rows.length}</p>
      <div className="space-y-3">{rows.slice(0, limit).map(c => <ClientRow key={c.id} client={c} onOpen={() => navigate(`/admin/crm?sub=clients&client=${c.id}`)}/>)}</div>
      {rows.length > limit && <button type="button" className={secondaryBtn + ' w-full'} onClick={() => setLimit(l => l + 30)} data-testid="mobile-clients-more">Показать ещё ({rows.length - limit})</button>}
    </>}
  </div>;
}

function BalanceSheet({ open, onClose, client, onDone }) {
  const [mode, setMode] = useState('credit');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const value = Number(amount);
    if (!(value > 0)) return toast.error('Введите сумму больше нуля');
    setBusy(true);
    try {
      const { data } = await axios.post(`${API}/admin/users/${client.id}/balance/${mode}`, { amount: value, reason });
      toast.success(mode === 'credit' ? 'Баланс пополнен' : 'Сумма списана');
      onDone(data?.new_balance ?? (client.balance || 0) + (mode === 'credit' ? value : -value));
      setAmount(''); setReason(''); onClose();
    } catch (err) { toast.error(err.response?.data?.detail || 'Ошибка'); }
    finally { setBusy(false); }
  };
  const field = 'h-12 w-full rounded-xl border border-slate-200 px-4 text-base';
  return <Sheet open={open} onClose={onClose} title="Изменить баланс" testid="mobile-balance-sheet">
    <div className="space-y-3">
      <Chips items={[['credit', 'Пополнить'], ['debit', 'Списать']]} value={mode} onChange={setMode} testid="mobile-balance-mode"/>
      <input type="number" inputMode="decimal" min="0" className={field} placeholder="Сумма, ₽" value={amount} onChange={e => setAmount(e.target.value)} data-testid="mobile-balance-amount"/>
      <input className={field} placeholder="Причина (видна в истории)" value={reason} onChange={e => setReason(e.target.value)} data-testid="mobile-balance-reason"/>
      <button type="button" className={primaryBtn + ' w-full'} disabled={busy} onClick={save} data-testid="mobile-balance-confirm">{mode === 'credit' ? 'Пополнить' : 'Списать'}</button>
    </div>
  </Sheet>;
}

function ClientOrders({ client }) {
  const navigate = useNavigate();
  const [state, setState] = useState({ orders: null, page: 0, total: 0, loading: false });
  const load = page => {
    setState(st => ({ ...st, loading: true }));
    axios.get(`${API}/admin/orders`, { params: { page, page_size: 30, search: client.email || client.phone } })
      .then(r => setState(st => ({ orders: [...(page === 1 ? [] : st.orders || []), ...r.data.items], page, total: r.data.total, loading: false })))
      .catch(() => setState(st => ({ ...st, orders: st.orders || [], loading: false })));
  };
  useEffect(() => { load(1); }, [client.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const { orders } = state;
  if (!orders) return <Skeletons count={3}/>;
  if (!orders.length) return <Empty text="У клиента пока нет заказов"/>;
  return <div className="space-y-3">
    <p className="text-xs text-slate-500" data-testid="mobile-client-orders-total">Всего заказов: {state.total}</p>
    {orders.map(o => <Card key={o.id} onClick={() => navigate(`/admin/orders?sub=orders&order=${o.id}`)} testid={`mobile-client-order-${o.id}`}>
    <div className="flex items-center justify-between"><span className="font-mono text-sm font-semibold">№ {orderNo(o)}</span><Badge map={ORDER_STATUS} value={o.status}/></div>
    <div className="mt-2 flex justify-between text-sm"><span className="text-slate-500">{shortDate(o.created_at)}</span><span className="font-mono font-bold">{rub(o.total)}</span></div>
  </Card>)}
    {orders.length < state.total && <button type="button" className={secondaryBtn + ' w-full'} disabled={state.loading} onClick={() => load(state.page + 1)} data-testid="mobile-client-orders-more">
      {state.loading ? 'Загрузка…' : `Показать ещё (${state.total - orders.length})`}
    </button>}
  </div>;
}

export function MobileClientDetail({ params }) {
  const id = params.get('client');
  const [clients, setClients] = useState(null);
  const [tab, setTab] = useState('overview');
  const [sheet, setSheet] = useState(false);
  useEffect(() => { loadClients(true).then(setClients).catch(() => setClients([])); }, []);
  const client = clients?.find(c => c.id === id);
  if (!clients) return <Skeletons count={3}/>;
  if (!client) return <Empty text="Клиент не найден"/>;
  const patch = values => setClients(list => list.map(c => c.id === id ? { ...c, ...values } : c));
  const block = async () => {
    if (!window.confirm(`${client.blocked ? 'Разблокировать' : 'Заблокировать'} клиента?`)) return;
    try { const { data } = await axios.post(`${API}/admin/users/${id}/block`); patch({ blocked: data.blocked ?? !client.blocked }); toast.success('Готово'); }
    catch (err) { toast.error(err.response?.data?.detail || 'Ошибка'); }
  };
  return <div className="space-y-4" data-testid="mobile-client-detail">
    <Card>
      <div className="flex items-center gap-3">
        <span className="grid h-14 w-14 place-items-center rounded-full bg-[#e8f7f0] text-lg font-bold text-[#173b32]">{initials(client.name)}</span>
        <div className="min-w-0"><h2 className="truncate text-lg font-bold">{client.name || client.email}</h2><p className="text-xs text-slate-500">с {new Date(client.created_at).toLocaleDateString('ru-RU')}{client.manager_name ? ` · ${client.manager_name}` : ''}</p></div>
      </div>
      <div className={`mt-4 grid gap-2 ${client.phone && client.email ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {client.phone && <a href={`tel:${client.phone}`} className={secondaryBtn + ' flex items-center justify-center gap-1.5'} data-testid="mobile-client-call"><Phone size={16}/>Позвонить</a>}
        {client.email && <a href={`mailto:${client.email}`} className={secondaryBtn + ' flex items-center justify-center gap-1.5'} data-testid="mobile-client-mail"><Mail size={16}/>Написать</a>}
      </div>
    </Card>
    <Chips items={[['overview', 'Обзор'], ['orders', 'Заказы'], ['settings', 'Настройки']]} value={tab} onChange={setTab} testid="mobile-client-tabs"/>
    {tab === 'overview' && <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {[['Баланс', rub(client.balance), 'mobile-client-balance'], ['Кэшбэк', rub(client.cashback_balance)], ['Заказов', client.orders_count ?? client.total_orders ?? 0], ['Потрачено', rub(client.total_spent)]].map(([label, value, testid]) =>
          <Card key={label} testid={testid}><p className="text-xs text-slate-500">{label}</p><p className="mt-1 font-mono text-lg font-bold">{value}</p></Card>)}
      </div>
      <button type="button" className={primaryBtn + ' flex w-full items-center justify-center gap-2'} onClick={() => setSheet(true)} data-testid="mobile-client-balance-btn"><Wallet size={18}/>Пополнить или списать</button>
      <button type="button" className={secondaryBtn + ' flex w-full items-center justify-center gap-2'} onClick={block} data-testid="mobile-client-block-btn"><ShieldBan size={18}/>{client.blocked ? 'Разблокировать' : 'Заблокировать'}</button>
      {client.address && <Card><p className="text-xs text-slate-500">Адрес</p><p className="mt-1 text-sm">{client.address}</p></Card>}
    </div>}
    {tab === 'orders' && <ClientOrders client={client}/>}
    {tab === 'settings' && <div className="-mx-4 sm:-mx-6 [&_section]:px-4 sm:[&_section]:px-6 [&_.grid]:!grid-cols-1"><ClientSettingsPanel user={client} setUsers={fn => setClients(fn)} onBlock={block}/></div>}
    <BalanceSheet open={sheet} onClose={() => setSheet(false)} client={client} onDone={balance => patch({ balance })}/>
  </div>;
}
