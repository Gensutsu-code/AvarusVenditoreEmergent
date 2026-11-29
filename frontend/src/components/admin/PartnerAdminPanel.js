import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Loader2, Users, ReceiptText, Banknote, SlidersHorizontal, History } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import ConfirmStoreOrder from './ConfirmStoreOrder';
import {ChangesTable} from './SettingsReview';
import {settingsChanges} from '../../lib/settingsReview';

export const PARTNER_ADMIN_URL = '/admin?sub=terms&view=loyalty&detail=club';
const sections = [
  ['rules', 'Условия клуба', SlidersHorizontal], ['members', 'Доступ клиентов', Users],
  ['orders', 'Заказы', ReceiptText], ['payouts', 'Вывод средств', Banknote], ['ledger', 'История начислений', History],
];
const fields = [
  ['cashback_percent', 'Кэшбэк от базовой цены, %', 100],
  ['markup_share_percent', 'Доля партнёра от оплаченной наценки, %', 100],
  ['ozon_percent', 'Сертификат Ozon от базовой цены, %', 100],
  ['points_per_100', 'Баллов за 100 ₽ базовой цены', null],
  ['max_markup_percent', 'Предельная наценка к базовой цене, %', null],
];
const money = n => Number(n ?? 0).toLocaleString('ru-RU', {style:'currency',currency:'RUB'});
const num = n => Number(n ?? 0).toLocaleString('ru-RU');
const date = value => value ? new Date(value).toLocaleString('ru-RU', {dateStyle:'short', timeStyle:'short'}) : '—';
const rewardProgram = {points:'Бонусные баллы',ozon:'Сертификаты Ozon',cashback:'Кэшбэк'};
const statusLabels = {pending:'Ожидает выполнения', completed:'Выполнен', partially_returned:'Частичный возврат', returned:'Возвращён', cancelled:'Отменён', requested:'На рассмотрении', approved:'К выплате', paid:'Выплачено', rejected:'Отклонена'};
const entryLabels = {order:'Начисление за заказ', accrual:'Начисление за заказ', return:'Возврат', reversal:'Возврат', payout:'Выплата', withdrawal:'Выплата', markup:'Доход от наценки', cashback:'Кэшбэк', points:'Баллы', ozon:'Сертификат Ozon'};
const card = 'rounded-xl border border-slate-200 bg-white p-4 sm:p-5';
const input = 'block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50';
const primary = 'rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50';
const secondary = 'rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:border-teal-600 disabled:opacity-50';
const label = 'grid content-start gap-1.5 text-sm font-medium text-slate-700';

