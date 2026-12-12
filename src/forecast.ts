import { LimitWindow } from './usageApi';

/** Extrapolates usage up to the reset at the current pace. Undefined while the window is too young. */
export function projection(w: LimitWindow, windowMs: number, now = Date.now()): number | undefined {
  if (!w.resetsAt) return undefined;
  const elapsed = windowMs - (w.resetsAt - now);
  if (elapsed < windowMs * 0.1 || elapsed > windowMs) return undefined;
  return (w.percent / elapsed) * windowMs;
}
