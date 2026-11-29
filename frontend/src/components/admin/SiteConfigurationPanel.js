import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { toast } from 'sonner';
import PartnerAdminPanel from './PartnerAdminPanel';
import { ClientSettings } from './ClientManagerSettings';
import { WarehouseFeatureSettings, DeliveryFeatureSettings } from './WarehouseFeatureSettings';
import { WorkspacePreferences } from './WorkspacePreferences';
import { FooterTab, MaintenanceTab, SiteNotificationsTab } from './SettingsTab';
import InvoiceSettings from './InvoiceSettings';
import AdminPage from '../../pages/AdminPage';
import { useFeatures } from '../../context/FeaturesContext';
import { extendedFeatureDefaults } from '../../lib/extendedFeatureDefaults';
import { useTheme } from '../../context/ThemeContext';

export const directoryGroups = [
  ['people', 'Клиенты и сотрудники', ['clients', 'managers', 'admin_carts']],
  ['catalog', 'Каталог, склад и доставка', ['catalog', 'warehouse', 'warehouses_map', 'delivery', 'parts_finder', 'product_requests']],
  ['prices', 'Цены и лояльность', ['discounts', 'promo_codes', 'rewards', 'partner_club', 'cart_discounts', 'price_requests']],
  ['orders', 'Заказы и оплата', ['orders', 'payments', 'wallets', 'invoice', 'credit', 'returns']],
  ['services', 'Клиентские сервисы и связь', ['garage', 'favorites', 'ai_assistant', 'chat', 'communications', 'notifications', 'telegram']],
  ['content', 'Витрина и содержание сайта', ['news', 'promo_banner', 'partners', 'footer', 'terms']],
  ['admin', 'Администрирование', ['analytics', 'maintenance']],
];

