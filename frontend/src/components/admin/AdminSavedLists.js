import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bookmark, Pin, PinOff, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { nativeSiteFetch } from '../../lib/siteNetwork';
import { useAuth } from '../../context/AuthContext';
import { useFeatures } from '../../context/FeaturesContext';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from '../ui/dropdown-menu';

const endpoint = '/api/admin/work-lists';
const updated = 'avopt:admin-work-lists';
const secondary = 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-teal-500';
const primary = 'rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const samples = [
  ['Оплачено, но не собрано','/admin/orders?sub=orders&operation=paid_open'],
  ['Доставка сегодня','/admin/orders?sub=orders&operation=delivery_today'],
  ['Клиенты ждут цену','/admin/communications?sub=discounts&kind=prices&waiting=1','price_requests'],
];

async function request(method='GET',id='',body) {
  const res=await nativeSiteFetch(endpoint+(id?'/'+encodeURIComponent(id):''),{method,credentials:'same-origin',cache:'no-store',
    ...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const result=await res.json();
  if (!res.ok) throw new Error(result.detail || 'Не удалось сохранить рабочий список');
  if (method!=='GET') window.dispatchEvent(new CustomEvent(updated,{detail:result}));
  return result;
}

export function SaveAdminList({ href, suggestedName='' }) {
  const [open,setOpen]=useState(false);
  const [name,setName]=useState('');
  const [busy,setBusy]=useState(false);
  const [pinned,setPinned]=useState(true);
  async function save(e) {
    e.preventDefault(); if (busy || !name.trim()) return;
    setBusy(true);
    try { await request('POST','',{name:name.trim(),href,pinned}); toast.success('Рабочий список сохранён'); setOpen(false); }
    catch(err){toast.error(err.message);}
    finally{setBusy(false);}
  }
  return <>
    <button type="button" className={secondary+' inline-flex items-center gap-2'} data-testid="save-admin-filter" onClick={()=>{setName(suggestedName);setPinned(true);setOpen(true);}}><Bookmark size={16}/>Сохранить список</button>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent>
      <DialogTitle>Сохранить рабочий список</DialogTitle>
      <DialogDescription>В список попадут записи, подходящие под текущие фильтры.</DialogDescription>
      <form onSubmit={save} className="space-y-4">
        <label className="grid gap-1 text-sm font-medium">Название<input required maxLength={60} value={name} onChange={e=>setName(e.target.value)} placeholder="Например, заказы без менеджера" className="rounded-lg border p-2" /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={pinned} onChange={e=>setPinned(e.target.checked)}/>Закрепить в шапке</label>
        <button type="submit" className={primary} disabled={busy || !name.trim()}>Сохранить</button>
      </form>
    </DialogContent></Dialog>
  </>;
}

export function AdminSavedListsMenu() {
  const { user } = useAuth();
  const {isEnabled}=useFeatures();
  const [lists,setLists]=useState([]);
  const [error,setError]=useState(false);
  const [manage,setManage]=useState(false);
  const [busy,setBusy]=useState(false);
  const navigate=useNavigate();
  const adminId=user?.role==='admin' && user.id;
  useEffect(()=>{
    if(!adminId) return;
    let stale=false, seq=0;
    const reload=()=>{const call=++seq;request().then(list=>{if(!stale && call===seq){setLists(list);setError(false);}}).catch(()=>{if(!stale && call===seq)setError(true);});};
    const update=(event)=>{seq++;setLists(event.detail);setError(false);};
    reload(); window.addEventListener(updated,update);window.addEventListener('focus',reload);
    return ()=>{stale=true;window.removeEventListener(updated,update);window.removeEventListener('focus',reload);};
  },[adminId]);
  if (!adminId) return null;
  const mutate=async (method,id,payload)=>{
    setBusy(true);
    try { await request(method,id,payload); }
    catch(err){toast.error(err.message);}
    finally{setBusy(false);}
  };
  return <>
    <DropdownMenu><DropdownMenuTrigger asChild><button type="button" aria-label="Рабочие списки" title="Рабочие списки" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-teal-800" data-testid="admin-worklists-menu"><Bookmark size={17}/></button></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-[min(90vw,26rem)]">
        {lists.filter(row=>row.pinned).map(row=><DropdownMenuItem key={row.id} asChild><Link to={row.href} className="break-words"><Pin size={14}/>{row.name}</Link></DropdownMenuItem>)}
        {lists.some(row=>row.pinned) && <DropdownMenuSeparator/>}
        <DropdownMenuItem onSelect={()=>setManage(true)}>Все рабочие списки</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={manage} onOpenChange={setManage}><DialogContent>
      <DialogTitle>Рабочие списки</DialogTitle><DialogDescription>Закреплённые списки открываются из шапки.</DialogDescription>
      <div className="max-h-[62vh] overflow-y-auto space-y-4">
        {error && <p role="alert">Не удалось загрузить сохранённые списки. <button className="underline" onClick={()=>window.dispatchEvent(new Event('focus'))}>Повторить</button></p>}
        <div>{lists.map(row=><div key={row.id} className="flex items-center gap-1 border-b py-2">
          <button type="button" className="min-w-0 flex-1 break-words text-left text-sm font-medium text-teal-800" onClick={()=>{setManage(false);navigate(row.href);}}>{row.name}</button>
          <button type="button" disabled={busy} aria-label={(row.pinned?'Открепить ':'Закрепить ')+row.name} title={row.pinned?'Открепить':'Закрепить'} className="p-2" onClick={()=>mutate('PATCH',row.id,{pinned:!row.pinned})}>{row.pinned?<PinOff size={16}/>:<Pin size={16}/>}</button>
          <button type="button" disabled={busy} aria-label={'Удалить список '+row.name} title="Удалить список" className="p-2 text-slate-500" onClick={()=>mutate('DELETE',row.id)}><Trash2 size={16}/></button>
        </div>)}</div>
        <div><h3 className="mb-2 text-sm font-semibold">Готовые фильтры</h3>
          {samples.filter(([, ,feature])=>!feature||isEnabled(feature)).map(([name,href])=><div key={href} className="flex items-center justify-between gap-1 border-b py-2">
            <button type="button" className="text-left text-sm text-teal-800" onClick={()=>{setManage(false);navigate(href);}}>{name}</button>
            {!lists.some(row=>row.href===href) && <button type="button" aria-label={'Закрепить '+name} className="p-2" disabled={busy} onClick={()=>mutate('POST','',{name,href,pinned:true})}><Pin size={16}/></button>}
          </div>)}
        </div>
      </div>
    </DialogContent></Dialog>
  </>;
}
