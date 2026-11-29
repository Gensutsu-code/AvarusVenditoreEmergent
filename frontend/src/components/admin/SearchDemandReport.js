import { useEffect, useState } from 'react';
import { PackageSearch } from 'lucide-react';
import { nativeSiteFetch } from '../../lib/siteNetwork';

const sources = { header:'Шапка', catalog:'Каталог', finder:'Подбор' };
const day = millis => new Date(millis + 3 * 3600_000).toISOString().slice(0, 10);
const today = () => day(Date.now());
const since = days => day(Date.now() - (days - 1) * 86400_000);
const displayDate = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow'});
const fieldClass = 'mt-1 block min-w-0 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 dark:border-slate-600 dark:bg-slate-900 dark:text-white';
const buttonClass = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:border-teal-500 disabled:opacity-40 dark:border-slate-600 dark:text-slate-100';

export default function SearchDemandReport() {
  const [from,setFrom]=useState(()=>since(30));
  const [to,setTo]=useState(today);
  const [source,setSource]=useState('all');
  const [page,setPage]=useState(1);
  const [report,setReport]=useState(null);
  const [error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  const valid=Boolean(from && to && from<=to);
  useEffect(()=>{
    if (!valid) return;
    const controller=new AbortController();
    setReport(null);
    setError('');
    const params=new URLSearchParams({from,to,source,page});
    (async()=>{
      try {
        const response=await nativeSiteFetch('/api/admin/analytics/search-misses?'+params,{credentials:'same-origin',cache:'no-store',signal:controller.signal});
        const body=await response.json();
        if (!response.ok) throw new Error(body.detail || 'Не удалось открыть отчёт');
        if (!controller.signal.aborted) setReport(body);
      } catch (problem) {
        if (!controller.signal.aborted) setError(problem.message || 'Не удалось открыть отчёт');
      }
    })();
    return ()=>controller.abort();
  },[from,to,source,page,retry,valid]);
  function period(days) { setFrom(since(days));setTo(today());setPage(1); }
  const lastPage=report?Math.max(1,Math.ceil(report.groups/report.limit)):1;
  return <section data-testid="search-demand-report" className="rounded-2xl border border-slate-200 bg-white p-4 text-slate-800 sm:p-6 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
    <h2 className="text-xl font-bold">Что искали и не нашли</h2>
    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Завершённые поиски клиентов без единого совпадения. В каталоге учитываются и найденные аналоги.</p>
    <div className="my-5 flex flex-wrap items-end gap-3">
      <label className="text-sm font-medium">С <input aria-label="Начало периода" type="date" value={from} max={to||today()} onChange={e=>{setFrom(e.target.value);setPage(1);}} className={fieldClass}/></label>
      <label className="text-sm font-medium">По <input aria-label="Конец периода" type="date" value={to} min={from} max={today()} onChange={e=>{setTo(e.target.value);setPage(1);}} className={fieldClass}/></label>
      <label className="text-sm font-medium">Источник <select value={source} className={fieldClass} onChange={e=>{setSource(e.target.value);setPage(1);}}><option value="all">Все источники</option>{Object.entries(sources).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
      <div className="flex gap-1">{[7,30,90].map(n=><button key={n} type="button" className={buttonClass} aria-pressed={from===since(n)&&to===today()} onClick={()=>period(n)}>{n} дней</button>)}</div>
    </div>
    {!valid?<p role="alert">Укажите период, в котором дата окончания не раньше даты начала.</p>:error?<div role="alert"><p>{error}</p><button type="button" className={buttonClass+' mt-2'} onClick={()=>setRetry(x=>x+1)}>Повторить</button></div>:!report?<p role="status">Загружаем отчёт…</p>:!report.events?
      <div className="rounded-xl bg-slate-50 p-6 text-center dark:bg-slate-800"><PackageSearch size={30} className="mx-auto mb-2 text-teal-700" aria-hidden="true"/><strong>За выбранный период запросов без результата пока нет</strong><p className="mt-1 text-sm">Данные появляются после поиска в каталоге, шапке или подборе.</p></div>:
      <>
        <p className="mb-4 text-sm" aria-live="polite">Поисков без результата <strong>{report.events}</strong> · Разных распознанных запросов <strong>{report.terms}</strong></p>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b text-slate-500"><tr>{['Артикул или запрос','Поисков','Источник','Последний поиск'].map(name=><th key={name} className="px-2 py-3">{name}</th>)}</tr></thead>
          <tbody>{report.rows.map(row=><tr key={row.label} className="border-b border-slate-100 dark:border-slate-700">
            <td className="px-2 py-3 font-semibold">{row.label}</td><td className="px-2 py-3">{row.count}</td>
            <td className="px-2 py-3">{Object.entries(sources).filter(([k])=>row[k]>0).map(([k,n])=>n+' ('+row[k]+')').join(', ')}</td><td className="px-2 py-3 whitespace-nowrap">{displayDate(row.last_day)}</td>
          </tr>)}</tbody></table></div>
        {lastPage>1&&<div className="mt-3 flex items-center gap-3"><button className={buttonClass} type="button" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Назад</button><span>{page} из {lastPage}</span><button type="button" className={buttonClass} disabled={page>=lastPage} onClick={()=>setPage(p=>p+1)}>Далее</button></div>}
        <p className="mt-4 text-sm text-slate-500">В описаниях сохраняются только распознанные названия и артикулы. Личные или нераспознанные запросы объединены в строку «Прочие запросы». Даты указаны по Москве.</p>
      </>}
  </section>;
}
