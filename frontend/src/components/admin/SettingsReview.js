import {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import axios from 'axios';
import {toast} from 'sonner';
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from '../ui/dialog';
import {affectedSettings, describeSettingsRequest, pendingSettingsHistory, syncSettingsHistory, saveSettingsHistory, settingLabel, settingsChanges, settingText} from '../../lib/settingsReview';
import {useAuth} from '../../context/AuthContext';
import {siteRequest} from '../../lib/siteNetwork';

const ReviewContext=createContext(null);
export const useSettingReview=()=>useContext(ReviewContext);

export function ChangesTable({changes, recorded=false}) {
  return <div className="overflow-x-auto rounded-lg border border-slate-200">
    <table className="w-full table-fixed text-left text-sm"><thead className="bg-slate-50 text-slate-600"><tr>
      {['Параметр','Было',recorded?'Стало':'Станет'].map(text=><th key={text} scope="col" className="px-3 py-2">{text}</th>)}
    </tr></thead><tbody>{changes.map(row=><tr key={row.key} className="border-t align-top">
      <th scope="row" className="break-words px-3 py-2 font-medium">{row.label || settingLabel(row.key)}</th>
      <td className="whitespace-pre-wrap break-words px-3 py-2 text-slate-600">{settingText(row.before)}</td>
      <td className="whitespace-pre-wrap break-words px-3 py-2 font-semibold text-teal-800">{settingText(row.after)}</td>
    </tr>)}</tbody></table></div>;
}

const cancelled=()=>Object.assign(new Error('Сохранение отменено'),{response:{data:{detail:'Сохранение отменено'}},cancelled:true});
export function SettingsReviewScope({directory, opened, flags, user, children}) {
  const [pending,setPending]=useState(null);
  const waiter=useRef(null);
  const context=useRef();
  context.current={directory,opened,flags,user};
  const decide=useCallback(value=>{
    waiter.current?.(value);waiter.current=null;setPending(null);
  },[]);
  useEffect(()=>()=>{waiter.current?.(false);waiter.current=null;},[]);
  const run=useCallback(async ({feature,before,after,labels,refresh,audience},apply)=>{
    const {flags,user}=context.current;
    const changes=settingsChanges(before,after,labels);
    if (!changes.length) return apply();
    if (waiter.current) throw cancelled();
    const affected=audience || affectedSettings(feature.key,flags,before,after);
    const accepted=await new Promise(resolve=>{
      waiter.current=resolve;
      setPending({feature,changes,audience:affected});
    });
    if (!accepted) throw cancelled();
    if (refresh && JSON.stringify(before)!==JSON.stringify((await refresh())?.before)) {
      throw Object.assign(new Error('Настройка уже изменилась'),{response:{data:{detail:'Настройка уже изменилась. Проверьте новые значения.'}}});
    }
    const result=await apply();
    if (!result || result.status == null || result.status < 400) {
      try {
        const saved=await saveSettingsHistory({id:crypto.randomUUID(),at:new Date().toISOString(),actor_id:user.id,actor:user.name || user.email,feature:feature.key,title:feature.title,audience:affected,changes});
        if (saved==='queued') toast.warning('Настройки сохранены. Для записи в журнал оставьте вкладку открытой до восстановления связи.');
        if (saved==='failed') toast.error('Настройки сохранены, но запись в журнал выполнить не удалось.');
      } catch { toast.warning('Настройки сохранены. Не удалось подтвердить запись в журнал.'); }
    }
    return result;
  },[]);
  useEffect(()=>{
    const id=axios.interceptors.request.use(config=>{
      const method=(config.method || 'get').toLowerCase();
      if (['get','head','options'].includes(method)) return config;
      const path=new URL(axios.getUri(config),window.location.origin).pathname;
      const toggle=/\/admin\/features\/([^/]+)$/.exec(path);
      const {opened,directory}=context.current;
      const feature=toggle ? directory.find(f=>f.key===toggle[1]) : opened;
      if (!feature || !path.includes('/api/') || config.data instanceof FormData) return config;
      const wrapped=axios.getAdapter(config.adapter || axios.defaults.adapter);
      const body=typeof config.data==='string' ? JSON.parse(config.data || '{}') : config.data || {};
      config.adapter=async request=>{
        const lookup=()=>describeSettingsRequest(path,method,body);
        const snapshot=await lookup();
        if (!snapshot) return wrapped(request);
        return run({feature,...snapshot,refresh:lookup},()=>wrapped(request));
      };
      return config;
    });
    return ()=>axios.interceptors.request.eject(id);
  },[run]);
  useEffect(()=>{
    const sync=()=>syncSettingsHistory(user.id);
    sync();window.addEventListener('online',sync);
    return ()=>window.removeEventListener('online',sync);
  },[user.id]);
  const localReview=useCallback(({before,after,labels,refresh,audience},apply)=>{
    const feature=context.current.opened;
    return feature ? run({feature,before,after,labels,refresh,audience},apply) : apply();
  },[run]);
  return <ReviewContext.Provider value={localReview}>{children}
    <Dialog open={!!pending} onOpenChange={open=>{if(!open)decide(false);}}>
      <DialogContent className="z-[100] max-h-[86vh] overflow-y-auto rounded-2xl sm:max-w-2xl" data-testid="settings-preview-dialog">
        <DialogHeader><DialogTitle>Предпросмотр изменений</DialogTitle><DialogDescription>{pending?.feature.title}</DialogDescription></DialogHeader>
        {pending && <><p className="text-sm text-slate-700"><strong>Кого затронет изменение</strong><br/>{pending.audience}</p><ChangesTable changes={pending.changes}/></>}
        <DialogFooter className="gap-2">
          <button type="button" onClick={()=>decide(false)} className="rounded-lg border px-4 py-2 text-sm font-semibold">Вернуться к настройкам</button>
          <button type="button" onClick={()=>decide(true)} data-testid="settings-preview-apply" className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white">Применить изменения</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </ReviewContext.Provider>;
}

export function SettingsHistory() {
  const {user}=useAuth();
  const [rows,setRows]=useState([]);
  const [remoteMore,setRemoteMore]=useState(false);
  const [page,setPage]=useState(1);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(true);
  const [visible,setVisible]=useState(10);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true;
    async function load(){
      try {
        await syncSettingsHistory(user.id);
        const remote=await siteRequest('/api/admin/settings-history?page='+page);
        if (!active) return;
        const local=page===1 ? pendingSettingsHistory(user.id) : [];
        const merged=new Map(local.map(row=>[row.id,{...row,pending:true}]));
        for (const row of remote.data?.rows || []) merged.set(row.id,row);
        setRows([...merged.values()].sort((a,b)=>b.at.localeCompare(a.at)));
        setRemoteMore(Boolean(remote.data?.more));setVisible(10);
        setError(remote.status===200?'':'Не удалось получить общий журнал настроек.');
      } catch {if(active)setError('Не удалось загрузить журнал настроек.');}
      finally {if(active)setBusy(false);}
    }
    load();window.addEventListener('online',load);window.addEventListener('avopt-settings-reviewed',load);
    return ()=>{active=false;window.removeEventListener('online',load);window.removeEventListener('avopt-settings-reviewed',load);};
  },[retry,page,user.id]);
  return <section id="settings-history" className="rounded-xl border bg-white p-4 sm:p-5" data-testid="settings-history">
    <h3 className="font-bold text-slate-900">История настроек сайта</h3>
    {error && <p role="alert" className="mt-3 text-sm text-amber-800">{error} <button className="underline" onClick={()=>setRetry(n=>n+1)}>Повторить</button></p>}
    {!rows.length && <p className="mt-2 text-sm text-slate-600">{busy?'Загрузка…':'Подтверждённые изменения появятся здесь после сохранения.'}</p>}
    {rows.slice(0,visible).map(row=><details className="mt-3 border-t pt-3" key={row.id}><summary className="cursor-pointer text-sm font-semibold">{row.title}<span className="ml-2 font-normal text-slate-600">{new Date(row.local_at || row.at).toLocaleString('ru-RU')} · {row.actor}{row.pending?' · Ожидает синхронизации':''}</span></summary>
      <div className="mt-2 space-y-2">{row.audience && <p className="text-sm text-slate-600">{row.audience}</p>}<ChangesTable changes={row.changes} recorded/></div>
    </details>)}
    {rows.length>visible && <button className="mt-3 text-sm font-semibold text-teal-700" onClick={()=>setVisible(n=>n+10)}>Показать ещё</button>}
    {(page>1 || remoteMore && visible>=rows.length) && <div className="mt-4 flex gap-3 text-sm font-semibold text-teal-700">
      {page>1 && <button onClick={()=>setPage(n=>n-1)}>Предыдущие изменения</button>}
      {remoteMore && <button onClick={()=>setPage(n=>n+1)}>Следующие изменения</button>}
    </div>}
  </section>;
}
