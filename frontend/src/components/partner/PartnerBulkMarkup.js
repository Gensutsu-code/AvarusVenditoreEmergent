import { useRef, useState } from 'react';
import { Check, SlidersHorizontal } from 'lucide-react';
import { partnerRequest } from '../../lib/partnerApi';
import { asMoney } from './PartnerEarnings';

export default function PartnerBulkMarkup({ selected, onClose, onApplied, onBusy }) {
  const [type,setType]=useState('percent');
  const [value,setValue]=useState('');
  const [proposal,setProposal]=useState(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const data={product_ids:[...selected].sort(),type,value:Number(value)};
  const signature=JSON.stringify(data);
  const current=proposal?.signature===signature ? proposal : null;
  const valid=selected.length>0 && selected.length<=200 && value.trim()!=='' && Number.isFinite(data.value) && data.value>=0;
  async function submit(event) {
    event.preventDefault();
    if (lock.current || !valid) return;
    lock.current=true; setBusy(true); onBusy(true); setError('');
    try {
      if (!current) {
        const response=await partnerRequest('pricing/bulk-preview',{method:'POST',body:data});
        setProposal({signature,result:response,requestId:crypto.randomUUID()});
      } else {
        await partnerRequest('pricing/bulk-apply',{method:'POST',body:{...data,preview_token:current.result.preview_token,request_id:current.requestId}});
        await onApplied(data.product_ids);
      }
    } catch (err) {
      if (err.status===409) setProposal(null);
      setError(err.message);
    } finally { lock.current=false;setBusy(false);onBusy(false); }
  }
  return <form onSubmit={submit} className="pw-card pw-stack" data-testid="partner-bulk-editor">
    <div className="pw-section-top"><h2><SlidersHorizontal size={18}/>Массовая наценка</h2><button type="button" disabled={busy} onClick={onClose} className="pw-link">Закрыть</button></div>
    <p className="pw-muted">Отметьте артикулы в каталоге. Стоимость и доход показаны за одну единицу.</p>
    <div className="flex flex-wrap items-end gap-3">
      <label className="pw-field">Способ расчёта<select disabled={busy} value={type} onChange={e=>{setType(e.target.value);setProposal(null);setError('');}}><option value="percent">Процент от базы</option><option value="amount">Сумма за штуку</option></select></label>
      <label className="pw-field">Наценка, {type==='percent'?'%':'₽'}<input value={value} onChange={e=>{setValue(e.target.value);setProposal(null);setError('');}} type="number" min="0" step="0.01" disabled={busy} placeholder="0" className="w-28" required/></label>
      <span className="self-center text-sm">Выбрано артикулов: <b>{selected.length}</b></span>
    </div>
    {current && <div className="pw-table-wrap" data-testid="partner-bulk-preview"><table className="pw-table"><thead><tr><th>Товар</th><th>База</th><th>Цена сейчас</th><th>Новая цена</th><th>Доход сейчас</th><th>Новый доход</th></tr></thead>
      <tbody>{current.result.rows.map(row=><tr key={row.id}><td><strong>{row.article}</strong><small>{row.name}</small></td><td>{asMoney(row.base_price)}</td><td>{asMoney(row.previous)}</td><td><strong>{asMoney(row.next)}</strong></td><td>{asMoney(row.previous_income)}</td><td><strong>{asMoney(row.next_income)}</strong></td></tr>)}</tbody></table></div>}
    {error && <p className="pw-error" role="alert">{error}</p>}
    <div><button type="submit" className="pw-button" disabled={!valid||busy} data-testid="partner-bulk-submit">{current && <Check size={16}/>}
      {busy?'Обработка…':current?'Применить к выбранным артикулам':'Посмотреть изменения'}</button></div>
  </form>;
}
