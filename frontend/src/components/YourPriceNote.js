import { Handshake } from 'lucide-react';

const until = (iso) => iso ? new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

export const yourPriceHint = (iso) => `Ваша цена. Эта цена действует только на один заказ${iso ? ` до ${until(iso)}` : ' в течение 48 часов'}. На следующий заказ запросите скидку снова.`;

export const YourPriceNote = ({ expiresAt, compact = false, testid }) => (
  <span title={yourPriceHint(expiresAt)} className={`inline-flex items-center gap-1 font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded whitespace-nowrap ${compact ? 'text-[9px] px-1 py-0.5 mt-0.5' : 'text-xs px-2 py-0.5'}`} data-testid={testid}>
    <Handshake className={compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} /> Ваша цена{expiresAt ? ` · до ${until(expiresAt)}` : ''}
  </span>
);
