import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { toast } from 'sonner';
import { Settings2 } from 'lucide-react';
import { Button } from '../ui/button';
import { useFeatures } from '../../context/FeaturesContext';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const field = 'mt-1 block w-full rounded-lg border border-slate-200 bg-white p-2 text-sm';
const box = 'rounded-xl border border-slate-200 bg-white p-4 space-y-3';
const REWARDS = { '': 'Не выбрана', points: 'Бонусные баллы', ozon: 'Сертификаты Ozon', cashback: 'Кэшбэк' };

function Section({ title, testid, onSave, busy, children }) {
  return <form className={box} data-testid={testid} onSubmit={e => { e.preventDefault(); onSave(); }}>
    <h5 className="text-sm font-bold text-slate-700">{title}</h5>
    {children}
    <Button type="submit" size="sm" disabled={busy} data-testid={testid + '-save'}>Сохранить</Button>
  </form>;
}

const errorText = err => err.response?.data?.detail || 'Не удалось сохранить';

function useSaver(update) {
  const [busy, setBusy] = useState(false);
  const run = async (request, patch, message) => {
    setBusy(true);
    try { await request(); update(patch); toast.success(message); }
    catch (err) { toast.error(errorText(err)); }
    finally { setBusy(false); }
  };
  return [busy, run];
}

function RoleStatus({ user, update, onBlock }) {
  const [role, setRole] = useState(user.role || 'user');
  const [status, setStatus] = useState(user.customer_status || 'retail');
  const [busy, run] = useSaver(update);
  return <Section title="Роль и статус" testid={`client-role-${user.id}`} busy={busy}
    onSave={() => {
      if (role === 'admin' && user.role !== 'admin' && !window.confirm('Сделать клиента администратором? Он получит полный доступ к админ-панели.')) return;
      run(() => axios.put(`${API}/admin/users/${user.id}`, { role, customer_status: status }), { role, customer_status: status }, 'Роль и статус сохранены');
    }}>
    <label className="block text-sm">Роль<select className={field} value={role} onChange={e => setRole(e.target.value)} data-testid={`client-role-select-${user.id}`}>
      <option value="user">Клиент</option><option value="admin">Администратор</option>
    </select></label>
    <label className="block text-sm">Статус клиента<select className={field} value={status} onChange={e => setStatus(e.target.value)} data-testid={`client-status-select-${user.id}`}>
      <option value="retail">Розничный</option><option value="wholesale">Оптовый</option>
    </select></label>
    <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
      <span>{user.blocked ? 'Клиент заблокирован' : 'Доступ к сайту открыт'}</span>
      <Button type="button" size="sm" variant="outline" onClick={() => onBlock?.(user.id, user.blocked)} data-testid={`client-block-toggle-${user.id}`}>
        {user.blocked ? 'Разблокировать' : 'Заблокировать'}
      </Button>
    </div>
  </Section>;
}

function Conditions({ user, update }) {
  const [discount, setDiscount] = useState(user.individual_discount ?? 0);
  const [delivery, setDelivery] = useState(user.delivery_cost ?? '');
  const [busy, run] = useSaver(update);
  const save = () => {
    const terms = { individual_discount: Number(discount) || 0, delivery_cost: delivery === '' ? null : Number(delivery) };
    run(() => axios.put(`${API}/admin/users/${user.id}`, terms), terms, 'Индивидуальные условия сохранены');
  };
  return <Section title="Индивидуальные условия" testid={`client-conditions-${user.id}`} busy={busy} onSave={save}>
    <label className="block text-sm">Скидка, %<input type="number" min="0" max="100" step="any" className={field} value={discount} onChange={e => setDiscount(e.target.value)} data-testid={`client-discount-input-${user.id}`}/></label>
    <label className="block text-sm">Доставка, ₽<input type="number" min="0" step="any" placeholder="По стандартным условиям" className={field} value={delivery} onChange={e => setDelivery(e.target.value)} data-testid={`client-delivery-input-${user.id}`}/></label>
  </Section>;
}

function ManagerAssign({ user, update, managers }) {
  const [managerId, setManagerId] = useState(user.manager_id || '');
  const [busy, run] = useSaver(update);
  const save = () => {
    const name = managers.find(m => m.id === managerId)?.name || null;
    const request = managerId
      ? () => axios.post(`${API}/admin/staff/${managerId}/clients`, { user_id: user.id, include_past_orders: false })
      : () => user.manager_id ? axios.delete(`${API}/admin/staff/${user.manager_id}/clients/${user.id}`) : Promise.resolve();
    run(request, { manager_id: managerId || null, manager_name: name }, 'Ответственный менеджер сохранён');
  };
  return <Section title="Ответственный менеджер" testid={`client-manager-${user.id}`} busy={busy} onSave={save}>
    <select className={field} value={managerId} onChange={e => setManagerId(e.target.value)} aria-label="Менеджер" data-testid={`client-manager-select-${user.id}`}>
      <option value="">Не назначен</option>
      {managers.map(m => <option key={m.id} value={m.id}>{m.name || m.email}</option>)}
    </select>
  </Section>;
}

