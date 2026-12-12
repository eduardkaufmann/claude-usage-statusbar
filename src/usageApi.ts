import * as fs from 'fs';
import * as https from 'https';
import * as path from 'path';

export interface LimitWindow {
  /** Used share in percent (0–100+). */
  percent: number;
  /** Reset time as epoch ms, if known. */
  resetsAt?: number;
}

export interface LimitSnapshot {
  fiveHour?: LimitWindow;
  weekly?: LimitWindow;
  source: 'api' | 'local';
  fetchedAt: number;
  /** Optional extra info for the tooltip (e.g. plan, share per product). */
  details?: string[];
}

export class UsageApiError extends Error {
  constructor(message: string, readonly status?: number, readonly retryable = true) {
    super(message);
  }
}

interface Credentials {
  accessToken: string;
  expiresAt?: number;
  subscriptionType?: string;
}

/** Reads the OAuth token of Claude Code (read-only, the file is never modified). */
export function readCredentials(claudeHome: string): Credentials | undefined {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(claudeHome, '.credentials.json'), 'utf8'));
    const o = raw?.claudeAiOauth;
    if (!o?.accessToken) return undefined;
    return { accessToken: o.accessToken, expiresAt: o.expiresAt, subscriptionType: o.subscriptionType };
  } catch {
    return undefined;
  }
}

/** Converts the response of /api/oauth/usage into a LimitSnapshot. Exported for tests. */
export function parseUsageResponse(body: any, now = Date.now()): LimitSnapshot {
  const win = (w: any): LimitWindow | undefined => {
    if (!w || typeof w !== 'object') return undefined;
    const p = typeof w.utilization_precise === 'number' ? w.utilization_precise : w.utilization;
    if (typeof p !== 'number') return undefined;
    const r = w.resets_at ? Date.parse(w.resets_at) : NaN;
    return { percent: p, resetsAt: Number.isFinite(r) ? r : undefined };
  };

  const details: string[] = [];
  const rows = body?.seven_day_breakdown?.rows;
  if (Array.isArray(rows)) {
    const parts = rows
      .filter((r: any) => typeof r?.percent_of_limit === 'number' && r.percent_of_limit > 0)
      .map((r: any) => `${r.display_name ?? r.key}: ${r.percent_of_limit} %`);
    if (parts.length) details.push(`Woche nach Produkt — ${parts.join(' · ')}`);
  }
  for (const [key, label] of [
    ['seven_day_opus', 'Opus (Woche)'],
    ['seven_day_sonnet', 'Sonnet (Woche)'],
  ] as const) {
    const w = win(body?.[key]);
    if (w) details.push(`${label}: ${w.percent.toFixed(0)} %`);
  }

  return { fiveHour: win(body?.five_hour), weekly: win(body?.seven_day), source: 'api', fetchedAt: now, details };
}

/** Fetches the real limit values of the Claude account. */
export async function fetchUsage(claudeHome: string, timeoutMs = 10_000): Promise<LimitSnapshot> {
  const cred = readCredentials(claudeHome);
  if (!cred) throw new UsageApiError('Kein Claude-Login gefunden (~/.claude/.credentials.json)', undefined, false);
  if (cred.expiresAt && cred.expiresAt < Date.now()) {
    // Claude Code refreshes the token itself the next time it runs; we never touch it.
    throw new UsageApiError('Login-Token abgelaufen – wird von Claude Code beim nächsten Start erneuert', 401);
  }

  const body = await getJson('https://api.anthropic.com/api/oauth/usage', {
    Authorization: `Bearer ${cred.accessToken}`,
    'anthropic-beta': 'oauth-2025-04-20',
    'Content-Type': 'application/json',
    'User-Agent': 'claude-usage-statusbar',
  }, timeoutMs);
  const snap = parseUsageResponse(body);
  if (!snap.fiveHour && !snap.weekly) throw new UsageApiError('Antwort enthält keine Limits');
  return snap;
}

function getJson(url: string, headers: Record<string, string>, timeoutMs: number): Promise<any> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers, timeout: timeoutMs }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        const status = res.statusCode ?? 0;
        const text = Buffer.concat(chunks).toString('utf8');
        if (status === 401 || status === 403) {
          return reject(new UsageApiError('Nicht autorisiert – bitte Claude Code einmal neu anmelden', status));
        }
        if (status === 429) return reject(new UsageApiError('Zu viele Abfragen – später erneut', status));
        if (status < 200 || status >= 300) return reject(new UsageApiError(`HTTP ${status}`, status));
        try {
          resolve(JSON.parse(text));
        } catch {
          reject(new UsageApiError('Ungültige Antwort'));
        }
      });
    });
    req.on('timeout', () => req.destroy(new UsageApiError('Zeitüberschreitung')));
    req.on('error', (e) => reject(e instanceof UsageApiError ? e : new UsageApiError(e.message)));
  });
}
