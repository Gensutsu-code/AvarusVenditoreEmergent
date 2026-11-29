import { useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

export function ProductStockThresholds({ items, defaultMin, onChanged }) {
  const [query, setQuery] = useState('');
  const [ids, setIds] = useState(new Set());
  const [mode, setMode] = useState('custom');
  const [quantity, setQuantity] = useState('');
  const [saving, setSaving] = useState(false);
  const search = query.trim().toLowerCase();
  const matches = items.filter(it => [it.name, it.article, it.manufacturer].some(v => String(v ?? '').toLowerCase().includes(search)));
  const selected = items.filter(it => ids.has(it.id));
  const toggle = id => setIds(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const save = async () => {
    if (!selected.length || saving) return;
    const min = mode === 'default' ? null : Number(quantity);
    if (mode === 'custom' && (!quantity.trim() || !Number.isSafeInteger(min) || min < 0)) {
      toast.error('Введите целое число от нуля');
      return;
    }
    setSaving(true);
    try {
      await axios.put(`${API}/admin/warehouse/min-stock`, { product_ids: selected.map(it => it.id), min_stock: min });
      setIds(new Set());
      toast.success('Порог остатка сохранён');
      await onChanged();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Не удалось обновить порог');
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4" data-testid="feature-product-thresholds">
      <h3 className="font-semibold text-slate-800">Пороги по товарам</h3>
      <Input placeholder="Название, артикул или производитель" aria-label="Поиск товара" value={query} onChange={e => setQuery(e.target.value)} />
      <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
        {matches.map(it => (
          <label key={it.id} className="flex items-center gap-3 py-2 text-sm">
            <input type="checkbox" checked={ids.has(it.id)} onChange={() => toggle(it.id)} />
            <span className="flex-1">{it.name}<span className="block text-xs text-slate-500">{it.article}</span></span>
            <span className="text-xs text-slate-600">{it.min_stock == null ? `Общий · ${defaultMin ?? '—'}` : `${it.min_stock} шт.`}</span>
          </label>
        ))}
        {!matches.length && <p className="py-4 text-sm text-slate-500">Товары не найдены</p>}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-slate-600">Порог для выбранных товаров
          <select className="block mt-1 h-10 rounded-lg border bg-white px-2 text-sm" value={mode} onChange={e => setMode(e.target.value)}>
            <option value="custom">Индивидуальный</option><option value="default">Общий для склада</option>
          </select>
        </label>
        {mode === 'custom' && <label className="text-xs text-slate-600">Минимум, шт.
          <Input type="number" min="0" step="1" className="mt-1 w-24" value={quantity} onChange={e => setQuantity(e.target.value)} />
        </label>}
        <Button type="button" disabled={saving || !selected.length} onClick={save}>Применить ({selected.length})</Button>
      </div>
    </section>
  );
}
