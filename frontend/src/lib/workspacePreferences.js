import { Clock, Package, CircleDashed, CheckCircle, XCircle } from 'lucide-react';
import { ADMIN_GROUPS } from './adminNav';
import { rawWorkspaceSettings } from './workspaceSettings';

export const ORDER_STATUSES = [
  { value: 'pending', label: 'Ожидает', color: 'bg-amber-100 text-amber-700 border-amber-200', icon: Clock },
  { value: 'processing', label: 'Обработка', color: 'bg-blue-100 text-blue-700 border-blue-200', icon: Package },
  { value: 'partially_fulfilled', label: 'Частично выполнен', color: 'bg-violet-100 text-violet-700 border-violet-200', icon: CircleDashed },
  { value: 'completed', label: 'Выполнен', color: 'bg-emerald-100 text-emerald-700 border-emerald-200', icon: CheckCircle },
  { value: 'cancelled', label: 'Отменён', color: 'bg-rose-100 text-rose-700 border-rose-200', icon: XCircle }
];

const communicationTabs = ADMIN_GROUPS.find(group => group.to === '/admin/communications').items;
const salesPeriods = [['day', 'За день'], ['week', 'За неделю'], ['month', 'За месяц'], ['year', 'За год']];
const clientPeriods = [['week', 'За неделю'], ['month', 'За месяц'], ['quarter', 'За квартал'], ['year', 'За год']];

export const MANAGER_TABS = [
  ['today', 'Сегодня'], ['stats', 'Статистика'], ['clients', 'Мои клиенты'], ['orders', 'Заказы клиентов'],
  ['catalog', 'Товары и новый заказ'], ['chats', 'Чаты с клиентами'], ['tasks', 'Задачи'],
];
export const MANAGER_SORTS = [
  ['name', 'По названию'], ['price_asc', 'Сначала дешёвые'], ['price_desc', 'Сначала дорогие'],
  ['stock', 'Больше в наличии'], ['commission', 'Больше мой доход'], ['new', 'Сначала новые'],
];
export const MANAGER_PERIODS = [['day', 'День'], ['week', 'Неделя'], ['month', 'Месяц'], ['year', 'Год'], ['all', 'Всё время']];
const stockChoices = [['all', 'Все товары'], ['in_stock', 'Только в наличии']];

export function workspacePreferenceFields(area, isEnabled = () => true) {
  switch (area) {
    case 'manager_workspace': return [
      { key: 'startTab', label: 'Вкладка при входе в панель менеджера', initial: 'today',
        choices: MANAGER_TABS.filter(([tab]) => tab !== 'chats' || isEnabled('chat')) },
      { key: 'period', label: 'Период статистики менеджера', initial: 'month', choices: MANAGER_PERIODS },
      { key: 'sort', label: 'Сортировка каталога и витрины', initial: 'name', choices: MANAGER_SORTS },
      { key: 'catalogStock', label: 'Наличие в каталоге и подборках', initial: 'in_stock', choices: stockChoices },
      { key: 'showcaseStock', label: 'Наличие на витрине', initial: 'all', choices: stockChoices },
    ];
    case 'orders': return [
      { key: 'pageSize', label: 'Заказов на странице', initial: '50', choices: ['20', '50', '100'].map(n => [n, n]) },
      { key: 'status', label: 'Начальный статус в списке заказов', initial: 'all', choices: [['all', 'Все статусы'], ...ORDER_STATUSES.map(s => [s.value, s.label])] },
    ];
    case 'analytics': return [
      { key: 'salesPeriod', label: 'Период отчёта по продажам', initial: 'month', choices: salesPeriods },
      { key: 'clientsPeriod', label: 'Период отчёта по клиентам', initial: 'month', choices: clientPeriods },
    ];
    case 'communications': return [{
      key: 'startTab', label: 'Вкладка при открытии панели связи', initial: 'notifications',
      choices: communicationTabs.filter(tab => communicationTabAvailable(tab, isEnabled)).map(tab => [tab.id, tab.label]),
    }];
    default: return [];
  }
}

export function communicationTabAvailable(tab, isEnabled) {
  if (tab.id === 'discounts') return isEnabled('price_requests') || isEnabled('cart_discounts');
  return !tab.feature || isEnabled(tab.feature);
}

export function getWorkspacePreferences(area, isEnabled) {
  const saved = rawWorkspaceSettings(area);
  return Object.fromEntries(workspacePreferenceFields(area, isEnabled).map(field => [
    field.key, field.choices.some(([key]) => key === saved?.[field.key]) ? saved[field.key] : field.initial,
  ]));
}
