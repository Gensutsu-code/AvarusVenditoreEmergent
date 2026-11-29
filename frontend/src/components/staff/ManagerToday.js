import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { ArrowRight, CalendarDays, ClipboardList, ListTodo, MessagesSquare } from 'lucide-react';
import { loadManagerChats } from '../../lib/managerChats';
import { dueTasks, managerDay, openOrders, orderStatusLabel, unreadChats } from '../../lib/managerToday';
import { money } from './ManagerStats';

const API = `${process.env.REACT_APP_BACKEND_URL || ''}/api/manager`;
const dayFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', weekday: 'long', timeZone: 'Europe/Moscow' });
const timeFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' });
const previewLimit = 5;

function Queue({ id, title, Icon, color, empty, linkLabel, state, rows, children, retry }) {
  const [showAll, setShowAll] = useState(false);
  const visibleRows = showAll ? rows : rows.slice(0, previewLimit);
  return (
    <section aria-labelledby={'today-' + id} data-testid={'today-' + id + '-queue'} className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
        <span className={'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ' + color}><Icon size={19} aria-hidden="true" /></span>
        <h3 id={'today-' + id} className="text-base font-bold text-slate-900">{title}</h3>
        {state?.data && !state.error && <span className="ml-auto rounded-full bg-slate-100 px-2.5 py-0.5 text-sm font-semibold tabular-nums text-slate-600">{rows.length}</span>}
      </header>
      <div className="flex-1 px-5">
        {state?.error ? <div className="py-6 text-sm text-slate-600" role="status">Не удалось обновить список. <button onClick={retry} className="font-semibold text-teal-700 underline">Повторить</button></div>
          : !state?.data ? <p role="status" className="py-6 text-sm text-slate-500">Загрузка…</p>
          : rows.length === 0 ? <p className="py-6 text-sm text-slate-600">{empty}</p>
          : <ul className="divide-y divide-slate-100">{visibleRows.map(row => <li key={row.id}>{children(row)}</li>)}</ul>}
        {!state?.error && rows.length > previewLimit && <button className="mb-3 text-sm font-semibold text-teal-700" onClick={() => setShowAll(v => !v)}>{showAll ? 'Свернуть список' : 'Показать ещё ' + (rows.length - previewLimit)}</button>}
      </div>
      <Link to={'/manager?tab=' + id} className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-sm font-semibold text-teal-700 transition-colors hover:bg-teal-50">{linkLabel}<ArrowRight size={16} aria-hidden="true" /></Link>
    </section>
  );
}

function QueueRow({ tab, param, rowId, title, description, note, urgent }) {
  const query = new URLSearchParams({ tab, [param]: rowId });
  return <Link to={'/manager?' + query} className="group block rounded-md py-3 focus-visible:outline-teal-600">
    <span className="block break-words text-sm font-semibold text-slate-900 group-hover:text-teal-700">{title}</span>
    {description && <span className="mt-0.5 block break-words text-xs text-slate-600">{description}</span>}
    {note && <span className={'mt-1 block text-xs font-medium ' + (urgent ? 'text-rose-700' : 'text-teal-700')}>{note}</span>}
  </Link>;
}

export default function ManagerToday({ chatEnabled, onTasksLoaded }) {
  const [queues, setQueues] = useState({});
  const [now, setNow] = useState(() => new Date());
  const [revision, setRevision] = useState(0);
  const retry = useCallback(() => setRevision(v => v + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      setNow(new Date());
      const resources = chatEnabled ? ['tasks','chats','orders'] : ['tasks','orders'];
      await Promise.all(resources.map(async key => {
        try {
          const data = key === 'chats' ? await loadManagerChats(controller.signal)
            : (await axios.get(API + '/' + key, { signal: controller.signal })).data;
          if (controller.signal.aborted) return;
          if (!Array.isArray(data)) throw new Error('Unexpected list');
          setQueues(previous => ({ ...previous, [key]: { data } }));
          if (key === 'tasks') onTasksLoaded(data);
        } catch {
          if (!controller.signal.aborted) setQueues(previous => ({ ...previous, [key]: { error: true } }));
        }
      }));
      pending = false;
    }
    refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [chatEnabled, onTasksLoaded, revision]);

  const today = managerDay(now);
  return <section aria-label="Сегодня" data-testid="manager-today">
    <div className="mb-4 flex flex-wrap items-center gap-2 text-slate-700">
      <CalendarDays size={19} className="text-teal-700" aria-hidden="true" />
      <h2 className="font-bold capitalize"><time dateTime={today}>{dayFormat.format(now)}</time></h2>
      <span className="ml-1 text-xs text-slate-500">по Москве</span>
    </div>
    <div className={'grid items-start gap-4 ' + (chatEnabled ? 'lg:grid-cols-3' : 'lg:grid-cols-2')}>
      <Queue id="tasks" title="Задачи на сегодня" Icon={ListTodo} color="bg-teal-50 text-teal-700" state={queues.tasks} rows={dueTasks(queues.tasks?.data || [], today)} empty="На сегодня задач нет. Просроченных тоже нет." linkLabel="Все задачи" retry={retry}>
        {task => <QueueRow tab="tasks" param="task" rowId={task.id} title={task.text} description={task.client_name}
          urgent={task.due_date < today} note={task.due_date < today ? 'Просрочено · ' + task.due_date.split('-').reverse().join('.') : 'Срок сегодня'} />}
      </Queue>
      {chatEnabled && <Queue id="chats" title="Непрочитанные чаты" Icon={MessagesSquare} color="bg-sky-50 text-sky-700" state={queues.chats} rows={unreadChats(queues.chats?.data || [])} empty="Непрочитанных сообщений от клиентов нет." linkLabel="Все чаты" retry={retry}>
        {chat => <QueueRow tab="chats" param="chat" rowId={chat.id} title={chat.user_name || 'Клиент'} description={chat.last_text}
          note={'Непрочитанных: ' + chat.unread + (Number.isFinite(Date.parse(chat.updated_at)) ? ' · ' + timeFormat.format(new Date(chat.updated_at)) : '')} />}
      </Queue>}
      <Queue id="orders" title="Заказы в работе" Icon={ClipboardList} color="bg-violet-50 text-violet-700" state={queues.orders} rows={openOrders(queues.orders?.data || [])} empty="У закреплённых клиентов нет заказов в работе." linkLabel="Все заказы" retry={retry}>
        {order => <QueueRow tab="orders" param="order" rowId={order.id} title={'Заказ № ' + order.id.slice(0,8).toUpperCase()} description={order.client_name}
          note={orderStatusLabel(order.status) + ' · ' + money(order.total)} />}
      </Queue>
    </div>
  </section>;
}
