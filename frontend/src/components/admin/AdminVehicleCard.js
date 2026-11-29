import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Truck } from 'lucide-react';
import { nativeSiteFetch } from '../../lib/siteNetwork';

export default function AdminVehicleCard() {
  const [params] = useSearchParams();
  const id = params.get('vehicle');
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    nativeSiteFetch('/api/admin/workspace/vehicles?id=' + encodeURIComponent(id), {
      credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw Error('vehicle');
      const data = await response.json();
      if (!controller.signal.aborted) setResult({id, data});
    }).catch(() => { if (!controller.signal.aborted) setResult({id, error:true}); });
    return () => controller.abort();
  }, [id]);
  if (!id) return null;
  const data = result?.id === id ? result.data : null;
  return <section className="rounded-xl border border-teal-200 bg-white p-4" data-testid="admin-vehicle-card">
    {data ? <><h3 className="flex items-center gap-2 font-semibold"><Truck size={19} className="text-teal-700"/>{data.name}</h3>
      <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-sm">
        {[['VIN',data.vin],['Госномер',data.plate],['Год',data.year],['Аккаунт',data.account_name],['Владелец техники',data.contact_name]].filter(([,v]) => v).map(([k,v]) =>
          <div key={k}><dt className="text-slate-500">{k}</dt><dd className="font-semibold text-slate-800">{v}</dd></div>)}
      </dl></> : <p role="status">{result?.id === id && result.error ? 'Техника недоступна.' : 'Загрузка техники…'}</p>}
  </section>;
}