function Credit({ user, update }) {
  const [limit, setLimit] = useState(user.credit_limit ?? 0);
  const [days, setDays] = useState(user.credit_term_days ?? 30);
  const [busy, run] = useSaver(update);
  const save = () => {
    const body = { limit: Number(limit) || 0, term_days: Number(days) || 30 };
    run(() => axios.put(`${API}/admin/credit/${user.id}/set-limit`, body), { credit_limit: body.limit, credit_term_days: body.term_days }, 'Условия отсрочки сохранены');
  };
  return <Section title="Отсрочка платежа" testid={`client-credit-${user.id}`} busy={busy} onSave={save}>
    <label className="block text-sm">Лимит, ₽ (0 — без отсрочки)<input type="number" min="0" step="any" className={field} value={limit} onChange={e => setLimit(e.target.value)} data-testid={`client-credit-limit-${user.id}`}/></label>
    <label className="block text-sm">Срок, дней<input type="number" min="1" className={field} value={days} onChange={e => setDays(e.target.value)} data-testid={`client-credit-days-${user.id}`}/></label>
    <Link className="block text-xs font-semibold text-teal-700 hover:underline" to={'/admin/crm?sub=credit&view=accounts&client=' + encodeURIComponent(user.id)}>Долги и история отсрочки</Link>
  </Section>;
}

function Rewards({ user, update, isPartner }) {
  const [system, setSystem] = useState(user.reward_system || '');
  useEffect(() => { setSystem(user.reward_system || ''); }, [user.reward_system]);
  const [busy, run] = useSaver(update);
  return <Section title="Программа лояльности" testid={`client-rewards-${user.id}`} busy={busy}
    onSave={() => run(() => axios.put(`${API}/admin/rewards/users/${user.id}`, { reward_system: system || null }), { reward_system: system || null }, 'Программа лояльности сохранена')}>
    <select className={field} value={system} onChange={e => setSystem(e.target.value)} aria-label="Программа лояльности" data-testid={`client-rewards-select-${user.id}`}>
      {Object.entries(REWARDS).filter(([key]) => key !== 'cashback' || isPartner || system === 'cashback').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
  </Section>;
}

function PartnerAccess({ user, update, enabled, setEnabled }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    axios.get(`${API}/admin/partner/members/${user.id}/access`)
      .then(({ data }) => setEnabled(Boolean(data.partner_enabled))).catch(() => setEnabled(false));
  }, [user.id, setEnabled]);
  const save = async () => {
    setBusy(true);
    try {
      await axios.patch(`${API}/admin/partner/members/${user.id}`, { partner_enabled: !enabled });
      const { data } = await axios.get(`${API}/admin/rewards/users`, { params: { search: user.email } });
      const row = (data?.users || []).find(u => u.id === user.id);
      if (row) update({ reward_system: row.reward_system || null });
      setEnabled(!enabled);
      toast.success(!enabled ? 'Партнёрский доступ открыт' : 'Партнёрский доступ закрыт');
    } catch (err) { toast.error(errorText(err)); }
    finally { setBusy(false); }
  };
  return <div className={box} data-testid={`client-partner-${user.id}`}>
    <h5 className="text-sm font-bold text-slate-700">Партнёрский клуб</h5>
    <p className="text-sm text-slate-600">{enabled === null ? 'Загрузка…' : enabled ? `Партнёр. Вход: part-${user.email}` : 'Нет доступа в клуб'}</p>
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" size="sm" variant={enabled ? 'outline' : 'default'} disabled={busy || enabled === null} onClick={save} data-testid={`client-partner-toggle-${user.id}`}>
        {enabled ? 'Закрыть доступ' : 'Сделать партнёром'}
      </Button>
      <Link className="text-xs font-semibold text-teal-700 hover:underline" to={'/admin?sub=loyalty&view=club&clubTab=members&client=' + encodeURIComponent(user.id)}>Ставки и выплаты партнёра</Link>
    </div>
  </div>;
}

export function ClientSettingsPanel({ user, setUsers, onBlock }) {
  const { isEnabled } = useFeatures();
  const [managers, setManagers] = useState([]);
  const [partner, setPartner] = useState(null);
  const showManagers = isEnabled('managers');
  useEffect(() => {
    if (showManagers) axios.get(`${API}/admin/managers-brief`).then(r => setManagers(r.data || [])).catch(() => {});
  }, [showManagers]);
  const update = patch => setUsers?.(list => list.map(u => u.id === user.id ? { ...u, ...patch } : u));
  return <section className="space-y-3 px-6 pb-6" data-testid={`client-settings-panel-${user.id}`}>
    <h4 className="flex items-center gap-2 text-sm font-bold uppercase text-zinc-500"><Settings2 className="h-4 w-4"/>Настройки клиента</h4>
    <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
      <RoleStatus user={user} update={update} onBlock={onBlock}/>
      <Conditions user={user} update={update}/>
      {showManagers && <ManagerAssign user={user} update={update} managers={managers}/>}
      {isEnabled('credit') && <Credit user={user} update={update}/>}
      {isEnabled('rewards') && <Rewards user={user} update={update} isPartner={Boolean(partner)}/>}
      <PartnerAccess user={user} update={update} enabled={partner} setEnabled={setPartner}/>
    </div>
  </section>;
}
