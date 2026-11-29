import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import {
  Percent, Ticket, ShoppingCart, BadgePercent, Gift, CalendarClock, Undo2, Car, Sparkles, Wrench, MessageCircle,
  Search, Settings2, Truck, CreditCard, Handshake, Layers, Boxes, Landmark, ClipboardList, Mail, ChartColumn, Bell, ScrollText, Layout,
  PackageSearch, Heart, Newspaper, MapPinned, Megaphone, Users, ShoppingBasket, Send, ChevronRight,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFeatures } from '../context/FeaturesContext';
import { SITE_FEATURES } from '../lib/siteFeatures';
import { Switch } from '../components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { SettingsReviewScope } from '../components/admin/SettingsReview';
import { WorkspacePreferences } from '../components/admin/WorkspacePreferences';
import { SiteConfigurationPanel, additionalSettings, directoryGroups } from '../components/admin/SiteConfigurationPanel';
import { FeatureSettingsPanel } from '../components/admin/FeatureSettingsPanel';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const ICONS = {
  discounts: Percent, promo_codes: Ticket, cart_discounts: ShoppingCart, price_requests: BadgePercent, rewards: Gift,
  credit: CalendarClock, returns: Undo2, garage: Car, ai_assistant: Sparkles, parts_finder: Wrench, chat: MessageCircle,
  product_requests: PackageSearch, favorites: Heart, news: Newspaper, warehouses_map: MapPinned, promo_banner: Megaphone,
  partner_club: Users, partners: Handshake, clients: Users, catalog: Layers, warehouse: Boxes, delivery: Truck, orders: ClipboardList, payments: CreditCard, wallets: CreditCard, invoice: Landmark, analytics: ChartColumn, communications: Mail, notifications: Bell, terms: ScrollText, footer: Layout,
  managers: Users, admin_carts: ShoppingBasket, telegram: Send,
};
const directory = [...additionalSettings, ...SITE_FEATURES.map(f => f.key === 'managers' ? { ...f, title: 'Настройки менеджеров', short: 'Комиссия от прибыли, учётные записи, доступ и закрепление клиентов.' } : f)];
const AUDIENCES = [['all', 'Всем'], ['retail', 'Только рознице'], ['wholesale', 'Только опту']];

const FeatureCard = ({ feature, enabled, onOpen, onToggle }) => {
  const Icon = ICONS[feature.key] || Settings2;
  return (
    <div
      className={`group flex items-start gap-4 p-5 rounded-2xl border bg-white transition-colors duration-200 ${enabled ? 'border-slate-200 hover:border-teal-400' : 'border-slate-200 bg-slate-50'}`}
      data-testid={`feature-card-${feature.key}`}
    >
      <button type="button" onClick={onOpen} className="flex items-start gap-4 flex-1 min-w-0 text-left" data-testid={`feature-open-${feature.key}`}>
        <span className={`w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 transition-colors duration-200 ${enabled ? 'bg-teal-50 text-teal-600' : 'bg-slate-200 text-slate-400'}`}>
          <Icon className="w-5 h-5" />
        </span>
        <span className="min-w-0">
          <span className={`flex items-center gap-1.5 font-bold tracking-tight ${enabled ? 'text-slate-900' : 'text-slate-500'}`}>
            {feature.title}
            <ChevronRight className="w-4 h-4 text-slate-300 transition-transform duration-200 group-hover:translate-x-1" />
          </span>
          <span className="block text-sm text-slate-500 mt-0.5">{feature.short}</span>

        </span>
      </button>
      {!feature.settingsOnly && <Switch aria-label={feature.title} checked={enabled} onCheckedChange={onToggle} data-testid={`feature-switch-${feature.key}`} />}
    </div>
  );
};

