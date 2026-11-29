import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, FileDown, Package, Plus, Search, SlidersHorizontal, ShoppingCart, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { downloadPartnerInvoice, partnerRequest } from '../../lib/partnerApi';
import { Link } from 'react-router-dom';
import PartnerBulkMarkup from './PartnerBulkMarkup';
import { garageTypeLabel } from '../../lib/garageTypes';
import { orderStatusLabel } from '../../lib/managerToday';

const rubles = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const rub = n => rubles.format(Number(n) || 0);
const qtyInDraft = (lines, productId) => lines.reduce((sum, line) => sum + (line.product_id === productId ? line.quantity : 0), 0);
const newLine = (productId, sibling) => ({ key: crypto.randomUUID(), product_id: productId, quantity: 1, vehicle_id: '', markup_type: sibling?.markup_type || '', markup_value: sibling?.markup_value ?? '' });
const validMarkup = line => !!line.markup_type && line.markup_value.trim() !== '' && Number.isFinite(Number(line.markup_value)) && Number(line.markup_value) >= 0;
const rewardText = (amount, system) => system === 'points' ? (Number(amount) || 0).toLocaleString('ru-RU') + ' балл.' : rub(amount);
const returnStatus = { returned:'Возвращён', partially_returned:'Частичный возврат' };
const rewardLabels = { points: 'Баллы', cashback: 'Кэшбэк', ozon: 'Сертификаты Ozon' };

function MarkupEditor({ product, profile, onClose, onSaved, reload }) {
  const initial = product?.markup_rule || profile?.markup || { type: 'percent', value: 0 };
  const [type, setType] = useState(initial.type);
  const [value, setValue] = useState(String(initial.value));
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const save = async inherit => {
    if (lock.current) return;
    const val = Number(value);
    if (!inherit && (!value.trim() || !Number.isFinite(val) || val < 0)) {
      toast.error('Укажите неотрицательную наценку');
      return;
    }
    lock.current = true;
    setSaving(true);
    try {
      await partnerRequest('pricing', { method: 'PUT', body: {
        ...(product ? { product_id: product.id } : {}), ...(inherit ? { type: 'inherit' } : { type, value: val }),
      } });
      toast.success(inherit ? 'Применена общая наценка' : 'Наценка сохранена');
      onSaved(product?.id);
      await reload();
      onClose();
    } catch (e) { toast.error(e.message); }
    finally { lock.current = false; setSaving(false); }
  };
  return (
    <form className="pw-card space-y-4 p-4" onSubmit={e => { e.preventDefault(); save(false); }} data-testid="partner-markup-editor">
      <h2 className="font-bold">{product ? 'Наценка на ' + product.name : 'Общая наценка на товары'}</h2>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">Способ расчёта
          <select className="pw-field" value={type} onChange={e => setType(e.target.value)}><option value="percent">Процент от базовой цены</option><option value="amount">Сумма за штуку</option></select>
        </label>
        <label className="grid gap-1 text-sm">Наценка, {type === 'percent' ? '%' : '₽'}
          <input className="pw-field w-32" type="number" min="0" step="0.01" required value={value} onChange={e => setValue(e.target.value)} />
        </label>
        <button type="submit" disabled={saving} className="pw-button"><Check size={15} />Сохранить</button>
        <button type="button" disabled={saving} className="pw-secondary" onClick={onClose}>Отмена</button>
      </div>
      {product?.has_custom_markup && <button type="button" disabled={saving} className="text-sm font-semibold text-teal-700" onClick={() => save(true)}>Использовать общую наценку</button>}
    </form>
  );
}

