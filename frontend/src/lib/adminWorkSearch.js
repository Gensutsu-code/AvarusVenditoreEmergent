import axios from 'axios';
import { nativeSiteFetch } from './siteNetwork';

const api = (process.env.REACT_APP_BACKEND_URL || '') + '/api/admin';
const code = encodeURIComponent;
export async function searchAdminObjects(raw, signal) {
  const query = raw.trim();
  if (query.length < 2) return { items: [], partial: false };
  const get = (path, params) => axios.get(api + '/' + path, { params, signal }).then(r => r.data);
  const clients = get('workspace/clients', {q: query}).then(rows => rows.map(r => ({
    group: 'Клиенты', id: r.id, label: r.name || r.email, detail: r.phone || r.email,
    to: '/admin/crm?sub=clients&focus=client&client=' + code(r.id),
  })));
  const orders = get('orders', { search: query.replace(/^№\s*/, ''), page: 1, page_size: 12 }).then(({items}) =>
    (items || []).filter(o => [o.id, o.order_number].some(s => String(s || '').toLowerCase().includes(query.replace(/^№\s*/, '').toLowerCase())))
      .slice(0,6).map(o => ({ group: 'Заказы', id: o.id, label: 'Заказ № ' + (o.order_number || o.id),
        detail: o.full_name || o.customer_name, to: '/admin/orders?sub=orders&orderId=' + code(o.id) })));
  const products = get('products', { search: query, page: 1, page_size: 6 }).then(({items}) => (items || []).map(p => ({
    group: 'Товары', id: p.id, label: p.article + ' · ' + p.name, detail: p.manufacturer,
    to: '/admin?sub=catalog&view=bulk&product=' + code(p.id) + '&article=' + code(p.article || ''),
  })));
  const vehicles = query.length >= 3 && /^[a-z0-9]+$/i.test(query) ?
    nativeSiteFetch('/api/admin/workspace/vehicles?q=' + code(query), {credentials:'same-origin',cache:'no-store', signal})
      .then(async r => { if (!r.ok) throw Error('vehicles'); return r.json(); })
      .then(rows => rows.map(v => ({ group: 'Техника', id: v.id, label: v.name, detail: [v.vin, v.contact_name || v.account_name].filter(Boolean).join(' · '),
        to: '/admin/crm?sub=clients&focus=client&vehicle='+code(v.id)+(v.account_id ? '&client='+code(v.account_id) : '') }))) : [];
  const responses = await Promise.allSettled([orders, products, clients, vehicles]);
  return { items: responses.flatMap(r => r.status === 'fulfilled' ? r.value : []), partial: responses.some(r => r.status === 'rejected') };
}
