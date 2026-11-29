/** Deterministic timeline. The two bearing letters run independently in CSS. */
export const INTRO_MS = 3000;
export const HOLD_MS = 10000;
export const SPIN_MS = 10000;
const TAU = Math.PI * 2;
const smooth = p => p * p * (3 - 2 * p);

export function getAvoptMotionState(milliseconds) {
  const elapsed = Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : 0;
  if (elapsed < INTRO_MS) {
    const progress = elapsed / INTRO_MS;
    return {
      phase: 'intro',
      angle: -TAU * smooth(progress),
      reveal: 1 - Math.pow(1 - progress, 3),
      remaining: INTRO_MS - elapsed,
      elapsed,
    };
  }
  const cycle = (elapsed - INTRO_MS) % (HOLD_MS + SPIN_MS);
  if (cycle < HOLD_MS) {
    return { phase: 'hold', angle: 0, reveal: 1, remaining: HOLD_MS - cycle, elapsed };
  }
  const progress = (cycle - HOLD_MS) / SPIN_MS;
  return {
    phase: 'spin',
    angle: -2 * TAU * smooth(progress),
    reveal: 1,
    remaining: SPIN_MS - (cycle - HOLD_MS),
    elapsed,
  };
}
