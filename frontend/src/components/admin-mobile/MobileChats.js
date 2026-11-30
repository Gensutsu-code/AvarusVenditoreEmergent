import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { toast } from 'sonner';
import { Paperclip, Send, Pin, X } from 'lucide-react';
import { API, shortDate, Card, Chips, SearchField, Skeletons, Empty, useLiveNow } from './ui';

export function MobileChats() {
  const navigate = useNavigate();
  const [chats, setChats] = useState(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const load = useCallback(() => axios.get(`${API}/admin/chats`).then(r => setChats(r.data || [])).catch(() => setChats(c => c || [])), []);
  useLiveNow(load, 15000);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (chats || []).filter(c => (filter === 'all' || c.unread_count > 0)
      && (!q || [c.user_name, c.user_email, c.last_message].some(v => String(v || '').toLowerCase().includes(q))));
  }, [chats, search, filter]);
  const unread = (chats || []).filter(c => c.unread_count > 0).length;
  return <div className="space-y-4" data-testid="mobile-chats">
    <SearchField value={search} onChange={setSearch} placeholder="Клиент или текст сообщения" testid="mobile-chats-search"/>
    <Chips items={[['all', 'Все'], ['unread', 'Без ответа', unread]]} value={filter} onChange={setFilter} testid="mobile-chats-filter"/>
    {!chats ? <Skeletons/> : !rows.length ? <Empty text="Чатов нет"/> :
      <div className="space-y-2">{rows.map(c => <Card key={c.id} onClick={() => navigate(`/admin/communications?sub=chats&chat=${c.id}`)} testid={`mobile-chat-row-${c.id}`} className="flex items-start gap-3 !p-3.5">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#e8f7f0] text-sm font-bold text-[#173b32]">{(c.user_name || '?')[0].toUpperCase()}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2"><span className="truncate text-sm font-semibold text-slate-900">{c.user_name || c.user_email}</span>{c.pinned && <Pin size={13} className="shrink-0 text-slate-400"/>}<span className="ml-auto shrink-0 text-[11px] text-slate-400">{shortDate(c.updated_at)}</span></span>
          <span className={`mt-0.5 block truncate text-sm ${c.unread_count ? 'font-semibold text-slate-800' : 'text-slate-500'}`}>{c.last_message || '—'}</span>
        </span>
        {c.unread_count > 0 && <span className="mt-1 min-w-[22px] rounded-full bg-[#08775f] px-1.5 text-center text-[11px] font-bold leading-[22px] text-white" data-testid={`mobile-chat-unread-${c.id}`}>{c.unread_count}</span>}
      </Card>)}</div>}
  </div>;
}

function Bubble({ message }) {
  const mine = message.sender_type !== 'user';
  return <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
    <div className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm shadow-sm ${mine ? 'rounded-br-md bg-[#08775f] text-white' : 'rounded-bl-md border border-slate-200 bg-white text-slate-800'}`}>
      {message.message_type === 'image' && message.file_url && <img src={message.file_url} alt={message.filename || ''} className="mb-2 max-h-60 rounded-xl object-cover"/>}
      {message.file_url && message.message_type !== 'image' && <a href={message.file_url} target="_blank" rel="noreferrer" className="mb-1 block underline">{message.filename || 'Файл'}</a>}
      {message.text && <p className="whitespace-pre-wrap break-words">{message.text}</p>}
      <p className={`mt-1 text-right text-[10px] ${mine ? 'text-emerald-100' : 'text-slate-400'}`}>{shortDate(message.created_at)}</p>
    </div>
  </div>;
}

export function MobileChatThread({ params, setTitle }) {
  const id = params.get('chat');
  const [messages, setMessages] = useState(null);
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  const count = useRef(0);
  const load = useCallback(() => axios.get(`${API}/admin/chats/${id}/messages`).then(r => setMessages(r.data.messages || [])).catch(() => setMessages(m => m || [])), [id]);
  useLiveNow(load, 8000);
  useEffect(() => {
    axios.get(`${API}/admin/chats`, { params: { chat_id: id } }).then(r => {
      const chat = (r.data || []).find(c => c.id === id);
      if (chat) setTitle?.(chat.user_name || chat.user_email || 'Чат');
    }).catch(() => {});
  }, [id, setTitle]);
  useEffect(() => {
    if (messages && messages.length !== count.current) { count.current = messages.length; end.current?.scrollIntoView({ block: 'end' }); }
  }, [messages]);
  const send = async e => {
    e.preventDefault();
    if (!text.trim() && !file) return;
    setBusy(true);
    try {
      let attachment = {};
      if (file) {
        const form = new FormData(); form.append('file', file);
        const { data } = await axios.post(`${API}/chat/upload`, form);
        attachment = { file_url: data.url, filename: file.name, message_type: data.is_image ? 'image' : data.is_video ? 'video' : 'file' };
      }
      await axios.post(`${API}/admin/chats/${id}/send`, { text: text.trim(), ...attachment });
      setText(''); setFile(null); load();
    } catch (err) { toast.error(err.response?.data?.detail || 'Сообщение не отправлено'); }
    finally { setBusy(false); }
  };
  return <div data-testid="mobile-chat-thread">
    {!messages ? <Skeletons count={4}/> : !messages.length ? <Empty text="Сообщений пока нет"/> :
      <div className="space-y-2.5">{messages.map(m => <Bubble key={m.id} message={m}/>)}<div ref={end} className="h-px scroll-mb-[160px]"/></div>}
    <form onSubmit={send} className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom,0px))] z-40 mx-auto max-w-[720px] border-t border-slate-200 bg-white/95 px-3 py-2.5 backdrop-blur-md" data-testid="mobile-chat-composer">
      {file && <p className="mb-2 flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-1.5 text-xs">{file.name}<button type="button" aria-label="Убрать файл" onClick={() => setFile(null)} className="ml-auto"><X size={14}/></button></p>}
      <div className="flex items-end gap-2">
        <label className="grid h-12 w-12 shrink-0 cursor-pointer place-items-center rounded-xl text-slate-500 active:bg-slate-100" aria-label="Прикрепить файл">
          <Paperclip size={20}/><input type="file" className="hidden" onChange={e => setFile(e.target.files?.[0] || null)} data-testid="mobile-chat-file"/>
        </label>
        <textarea rows={1} value={text} onChange={e => setText(e.target.value)} placeholder="Сообщение" data-testid="mobile-chat-input"
          className="max-h-32 min-h-[48px] flex-1 resize-none rounded-xl border border-slate-200 px-3.5 py-3 text-base outline-none focus:border-[#08775f]"/>
        <button type="submit" disabled={busy || (!text.trim() && !file)} aria-label="Отправить" data-testid="mobile-chat-send" className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#08775f] text-white disabled:opacity-40"><Send size={19}/></button>
      </div>
    </form>
  </div>;
}
