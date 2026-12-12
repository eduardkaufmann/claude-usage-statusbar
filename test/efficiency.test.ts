import { describe, expect, it } from 'vitest';
import { rateEfficiency } from '../src/efficiency';
import { emptyStats } from '../src/session';
import { RequestRecord } from '../src/transcript';

const now = Date.parse('2026-12-12T12:00:00Z');

function stats(context: number, opts: { output?: number; prompts?: number; lastActivity?: number; n?: number } = {}) {
  const s = emptyStats('x.jsonl');
  const n = opts.n ?? 5;
  for (let i = 0; i < n; i++) {
    const r: RequestRecord = { id: String(i), timestamp: now, sidechain: false, input: 5, output: opts.output ?? 2000, cacheRead: context - 5, cacheWrite: 0 };
    s.recent.push(r);
  }
  s.requestCount = n;
  s.promptCount = opts.prompts ?? 3;
  s.lastActivity = opts.lastActivity ?? now;
  return s;
}

describe('rateEfficiency', () => {
  it('idle without requests', () => {
    expect(rateEfficiency({ stats: emptyStats(), contextWindow: 200_000, now }).level).toBe('idle');
  });
  it('small context is efficient', () => {
    const r = rateEfficiency({ stats: stats(20_000), contextWindow: 200_000, now });
    expect(r.level).toBe('ok');
    expect(r.score).toBe(100);
  });
  it('a large context warns', () => {
    expect(rateEfficiency({ stats: stats(160_000), contextWindow: 200_000, now }).level).toBe('warn');
  });
  it('a large context plus little output plus a long session is inefficient', () => {
    const r = rateEfficiency({ stats: stats(160_000, { output: 50, prompts: 40 }), contextWindow: 200_000, now });
    expect(r.level).toBe('bad');
    expect(r.reasons.length).toBeGreaterThanOrEqual(3);
  });
  it('an almost full context alone is inefficient', () => {
    expect(rateEfficiency({ stats: stats(185_000), contextWindow: 200_000, now }).level).toBe('bad');
  });
  it('a long break with a large context counts as a reason', () => {
    const r = rateEfficiency({ stats: stats(110_000, { lastActivity: now - 2 * 3_600_000 }), contextWindow: 200_000, now });
    expect(r.level).toBe('bad');
    expect(r.reasons.some((x) => x.includes('Pause'))).toBe(true);
  });
  it('detects a 1M window automatically when the context exceeds the setting', () => {
    const r = rateEfficiency({ stats: stats(250_000), contextWindow: 200_000, now });
    expect(r.metrics.contextWindow).toBe(1_000_000);
  });
});
