import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Boxes, ClipboardList, LayoutDashboard, LogOut, MessageSquare, Search, ShieldCheck, ShoppingBag, SlidersHorizontal, Truck, Users, Wallet } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { partnerRequest } from '../lib/partnerApi';
import PartnerSales from '../components/partner/PartnerSales';
import PartnerContacts from '../components/partner/PartnerContacts';
import PartnerEarnings, { asMoney, rewardRate, rewardTitle, shortDate } from '../components/partner/PartnerEarnings';
import { PartnerFinder, PartnerSupport } from '../components/partner/PartnerService';
import './partnerWorkspace.css';

const sections = [
  ['overview','Обзор',LayoutDashboard], ['catalog','Каталог и цены',Boxes], ['draft','Новый заказ',ShoppingBag],
  ['orders','Заказы',ClipboardList], ['clients','Клиенты',Users], ['vehicles','Гараж',Truck],
  ['earnings','Доход и выплаты',Wallet], ['finder','Подбор',Search], ['support','Связь',MessageSquare],
];
const titleFor = { overview:'Кабинет партнёра', catalog:'Каталог и цены', draft:'Новый заказ', orders:'Заказы клиентов', clients:'Клиенты', vehicles:'Гараж клиентов', earnings:'Доход и выплаты', finder:'Подбор запчастей', support:'Связь с менеджером' };
const statusTitle = { draft:'Черновик', new:'Новый', pending:'Ожидает обработки', processing:'В работе', completed:'Выполнен', delivered:'Доставлен', paid:'Оплачен', confirmed:'Подтверждён', cancelled:'Отменён', partially_fulfilled:'Выполнен частично', partially_returned:'Частичный возврат', returned:'Возвращён' };

function Overview({ data, navigate }) {
  const {profile,earnings,orders,clients,vehicles,products} = data;
  const terms = profile.terms || {};
  const recent = [...orders].sort((a,b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))).slice(0,4);
  return <div className="pw-stack">
    <div className="pw-hero-grid">
      <section className="pw-balance">
        <div className="pw-balance-label"><Wallet size={19}/><span>Партнёрский баланс</span></div>
        <p className="pw-balance-value">{asMoney(earnings.available)}</p>
        <div className="pw-balance-foot"><span>Доступно к выводу</span><button type="button" onClick={() => navigate('earnings')}>Доход и выплаты <ArrowUpRight size={15}/></button></div>
      </section>
      <section className="pw-card pw-terms">
        <h2><SlidersHorizontal size={18}/>Ваши условия</h2>
        <dl><div><dt>Доля от наценки</dt><dd>{terms.markup_share_percent == null ? '—' : terms.markup_share_percent + '%'}</dd></div>
          <div><dt>Лояльность</dt><dd>{rewardTitle[profile.reward_system] || 'Пока не выбрана'}</dd></div>
          {profile.reward_system && <div><dt>Ставка программы</dt><dd>{rewardRate(profile,profile.reward_system)}</dd></div>}
        </dl>
      </section>
    </div>
    <div className="pw-summary">
      {[[Boxes,'Товаров в каталоге',products.length,'catalog'],[Users,'Клиенты',clients.length,'clients'],[Truck,'Техника в гараже',vehicles.length,'vehicles'],[ClipboardList,'Заказы',orders.length,'orders']].map(([Icon,label,value,target]) => <button key={target} type="button" className="pw-stat" onClick={() => navigate(target)}><span className="pw-iconbox"><Icon size={18}/></span><span><small>{label}</small><strong>{value}</strong></span><ArrowUpRight size={15}/></button>)}
    </div>
    <section className="pw-card pw-listcard"><header className="pw-section-top"><h2>Последние заказы</h2><button className="pw-link" type="button" onClick={() => navigate('orders')}>Все заказы <ArrowRight size={14}/></button></header>
      {recent.length ? <div className="pw-table-wrap"><table className="pw-table"><thead><tr><th>Заказ</th><th>Клиент</th><th>Статус</th><th>Сумма</th></tr></thead><tbody>{recent.map(o => <tr key={o.id}><td><strong>{o.order_number || o.number || o.id}</strong><small>{shortDate(o.created_at)}</small></td><td>{o.client_name || o.client?.name || clients.find(c=>c.id===o.client_id)?.name || o.full_name || 'Покупка для себя'}</td><td>{statusTitle[o.status] || o.status}</td><td>{asMoney(o.total)}</td></tr>)}</tbody></table></div> : <div className="pw-empty"><ShoppingBag size={25}/><strong>Заказов пока нет</strong><p>Выберите детали в каталоге и добавьте их в первый заказ клиента.</p><button type="button" className="pw-link" onClick={() => navigate('catalog')}>Открыть каталог <ArrowRight size={15}/></button></div>}
    </section>
    <section className="pw-card pw-account"><div><h2><ShieldCheck size={18}/>Аккаунт партнёра</h2><p>{profile.name}{profile.email && <> · {profile.email}</>}</p></div><span>{profile.customer_status === 'wholesale' ? 'Оптовые условия' : 'Розничные условия'}</span></section>
  </div>;
}

