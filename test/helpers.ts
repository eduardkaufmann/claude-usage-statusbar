import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

let n = 0;

export function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'cus-test-'));
}

export function assistant(opts: { id?: string; ts?: string; input?: number; output?: number; cacheRead?: number; cacheWrite?: number; sidechain?: boolean } = {}): string {
  const id = opts.id ?? `msg_${++n}`;
  return JSON.stringify({
    type: 'assistant',
    isSidechain: !!opts.sidechain,
    timestamp: opts.ts ?? '2026-12-12T10:00:00.000Z',
    requestId: `req_${id}`,
    message: {
      id,
      model: 'claude-opus-5-5',
      role: 'assistant',
      content: [{ type: 'text', text: 'ok' }],
      usage: {
        input_tokens: opts.input ?? 10,
        output_tokens: opts.output ?? 100,
        cache_read_input_tokens: opts.cacheRead ?? 1000,
        cache_creation_input_tokens: opts.cacheWrite ?? 50,
      },
    },
  });
}

export function prompt(text = 'Hallo', ts = '2026-12-12T09:59:00.000Z'): string {
  return JSON.stringify({ type: 'user', timestamp: ts, message: { role: 'user', content: text } });
}

export function toolResult(): string {
  return JSON.stringify({ type: 'user', timestamp: '2026-12-12T10:00:01.000Z', message: { role: 'user', content: [{ type: 'tool_result', content: 'x' }] } });
}

export function clearMarker(ts = '2026-12-12T11:00:00.000Z'): string {
  return JSON.stringify({ type: 'system', subtype: 'local_command', timestamp: ts, commandRun: { command: 'clear', args: '' } });
}
