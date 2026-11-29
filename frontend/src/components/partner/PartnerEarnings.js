import { useRef, useState } from 'react';
import { Wallet, CreditCard, Banknote } from 'lucide-react';
import PartnerOrderStatement from './PartnerOrderStatement';
import { partnerRequest } from '../../lib/partnerApi';

export const asMoney = value => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 }).format(Number(value) || 0);
export const rewardTitle = { cashback: 'Кэшбэк', ozon: 'Сертификаты Ozon', points: 'Бонусные баллы' };
export const shortDate = value => value ? new Date(value).toLocaleDateString('ru-RU', { day:'2-digit', month:'short', year:'numeric' }) : '';
const payoutStatus = { pending:'На рассмотрении', requested:'На рассмотрении', approved:'Подтверждена', reserved:'Зарезервировано', paid:'Выплачено', completed:'Выплачено', rejected:'Отклонена', cancelled:'Отменена' };
export function rewardRate(profile, type) {
  const terms = profile.terms || {};
  if (type === 'cashback') return terms.cashback_percent == null ? 'Ставка не указана' : terms.cashback_percent + '% от базы';
  if (type === 'ozon') return terms.ozon_percent == null ? 'Ставка не указана' : terms.ozon_percent + '% от базы';
  return terms.points_per_100 == null ? 'Ставка не указана' : terms.points_per_100 + ' балл. за 100 ₽ базы';
}

