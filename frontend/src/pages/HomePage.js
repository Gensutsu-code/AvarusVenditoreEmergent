import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useFeatures } from '../context/FeaturesContext';
import axios from 'axios';
import { Search, ArrowRight, Truck, Shield, Clock, Package, Sparkles, Warehouse, Gift, Boxes, CreditCard, CalendarClock, Handshake, PackageSearch } from 'lucide-react';
import { motion } from 'framer-motion';
import { PopularProducts } from '../components/PopularProducts';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;


const FEATURES = [
  { icon: Truck, title: 'Быстрая доставка', desc: 'По всей России' },
  { icon: Shield, title: 'Гарантия качества', desc: 'Проверенные поставщики' },
  { icon: Clock, title: 'Оперативность', desc: 'Отгрузка в день заказа' },
  { icon: Package, title: 'Широкий выбор', desc: '10 000+ позиций' },
];

const GUEST_CATEGORIES = [
  { slug: 'wheel-hubs', name: 'Ступицы, подшипники, кольца ABS и сальники' },
  { slug: 'filters', name: 'Фильтры' },
  { slug: 'lighting', name: 'Свет и электроника' },
  { slug: 'transmission', name: 'Трансмиссия и сцепление' },
  { slug: 'brakes', name: 'Тормозная система' },
  { slug: 'pneumatics', name: 'Пневматика, краны, фитинги и трубки' },
  { slug: 'accessories', name: 'Аксессуары' },
  { slug: 'tools', name: 'Ключи и инструменты' },
  { slug: 'fluids', name: 'Антифризы, масла и автохимия' },
  { slug: 'fuel-system', name: 'Топливная система' },
  { slug: 'trailer-parts', name: 'Товары для прицепа' },
  { slug: 'other-parts', name: 'Прочие товары' },
];

const GUEST_SERVICES = [
  {
    icon: Sparkles, title: 'Подбор с ИИ', feature: 'ai_assistant',
    description: 'Опишите деталь своими словами. Если данных мало, помощник задаст уточняющие вопросы.',
    details: ['Укажите марку, модель или известный артикул.', 'По найденному артикулу помощник проверит предложения в каталоге.'],
  },
  {
    icon: Warehouse, title: 'Мой гараж', feature: 'garage',
    description: 'Храните данные своих грузовиков и прицепов в личном кабинете.',
    details: ['Выбирайте сохранённую машину в форме подбора.', 'Привязывайте заказы к технике и смотрите, какие детали уже покупали.'],
  },
  {
    icon: Gift, title: 'Бонусные системы', feature: 'rewards',
    description: 'Выберите один из трёх вариантов вознаграждения за выполненные заказы.',
    details: ['Бонусные баллы с уровнями и призами.', 'Сертификаты Ozon или кэшбэк рублями.'],
  },
  {
    icon: PackageSearch, title: 'Запчасти под заказ', feature: 'product_requests',
    description: 'Если детали нет в наличии или в каталоге, отправьте заявку с артикулом и количеством.',
    details: ['Уточним возможность поставки и предложим цену и срок.', 'Предложение появится в кабинете. Вы сможете его принять или отклонить.'],
  },
  {
    icon: Boxes, title: 'Оптовые покупки',
    description: 'Заказывайте детали партиями для сервиса, магазина или автопарка.',
    details: ['Укажите нужное количество прямо в каталоге или корзине.', 'Для товаров с оптовыми порогами цена за единицу зависит от количества.'],
  },
  {
    icon: CreditCard, title: 'Способы оплаты',
    description: 'Доступные варианты оплаты отображаются при оформлении заказа.',
    details: ['Карта, наличные или средства на балансе AVOPT.', 'Если доступна смешанная оплата, в корзине можно распределить сумму между двумя способами.'],
  },
  {
    icon: CalendarClock, title: 'Отгрузка с отсрочкой', feature: 'credit',
    description: 'Отправьте заявку на лимит, чтобы закупать запчасти с оплатой позже.',
    details: ['После согласования вы увидите одобренный лимит и срок оплаты.', 'Выбирайте отсрочку в корзине и проверяйте задолженность в кабинете.'],
  },
  {
    icon: Handshake, title: 'Индивидуальные условия', feature: 'price_requests',
    description: 'Запросите персональную цену, если закупаете запчасти для бизнеса или регулярно пополняете склад.',
    details: ['Отправьте запрос из карточки товара.', 'Согласованное предложение отобразится в кабинете и будет учтено при покупке на оговорённых условиях.'],
  },
];