function Catalog({ products, profile, add, lines, onNavigate, onSaved, reload, focusProductId }) {
  const [search, setSearch] = useState('');
  const [inStock, setInStock] = useState(false);
  const [editor, setEditor] = useState(null);
  const [bulk,setBulk]=useState(false);
  const [selectedIds,setSelectedIds]=useState([]);
  const [bulkBusy,setBulkBusy]=useState(false);
  const focusRow = useRef(null);
  const lastFocus = useRef(null);
  const query = search.trim().toLocaleLowerCase('ru-RU');
  const matching = products.filter(p => (!inStock || p.stock > 0) && [p.article, p.name, p.manufacturer].join(' ').toLocaleLowerCase('ru-RU').includes(query));
  useEffect(() => {
    if (!focusProductId) return;
    lastFocus.current = null;
    setSearch('');
    setInStock(false);
  }, [focusProductId]);
  const found = matching.some(p => p.id === focusProductId);
  useEffect(() => {
    if (found && focusRow.current && lastFocus.current !== focusProductId) {
      lastFocus.current = focusProductId;
      focusRow.current.focus({ preventScroll: true });
      focusRow.current.scrollIntoView?.({ block: 'nearest' });
    }
  }, [found, focusProductId]);
  const allMatching=matching.length>0 && matching.every(p=>selectedIds.includes(p.id));
  function select(ids,enabled) {
    if (bulkBusy) return;
    setSelectedIds(previous=>enabled ? [...new Set([...previous,...ids])] : previous.filter(id=>!ids.includes(id)));
  }
  async function bulkApplied(ids) {
    ids.forEach(onSaved);
    setBulk(false);setSelectedIds([]);
    toast.success('Наценка применена к артикулам: '+ids.length);
    await reload();
  }
  return (
    <div className="space-y-4" data-testid="partner-catalog">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-w-[200px] flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
          <Search size={17} aria-hidden="true" className="text-slate-400"/><input aria-label="Поиск по каталогу" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Артикул, название или производитель" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
        </label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={inStock} onChange={e => setInStock(e.target.checked)} className="accent-teal-700"/>В наличии</label>
        <button type="button" className="pw-secondary" disabled={bulkBusy} aria-pressed={bulk} data-testid="partner-bulk-open" onClick={()=>{setEditor(null);setBulk(!bulk);setSelectedIds([]);}}><SlidersHorizontal size={15}/>Массовая наценка</button>
        <button type="button" className="pw-secondary" disabled={bulk} onClick={() => setEditor({ key:'all' })}><SlidersHorizontal size={15}/>Общая наценка</button>
        {lines.length > 0 && <button type="button" className="pw-button" onClick={() => onNavigate('draft')}><ShoppingCart size={16}/>Черновик · {lines.reduce((s,l) => s + l.quantity, 0)} шт.</button>}
      </div>
      {bulk && <PartnerBulkMarkup selected={selectedIds} onBusy={setBulkBusy} onClose={()=>{setBulk(false);setSelectedIds([]);}} onApplied={bulkApplied}/>}
      {editor && <MarkupEditor key={editor.key} product={editor.product} profile={profile} onSaved={onSaved} reload={reload} onClose={() => setEditor(null)} />}
      <div className="pw-card overflow-hidden">
        {matching.length === 0 ? <p className="p-6 text-sm text-slate-500">{products.length ? 'По этому запросу товаров нет.' : 'Пока нет товаров для продажи.'}</p> :
          <div className="pw-table-wrap overflow-x-auto"><table className="pw-table w-full text-sm">
            <thead><tr className="text-left">{bulk && <th><input type="checkbox" disabled={bulkBusy || (!allMatching && new Set([...selectedIds,...matching.map(p=>p.id)]).size>200)} aria-label="Выбрать все найденные артикулы" checked={allMatching} onChange={e=>select(matching.map(p=>p.id),e.target.checked)}/></th>}<th>Товар</th><th>Остаток</th><th>Базовая цена</th><th>Цена клиенту</th><th>Мой доход с наценки</th><th><span className="sr-only">Действия</span></th></tr></thead>
            <tbody>{matching.map(p => {
              const count = qtyInDraft(lines, p.id);
              const selected = p.id === focusProductId;
              return <tr key={p.id} ref={selected ? focusRow : null} tabIndex={selected ? -1 : undefined} className={selected ? 'scroll-mt-24 bg-teal-50' : undefined}>
                {bulk && <td><input type="checkbox" aria-label={'Выбрать артикул '+p.article} disabled={bulkBusy || (selectedIds.length>=200 && !selectedIds.includes(p.id))} checked={selectedIds.includes(p.id)} onChange={e=>select([p.id],e.target.checked)}/></td>}
                <td><div className="flex min-w-[165px] items-center gap-2.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 text-slate-400">
                    {p.image_url ? <img src={p.image_url} alt="" className="h-full w-full object-cover"/> : <Package size={18}/>}
                  </div>
                  <div><strong className="block leading-snug text-slate-900">{p.name}</strong><span className="text-xs text-slate-500">{[p.article, p.manufacturer].filter(Boolean).join(' · ')}</span></div>
                </div></td>
                <td className="whitespace-nowrap">{p.stock > 0 ? p.stock + ' шт.' : 'Нет'}</td>
                <td className="whitespace-nowrap">{rub(p.base_price)}</td>
                <td className="whitespace-nowrap"><b>{rub(p.sale_price)}</b>
                  <button type="button" className="block text-left text-xs font-medium text-teal-700 hover:underline" disabled={bulk} onClick={() => setEditor({ key:p.id, product:p })} aria-label={'Изменить наценку на ' + p.name}>
                    Наценка {rub(p.markup_amount)}
                  </button></td>
                <td className="whitespace-nowrap font-semibold text-teal-700">{rub(p.partner_income)}
                  {p.base_reward > 0 && <span className="block text-xs font-normal text-slate-500">{rewardLabels[p.reward_system]} {rewardText(p.base_reward, p.reward_system)}</span>}</td>
                <td className="text-right"><button type="button" className="pw-secondary whitespace-nowrap" disabled={count >= p.stock} onClick={() => add(p)} aria-label={'Добавить в черновик ' + p.name}>
                  <Plus size={15}/>{count ? count + ' шт.' : 'В заказ'}
                </button></td>
              </tr>;
            })}</tbody>
          </table></div>}
      </div>
    </div>
  );
}