export default function PartnerEarnings({ profile, earnings, orders, reload }) {
  const [reward, setReward] = useState(profile.reward_system || '');
  const [method, setMethod] = useState('cash');
  const [amount, setAmount] = useState('');
  const [last4, setLast4] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const intent = useRef(null);
  const showPoints = profile.reward_system === 'points' || !!earnings.points;
  const showOzon = profile.reward_system === 'ozon' || !!earnings.ozon;
  const update = setter => value => { setter(value); intent.current = null; setMessage(''); setError(''); };
  async function changeReward(e) {
    e.preventDefault();
    setBusy('reward'); setError(''); setMessage('');
    try {
      await partnerRequest('loyalty',{method:'PUT',body:{system:reward}});
      await reload();
      setMessage('Программа лояльности сохранена.');
    } catch (err) { setError(err.message); } finally { setBusy(''); }
  }
  async function payout(e) {
    e.preventDefault();
    if (busy) return;
    setError(''); setMessage('');
    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0 || Number(amount) > earnings.available) {
      setError('Сумма должна быть в пределах доступного остатка.'); return;
    }
    if (method === 'card' && !/^\d{4}$/.test(last4)) {
      setError('Введите четыре последние цифры карты.'); return;
    }
    if (!intent.current) intent.current = crypto.randomUUID();
    setBusy('payout');
    try {
      await partnerRequest('payouts',{method:'POST',body:{amount:Number(amount),method,request_id:intent.current,...(method === 'card' ? {last4} : {})}});
      intent.current = null;
      setAmount(''); setLast4('');
      await reload();
      setMessage('Заявка на выплату создана.');
    } catch (err) { setError(err.message); } finally { setBusy(''); }
  }
  return <div className="pw-stack">
    <div className="pw-kpis">{[['Доступно к выводу',earnings.available],['В заявках на выплату',earnings.reserved],['Выплачено',earnings.paid]].map(([label,value]) => <div key={label} className="pw-card"><span className="pw-kpi-caption">{label}</span><strong className="pw-kpi-value">{asMoney(value)}</strong></div>)}</div>
    {(showPoints || showOzon || earnings.pending > 0) && <div className="pw-reward-totals">
      {earnings.pending > 0 && <span>Ожидают начисления <b>{asMoney(earnings.pending)}</b></span>}
      {showOzon && <span>Сертификаты Ozon <b>{asMoney(earnings.ozon)}</b></span>}
      {showPoints && <span>Баллы по партнёрским заказам <b>{Number(earnings.points || 0).toLocaleString('ru-RU')}</b></span>}
    </div>}
    <PartnerOrderStatement orders={orders} money={asMoney} date={shortDate} rewardTitle={rewardTitle} revision={earnings}/>
    {error && <p className="pw-error" role="alert">{error}</p>}
    {message && <p className="pw-notice" role="status">{message}</p>}
    <div className="pw-columns">
      <form className="pw-card pw-stack" onSubmit={payout}><h2><Wallet size={19}/>Запросить выплату</h2>
        <div role="group" aria-label="Способ выплаты" className="pw-switch">
          {[['cash','Наличными',Banknote],['card','На карту',CreditCard]].map(([id,label,Icon]) => <button key={id} aria-pressed={id === method} type="button" onClick={() => update(setMethod)(id)}><Icon size={16}/>{label}</button>)}
        </div>
        <label className="pw-field">Сумма, ₽<input type="number" min=".01" max={earnings.available || 0} step=".01" value={amount} onChange={e => update(setAmount)(e.target.value)} placeholder="0,00" required/></label>
        {method === 'card' && <label className="pw-field">Последние четыре цифры карты<input inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required value={last4} onChange={e => update(setLast4)(e.target.value)} placeholder="0000"/></label>}
        <button className="pw-button" disabled={!!busy || earnings.available <= 0}>Отправить заявку на выплату</button>
      </form>
      <form className="pw-card pw-stack" onSubmit={changeReward}><h2>Программа лояльности</h2>
        <label className="pw-field">Вознаграждение с базовой цены<select required value={reward} onChange={e => setReward(e.target.value)}>
          <option value="" disabled>Выберите программу</option>{Object.entries(rewardTitle).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        {reward && <div className="pw-detail"><strong>{rewardRate(profile,reward)}</strong><p>{reward === 'points' ? 'Баллы зачисляются на обычный аккаунт.' : reward === 'ozon' ? 'Сертификат передаётся вместе с заказом.' : 'Кэшбэк зачисляется на партнёрский баланс.'}</p></div>}
        <button className="pw-secondary" disabled={!!busy || !reward || reward === profile.reward_system}>Сохранить программу</button>
      </form>
    </div>
    <section className="pw-card pw-listcard"><h2>Начисления по заказам</h2>
      {earnings.entries?.length ? <div className="pw-table-wrap"><table className="pw-table"><thead><tr><th>Дата</th><th>Заказ</th><th>Начисление</th><th>Сумма</th></tr></thead><tbody>{earnings.entries.map((entry,i) => <tr key={entry.id || i}><td>{shortDate(entry.created_at)}</td><td>{entry.order_number || entry.order_id || '—'}</td><td>{entry.label || ({markup:'Доля наценки',cashback:'Кэшбэк',order:'Доход с заказа',sale:'Доход с заказа',reversal:'Сторно'})[entry.type] || 'Доход по заказу'}</td><td><strong>{asMoney(entry.amount ?? entry.partner_income)}</strong>
        {!!entry.markup_income && <small>Доля наценки {asMoney(entry.markup_income)}</small>}
        {!!entry.cashback_income && <small>Кэшбэк {asMoney(entry.cashback_income)}</small>}
        {!!entry.points && <small>{Number(entry.points).toLocaleString('ru-RU')} балл.</small>}
        {!!entry.ozon && <small>Сертификат {asMoney(entry.ozon)}</small>}
      </td></tr>)}</tbody></table></div> : <p className="pw-quiet">Начислений пока нет.</p>}
    </section>
    <section className="pw-card pw-listcard"><h2>Заявки на выплату</h2>
      {earnings.payouts?.length ? <div className="pw-table-wrap"><table className="pw-table"><thead><tr><th>Дата</th><th>Способ</th><th>Сумма</th><th>Статус</th></tr></thead><tbody>{earnings.payouts.map(p => <tr key={p.id}><td>{shortDate(p.created_at)}</td><td>{p.method === 'cash' ? 'Наличными' : 'На карту'}</td><td>{asMoney(p.amount)}</td><td>{payoutStatus[p.status] || p.status}</td></tr>)}</tbody></table></div> : <p className="pw-quiet">Заявок на выплату пока нет.</p>}
    </section>
  </div>;
}
