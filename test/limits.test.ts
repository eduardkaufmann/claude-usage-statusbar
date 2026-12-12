import { describe, expect, it } from 'vitest';
import { currentFiveHourBlock, estimateFromRequests, weightedTokens } from '../src/localEstimate';
import { RequestRecord } from '../src/transcript';
import { parseUsageResponse } from '../src/usageApi';

const H = 3_600_000;
const req = (t: number, input = 1000): RequestRecord => ({ id: String(t), timestamp: t, sidechain: false, input, output: 0, cacheRead: 0, cacheWrite: 0 });

describe('parseUsageResponse', () => {
  it('prefers utilization_precise and parses resets_at', () => {
    const snap = parseUsageResponse({
      five_hour: { utilization: 40, utilization_precise: 39.7, resets_at: '2026-12-12T12:10:00.264204+00:00' },
      seven_day: { utilization: 14, resets_at: '2026-12-15T09:00:01+00:00' },
      seven_day_breakdown: { rows: [{ key: 'claude_code', display_name: 'Claude Code', percent_of_limit: 10 }, { key: 'chat', display_name: 'Chats', percent_of_limit: 0 }] },
    });
    expect(snap.fiveHour?.percent).toBe(39.7);
    expect(snap.fiveHour?.resetsAt).toBe(Date.parse('2026-12-12T12:10:00.264Z'));
    expect(snap.weekly?.percent).toBe(14);
    expect(snap.details?.[0]).toContain('Claude Code: 10 %');
    expect(snap.details?.[0]).not.toContain('Chats');
  });
  it('tolerates missing fields', () => {
    const snap = parseUsageResponse({ five_hour: null });
    expect(snap.fiveHour).toBeUndefined();
    expect(snap.weekly).toBeUndefined();
  });
});

describe('local estimate', () => {
  it('weights cache reads and output by price', () => {
    expect(weightedTokens({ input: 100, output: 10, cacheRead: 1000, cacheWrite: 80 })).toBe(100 + 50 + 100 + 100);
  });
  it('5h block starts at the full hour of the first request', () => {
    const now = 10 * H + 30 * 60_000;
    const b = currentFiveHourBlock([req(8 * H + 20 * 60_000), req(9 * H)], now);
    expect(b?.start).toBe(8 * H);
    expect(b?.end).toBe(13 * H);
    expect(b?.items.length).toBe(2);
  });
  it('a request after the block ends opens a new block', () => {
    const now = 14 * H;
    const b = currentFiveHourBlock([req(7 * H), req(13 * H + 5)], now);
    expect(b?.start).toBe(13 * H);
    expect(b?.items.length).toBe(1);
  });
  it('no active block → 0 %', () => {
    const snap = estimateFromRequests([req(1 * H)], { fiveHourBudget: 1000, weeklyBudget: 10_000 }, 20 * H);
    expect(snap.fiveHour?.percent).toBe(0);
    expect(snap.weekly?.percent).toBe(10);
  });
});