const vehicleName = v => [garageTypeLabel(v.type, true), v.brand, v.model, v.plate || v.vin].filter(Boolean).join(' · ');

function OrderHistory({ orders, onNavigate }) {
  const [active, setActive] = useState(null);
  const [downloading, setDownloading] = useState(null);
  const download = async order => {
    setDownloading(order.id);
    try { await downloadPartnerInvoice(order.id); }
    catch (error) { toast.error(error.message); }
    finally { setDownloading(null); }
  };
  return <div className="pw-card overflow-hidden" data-testid="partner-orders">
    {!orders.length ? <div className="space-y-3 p-6"><p className="text-sm text-slate-500">У партнёра пока нет заказов.</p><button className="pw-secondary" type="button" onClick={() => onNavigate('catalog')}>Открыть каталог <ArrowRight size={15}/></button></div> :
      <ul className="divide-y divide-slate-100">{orders.map(o => <li key={o.id} className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left font-semibold" aria-expanded={active === o.id} onClick={() => setActive(active === o.id ? null : o.id)}>
            <ChevronDown size={16} className={active === o.id ? 'rotate-180' : ''}/>Заказ {o.order_number || o.id}
          </button>
          {o.status && <span className="rounded-lg bg-slate-100 px-2 py-1 text-xs text-slate-600">{returnStatus[o.status] || orderStatusLabel(o.status)}</span>}
          <span className="text-sm text-slate-500">{o.created_at && new Date(o.created_at).toLocaleDateString('ru-RU')}</span>
          <strong>{rub(o.total)}</strong>
          <Link to={'/partner?tab=earnings&order='+encodeURIComponent(o.id)} className="pw-link">Выписка</Link>
          <button type="button" className="pw-secondary" disabled={downloading !== null} onClick={() => download(o)}><FileDown size={15}/>Скачать накладную</button>
        </div>
        {active === o.id && <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-sm">
          <p className="text-slate-500">{o.client_name || o.client?.name || 'Покупка для себя'}</p>
          {(o.items || []).map((l, i) => <div key={l.line_id || i} className="flex flex-wrap justify-between gap-x-3"><span>{l.name} · {l.article} · {l.quantity} шт.</span><strong>{rub(l.total)}</strong></div>)}
        </div>}
      </li>)}</ul>}
  </div>;
}