export default function HomePage() {
  const { user, loading } = useAuth();
  const { isEnabled } = useFeatures();
  const guestHome = !loading && !user;
  const [partners, setPartners] = useState([]);

  useEffect(() => {
    const loadPartners = async () => {
      try {
        const res = await axios.get(`${API}/partners`);
        if (Array.isArray(res.data)) {
          setPartners(res.data);
        }
      } catch (err) {
        console.error('Failed to fetch partners', err);
      }
    };
    loadPartners();
  }, []);

  return (
    <div className="min-h-screen" data-testid="home-page">
      {/* Hero Section */}
      <div className="relative overflow-hidden">
        {/* Background gradient */}
        <div className="absolute inset-0 bg-gradient-to-br from-green-300/30 via-transparent to-pink-200/30" />
        <div className="absolute top-0 right-0 w-1/2 h-full bg-gradient-to-l from-cyan-200/30 to-transparent" />
        
        {/* Animated circles */}
        <motion.div 
          className="absolute top-20 right-20 w-96 h-96 rounded-full bg-teal-400/20 blur-3xl"
          animate={{ scale: [1, 1.2, 1], opacity: [0.3, 0.5, 0.3] }}
          transition={{ duration: 8, repeat: Infinity }}
        />
        
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 md:py-24">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
            {/* Left side - text */}
            <motion.div
              initial={{ opacity: 0, x: -50 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.6 }}
            >
              <motion.h1 
                className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tighter uppercase mb-6"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, delay: 0.2 }}
              >
                <span className="text-slate-800">Запчасти для</span>
                <br />
                <span className="bg-gradient-to-r from-teal-500 to-emerald-500 bg-clip-text text-transparent">
                  грузовых авто и прицепов
                </span>
              </motion.h1>
              
              <motion.p 
                className="text-lg max-w-xl mb-8 text-slate-600"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, delay: 0.3 }}
              >
                Оригинальные и аналоговые запчасти для MAN, Volvo, Scania, Mercedes, DAF, IVECO
              </motion.p>
              
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, delay: 0.4 }}
              >
                <Link to={user ? "/catalog" : "/login"} data-testid="go-to-search-btn">
                  <motion.span
                    className="group inline-flex items-center gap-3 bg-gradient-to-r from-teal-500 to-emerald-500 hover:from-teal-600 hover:to-emerald-600 shadow-lg shadow-teal-500/30 text-white font-bold uppercase tracking-wide px-8 py-4 rounded-2xl transition-all duration-300"
                    whileHover={{ scale: 1.02, boxShadow: '0 0 40px rgba(20, 184, 166, 0.4)' }}
                    whileTap={{ scale: 0.98 }}
                  >
                    <Search className="w-5 h-5" />
                    К покупкам
                    <ArrowRight className="w-5 h-5 transition-transform group-hover:translate-x-1" />
                  </motion.span>
                </Link>
                {guestHome && (
                  <p className="mt-3 text-sm text-slate-600">Войдите, чтобы искать запчасти и оформлять заказы.</p>
                )}
              </motion.div>
            </motion.div>

            {/* Right side - brands showcase */}
            {isEnabled('partners') && partners.length > 0 && (
              <motion.div 
                className="hidden lg:block"
                initial={{ opacity: 0, x: 50 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.6, delay: 0.3 }}
              >
                <div className="bg-white/80 backdrop-blur-xl border border-white/50 rounded-3xl p-6 shadow-xl shadow-teal-500/5">
                  <div className="flex items-center justify-center gap-2 mb-5">
                    <div className="h-px flex-1 bg-gradient-to-r from-transparent to-teal-200"></div>
                    <p className="text-xs uppercase tracking-widest text-teal-600 font-semibold px-3">
                      Наши партнёры
                    </p>
                    <div className="h-px flex-1 bg-gradient-to-l from-transparent to-teal-200"></div>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    {partners.slice(0, 6).map((partner, index) => (
                      <motion.a
                        key={partner.id || partner.name}
                        href={user ? partner.link || '#' : '/login'}
                        target={user && partner.link ? '_blank' : undefined}
                        rel={user && partner.link ? 'noopener noreferrer' : undefined}
                        className="group relative bg-gradient-to-br from-slate-50 to-white border border-slate-100 p-3 hover:border-teal-300 hover:shadow-lg hover:shadow-teal-500/10 transition-all duration-300 rounded-xl overflow-hidden block hover:-translate-y-0.5"
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.3, delay: 0.4 + index * 0.08 }}
                        whileHover={{ scale: 1.02 }}
                      >
                        {partner.image_url && (
                          <div className="w-full h-24 mb-2 flex items-center justify-center">
                            <img 
                              src={partner.image_url} 
                              alt={partner.name}
                              className="max-w-full max-h-full object-contain group-hover:scale-105 transition-transform duration-300"
                            />
                          </div>
                        )}
                        <div className="text-center">
                          <div className="text-sm font-semibold text-slate-700 truncate">
                            {partner.name}
                          </div>
                          <div className="text-xs text-slate-600 line-clamp-2">
                            {partner.description}
                          </div>
                        </div>
                      </motion.a>
                    ))}
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-center gap-1.5">
                    <div className="w-1.5 h-1.5 rounded-full bg-teal-500"></div>
                    <p className="text-[10px] text-slate-400">
                      Только проверенные поставщики
                    </p>
                  </div>
                </div>
              </motion.div>
            )}
          </div>

          {/* Mobile brands - horizontal scroll */}
          {isEnabled('partners') && partners.length > 0 && (
            <motion.div 
              className="lg:hidden mt-8 -mx-4 px-4 overflow-x-auto scrollbar-hide"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.5 }}
            >
              <div className="flex items-center gap-2 mb-3">
                <div className="h-px flex-1 bg-gradient-to-r from-transparent to-teal-200"></div>
                <p className="text-xs uppercase tracking-widest text-teal-600 font-semibold px-2">
                  Партнёры
                </p>
                <div className="h-px flex-1 bg-gradient-to-l from-transparent to-teal-200"></div>
              </div>
              <div className="flex gap-2 pb-2">
                {partners.map((partner, index) => (
                  <motion.a
                    key={partner.id || partner.name}
                    href={user ? partner.link || '#' : '/login'}
                    target={user && partner.link ? '_blank' : undefined}
                    rel={user && partner.link ? 'noopener noreferrer' : undefined}
                    className="flex-shrink-0 bg-white/80 backdrop-blur-sm border border-white/50 rounded-xl p-3 text-center min-w-[90px] shadow-sm"
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.4, delay: 0.3 + index * 0.05 }}
                  >
                    {partner.image_url && (
                      <div className="w-full h-8 mb-1.5 flex items-center justify-center">
                        <img 
                          src={partner.image_url} 
                          alt={partner.name}
                          className="max-w-full max-h-full object-contain"
                        />
                      </div>
                    )}
                    <div className="text-[10px] font-semibold truncate text-slate-700">{partner.name}</div>
                  </motion.a>
                ))}
              </div>
            </motion.div>
          )}
        </div>
      </div>

      {/* Features Section */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8" data-testid="home-highlights">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {FEATURES.map((feature, index) => (
            <motion.div
              key={feature.title}
              className="glass-card p-6 text-center group hover:border-teal-400/50"
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, delay: index * 0.1 }}
              whileHover={{ y: -5, transition: { duration: 0.2 } }}
            >
              <div className="w-12 h-12 mx-auto mb-4 rounded-xl flex items-center justify-center bg-teal-500/10 group-hover:bg-teal-500/20 transition-colors duration-300">
                <feature.icon className="w-6 h-6 text-teal-600" />
              </div>
              <h3 className="font-semibold mb-1 text-slate-800">{feature.title}</h3>
              <p className="text-xs text-slate-500">{feature.desc}</p>
            </motion.div>
          ))}
        </div>
      </div>

      {guestHome && <PopularProducts loginRequired />}

      {guestHome && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <section aria-labelledby="guest-categories-title">
            <h2 id="guest-categories-title" className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-800 mb-5">Категории запчастей</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4" data-testid="guest-category-grid">
              {GUEST_CATEGORIES.map(({ slug, name }) => (
                <Link key={slug} to="/login" className="glass-card group flex flex-col overflow-hidden hover:border-teal-300 transition-colors">
                  <div className="aspect-[16/9] bg-teal-50/70 overflow-hidden">
                    <img src={`/category-art/${slug}.webp`} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                  </div>
                  <div className="flex flex-1 items-center justify-between gap-3 p-3 sm:p-4">
                    <h3 className="text-sm sm:text-base leading-snug font-semibold text-slate-800">{name}</h3>
                    <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-teal-700" />
                  </div>
                </Link>
              ))}
            </div>
          </section>
          <section aria-labelledby="guest-services-title">
            <div className="rounded-3xl border border-teal-100 bg-gradient-to-br from-teal-50/90 via-white/80 to-cyan-50/90 p-5 sm:p-8 shadow-xl shadow-teal-500/5">
              <h2 id="guest-services-title" className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-800 mb-2">Сервисы и условия закупок</h2>
              <p className="mb-6 text-slate-600">Подбор запчастей и закупки для владельцев грузовиков, сервисов и автопарков.</p>
              <div className="grid gap-4 md:grid-cols-2">
                {GUEST_SERVICES.filter(({ feature }) => !feature || isEnabled(feature)).map(({ icon: Icon, title, description, details }) => (
                  <Link key={title} to="/login" className="group flex flex-col rounded-2xl border border-white bg-white/90 p-5 shadow-sm hover:border-teal-300 hover:shadow-md transition-all">
                    <div className="flex items-center justify-between mb-4">
                      <div className="w-11 h-11 rounded-xl flex items-center justify-center bg-teal-500/10">
                        <Icon aria-hidden="true" className="w-5 h-5 text-teal-700" />
                      </div>
                      <ArrowRight aria-hidden="true" className="w-4 h-4 text-teal-700 transition-transform group-hover:translate-x-1" />
                    </div>
                    <h3 className="text-lg font-semibold text-slate-800">{title}</h3>
                    <p className="mt-2 leading-relaxed text-slate-700">{description}</p>
                    <ul className="mt-4 space-y-2 border-t border-teal-100 pt-3 text-sm leading-relaxed text-slate-600">
                      {details.map((detail) => (
                        <li key={detail} className="flex gap-2">
                          <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-500" />
                          {detail}
                        </li>
                      ))}
                    </ul>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* About Section */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
        >
          <h2 className="text-2xl md:text-3xl font-bold tracking-tight uppercase mb-8 text-slate-800">
            О компании
          </h2>
          
          <div className="glass-card p-8">
            <div className="max-w-none">
              <p className="text-lg mb-6 text-slate-700">
                <span className="font-semibold text-teal-600">AVOPT</span> поставляет оригинальные запчасти и аналоги для грузовиков DAF, MAN, Volvo, Scania, Mercedes-Benz и IVECO, а также комплектующие для прицепов. Работаем с владельцами техники, автосервисами, магазинами запчастей и автопарками.
              </p>
              <p className="mb-6 text-slate-600">
                В каталоге можно найти деталь по названию или артикулу и сравнить аналоги по производителю, цене и сроку доставки. Если артикул неизвестен, можно воспользоваться подбором по параметрам машины или описать деталь ИИ-помощнику.
              </p>
              <p className="text-slate-600">
                Доставляем по России. Срок зависит от наличия на складе и региона получателя. Если нужной позиции нет, уточним возможность поставки под заказ, цену и срок. Для регулярных и оптовых закупок можно запросить индивидуальные условия и согласовать отсрочку платежа.
              </p>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
