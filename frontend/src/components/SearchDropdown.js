import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Search, Package, X, Loader2 } from 'lucide-react';
import { Input } from './ui/input';
import { useFeatures } from '../context/FeaturesContext';
import { trackSearch } from '../utils/tracker';
import { demandIntent } from '../lib/searchDemand';
import { motion, AnimatePresence } from 'framer-motion';
import { isProductAvailable } from '../utils/productHelpers';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

export const SearchDropdown = ({ 
  placeholder = "Поиск по названию или артикулу...",
  compact = false,
  headerSearch = false,
  onSelect,
  showSearchButton = false,
  className = "",
  variant = "default"
}) => {
  const config = useFeatures().settings.catalog_ui || {};
  const minChars = config.search_min_chars ?? 2;
  const resultLimit = config.search_limit ?? 8;
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const navigate = useNavigate();
  const containerRef = useRef(null);
  const debounceRef = useRef(null);
  const isRose = variant === 'rose';

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Debounced search
  const searchProducts = useCallback(async (searchQuery) => {
    if (!searchQuery || searchQuery.length < minChars) {
      setResults([]);
      setIsOpen(false);
      return;
    }

    setLoading(true);
    try {
      const res = await axios.get(`${API}/products/search`, {
        params: { q: searchQuery, limit: resultLimit }
      });
      setResults(res.data.products || []);
      setIsOpen(true);
    } catch (err) {
      console.error('Search failed', err);
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, [minChars, resultLimit]);

  const handleInputChange = (e) => {
    const value = e.target.value;
    setQuery(value);

    // Debounce search
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    debounceRef.current = setTimeout(() => {
      searchProducts(value);
    }, 300);
  };

  const handleSelectProduct = (product) => {
    setQuery('');
    setResults([]);
    setIsOpen(false);
    if (onSelect) {
      onSelect(product);
    } else {
      // Переход на страницу поиска с артикулом товара
      navigate(`/catalog?search=${encodeURIComponent(product.article)}`);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSearchSubmit(false);
    }
    if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  const handleSearchSubmit = (trackExisting = true) => {
    if (query.trim().length >= minChars) {
      if (trackExisting) trackSearch(query.trim());
      setIsOpen(false);
      navigate(`/catalog?search=${encodeURIComponent(query.trim())}`, {
        state:{demand:demandIntent(headerSearch ? 'header' : 'catalog')},
      });
    }
  };

  const clearSearch = () => {
    setQuery('');
    setResults([]);
    setIsOpen(false);
  };

  const formatPrice = (price) => {
    return new Intl.NumberFormat('ru-RU').format(price);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* Search Input */}
      <div className={`relative ${showSearchButton ? 'flex gap-2' : ''}`}>
        <div className="relative flex-1">
          {isRose ? (
            <>
              {/* Animated glow ring — only on rose variant */}
              <motion.div
                aria-hidden
                className="absolute -inset-[2px] rounded-2xl pointer-events-none"
                style={{
                  background:
                    'linear-gradient(120deg, rgba(244,114,182,0.55), rgba(236,72,153,0.35), rgba(217,70,239,0.55))',
                  filter: 'blur(8px)',
                }}
                animate={{
                  opacity: isFocused ? 0.9 : 0.25,
                  scale: isFocused ? 1.01 : 1,
                }}
                transition={{ duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
              />
              {/* Inner card with white background */}
              <motion.div
                className="relative rounded-2xl bg-white backdrop-blur-md border border-rose-200/70 overflow-hidden"
                animate={{
                  boxShadow: isFocused
                    ? '0 12px 32px -8px rgba(244,114,182,0.35), 0 0 0 4px rgba(244,114,182,0.12)'
                    : '0 4px 14px -6px rgba(244,114,182,0.18)',
                }}
                transition={{ duration: 0.35, ease: [0.32, 0.72, 0, 1] }}
              >
                {/* Decorative shimmer */}
                <motion.div
                  aria-hidden
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(110deg, transparent 30%, rgba(244,114,182,0.12) 50%, transparent 70%)',
                  }}
                  animate={{ x: isFocused ? ['-100%', '120%'] : '-100%' }}
                  transition={{ duration: 1.6, repeat: isFocused ? Infinity : 0, repeatDelay: 2.2 }}
                />
                <div className="relative">
                  <motion.div
                    className="absolute left-4 inset-y-0 flex items-center z-10 pointer-events-none"
                    animate={{
                      color: isFocused ? '#e11d48' : '#fb7185',
                      scale: isFocused ? 1.1 : 1,
                      rotate: isFocused ? -8 : 0,
                    }}
                    transition={{ duration: 0.35, ease: [0.32, 0.72, 0, 1] }}
                  >
                    <Search className={`${compact ? 'w-4 h-4' : 'w-5 h-5'}`} strokeWidth={2.4} />
                  </motion.div>
                  <Input
                    type="text"
                    value={query}
                    onChange={handleInputChange}
                    onKeyDown={handleKeyDown}
                    onFocus={() => { setIsFocused(true); if (query.length >= minChars && results.length > 0) setIsOpen(true); }}
                    onBlur={() => setIsFocused(false)}
                    placeholder={placeholder}
                    className={`${compact ? 'pl-11 pr-9 h-9 text-sm' : 'pl-12 pr-12 h-12 text-base'} w-full rounded-2xl bg-white border-0 focus:ring-0 focus-visible:ring-0 focus:outline-none placeholder:text-rose-300/80 text-slate-700 font-medium`}
                    data-testid="search-input"
                  />
                  <AnimatePresence>
                    {loading && (
                      <motion.div
                        key="loader"
                        initial={{ opacity: 0, scale: 0.6 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.6 }}
                        transition={{ duration: 0.2 }}
                        className="absolute right-4 inset-y-0 flex items-center z-10"
                      >
                        <Loader2 className={`text-rose-500 animate-spin ${compact ? 'w-4 h-4' : 'w-5 h-5'}`} />
                      </motion.div>
                    )}
                    {!loading && query && (
                      <motion.button
                        key="clear"
                        type="button"
                        onClick={clearSearch}
                        initial={{ opacity: 0, scale: 0.6, rotate: -90 }}
                        animate={{ opacity: 1, scale: 1, rotate: 0 }}
                        exit={{ opacity: 0, scale: 0.6, rotate: 90 }}
                        whileHover={{ scale: 1.15, rotate: 90 }}
                        whileTap={{ scale: 0.9 }}
                        transition={{ duration: 0.2 }}
                        aria-label="Очистить"
                        className={`absolute right-3 inset-y-0 my-auto z-10 rounded-full bg-rose-100 hover:bg-rose-200 text-rose-600 flex items-center justify-center ${compact ? 'w-6 h-6' : 'w-7 h-7'}`}
                        data-testid="search-clear-btn"
                      >
                        <X className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
                      </motion.button>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
            </>
          ) : (
            <>
              {headerSearch ? <button type="button" aria-label="Поиск по каталогу" onClick={() => query.trim().length >= minChars ? handleSearchSubmit() : navigate('/catalog')} className="absolute inset-y-0 left-0 z-10 px-3 text-teal-700"><Search size={19}/></button> : <Search className={`absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 ${compact ? 'w-4 h-4' : 'w-5 h-5'}`} />}
              <Input
                type="text"
                value={query}
                onChange={handleInputChange}
                onKeyDown={handleKeyDown}
                onFocus={() => query.length >= minChars && results.length > 0 && setIsOpen(true)}
                placeholder={placeholder}
                className={`${compact ? 'pl-9 pr-8 h-9 text-sm' : 'pl-11 pr-10 h-12'} rounded-xl backdrop-blur-sm border-slate-200 focus:border-teal-400 focus:ring-teal-200 bg-white/80`}
                data-testid="search-input"
              />
              {loading && (
                <Loader2 className={`absolute right-3 top-1/2 -translate-y-1/2 text-teal-500 animate-spin ${compact ? 'w-4 h-4' : 'w-5 h-5'}`} />
              )}
              {!loading && query && (
                <button
                  onClick={clearSearch}
                  className={`absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors ${compact ? 'w-4 h-4' : 'w-5 h-5'}`}
                >
                  <X className="w-full h-full" />
                </button>
              )}
            </>
          )}

          {/* Dropdown Results — rendered inside the input wrapper so its width
              matches the field exactly (never spans the "Найти" button). */}
      <AnimatePresence>
        {isOpen && results.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            className={`absolute left-0 right-0 top-full mt-2 bg-white/95 backdrop-blur-xl border border-slate-200 rounded-2xl shadow-xl z-50 overflow-hidden ${compact ? 'max-h-80' : 'max-h-96'}`}
            data-testid="search-dropdown"
          >
            <div className="p-2 border-b border-slate-100">
              <p className="text-xs text-slate-500 px-2">
                Найдено: {results.length} {results.length === 1 ? 'товар' : results.length < 5 ? 'товара' : 'товаров'}
              </p>
            </div>
            <div className="overflow-y-auto max-h-72">
              {results.map((product, index) => (
                <motion.button
                  key={product.id}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: index * 0.03 }}
                  onClick={() => handleSelectProduct(product)}
                  className="w-full flex items-center gap-3 p-2.5 hover:bg-teal-50 transition-colors text-left border-b border-slate-100 last:border-0"
                  data-testid={`search-result-${product.id}`}
                >
                  {/* Product Image */}
                  <div className="w-10 h-10 rounded-lg bg-slate-100 overflow-hidden flex-shrink-0">
                    {product.image_url ? (
                      <img 
                        src={product.image_url} 
                        alt={product.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-300">
                        <Package className="w-4 h-4" />
                      </div>
                    )}
                  </div>
                  
                  {/* Product Info */}
                  <div className="flex-1 min-w-0 overflow-hidden">
                    <p className="text-sm font-medium text-slate-800 truncate leading-tight">{product.name}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      {product.manufacturer && (
                        <span className="text-[11px] font-semibold text-teal-600">{product.manufacturer}</span>
                      )}
                      <span className="text-[11px] text-slate-400 font-mono truncate">#{product.article}</span>
                    </div>
                  </div>

                  {/* Price & Stock & Warehouse */}
                  <div className="text-right flex-shrink-0 pl-2">
                    <p className="font-bold text-teal-600 text-sm whitespace-nowrap">{formatPrice(product.price)} ₽</p>
                    <p className={`text-[11px] whitespace-nowrap ${isProductAvailable(product) ? 'text-emerald-500' : 'text-red-500'}`}>
                      {isProductAvailable(product) ? 'В наличии' : 'Нет в наличии'}
                    </p>
                    {product.warehouse && (
                      <p className="text-[11px] text-blue-500 whitespace-nowrap">{product.warehouse}</p>
                    )}
                  </div>
                </motion.button>
              ))}
            </div>
            
            {/* View all results */}
            <div className="p-2 border-t border-slate-100 bg-slate-50/50">
              <button
                onClick={() => handleSearchSubmit(false)}
                className="w-full py-2 text-sm text-teal-600 hover:text-teal-700 font-medium transition-colors"
              >
                Показать все результаты →
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* No results message */}
      <AnimatePresence>
        {isOpen && query.length >= minChars && results.length === 0 && !loading && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="absolute left-0 right-0 top-full mt-2 bg-white/95 backdrop-blur-xl border border-slate-200 rounded-2xl shadow-xl z-50 p-6 text-center"
          >
            <Package className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p className="text-slate-500 text-sm">Ничего не найдено</p>
            <p className="text-slate-400 text-xs mt-1">Попробуйте изменить запрос</p>
          </motion.div>
        )}
      </AnimatePresence>
        </div>
        {showSearchButton && (
          <button
            onClick={handleSearchSubmit}
            className="h-12 px-5 sm:px-9 bg-gradient-to-r from-teal-500 to-emerald-500 hover:from-teal-600 hover:to-emerald-600 text-white font-semibold rounded-xl shadow-lg shadow-teal-500/30 transition-all flex-shrink-0"
            data-testid="search-submit-btn"
          >
            Найти
          </button>
        )}
      </div>
    </div>
  );
};