function DraftSummary({ quote, busy, calculate, submit, allowQuote }) {
  return <aside className="pw-card h-fit space-y-4 p-5 lg:sticky lg:top-20" aria-live="polite">
    <h2 className="text-lg font-bold">Расчёт заказа</h2>
    {quote && <dl className="space-y-2 text-sm">
      <div className="flex justify-between gap-3"><dt>Товары</dt><dd>{rub(quote.gross_total)}</dd></div>
      {quote.promo_discount > 0 && <div className="flex justify-between gap-3"><dt>Скидка по промокоду</dt><dd>−{rub(quote.promo_discount)}</dd></div>}
      {quote.delivery_method === 'delivery' && <div className="flex justify-between gap-3"><dt>Доставка</dt><dd>{rub(quote.delivery_cost)}</dd></div>}
      <div className="flex justify-between gap-3 border-t border-slate-200 pt-3 font-bold"><dt>К оплате</dt><dd>{rub(quote.total)}</dd></div>
      <div className="flex justify-between gap-3"><dt>Базовая сумма</dt><dd>{rub(quote.base_total)}</dd></div>
      <div className="flex justify-between gap-3"><dt>Наценка после скидки</dt><dd>{rub(quote.markup_total)}</dd></div>
      <div className="flex justify-between gap-3 font-semibold text-teal-700"><dt>Ваш доход с наценки</dt><dd>{rub(quote.partner_income)}</dd></div>
      {quote.reward_system && <div className="flex justify-between gap-3"><dt>{rewardLabels[quote.reward_system] || 'По программе лояльности'}</dt><dd>{rewardText(quote.base_reward, quote.reward_system)}</dd></div>}
    </dl>}
    {quote ? <button type="button" className="pw-button w-full justify-center" disabled={busy} onClick={submit}><Check size={16}/>{busy ? 'Оформление…' : 'Оформить заказ'}</button>
      : <button type="button" className="pw-button w-full justify-center" disabled={busy || !allowQuote} onClick={calculate}>{busy ? 'Расчёт…' : 'Рассчитать заказ'}<ArrowRight size={16}/></button>}
  </aside>;
}

