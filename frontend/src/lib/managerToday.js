const businessDate = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Moscow',
});
const activeStatuses = {
  pending: 'Новый', processing: 'В работе', partially_fulfilled: 'Частично выполнен', shipped: 'Отправлен',
};

export function managerDay(now = new Date()) {
  return businessDate.format(now);
}

export function dueTasks(rows, today = managerDay()) {
  return rows.filter(task => !task.done && task.due_date && task.due_date <= today)
    .sort((a,b) => a.due_date.localeCompare(b.due_date) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
}

function timestamp(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : 0;
}

export function unreadChats(rows) {
  return rows.filter(chat => Number(chat.unread) > 0)
    .sort((a,b) => timestamp(b.updated_at) - timestamp(a.updated_at));
}

export function openOrders(rows) {
  return rows.filter(order => Object.hasOwn(activeStatuses, order.status))
    .sort((a,b) => timestamp(b.created_at) - timestamp(a.created_at));
}

export function orderStatusLabel(status) {
  return activeStatuses[status] || ({ delivered: 'Доставлен', completed: 'Выполнен', cancelled: 'Отменён' })[status] || status;
}