const extras = [
  ['partner_club','Партнёрский клуб','Доступ клиентов, персональная наценка, начисление доли и кэшбэка, вывод на карту или наличными.'],
  ['clients','Настройки клиентов','Условия розницы и опта, персональная скидка, стоимость доставки, лимит и срок отсрочки.'],
  ['catalog','Каталог и категории','Поиск по артикулу и названию, карусели витрины, сетка и порядок категорий.'],
  ['warehouse','Складские остатки','Синхронизация склада с каталогом, общий минимум и пороги по товарам.'],
  ['delivery','Стоимость и сроки доставки','Тариф, бесплатная доставка, сроки, подписи и цвета статусов наличия.'],
  ['orders','Список заказов','Начальный статус заказов и число строк на странице.'],
  ['payments','Способы оплаты','Оплата картой и криптовалютой, параметры предоплаты и реквизиты.'],
  ['wallets','Кошельки для пополнения баланса','Адреса получателя ETH, BSC, Base и TRC20.'],
  ['invoice','Реквизиты счёта','Продавец, банк, ИНН, КПП, БИК и расчётные счета.'],
  ['communications','Панель связи с клиентами','Вкладка, которая открывается при входе в панель связи.'],
  ['notifications','Уведомления сайта','Уведомления клиентов, статусы заказов, акции и подтверждения.'],
  ['footer','Подвал и контакты','Адрес, почта, подпись и видимость контактов в подвале.'],
  ['terms','Правила сайта','Тексты и порядок разделов условий для клиентов.'],
  ['analytics','Аналитика','Начальный период для отчётов и показатели в панели аналитики.'],
  ['maintenance','Технические работы','Доступность страниц во время обслуживания и текст для посетителей.'],
];
export const additionalSettings = extras.map(([key, title, short]) => ({ key, title, short, full: short, settingsOnly: true }));

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
function CatalogSettings() {
  const { settings, reload, loaded } = useFeatures();
  const [draft, setDraft] = useState(null);
  const layout = draft || settings.catalog_ui || extendedFeatureDefaults.catalog_ui;
  const change = (name, value) => setDraft({ ...layout, [name]: value });
  const [savingLayout, setSavingLayout] = useState(false);
  async function saveLayout(e) {
    e.preventDefault();
    setSavingLayout(true);
    try {
      await axios.put(API + '/admin/feature-settings/catalog_ui', layout);
      await reload();
      setDraft(null);
      toast.success('Настройки поиска и витрины сохранены');
    } catch { toast.error('Не удалось сохранить настройки поиска и витрины'); } finally { setSavingLayout(false); }
  }
  const [categories, setCategories] = useState([]);
  const [columns, setColumns] = useState(4);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    Promise.all([axios.get(API + '/categories'), axios.get(API + '/categories/display-settings')])
      .then(([c, settings]) => { setCategories(c.data); setColumns(settings.data.columns_count || 4); })
      .catch(() => toast.error('Не удалось загрузить категории')).finally(() => setBusy(false));
  }, []);
  function move(index, delta) {
    const next = categories.slice();
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    setCategories(next);
  }
  async function save() {
    setBusy(true);
    try {
      await axios.post(API + '/categories/reorder', { ordered_ids: categories.map(c => c.id), columns_count: columns });
      toast.success('Порядок и сетка категорий сохранены');
    } catch { toast.error('Не удалось сохранить категории'); } finally { setBusy(false); }
  }
  return <div className="space-y-4">
    <form onSubmit={saveLayout} className="space-y-4 rounded-xl border p-4">
      <h3 className="font-bold">Поиск и карусели витрины</h3>
      <div className="flex flex-wrap gap-4">{[['search_min_chars','Символов до показа подсказок',5],['search_limit','Товаров в подсказках',20]].map(([key,label,max]) => <label key={key} className="text-sm">{label}<input required type="number" min={1} max={max} className="ml-2 w-16 rounded border p-1.5" value={layout[key]} onChange={e => change(key, e.target.value === '' ? '' : Number(e.target.value))} /></label>)}</div>
      <div className="flex flex-wrap gap-4">{[['show_popular','Популярные товары'],['show_discounts','Товары со скидкой'],['show_new','Новинки']].map(([key,label]) => <label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={layout[key]} onChange={e => change(key,e.target.checked)} />{label}</label>)}</div>
      <button disabled={!loaded || savingLayout} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white">Сохранить поиск и карусели</button>
    </form>
    <label className="block text-sm font-semibold">Колонок в каталоге
      <select className="ml-3 rounded-lg border p-2" value={columns} onChange={e => setColumns(Number(e.target.value))}>{[2,3,4,5,6].map(n => <option key={n}>{n}</option>)}</select>
    </label>
    <ol className="max-h-64 overflow-y-auto divide-y rounded-xl border px-3">{categories.map((c,i) => <li key={c.id} className="flex items-center gap-2 py-1 text-sm">
      <span className="mr-auto">{c.name}</span>{[-1,1].map(delta => <button type="button" key={delta} disabled={busy || !categories[i+delta]} aria-label={c.name + (delta < 0 ? ' выше' : ' ниже')} className="rounded border px-2 py-1 disabled:opacity-25" onClick={() => move(i,delta)}>{delta < 0 ? '↑' : '↓'}</button>)}
    </li>)}</ol>
    <button disabled={busy || !categories.length} onClick={save} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white">Сохранить настройки каталога</button>
    <Link to="/admin?sub=catalog&view=products" className="block text-sm font-semibold text-teal-700">Товары и категории</Link>
  </div>;
}

const panels = {
  clients: ClientSettings, catalog: CatalogSettings, warehouse: WarehouseFeatureSettings, delivery: DeliveryFeatureSettings,
  footer: FooterTab, maintenance: MaintenanceTab, notifications: SiteNotificationsTab, invoice: InvoiceSettings,
};
export function SiteConfigurationPanel({ featureKey }) {
  const { isDark } = useTheme();
  if (['orders','analytics','communications'].includes(featureKey)) return <WorkspacePreferences area={featureKey} />;
  if (featureKey === 'partner_club') return <PartnerAdminPanel rulesOnly />;
  const Panel = panels[featureKey];
  return Panel ? <Panel isDark={isDark} /> : <AdminPage section={featureKey} />;
}
