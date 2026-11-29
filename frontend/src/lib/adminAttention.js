import axios from 'axios';

const base = (process.env.REACT_APP_BACKEND_URL || '') + '/api/admin/';
const enc = encodeURIComponent;
const dateValue = value => value && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;

const queues = [
  { key:'orders', path:'orders', action:'Открыть заказ' },
  { key:'chats', path:'workspace/waiting-chats', feature:'chat', action:'Ответить' },
  { key:'returns', path:'returns', feature:'returns', label:'Заявка на возврат', action:'Рассмотреть возврат', to:'/admin/orders?sub=returns#attention-returns-' },
  { key:'price_requests', path:'discount-requests', feature:'price_requests', label:'Запрос цены', action:'Уточнить цену', to:'/admin/communications?sub=discounts&kind=prices&request=' },
  { key:'product_requests', path:'product-requests', feature:'product_requests', label:'Товар под заказ', action:'Открыть запрос', to:'/admin/communications?sub=requests&request=' },
  { key:'cart_discounts', path:'cart-discount-requests', feature:'cart_discounts', label:'Скидка на корзину', action:'Рассмотреть', to:'/admin/communications?sub=discounts&kind=cart#attention-cart-discounts-' },
  { key:'credit_requests', path:'credit-requests', feature:'credit', label:'Запрос отсрочки', action:'Рассмотреть', to:'/admin/crm?sub=credit&view=requests#attention-credit-' },
  { key:'conditions_requests', path:'conditions-requests', feature:'managers', label:'Смена условий', action:'Проверить условия', to:'/admin/crm?sub=conditions#attention-conditions-' },
  { key:'cashback_withdrawals', path:'rewards/withdrawals', feature:'rewards', field:'withdrawals', label:'Вывод кэшбэка', action:'Проверить заявку', to:'/admin/crm?sub=rewards#attention-withdrawal-' },
  { key:'prize_redemptions', path:'prize-redemptions', feature:'rewards', field:'redemptions', label:'Заявка на приз', action:'Проверить заявку', to:'/admin/crm?sub=rewards#attention-prize-' },
  { key:'low_stock', path:'warehouse/stock', field:'items', action:'Проверить остаток' },
];
export const queueLabels = {orders:'Заказы',chats:'Чаты',returns:'Возвраты',price_requests:'Запросы цены',product_requests:'Товар под заказ',
  cart_discounts:'Скидки на корзину',credit_requests:'Отсрочка',conditions_requests:'Условия',cashback_withdrawals:'Вывод кэшбэка',
  prize_redemptions:'Призы',low_stock:'Малый остаток'};

function queueRecord(queue, row, clients, managers, now) {
  if (!row?.id) return;
  const {key,action} = queue;
  const client = clients.get(row.user_id || row.customer_id);
  const managerId = row.assignee_id || row.manager_id || client?.manager_id;
  const assignee = row.assignee_name || row.manager_name || managers.get(managerId)?.name || null;
  const person = row.user_name || row.full_name || row.customer_name || client?.name || row.user_email || row.customer_email;
  const record = {key,id:row.id, action, assignee, subject:person, since:dateValue(row.created_at), title:queue.label, priority:1};
  if (key === 'orders') {
    if (['cancelled','completed'].includes(row.status)) return;
    const deadline = row.promised_delivery_at || row.expected_delivery_at || row.delivery_deadline || row.scheduled_delivery_at || row.delivery_date || row.scheduled_delivery_date;
    const promised = row.delivery_method === 'pickup' ? null : dateValue(/^\d{4}-\d{2}-\d{2}$/.test(deadline) ? deadline+'T23:59:59.999+03:00' : deadline);
    const late = promised !== null && promised < now;
    if (row.status !== 'pending' && !late) return;
    return {...record, title:(late ? 'Задержана отгрузка № ' : 'Заказ № ') + (row.order_number || row.id),
      summary: late ? 'Прошёл согласованный срок отгрузки' :
        row.card_status === 'awaiting_requisites' ? 'Клиент ожидает реквизиты' : 'Ожидает обработки',
      since:late ? promised : record.since, priority:late ? 0 : 1,
      action:row.card_status === 'awaiting_requisites' ? 'Открыть оплату' : action,
      to:'/admin/orders?sub='+(row.card_status === 'awaiting_requisites' ? 'payments' : 'orders')+'&orderId='+enc(row.id)};
  }
  if (key === 'chats') {
    if (!row.waiting_since && (row.last_sender_type === 'admin' || !row.unread_count)) return;
    return {...record, title:'Чат без ответа', summary:row.last_message || row.last_text,
      since:dateValue(row.waiting_since || row.updated_at || row.created_at), to:'/admin/communications?sub=chats&chat='+enc(row.id)};
  }
  if (key === 'low_stock') {
    if (!row.is_low) return;
    return {...record, title:row.name, subject:row.article, summary:'Доступно '+(row.available ?? row.stock)+' шт. · порог '+row.threshold+' шт.',
      to:'/admin/warehouse?sub=stock&low=1&search='+enc(row.article || row.name)};
  }
  if (!['pending','new','requested'].includes(row.status) && !(key === 'product_requests' && row.status==='processing')) return;
  return {...record, summary:row.product_name || row.prize_name || row.comment || (row.order_id ? 'Заказ № '+row.order_id : ''),
    to:queue.to+enc(row.id)};
}

export async function getAttention(isEnabled) {
  const active = queues.filter(q => !q.feature || isEnabled(q.feature));
  const paths = [...active.map(q => q.path), 'users','staff'];
  const responses = await Promise.allSettled(paths.map(path => axios.get(base + path).then(r => r.data)));
  const values = new Map(paths.map((p,i) => [p,responses[i].status==='fulfilled' ? responses[i].value : null]));
  const index = path => new Map((values.get(path)||[]).map(row => [row.id,row]));
  const clients = index('users'), managers = index('staff'), now = Date.now();
  const rows = active.flatMap(q => {
    const data = values.get(q.path);
    const list = q.field ? data?.[q.field] : data;
    return Array.isArray(list) ? list.map(row => queueRecord(q,row,clients,managers,now)).filter(Boolean) : [];
  }).sort((a,b) => a.priority-b.priority || (a.since ?? Infinity)-(b.since ?? Infinity) || String(a.id).localeCompare(String(b.id),'ru'));
  if (active.every(q => values.get(q.path) === null)) throw Error('queue');
  return {rows, partial:responses.some(r => r.status==='rejected')};
}

export function waitingTime(since, now = Date.now()) {
  if (!since) return 'Время не указано';
  const minutes = Math.max(0, Math.floor((now-since)/60000));
  if (minutes < 1) return 'Только что';
  if (minutes < 60) return minutes+' мин';
  if (minutes < 1440) return Math.floor(minutes/60)+' ч '+minutes%60+' мин';
  return Math.floor(minutes/1440)+' дн. '+Math.floor(minutes%1440/60)+' ч';
}
