import { ClipboardList, Warehouse, Users, MessagesSquare, LayoutGrid, SlidersHorizontal } from 'lucide-react';

function panel(path, label, icon, tabs) {
  const items = tabs.map(([id, name, feature]) => ({ id, label: name, feature, to: path + '?sub=' + id }));
  return { id: path, to: path, label, icon, items };
}

export const ADMIN_GROUPS = [
  panel('/admin/orders', 'Заказы', ClipboardList, [
    ['orders', 'Заказы'], ['payments', 'Оплата заказов'], ['shipments', 'Отгрузки'],
    ['returns', 'Возвраты и гарантия', 'returns'], ['documents', 'Документы'],
  ]),
  panel('/admin/warehouse', 'Склад', Warehouse, [
    ['stock', 'Остатки'], ['receipts', 'Приёмки'], ['moves', 'Перемещения и списания'],
    ['inventory', 'Инвентаризация'], ['history', 'История движений'], ['warehouses', 'Склады и регионы'],
  ]),
  panel('/admin/crm', 'CRM', Users, [
    ['clients', 'Клиенты'], ['conditions', 'Настройки клиентов'], ['carts', 'Корзины клиентов', 'admin_carts'],
    ['credit', 'Отсрочка и долги', 'credit'], ['balance', 'Баланс и пополнения'], ['rewards', 'Вознаграждения клиентов', 'rewards'],
  ]),
  panel('/admin/communications', 'Уведомления и связь', MessagesSquare, [
    ['notifications', 'Уведомления'], ['chats', 'Чаты', 'chat'], ['discounts', 'Запросы цены и скидки'],
    ['requests', 'Товары под заказ', 'product_requests'], ['mail', 'Рассылки'], ['channels', 'Каналы и автоуведомления'],
  ]),
  panel('/admin', 'Панель управления', LayoutGrid, [
    ['overview', 'Обзор'], ['analytics', 'Аналитика'], ['catalog', 'Каталог и цены'],
    ['terms', 'Оплата и условия'], ['content', 'Контент'], ['administration', 'Администрирование'],
  ]),
];
export const ADMIN_PINNED = ADMIN_GROUPS;
export const ADMIN_CONTROL_VIEWS = {
  analytics: [['sales', 'Продажи и товары'], ['clients', 'Клиенты'], ['warehouse', 'Склад и финансы'], ['staff', 'Менеджеры', 'managers'], ['unmet', 'Что искали и не нашли']],
  catalog: [['products', 'Товары и категории'], ['bulk', 'Массовое редактирование'], ['import', 'Импорт прайса'], ['discounts', 'Скидки и промокоды'], ['finder', 'Подбор запчастей']],
  terms: [['payments', 'Способы оплаты и реквизиты'], ['finance', 'Финансовые операции'], ['delivery', 'Доставка'], ['returns', 'Правила возврата', 'returns'], ['loyalty', 'Программы лояльности', 'rewards']],
  content: [['news', 'Новости', 'news'], ['promo', 'Объявление над шапкой'], ['partners', 'Партнёры'], ['footer', 'Подвал сайта'], ['terms', 'Правила сайта']],
  administration: [['staff', 'Менеджеры и сотрудники', 'managers'], ['maintenance', 'Технические работы'], ['logs', 'Журнал действий']],
};

export const ADMIN_SEARCH_EXTRA = [
  { label: 'Функционал сайта', to: '/admin/features', icon: SlidersHorizontal },
  { label: 'Настройки клиентов', to: '/admin/crm?sub=conditions', keywords: 'розница опт доставка отсрочка условия' },
  { label: 'Настройки менеджеров', feature: 'managers', to: '/admin?sub=administration&view=staff', keywords: 'комиссия персонал сотрудники' },
  { label: 'Партнёрский клуб', to: '/admin?sub=terms&view=loyalty&detail=club', keywords: 'закрытый партнёр наценка прибыль кэшбэк баланс вывод доступ условия' },
  { label: 'Промокоды', feature: 'promo_codes', to: '/admin?sub=terms&view=loyalty&detail=promo', keywords: 'скидка купон лояльность' },
  { label: 'Кошельки для пополнения баланса', to: '/admin?sub=terms&view=payments&detail=wallets', keywords: 'ETH BSC Base TRC20' },
  { label: 'Профиль администратора', to: '/admin?sub=profile' },
  ...Object.entries(ADMIN_CONTROL_VIEWS).flatMap(([sub, views]) => views.map(([view, label, feature]) => ({
    label, feature, to: '/admin?sub=' + sub + '&view=' + view, keywords: view === 'import' ? 'CSV импорт товаров' : '',
  }))),
];
export const ATTENTION_ITEMS = [
  ['orders','Новые заказы','/admin/orders?sub=orders&status=pending'],
  ['chats','Чаты без ответа','/admin/communications?sub=chats'],
  ['returns','Заявки на возврат','/admin/orders?sub=returns'],
  ['price_requests','Запросы индивидуальной цены','/admin/communications?sub=discounts'],
  ['product_requests','Запросы товара','/admin/communications?sub=requests'],
  ['cart_discounts','Запросы скидки на корзину','/admin/communications?sub=discounts&kind=cart'],
  ['credit_requests','Заявки на отсрочку','/admin/crm?sub=credit'],
  ['conditions_requests','Заявки на смену условий','/admin/crm?sub=conditions'],
  ['cashback_withdrawals','Вывод кэшбэка','/admin/crm?sub=rewards'],
  ['prize_redemptions','Заявки на призы','/admin/crm?sub=rewards'],
  ['low_stock','Товары заканчиваются','/admin/warehouse?sub=stock&low=1'],
].map(([key,label,to]) => ({ key,label,to }));
