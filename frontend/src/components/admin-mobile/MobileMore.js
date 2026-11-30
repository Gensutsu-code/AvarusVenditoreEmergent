import { Link } from 'react-router-dom';
import { ChevronRight, SlidersHorizontal, UserCircle, Monitor, LogOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useFeatures } from '../../context/FeaturesContext';
import { ADMIN_GROUPS } from '../../lib/adminNav';
import { communicationTabAvailable } from '../../lib/workspacePreferences';
import { setDesktopPreferred } from '../../hooks/useMobileLayout';

const IN_TABS = new Set(['/admin?sub=overview', '/admin/orders?sub=orders', '/admin/crm?sub=clients', '/admin/communications?sub=chats']);
const row = 'flex h-14 w-full items-center gap-3 px-4 text-left text-[15px] font-medium text-slate-800 active:bg-slate-50';

export function visibleTabs(group, isEnabled) {
  const communications = group.to === '/admin/communications';
  return group.items.filter(item => communications ? communicationTabAvailable(item, isEnabled) : !item.feature || isEnabled(item.feature));
}

export default function MobileMore() {
  const { logout } = useAuth();
  const { isEnabled } = useFeatures();
  return <div className="space-y-5" data-testid="mobile-more">
    {ADMIN_GROUPS.map(group => {
      const items = visibleTabs(group, isEnabled).filter(item => !IN_TABS.has(item.to));
      if (!items.length) return null;
      const Icon = group.icon;
      return <section key={group.to}>
        <h2 className="mb-2 flex items-center gap-2 px-1 text-xs font-bold uppercase tracking-wide text-slate-500"><Icon size={15}/>{group.label}</h2>
        <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
          {items.map(item => <Link key={item.to} to={item.to} className={row} data-testid={`more-link-${group.to.split('/').pop() || 'admin'}-${item.id}`}>
            <span className="flex-1">{item.label}</span><ChevronRight size={18} className="text-slate-400"/>
          </Link>)}
        </div>
      </section>;
    })}
    <section className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
      <Link to="/admin/features" className={row} data-testid="more-link-features"><SlidersHorizontal size={19} className="text-[#08775f]"/><span className="flex-1">Функционал сайта</span><ChevronRight size={18} className="text-slate-400"/></Link>
      <Link to="/admin?sub=profile" className={row} data-testid="more-link-profile"><UserCircle size={19} className="text-[#08775f]"/><span className="flex-1">Профиль</span><ChevronRight size={18} className="text-slate-400"/></Link>
      <button type="button" className={row} onClick={() => setDesktopPreferred(true)} data-testid="more-desktop-version"><Monitor size={19} className="text-slate-500"/><span className="flex-1">Полная версия админки</span></button>
      <button type="button" className={row + ' text-rose-600'} onClick={logout} data-testid="more-logout"><LogOut size={19}/><span className="flex-1">Выйти</span></button>
    </section>
  </div>;
}
