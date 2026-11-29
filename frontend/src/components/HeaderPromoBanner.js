import { useEffect, useState } from 'react';
import axios from 'axios';
import { ArrowRight, Sparkles, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const DISMISSED_AT = 'avopt-promo-dismissed-at';
const DEFAULT_MINUTES = 1440;
const MAX_TIMEOUT = 2_147_483_647;

function readDismissedAt() {
  try {
    return Number(window.localStorage.getItem(DISMISSED_AT)) || 0;
  } catch {
    return 0;
  }
}

function getTextColor(background) {
  const channels = background.slice(1).match(/../g).map(hex => {
    const value = parseInt(hex, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const [red, green, blue] = channels;
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.179 ? '#000000' : '#ffffff';
}

export function HeaderPromoBanner() {
  const [banner, setBanner] = useState(null);
  const [dismissedAt, setDismissedAt] = useState(readDismissedAt);
  const [now, setNow] = useState(Date.now);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const controller = new AbortController();
    const loadBanner = () => {
      axios.get(`${API}/promo-banner`, { signal: controller.signal })
        .then(({ data }) => setBanner(data))
        .catch(() => {});
    };

    loadBanner();
    window.addEventListener('focus', loadBanner);
    return () => {
      controller.abort();
      window.removeEventListener('focus', loadBanner);
    };
  }, []);

  useEffect(() => {
    const syncDismissal = (event) => {
      if (event.key === DISMISSED_AT || event.key === null) {
        setDismissedAt(readDismissedAt());
        setNow(Date.now());
      }
    };
    window.addEventListener('storage', syncDismissal);
    return () => window.removeEventListener('storage', syncDismissal);
  }, []);

  const minutes = Number(banner?.repeat_interval_minutes);
  const interval = Number.isSafeInteger(minutes) && minutes > 0 ? minutes : DEFAULT_MINUTES;
  const showAfter = dismissedAt + interval * 60_000;
  const isHidden = dismissedAt > 0 && now < showAfter;

  useEffect(() => {
    if (!isHidden) return;
    let timer;
    const schedule = () => {
      const remaining = showAfter - Date.now();
      if (remaining <= 0) {
        setNow(Date.now());
        return;
      }
      timer = window.setTimeout(schedule, Math.min(remaining, MAX_TIMEOUT));
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [isHidden, showAfter]);

  const dismiss = () => {
    const timestamp = Date.now();
    setNow(timestamp);
    setDismissedAt(timestamp);
    try {
      window.localStorage.setItem(DISMISSED_AT, String(timestamp));
    } catch {
      // Keep the reminder dismissed in this tab if persistent storage is unavailable.
    }
  };

  const visible = Boolean(banner?.enabled && banner.text?.trim() && !isHidden);
  const color = /^#[\da-f]{6}$/i.test(banner?.bg_color) ? banner.bg_color : '#e8f7f0';
  const mint = color.toLowerCase() === '#e8f7f0';
  const textColor = mint ? '#173b32' : getTextColor(color);
  const accent = mint ? '#08775f' : textColor;
  const height = Math.max(30, Number(banner?.height) || 40);
  const image = banner?.image && (
    <img src={banner.image} alt="" className="max-w-20 shrink-0 object-contain sm:max-w-32" style={{ maxHeight: height - 8 }} />
  );
  return (
    <AnimatePresence>
      {visible && (
        <motion.aside
          key="site-promo"
          aria-label="Акции и новости"
          data-testid="promo-banner"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.28, ease: 'easeInOut' }}
          className="shrink-0 overflow-hidden"
          style={{ backgroundColor: color, color: textColor }}
        >
          <div className="relative mx-auto flex max-w-7xl items-center justify-center pl-4 pr-12 sm:px-16" style={{ minHeight: height }}>
            <div className="flex min-w-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 py-2 text-center text-sm leading-snug sm:gap-x-4">
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-current/15 px-2.5 py-0.5 text-xs font-semibold" style={{ color: accent }}>
                <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                Новости AVOPT
              </span>
              {banner.image_position !== 'right' && image}
              <span className="min-w-0 break-words font-medium">{banner.text}</span>
              {banner.image_position === 'right' && image}
              {banner.link && (
                <a
                  href={banner.link}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-sm font-semibold underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
                  style={{ color: accent }}
                >
                  Подробнее <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
            <button
              type="button"
              onClick={dismiss}
              aria-label="Закрыть объявление"
              className="absolute right-2 grid h-8 w-8 place-items-center rounded-md hover:bg-black/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-current sm:right-4"
              data-testid="promo-banner-close"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
