import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { toast } from 'sonner';
import { StatusConditionsSettings } from './StatusConditionsSettings';
import { Button } from '../ui/button';
import { useFeatures } from '../../context/FeaturesContext';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

function PersonalConditions() {
  const [params] = useSearchParams();
  const preselectedId = params.get('client') || '';
  const { isEnabled } = useFeatures();
  const [clients, setClients] = useState([]);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let current = true;
    axios.get(API + '/admin/users').then(({data}) => {
      if (!current) return;
      const rows = data.filter(client => !['admin', 'manager'].includes(client.role));
      setClients(rows);
      setDraft(rows.find(client => client.id === preselectedId) || null);
    }).catch(() => toast.error('Не удалось загрузить клиентов'));
    return () => { current = false; };
  }, [preselectedId]);

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const terms = {
        individual_discount: Number(draft.individual_discount) || 0,
        delivery_cost: draft.delivery_cost === '' || draft.delivery_cost == null ? null : Number(draft.delivery_cost),
      };
      await axios.put(`${API}/admin/users/${draft.id}`, terms);
      setClients(list => list.map(c => c.id === draft.id ? { ...c, ...terms } : c));
      toast.success('Индивидуальные условия сохранены');
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Не удалось сохранить условия');
    } finally {
      setSaving(false);
    }
  }
  return (
    <form className="space-y-3 rounded-xl border border-slate-200 bg-white p-5" onSubmit={save}>
      <h3 className="font-semibold">Индивидуальные условия клиента</h3>
      <select aria-label="Клиент" className="w-full max-w-sm rounded-lg border p-2" value={draft?.id || ''} onChange={e => setDraft(clients.find(c => c.id === e.target.value) || null)}>
        <option value="">Выберите клиента</option>
        {clients.map(c => <option key={c.id} value={c.id}>{c.name || c.email}</option>)}
      </select>
      {draft && <div className="flex flex-wrap items-end gap-4">
        <label className="text-sm">Скидка, %<input required type="number" min="0" max="100" step="any" className="block rounded-lg border p-2" value={draft.individual_discount ?? 0} onChange={e => setDraft({...draft, individual_discount: e.target.value})} /></label>
        <label className="text-sm">Доставка, ₽<input type="number" min="0" step="any" placeholder="По стандартным условиям" className="block rounded-lg border p-2" value={draft.delivery_cost ?? ''} onChange={e => setDraft({...draft, delivery_cost: e.target.value})} /></label>
        <Button type="submit" disabled={saving}>Сохранить индивидуальные условия</Button>
      </div>}
      {draft && <div className="flex flex-wrap gap-x-5 gap-y-2 pt-2 text-sm font-semibold">
        <Link className="text-teal-700 hover:underline" to={'/admin/crm?sub=clients&client=' + encodeURIComponent(draft.id)}>Карточка и статус клиента</Link>
        {isEnabled('credit') && <Link className="text-teal-700 hover:underline" to={'/admin/crm?sub=credit&view=accounts&client=' + encodeURIComponent(draft.id)}>Лимит и срок отсрочки</Link>}
      </div>}
    </form>
  );
}

export function ClientSettings() {
  return <section className="space-y-5" data-testid="client-settings">
    <div>
      <h2 className="mb-3 text-xl font-bold text-slate-800">Настройки клиентов</h2>
      <StatusConditionsSettings scope="clients" />
    </div>
    <PersonalConditions />
  </section>;
}

export function ManagerSettings({ inStaffPanel = false }) {
  return <section className="space-y-3" data-testid="manager-settings">
    <h2 className="text-xl font-bold text-slate-800">Настройки менеджеров</h2>
    <StatusConditionsSettings scope="manager" />
    {!inStaffPanel && <Link className="inline-block text-sm font-semibold text-teal-700 hover:underline" to="/admin?sub=administration&view=staff">Учётные записи, персональная комиссия и доступ менеджеров</Link>}
  </section>;
}
