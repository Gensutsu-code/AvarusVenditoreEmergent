import { Link, useSearchParams } from 'react-router-dom';
import { useFeatures } from '../context/FeaturesContext';
import { useTheme } from '../context/ThemeContext';
import CartDiscountRequestsSection from '../components/admin/CartDiscountRequestsSection';
import AdminNotificationsPage from './AdminNotificationsPage';
import AdminChatsPage from './AdminChatsPage';
import AdminPage from './AdminPage';

function DiscountRequests() {
  const { isEnabled } = useFeatures();
  const { isDark } = useTheme();
  const [params] = useSearchParams();
  const views = [
    { key: 'prices', name: 'Цена и персональная скидка', feature: 'price_requests' },
    { key: 'cart', name: 'Скидка на корзину', feature: 'cart_discounts' },
  ].filter(view => isEnabled(view.feature));
  const active = views.find(view => view.key === params.get('kind')) || views[0];
  if (!active) return <p>Запросы скидок отключены.</p>;

  return (
    <div className="space-y-4">
      {views.length > 1 && (
        <nav aria-label="Тип запроса" className="flex flex-wrap gap-2">
          {views.map(view => (
            <Link key={view.key} to={`?sub=discounts&kind=${view.key}`}
              aria-current={active.key === view.key ? 'page' : undefined}
              className={`rounded-lg border px-3 py-2 text-sm font-medium ${active.key === view.key ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-white text-slate-700'}`}>
              {view.name}
            </Link>
          ))}
        </nav>
      )}
      {active.key === 'prices' ? <AdminChatsPage activeTab="discounts" /> : <CartDiscountRequestsSection isDark={isDark} />}
    </div>
  );
}

export default function AdminCommunicationsHub({ sub }) {
  switch (sub) {
    case 'chats': return <AdminChatsPage key="chats" activeTab="chats" />;
    case 'requests': return <AdminChatsPage key="products" activeTab="products" />;
    case 'discounts': return <DiscountRequests />;
    case 'mail':
    case 'channels': return <AdminPage section="notifications" notificationView={sub} embedded />;
    default: return <AdminNotificationsPage />;
  }
}
