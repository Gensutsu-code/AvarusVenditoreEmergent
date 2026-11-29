import { Fragment, useState } from 'react';
import { Pencil, Plus, Search, Trash2, Truck, Users } from 'lucide-react';
import { partnerRequest } from '../../lib/partnerApi';
import { garageTypeLabel } from '../../lib/garageTypes';
import { asMoney, shortDate } from './PartnerEarnings';

const emptyClient = { name: '', phone: '', email: '', note: '' };
const emptyVehicle = { client_id: '', type: 'truck', brand: '', model: '', vin: '', plate: '', year: '', note: '' };
const vehicleName = vehicle => [vehicle.brand, vehicle.model].filter(Boolean).join(' ') || garageTypeLabel(vehicle.type);

export default function PartnerContacts({ view, clients, vehicles, orders, reload }) {
  const garage = view === 'vehicles';
  const [expanded, setExpanded] = useState(null);
  const [edit, setEdit] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [query, setQuery] = useState('');
  const [owner, setOwner] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const records = garage ? vehicles : clients;
  const clientName = id => clients.find(c => c.id === id)?.name || (id ? '—' : 'Моя техника');
  const searchable = record => garage
    ? [vehicleName(record), garageTypeLabel(record.type), record.vin, record.plate, clientName(record.client_id)]
    : [record.name, record.phone, record.email];
  const filtered = records.filter(row => (!garage || !owner || (owner === '_self' ? !row.client_id : row.client_id === owner))
    && searchable(row).join(' ').toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru')));
  function start(row = null) {
    setError('');
    setRemoving(null);
    setEdit(garage ? { ...emptyVehicle, client_id: owner === '_self' ? '' : owner, ...row } : { ...emptyClient, ...row });
  }
  const change = (field, value) => setEdit(current => ({ ...current, [field]: value }));
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    const fields = garage ? Object.keys(emptyVehicle) : Object.keys(emptyClient);
    const body = Object.fromEntries(fields.map(key => [key, typeof edit[key] === 'string' ? edit[key].trim() : edit[key]]));
    if (garage) { body.year = body.year ? Number(body.year) : null; body.client_id = body.client_id || null; }
    setBusy(true);
    setError('');
    try {
      await partnerRequest(view + (edit.id ? '/' + encodeURIComponent(edit.id) : ''), { method: edit.id ? 'PUT' : 'POST', body });
      setEdit(null);
      await reload();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function remove() {
    if (busy || !removing) return;
    setBusy(true);
    setError('');
    try {
      await partnerRequest(view + '/' + encodeURIComponent(removing.id), { method: 'DELETE' });
      setRemoving(null);
      await reload();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  function field(key, label, props = {}) {
    return <label className="pw-field" key={key}>{label}
      <input value={edit[key] ?? ''} onChange={e => change(key, e.target.value)} {...props} />
    </label>;
  }
  const Icon = garage ? Truck : Users;
  function purchases(row) {
    return orders.flatMap(order => {
      if (!garage && order.client_id !== row.id) return [];
      return (order.items || []).filter(item => !garage || item.vehicle_id === row.id).map((item, i) => ({
        key: order.id + ':' + i, number: order.order_number || order.number || order.id, date: order.created_at,
        item, vehicle: vehicles.find(v => v.id === item.vehicle_id),
      }));
    }).sort((a,b) => String(b.date).localeCompare(String(a.date)));
  }
  return <div className="pw-stack">
    <div className="pw-tools">
      <label className="pw-search"><Search size={17} /><input aria-label={garage ? 'Поиск по гаражу' : 'Поиск клиентов'} type="search" placeholder={garage ? 'Модель, госномер или VIN' : 'Имя, телефон или почта'} value={query} onChange={e => setQuery(e.target.value)} /></label>
      {garage && <select className="pw-select" aria-label="Фильтр по клиенту" value={owner} onChange={e => setOwner(e.target.value)}><option value="">Все владельцы</option><option value="_self">Моя техника</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
      <button type="button" className="pw-button" onClick={() => start()}><Plus size={16}/>{garage ? 'Добавить технику' : 'Добавить клиента'}</button>
    </div>
    {edit && <form onSubmit={save} className="pw-card pw-stack">
      <h2>{edit.id ? 'Редактирование' : garage ? 'Новая техника' : 'Новый клиент'}</h2>
      <div className="pw-form-grid">
        {garage ? <>
          <label className="pw-field">Владелец<select value={edit.client_id || ''} onChange={e => change('client_id', e.target.value)}><option value="">Моя техника</option>{clients.map(c => <option value={c.id} key={c.id}>{c.name}</option>)}</select></label>
          <label className="pw-field">Тип техники<select value={edit.type} onChange={e => change('type', e.target.value)}>{['truck','trailer','car'].map(v => <option value={v} key={v}>{garageTypeLabel(v)}</option>)}</select></label>
          {field('brand','Марка',{required:true,maxLength:90})}{field('model','Модель',{required:true,maxLength:100})}
          {field('plate','Госномер',{maxLength:24})}{field('vin','VIN',{maxLength:32})}
          {field('year','Год выпуска',{type:'number',min:1900,max:new Date().getFullYear()+2})}
        </> : <>
          {field('name','Имя или компания',{required:true,maxLength:160})}
          {field('phone','Телефон',{type:'tel',maxLength:36})}{field('email','Электронная почта',{type:'email',maxLength:160})}
        </>}
        {field('note','Заметка',{maxLength:1000})}
      </div>
      <div className="pw-actions"><button disabled={busy} className="pw-button">Сохранить</button><button type="button" className="pw-secondary" disabled={busy} onClick={() => { setEdit(null); setError(''); }}>Отмена</button></div>
    </form>}
    {error && <p className="pw-error" role="alert">{error}</p>}
    {removing && <div className="pw-card pw-confirm" role="alert">
      <span>Удалить {garage ? vehicleName(removing) : removing.name}?</span>
      <div className="pw-actions"><button type="button" className="pw-danger" disabled={busy} onClick={remove}>Удалить</button><button type="button" className="pw-secondary" disabled={busy} onClick={() => setRemoving(null)}>Отмена</button></div>
    </div>}
    <div className="pw-card pw-listcard">
      {filtered.length ? <div className="pw-table-wrap"><table className="pw-table">
        <thead><tr>{(garage ? ['Техника','Владелец','VIN / госномер','Покупки'] : ['Клиент','Контакты','Техника','Покупки']).map(label => <th key={label}>{label}</th>)}<th aria-label="Действия" /></tr></thead>
        <tbody>{filtered.map(row => <Fragment key={row.id}><tr>
          <td><strong>{garage ? vehicleName(row) : row.name}</strong>{garage && <small>{garageTypeLabel(row.type)} {row.year}</small>}</td>
          <td>{garage ? clientName(row.client_id) : <>{row.phone || '—'}<small>{row.email || ''}</small></>}</td>
          <td>{garage ? <>{row.vin || '—'}<small>{row.plate || ''}</small></> : vehicles.filter(v => v.client_id === row.id).length}</td>
          <td><button type="button" className="pw-link" aria-expanded={expanded === row.id} onClick={() => setExpanded(expanded === row.id ? null : row.id)}>История покупок</button></td>
          <td><div className="pw-row-actions"><button type="button" className="pw-icon" aria-label={'Редактировать ' + (garage ? vehicleName(row) : row.name)} onClick={() => start(row)}><Pencil size={16}/></button><button type="button" aria-label={'Удалить ' + (garage ? vehicleName(row) : row.name)} className="pw-icon" onClick={() => { setEdit(null); setError(''); setRemoving(row); }}><Trash2 size={16}/></button></div></td>
        </tr>
          {expanded === row.id && <tr><td colSpan={5}>
            {purchases(row).length ? <ul className="pw-history">{purchases(row).map(({key,number,date,item,vehicle}) => <li key={key}>
              <div><strong>{item.name || item.article}</strong><small>{[item.article, vehicle && vehicleName(vehicle), shortDate(date), 'Заказ ' + number].filter(Boolean).join(' · ')}</small></div>
              <span>{item.quantity} шт. · {asMoney(item.total ?? item.line_total ?? item.sale_price * item.quantity)}</span>
            </li>)}</ul> : <p className="pw-muted">Покупок пока нет.</p>}
          </td></tr>}
        </Fragment>)}</tbody>
      </table></div> : <div className="pw-empty"><Icon size={27}/><strong>{query || owner ? 'Совпадений нет' : garage ? 'Гараж пока пуст' : 'Клиентов пока нет'}</strong><p>{query || owner ? 'Попробуйте изменить фильтр или запрос.' : garage ? 'Добавьте автомобиль или прицеп клиента, чтобы привязывать к нему купленные детали.' : 'Добавьте покупателя, чтобы собрать для него заказ и вести историю техники.'}</p></div>}
    </div>
  </div>;
}
