// Older notifications often include only a section link. Resolve those using the event type.
const destinations = {
  registration: '/admin/crm?sub=clients',
  chat: '/admin/communications?sub=chats',
  product_request: '/admin/communications?sub=requests',
  discount_request: '/admin/communications?sub=discounts',
  cart_discount_request: '/admin/communications?sub=discounts&kind=cart',
  return_request: '/admin/orders?sub=returns',
  conditions_request: '/admin/crm?sub=conditions',
  deferral: '/admin/crm?sub=credit',
  credit_request: '/admin/crm?sub=credit',
  balance_topup: '/admin/crm?sub=balance',
  prize_request: '/admin/crm?sub=rewards',
  cashback_withdrawal: '/admin/crm?sub=rewards',
  ozon_certificate: '/admin/crm?sub=rewards',
  low_stock: '/admin/warehouse?sub=stock&low=1',
  new_order: '/admin/orders?sub=orders',
  order_accepted: '/admin/orders?sub=orders',
  order_cancelled: '/admin/orders?sub=orders',
  card_payment: '/admin/orders?sub=payments',
};

const genericLinks = new Set([
  '/admin', '/admin/chats', '/admin/credit', '/admin/orders', '/admin/returns',
  '/admin/staff', '/admin/users', '/admin?tab=warehouse',
]);

export function adminNotificationDestination(notification) {
  if (notification.link && !genericLinks.has(notification.link)) return notification.link;
  const target = destinations[notification.type];
  if (!target) return notification.link;
  if (target.startsWith('/admin/orders?') && notification.type !== 'return_request') {
    const orderId = notification.order_id || notification.message?.match(/#([\da-f]{8})\b/i)?.[1];
    if (orderId) return target + '&orderId=' + encodeURIComponent(orderId);
  }
  if (notification.type === 'chat' && notification.chat_id) return target + '&chat=' + encodeURIComponent(notification.chat_id);
  if (['product_request', 'discount_request'].includes(notification.type) && notification.request_id) {
    return target + '&request=' + encodeURIComponent(notification.request_id);
  }
  return target;
}