function Draft({ lines, products, clients, vehicles, clientId, setClient, update, updateMarkup, saveMarkup, add, remove, fields, setField, quote, busy, calculate, submit, onNavigate }) {
  if (!lines.length) return <div className="pw-card space-y-3 p-6" data-testid="partner-draft-empty"><p>В черновике пока нет товаров.</p><button type="button" className="pw-button" onClick={() => onNavigate('catalog')}>Открыть каталог <ArrowRight size={15}/></button></div>;
  const garage = vehicles.filter(v => (v.client_id || '') === clientId);
  return <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(245px,0.4fr)]" data-testid="partner-draft">
    <div className="min-w-0 space-y-4">
      <div className="pw-card p-4">
        <label className="grid gap-1.5 text-sm font-semibold">Покупатель
          <select value={clientId} className="pw-field" disabled={busy} onChange={e => setClient(e.target.value)}>
            <option value="">Для себя</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      </div>
      <div className="pw-card divide-y divide-slate-100">
        {lines.map(line => {
          const p = products.get(line.product_id);
          if (!p) return <div key={line.key} className="flex items-center justify-between gap-2 p-4"><span>Товар больше недоступен</span><button type="button" className="pw-secondary" disabled={busy} onClick={() => remove(line.key)}>Удалить</button></div>;
          const ordered = qtyInDraft(lines, p.id);
          const max = Math.max(0, p.stock - ordered + line.quantity);
          const unitPreview = line.markup_type
            ? p.base_price + (line.markup_type === 'percent' ? p.base_price * Number(line.markup_value) / 100 : Number(line.markup_value))
            : p.sale_price;
          return <div key={line.key} className="space-y-3 p-4" data-testid={'draft-line-' + p.id}>
            <div className="flex items-start justify-between gap-3"><div><b>{p.name}</b><p className="text-xs text-slate-500">{p.article} · {rub(unitPreview)} за шт.</p></div>
              <button type="button" disabled={busy} className="p-1 text-slate-500 hover:text-rose-700" aria-label={'Удалить ' + p.name} onClick={() => remove(line.key)}><Trash2 size={16}/></button>
            </div>
            <div className="grid gap-3 sm:grid-cols-[100px_minmax(0,1fr)]">
              <label className="grid gap-1 text-xs font-semibold">Количество
                <input type="number" className="pw-field" required min="1" max={max} value={line.quantity || ''} disabled={busy}
                  onChange={e => { const n = Number(e.target.value); if (Number.isSafeInteger(n) && n >= 0) update(line.key, { quantity:n }); }}/>
              </label>
              <label className="grid gap-1 text-xs font-semibold">Автомобиль или прицеп
                <select className="pw-field min-w-0" value={line.vehicle_id} disabled={busy} onChange={e => update(line.key, { vehicle_id:e.target.value })}>
                  <option value="">Без привязки к технике</option>{garage.map(v => <option value={v.id} key={v.id}>{vehicleName(v)}</option>)}
                </select>
              </label>
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer font-medium text-teal-700">Наценка на артикул</summary>
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <label className="grid gap-1 text-xs">Способ расчёта
                  <select className="pw-field" value={line.markup_type} disabled={busy} onChange={e => updateMarkup(p.id, {markup_type:e.target.value, markup_value:line.markup_value || '0'})}>
                    <option value="">Как в каталоге</option><option value="percent">Процент</option><option value="amount">Сумма за штуку</option>
                  </select></label>
                {line.markup_type && <label className="grid gap-1 text-xs">Наценка, {line.markup_type === 'percent' ? '%' : '₽'}
                  <input className="pw-field w-28" type="number" min="0" step="0.01" disabled={busy} value={line.markup_value} onChange={e => updateMarkup(p.id, {markup_value:e.target.value})}/></label>}
                {line.markup_type && <button type="button" className="pw-secondary" disabled={busy || !validMarkup(line)} onClick={() => saveMarkup(line)}><Check size={15}/>Сохранить цену в моём аккаунте</button>}
              </div>
              <p className="mt-2 text-xs text-slate-500">Наценка действует для всех строк этого артикула. Вы можете сохранить её сейчас или при оформлении заказа. Новая цена появится в вашем обычном аккаунте.</p>
            </details>
            {ordered > p.stock && <p className="text-xs font-semibold text-rose-700">Доступно {p.stock} шт. Уменьшите количество.</p>}
            <button type="button" disabled={busy || ordered >= p.stock} className="text-xs font-semibold text-teal-700 disabled:text-slate-400" onClick={() => add(p,true)}>+ Ещё строка для другой машины</button>
          </div>;
        })}
      </div>
      <div className="pw-card grid gap-3 p-4 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">Промокод<input className="pw-field" maxLength={80} disabled={busy} value={fields.promo_code} onChange={e => setField('promo_code',e.target.value)}/></label>
        <label className="grid gap-1 text-sm">Телефон для связи<input type="tel" className="pw-field" maxLength={40} disabled={busy} value={fields.phone} onChange={e => setField('phone',e.target.value)}/></label>
        <label className="grid gap-1 text-sm">Получение<select className="pw-field" disabled={busy} value={fields.delivery_method} onChange={e => setField('delivery_method',e.target.value)}><option value="delivery">Доставка</option><option value="pickup">Самовывоз</option></select></label>
        {fields.delivery_method === 'delivery' && <label className="grid gap-1 text-sm">Адрес доставки<input className="pw-field" maxLength={350} disabled={busy} value={fields.address} onChange={e => setField('address',e.target.value)}/></label>}
        <label className="grid gap-1 text-sm sm:col-span-2">Комментарий к заказу<textarea className="pw-field" maxLength={600} disabled={busy} rows={2} value={fields.note} onChange={e => setField('note',e.target.value)}/></label>
      </div>
      <button type="button" className="pw-secondary" disabled={busy} onClick={() => onNavigate('catalog')}><Plus size={15}/>Добавить товары</button>
    </div>
    <DraftSummary quote={quote} busy={busy} calculate={calculate} submit={submit}
      allowQuote={lines.every(l => products.has(l.product_id) && l.quantity >= 1 && (!l.markup_type || validMarkup(l)) && qtyInDraft(lines,l.product_id) <= products.get(l.product_id).stock)} />
  </div>;
}

const emptyFields = { promo_code: '', phone: '', address: '', note: '', delivery_method:'delivery' };

