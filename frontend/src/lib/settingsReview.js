import axios from 'axios';
import {siteRequest} from './siteNetwork';

export const audienceNames = {all:'Розничные и оптовые клиенты', retail:'Розничные клиенты', wholesale:'Оптовые клиенты'};
const staffAudiences = {orders:'Сотрудники, работающие с заказами', warehouse:'Сотрудники склада', admin_carts:'Администраторы CRM', managers:'Менеджеры и администраторы', communications:'Сотрудники службы поддержки', analytics:'Администраторы, работающие с отчётами', partner_club:'Активные партнёры без индивидуального значения соответствующей ставки. Новые заказы.'};
const labels = {
  enabled:'Доступность', audience:'Аудитория', columns_count:'Колонки в каталоге', ordered_ids:'Порядок категорий',
  search_min_chars:'Символов до показа подсказок',search_limit:'Товаров в подсказках',show_popular:'Популярные товары',show_new:'Новинки',show_discounts:'Товары со скидкой',
  max_vehicles:'Лимит техники на клиента',allowed_types:'Типы техники',checkout_mode:'Выбор техники при заказе',max_items:'Лимит избранного',notify_price_drop:'Уведомление о снижении цены',notify_back_in_stock:'Уведомление о поступлении',
  cashback_percent:'Кэшбэк от базы, %',markup_share_percent:'Доля от наценки, %',ozon_percent:'Сертификат Ozon от базы, %',points_per_100:'Баллы за 100 ₽ базы',max_markup_percent:'Предельная наценка, %',conditions:'Условия клуба',
  retail:'Розница',wholesale:'Опт',cashback:'Кэшбэк',points:'Баллы',ozon:'Сертификаты Ozon',retail_percent:'Ставка розницы, %',wholesale_percent:'Ставка опта, %',min_order:'Минимальный заказ',round_to:'Шаг округления',exclude_discounted:'Исключать товары со скидкой',tiers:'Пороги',rules:'Правила',allow_pay:'Оплата со счёта',max_pay_percent:'Максимум оплаты, %',allow_withdraw:'Вывод',min_withdraw:'Минимум вывода',
  title:'Заголовок',subtitle:'Подзаголовок',message:'Текст сообщения',text:'Текст',link:'Ссылка',image:'Изображение',photo_mode:'Фото',instructions:'Инструкция',editing_enabled:'Разрешить редактирование',max_requested_percent:'Максимальная скидка, %',
  delivery_enabled:'Доставка',min_free_delivery:'Порог бесплатной доставки',delivery_price:'Цена доставки',delivery_cost:'Стоимость доставки',individual_discount:'Индивидуальная скидка',discount:'Скидка',credit_limit:'Лимит отсрочки',deferral_days:'Дней отсрочки',commission_percent:'Комиссия, %',
  default_min_stock:'Общий минимальный остаток',stock_sync_enabled:'Синхронизация остатков',min_stock:'Минимальный остаток',name:'Название',label:'Подпись',value:'Значение',active:'Активность',code:'Код',comment:'Комментарий',description:'Описание',manager_id:'Ответственный менеджер',
  client_notifications_enabled:'Уведомления клиентов',order_status_enabled:'Статусы заказов',promotions_enabled:'Акции',order_confirmation_enabled:'Подтверждения заказов',
  work_hours_enabled:'Часы работы',work_start:'Начало работы',work_end:'Окончание работы',work_days:'Рабочие дни',auto_reply:'Автоответ',guests_allowed:'Чат для гостей',attachments_allowed:'Вложения',salesPeriod:'Период продаж',clientsPeriod:'Период клиентов',startTab:'Начальная вкладка',pageSize:'Строк на странице',
  days_min:'Минимальный срок, дней',days_max:'Максимальный срок, дней',color:'Цвет',in_stock:'В наличии',out_of_stock:'Под заказ',low_stock:'Мало на складе',
  telegram:'Telegram',whatsapp:'WhatsApp',copyright:'Подпись',show_email:'Показывать почту',show_address:'Показывать адрес',show_telegram:'Показывать Telegram',show_whatsapp:'Показывать WhatsApp',
  example_queries:'Примеры запросов',show_add_to_cart:'Добавление в корзину',show_handoff:'Передача менеджеру',
  greeting_title:'Заголовок приветствия',greeting_text:'Текст приветствия',utc_offset:'Часовой пояс',show_out_of_stock:'Запрос товаров под заказ',show_not_found:'Запрос при пустом результате',comment_required:'Обязательный комментарий',offer_valid_days:'Срок предложения, дней',
  return_window_days:'Срок возврата, дней',min_photos:'Минимум фото',max_photos:'Максимум фото',fee_percent:'Комиссия, %',instructions_user:'Условия для клиента',
  min_topup_amount:'Минимум пополнения',max_topup_amount:'Максимум пополнения',prepayment_enabled:'Предоплата',card_enabled:'Оплата картой',cash_enabled:'Оплата наличными',crypto_enabled:'Оплата криптовалютой',balance_enabled:'Оплата с баланса',deferred_payment_enabled:'Отсрочка',deferred_payment_hours:'Отсрочка в часах',
  seller_name:'Продавец',bank_name:'Банк',bank:'Банк',bik:'БИК',inn:'ИНН',kpp:'КПП',footer_note:'Примечание',chat_id:'ID чата',
  provider:'Сервис подбора',catalog_enabled:'Подбор по каталогу',ai_enabled:'Подбор по описанию',paid_enabled:'Платный доступ',request_price:'Цена запроса',subscription_price:'Цена подписки',subscription_days:'Срок подписки',free_requests:'Бесплатные запросы',points_multiplier:'Коэффициент баллов',
  discount_active:'Скидка включена',discount_label:'Метка скидки',discount_value:'Размер скидки',discount_type:'Тип скидки',discount_until:'Окончание скидки',discount_description:'Условия скидки',promo_allocated_stock:'Количество по акции',discount_tiers:'Оптовые пороги',manager:'Менеджер',commission:'Комиссия',individual:'Индивидуальные условия',user:'Клиент',startStatus:'Начальный статус',
  add:'Новая запись',remove:'Удаление',sections:'Разделы',status:'Статус',pages:'Страницы',phone:'Телефон',email:'Почта',address:'Адрес',account:'Расчётный счёт',corr_account:'Корреспондентский счёт',api_key:'Ключ API',bot_token:'Токен бота',password:'Пароль',card_number:'Номер карты',recipient_name:'Получатель',
};
export const settingLabel = key => String(key).split('.').map(k => labels[k] || k.replace(/_/g,' ')).join(' · ');
const secret = /(?:password|secret|token|api_key|card_number|^(corr_)?account$|^last4$)/i;
const isObject = value => value != null && typeof value === 'object' && !Array.isArray(value);
const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);

