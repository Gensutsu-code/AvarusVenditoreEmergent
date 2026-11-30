import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Bell, LayoutDashboard, ShoppingBag, Users, MessageCircle, Menu } from 'lucide-react';

export const TABS = [
  ['home', 'Главная', LayoutDashboard, '/admin?sub=overview'],
  ['orders', 'Заказы', ShoppingBag, '/admin/orders?sub=orders'],
  ['clients', 'Клиенты', Users, '/admin/crm?sub=clients'],
  ['chats', 'Чаты', MessageCircle, '/admin/communications?sub=chats'],
  ['more', 'Ещё', Menu, '/admin/more'],
];

function TopBar({ title, back, badges }) {
  const navigate = useNavigate();
  return <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 pt-[env(safe-area-inset-top,0px)] backdrop-blur-md" data-testid="admin-mobile-topbar">
    <div className="flex h-14 items-center gap-2 px-2 sm:h-16 sm:px-4">
      {back
        ? <button type="button" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(back))} className="grid h-12 w-12 place-items-center rounded-xl active:bg-slate-100" aria-label="Назад" data-testid="topbar-back-btn"><ArrowLeft size={22}/></button>
        : <span className="grid h-12 w-12 place-items-center"><img src="/favicon.svg" alt="" className="h-7 w-7" onError={e => { e.currentTarget.style.display = 'none'; }}/></span>}
      <h1 className="min-w-0 flex-1 truncate text-base font-bold text-slate-900 sm:text-lg" data-testid="topbar-title">{title}</h1>
      <Link to="/admin/communications?sub=notifications" className="relative grid h-12 w-12 place-items-center rounded-xl active:bg-slate-100" aria-label="Уведомления" data-testid="topbar-notifications-btn">
        <Bell size={21}/>
        {badges.notifications > 0 && <span className="absolute right-2 top-2 min-w-[18px] rounded-full bg-rose-600 px-1 text-center text-[10px] font-bold leading-[18px] text-white" data-testid="topbar-notifications-badge">{badges.notifications > 99 ? '99+' : badges.notifications}</span>}
      </Link>
    </div>
  </header>;
}

function BottomNav({ active, badges }) {
  return <nav className="fixed inset-x-0 bottom-0 z-50 mx-auto grid max-w-[720px] grid-cols-5 border-t border-slate-200/80 bg-white/95 px-1 pb-[env(safe-area-inset-bottom,0px)] shadow-[0_-2px_10px_rgba(0,0,0,0.04)] backdrop-blur-lg" aria-label="Разделы" data-testid="mobile-bottom-nav">
    {TABS.map(([id, label, Icon, to]) => {
      const on = active === id;
      const count = badges[id];
      return <Link key={id} to={to} aria-current={on ? 'page' : undefined} data-testid={`tab-${id}`}
        className={`relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium ${on ? 'text-[#08775f]' : 'text-slate-500'}`}>
        <span className={`grid h-8 w-14 place-items-center rounded-full transition-colors ${on ? 'bg-[#e8f7f0]' : ''}`}><Icon size={21} strokeWidth={on ? 2.4 : 2}/></span>
        {label}
        {count > 0 && <span className="absolute left-1/2 top-1.5 ml-2 min-w-[18px] rounded-full bg-rose-600 px-1 text-center text-[10px] font-bold leading-[18px] text-white" data-testid={`tab-${id}-badge`}>{count > 99 ? '99+' : count}</span>}
      </Link>;
    })}
  </nav>;
}

export function MobileShell({ title, back, active, badges, children }) {
  return <div className="min-h-screen bg-slate-100" data-testid="admin-mobile-app">
    <div className="relative mx-auto min-h-screen max-w-[720px] bg-[#f8fafc] sm:border-x sm:border-slate-200/70 sm:shadow-xl">
      <TopBar title={title} back={back} badges={badges}/>
      <main className="px-4 pb-[calc(9rem+env(safe-area-inset-bottom,0px))] pt-4 sm:px-6 sm:pt-6">{children}</main>
      <BottomNav active={active} badges={badges}/>
    </div>
  </div>;
}
