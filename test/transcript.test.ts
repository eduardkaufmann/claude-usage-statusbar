import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { FileTail, parseLine } from '../src/transcript';
import { encodeProjectPath } from '../src/paths';
import { assistant, clearMarker, prompt, tmpDir, toolResult } from './helpers';

describe('encodeProjectPath', () => {
  it('replaces every non-alphanumeric character with a dash', () => {
    expect(encodeProjectPath('/home/edik/projects/Verbrauchserweiterung')).toBe('-home-edik-projects-Verbrauchserweiterung');
    expect(encodeProjectPath('/home/a/my.app_v2')).toBe('-home-a-my-app-v2');
  });
});

describe('parseLine', () => {
  it('reads usage from assistant messages', () => {
    const ev = parseLine(assistant({ id: 'm1', input: 1, output: 2, cacheRead: 3, cacheWrite: 4 }));
    expect(ev).toMatchObject({ kind: 'request', record: { id: 'm1:req_m1', input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } });
  });
  it('recognises the /clear marker', () => {
    expect(parseLine(clearMarker())?.kind).toBe('clear');
  });
  it('counts real prompts but not tool results or slash commands', () => {
    expect(parseLine(prompt())?.kind).toBe('prompt');
    expect(parseLine(toolResult())).toBeUndefined();
    expect(parseLine(prompt('<command-name>/clear</command-name>'))).toBeUndefined();
  });
  it('ignores broken lines', () => {
    expect(parseLine('{kaputt')).toBeUndefined();
    expect(parseLine('')).toBeUndefined();
  });
});

describe('FileTail', () => {
  it('returns only complete new lines and keeps the rest for later', () => {
    const f = path.join(tmpDir(), 'a.jsonl');
    fs.writeFileSync(f, 'eins\nzw');
    const t = new FileTail(f);
    expect(t.readNewLines()).toEqual(['eins']);
    fs.appendFileSync(f, 'ei\ndrei\n');
    expect(t.readNewLines()).toEqual(['zwei', 'drei']);
    expect(t.readNewLines()).toEqual([]);
  });
  it('starts over when the file is truncated', () => {
    const f = path.join(tmpDir(), 'b.jsonl');
    fs.writeFileSync(f, 'aaaa\nbbbb\n');
    const t = new FileTail(f);
    t.readNewLines();
    fs.writeFileSync(f, 'c\n');
    expect(t.readNewLines()).toEqual(['c']);
  });
});