export function settingText(value) {
  if (value == null || value === '') return 'Не задано';
  if (typeof value === 'boolean') return value ? 'Включено' : 'Выключено';
  if (Array.isArray(value)) return value.map(settingText).join(', ') || 'Пусто';
  if (isObject(value)) return Object.entries(value).map(([key,v]) => settingLabel(key) + ' — ' + (secret.test(key) ? 'Скрыто' : settingText(v))).join(', ');
  if (typeof value === 'string') {
    if (value.startsWith('data:')) return 'Загруженный файл';
    return ({...audienceNames,truck:'Тягач',trailer:'Прицеп',car:'Легковой автомобиль',special:'Спецтехника',optional:'По желанию',required:'Обязательно',off:'Выключено'})[value] || value;
  }
  return String(value);
}
const safeValue = (value,key) => secret.test(key) ? (value ? 'Скрыто' : null) : settingText(value).slice(0,500);
export function settingsChanges(before, after, customLabels={}) {
  const rows=[];
  function visit(old,next,path) {
    if (equal(old,next)) return;
    if (isObject(next) || isObject(old)) {
      for (const key of new Set([...Object.keys(old || {}), ...Object.keys(next || {})])) {
        visit(old?.[key],next?.[key],path ? path+'.'+key : key);
      }
      return;
    }
    rows.push({key:path,label:customLabels[path] || settingLabel(path),before:safeValue(old,path.split('.').at(-1)),after:safeValue(next,path.split('.').at(-1))});
  }
  visit(before,after,'');
  return rows;
}

