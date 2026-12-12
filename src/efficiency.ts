import { SessionStats } from './session';
import { contextTokens, totalTokens } from './transcript';

export type EfficiencyLevel = 'idle' | 'ok' | 'warn' | 'bad';

export interface EfficiencyResult {
  level: EfficiencyLevel;
  /** 0–100, higher is better. */
  score: number;
  reasons: string[];
  tips: string[];
  metrics: {
    context: number;
    contextWindow: number;
    fill: number;
    avgPerRequest: number;
    outputRatio: number;
    prompts: number;
    idleMinutes?: number;
  };
}

export interface EfficiencyInput {
  stats: SessionStats;
  contextWindow: number;
  fiveHourPercent?: number;
  now?: number;
}

const LAST_N = 5;

/**
 * Rates how economically the current session uses tokens.
 * Core idea: every request sends the whole context again. A large context therefore makes
 * every further prompt expensive, even if the answer is short. /clear starts from zero.
 */
export function rateEfficiency({ stats, contextWindow, fiveHourPercent, now = Date.now() }: EfficiencyInput): EfficiencyResult {
  const last = stats.recent[stats.recent.length - 1];
  const context = last ? contextTokens(last) : 0;
  // Models with a larger window (e.g. 1M) automatically get a larger reference value.
  const window = context > contextWindow ? 1_000_000 : contextWindow;
  const fill = window > 0 ? context / window : 0;

  const lastN = stats.recent.slice(-LAST_N);
  const processed = lastN.reduce((s, r) => s + totalTokens(r), 0);
  const output = lastN.reduce((s, r) => s + r.output, 0);
  const avgPerRequest = lastN.length ? processed / lastN.length : 0;
  const outputRatio = processed > 0 ? output / processed : 1;
  const idleMinutes = stats.lastActivity ? (now - stats.lastActivity) / 60_000 : undefined;

  const metrics = { context, contextWindow: window, fill, avgPerRequest, outputRatio, prompts: stats.promptCount, idleMinutes };

  if (!last) {
    return { level: 'idle', score: 100, reasons: [], tips: ['Noch keine Anfragen in dieser Session.'], metrics };
  }

  let points = 0;
  const reasons: string[] = [];
  const tips: string[] = [];

  // 1) Context size: relative to the window and absolute, whichever is worse.
  const fillPoints = fill >= 0.9 ? 3 : fill >= 0.75 ? 2 : fill >= 0.5 ? 1 : 0;
  const absPoints = context >= 160_000 ? 2 : context >= 100_000 ? 1 : 0;
  const ctxPoints = Math.max(fillPoints, absPoints);
  if (ctxPoints > 0) {
    points += ctxPoints;
    reasons.push(`Großer Kontext: ${k(context)} Tokens (${Math.round(fill * 100)} % des Fensters) werden bei jedem Prompt erneut verarbeitet`);
    tips.push('Mit /clear neu starten und nur die nötigen Infos (Datei, Ziel) im ersten Prompt angeben.');
  }

  // 2) Lots of context, little result.
  if (lastN.length >= 3 && context >= 30_000 && outputRatio < 0.01) {
    points += 1;
    reasons.push(`Wenig Ergebnis pro Aufwand: nur ${(outputRatio * 100).toFixed(2)} % der verarbeiteten Tokens sind Ausgabe`);
    tips.push('Prompts bündeln: mehrere kleine Fragen in einer Nachricht stellen.');
  }

  // 3) Long conversation.
  if (stats.promptCount > 30) {
    points += 1;
    reasons.push(`Lange Unterhaltung: ${stats.promptCount} Prompts seit dem letzten /clear`);
    tips.push('Für ein neues Thema eine neue Session beginnen (/clear).');
  }

  // 4) Long break: the prompt cache has expired, the next prompt has to write the whole context again.
  if (idleMinutes !== undefined && idleMinutes >= 60 && context >= 50_000) {
    points += context >= 100_000 ? 2 : 1;
    reasons.push(`Pause von ${Math.round(idleMinutes)} min: der Cache ist abgelaufen, der nächste Prompt schreibt ${k(context)} Tokens neu`);
    tips.push('Nach längeren Pausen lohnt sich /clear fast immer.');
  }

  // 5) Little room left in the 5h limit while the context is large.
  if ((fiveHourPercent ?? 0) >= 80 && context >= 50_000) {
    points += 1;
    reasons.push(`5-Stunden-Limit bei ${Math.round(fiveHourPercent!)} % – ein großer Kontext verbraucht den Rest schnell`);
  }

  const level: EfficiencyLevel = points >= 3 ? 'bad' : points === 2 ? 'warn' : 'ok';
  if (level === 'ok' && reasons.length === 0) {
    tips.push('Alles im grünen Bereich – weiter so.');
  }
  return { level, score: Math.max(0, 100 - points * 22), reasons, tips: [...new Set(tips)], metrics };
}

function k(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1).replace('.', ',')}k` : String(n);
}
