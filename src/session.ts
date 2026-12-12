import * as path from 'path';
import { safeReaddir } from './paths';
import { FileTail, RequestRecord, Usage, emptyUsage, parseLine } from './transcript';

export interface SessionStats {
  file?: string;
  startedAt?: number;
  /** All tokens of the session (main thread + subagents). */
  total: Usage;
  /** Share of the total that subagents produced. */
  subagents: Usage;
  /** Requests of the main thread, oldest first (at most the last 50). */
  recent: RequestRecord[];
  requestCount: number;
  promptCount: number;
  lastActivity?: number;
}

export type ResetReason = 'clear' | 'new-session' | 'manual';

const MAX_RECENT = 50;

export function emptyStats(file?: string): SessionStats {
  return { file, total: emptyUsage(), subagents: emptyUsage(), recent: [], requestCount: 0, promptCount: 0 };
}

/**
 * Follows the transcript of the active session and adds up its tokens.
 * Resets on /clear (marker in the log or a new session file) and on manual reset.
 */
export class SessionTracker {
  private mainTail?: FileTail;
  private subTails = new Map<string, FileTail>();
  private seen = new Set<string>();
  private stats: SessionStats = emptyStats();

  constructor(private readonly onReset: (reason: ResetReason) => void = () => {}) {}

  get current(): SessionStats {
    return this.stats;
  }

  /**
   * Switches to `file` if it differs from the followed file, then reads new lines.
   * Returns true if anything changed.
   */
  update(file: string | undefined): boolean {
    let changed = false;
    if (file !== this.mainTail?.file) {
      const hadSession = !!this.mainTail;
      this.mainTail = file ? new FileTail(file) : undefined;
      this.subTails.clear();
      this.seen.clear();
      this.stats = emptyStats(file);
      changed = true;
      if (hadSession && file) this.onReset('new-session');
    }
    if (!this.mainTail) return changed;

    for (const line of this.mainTail.readNewLines()) {
      changed = this.apply(line, false) || changed;
    }

    const subDir = path.join(this.mainTail.file.replace(/\.jsonl$/, ''), 'subagents');
    for (const entry of safeReaddir(subDir)) {
      if (!entry.endsWith('.jsonl')) continue;
      const f = path.join(subDir, entry);
      let tail = this.subTails.get(f);
      if (!tail) {
        tail = new FileTail(f);
        this.subTails.set(f, tail);
      }
      for (const line of tail.readNewLines()) {
        changed = this.apply(line, true) || changed;
      }
    }
    return changed;
  }

  /** Manual reset: start counting from zero, but keep following the same file. */
  reset(): void {
    this.stats = emptyStats(this.stats.file);
    this.onReset('manual');
  }

  private apply(line: string, fromSubagent: boolean): boolean {
    const ev = parseLine(line);
    if (!ev) return false;
    const s = this.stats;

    switch (ev.kind) {
      case 'clear': {
        if (fromSubagent) return false;
        const hadData = s.requestCount > 0 || s.promptCount > 0;
        this.stats = emptyStats(s.file);
        this.stats.startedAt = ev.timestamp;
        if (hadData) this.onReset('clear');
        return true;
      }
      case 'prompt': {
        if (fromSubagent) return false;
        s.promptCount++;
        s.startedAt ??= ev.timestamp;
        s.lastActivity = ev.timestamp;
        return true;
      }
      case 'request': {
        const r = ev.record;
        if (this.seen.has(r.id)) return false;
        this.seen.add(r.id);
        s.startedAt ??= r.timestamp;
        s.lastActivity = Math.max(s.lastActivity ?? 0, r.timestamp);
        add(s.total, r);
        if (fromSubagent || r.sidechain) {
          add(s.subagents, r);
        } else {
          s.requestCount++;
          s.recent.push(r);
          if (s.recent.length > MAX_RECENT) s.recent.shift();
        }
        return true;
      }
    }
  }
}

function add(target: Usage, u: Usage): void {
  target.input += u.input;
  target.output += u.output;
  target.cacheRead += u.cacheRead;
  target.cacheWrite += u.cacheWrite;
}