// Never persist staff settings or pending review text on a shared browser.
const pending = new Map();
export function pendingSettingsHistory(actorId) {
  return [...pending.values()].filter(row => row.actor_id === actorId);
}
async function sendRecord(record) {
  const result = await siteRequest('/api/admin/settings-history','POST', record);
  if (result.status !== 200 || result.data?.id !== record.id) return false;
  pending.delete(record.id);
  return true;
}
export async function saveSettingsHistory(record) {
  const perEntry = 300;
  const count = Math.ceil(record.changes.length / perEntry);
  const entries = Array.from({length: count}, (_, index) => ({
    ...record,
    id: index ? crypto.randomUUID() : record.id,
    title: count > 1 ? record.title + ' (' + (index+1) + '/' + count + ')' : record.title,
    changes: record.changes.slice(index*perEntry, (index+1)*perEntry),
  }));
  for (const entry of entries) pending.set(entry.id, entry);
  for (const entry of entries) {
    if (!await sendRecord(entry)) break;
  }
  window.dispatchEvent(new Event('avopt-settings-reviewed'));
  return entries.some(entry => pending.has(entry.id)) ? 'queued' : 'saved';
}
export async function syncSettingsHistory(actorId) {
  for (const record of pendingSettingsHistory(actorId)) if (!await sendRecord(record)) break;
}

export function affectedSettings(feature,flags,before,after) {
  if (staffAudiences[feature]) return staffAudiences[feature];
  if (before?.audience && after?.audience && before.audience !== after.audience)
    return (audienceNames[before.audience] || before.audience)+' → '+(audienceNames[after.audience] || after.audience);
  return audienceNames[flags[feature]?.audience || 'all'];
}

