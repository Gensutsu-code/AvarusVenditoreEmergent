import { useState } from 'react';
import { ChevronDown, Truck, Warehouse, ShoppingCart, PackageSearch } from 'lucide-react';
import { Link } from 'react-router-dom';

const fmt = (n) => new Intl.NumberFormat('ru-RU').format(n || 0);

export const daysLabel = (d) => {
  if (!d) return '';
  const lo = d.days_min, hi = d.days_max;
  const n = hi || lo;
  const word = n % 10 === 1 && n % 100 !== 11 ? 'день' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'дня' : 'дней';
  return lo === hi ? `${lo} ${word}` : `${lo}–${hi} ${word}`;
};

export const DeliveryInfo = ({ delivery, warehouseName, testid, compact = false }) => {
  if (!delivery) return null;
  return (
    <span className={`inline-flex items-center gap-1 font-medium ${delivery.in_region ? 'text-emerald-700' : 'text-amber-700'} ${compact ? 'text-[11px]' : 'text-xs'}`} data-testid={testid}>
      <Truck className="w-3.5 h-3.5 shrink-0" />
      Доставка {daysLabel(delivery)}{warehouseName ? <span className="text-slate-400 font-normal">· {warehouseName}</span> : null}
    </span>
  );
};

export const OutOfStock = ({ productId, compact = false }) => (
  <div className={`flex flex-col gap-1 ${compact ? 'text-[11px]' : 'text-xs'}`} data-testid={`out-of-stock-${productId}`}>
    <span className="font-semibold text-rose-600">Нет в наличии</span>
    <Link to={`/contact?tab=requests&product=${productId}`} onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 text-teal-700 hover:underline font-medium" data-testid={`request-order-link-${productId}`}>
      <PackageSearch className="w-3.5 h-3.5" /> Запросить под заказ
    </Link>
  </div>
);

// Other warehouses: other price and delivery time; opened by the arrow under the card
export const WarehouseOffers = ({ product, onAdd, canBuy = true }) => {
  const [open, setOpen] = useState(false);
  const offers = product?.offers || [];
  if (!offers.length) return null;
  const n = offers.length;
  return (
    <div className="border-t border-dashed border-teal-200 mt-2" onClick={(e) => e.stopPropagation()}>
      <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(!open); }}
        className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-semibold text-teal-700 bg-teal-50/70 hover:bg-teal-100 transition-colors rounded-b-lg"
        aria-expanded={open} data-testid={`offers-toggle-${product.id}`}>
        <Warehouse className="w-3.5 h-3.5" />
        {open ? 'Скрыть варианты' : `Ещё ${n} ${n === 1 ? 'склад' : n < 5 ? 'склада' : 'складов'}: другие сроки и цены`}
        <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${open ? 'rotate-180' : 'animate-bounce'}`} />
      </button>
      {open && (
        <ul className="divide-y divide-slate-100 px-2 pb-2" data-testid={`offers-list-${product.id}`}>
          {offers.map((o) => (
            <li key={o.warehouse_id} className="flex items-center justify-between gap-2 py-2" data-testid={`offer-${product.id}-${o.warehouse_id}`}>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-700 truncate">{o.warehouse_name}{o.region ? `, ${o.region}` : ''}</p>
                <DeliveryInfo delivery={o} compact />
                <p className="text-[11px] text-slate-400">в наличии {o.quantity} шт.</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-sm font-bold text-slate-900" data-testid={`offer-price-${product.id}-${o.warehouse_id}`}>{fmt(o.price)} ₽</span>
                {canBuy && onAdd && (
                  <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); onAdd(o.warehouse_id); }}
                    className="p-1.5 rounded-md bg-teal-600 text-white hover:bg-teal-700 transition-colors" title="В корзину с этого склада" data-testid={`offer-add-${product.id}-${o.warehouse_id}`}>
                    <ShoppingCart className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
