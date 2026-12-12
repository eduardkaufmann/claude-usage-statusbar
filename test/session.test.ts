import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { ResetReason, SessionTracker } from '../src/session';
import { totalTokens } from '../src/transcript';
import { assistant, clearMarker, prompt, tmpDir } from './helpers';

function setup() {
  const dir = tmpDir();
  const resets: ResetReason[] = [];
  const tracker = new SessionTracker((r) => resets.push(r));
  return { dir, resets, tracker };
}

describe('SessionTracker', () => {
  it('adds up tokens and removes duplicates', () => {
    const { dir, tracker } = setup();
    const f = path.join(dir, 's1.jsonl');
    const line = assistant({ id: 'dup', input: 10, output: 100, cacheRead: 1000, cacheWrite: 50 });
    fs.writeFileSync(f, [prompt(), line, line, line].join('\n') + '\n');
    tracker.update(f);
    const s = tracker.current;
    expect(totalTokens(s.total)).toBe(1160);
    expect(s.requestCount).toBe(1);
    expect(s.promptCount).toBe(1);
  });

  it('resets on a /clear marker inside the file', () => {
    const { dir, tracker, resets } = setup();
    const f = path.join(dir, 's1.jsonl');
    fs.writeFileSync(f, [prompt(), assistant()].join('\n') + '\n');
    tracker.update(f);
    expect(tracker.current.requestCount).toBe(1);
    fs.appendFileSync(f, clearMarker() + '\n');
    tracker.update(f);
    expect(tracker.current.requestCount).toBe(0);
    expect(totalTokens(tracker.current.total)).toBe(0);
    expect(resets).toEqual(['clear']);
  });

  it('resets when a new session file becomes active (Claude Code /clear)', () => {
    const { dir, tracker, resets } = setup();
    const a = path.join(dir, 'a.jsonl');
    const b = path.join(dir, 'b.jsonl');
    fs.writeFileSync(a, assistant() + '\n');
    fs.writeFileSync(b, [clearMarker(), assistant({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0 })].join('\n') + '\n');
    tracker.update(a);
    tracker.update(b);
    expect(totalTokens(tracker.current.total)).toBe(2);
    expect(resets).toEqual(['new-session']);
  });

  it('manual reset counts only new requests', () => {
    const { dir, tracker } = setup();
    const f = path.join(dir, 's.jsonl');
    fs.writeFileSync(f, assistant({ id: 'alt' }) + '\n');
    tracker.update(f);
    tracker.reset();
    expect(totalTokens(tracker.current.total)).toBe(0);
    fs.appendFileSync(f, assistant({ id: 'alt' }) + '\n' + assistant({ id: 'neu', input: 5, output: 5, cacheRead: 0, cacheWrite: 0 }) + '\n');
    tracker.update(f);
    expect(totalTokens(tracker.current.total)).toBe(10);
  });

  it('counts subagent transcripts as part of the session', () => {
    const { dir, tracker } = setup();
    const f = path.join(dir, 'sess.jsonl');
    fs.writeFileSync(f, assistant({ input: 1, output: 0, cacheRead: 0, cacheWrite: 0 }) + '\n');
    fs.mkdirSync(path.join(dir, 'sess', 'subagents'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'sess', 'subagents', 'agent-1.jsonl'), assistant({ input: 7, output: 0, cacheRead: 0, cacheWrite: 0, sidechain: true }) + '\n');
    tracker.update(f);
    expect(totalTokens(tracker.current.total)).toBe(8);
    expect(totalTokens(tracker.current.subagents)).toBe(7);
    expect(tracker.current.requestCount).toBe(1);
  });
});
