import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Search, LogOut, UserRound, ChevronDown, ListChecks, CheckCircle2, Clock3, ClipboardList, Users, Package, Truck } from 'lucide-react';
import { useLive } from '../../lib/live';
import { useFeatures } from '../../context/FeaturesContext';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '../ui/command';
import { ADMIN_PINNED, ADMIN_GROUPS, ADMIN_SEARCH_EXTRA } from '../../lib/adminNav';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { searchAdminObjects } from '../../lib/adminWorkSearch';
import { getAttention, queueLabels, waitingTime } from '../../lib/adminAttention';
import { AdminSavedListsMenu } from './AdminSavedLists';
import { SITE_FEATURES } from '../../lib/siteFeatures';

const objectIcons = { 'Заказы':ClipboardList, 'Клиенты':Users, 'Товары':Package, 'Техника':Truck };

export const useAdminAttention = () => {
  const [state, setState] = useState(null);
  const sequence = useRef(0);
  const { isEnabled } = useFeatures();
  const load = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const data = await getAttention(isEnabled);
      if (current === sequence.current) setState(data);
    } catch {
      if (current === sequence.current) setState(false);
    }
  }, [isEnabled]);
  useEffect(() => { load(); return () => { sequence.current++; }; }, [load]);
  useLive(load, 30000);
  return state;
};

export const useVisibleNav = () => {
  const { isEnabled } = useFeatures();
  return useMemo(() => {
    const ok = (i) => !i.feature || isEnabled(i.feature);
    return {
      pinned: ADMIN_PINNED.filter(ok),
      groups: ADMIN_GROUPS.map((g) => ({ ...g, items: g.items.filter(ok) })).filter((g) => g.items.length),
    };
  }, [isEnabled]);
};

