import { useState } from 'react';
import { DeliveryTab } from './SettingsTab';
import AdminWarehousePage from '../../pages/AdminWarehousePage';
import { useTheme } from '../../context/ThemeContext';

export function WarehouseMapFeatureSettings() {
  return <AdminWarehousePage sub="map-settings" />;
}

export function WarehouseFeatureSettings() {
  return <AdminWarehousePage sub="stock-settings" />;
}

export function DeliveryFeatureSettings() {
  const { isDark } = useTheme();
  const [section, setSection] = useState('cost');
  return (
    <div className="space-y-4">
      <div role="group" aria-label="Параметры доставки" className="flex flex-wrap gap-2">
        {[['cost', 'Стоимость'], ['timing', 'Сроки и статусы']].map(([id, name]) => (
          <button type="button" key={id} aria-pressed={section === id} onClick={() => setSection(id)}
            className={'rounded-lg border px-3 py-2 text-sm font-semibold ' + (section === id ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-slate-200')}>
            {name}
          </button>
        ))}
      </div>
      {section === 'cost' ? <DeliveryTab isDark={isDark} /> : <AdminWarehousePage sub="delivery" />}
    </div>
  );
}
