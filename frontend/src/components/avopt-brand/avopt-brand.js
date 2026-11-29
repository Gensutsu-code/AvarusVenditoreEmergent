import { mountAvoptLogo } from './avopt-mark.js';
import { getAvoptMotionState, INTRO_MS } from './avopt-motion.js';
import { BRAND_MARKUP } from './avopt-artwork.js';
export { BRAND_MARKUP };

const instances = new WeakMap();
// Viewport begins on the emblem axis. Final letter size/position stay unchanged.
const REVEAL_TRANSLATION_PERCENT = 110.4258356132;

/**
 * Mount into a .avopt-brand element. Existing Link / navigation stays outside.
 * restart() is called once on mount and again by the parent on route changes.
 * The bearing animations are never restarted by the mark's 10 second pauses.
 */
export function mountAvoptBrand(root, { maxDpr = 2.5 } = {}) {
  if (!root?.ownerDocument?.defaultView) {
    throw new TypeError('AVOPT needs a browser element.');
  }
  instances.get(root)?.destroy();
  const doc = root.ownerDocument;
  const view = doc.defaultView;
  if (!root.querySelector('.avopt-mark')) root.innerHTML = BRAND_MARKUP;
  root.classList.add('avopt-brand');
  root.setAttribute('role', 'img');
  root.setAttribute('aria-label', 'AVOPT.STORE');
  const word = root.querySelector('.avopt-word-move');
  const mark = root.querySelector('.avopt-mark');
  const renderer = mountAvoptLogo(mark, { controlled: true, maxDpr });
  const media = view.matchMedia?.('(prefers-reduced-motion: reduce)');
  let reduced = !!media?.matches;
  let manuallyPaused = false;
  let visible = !doc.hidden;
  let onScreen = true;
  let destroyed = false;
  let running = visible && !reduced;
  let savedElapsed = reduced ? INTRO_MS : 0;
  let origin = view.performance.now();
  let frame = null;
  let wake = null;
  let observer = null;
  let lastAngle = null;
  let lastPhase = null;

  const now = () => view.performance.now();
  const elapsedAt = time => savedElapsed + (running ? Math.max(0, time - origin) : 0);

  function cancelWork() {
    if (frame !== null) view.cancelAnimationFrame(frame);
    if (wake !== null) view.clearTimeout(wake);
    frame = wake = null;
  }

  function stateAt(time) {
    if (reduced) {
      return { phase: 'static', angle: 0, reveal: 1, remaining: 0, elapsed: elapsedAt(time) };
    }
    return getAvoptMotionState(elapsedAt(time));
  }

  function render(time) {
    if (destroyed) return;
    const state = stateAt(time);
    word.style.transform = state.reveal === 1
      ? 'translateX(0)'
      : `translateX(${(-REVEAL_TRANSLATION_PERCENT * (1 - state.reveal)).toFixed(8)}%)`;
    if (state.angle !== lastAngle) {
      renderer.setAngle(state.angle);
      lastAngle = state.angle;
    }
    root.dataset.avoptIntro = state.reveal === 1 ? 'complete' : 'pending';
    root.dataset.avoptPhase = state.phase;
    if (state.phase !== lastPhase) {
      lastPhase = state.phase;
      root.dispatchEvent(new view.CustomEvent('avopt:phase', { detail: state }));
    }
    return state;
  }

  function tick() {
    frame = null;
    wake = null;
    if (destroyed) return;
    const state = render(now());
    if (!running) return;
    if (state.phase === 'hold') {
      // Preserve the front-facing frame; no repeated WebGL draw during a hold.
      wake = view.setTimeout(tick, Math.max(1, state.remaining));
    } else {
      frame = view.requestAnimationFrame(tick);
    }
  }

  function updateRunState(minimumElapsed = 0) {
    const time = now();
    savedElapsed = Math.max(minimumElapsed, elapsedAt(time));
    origin = time;
    running = !manuallyPaused && visible && onScreen && !reduced;
    root.dataset.avoptPaused = String(!running);
    cancelWork();
    tick();
  }

  function onVisibility() {
    visible = !doc.hidden;
    updateRunState();
  }

  function onMedia() {
    reduced = !!media.matches;
    // Once displayed, the name must not hide again until an explicit restart.
    updateRunState(reduced ? INTRO_MS : 0);
  }

  function onPageShow(event) {
    if (event.persisted) controller.restart();
  }

  const controller = {
    restart() {
      if (destroyed) return;
      cancelWork();
      savedElapsed = reduced ? INTRO_MS : 0;
      origin = now();
      lastAngle = null;
      lastPhase = null;
      running = !manuallyPaused && visible && onScreen && !reduced;
      root.dataset.avoptPaused = String(!running);
      tick();
    },
    pause() {
      if (destroyed) return;
      manuallyPaused = true;
      updateRunState();
    },
    play() {
      if (destroyed) return;
      manuallyPaused = false;
      updateRunState();
    },
    getState() {
      return { ...stateAt(now()), paused: !running, reducedMotion: reduced };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cancelWork();
      observer?.disconnect();
      doc.removeEventListener('visibilitychange', onVisibility);
      view.removeEventListener('pageshow', onPageShow);
      if (media?.removeEventListener) media.removeEventListener('change', onMedia);
      else media?.removeListener?.(onMedia);
      renderer.destroy();
      word.style.removeProperty('transform');
      delete root.dataset.avoptIntro;
      delete root.dataset.avoptPhase;
      delete root.dataset.avoptPaused;
      if (instances.get(root) === controller) instances.delete(root);
    },
  };

  instances.set(root, controller);
  doc.addEventListener('visibilitychange', onVisibility);
  view.addEventListener('pageshow', onPageShow);
  if (media?.addEventListener) media.addEventListener('change', onMedia);
  else media?.addListener?.(onMedia);
  if (view.IntersectionObserver) {
    observer = new view.IntersectionObserver(entries => {
      const entry = entries.find(item => item.target === root);
      if (!entry || destroyed) return;
      const next = entry.isIntersecting && entry.intersectionRatio > 0;
      if (next === onScreen) return;
      onScreen = next;
      updateRunState();
    });
    observer.observe(root);
  }
  controller.restart();
  return controller;
}
