import { lazy, Suspense } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { SlidersHorizontal } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFeatures } from '../context/FeaturesContext';
import { getWorkspacePreferences, communicationTabAvailable } from '../lib/workspacePreferences';
import { ADMIN_GROUPS } from '../lib/adminNav';
import { legacyAdminDestination } from '../lib/adminRedirects';
import { OrderReturnLink } from '../components/admin/OrderConnections';
import './AdminWorkspace.css';

import { ADMIN_MODULES as modules } from './adminModules';
import { useMobileLayout, setDesktopPreferred } from '../hooks/useMobileLayout';

const MobileAdmin = lazy(() => import('../components/admin-mobile/MobileAdmin'));
const AdminFeaturesPage = lazy(() => import('./AdminFeaturesPage'));

export default function AdminWorkspace() {
  const { user, loading } = useAuth();
  const { isEnabled, loaded } = useFeatures();
  const location = useLocation();
  const { mobile, device } = useMobileLayout();
  if (loading || !loaded) return null;
  if (user?.role !== 'admin') return <Navigate to={user ? '/' : '/login'} replace />;
  const redirect = legacyAdminDestination(location);
  if (redirect) return <Navigate replace to={redirect} />;
  if (mobile) return <Suspense fallback={null}><MobileAdmin /></Suspense>;
  if (location.pathname.startsWith('/admin/features')) return <Suspense fallback={null}><AdminFeaturesPage /></Suspense>;
  const path = location.pathname.replace(/\/$/, '');
  const panel = ADMIN_GROUPS.find(group => group.to === path);
  if (!panel) return <Navigate to="/admin" replace />;
  const params = new URLSearchParams(location.search);
  const communications = path === '/admin/communications';
  const tabs = panel.items.filter(item => communications ? communicationTabAvailable(item, isEnabled) : !item.feature || isEnabled(item.feature));
  const defaultTab = communications ? getWorkspacePreferences('communications', isEnabled).startTab : tabs[0].id;
  const profile = path === '/admin' && params.get('sub') === 'profile';
  const current = profile ? { id: 'profile' } : tabs.find(item => item.id === (params.get('sub') || defaultTab));
  if (!current) return <Navigate replace to={panel.to} />;
  const Component = modules[path];
  const Icon = panel.icon;
  return <section className="av-admin-workspace">
    <header className="av-panel-head">
      <div className="av-panel-heading"><span className="av-panel-icon"><Icon size={23}/></span><h1>{panel.label}</h1></div>
      {device && <button type="button" className="av-feature-link" onClick={() => setDesktopPreferred(false)} data-testid="admin-mobile-version-btn">Мобильная версия</button>}
      {path === '/admin' && <Link className="av-feature-link" to="/admin/features"><SlidersHorizontal size={16}/>Функционал сайта</Link>}
    </header>
    <OrderReturnLink />
    <nav className={path === '/admin' ? 'av-panel-tabs av-control-tabs' : 'av-panel-tabs'} aria-label={'Вкладки: ' + panel.label}>
      {tabs.map(item => <Link key={item.id} to={item.to} aria-current={current.id === item.id ? 'page' : undefined}>{item.label}</Link>)}
    </nav>
    <div className="av-panel-content"><Suspense fallback={<p role="status">Загрузка…</p>}><Component sub={current.id} /></Suspense></div>
  </section>;
}
