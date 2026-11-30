import { Suspense, useEffect } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useFeatures } from '../../context/FeaturesContext';
import { ADMIN_GROUPS } from '../../lib/adminNav';
import { ADMIN_MODULES } from '../../pages/adminModules';
import { visibleTabs } from './MobileMore';
import { Chips, Skeletons } from './ui';

// Sections without a dedicated mobile screen yet: the existing panel inside the mobile shell.
export default function MobileLegacy({ path, params, setTitle }) {
  const navigate = useNavigate();
  const { isEnabled } = useFeatures();
  const group = ADMIN_GROUPS.find(g => g.to === path);
  const tabs = group ? visibleTabs(group, isEnabled) : [];
  const profile = path === '/admin' && params.get('sub') === 'profile';
  const current = profile ? { id: 'profile', label: 'Профиль' } : tabs.find(t => t.id === params.get('sub')) || tabs[0];
  const label = current ? current.label : '';
  useEffect(() => { setTitle?.(label); }, [label, setTitle]);
  if (!group || !current) return <Navigate to="/admin/more" replace/>;
  const Component = ADMIN_MODULES[path];
  return <div className="space-y-4" data-testid="mobile-legacy">
    {!profile && tabs.length > 1 && <Chips items={tabs.map(t => [t.id, t.label])} value={current.id} onChange={id => navigate(`${path}?sub=${id}`)} testid="mobile-legacy-tabs"/>}
    <div className="av-mobile-legacy overflow-x-hidden rounded-2xl bg-white p-3 sm:p-4"><Suspense fallback={<Skeletons count={3}/>}><Component sub={current.id}/></Suspense></div>
  </div>;
}
