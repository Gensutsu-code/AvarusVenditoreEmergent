import { loadManagerChats } from '../lib/managerChats';
import { FinderPhotos } from '../components/FinderHandoff';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { toast } from 'sonner';
import { CalendarDays, BarChart3, Users, MessageCircle, Pencil, Send, Loader2, ClipboardList, Boxes, ListTodo, Store } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { useAuth } from '../context/AuthContext';
import { useFeatures } from '../context/FeaturesContext';
import { MANAGER_TABS, getWorkspacePreferences } from '../lib/workspacePreferences';
import { PeriodSwitch, ManagerStatsView, ConditionsFields, toConditionsPayload, money } from '../components/staff/ManagerStats';
import { ClientStatsModal, ManagerOrdersTab, ManagerCatalogTab } from '../components/staff/ManagerSales';
import { ManagerTasksTab } from '../components/staff/ManagerTasks';

import ManagerToday from '../components/staff/ManagerToday';
import { managerDay } from '../lib/managerToday';

const tabIcons = { today: CalendarDays, stats: BarChart3, clients: Users, orders: ClipboardList, catalog: Boxes, chats: MessageCircle, tasks: ListTodo };
const API = `${process.env.REACT_APP_BACKEND_URL || ''}/api`;
const err = (e) => { const d = e.response?.data?.detail; toast.error(typeof d === 'string' ? d : 'Ошибка'); };

