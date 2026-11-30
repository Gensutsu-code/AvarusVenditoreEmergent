import "@/App.css";
import { lazy, Suspense, useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, useLocation, Navigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Toaster } from "./components/ui/sonner";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { CartProvider } from "./context/CartContext";
import { IndividualPriceProvider } from "./context/IndividualPriceContext";
import { RegionProvider } from "./context/RegionContext";
import { ThemeProvider, useTheme } from "./context/ThemeContext";
import { Header } from "./components/Header";
import { ChatWidget } from "./components/ChatWidget";
import { HeaderPromoBanner } from "./components/HeaderPromoBanner";
import { trackPageView } from "./utils/tracker";
import axios from "axios";

// Pages
import HomePage from "./pages/HomePage";
import CatalogPage from "./pages/CatalogPage";
import CartPage from "./pages/CartPage";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import AccountPage from "./pages/AccountPage";
import ForgotPasswordPage from "./pages/ForgotPasswordPage";
import ResetPasswordPage from "./pages/ResetPasswordPage";
import Footer from "./components/Footer";
import FavoritesPage from "./pages/FavoritesPage";
import OrdersPage from "./pages/OrdersPage";
import RewardsPage from "./pages/RewardsPage";
import { FeaturesProvider, useFeatures } from "./context/FeaturesContext";
import NewsPage from "./pages/NewsPage";
import ProductPage from "./pages/ProductPage";
import NotificationsPage from "./pages/NotificationsPage";
import MaintenancePage from "./pages/MaintenancePage";
import ClientReturnsPage from "./pages/ClientReturnsPage";
import CreditPage from "./pages/CreditPage";
import ContactPage from "./pages/ContactPage";
import GaragePage from "./pages/GaragePage";
import PartsHubPage from "./pages/PartsHubPage";
import { useMobileLayout } from "./hooks/useMobileLayout";


// Staff cabinets are downloaded only by staff
const PartnerWorkspace = lazy(() => import("./pages/PartnerWorkspace"));
const AdminWorkspace = lazy(() => import("./pages/AdminWorkspace"));
const AdminFeaturesPage = lazy(() => import("./pages/AdminFeaturesPage"));
const ManagerPage = lazy(() => import("./pages/ManagerPage"));
const WarehousesMapPage = lazy(() => import("./pages/WarehousesMapPage"));
const ManagerShowcasePage = lazy(() => import("./pages/ManagerShowcasePage"));
const ManagerProductPage = lazy(() => import("./pages/ManagerShowcasePage").then((m) => ({ default: m.ManagerProductPage })));

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