const settingRoutes = {
  'stock-sync-settings':'stock-sync-settings','delivery-settings':'admin/delivery-settings','delivery-display':'delivery-display','invoice-settings':'invoice-settings',
  'payment-settings':'admin/payment-settings','prepayment-settings':'admin/prepayment-settings','card-payment-settings':'card-payment-settings','crypto-wallets':'admin/crypto-wallets','crypto/settings':'admin/crypto/settings',
  'return-settings':'admin/return-settings','notification-settings':'admin/notification-settings','telegram-settings':'admin/telegram-settings','parts-finder/settings':'admin/parts-finder/settings',
  'status-conditions':'admin/status-conditions','rewards/settings':'admin/rewards/settings','promo-banner':'promo-banner','terms':'terms',
};
const pick = (data,body) => Object.fromEntries(Object.keys(body).map(key=>[key,data?.[key]]));
export async function describeSettingsRequest(path, method, body) {
  const route=path.replace(/^.*?\/api\/(admin\/)?/,'');
  const get=async name=>(await axios.get((process.env.REACT_APP_BACKEND_URL || '')+'/api/'+name)).data;
  let current,next=body,target;
  const feature=/^(features|feature-settings)\/(.+)$/.exec(route);
  const entity=/^(users|staff|warehouses|promo-codes|products|news|partners)(?:\/([^/]+))?$/.exec(route);
  if (feature) current=(await get(feature[1]))[feature[2]];
  else if (Object.hasOwn(settingRoutes,route)) current=await get(settingRoutes[route]);
  else if (route==='categories/reorder') {
    const [categories,grid]=await Promise.all([get('categories'),get('categories/display-settings')]);
    const names=new Map(categories.map(c=>[c.id,c.name]));
    current={columns_count:grid.columns_count,ordered_ids:categories.map(c=>c.name)};
    next={columns_count:body.columns_count,ordered_ids:body.ordered_ids.map(id=>names.get(id)||id)};
  } else if (route==='warehouse/settings') current={default_min_stock:(await get('admin/warehouse/stock')).summary.low_stock_threshold};
  else if (route==='warehouse/min-stock') {
    const stock=(await get('admin/warehouse/stock')).items.filter(i=>body.product_ids.includes(i.id));
    current=Object.fromEntries(stock.map(i=>[i.article+' · '+i.name,i.min_stock]));
    next=Object.fromEntries(stock.map(i=>[i.article+' · '+i.name,body.min_stock]));
  } else if (route==='maintenance/toggle' || route==='maintenance/settings') {
    current=await get('maintenance/status'); if (route.endsWith('toggle')) next={enabled:!current.enabled};
  } else if (['maintenance/footer','maintenance/pages'].includes(route)) current=await get(route);
  else if (route==='terms/reset') {current=await get('terms');next=await get('admin/workspace/terms-defaults');}
  else if (route==='products/category-discount' && method==='post') {
    const categories=await get('categories');
    const ids=new Set([body.category_id]);
    for (const id of ids) categories.filter(c=>c.parent_id===id).forEach(c=>ids.add(c.id));
    const rows=(await Promise.all([...ids].map(async id=>{
      const list=[];
      for (let page=1; ;page++) {
        const response=await get('admin/products?category_id='+encodeURIComponent(id)+'&page='+page+'&page_size=200');
        list.push(...response.items);
        if (!response.items.length || list.length>=response.total) return list;
      }
    }))).flat();
    target='Товары в категории «'+(categories.find(c=>c.id===body.category_id)?.name || body.category_id)+'» и её подкатегориях ('+rows.length+').';
    const apply=body.action==='apply';
    const patch={discount_active:apply,discount_type:apply?body.discount_type:null,discount_value:apply?Number(body.discount_value):0,discount_until:apply?body.discount_until:null,discount_label:apply?(body.discount_label||''):''};
    const brief=rule=>rule.discount_active ? [rule.discount_value+(rule.discount_type==='percent'?' %':' ₽'),rule.discount_until?.slice(0,10),rule.discount_label].filter(Boolean).join(' · ') : 'Скидка выключена';
    current=Object.fromEntries(rows.map(row=>[row.article+' · '+row.name,brief(row)]));
    next=Object.fromEntries(rows.map(row=>[row.article+' · '+row.name,brief(patch)]));
  } else if (route==='partners/seed' && method==='post') {
    const rows=await get('partners');
    if (rows.length) return null;
    current={add:null};next={add:'Стартовый список партнёров на витрине'};
  } else if (entity && (['put','patch','delete'].includes(method) || !entity[2] && method==='post')) {
    if (entity[1]==='products' && entity[2]) current=await get('products/'+entity[2]);
    else if (entity[2]) {
      const list=await get(entity[1]==='partners'?'partners':'admin/'+entity[1]);
      current=(Array.isArray(list)?list:list.items || list.users || []).find(row=>String(row.id)===decodeURIComponent(entity[2]));
    }
    if (!entity[2]) return {before:{},after:body};
    if (!current) return null;
    if (['users','staff'].includes(entity[1])) target='Выбранный аккаунт · '+(current.name || current.email || current.id);
    if (entity[1]==='products') target='Покупатели товара «'+current.name+'», артикул '+current.article;
    if (entity[1]==='warehouses') target='Склад «'+current.name+'»';
    if (method==='delete') return {before:{remove:current.name || current.code || current.title || entity[2]},after:{remove:'Запись удалена'}};
  } else return null;
  return {before:pick(current,next),after:next,audience:target};
}
