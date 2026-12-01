import { useEffect, useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { Warehouse, Sparkles, Loader2, Check } from 'lucide-react';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const fmt = (n) => (n == null ? '—' : `${new Intl.NumberFormat('ru-RU').format(n)} ₽`);

// Read-only: prices and stock per warehouse come from goods receipts
export const ProductOffersPanel = ({ productId }) => {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    if (!productId) return;
    axios.get(`${API}/admin/products/${productId}/offers`).then((r) => setRows(r.data)).catch(() => setRows([]));
  }, [productId]);
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3" data-testid="product-offers-panel">
      <p className="text-xs font-semibold uppercase text-teal-700 flex items-center gap-1.5"><Warehouse className="w-4 h-4" />Цены и наличие по складам</p>
      <p className="text-[11px] text-slate-500 mt-0.5 mb-2">Цены (розница, опт, закупка, минимум) и склад задаются при оформлении <b>приёмки</b> в разделе «Склад». Срок доставки берётся из настроек склада.</p>
      {!productId ? <p className="text-xs text-slate-400">Сохраните товар и оформите приёмку, чтобы появились цены.</p>
        : rows == null ? <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
        : rows.length === 0 ? <p className="text-xs text-slate-400" data-testid="product-offers-empty">Товар ещё не поступал ни на один склад — клиенты видят «Нет в наличии».</p>
        : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-slate-400 uppercase"><tr><th className="text-left py-1">Склад</th><th className="text-right">Остаток</th><th className="text-right">Розница</th><th className="text-right">Опт</th><th className="text-right">Закуп.</th><th className="text-right">Мин.</th><th className="text-right">Доставка</th></tr></thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.warehouse_id} className="border-t border-slate-200" data-testid={`product-offer-row-${o.warehouse_id}`}>
                    <td className="py-1.5 font-medium text-slate-700">{o.warehouse_name}<span className="text-slate-400 font-normal"> · {o.region}</span></td>
                    <td className={`text-right font-semibold ${o.quantity > 0 ? 'text-emerald-600' : 'text-slate-400'}`}>{o.quantity} шт.</td>
                    <td className="text-right font-semibold text-slate-800">{fmt(o.price)}</td>
                    <td className="text-right text-indigo-600">{fmt(o.wholesale_price)}</td>
                    <td className="text-right text-amber-600">{fmt(o.purchase_price)}</td>
                    <td className="text-right text-rose-600">{fmt(o.min_price)}</td>
                    <td className="text-right text-slate-500 whitespace-nowrap">{o.delivery_own.days_min}–{o.delivery_own.days_max} / {o.delivery_other.days_min}–{o.delivery_other.days_max} дн.</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </div>
  );
};

// AI suggests cross numbers; the admin ticks what to keep
export const AiCrossArticles = ({ product, categoryName, onApply }) => {
  const [loading, setLoading] = useState(false);
  const [found, setFound] = useState(null);
  const [picked, setPicked] = useState({});
  const run = async () => {
    if (!product.article) { toast.error('Сначала укажите артикул'); return; }
    setLoading(true); setFound(null);
    try {
      const r = await axios.post(`${API}/admin/ai/cross-articles`, { name: product.name || product.article, article: product.article, manufacturer: product.manufacturer || '', cross_articles: product.cross_articles || '', category: categoryName || '' });
      setFound(r.data);
      setPicked(Object.fromEntries(r.data.articles.map((a) => [a.number, true])));
      if (!r.data.articles.length) toast.info('ИИ не нашёл новых кросс-номеров');
    } catch (e) { toast.error(e.response?.data?.detail || 'ИИ сейчас недоступен'); } finally { setLoading(false); }
  };
  const apply = () => {
    const add = found.articles.filter((a) => picked[a.number]).map((a) => a.number);
    if (!add.length) return;
    const cur = (product.cross_articles || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
    onApply([...cur, ...add.filter((a) => !cur.includes(a))].join(', '));
    setFound(null);
    toast.success(`Добавлено кросс-номеров: ${add.length}. Не забудьте сохранить товар`);
  };
  return (
    <div className="mt-2">
      <button type="button" onClick={run} disabled={loading} className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 bg-violet-50 border border-violet-200 hover:bg-violet-100 rounded-lg px-3 py-1.5 transition-colors disabled:opacity-60" data-testid="ai-cross-articles-btn">
        {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
        {loading ? 'ИИ ищет аналоги…' : 'Подобрать кросс-номера с ИИ'}
      </button>
      {found?.articles?.length > 0 && (
        <div className="mt-2 rounded-xl border border-violet-200 bg-violet-50/50 p-3" data-testid="ai-cross-articles-result">
          <p className="text-xs font-semibold text-violet-800 mb-1">ИИ предлагает — отметьте проверенные номера:</p>
          {!found.confident && <p className="text-[11px] text-amber-700 mb-1">ИИ не уверен в результате{found.note ? `: ${found.note}` : ''}. Проверьте номера по каталогу.</p>}
          <div className="flex flex-wrap gap-1.5">
            {found.articles.map((a) => (
              <label key={a.number} className={`inline-flex items-center gap-1 text-xs rounded-full border px-2 py-1 cursor-pointer ${picked[a.number] ? 'bg-white border-violet-400 text-violet-800' : 'bg-white/50 border-slate-200 text-slate-400'}`} data-testid={`ai-cross-${a.number}`}>
                <input type="checkbox" className="accent-violet-600" checked={!!picked[a.number]} onChange={() => setPicked({ ...picked, [a.number]: !picked[a.number] })} />
                <span className="font-mono">{a.number}</span>{a.brand && <span className="text-slate-400">{a.brand}</span>}{a.kind === 'oem' && <span className="text-[10px] font-bold text-teal-600">OEM</span>}
              </label>
            ))}
          </div>
          <div className="flex gap-2 mt-2">
            <button type="button" onClick={apply} className="inline-flex items-center gap-1 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-700 rounded-lg px-3 py-1.5" data-testid="ai-cross-apply"><Check className="w-3.5 h-3.5" />Добавить выбранные</button>
            <button type="button" onClick={() => setFound(null)} className="text-xs text-slate-500 hover:underline" data-testid="ai-cross-dismiss">Отмена</button>
          </div>
        </div>
      )}
    </div>
  );
};
