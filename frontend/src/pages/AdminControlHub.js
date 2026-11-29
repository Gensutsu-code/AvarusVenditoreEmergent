import { Link, useSearchParams } from 'react-router-dom';
import { useTheme } from '../context/ThemeContext';
import { useFeatures } from '../context/FeaturesContext';
import AdminDashboard from '../components/admin/AdminDashboard';
import SearchDemandReport from '../components/admin/SearchDemandReport';
import { AttentionBlock } from '../components/admin/AdminNav';
import { ADMIN_CONTROL_VIEWS } from '../lib/adminNav';
import { DeliveryTab, FooterTab, ImportTab, MaintenanceTab } from '../components/admin/SettingsTab';
import InvoiceSettings from '../components/admin/InvoiceSettings';
import { PromoCodesSection } from '../components/admin/DiscountsPromoTab';
import ReturnSettingsPanel from '../components/admin/ReturnSettingsPanel';
import PartsFinderSettings from '../components/admin/PartsFinderSettings';
import AdminPage from './AdminPage';
import AdminProductsPage from './AdminProductsPage';
import AdminProfilePage from './AdminProfilePage';
import PartnerAdminPanel from '../components/admin/PartnerAdminPanel';
import AdminStaffPage, { StaffAnalytics } from './AdminStaffPage';
import AdminWarehousePage from './AdminWarehousePage';

const termsDetails = {
  payments: [['methods', 'Настройки оплаты'], ['invoice', 'Реквизиты счёта'], ['wallets', 'Кошельки для пополнения баланса']],
  loyalty: [['programs', 'Бонусные программы', 'rewards'], ['promo', 'Промокоды', 'promo_codes'], ['club', 'Партнёрский клуб']],
  delivery: [['prices', 'Стоимость доставки'], ['terms', 'Сроки и статусы']],
};

function ViewLinks({ label, items, selected, base }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-x-4 gap-y-1 border-b border-slate-200">
      {items.map(([key, name]) => (
        <Link key={key} to={base + key} aria-current={key === selected ? 'page' : undefined}
          className={'px-1 py-2 text-sm border-b-2 font-semibold ' + (key === selected ? 'border-teal-700 text-teal-700' : 'border-transparent text-slate-600 hover:text-teal-700')}>
          {name}
        </Link>
      ))}
    </nav>
  );
}

function ControlContent({ sub, view, detail, isDark }) {
  const section = (name, props = {}) => <AdminPage key={name} section={name} {...props} />;
  switch (sub) {
    case 'analytics':
      if (view === 'unmet') return <SearchDemandReport />;
      if (view === 'staff') return <StaffAnalytics />;
      if (view === 'clients') return section('crm', { crmView: 'analytics' });
      if (view === 'warehouse') return <AdminWarehousePage sub="analytics" />;
      return <div className="space-y-4"><AdminDashboard />{section('stats')}</div>;
    case 'catalog':
      if (view === 'import') return <ImportTab isDark={isDark} />;
      if (view === 'bulk') return <AdminProductsPage embedded />;
      if (view === 'discounts') return section('promotions');
      if (view === 'finder') return <PartsFinderSettings isDark={isDark} />;
      return section('products');
    case 'terms':
      if (view === 'loyalty' && detail === 'club') return <PartnerAdminPanel />;
      if (view === 'loyalty') return detail === 'promo' ? <PromoCodesSection isDark={isDark} /> : section('bonus');
      if (view === 'returns') return <ReturnSettingsPanel />;
      if (view === 'finance') return <AdminWarehousePage sub="finance" />;
      if (view === 'delivery') return detail === 'terms' ? <AdminWarehousePage sub="delivery" /> : <DeliveryTab isDark={isDark} />;
      if (detail === 'wallets') return section('wallets');
      return detail === 'invoice' ? <InvoiceSettings isDark={isDark} /> : section('payments');
    case 'content':
      return view === 'footer' ? <FooterTab isDark={isDark} /> : section(view);
    case 'administration':
      if (view === 'staff') return <AdminStaffPage />;
      return view === 'logs' ? section('logs') : <MaintenanceTab isDark={isDark} />;
    case 'profile': return <AdminProfilePage />;
    default: return <AttentionBlock />;
  }
}

export default function AdminControlHub({ sub = 'overview' }) {
  const [params] = useSearchParams();
  const { isDark } = useTheme();
  const { isEnabled } = useFeatures();
  const available = (ADMIN_CONTROL_VIEWS[sub] || []).filter(([key, , feature]) => (sub === 'terms' && key === 'loyalty') || !feature || isEnabled(feature));
  const selected = available.find(([key]) => key === params.get('view')) || available[0];
  const view = selected?.[0];
  const details = sub === 'terms' ? termsDetails[view]?.filter(([, , feature]) => !feature || isEnabled(feature)) : undefined;
  const detail = details?.find(([key]) => key === params.get('detail'))?.[0] || details?.[0][0];
  const base = '/admin?sub=' + sub + '&view=';
  return (
    <div className="min-w-0 space-y-4" data-testid={'control-' + sub}>
      {available.length > 0 && <ViewLinks label="Подразделы панели управления" items={available} selected={view} base={base} />}
      {details && <ViewLinks label={selected[1]} items={details} selected={detail} base={base + view + '&detail='} />}
      <ControlContent sub={sub} view={view} detail={detail} isDark={isDark} />
    </div>
  );
}