function Workspace({ accountId }) {
  const { logout } = useAuth();
  const routeTo = useNavigate();
  const [leaving, setLeaving] = useState(false);
  async function leave() {
    if (leaving) return;
    setLeaving(true);
    try {
      await logout();
      routeTo('/login', { replace: true });
    } catch (err) {
      setError(err);
      setLeaving(false);
    }
  }
  const [params,setParams] = useSearchParams();
  const current = params.get('tab');
  const view = sections.some(([key]) => key === current) ? current : 'overview';
  const [data,setData] = useState(null);
  const [error,setError] = useState(null);
  const activeRequest = useRef(null);

  const reload = useCallback(async () => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    const get = key => partnerRequest(key,{signal:controller.signal});
    try {
      const profile = await get('profile');
      if (profile.partner_enabled !== true) {
        const denied = new Error('Партнёрский доступ закрыт.');
        denied.status = 403;
        throw denied;
      }
      const [products, clients, vehicles, orders, earnings] = await Promise.all(['catalog','clients','vehicles','orders','earnings'].map(get));
      if (controller.signal.aborted) return false;
      setData({profile, products, clients, vehicles, orders, earnings});
      setError(null);
      return true;
    } catch (err) {
      if (controller.signal.aborted) return false;
      if ([401,403].includes(err.status)) setData(null);
      setError(err);
      return false;
    }
  }, []);
  useEffect(() => { reload(); return () => activeRequest.current?.abort(); },[reload,accountId]);
  function navigate(tab, productId) {
    const next = new URLSearchParams();
    if (tab !== 'overview') next.set('tab',tab);
    if (productId) next.set('product',productId);
    setParams(next);
  }

  if (!data) return <main className="pw-shell"><section className="pw-card pw-state">
    <h1>Кабинет партнёра</h1>
    {error ? <><p role="alert">{error.message}</p>{[401,403].includes(error.status) ? <Link to="/login" className="pw-button">Войти</Link> : <button className="pw-secondary" onClick={reload}>Повторить загрузку</button>}</> : <p role="status">Загрузка кабинета…</p>}
  </section></main>;
  return <main className="pw-shell" data-testid="partner-workspace">
    <header className="pw-head"><div><div className="pw-account-line"><span className="pw-account-dot"/>{data.profile.name}</div><h1>{titleFor[view]}</h1></div>
      <div className="pw-actions">{view === 'overview' && <button type="button" className="pw-button" onClick={() => navigate('draft')}><ShoppingBag size={17}/>Новый заказ</button>}
        <button type="button" className="pw-secondary" disabled={leaving} onClick={leave}><LogOut size={16}/>Выйти</button></div>
    </header>
    <nav className="pw-nav" aria-label="Разделы кабинета партнёра">
      {sections.map(([key,label,Icon]) => <Link key={key} to={key === 'overview' ? '/partner' : '/partner?tab=' + key} aria-current={key===view ? 'page' : undefined} data-testid={'partner-tab-'+key}><Icon size={15}/>{label}</Link>)}
    </nav>
    {error && <div className="pw-error" role="alert">{error.message} <button onClick={reload} type="button" className="pw-link">Повторить загрузку</button></div>}
    {view === 'overview' && <Overview data={data} navigate={navigate}/>}
    <PartnerSales view={view} {...data} reload={reload} onNavigate={navigate} focusProductId={params.get('product')}/>
    {['clients','vehicles'].includes(view) && <PartnerContacts key={view} view={view} {...data} reload={reload} onNavigate={navigate}/>}
    {view === 'earnings' && <PartnerEarnings profile={data.profile} earnings={data.earnings} orders={data.orders} reload={reload}/>}
    {view === 'finder' && <PartnerFinder clients={data.clients} vehicles={data.vehicles} onProduct={id => navigate('catalog',id)}/>}
    {view === 'support' && <PartnerSupport/>}
  </main>;
}

export default function PartnerWorkspace() {
  const {user,loading} = useAuth();
  if (loading) return null;
  return <Workspace key={user?.id || 'guest'} accountId={user?.id}/>;
}
