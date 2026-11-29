import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, CheckCircle2, Loader2, MessageCircle, X } from 'lucide-react';
import axios from 'axios';

const endpoint = (process.env.REACT_APP_BACKEND_URL || '') + '/api/shop/finder-handoff';

function errorMessage(err, fallback) {
  const detail = err.response?.data?.detail;
  return typeof detail === 'string' ? detail : fallback;
}

async function resizePhoto(file) {
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) throw new Error('Выберите JPG, PNG или WebP до 12 МБ');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    let limit = 1100;
    while (limit >= 280) {
      const scale = Math.min(1, limit / Math.max(img.width,img.height));
      canvas.width = Math.max(1,Math.round(img.width*scale));
      canvas.height = Math.max(1,Math.round(img.height*scale));
      ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const data = canvas.toDataURL('image/jpeg', 0.8);
      if (data.length <= 128000) return {name:file.name,data};
      limit = Math.floor(limit * .78);
    }
    throw new Error('Не удалось уменьшить фотографию. Выберите другой снимок.');
  } finally { URL.revokeObjectURL(url); }
}

export function FinderHandoff({form, vehicle, results, selected, viewed, accountId, searching}) {
  const [manager,setManager] = useState(undefined);
  const [photos,setPhotos] = useState([]);
  const [photosAllowed,setPhotosAllowed] = useState(false);
  const [preparing,setPreparing] = useState(false);
  const [busy,setBusy] = useState(false);
  const [sent,setSent] = useState(false);
  const [error,setError] = useState('');
  const [retry,setRetry] = useState(0);
  const token = useRef();
  const fileInput = useRef();
  const sending = useRef(false);
  const version = useRef(0);
  useEffect(() => {
    let live = true;
    setManager(undefined); setError('');
    axios.get(endpoint).then(r => {
      if (!live) return;
      setManager(r.data.manager);
      setPhotosAllowed(r.data.photos_allowed);
      if (!r.data.photos_allowed) setPhotos(current => current.length ? [] : current);
    }).catch(err => { if (live) setError(errorMessage(err, 'Не удалось загрузить получателя')); });
    return () => { live = false; };
  },[accountId,retry]);
  useEffect(() => {
    version.current++;
    token.current = null;
    setSent(false);
  },[form,vehicle,results,photos,selected,viewed,accountId]);
  async function addPhotos(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    if (photos.length + files.length > 3) { setError('Можно прикрепить до трёх фото'); return; }
    setPreparing(true);setError('');
    try {
      const images = await Promise.all(files.map(resizePhoto));
      setPhotos(p => [...p,...images]);
    } catch(err) {setError(err.message || 'Не удалось открыть фото');}
    finally { setPreparing(false); }
  }
  async function send() {
    if (sending.current || !manager) return;
    sending.current = true;
    setBusy(true);setError('');
    const current = version.current;
    try {
      token.current ||= crypto.randomUUID();
      const ordered = [...results].sort((a,b)=> Number(selected.includes(b.id)||viewed.includes(b.id)) - Number(selected.includes(a.id)||viewed.includes(a.id)));
      await axios.post(endpoint, {
        key:token.current,manager_id:manager.id,form,
        vehicle_id:vehicle?.id || undefined,
        photos:photos.map(({data})=>({data})),
        candidates:ordered.slice(0,120).map(p=>({id:p.id,selected:selected.includes(p.id),viewed:viewed.includes(p.id)})),
      });
      if (current === version.current) setSent(true);
    } catch(err) {
      if (err.response?.status === 409) setRetry(v => v+1);
      setError(errorMessage(err, 'Не удалось передать подбор'));
    }
    finally {sending.current=false;setBusy(false);}
  }
  return <section className="mt-5 rounded-2xl border border-teal-200 bg-white px-5 py-4 sm:px-6" data-testid="finder-handoff">
    <h2 className="flex items-center gap-2 font-semibold text-slate-900"><MessageCircle className="h-5 w-5 text-teal-700"/>Проверить с менеджером</h2>
    <p className="mt-1 text-sm text-slate-600">{manager ? 'Получатель — '+manager.name+'. В чат попадут ваш запрос, данные техники, фото и варианты из подбора.' : manager === null ? 'Персональный менеджер пока не назначен.' : 'Загружаем получателя…'}</p>
    {manager && <>
      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={addPhotos} data-testid="finder-photo-input"/>
      {!!photos.length && <div className="mt-3 flex flex-wrap gap-3">{photos.map((p,i)=><div key={i} className="relative">
        <img src={p.data} alt={'Фото детали '+(i+1)} className="h-16 w-20 rounded-lg border object-cover"/>
        <button type="button" disabled={busy} onClick={()=>setPhotos(all=>all.filter((_,j)=>i!==j))} aria-label={'Убрать фото '+(i+1)} className="absolute -right-1 -top-1 rounded-full border bg-white p-1 text-slate-700"><X size={13}/></button>
      </div>)}</div>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={send} disabled={busy || preparing || sent || searching || (!photos.length && !Object.values(form).some(x=>x.trim()))} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50" data-testid="finder-handoff-send">
          {busy ? <Loader2 size={16} className="animate-spin"/> : sent ? <CheckCircle2 size={16}/> : <MessageCircle size={16}/>}
          {sent ? 'Передано менеджеру' : busy ? 'Передаём…' : 'Передать подбор менеджеру'}
        </button>
        {sent ? <Link to="/contact" className="text-sm font-semibold text-teal-700 underline">Открыть чат</Link> : photosAllowed &&
          <button type="button" onClick={()=>fileInput.current?.click()} disabled={photos.length>=3 || preparing || busy} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Camera size={16}/>{preparing ? 'Обработка…' : 'Добавить фото'}</button>}
      </div>
    </>}
    {error && <p className="mt-2 text-sm text-red-700" role="alert">{error} {manager===undefined && <button type="button" className="underline" onClick={()=>setRetry(n=>n+1)}>Повторить</button>}</p>}
  </section>;
}

export function FinderPhotos({message}) {
  const [images,setImages] = useState([]);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [expanded,setExpanded] = useState(null);
  const meta = message.finder;
  if (!meta?.photo_ids?.length) return null;
  async function open() {
    setError('');setBusy(true);
    try {
      const items = await Promise.all(meta.photo_ids.map(async id=>{
        const r = await axios.get(endpoint+'/photos/'+encodeURIComponent(meta.thread_id)+'/'+encodeURIComponent(id));
        return r.data.data;
      }));
      setImages(items);
    } catch(err) {
      setError(errorMessage(err, 'Не удалось открыть фото'));
    } finally {setBusy(false);}
  }
  return <div className="mt-2">
    {images.length ? <div className="flex flex-wrap gap-2">{images.map((src,i)=><button key={i} type="button" className="rounded-lg border" aria-label={'Увеличить фото '+(i+1)} onClick={()=>setExpanded(i)}><img src={src} alt={'Фото детали '+(i+1)} className="h-14 w-16 rounded-lg object-cover"/></button>)}</div> :
      <button className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold" type="button" disabled={busy} onClick={open}><Camera size={14}/>{busy ? 'Загрузка…' : 'Фото ('+meta.photo_ids.length+')'}</button>}
    {error && <p role="alert" className="text-xs">{error}</p>}
    {expanded!==null && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/90 p-4" role="dialog" aria-label="Фотография детали" onClick={()=>setExpanded(null)} onKeyDown={e=>{if(e.key==='Escape')setExpanded(null);}}>
      <img className="max-h-full max-w-full object-contain" src={images[expanded]} alt={'Фото детали '+(expanded+1)}/>
      <button type="button" autoFocus className="absolute right-4 top-4 rounded-full bg-white p-2 text-slate-800" aria-label="Закрыть фото" onClick={()=>setExpanded(null)}><X size={18}/></button>
    </div>}
  </div>;
}
