import { useEffect } from 'react';
import { motion } from 'framer-motion';
import { useLive } from '../../lib/live';
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '../ui/drawer';

export const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
export const rub = n => `${Math.round(Number(n) || 0).toLocaleString('ru-RU')} ₽`;
export const shortDate = d => d ? new Date(d).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
export const orderNo = o => o.order_number || o.id.slice(0, 8).toUpperCase();

export const ORDER_STATUS = {
  pending: ['Новый', 'bg-amber-50 text-amber-800 border-amber-200'],
  processing: ['В работе', 'bg-sky-50 text-sky-700 border-sky-200'],
  partially_fulfilled: ['Частично', 'bg-violet-50 text-violet-700 border-violet-200'],
  completed: ['Выполнен', 'bg-emerald-50 text-emerald-700 border-emerald-200'],
  cancelled: ['Отменён', 'bg-rose-50 text-rose-700 border-rose-200'],
};
export const PAY_STATUS = {
  paid: ['Оплачен', 'bg-emerald-50 text-emerald-800 border-emerald-200'],
  unpaid: ['Не оплачен', 'bg-orange-50 text-orange-800 border-orange-200'],
  awaiting_payment: ['Ждёт оплаты', 'bg-orange-50 text-orange-800 border-orange-200'],
  awaiting_confirmation: ['Проверить оплату', 'bg-amber-50 text-amber-800 border-amber-200'],
  pending: ['Ждёт оплаты', 'bg-orange-50 text-orange-800 border-orange-200'],
};

export function Badge({ map, value, testid }) {
  const [label, cls] = map[value] || [value || '—', 'bg-slate-50 text-slate-600 border-slate-200'];
  return <span data-testid={testid} className={`inline-flex h-6 items-center rounded-full border px-2.5 text-[11px] font-semibold ${cls}`}>{label}</span>;
}

export function Card({ children, onClick, testid, className = '' }) {
  const Tag = onClick ? motion.button : motion.div;
  return <Tag type={onClick ? 'button' : undefined} whileTap={onClick ? { scale: 0.98 } : undefined} onClick={onClick} data-testid={testid}
    className={`block w-full rounded-2xl border border-slate-200/80 bg-white p-4 text-left shadow-[0_1px_3px_rgba(0,0,0,0.05)] sm:p-5 ${className}`}>{children}</Tag>;
}

export function Chips({ items, value, onChange, testid }) {
  return <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:-mx-6 sm:px-6" data-testid={testid}>
    {items.map(([id, label, count]) => <button key={id} type="button" onClick={() => onChange(id)} data-testid={`${testid}-${id}`}
      className={`h-10 shrink-0 rounded-full border px-4 text-xs font-semibold transition-colors ${value === id ? 'border-[#08775f] bg-[#08775f] text-white' : 'border-slate-200 bg-white text-slate-700'}`}>
      {label}{count != null && <span className="ml-1.5 opacity-70">{count}</span>}
    </button>)}
  </div>;
}

export function SearchField({ value, onChange, placeholder, testid }) {
  return <input type="search" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} data-testid={testid}
    className="h-12 w-full rounded-xl border border-slate-200 bg-white px-4 text-base outline-none focus:border-[#08775f] focus:ring-2 focus:ring-[#08775f]/15"/>;
}

export function Skeletons({ count = 5 }) {
  return <div className="space-y-3" role="status" aria-label="Загрузка">
    {Array.from({ length: count }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-200/70"/>)}
  </div>;
}

export function Empty({ text }) {
  return <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500" data-testid="mobile-empty">{text}</p>;
}

export function Sheet({ open, onClose, title, children, testid }) {
  return <Drawer open={open} onOpenChange={v => !v && onClose()}>
    <DrawerContent className="mx-auto max-w-[720px] rounded-t-3xl" data-testid={testid}>
      <DrawerHeader><DrawerTitle className="text-left text-lg">{title}</DrawerTitle></DrawerHeader>
      <div className="max-h-[70vh] overflow-y-auto px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">{children}</div>
    </DrawerContent>
  </Drawer>;
}

export function ActionBar({ children }) {
  return <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom,0px))] z-40 mx-auto max-w-[720px] border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur-md">
    <div className="flex gap-3">{children}</div>
  </div>;
}

export const primaryBtn = 'h-12 flex-1 rounded-xl bg-[#08775f] px-4 text-sm font-semibold text-white active:bg-[#065e4b] disabled:opacity-50';
export const secondaryBtn = 'h-12 flex-1 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 active:bg-slate-50';

export function useLiveNow(fn, ms) {
  useEffect(() => { fn(); }, [fn]);
  useLive(fn, ms);
}
