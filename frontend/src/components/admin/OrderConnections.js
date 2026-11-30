import { useEffect, useState } from 'react';
import axios from 'axios';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft, CreditCard, FileText, MessagesSquare, Warehouse } from 'lucide-react';
import { useFeatures } from '../../context/FeaturesContext';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const positions = new Map();

export function orderListPosition(key) { return positions.get(key); }

export function OrderReturnLink() {
  const location = useLocation();
  const navigate = useNavigate();
  const origin=location.state?.orderOrigin;
  if (!origin || !/^\/admin\/orders(?:\?|$)/.test(origin.href)) return null;
  return <button type="button" data-testid="order-return-link" onClick={()=>navigate(origin.href,{replace:true,state:{restoreOrderList:origin.key}})}
    className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-teal-800 hover:underline"><ChevronLeft size={16}/>Вернуться к заказу {origin.number}</button>;
}

export function OrderConnections({order}) {
  const {isEnabled}=useFeatures();
  const allowChat=isEnabled('chat');
  const location=useLocation();
  const navigate=useNavigate();
  const [chats,setChats]=useState(null);
  const [failed,setFailed]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    if(!allowChat || !order.user_id) return;
    let active=true;
    setChats(null);setFailed(false);
    axios.get(API+'/admin/chats',{params:{user_id:order.user_id}}).then(({data})=>{
      if(active)setChats((Array.isArray(data)?data:[]).filter(chat=>chat.user_id===order.user_id));
    }).catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;};
  },[order.user_id,allowChat,retry]);
  const id=encodeURIComponent(order.id);
  function open(to) {
    const origin={href:location.pathname+location.search,key:location.key,number:order.order_number||order.id.slice(0,8)};
    positions.set(location.key,{y:window.scrollY,id:order.id});
    if(positions.size>64) positions.delete(positions.keys().next().value);
    navigate(to,{state:{orderOrigin:origin}});
  }
  const links=[
    [CreditCard,'Оплата','/admin/orders?sub=payments&orderId='+id],
    [Warehouse,'Резерв на складе','/admin/warehouse?sub=stock&reserveOrder='+id],
    [FileText,'Счёт и накладная','/admin/orders?sub=documents&orderId='+id+'&kind=invoice'],
  ];
  return <section className="border-b border-slate-200 bg-white px-4 py-3" data-testid="order-connections">
    <h3 className="mb-2 text-sm font-semibold text-slate-800">Связано с заказом</h3>
    <div className="flex flex-wrap items-center gap-2">
      {links.map(([Icon,label,to])=><button key={label} type="button" onClick={()=>open(to)} className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 px-3 py-2 text-sm font-medium text-teal-800 hover:bg-teal-50"><Icon size={15}/>{label}</button>)}
      {allowChat && (chats?.length ? chats.map(chat=><button key={chat.id} type="button" onClick={()=>open('/admin/communications?sub=chats&chat='+encodeURIComponent(chat.id))} className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 px-3 py-2 text-sm font-medium text-teal-800 hover:bg-teal-50"><MessagesSquare size={15}/>Чат клиента{chats.length>1?' · '+(chat.title || chat.id):''}</button>) :
        failed ? <button className="text-sm underline" onClick={()=>setRetry(v=>v+1)}>Повторить загрузку чата</button> :
          <span className="text-sm text-slate-500">{!order.user_id || chats ? 'У клиента пока нет чата' : 'Поиск чата…'}</span>)}
    </div>
  </section>;
}

export function OrderWarehouseReserve({id}) {
  const [order,setOrder]=useState(null);
  const [warehouses,setWarehouses]=useState([]);
  const [error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true; setOrder(null);setError('');
    axios.get(API+'/admin/orders',{params:{search:id,page:1,page_size:20}}).then(({data})=>{
      if(!active)return;
      const found=(Array.isArray(data)?data:data.items||[]).find(row=>row.id===id);
      if(found)setOrder(found);else setError('Заказ не найден');
    }).catch(()=>{if(active)setError('Не удалось загрузить резерв');});
    axios.get(API+'/admin/warehouses').then(({data})=>{if(active)setWarehouses(Array.isArray(data)?data:[]);}).catch(()=>{});
    return ()=>{active=false;};
  },[id,retry]);
  if(error)return <p role="alert">{error}. <button className="underline" onClick={()=>setRetry(v=>v+1)}>Повторить</button></p>;
  if(!order)return <p role="status">Загрузка резерва…</p>;
  const open=['pending','processing','partially_fulfilled'].includes(order.status) && !order.stock_restored_at;
  return <section className="rounded-xl border border-slate-200 bg-white p-4" data-testid="warehouse-order-reserve">
    <h2 className="mb-3 text-lg font-semibold">Резерв по заказу {order.order_number || order.id.slice(0,8)}</h2>
    {order.items.map((line,index)=>{
      const tracked=(order.stock_allocations || []).filter(item=>item.product_id===line.product_id).flatMap(item=>item.allocations || []);
      return <div key={line.line_id || index} className="flex flex-wrap items-center justify-between gap-3 border-t py-3">
        <div><p className="font-medium">{line.name || line.product_name}</p><span className="text-sm text-slate-600">{line.article} · В заказе {line.quantity} шт.</span></div>
        <div className="text-sm text-slate-700">
          {!open?'Активного резерва нет':tracked.length?tracked.map((a,i)=><p key={i}>{warehouses.find(w=>w.id===a.warehouse_id)?.name||a.warehouse_name||a.warehouse_id} · {a.quantity} шт.</p>):
          'Резерв по заказу не зафиксирован'}
        </div>
        {line.article && <Link to={'/admin/warehouse?sub=stock&search='+encodeURIComponent(line.article)} className="text-sm font-semibold text-teal-800 hover:underline">Остатки по артикулу</Link>}
      </div>;
    })}
  </section>;
}
