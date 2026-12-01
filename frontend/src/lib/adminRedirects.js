// Preserve links from existing notifications, bookmarks and older versions of the admin interface.
const oldPages = {
  '/admin/profile': '/admin?sub=profile', '/admin/products': '/admin?sub=catalog&view=bulk',
  '/admin/chats': '/admin/communications?sub=chats', '/admin/carts': '/admin/crm?sub=carts',
  '/admin/returns': '/admin/orders?sub=returns', '/admin/staff': '/admin?sub=staff',
  '/admin/notifications': '/admin/communications?sub=notifications', '/admin/credit': '/admin/crm?sub=credit',
};
const oldTabs = {
  overview: '/admin?sub=attention', stats: '/admin?sub=overview&view=sales', orders: '/admin/orders',
  chat: '/admin/communications?sub=chats', users: '/admin/crm', crm: '/admin/crm',
  products: '/admin?sub=catalog', warehouse: '/admin/warehouse', bonus: '/admin?sub=loyalty',
  payments: '/admin?sub=payments', discounts: '/admin?sub=payments', promotions: '/admin?sub=discounts',
  logs: '/admin?sub=system&view=logs', notifications: '/admin/communications?sub=mail',
  telegram: '/admin/communications?sub=channels', promo: '/admin?sub=content&view=promo',
  terms: '/admin?sub=content&view=terms', partners: '/admin?sub=content&view=partners', news: '/admin?sub=content&view=news',
};
const settings = {
  import: '/admin?sub=catalog&view=import', delivery: '/admin?sub=delivery', conditions: '/admin/crm?sub=conditions',
  maintenance: '/admin?sub=system', footer: '/admin?sub=content&view=footer', invoice: '/admin?sub=payments&view=invoice',
  partners: oldTabs.partners, terms: oldTabs.terms, notifications: '/admin/communications?sub=channels',
  telegram: '/admin/communications?sub=channels', parts_finder: '/admin?sub=finder',
};
// Direct URLs from the fourteen-tab control panel.
const oldControlSections = {
  attention: ['overview'], discounts: ['catalog', 'discounts'], finder: ['catalog', 'finder'],
  finance: ['terms', 'finance'], payments: ['terms', 'payments'], delivery: ['terms', 'delivery'],
  returns: ['terms', 'returns'], staff: ['administration', 'staff'],
  system: ['administration', 'maintenance'],
};

export function legacyAdminDestination(location) {
  const path = location.pathname.replace(/\/$/, '');
  const params = new URLSearchParams(location.search);
  let target = oldPages[path];
  if (!target && path === '/admin' && params.has('tab')) {
    const tab = params.get('tab');
    const sub = params.get('sub');
    if (tab === 'settings') target = settings[sub] || settings.telegram;
    else if (tab === 'marketing') target = sub === 'newsletters' ? oldTabs.notifications : oldTabs[sub] || oldTabs.promo;
    else target = oldTabs[tab] || '/admin';
  }
  if (!target && path === '/admin' && params.get('sub') === 'terms' && params.get('view') === 'loyalty') {
    params.set('sub', 'loyalty');
    params.set('view', params.get('detail') || 'programs');
    params.delete('detail');
    return { pathname: path, search: params.toString(), hash: location.hash };
  }
  if (!target && path === '/admin') {
    const sub = params.get('sub');
    if (Object.hasOwn(oldControlSections, sub)) {
      const [group, defaultView] = oldControlSections[sub];
      const oldView = params.get('view');
      const view = sub === 'system' && oldView === 'logs' ? 'logs' : defaultView;
      params.set('sub', group);
      if (view) params.set('view', view);
      else params.delete('view');
      if (oldView && ['payments', 'delivery'].includes(sub)) params.set('detail', oldView);
      return { pathname: path, search: params.toString(), hash: location.hash };
    }
  }
  if (!target) return null;
  const [pathname, search] = target.split('?');
  const query = new URLSearchParams(search);
  for (const [key,value] of params) {
    if (!['tab','sub'].includes(key) && !query.has(key)) query.append(key,value);
  }
  return { pathname, search: query.toString(), hash: location.hash };
}