const ClientsTab = () => {
  const [clients, setClients] = useState(null);
  const [edit, setEdit] = useState(null);
  const [statsFor, setStatsFor] = useState(null);
  const [saving, setSaving] = useState(false);
  const load = useCallback(() => axios.get(`${API}/manager/clients`).then((r) => setClients(r.data)).catch(err), []);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    setSaving(true);
    try { await axios.post(`${API}/manager/clients/${edit.id}/conditions-request`, { ...toConditionsPayload(edit.value), comment: edit.comment || '' }); toast.success('Запрос отправлен администратору'); setEdit(null); load(); }
    catch (e) { err(e); } finally { setSaving(false); }
  };
  if (!clients) return <div className="py-12 text-center"><Loader2 className="w-6 h-6 animate-spin mx-auto text-teal-500" /></div>;
  if (!clients.length) return <div className="rounded-xl border border-dashed border-slate-300 p-12 text-center text-slate-400" data-testid="manager-clients-empty">За вами пока не закреплены клиенты. Клиентов привязывает администратор.</div>;
  return (
    <div className="grid md:grid-cols-2 gap-3" data-testid="manager-clients">
      {clients.map((c) => (
        <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-4" data-testid={`manager-client-${c.id}`}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0"><p className="font-semibold text-slate-800 truncate">{c.name}</p><p className="text-xs text-slate-500 truncate">{c.email}{c.phone ? ` · ${c.phone}` : ''}</p></div>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex-shrink-0 ${c.customer_status === 'wholesale' ? 'bg-teal-100 text-teal-700' : 'bg-slate-100 text-slate-500'}`}>{c.customer_status === 'wholesale' ? 'Оптовый' : 'Розничный'}</span>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-slate-600 mt-3">
            <span>Скидка: <b>{c.effective.discount}%</b>{c.effective.discount_individual ? ' (инд.)' : ''}</span>
            <span>Доставка: <b>{c.effective.delivery_cost == null ? 'как на сайте' : money(c.effective.delivery_cost)}</b></span>
            <span>Отсрочка: <b>{c.effective.deferral_days} дн.</b></span>
            <span>Лимит в долг: <b>{money(c.effective.credit_limit)}</b></span>
          </div>
          <Button size="sm" variant="outline" className="mt-3 mr-2" onClick={() => setStatsFor(c)} data-testid={`manager-client-stats-${c.id}`}><BarChart3 className="w-3.5 h-3.5 mr-1.5" />Статистика</Button>
          {c.pending_request ? (
            <p className="mt-3 text-xs rounded-lg bg-amber-50 text-amber-800 px-3 py-2" data-testid={`manager-request-pending-${c.id}`}>Запрос условий на рассмотрении у администратора</p>
          ) : (
            <Button size="sm" variant="outline" className="mt-3 border-teal-200 text-teal-700 hover:bg-teal-50" onClick={() => setEdit({ id: c.id, name: c.name, comment: '', value: { individual_discount: c.individual_discount || 0, delivery_cost: c.delivery_cost ?? null, deferral_days: c.deferral_days || 0, credit_limit: c.credit_limit || 0 } })} data-testid={`manager-edit-conditions-${c.id}`}>
              <Pencil className="w-3.5 h-3.5 mr-1.5" />Запросить условия у администратора
            </Button>
          )}
        </div>
      ))}
      <ClientStatsModal client={statsFor} onClose={() => setStatsFor(null)} />
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="rounded-2xl" data-testid="manager-conditions-modal">
          <DialogHeader><DialogTitle>Запрос условий: {edit?.name}</DialogTitle></DialogHeader>
          {edit && (
            <>
              <p className="text-xs text-slate-500">Укажите условия, которые вы предлагаете для клиента. Они начнут действовать только после подтверждения администратором.</p>
              <ConditionsFields value={edit.value} onChange={(v) => setEdit({ ...edit, value: v })} prefix="mgr" />
              <Input value={edit.comment} onChange={(e) => setEdit({ ...edit, comment: e.target.value })} placeholder="Комментарий для администратора" maxLength={1000} data-testid="mgr-comment" />
              <Button onClick={save} disabled={saving} className="w-full bg-teal-500 hover:bg-teal-600 text-white" data-testid="manager-conditions-save">{saving ? 'Отправка…' : 'Отправить запрос'}</Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

const ChatsTab = ({ selectedId }) => {
  const [chats, setChats] = useState(null);
  const [activeId, setActiveId] = useState(selectedId || null);
  const active = chats?.find(chat => chat.id === activeId);
  const [feed, setFeed] = useState({ id: null, messages: [] });
  const [revision, setRevision] = useState(0);
  const messageList = useRef(null);
  const focusLinkedThread = useCallback(heading => {
    if (!heading) return;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView?.({ block: 'nearest' });
  }, []);
  const [draft, setDraft] = useState({ id: null, text: '' });
  const text = draft.id === activeId ? draft.text : '';
  const [sending, setSending] = useState(false);
  useEffect(() => {
    let current = true;
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const data = await loadManagerChats();
        if (current) setChats(data);
      } catch (error) { if (current) err(error); }
      finally { loading = false; }
    };
    load();
    const timer = setInterval(load, 15000);
    return () => { current = false; clearInterval(timer); };
  }, [revision]);
  useEffect(() => { setActiveId(selectedId || null); }, [selectedId]);
  const threadId = active?.id;
  const resource = active?.resource;
  useEffect(() => {
    if (!threadId || !resource) return undefined;
    let current = true;
    const load = () => axios.get(`${API}/manager/${resource}/${threadId}/messages`).then(({ data }) => {
      if (current) setFeed({ id: threadId, messages: data });
    }).catch(() => {});
    load();
    const timer = setInterval(load, 8000);
    return () => { current = false; clearInterval(timer); };
  }, [threadId, resource, revision]);
  useEffect(() => {
    const list = messageList.current;
    if (list && feed.id === threadId) list.scrollTop = list.scrollHeight;
  }, [feed, threadId]);
  const send = async (e) => {
    e.preventDefault();
    if (!active || active.can_reply === false || !text.trim() || sending) return;
    setSending(true);
    try {
      await axios.post(`${API}/manager/${active.resource}/${active.id}/send`, { text });
      setDraft(prev => prev.id === active.id && prev.text === text ? { id: null, text: '' } : prev);
      setRevision(n => n + 1);
    } catch (er) { err(er); } finally { setSending(false); }
  };
  if (!chats) return <div className="py-12 text-center"><Loader2 className="w-6 h-6 animate-spin mx-auto text-teal-500" /></div>;
  if (!chats.length) return <div className="rounded-xl border border-dashed border-slate-300 p-12 text-center text-slate-400" data-testid="manager-chats-empty">Ваши клиенты пока не писали в чат</div>;
  return (
    <div className="grid md:grid-cols-3 gap-4" data-testid="manager-chats">
      <div className="space-y-1.5">
        {chats.map((c) => (
          <button key={c.id} aria-pressed={active?.id === c.id} onClick={() => setActiveId(c.id)} className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors ${active?.id === c.id ? 'border-teal-400 bg-teal-50' : 'border-slate-200 bg-white hover:border-teal-200'}`} data-testid={`manager-chat-${c.id}`}>
            <span className="flex items-center justify-between gap-2"><span className="font-medium text-sm text-slate-800 truncate">{c.user_name}</span>{c.unread > 0 && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-rose-500 text-white">{c.unread}</span>}</span>
            <span className="block text-xs text-slate-400 truncate">{c.last_text}</span>
          </button>
        ))}
      </div>
      <div className="md:col-span-2 rounded-xl border border-slate-200 bg-white flex flex-col h-[520px]">
        {!active ? <div className="m-auto text-slate-400 text-sm">Выберите чат</div> : (
          <>
            <h2 ref={active.id === selectedId ? focusLinkedThread : null} tabIndex={-1}
              className="scroll-mt-20 px-4 py-3 border-b border-slate-100 font-semibold text-slate-800">{active.user_name}</h2>
            <div ref={messageList} className="flex-1 overflow-y-auto p-4 space-y-2" data-testid="manager-chat-messages">
              {(feed.id === threadId ? feed.messages : []).map((m) => (
                <div key={m.id} className={`flex ${m.sender_type === 'user' ? 'justify-start' : 'justify-end'}`}>
                  <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap ${m.sender_type === 'user' ? 'bg-slate-100 text-slate-800' : 'bg-teal-500 text-white'}`}>{m.text}<FinderPhotos message={m}/></div>
                </div>
              ))}
            </div>
            {active.can_reply === false ? <p className="border-t border-slate-100 p-3 text-sm text-slate-500">Диалог доступен только для чтения.</p> : <form onSubmit={send} className="flex gap-2 p-3 border-t border-slate-100">
              <Input value={text} onChange={e => setDraft({ id: active.id, text: e.target.value })} placeholder="Ответ клиенту…" maxLength={4000} data-testid="manager-chat-input" />
              <Button type="submit" aria-label="Отправить ответ" disabled={sending || !text.trim()} className="bg-teal-500 hover:bg-teal-600 text-white" data-testid="manager-chat-send"><Send className="w-4 h-4" /></Button>
            </form>}
          </>
        )}
      </div>
    </div>
  );
};

export default function ManagerPage() {
  const { user, loading } = useAuth();
  const [params, setParams] = useSearchParams();
  const { isOn } = useFeatures();
  const tabs = MANAGER_TABS.filter(([id]) => id !== 'chats' || isOn('chat'))
    .map(([id, label]) => ({ id, label, icon: tabIcons[id] }));
  const startTab = getWorkspacePreferences('manager_workspace', isOn).startTab;
  const picked = params.get('tab') || startTab;
  const tab = tabs.some(item => item.id === picked) ? picked : 'today';
  const setTab = id => setParams({ tab: id });
  const [overdue, setOverdue] = useState(0);
  const countOverdue = useCallback(tasks => {
    const today = managerDay();
    setOverdue(tasks.filter(task => !task.done && task.due_date && task.due_date < today).length);
  }, []);
  const [period, setPeriod] = useState(() => getWorkspacePreferences('manager_workspace').period);
  const [stats, setStats] = useState(null);
  const [pay, setPay] = useState(null);
  const [myClients, setMyClients] = useState([]);
  const isManager = user?.role === 'manager';
  useEffect(() => {
    if (isManager && tab === 'stats') axios.get(`${API}/manager/overview`, { params: { period } }).then((r) => setStats(r.data)).catch(err);
  }, [isManager, period, tab]);

  useEffect(() => { if (isManager && ['catalog','tasks'].includes(tab)) axios.get(`${API}/manager/clients`).then((r) => setMyClients(r.data)).catch(() => {}); }, [isManager, tab]);
  useEffect(() => { if (isManager && tab === 'stats') axios.get(`${API}/manager/payouts`).then((r) => setPay(r.data)).catch(() => {}); }, [isManager, tab]);

  useEffect(() => {
    if (!isManager || tab === 'today' || tab === 'tasks') return;
    const controller = new AbortController();
    axios.get(`${API}/manager/tasks`, { signal: controller.signal }).then(r => countOverdue(r.data)).catch(() => {});
    return () => controller.abort();
  }, [isManager, tab, countOverdue]);

  if (loading) return null;
  if (!isManager) return <Navigate to="/" replace />;


  return (
    <div className="min-h-screen" data-testid="manager-page">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <h1 className="text-2xl md:text-3xl font-bold text-slate-800">Панель менеджера</h1>
        <p className="text-sm text-slate-500 mb-5">{user.name}{tab === 'stats' && ' · доход начисляется за выполненные заказы ваших клиентов, оформленные или бывшие в работе на момент назначения'}</p>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="inline-flex flex-wrap gap-1 p-1 rounded-xl bg-slate-100">
            {tabs.map((t) => (
              <Link key={t.id} to={'/manager?tab=' + t.id} aria-current={tab === t.id ? 'page' : undefined} className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${tab === t.id ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`} data-testid={`manager-tab-${t.id}`}>
                <t.icon className="w-4 h-4" />{t.label}
                {t.id === 'tasks' && overdue > 0 && <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center" data-testid="manager-tasks-overdue">{overdue}</span>}
              </Link>
            ))}
            <Link to="/manager/showcase" className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold text-white bg-teal-500 hover:bg-teal-600 transition-colors" data-testid="manager-showcase-link"><Store className="w-4 h-4" />Витрина</Link>
          </div>
          {tab === 'stats' && <PeriodSwitch value={period} onChange={setPeriod} />}
        </div>
        {tab === 'today' && <ManagerToday chatEnabled={isOn('chat')} onTasksLoaded={countOverdue} />}
        {tab === 'stats' && pay && (
          <div className="mb-5 rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap gap-x-8 gap-y-2 text-sm" data-testid="manager-payouts-summary">
            <span className="text-slate-500">Начислено за всё время: <b className="text-slate-800">{money(pay.earned)}</b></span>
            <span className="text-slate-500">Выплачено: <b className="text-slate-800">{money(pay.paid)}</b></span>
            <span className="text-slate-500">К выплате: <b className="text-teal-600" data-testid="manager-payouts-balance">{money(pay.balance)}</b></span>
          </div>
        )}
        {tab === 'stats' && <ManagerStatsView stats={stats} />}
        {tab === 'clients' && <ClientsTab />}
        {tab === 'orders' && <ManagerOrdersTab selectedId={params.get('order')} onRepeat={() => setTab('catalog')} />}
        {tab === 'tasks' && <ManagerTasksTab selectedId={params.get('task')} clients={myClients} onChanged={countOverdue} />}
        {tab === 'catalog' && <ManagerCatalogTab clients={myClients} />}
        {tab === 'chats' && <ChatsTab selectedId={params.get('chat')} />}
      </div>
    </div>
  );
}
