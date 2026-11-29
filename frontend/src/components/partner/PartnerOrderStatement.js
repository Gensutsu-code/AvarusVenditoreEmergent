import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileText } from 'lucide-react';
import { partnerRequest } from '../../lib/partnerApi';

const statusTitle={pending:'Ожидает выполнения',completed:'Выполнен',cancelled:'Отменён',partially_returned:'Частичный возврат',returned:'Возвращён'};
const payoutTitle={requested:'Зарезервировано',approved:'Подтверждено',paid:'Выплачено',rejected:'Резерв снят'};
const byDay=value=>new Date(value).toLocaleDateString('sv-SE');
const rewardAmount=(value,system,money)=>system==='points'?Number(value||0).toLocaleString('ru-RU')+' балл.':money(value);
const percent=n=>Number(n).toLocaleString('ru-RU')+'%';
function Detail({ row, money, date, rewardTitle }) {
  const share=row.terms?.markup_share_percent;
  const reward=rewardTitle[row.reward_system] || 'Не выбрана';
  const events=[
    ...row.journal.map(e=>({id:e.id,time:e.created_at,label:e.kind==='order_return'?'Возврат':'Начисление по заказу',amount:money(e.amount),
      detail:[e.markup_income ? 'Доля наценки '+money(e.markup_income):'',e.cashback_income ? 'Кэшбэк '+money(e.cashback_income):'',
        e.points ? 'Баллы '+Number(e.points).toLocaleString('ru-RU'):'',e.ozon ? 'Сертификат '+money(e.ozon):''].filter(Boolean).join(' · ')})),
    ...row.payouts.flatMap(p=>p.events.map((e,i)=>({id:p.id+'-'+i,time:e.created_at,label:payoutTitle[e.kind.replace('payout_','')] || 'Выплата',
      amount:money(p.amount),detail:p.method==='card'?'Выплата на карту':'Выплата наличными'}))),
  ].sort((a,b)=>new Date(a.time)-new Date(b.time));
  return <article className="pw-statement-detail" data-testid="partner-order-statement">
    <div className="pw-section-top"><h3>Заказ {row.order_number}</h3><span>{statusTitle[row.status]||row.status}</span></div>
    <p className="pw-muted">{date(row.created_at)} · {reward}</p>
    <dl className="pw-statement-lines">
      <div><dt>База заказа после скидок</dt><dd>{money(row.base_total)}</dd></div>
      <div><dt>Фактическая наценка</dt><dd>{money(row.markup_total)}</dd></div>
      <div><dt>Доля наценки{share!=null?' · '+percent(share):''}</dt><dd>{money(row.partner_income)}</dd></div>
      {row.reward_system && <div><dt>{reward} с базы по условиям заказа</dt><dd>{rewardAmount(row.base_reward,row.reward_system,money)}</dd></div>}
      {row.certificate_handed_over_at && <div><dt>Вручённый сертификат · {date(row.certificate_handed_over_at)}</dt><dd>{money(row.base_reward)}</dd></div>}
    </dl>
    <div className="pw-statement-totals">{[['Начислено на закрытый баланс',row.accrued],['Корректировки',row.adjustments],['В заявках на выплату',row.reserved],['Выплачено',row.paid],['Остаток по заказу',row.balance_contribution]].map(([label,val])=><div key={label}><span>{label}</span><strong>{money(val)}</strong></div>)}</div>
    {row.unassigned_payouts>0 && <p className="pw-muted">В общей истории есть выплаты и резервы без привязки к заказам на {money(row.unassigned_payouts)}. Они учтены в балансе кабинета.</p>}
    <h4>История операций</h4>
    {events.length ? <ol className="pw-statement-events">{events.map(e=><li key={e.id}><time dateTime={e.time}>{date(e.time)}</time><div><strong>{e.label}</strong>{e.detail && <small>{e.detail}</small>}</div><b>{e.amount}</b></li>)}</ol> :
      <p className="pw-muted">{row.status==='pending'?'Начисление появится после выполнения заказа.':'Денежных операций по заказу нет.'}</p>}
  </article>;
}
export default function PartnerOrderStatement({orders,money,date,rewardTitle,revision}) {
  const [params,setParams]=useSearchParams();
  const selected=params.get('order') || '';
  const [query,setQuery]=useState('');
  const [from,setFrom]=useState('');
  const [until,setUntil]=useState('');
  const [detail,setDetail]=useState(null);
  const [error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    setDetail(null);setError('');
    if (!selected) return;
    const ctrl=new AbortController();
    partnerRequest('orders/'+encodeURIComponent(selected)+'/statement',{signal:ctrl.signal})
      .then(data=>{if(!ctrl.signal.aborted) setDetail(data);})
      .catch(e=>{if(!ctrl.signal.aborted) setError(e.message);});
    return ()=>ctrl.abort();
  },[selected,revision,retry]);
  function select(id) {
    const next=new URLSearchParams(params);
    if (id) next.set('order',id);else next.delete('order');
    setParams(next,{replace:true});
  }
  const search=query.trim().toLocaleLowerCase('ru');
  const invalid=from && until && from>until;
  const filtered=orders.filter(o=>{
    const day=byDay(o.created_at);
    return (!from||day>=from) && (!until||day<=until) &&
      [o.order_number,o.client_name].some(v=>String(v||'').toLocaleLowerCase('ru').includes(search));
  });
  return <section className="pw-card pw-stack" data-testid="partner-statement">
    <h2><FileText size={18}/>Выписка по заказу</h2>
    {orders.length>0 && <div className="pw-statement-filters">
      <label className="pw-field">Поиск<input type="search" value={query} onChange={e=>{setQuery(e.target.value);select('');}} placeholder="Номер заказа или клиент"/></label>
      <label className="pw-field">Заказы с<input type="date" value={from} max={until||undefined} onChange={e=>{setFrom(e.target.value);select('');}}/></label>
      <label className="pw-field">По<input type="date" value={until} min={from||undefined} onChange={e=>{setUntil(e.target.value);select('');}}/></label>
      <label className="pw-field">Заказ<select value={selected} onChange={e=>select(e.target.value)}><option value="">Выберите заказ</option>
        {filtered.map(o=><option key={o.id} value={o.id}>{o.order_number} · {date(o.created_at)} · {money(o.total)}</option>)}</select></label>
    </div>}
    {invalid && <p className="pw-error" role="alert">Начало периода позже окончания.</p>}
    {!selected && !invalid && <p className="pw-muted">{!orders.length?'Когда появится первый заказ, здесь будут видны его начисления, возвраты и выплаты.':filtered.length?'Выберите заказ, чтобы открыть расчёт и движение денег.':'За этот период заказов по запросу нет.'}</p>}
    {selected && (error ? <div className="pw-error" role="alert">{error} <button type="button" className="pw-link" onClick={()=>setRetry(n=>n+1)}>Повторить</button></div>:
      detail?.id===selected ? <Detail row={detail} {...{money,date,rewardTitle}}/>:<p className="pw-muted" role="status">Загрузка выписки…</p>)}
  </section>;
}
