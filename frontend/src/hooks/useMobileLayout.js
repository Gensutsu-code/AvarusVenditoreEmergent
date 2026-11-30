import { useEffect, useState } from 'react';

// Phones and tablets (including touch tablets in landscape) get the separate mobile UI.
const QUERY = '(max-width: 1023px), (pointer: coarse) and (max-width: 1366px)';
const DESKTOP_KEY = 'av_admin_desktop';
const EVENT = 'av-layout-change';

export const isMobileDevice = () => typeof window !== 'undefined' && window.matchMedia(QUERY).matches;
const desktopPreferred = () => { try { return window.localStorage.getItem(DESKTOP_KEY) === '1'; } catch { return false; } };

export function setDesktopPreferred(value) {
  try { value ? window.localStorage.setItem(DESKTOP_KEY, '1') : window.localStorage.removeItem(DESKTOP_KEY); } catch { /* private mode */ }
  window.dispatchEvent(new Event(EVENT));
}

export function useMobileLayout() {
  const read = () => ({ device: isMobileDevice(), desktop: desktopPreferred() });
  const [state, setState] = useState(read);
  useEffect(() => {
    const media = window.matchMedia(QUERY);
    const sync = () => setState(read());
    media.addEventListener('change', sync);
    window.addEventListener(EVENT, sync);
    return () => { media.removeEventListener('change', sync); window.removeEventListener(EVENT, sync); };
  }, []);
  return { mobile: state.device && !state.desktop, device: state.device };
}
