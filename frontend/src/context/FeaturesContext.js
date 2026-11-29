import { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import axios from 'axios';
import { useAuth } from './AuthContext';
import { clearWorkspaceSettings, loadWorkspaceSettings } from '../lib/workspaceSettings';
import { SITE_FEATURES } from '../lib/siteFeatures';

const API = `${process.env.REACT_APP_BACKEND_URL || ''}/api`;
const FeaturesContext = createContext({ flags: {}, settings: {}, loaded: false, isOn: () => true, isEnabled: () => true, reload: () => {} });

const matches = (path, routes = []) => routes.some((r) => path === r || path.startsWith(`${r}/`));

export const FeaturesProvider = ({ children }) => {
  const { user } = useAuth();
  const [flags, setFlags] = useState({});
  const [loaded, setLoaded] = useState(false);

  const [settings, setSettings] = useState({});

  const reload = useCallback(() => {
    return Promise.all([
      axios.get(`${API}/feature-settings`).then(r => setSettings(r.data || {})),
      axios.get(`${API}/features`).then(r => setFlags(r.data || {})),
    ]).finally(() => setLoaded(true));
  }, []);
  useEffect(() => { reload().catch(() => {}); }, [reload, user?.id]);

  const staffId = ['admin', 'manager'].includes(user?.role) ? user.id : null;
  const [preparedFor, setPreparedFor] = useState(null);
  useEffect(() => {
    let active = true;
    clearWorkspaceSettings();
    if (staffId) {
      loadWorkspaceSettings().catch(() => {}).finally(() => { if (active) setPreparedFor(staffId); });
    } else setPreparedFor(null);
    return () => { active = false; };
  }, [staffId]);

  // switched on globally (what the admin panel follows)
  const isEnabled = useCallback((key) => flags[key]?.enabled !== false, [flags]);
  // available to the current visitor (also respects the audience of the function)
  const isOn = useCallback((key) => {
    if (!isEnabled(key)) return false;
    const audience = flags[key]?.audience || 'all';
    if (audience === 'all' || (user && user.role !== 'user')) return true;
    return (user?.customer_status || 'retail') === audience && !!user;
  }, [flags, isEnabled, user]);

  const value = useMemo(() => {
    const blockedFeature = (path) => SITE_FEATURES.find((f) => !isOn(f.key) && (matches(path, f.routes) || matches(path, f.adminRoutes)));
    return { flags, settings, loaded, isOn, isEnabled, reload, blockedFeature };
  }, [flags, settings, loaded, isOn, isEnabled, reload]);

  // every link to a switched-off page and every element the function owns disappears site-wide
  const css = SITE_FEATURES.filter((f) => !isOn(f.key)).flatMap((f) => [
    ...[...(f.routes || []), ...(f.adminRoutes || [])].flatMap((r) => [`a[href="${r}"]`, `a[href^="${r}/"]`]),
    ...(f.hide || []),
  ]).join(',');

  return (
    <FeaturesContext.Provider value={value}>
      {css && <style data-testid="features-hide-style">{`${css}{display:none !important}`}</style>}
      {(!staffId || preparedFor === staffId) && children}
    </FeaturesContext.Provider>
  );
};

export const useFeatures = () => useContext(FeaturesContext);