async function partnerAdminRequest(path, method='GET', body, signal) {
  const response = await fetch('/api/admin/partner/' + path, {
    method, credentials:'same-origin', cache:'no-store', signal,
    headers: body === undefined ? {} : {'Content-Type':'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : data.error || 'Не удалось выполнить операцию');
  return data;
}

function RateFields({defaults, individual=false, values, change}) {
  return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
    {fields.map(([key,title,max]) => <label key={key} className={label}>{title}
      <input type="number" className={input} min="0" max={max ?? undefined} step="0.01"
        required={!individual && key !== 'max_markup_percent'} placeholder={individual ? (
          defaults[key] == null ? 'По клубу · без ограничения' : 'По клубу · ' + num(defaults[key])
        ) : key === 'max_markup_percent' ? 'Без ограничения' : undefined}
        value={values[key] ?? ''} onChange={e => change(key,e.target.value)} />
    </label>)}
    <label className={label + ' sm:col-span-2 lg:col-span-3'}>Условия для партнёра
      <textarea rows={2} className={input} maxLength={2000} placeholder={individual ? (defaults.conditions || 'Общие условия клуба') : 'Условия, которые увидит партнёр в закрытом кабинете'}
        value={values.conditions ?? ''} onChange={e => change('conditions',e.target.value)} />
    </label>
  </div>;
}

function ratePayload(draft, individual) {
  const result = {};
  for (const [key] of fields) {
    const value = draft[key];
    result[key] = (individual || key === 'max_markup_percent') && (value === '' || value == null) ? null : Number(value);
  }
  result.conditions = draft.conditions?.trim() || (individual ? null : '');
  return result;
}

function ClubRules({settings, mutate, busy}) {
  const [draft,setDraft] = useState(settings);
  const [system,setSystem] = useState('cashback');
  const change = (key,value) => setDraft(p => ({...p,[key]:value}));
  const proposed=ratePayload(draft,false);
  const changed=settingsChanges(settings,proposed);
  const valid=fields.every(([key,,max]) => key==='max_markup_percent' && proposed[key]===null ||
    draft[key]!=='' && Number.isFinite(proposed[key]) && proposed[key]>=0 && proposed[key]<=(max ?? 100000));
  function example(rules) {
    const base=10000;
    const markup=Math.min(2000,rules.max_markup_percent==null ? 2000 : base*rules.max_markup_percent/100);
    const share=Math.round(markup*rules.markup_share_percent)/100;
    const reward=system==='points' ? Math.floor(base*rules.points_per_100/100) : Math.round(base*rules[system+'_percent'])/100;
    return {price:money(base+markup), share:money(share), reward:system==='points'?num(reward)+' балл.':money(reward)};
  }
  const current=example(settings), next=valid ? example(proposed) : null;
  return <form className={card + ' space-y-4'} onSubmit={event => {event.preventDefault(); if (valid && changed.length) mutate('settings','PUT',{...proposed,expected_settings:settings});}}>
    <div><h3 className="text-lg font-bold">Начисления и условия клуба</h3>
      <p className="mt-1 text-sm text-slate-600">База — цена клиента после его скидок. Доля от наценки зачисляется в рублях при любой выбранной программе.</p></div>
    <RateFields defaults={settings} values={draft} change={change} />
    <section className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-sm" data-testid="club-rate-preview">
      <div><h4 className="font-bold text-teal-950">Предпросмотр условий</h4>
        <p className="mt-1 text-slate-700">Для новых заказов активных партнёров, у которых нет индивидуального значения изменённой ставки.</p></div>
      <div className="flex flex-wrap items-center justify-between gap-3"><p>Пример для одного товара. База 10 000 ₽, заданная наценка 2 000 ₽.</p>
        <label className="flex items-center gap-2">Программа<select className="rounded border border-teal-200 bg-white px-2 py-1.5" value={system} onChange={e=>setSystem(e.target.value)}>
          {Object.entries(rewardProgram).map(([v,title])=><option key={v} value={v}>{title}</option>)}</select></label></div>
      {next ? <ChangesTable changes={[[ 'price','Конечная цена'],['share','Закрытая доля наценки'],['reward',rewardProgram[system]]].map(([key,label])=>({key,label,before:current[key],after:next[key]}))}/> :
        <p role="status" className="text-amber-800">Для расчёта введите допустимые значения ставок.</p>}
      {changed.length>0 && <details open><summary className="cursor-pointer font-semibold">Изменённые параметры</summary><div className="mt-2"><ChangesTable changes={changed}/></div></details>}
    </section>
    <button className={primary} disabled={busy || !valid || !changed.length}>Сохранить условия клуба</button>
  </form>;
}

function InactivePayout({member,mutate,busy}) {
  const [method,setMethod] = useState('cash');
  const [amount,setAmount] = useState('');
  const [last4,setLast4] = useState('');
  const [requestId,setRequestId] = useState(() => crypto.randomUUID());
  function change(fn,value) {
    fn(value);
    setRequestId(crypto.randomUUID());
  }
  async function submit(event) {
    event.preventDefault();
    const details = {partner_id:member.id,amount:Number(amount),method,request_id:requestId};
    if (method === 'card') details.last4 = last4;
    if (await mutate('payouts','POST',details)) {
      setAmount('');setLast4('');setRequestId(crypto.randomUUID());
    }
  }
  return <form onSubmit={submit} className={card + ' space-y-3'}>
    <h3 className="font-semibold">Выплата после отключения доступа</h3>
    <div className="flex flex-wrap items-end gap-3">
      <label className={label}>Сумма, ₽<input className={input} type="number" min="0.01" step="0.01" max={member.available} required value={amount} onChange={e=>change(setAmount,e.target.value)}/></label>
      <label className={label}>Способ<select className={input} value={method} onChange={e=>change(setMethod,e.target.value)}><option value="cash">Наличными</option><option value="card">На карту</option></select></label>
      {method === 'card' && <label className={label}>Последние 4 цифры карты<input className={input} inputMode="numeric" maxLength={4} pattern="[0-9]{4}" required value={last4} onChange={e=>change(setLast4,e.target.value)}/></label>}
      <button className={secondary} disabled={busy}>Оформить выплату</button>
    </div>
  </form>;
}

function MemberEditor({member, settings, mutate, busy}) {
  const [active,setActive] = useState(Boolean(member.partner_enabled));
  const [draft,setDraft] = useState(member.overrides || {});
  const change = (key,value) => setDraft(p => ({...p,[key]:value}));
  return <div className="space-y-3"><form className={card + ' space-y-4'} onSubmit={event => {
    event.preventDefault();
    mutate('members/' + encodeURIComponent(member.id),'PUT',{partner_enabled:active, terms:ratePayload(draft,true)});
  }}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h3 className="text-lg font-bold">{member.name || member.email}</h3><p className="text-sm text-slate-500">{member.email} · {member.customer_status === 'wholesale' ? 'Оптовый' : 'Розничный'} клиент</p></div>
      <label className="flex items-center gap-2 rounded-lg bg-teal-50 px-3 py-2 text-sm font-semibold text-teal-900"><input className="accent-teal-700" type="checkbox" checked={active} onChange={e => setActive(e.target.checked)}/>Доступ в клуб</label>
    </div>
    <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-600 sm:grid-cols-4">
      {[['Доступно',member.available],['В заявках',member.reserved],['Ожидается',member.pending],['Выплачено',member.paid]].map(([name,value]) => <div key={name}>{name}<strong className="mt-1 block text-slate-900">{money(value)}</strong></div>)}
    </div>
    <dl className="grid gap-2 text-sm sm:grid-cols-2">
      <div><dt className="text-slate-500">Программа лояльности</dt><dd className="font-semibold">{rewardProgram[member.reward_system] || 'Не выбрана'}</dd></div>
      <div><dt className="text-slate-500">Общая наценка партнёра</dt><dd className="font-semibold">{member.markup?.type === 'amount' ? money(member.markup.value) : num(member.markup?.value) + ' %'}</dd></div>
    </dl>
    <p className="text-sm text-slate-600">Пустое поле использует общие условия клуба. Изменения ставок действуют для новых заказов.</p>
    <RateFields individual defaults={settings} values={draft} change={change}/>
    <button className={primary} disabled={busy}>Сохранить доступ и условия</button>
  </form>
  {!member.partner_enabled && Number(member.available) > 0 && <InactivePayout member={member} mutate={mutate} busy={busy}/>}
  </div>;
}

function ClubMembers({data, selected, choose, mutate, busy}) {
  const [search,setSearch] = useState('');
  const needle = search.trim().toLocaleLowerCase('ru');
  const matches = data.members.filter(member => [member.name, member.email, member.id].some(s => String(s ?? '').toLocaleLowerCase('ru').includes(needle)));
  const member = data.members.find(m => m.id === selected);
  return <div className="grid items-start gap-4 xl:grid-cols-[minmax(240px,0.6fr)_minmax(0,1.4fr)]">
    <section className={card}>
      <h3 className="mb-3 font-bold">Клиенты магазина</h3>
      <input className={input} type="search" aria-label="Поиск клиента" placeholder="Имя или email" value={search} onChange={e=>setSearch(e.target.value)}/>
      <div className="mt-3 max-h-96 overflow-y-auto">
        {matches.map(m => <button key={m.id} onClick={() => choose(m.id)} aria-pressed={m.id === selected} className={'block w-full rounded-lg border-b px-3 py-2 text-left text-sm ' + (m.id === selected ? 'bg-teal-50' : 'hover:bg-slate-50')}>
          <strong className="block">{m.name || m.email}</strong><span className="break-all text-xs text-slate-500">{m.email}</span>
          <span className={'block text-xs ' + (m.partner_enabled ? 'text-teal-700' : 'text-slate-500')}>{m.partner_enabled ? 'Клуб активен' : 'Без доступа в клуб'}</span>
        </button>)}
        {!matches.length && <p className="py-4 text-sm text-slate-500">Подходящих клиентов нет.</p>}
      </div>
    </section>
    {member ? <MemberEditor key={member.id + JSON.stringify(member.overrides) + member.partner_enabled} member={member} settings={data.settings} mutate={mutate} busy={busy}/> : <div className={card + ' text-sm text-slate-600'}>{selected ? 'Клиент отсутствует в текущем списке.' : 'Выберите клиента, чтобы проверить доступ и персональные условия.'}</div>}
  </div>;
}

function ReturnItems({order, mutate, busy}) {
  const [quantities,setQuantities] = useState({});
  const [requestId,setRequestId] = useState(() => crypto.randomUUID());
  const items = order.items.filter(item => item.quantity > (item.returned_quantity || 0));
  const selected = items.filter(item => Number(quantities[item.line_id]) > 0);
  if (!items.length) return null;
  async function submit(event) {
    event.preventDefault();
    if (!selected.length) return;
    const ok = await mutate('orders/' + encodeURIComponent(order.id) + '/return','POST',{
      request_id:requestId, items:selected.map(item => ({line_id:item.line_id,quantity:Number(quantities[item.line_id])})),
    });
    if (ok) {setQuantities({}); setRequestId(crypto.randomUUID());}
  }
  return <details className="mt-4 border-t pt-2"><summary className="cursor-pointer text-sm font-semibold text-teal-700">Возврат по позициям</summary>
    <form className="mt-2 space-y-2" onSubmit={submit}>
      {items.map(item => <label className="flex items-center justify-between gap-3 text-sm" key={item.line_id}>
        <span className="min-w-0">{item.name}<span className="block text-xs text-slate-500">{item.article} · доступно к возврату {item.quantity-(item.returned_quantity || 0)} шт.</span></span>
        <input aria-label={'Количество к возврату для ' + item.name} type="number" className={input + ' max-w-[6rem]'} min="0" step="1" max={item.quantity-(item.returned_quantity||0)} value={quantities[item.line_id] ?? ''} onChange={e => {setQuantities(p => ({...p,[item.line_id]:e.target.value}));setRequestId(crypto.randomUUID());}}/>
      </label>)}
      <button className={secondary} disabled={busy || !selected.length}>Подтвердить возврат</button>
    </form>
  </details>;
}

function ClubOrders({orders,mutate,busy}) {
  if (!orders.length) return <p className={card + ' text-sm text-slate-600'}>Заказов с партнёрским расчётом пока нет.</p>;
  return <div className="grid gap-3">{orders.map(order => <article key={order.id} className={card}>
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-bold">Заказ {order.order_number || order.id}</h3>
      <p className="text-sm text-slate-600">{order.partner_name} · {date(order.created_at)}</p></div>
      <div className="text-sm sm:text-right"><strong>{money(order.total)}</strong><p>{statusLabels[order.status] || order.status}</p></div></div>
    <div className="mt-3 space-y-1 text-sm">{order.client_id && <p>Клиент партнёра — {order.client_name}</p>}
      <ul>{order.items.map(item => <li key={item.line_id}>{item.name} · {item.article} · {item.quantity} шт.{item.vehicle_name && ' · ' + item.vehicle_name}{item.returned_quantity > 0 && ' · возвращено ' + item.returned_quantity}</li>)}</ul></div>
    {order.shipping && (order.shipping.address || order.shipping.phone || order.shipping.note) && (
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-semibold text-teal-700">Данные для выдачи и доставки</summary>
        <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1">
          {[['Получатель',order.shipping.full_name],['Телефон',order.shipping.phone],['Адрес',order.shipping.address],['Комментарий',order.shipping.note]]
            .filter(([,value]) => value).map(([label,value]) => <div className="contents" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </details>
    )}
    <details className="mt-3 text-sm"><summary className="cursor-pointer font-semibold text-teal-700">Расчёт при оформлении</summary>
      <dl className="mt-2 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-4">
        {[['Базовая стоимость',money(order.base_total)],['Наценка после скидок',money(order.markup_total)],['Доля партнёра',money(order.partner_income)],
          [rewardProgram[order.reward_system] || 'Вознаграждение',order.reward_system === 'points' ? num(order.base_reward) + ' балл.' : money(order.base_reward)]]
          .map(([name,value]) => <div key={name}><dt className="text-xs text-slate-500">{name}</dt><dd className="font-semibold">{value}</dd></div>)}
      </dl>
    </details>
    {order.status === 'pending' && <div className="mt-4 flex flex-wrap gap-2">
      <ConfirmStoreOrder amount={order.ozon_certificate ?? (order.reward_system === 'ozon' ? order.base_reward : 0)} busy={busy} onConfirm={body => mutate('orders/' + encodeURIComponent(order.id) + '/complete','POST',body)}/>
      <button className={secondary} disabled={busy} onClick={() => mutate('orders/' + encodeURIComponent(order.id) + '/cancel','POST',{})}>Отменить заказ</button>
    </div>}
    {['completed','partially_returned'].includes(order.status) && <ReturnItems order={order} mutate={mutate} busy={busy}/>}
  </article>)}</div>;
}

function Payouts({payouts,mutate,busy}) {
  if (!payouts.length) return <p className={card + ' text-sm text-slate-600'}>Заявок на вывод средств пока нет.</p>;
  return <div className="grid gap-3">{payouts.map(p => {
    const action = status => mutate('payouts/' + encodeURIComponent(p.id) + '/status','POST',{status});
    return <article key={p.id} className={card}>
      <div className="flex flex-wrap justify-between gap-3"><div><h3 className="font-bold">{p.partner_name || p.partner_id}</h3>
        <p className="text-sm text-slate-600">{p.method === 'card' ? 'На карту •••• ' + (p.last4 || '') : 'Наличными'} · {date(p.created_at)}</p></div>
        <div className="text-sm sm:text-right"><strong>{money(p.amount)}</strong><p>{statusLabels[p.status] || p.status}</p></div></div>
      {['requested','approved'].includes(p.status) && <div className="mt-3 flex flex-wrap gap-2">
        {p.status === 'requested' ? <button className={primary} disabled={busy} onClick={() => action('approved')}>Одобрить выплату</button>
          : <button className={primary} disabled={busy} onClick={() => action('paid')}>Отметить выплаченной</button>}
        <button className={secondary} disabled={busy} onClick={() => action('rejected')}>Отклонить заявку</button>
      </div>}
    </article>;
  })}</div>;
}

function Ledger({entries}) {
  if (!entries.length) return <p className={card + ' text-sm text-slate-600'}>Операций по закрытым балансам пока нет.</p>;
  return <div className={card + ' overflow-x-auto'}><table className="w-full text-left text-sm">
    <thead className="text-xs text-slate-500"><tr>{['Дата','Партнёр','Операция','Заказ / выплата','Рубли','Баллы','Ozon'].map(c => <th key={c} className="p-2">{c}</th>)}</tr></thead>
    <tbody>{entries.map(e => <tr key={e.id} className="border-t"><td className="p-2">{date(e.created_at)}</td><td className="p-2">{e.partner_name || e.partner_id}</td>
      <td className="p-2">{e.note || entryLabels[e.kind] || 'Операция'}</td><td className="p-2">{e.order_id || e.payout_id || '—'}</td>
      <td className="whitespace-nowrap p-2">{money(e.amount)}</td><td className="p-2">{num(e.points)}</td><td className="whitespace-nowrap p-2">{money(e.ozon)}</td>
    </tr>)}</tbody></table></div>;
}

export default function PartnerAdminPanel({rulesOnly=false}) {
  const {user} = useAuth();
  const [params,setParams] = useSearchParams();
  const section = rulesOnly ? 'rules' : sections.find(([key]) => key === params.get('clubTab'))?.[0] || 'rules';
  const [data,setData] = useState(null);
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const saving = useRef(false);
  const load = useCallback(async signal => {
    const overview = await partnerAdminRequest('overview','GET',undefined,signal);
    if (!signal?.aborted) setData(overview);
  },[]);
  const allowed = user?.role === 'admin';
  useEffect(() => {
    if (!allowed) return;
    const ctrl = new AbortController();
    load(ctrl.signal).catch(e => {if (!ctrl.signal.aborted) setError(e.message);});
    return () => ctrl.abort();
  },[allowed,load]);
  useEffect(() => { setError('');setMessage(''); },[section]);
  if (!allowed) return null;
  async function mutate(path,method,body) {
    if (saving.current) return false;
    saving.current = true;
    setBusy(true);setError('');setMessage('');
    try {
      await partnerAdminRequest(path,method,body);
      await load();setMessage('Изменения сохранены.');
      return true;
    } catch(e) {setError(e.message || 'Не удалось сохранить изменения');return false;}
    finally {saving.current = false;setBusy(false);}
  }
  function chooseMember(id) {
    const next = new URLSearchParams(params);
    next.set('clubTab','members');next.set('client',id);
    setParams(next);
  }
  return <section className="space-y-4" data-testid="partner-admin">
    {!rulesOnly && <><h2 className="text-xl font-bold text-slate-900">Партнёрский клуб</h2>
      <nav aria-label="Партнёрский клуб" className="flex flex-wrap gap-2">
        {sections.map(([key,name,Icon]) => <Link key={key} to={PARTNER_ADMIN_URL + '&clubTab=' + key} aria-current={section === key ? 'page' : undefined} className={'inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold ' + (section === key ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-200 bg-white text-slate-700')}>
          <Icon size={15} aria-hidden="true"/>{name}
        </Link>)}
      </nav></>}
    {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}<button className="ml-3 underline" onClick={() => {setError('');load().catch(e=>setError(e.message));}}>Обновить данные</button></div>}
    {message && <p role="status" className="text-sm font-semibold text-teal-700">{message}</p>}
    {!data && !error && <p role="status" className="inline-flex items-center gap-2 text-sm text-slate-500"><Loader2 size={17} className="animate-spin"/>Загрузка партнёрских условий…</p>}
    {data && <>
      {section === 'rules' && <ClubRules key={JSON.stringify(data.settings)} settings={data.settings} busy={busy} mutate={mutate}/>}
      {section === 'members' && <ClubMembers data={data} selected={params.get('client')} choose={chooseMember} busy={busy} mutate={mutate}/>}
      {section === 'payouts' && <Payouts payouts={data.payouts} busy={busy} mutate={mutate}/>}
      {section === 'orders' && <ClubOrders orders={data.orders} busy={busy} mutate={mutate}/>}
      {section === 'ledger' && <Ledger entries={data.entries}/>}
    </>}
    {rulesOnly && <Link className="text-sm font-semibold text-teal-700" to={PARTNER_ADMIN_URL + '&clubTab=members'}>Открыть участников, заказы и выплаты</Link>}
  </section>;
}