export function PartnerSales({ view, profile, clients = [], vehicles = [], products = [], orders = [], reload, onNavigate, focusProductId }) {
  const [lines, setLines] = useState([]);
  const [clientId, setClientId] = useState('');
  const [fields, setFields] = useState(emptyFields);
  const [confirmedPrice, setConfirmedPrice] = useState(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const byId = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);
  const recipient = clients.find(c => c.id === clientId);
  const body = {
    ...(clientId ? {client_id:clientId} : {}), ...fields, address:fields.delivery_method === 'delivery' ? fields.address : '', promo_code:fields.promo_code.trim(),
    items:lines.map(line => ({ product_id:line.product_id, quantity:line.quantity, ...(line.vehicle_id ? {vehicle_id:line.vehicle_id} : {}),
      ...(line.markup_type ? {markup_type:line.markup_type, markup_value:Number(line.markup_value)} : {}) })),
  };
  const currentPrices = lines.map(line => {
    const p = byId.get(line.product_id);
    return [p?.stock, p?.base_price, p?.sale_price, p?.partner_income, p?.base_reward, p?.reward_system, p?.markup_rule?.type, p?.markup_rule?.value];
  });
  const signature = JSON.stringify([body, currentPrices, profile?.status]);
  const quote = confirmedPrice?.signature === signature ? confirmedPrice.quote : null;
  const add = (p, separate = false) => {
    setLines(prev => {
      if (qtyInDraft(prev, p.id) >= p.stock) return prev;
      const row = !separate && prev.find(l => l.product_id === p.id && !l.vehicle_id);
      if (row) return prev.map(l => l.key === row.key ? { ...l, quantity:l.quantity + 1 } : l);
      return [...prev, newLine(p.id, prev.find(l => l.product_id === p.id))];
    });
  };
  const setClient = id => {
    setClientId(id);
    setLines(prev => prev.map(l => ({ ...l, vehicle_id:'' })));
    const next = clients.find(c => c.id === id);
    setFields(prev => ({ ...prev, address:next?.address || '', phone:next?.phone || '' }));
    setConfirmedPrice(null);
  };
  const update = (key, patch) => setLines(prev => prev.map(l => l.key === key ? { ...l, ...patch } : l));
  const updateMarkup = (productId, patch) => {
    setConfirmedPrice(null);
    setLines(prev => prev.map(l => l.product_id === productId ? { ...l, ...patch } : l));
  };
  const catalogPriceSaved = productId => {
    if (productId) updateMarkup(productId, { markup_type:'', markup_value:'' });
    else setConfirmedPrice(null);
  };
  const saveMarkup = async line => {
    if (lock.current || !validMarkup(line)) return;
    lock.current = true;
    setBusy(true);
    setConfirmedPrice(null);
    try {
      await partnerRequest('pricing', { method:'PUT', body:{ product_id:line.product_id, type:line.markup_type, value:Number(line.markup_value) } });
      const refreshed = await reload();
      if (refreshed !== false) updateMarkup(line.product_id, { markup_type:'', markup_value:'' });
      toast.success('Цена сохранена в вашем обычном аккаунте');
    } catch (e) { toast.error(e.message); }
    finally { lock.current = false; setBusy(false); }
  };
  const remove = key => setLines(prev => prev.filter(l => l.key !== key));
  const setField = (key, value) => setFields(prev => ({ ...prev, [key]:value }));
  const perform = async place => {
    if (lock.current || (place && !quote)) return;
    if (clientId && !recipient) { toast.error('Выберите действующего клиента'); return; }
    lock.current = true;
    setBusy(true);
    try {
      if (!place) {
        const data = await partnerRequest('quote', { method:'POST', body });
        setConfirmedPrice({ signature, quote:data, requestId:crypto.randomUUID() });
        return;
      }
      await partnerRequest('orders', { method:'POST', body:{ ...body, expected_total:quote.total, quote_token:quote.quote_token, request_id:confirmedPrice.requestId } });
      setLines([]);
      setConfirmedPrice(null);
      setFields(emptyFields);
      setClientId('');
      toast.success('Заказ оформлен');
      onNavigate('orders');
      await reload();
    } catch (e) {
      if (place && e.status === 409) setConfirmedPrice(null);
      toast.error(e.message);
    } finally { lock.current = false; setBusy(false); }
  };
  if (view === 'catalog') return <Catalog {...{products,profile,lines,add,onNavigate,reload,focusProductId}} onSaved={catalogPriceSaved} />;
  if (view === 'draft') return <Draft products={byId} {...{lines,clients,vehicles,clientId,setClient,update,updateMarkup,saveMarkup,add,remove,fields,setField,quote,busy,onNavigate}} calculate={() => perform(false)} submit={() => perform(true)}/>;
  if (view === 'orders') return <OrderHistory orders={orders} onNavigate={onNavigate} />;
  return null;
}

export default PartnerSales;