const AdminSearch = ({ groups, pinned }) => {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { isEnabled } = useFeatures();
  const [input, setInput] = useState('');
  const [matches, setMatches] = useState(null);
  const query = input.trim();
  useEffect(() => {
    if (!open) { setInput(''); setMatches(null); return; }
    if (query.length < 2) { setMatches(null); return; }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchAdminObjects(query, controller.signal).then(result => {
        if (!controller.signal.aborted) setMatches({...result, query});
      }).catch(() => { if (!controller.signal.aborted) setMatches({query,items:[],partial:true}); });
    }, 220);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open,query]);
  const result = matches?.query === query ? matches : null;
  useEffect(() => {
    const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((v) => !v); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const go = (to) => { setOpen(false); navigate(to); };
  const row = (i, prefix) => {
    const Icon = i.icon;
    return (
      <CommandItem key={`${prefix}-${i.to}-${i.label}`} value={`${i.label} ${i.keywords || ''}`} onSelect={() => go(i.to)} data-testid={`admin-search-item-${i.to}`}>
        {Icon && <Icon className="w-4 h-4 mr-2 text-slate-400" />}{i.label}
      </CommandItem>
    );
  };
  return (
    <>
      <button type="button" aria-label="Поиск по заказам, товарам, клиентам, VIN и разделам" onClick={() => setOpen(true)} className="h-9 px-3 rounded-xl border border-slate-200 bg-white/80 text-slate-400 hover:border-teal-300 hover:text-teal-600 transition-colors duration-200 flex items-center gap-2 text-sm" data-testid="admin-search-btn">
        <Search className="w-4 h-4" /><span className="hidden xl:inline">Поиск</span><kbd className="hidden xl:inline whitespace-nowrap text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-400">Ctrl K</kbd>
      </button>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput value={input} onValueChange={setInput} placeholder="Заказ, артикул, телефон, VIN или раздел…" data-testid="admin-search-input" />
        <CommandList>
          <CommandEmpty>{query.length >= 2 && !result ? 'Поиск…' : 'Ничего не найдено'}</CommandEmpty>
          {result?.partial && <p role="status" className="px-4 py-2 text-sm text-amber-800">Часть данных временно недоступна.</p>}
          {Object.entries(objectIcons).map(([group,Icon]) => {
            const rows = result?.items.filter(item => item.group === group) || [];
            if (!rows.length) return null;
            return <CommandGroup key={group} heading={group}>{rows.map(item => <CommandItem key={item.id}
              value={[query,group,item.id,item.label,item.detail].filter(Boolean).join(' ')} onSelect={() => go(item.to)}
              data-testid={'admin-object-'+item.id}>
              <Icon className="text-teal-700"/><span className="min-w-0"><strong className="block text-sm">{item.label}</strong>
                {item.detail && <small className="block truncate text-slate-500">{item.detail}</small>}</span>
            </CommandItem>)}</CommandGroup>;
          })}
          <CommandGroup heading="Основное">{pinned.map((i) => row(i, 'p'))}</CommandGroup>
          {groups.map((g) => <CommandGroup key={g.id} heading={g.label}>{g.items.map((i) => row(i, g.id))}</CommandGroup>)}
          <CommandGroup heading="Настройки">{ADMIN_SEARCH_EXTRA.filter(i => !i.feature || isEnabled(i.feature)).map((i) => row(i, 'x'))}</CommandGroup>
          <CommandGroup heading="Функции сайта">
            {SITE_FEATURES.map((f) => row({ label: `${f.title}${isEnabled(f.key) ? '' : ' (отключено)'}`, to: `/admin/features?open=${f.key}`, keywords: f.short }, 'f'))}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
};

export const AdminDesktopNav = ({ onLogout, notifications }) => {
  const location = useLocation();
  const { pinned, groups } = useVisibleNav();
  useEffect(() => {
    if (!location.hash.startsWith('#attention-')) return;
    let id;
    try { id=decodeURIComponent(location.hash.slice(1)); } catch { return; }
    const focus = () => {
      const element=document.getElementById(id);
      if (!element) return false;
      element.tabIndex = -1;
      element.focus({preventScroll:true});
      element.scrollIntoView({block:'center'});
      return true;
    };
    if (focus()) return;
    const observer = new MutationObserver(() => { if (focus()) observer.disconnect(); });
    observer.observe(document.body,{childList:true,subtree:true});
    return () => observer.disconnect();
  },[location.pathname,location.search,location.hash]);
  return <>
    <nav className="av-admin-links" aria-label="Разделы администратора">
      {pinned.map(({ to, icon: Icon, label }) => <Link key={to} to={to} aria-current={location.pathname.replace(/\/$/, '') === to ? 'page' : undefined}><Icon size={16}/>{label}</Link>)}
    </nav>
    <div className="av-admin-tools">
      <AdminSearch groups={groups} pinned={pinned} />
      <AdminSavedListsMenu />
      {notifications}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="av-account-trigger" aria-label="Меню аккаунта" title="Меню аккаунта"><UserRound size={17}/><ChevronDown size={13}/></button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={6}>
          <DropdownMenuItem asChild><Link to="/admin?sub=profile"><UserRound size={16}/>Профиль администратора</Link></DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onLogout} data-testid="logout-button"><LogOut size={16}/>Выйти</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  </>;
};

export const AttentionBlock = () => {
  const data = useAdminAttention();
  const [filter,setFilter] = useState('');
  const [limit,setLimit] = useState(15);
  const rows = data?.rows || [];
  const counters = rows.reduce((counts,row) => ({...counts,[row.key]:(counts[row.key] || 0)+1}),{});
  const selected = counters[filter] ? filter : '';
  const visible = selected ? rows.filter(row => row.key === selected) : rows;
  const choose = value => { setFilter(value); setLimit(15); };
  return <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6" data-testid="attention-block">
    <div className="flex items-center gap-3">
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-teal-50 text-teal-800"><ListChecks size={22}/></span>
      <h2 className="text-xl font-bold tracking-tight text-slate-900">Требует внимания</h2>
    </div>
    {data === null ? <p className="mt-4 text-sm text-slate-500" role="status">Загрузка очереди…</p> :
      data === false ? <p className="mt-4 text-sm" role="status">Не удалось загрузить очередь.</p> : <>
      {data.partial && <p className="mt-3 text-sm text-amber-800" role="status">Часть очереди временно недоступна.</p>}
      {!rows.length ? <p className="mt-4 flex items-center gap-2 text-sm text-slate-600" data-testid="attention-empty"><CheckCircle2 size={17} className="text-teal-700"/>{data.partial ? 'В доступных разделах дел нет.' : 'Всё обработано.'}</p> : <>
        <div className="my-4 flex flex-wrap gap-2" aria-label="Фильтр очереди">
          {['',...Object.keys(queueLabels).filter(k => counters[k])].map(key => <button key={key} type="button"
            aria-pressed={selected === key} onClick={() => choose(key)} data-testid={'attention-item-'+(key || 'all')}
            className={'rounded-lg border px-3 py-1.5 text-sm font-medium '+(selected===key?'border-teal-700 bg-teal-700 text-white':'border-slate-200 text-slate-700 hover:bg-slate-50')}>
            {queueLabels[key] || 'Все'} <span className="ml-1 tabular-nums opacity-80" data-testid={'attention-count-'+(key || 'all')}>{key ? counters[key] : rows.length}</span>
          </button>)}
        </div>
        <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_9rem] gap-4 border-y bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 md:grid">
          <span>Обращение</span><span>Ожидание</span><span>Ответственный</span><span>Действие</span>
        </div>
        <ul className="divide-y divide-slate-100">
          {visible.slice(0,limit).map(row => <li key={row.key+row.id} data-testid={'attention-case-'+row.id}
            className="grid gap-x-4 gap-y-2 px-1 py-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_9rem] md:items-center md:px-3">
            <div><strong className="block text-sm text-slate-900">{row.title}</strong>
              {row.subject && <span className="block text-sm text-slate-700">{row.subject}</span>}
              {row.summary && <span className="mt-1 line-clamp-2 break-words text-sm text-slate-500">{row.summary}</span>}</div>
            <span className="flex items-center gap-1.5 text-sm text-slate-700" title={row.since ? new Date(row.since).toLocaleString('ru-RU') : undefined}>
              <Clock3 size={15} className="text-slate-400"/>{waitingTime(row.since)}</span>
            <span className="text-sm text-slate-600"><span className="md:hidden">Ответственный: </span>{row.assignee || 'Не назначен'}</span>
            <Link to={row.to} className="w-fit rounded-lg border border-teal-200 px-3 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-50">{row.action}</Link>
          </li>)}
        </ul>
        {visible.length > limit && <button type="button" className="mt-2 rounded-lg border px-3 py-2 text-sm" onClick={() => setLimit(n=>n+15)}>Показать ещё</button>}
      </>}
    </>}
  </section>;
};
