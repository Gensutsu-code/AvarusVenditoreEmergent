import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { Save, Loader2 } from 'lucide-react';
import { Button } from '../ui/button';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const ROWS = [
  { key: 'discount', label: 'Скидка на все товары, %', max: 100 },
  { key: 'delivery_cost', label: 'Стоимость доставки, ₽', nullable: true, placeholder: 'как в «Доставка»' },
  { key: 'deferral_days', label: 'Отсрочка платежа, дней', max: 365 },
  { key: 'credit_limit', label: 'Лимит отгрузки в долг, ₽' },
];

// Standard conditions for every client status and for managers (site settings)
export const StatusConditionsSettings = ({ isDark = false, scope = 'all' }) => {
  const [data, setData] = useState(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      const { data: result } = await axios.get(`${API}/admin/status-conditions`);
      if (!result?.retail || !result?.wholesale || !result?.manager) throw new Error('Некорректные условия');
      setData(result);
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const set = (status, key, raw, nullable) => setData({ ...data, [status]: { ...data[status], [key]: raw === '' ? (nullable ? null : 0) : Math.max(0, Number(raw) || 0) } });
  const save = async event => {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = scope === 'clients' ? { retail: data.retail, wholesale: data.wholesale } : scope === 'manager' ? { manager: data.manager } : data;
      const merged = scope === 'all' ? payload : { ...(await axios.get(`${API}/admin/status-conditions`)).data, ...payload };
      const response = await axios.put(`${API}/admin/status-conditions`, merged);
      setData(response.data);
      toast.success('Стандартные условия сохранены');
    }
    catch (e) { const d = e.response?.data?.detail; toast.error(typeof d === 'string' ? d : 'Проверьте значения'); }
    finally { setSaving(false); }
  };

  if (failed) return <div role="alert" className="space-y-2"><p>Не удалось загрузить условия</p><Button variant="outline" onClick={load}>Повторить</Button></div>;
  if (!data) return <div className="py-12 text-center"><Loader2 className="w-6 h-6 animate-spin mx-auto text-teal-500" /></div>;
  const card = `rounded-xl border p-4 ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-slate-200'}`;
  const input = `mt-1 w-full h-10 px-3 rounded-md border text-sm focus:outline-none focus:border-teal-400 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'border-slate-200'}`;
  const title = `font-bold mb-3 ${isDark ? 'text-white' : 'text-slate-800'}`;

  return (
    <form onSubmit={save} className="max-w-4xl" data-testid="status-conditions-settings">
      {scope !== 'manager' && <p className="text-sm text-slate-600 mb-4">Новые клиенты получают статус «Розничный». При одобрении заявки клиента на оптовые условия статус меняется на «Оптовый». Персональные условия клиента имеют приоритет.</p>}
      <div className="grid md:grid-cols-2 gap-4">
        {scope !== 'manager' && [['retail', 'Розничный клиент'], ['wholesale', 'Оптовый клиент']].map(([status, name]) => (
          <div key={status} className={card} data-testid={`status-conditions-${status}`}>
            <p className={title}>{name}</p>
            {status === 'wholesale' && <p className="text-xs text-slate-500 -mt-2 mb-3" data-testid="status-wholesale-price-note">Оптовые клиенты покупают по оптовой цене из карточки товара, без процентных скидок. Если оптовая цена не задана — по розничной.</p>}
            <div className="grid grid-cols-2 gap-3">
              {ROWS.filter((r) => !(status === 'wholesale' && r.key === 'discount')).map((r) => (
                <label key={r.key} className="text-sm font-medium text-slate-700">{r.label}
                  <input type="number" min="0" step={r.key === 'deferral_days' ? 1 : 'any'} max={r.max} value={data[status]?.[r.key] ?? ''} placeholder={r.placeholder} onChange={(e) => set(status, r.key, e.target.value, r.nullable)} className={input} data-testid={`status-${status}-${r.key}`} />
                </label>
              ))}
            </div>
          </div>
        ))}
        {scope !== 'clients' && <div className={card} data-testid="status-conditions-manager">
          <p className={title}>Менеджер</p>
          <label className="text-sm font-medium text-slate-700">Считать вознаграждение
            <select value={data.manager?.commission_base || 'profit'} onChange={(e) => setData({ ...data, manager: { ...data.manager, commission_base: e.target.value } })} className={input} data-testid="status-manager-commission-base">
              <option value="profit">Процент с прибыли</option>
              <option value="sales">Процент с продаж (с суммы заказа)</option>
            </select>
          </label>
          <label className="mt-3 block text-sm font-medium text-slate-700">Стандартный процент, %
            <input type="number" step="any" min="0" max="100" value={data.manager?.commission_percent ?? 0} onChange={(e) => set('manager', 'commission_percent', e.target.value)} className={input} data-testid="status-manager-commission" />
          </label>
          <p className="text-sm text-slate-500 mt-2">Изменение сразу пересчитывает доход менеджеров по всем их заказам, включая уже оформленные.</p>
          <p className="text-sm text-slate-500 mt-2">Персональную комиссию можно задать в учётной записи менеджера.</p>
        </div>}
      </div>
      <Button type="submit" disabled={saving} className="mt-4 bg-teal-500 hover:bg-teal-600 text-white" data-testid="status-conditions-save"><Save className="w-4 h-4 mr-2" />{saving ? 'Сохранение…' : 'Сохранить'}</Button>
    </form>
  );
};

export default StatusConditionsSettings;