export default function AdminFeaturesPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const { flags, isEnabled, reload } = useFeatures();
  const [query, setQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('all');
  const [busy, setBusy] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const opened = directory.find(f => f.key === searchParams.get('open'));
  const setOpened = f => {
    const params = new URLSearchParams(searchParams);
    if (f) params.set('open', f.key);
    else params.delete('open');
    setSearchParams(params, { preventScrollReset: true });
  };
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const groups = directoryGroups.filter(([id]) => selectedGroup === 'all' || selectedGroup === id)
    .map(([id,title,keys]) => ({ id, title, entries: keys.map(key => directory.find(f => f.key === key)).filter(f =>
      f && terms.every(t => [f.title,f.short,f.full,title].join(' ').toLowerCase().includes(t))) })).filter(g => g.entries.length);

  useEffect(() => {
    if (!loading && user?.role !== 'admin') navigate('/');
  }, [user, loading, navigate]);

  const update = async (key, patch, message) => {
    setBusy(true);
    try {
      await axios.put(`${API}/admin/features/${key}`, patch);
      await reload();
      toast.success(message);
    } catch (e) {
      if (!e.cancelled) toast.error(e.response?.data?.detail || 'Ошибка');
    } finally { setBusy(false); }
  };

  const toggle = (feature, enabled) => update(feature.key, { enabled }, `«${feature.title}» ${enabled ? 'включена' : 'отключена'}`);

  if (user?.role !== 'admin') return null;
  const offCount = SITE_FEATURES.filter((f) => !isEnabled(f.key)).length;

  return (
    <SettingsReviewScope directory={directory} opened={opened} flags={flags} user={user}><div className="min-h-screen" data-testid="admin-features-page">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-600">Админ-панель</p>
        <h1 className="mt-2 text-4xl sm:text-5xl font-black tracking-tighter text-slate-900">Функционал сайта</h1>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-xl text-sm text-slate-600">Выберите функцию, чтобы изменить её параметры и проверить, кого затронут новые условия.</p>
          <p className="text-sm font-semibold text-teal-800" data-testid="features-summary">Разделов {directory.length} · включено функций {SITE_FEATURES.length - offCount} из {SITE_FEATURES.length}</p>
        </div>
        <Link to="/admin?sub=administration&view=logs#settings-history" className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-teal-700 hover:underline"><ScrollText size={16}/>История изменений настроек</Link>
        <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3">
          <label className="flex min-w-[210px] flex-1 items-center gap-2 px-2 text-slate-500"><Search size={18}/><input aria-label="Поиск настройки" data-testid="settings-search" type="search" value={query} onChange={e => setQuery(e.target.value)} className="w-full bg-transparent py-2 text-sm outline-none" placeholder="Найти настройку, например промокоды" /></label>
          <select aria-label="Группа настроек" className="max-w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm" value={selectedGroup} onChange={e => setSelectedGroup(e.target.value)}>
            <option value="all">Все группы</option>{directoryGroups.map(([id,label]) => <option value={id} key={id}>{label}</option>)}
          </select>
        </div>
        {!groups.length && <p className="mt-8 text-slate-600">По этому запросу настроек не найдено.</p>}
        {groups.map(group => (
          <motion.section key={group.id} className="mt-7" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <h2 className="text-lg font-bold tracking-tight text-slate-900 mb-3">{group.title}</h2>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {group.entries.map((f) => (
                <FeatureCard
                  key={f.key}
                  feature={f}
                  enabled={isEnabled(f.key)}
                  onOpen={() => setOpened(f)}
                  onToggle={(v) => !busy && toggle(f, v)}
                />
              ))}
            </div>
          </motion.section>
        ))}
      </div>

      <Dialog open={!!opened} onOpenChange={(v) => !v && setOpened(null)}>
        <DialogContent className="rounded-2xl max-w-5xl max-h-[92vh] overflow-y-auto" data-testid="feature-detail-dialog">
          {opened && (
            <>
              <DialogHeader>
                <DialogTitle className="text-2xl font-black tracking-tight">{opened.title}</DialogTitle>
                <DialogDescription className="text-base text-slate-600 leading-relaxed" data-testid="feature-full-description">{opened.full}</DialogDescription>
              </DialogHeader>

              {!opened.settingsOnly && <div className="flex flex-wrap items-center gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
                <label className="flex items-center gap-3 cursor-pointer">
                  <Switch checked={isEnabled(opened.key)} onCheckedChange={(v) => !busy && toggle(opened, v)} data-testid="feature-detail-switch" />
                  <span className="text-sm font-semibold text-slate-800">{isEnabled(opened.key) ? 'Функция включена' : 'Функция отключена'}</span>
                </label>
                {opened.audience && (
                  <label className="flex items-center gap-2 text-sm text-slate-600 ml-auto">
                    Кому доступна:
                    <select
                      value={flags[opened.key]?.audience || 'all'}
                      disabled={busy}
                      onChange={(e) => update(opened.key, { audience: e.target.value }, 'Аудитория функции изменена')}
                      className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800"
                      data-testid="feature-audience-select"
                    >
                      {AUDIENCES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                    </select>
                  </label>
                )}
              </div>}

              <div>
                <h3 className="text-sm font-bold uppercase tracking-widest text-slate-500 mb-3">Настройки функции</h3>
                {opened.settingsOnly || opened.key === 'partners' ? <SiteConfigurationPanel featureKey={opened.key} /> : <FeatureSettingsPanel featureKey={opened.key} />}
                {opened.key === 'managers' && <section className="mt-5 border-t pt-4"><h3 className="mb-3 font-bold">Рабочее место менеджера</h3><WorkspacePreferences area="manager_workspace" /></section>}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div></SettingsReviewScope>
  );
}
