import { listRecentTranscripts, safeStat } from './paths';
import { RequestRecord, Usage, readRequests } from './transcript';
import { LimitSnapshot } from './usageApi';

const HOUR = 3_600_000;
const FIVE_HOURS = 5 * HOUR;
const WEEK = 7 * 24 * HOUR;

/**
 * Price-weighted tokens, expressed as input-token equivalents.
 * Plan limits roughly follow compute cost, so plain token sums would massively overrate cache reads.
 */
export function weightedTokens(u: Usage): number {
  return u.input + u.output * 5 + u.cacheWrite * 1.25 + u.cacheRead * 0.1;
}

/**
 * Determines the currently active 5-hour block, the way Claude counts it:
 * a block starts with the first request (rounded down to the full hour) and lasts 5 hours.
 */
export function currentFiveHourBlock(requests: RequestRecord[], now: number): { start: number; end: number; items: RequestRecord[] } | undefined {
  const sorted = [...requests].sort((a, b) => a.timestamp - b.timestamp);
  let block: { start: number; end: number; items: RequestRecord[] } | undefined;
  for (const r of sorted) {
    if (!block || r.timestamp >= block.end) {
      const start = Math.floor(r.timestamp / HOUR) * HOUR;
      block = { start, end: start + FIVE_HOURS, items: [] };
    }
    block.items.push(r);
  }
  return block && block.end > now ? block : undefined;
}

export interface LocalLimits {
  fiveHourBudget: number;
  weeklyBudget: number;
}

export function estimateFromRequests(requests: RequestRecord[], limits: LocalLimits, now = Date.now()): LimitSnapshot {
  const block = currentFiveHourBlock(requests.filter((r) => r.timestamp >= now - 2 * FIVE_HOURS), now);
  const fiveUsed = block ? block.items.reduce((s, r) => s + weightedTokens(r), 0) : 0;
  const weekUsed = requests.filter((r) => r.timestamp >= now - WEEK).reduce((s, r) => s + weightedTokens(r), 0);

  return {
    source: 'local',
    fetchedAt: now,
    fiveHour: { percent: pct(fiveUsed, limits.fiveHourBudget), resetsAt: block?.end },
    weekly: { percent: pct(weekUsed, limits.weeklyBudget) },
    details: [
      `5h-Fenster: ${fmt(fiveUsed)} von ${fmt(limits.fiveHourBudget)} gewichteten Tokens`,
      `7 Tage (rollierend): ${fmt(weekUsed)} von ${fmt(limits.weeklyBudget)}`,
    ],
  };
}

const fileCache = new Map<string, { mtimeMs: number; size: number; records: RequestRecord[] }>();

/**
 * Local estimate across all projects from the transcripts of the last 7 days.
 * Files are re-read only when they have changed.
 */
export function estimateLocal(claudeHome: string, limits: LocalLimits, now = Date.now()): LimitSnapshot {
  const since = now - WEEK;
  const files = listRecentTranscripts(claudeHome, since);
  const seen = new Set<string>();
  const requests: RequestRecord[] = [];
  for (const file of files) {
    const st = safeStat(file);
    if (!st) continue;
    let entry = fileCache.get(file);
    if (!entry || entry.mtimeMs !== st.mtimeMs || entry.size !== st.size) {
      entry = { mtimeMs: st.mtimeMs, size: st.size, records: readRequests(file, 0, new Set()) };
      fileCache.set(file, entry);
    }
    for (const r of entry.records) {
      if (r.timestamp < since || seen.has(r.id)) continue;
      seen.add(r.id);
      requests.push(r);
    }
  }
  for (const f of fileCache.keys()) if (!files.includes(f)) fileCache.delete(f);
  return estimateFromRequests(requests, limits, now);
}

function pct(used: number, budget: number): number {
  return budget > 0 ? (used / budget) * 100 : 0;
}

function fmt(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)} k`;
  return n.toFixed(0);
}
