import * as fs from 'fs';

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** One deduplicated API request from a transcript. */
export interface RequestRecord extends Usage {
  id: string;
  timestamp: number;
  model?: string;
  sidechain: boolean;
}

export type TranscriptEvent =
  | { kind: 'request'; record: RequestRecord }
  | { kind: 'prompt'; timestamp: number }
  | { kind: 'clear'; timestamp: number };

export const emptyUsage = (): Usage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

export function totalTokens(u: Usage): number {
  return u.input + u.output + u.cacheRead + u.cacheWrite;
}

/** Tokens sent to the model in a request = size of the context at that moment. */
export function contextTokens(u: Usage): number {
  return u.input + u.cacheRead + u.cacheWrite;
}

/**
 * Parses a single JSONL line into an event. Returns undefined for lines that do not matter.
 * Deduplication happens in the caller, because Claude Code writes one line per content block
 * and each of them repeats the usage of the whole message.
 */
export function parseLine(line: string): TranscriptEvent | undefined {
  if (!line || line[0] !== '{') return undefined;
  let d: any;
  try {
    d = JSON.parse(line);
  } catch {
    return undefined;
  }
  const ts = Date.parse(d.timestamp) || Date.now();

  if (d.type === 'system' && d.subtype === 'local_command' && d.commandRun?.command === 'clear') {
    return { kind: 'clear', timestamp: ts };
  }

  if (d.type === 'assistant' && d.message?.usage) {
    const u = d.message.usage;
    const id = String(d.message.id ?? d.requestId ?? d.uuid ?? '');
    if (!id) return undefined;
    return {
      kind: 'request',
      record: {
        id: `${id}:${d.requestId ?? ''}`,
        timestamp: ts,
        model: d.message.model,
        sidechain: !!d.isSidechain,
        input: num(u.input_tokens),
        output: num(u.output_tokens),
        cacheRead: num(u.cache_read_input_tokens),
        cacheWrite: num(u.cache_creation_input_tokens),
      },
    };
  }

  if (d.type === 'user' && !d.isMeta && !d.isSidechain && d.message?.role === 'user') {
    const c = d.message.content;
    const text = typeof c === 'string' ? c : Array.isArray(c) ? c.find((b: any) => b?.type === 'text')?.text : undefined;
    const isToolResult = Array.isArray(c) && c.some((b: any) => b?.type === 'tool_result');
    if (typeof text === 'string' && !isToolResult && !text.startsWith('<local-command') && !text.startsWith('<command-')) {
      return { kind: 'prompt', timestamp: ts };
    }
  }
  return undefined;
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/**
 * Reads a growing file incrementally. Remembers the byte offset and keeps an incomplete last line
 * for the next read.
 */
export class FileTail {
  private offset = 0;
  private rest = '';

  constructor(readonly file: string) {}

  /** Returns all complete new lines since the last call. Starts over if the file was truncated. */
  readNewLines(): string[] {
    let size: number;
    try {
      size = fs.statSync(this.file).size;
    } catch {
      return [];
    }
    if (size < this.offset) {
      this.offset = 0;
      this.rest = '';
    }
    if (size === this.offset) return [];

    const fd = fs.openSync(this.file, 'r');
    try {
      const len = size - this.offset;
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, this.offset);
      this.offset = size;
      const text = this.rest + buf.toString('utf8');
      const lines = text.split('\n');
      this.rest = lines.pop() ?? '';
      return lines;
    } finally {
      fs.closeSync(fd);
    }
  }
}

/** Reads a whole file and yields deduplicated requests (used by the local estimate). */
export function readRequests(file: string, sinceMs: number, seen: Set<string>): RequestRecord[] {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const out: RequestRecord[] = [];
  for (const line of text.split('\n')) {
    // Fast pre-filter: only assistant lines carry usage.
    if (!line.includes('"usage"')) continue;
    const ev = parseLine(line);
    if (ev?.kind !== 'request' || ev.record.timestamp < sinceMs || seen.has(ev.record.id)) continue;
    seen.add(ev.record.id);
    out.push(ev.record);
  }
  return out;
}
