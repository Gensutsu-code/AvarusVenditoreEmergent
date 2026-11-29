import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, MessageSquare, RefreshCw, Search } from 'lucide-react';
import { partnerRequest } from '../../lib/partnerApi';
import { asMoney, shortDate } from './PartnerEarnings';

export function PartnerFinder({ clients, vehicles, onProduct }) {
  const [query,setQuery] = useState('');
  const [vehicleId,setVehicleId] = useState('');
  const [vin,setVin] = useState('');
  const [result,setResult] = useState(null);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const selected = vehicles.find(v => v.id === vehicleId);
  async function run(e) {
    e.preventDefault();
    if (busy || !query.trim()) return;
    setBusy(true); setError(''); setResult(null);
    try {
      const response = await partnerRequest('finder',{method:'POST',body:{
        query:query.trim(),...(vin.trim() ? {vin:vin.trim()} : {}),
        ...(selected ? {vehicle_id:selected.id,brand:selected.brand || '',model:selected.model || ''} : {}),
      }});
      setResult(response);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return <div className="pw-stack">
    <form onSubmit={run} className="pw-card pw-stack"><h2><Search size={19}/>Подбор детали</h2>
      <label className="pw-field">Артикул или описание<textarea rows={3} required maxLength={1200} value={query} onChange={e => setQuery(e.target.value)} placeholder="Например, масляный фильтр на DAF XF 105"/></label>
      <div className="pw-form-grid"><label className="pw-field">Техника клиента<select value={vehicleId} onChange={e => {const v=vehicles.find(row => row.id === e.target.value); setVehicleId(e.target.value); setVin(v?.vin || '');}}>
        <option value="">Без привязки</option>{vehicles.map(v => <option value={v.id} key={v.id}>{clients.find(c => c.id === v.client_id)?.name} · {[v.brand,v.model,v.plate].filter(Boolean).join(' ')}</option>)}
      </select></label>
      <label className="pw-field">VIN<input maxLength={32} value={vin} onChange={e => setVin(e.target.value)} placeholder="При наличии"/></label></div>
      <div><button className="pw-button" disabled={busy || !query.trim()}>{busy ? 'Идёт поиск…' : 'Найти детали'}</button></div>
    </form>
    {error && <p className="pw-error" role="alert">{error}</p>}
    {result && <section className="pw-card pw-listcard"><h2>Найдено позиций · {result.count ?? result.results?.length ?? 0}</h2>
      {result.note && <p className="pw-quiet">{result.note}</p>}
      {!!result.results?.length && <div className="pw-table-wrap"><table className="pw-table"><thead><tr><th>Деталь</th><th>Артикул</th><th>Цена клиенту</th><th/></tr></thead><tbody>{result.results.map(p => <tr key={p.id}><td><strong>{p.name}</strong><small>{p.manufacturer}</small></td><td>{p.article}</td><td>{asMoney(p.sale_price)}</td><td><button type="button" className="pw-link" onClick={() => onProduct(p.id)}>В каталог <ArrowUpRight size={15}/></button></td></tr>)}</tbody></table></div>}
    </section>}
  </div>;
}

export function PartnerSupport() {
  const [data,setData] = useState(null);
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const [refresh,setRefresh] = useState(0);
  const [error,setError] = useState('');
  const list = useRef(null);
  useEffect(() => {
    let current = true;
    let loading = false;
    const fetchThread = async () => {
      if (loading) return;
      loading = true;
      try { const result = await partnerRequest('support'); if (current) {setData(result); setError('');} }
      catch (err) { if (current) setError(err.message); }
      finally { loading = false; }
    };
    fetchThread(); const timer = setInterval(fetchThread,15000);
    return () => { current = false; clearInterval(timer); };
  },[refresh]);
  const lastMessage = data?.messages?.at(-1)?.id;
  useEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight; },[lastMessage]);
  async function send(e) {
    e.preventDefault();
    if (busy || !message.trim()) return;
    setBusy(true); setError('');
    try { await partnerRequest('support',{method:'POST',body:{text:message.trim()}}); setMessage(''); setRefresh(n => n+1); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return <section className="pw-card pw-chat">
    <div className="pw-chat-top"><div className="pw-chat-person"><span className="pw-iconbox"><MessageSquare size={20}/></span><div><h2>{data?.manager?.name || 'Связь с AVOPT'}</h2>{data?.manager?.name && <p className="pw-muted">Администрация магазина</p>}</div></div>
      <button type="button" className="pw-icon" aria-label="Обновить переписку" onClick={() => setRefresh(n=>n+1)}><RefreshCw size={16}/></button>
    </div>
    {error && <p className="pw-error" role="alert">{error}</p>}
    <div className="pw-chat-list" ref={list} aria-live="polite">
      {!data && !error && <p className="pw-muted">Загрузка переписки…</p>}
      {data && !data.manager && <p className="pw-quiet">Чат временно недоступен.</p>}
      {data?.manager && !data.messages?.length && <p className="pw-quiet">Здесь появится переписка с администрацией AVOPT.</p>}
      {(data?.messages || []).map(m => <div key={m.id} className={'pw-bubble ' + (['partner','user','customer','client'].includes(m.sender_type) ? 'pw-bubble-own' : '')}><p>{m.text}</p><small>{shortDate(m.created_at)} · {new Date(m.created_at).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}</small></div>)}
    </div>
    <form onSubmit={send} className="pw-chat-compose"><input aria-label="Текст сообщения" value={message} maxLength={4000} onChange={e => setMessage(e.target.value)} placeholder="Сообщение администрации"/><button className="pw-button" disabled={busy || !message.trim() || !data?.manager}>Отправить</button></form>
  </section>;
}