function PageMaintenanceBanner({ message }) {
  const { isDark } = useTheme();
  return (
    <div className={`flex flex-col items-center justify-center py-24 px-6 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`} data-testid="page-maintenance-banner">
      <div className={`w-16 h-16 rounded-2xl flex items-center justify-center mb-6 ${isDark ? 'bg-orange-500/10 border border-orange-500/20' : 'bg-teal-500/10 border border-teal-500/20'}`}>
        <svg className={`w-8 h-8 ${isDark ? 'text-orange-400' : 'text-teal-500'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17 17.25 21A2.652 2.652 0 0 0 21 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 1 1-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 0 0 4.486-6.336l-3.276 3.277a3.004 3.004 0 0 1-2.25-2.25l3.276-3.276a4.5 4.5 0 0 0-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437 1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008Z"/>
        </svg>
      </div>
      <h2 className={`text-2xl font-bold mb-3 ${isDark ? 'text-zinc-100' : 'text-zinc-800'}`}>Раздел на обслуживании</h2>
      <p className={`text-center max-w-md ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
        {message || 'Этот раздел временно недоступен. Пожалуйста, попробуйте позже.'}
      </p>
      <a
        href="/login"
        className={`mt-8 text-[11px] opacity-20 hover:opacity-60 transition-opacity ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}
        data-testid="page-maintenance-admin-link"
      >
        Панель управления
      </a>
    </div>
  );
}

function AppContent() {
  const { user, loading } = useAuth();
  const { isDark } = useTheme();
  const isAdmin = user?.role === 'admin';
  const { mobile: mobileLayout } = useMobileLayout();
  const location = useLocation();
  const mobileAdmin = isAdmin && mobileLayout && location.pathname.startsWith('/admin') && !location.pathname.startsWith('/admin/features');
  const { isOn, blockedFeature, loaded: featuresLoaded } = useFeatures();
  const [maintenance, setMaintenance] = useState({ enabled: false, message: '', pages: {} });
  const [maintenanceChecked, setMaintenanceChecked] = useState(false);

  // Check maintenance status + poll every 15 seconds
  useEffect(() => {
    const check = () => {
      axios.get(`${API}/maintenance/status`)
        .then(r => setMaintenance(r.data))
        .catch(() => {})
        .finally(() => setMaintenanceChecked(true));
    };
    check();
    const interval = setInterval(check, 15000);
    return () => clearInterval(interval);
  }, []);

  // Track page views for non-admin users
  useEffect(() => {
    if (user && !isAdmin && user.role !== 'partner' && !location.pathname.startsWith('/partner')) {
      trackPageView(location.pathname);
    }
  }, [location.pathname, user, isAdmin]);

  if (location.pathname === '/partner' || location.pathname.startsWith('/partner/')) {
    if (loading) return null;
    if (user?.role !== 'partner') return <Navigate to={user ? (user.role==='admin'?'/admin':user.role==='manager'?'/manager':'/catalog') : '/login'} replace />;
    return <><Suspense fallback={null}><PartnerWorkspace /></Suspense><Toaster position="top-center"/></>;
  }
  if (user?.role === 'partner') return <Navigate to="/partner" replace />;

  // Routes that must always be accessible (login, admin panel, auth flows)
  const isProtectedRoute = location.pathname === '/login' || location.pathname === '/register' || location.pathname.startsWith('/admin') || location.pathname === '/forgot-password' || location.pathname === '/reset-password';

  // Show maintenance page for non-admin users (allow login/register/admin routes for admin access)
  if (maintenanceChecked && maintenance.enabled && !loading && !isAdmin && !isProtectedRoute) {
    return <MaintenancePage message={maintenance.message} />;
  }

  // Per-page maintenance check — skip for login/admin routes
  const pageMaintenanceMap = {
    '/catalog': 'catalog',
    '/bonus': 'bonus',
    '/account': 'account',
    '/news': 'news',
    '/orders': 'orders',
    '/cart': 'cart',
    '/favorites': 'favorites',
  };
  const pageKey = Object.entries(pageMaintenanceMap).find(([route]) => location.pathname.startsWith(route))?.[1];
  const pageMaint = pageKey && maintenance.pages?.[pageKey];
  const isPageDown = pageMaint?.enabled && !isAdmin && !isProtectedRoute;

  // Demo managers can also return to the role selector.
  const managerPaths = ['/manager', '/parts', '/assistant', '/account', '/login'];
  if (user?.role === 'manager' && !managerPaths.some((p) => location.pathname === p || location.pathname.startsWith(`${p}/`))) {
    return <Navigate to="/manager" replace />;
  }
  const isManager = user?.role === 'manager';
  const isGuestHome = !user && location.pathname === '/';
  const isCatalogPage = /^\/catalog\/?$/.test(location.pathname);

  // Pages of a switched-off function send everyone back to the start page
  if (featuresLoaded && blockedFeature(location.pathname)) {
    return <Navigate to={location.pathname.startsWith('/admin') ? '/admin' : '/'} replace />;
  }

  return (
    <div className={`min-h-screen flex flex-col ${isDark ? 'bg-zinc-950' : 'bg-gradient-to-br from-cyan-50 via-pink-50 to-cyan-50'}`}>
      {!isAdmin && !isManager && !isGuestHome && location.pathname !== '/contact' && isOn('promo_banner') && <HeaderPromoBanner />}
      {!mobileAdmin && <Header />}
      <main className="flex-1 md:flex">
        <div className="flex-1 min-w-0">
        {isPageDown ? (
          <PageMaintenanceBanner message={pageMaint.message} />
        ) : (
        <AnimatePresence mode="wait">
          <motion.div
            key={location.pathname}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
          >
          <Suspense fallback={null}>
          <Routes location={location}>
          <Route path="/" element={loading ? null : user && !isAdmin ? <Navigate to="/catalog" replace /> : <HomePage />} />
          <Route path="/catalog" element={<CatalogPage />} />
          <Route path="/parts" element={<PartsHubPage />} />
          <Route path="/parts-finder" element={<Navigate to="/parts?mode=params" replace />} />
          <Route path="/assistant" element={<Navigate to="/parts?mode=ai" replace />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/checkout" element={<Navigate to="/cart" replace />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/admin" element={<AdminWorkspace />} />
          <Route path="/admin/profile" element={<AdminWorkspace />} />
          <Route path="/admin/more" element={<AdminWorkspace />} />
          <Route path="/admin/orders" element={<AdminWorkspace />} />
          <Route path="/admin/chats" element={<AdminWorkspace />} />
          <Route path="/admin/carts" element={<AdminWorkspace />} />
          <Route path="/admin/returns" element={<AdminWorkspace />} />
          <Route path="/admin/staff" element={<AdminWorkspace />} />
          <Route path="/admin/crm" element={<AdminWorkspace />} />
          <Route path="/admin/communications" element={<AdminWorkspace />} />
          <Route path="/admin/features" element={<AdminFeaturesPage />} />
          <Route path="/manager" element={<ManagerPage />} />
          <Route path="/manager/showcase" element={<ManagerShowcasePage />} />
          <Route path="/manager/showcase/:id" element={<ManagerProductPage />} />
          <Route path="/garage" element={<GaragePage />} />
          <Route path="/admin/products" element={<AdminWorkspace />} />
          <Route path="/admin/credit" element={<AdminWorkspace />} />
          <Route path="/admin/warehouse" element={<AdminWorkspace />} />
          <Route path="/credit" element={<CreditPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/warehouses" element={<WarehousesMapPage />} />
          <Route path="/returns" element={<ClientReturnsPage />} />
          <Route path="/favorites" element={<FavoritesPage />} />
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/bonus" element={<RewardsPage />} />
          <Route path="/news" element={<NewsPage />} />
          <Route path="/news/:newsId" element={<NewsPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/admin/notifications" element={<AdminWorkspace />} />
          <Route path="/product/:id" element={<ProductPage />} />
        </Routes>
          </Suspense>
          </motion.div>
        </AnimatePresence>
        )}
        </div>
      </main>
      {!isAdmin && !isManager && <Footer loginRequired={isGuestHome} alignWithCatalog={isCatalogPage} />}
      {!isAdmin && !isManager && isOn('chat') && <ChatWidget loginRequired={isGuestHome} compact={isCatalogPage} />}
      <Toaster position="top-center" />
    </div>
  );
}

function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <CartProvider>
            <IndividualPriceProvider>
              <RegionProvider>
                <FeaturesProvider>
                  <AppContent />
                </FeaturesProvider>
              </RegionProvider>
            </IndividualPriceProvider>
          </CartProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}

export default App;
