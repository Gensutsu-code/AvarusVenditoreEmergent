import { useRef, useState } from 'react';

export default function ConfirmStoreOrder({amount=0, busy=false, onConfirm}) {
  const [handed,setHanded] = useState(false);
  const [pending,setPending] = useState(false);
  const inFlight = useRef(false);
  async function confirm() {
    if (inFlight.current || busy || (amount > 0 && !handed)) return;
    inFlight.current = true;
    setPending(true);
    try { await onConfirm(amount > 0 ? {certificate_handed_over:true} : {}); }
    finally { inFlight.current = false; setPending(false); }
  }
  return <div className="inline-flex flex-wrap items-center gap-3">
    {amount > 0 && <label className="flex items-center gap-2 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-900">
      <input type="checkbox" checked={handed} disabled={busy || pending} onChange={e=>setHanded(e.target.checked)} className="accent-teal-700"/>
      Сертификат Ozon вложен в заказ · {Number(amount).toLocaleString('ru-RU')} ₽
    </label>}
    <button type="button" className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50" onClick={confirm}
      disabled={busy || pending || (amount > 0 && !handed)}>Подтвердить оплату и выполнение</button>
  </div>;
}
