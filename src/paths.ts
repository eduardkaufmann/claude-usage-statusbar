import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/** Base directory of Claude Code data (~/.claude, or $CLAUDE_CONFIG_DIR, or a custom setting). */
export function resolveClaudeHome(custom?: string): string {
  if (custom && custom.trim()) {
    return custom.replace(/^~(?=$|[\\/])/, os.homedir());
  }
  if (process.env.CLAUDE_CONFIG_DIR) {
    return process.env.CLAUDE_CONFIG_DIR;
  }
  return path.join(os.homedir(), '.claude');
}

/** Claude Code stores transcripts in a folder named after the cwd, with every non-alphanumeric char replaced by "-". */
export function encodeProjectPath(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-');
}

export function projectDir(claudeHome: string, cwd: string): string {
  return path.join(claudeHome, 'projects', encodeProjectPath(cwd));
}

interface SessionMeta {
  sessionId?: string;
  cwd?: string;
  updatedAt?: number;
  startedAt?: number;
}

/**
 * Finds the transcript file of the session that is currently active for the given workspace folders.
 * Prefers the live session registry (~/.claude/sessions/*.json), falls back to the newest .jsonl file.
 */
export function findActiveTranscript(claudeHome: string, cwds: string[]): string | undefined {
  const candidates: { file: string; ts: number }[] = [];

  const sessionsDir = path.join(claudeHome, 'sessions');
  for (const entry of safeReaddir(sessionsDir)) {
    if (!entry.endsWith('.json')) continue;
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(sessionsDir, entry), 'utf8')) as SessionMeta;
      if (!meta.sessionId || !meta.cwd || !cwds.includes(meta.cwd)) continue;
      const file = path.join(projectDir(claudeHome, meta.cwd), `${meta.sessionId}.jsonl`);
      const st = safeStat(file);
      if (st) candidates.push({ file, ts: Math.max(st.mtimeMs, meta.updatedAt ?? 0) });
    } catch {
      /* ignore broken or half-written files */
    }
  }

  for (const cwd of cwds) {
    const dir = projectDir(claudeHome, cwd);
    for (const entry of safeReaddir(dir)) {
      if (!entry.endsWith('.jsonl')) continue;
      const file = path.join(dir, entry);
      const st = safeStat(file);
      if (st) candidates.push({ file, ts: st.mtimeMs });
    }
  }

  candidates.sort((a, b) => b.ts - a.ts);
  return candidates[0]?.file;
}

/** All transcript files of all projects modified after `sinceMs`. */
export function listRecentTranscripts(claudeHome: string, sinceMs: number): string[] {
  const root = path.join(claudeHome, 'projects');
  const out: string[] = [];
  for (const proj of safeReaddir(root)) {
    const dir = path.join(root, proj);
    if (!safeStat(dir)?.isDirectory()) continue;
    for (const entry of safeReaddir(dir)) {
      if (entry.endsWith('.jsonl')) {
        pushIfRecent(out, path.join(dir, entry), sinceMs);
        continue;
      }
      // Subagent transcripts: <project>/<sessionId>/subagents/*.jsonl
      const subDir = path.join(dir, entry, 'subagents');
      for (const sub of safeReaddir(subDir)) {
        if (sub.endsWith('.jsonl')) pushIfRecent(out, path.join(subDir, sub), sinceMs);
      }
    }
  }
  return out;
}

function pushIfRecent(out: string[], file: string, sinceMs: number): void {
  const st = safeStat(file);
  if (st && st.mtimeMs >= sinceMs) out.push(file);
}

export function safeReaddir(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

export function safeStat(file: string): fs.Stats | undefined {
  try {
    return fs.statSync(file);
  } catch {
    return undefined;
  }
}
