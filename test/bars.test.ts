import { describe, expect, it } from 'vitest';
import { formatDuration, formatTokens, severity, svgBar, textBar } from '../src/render/bars';
import { projection } from '../src/forecast';

describe('textBar', () => {
  it('is empty at 0 % and full at 100 %', () => {
    expect(textBar(0, 8)).toBe('░░░░░░░░');
    expect(textBar(100, 8)).toBe('████████');
    expect(textBar(150, 8)).toBe('████████');
  });
  it('blocks: half steps, 1 % is still visible', () => {
    expect(textBar(37.5, 8)).toBe('███░░░░░');
    expect(textBar(50 + 100 / 16, 8)).toBe('████▓░░░');
    expect(textBar(1, 8)).toBe('▓░░░░░░░');
    expect([...textBar(1, 8)].length).toBe(8);
  });
  it('smooth: eighth steps', () => {
    expect(textBar(50 + 100 / 64, 8, 'smooth')).toBe('████▏░░░');
    expect(textBar(87.5, 8, 'smooth')).toBe('███████░');
  });
  it('alternative styles', () => {
    expect(textBar(50, 4, 'pills')).toBe('▰▰▱▱');
    expect(textBar(25, 4, 'line')).toBe('━───');
  });
});

describe('helpers', () => {
  it('severity', () => {
    expect(severity(10, 60, 85)).toBe('ok');
    expect(severity(60, 60, 85)).toBe('warn');
    expect(severity(90, 60, 85)).toBe('danger');
  });
  it('formatTokens', () => {
    expect(formatTokens(950)).toBe('950');
    expect(formatTokens(8_420)).toBe('8,4k');
    expect(formatTokens(84_200)).toBe('84k');
    expect(formatTokens(1_234_567)).toBe('1,23 M');
  });
  it('formatDuration', () => {
    expect(formatDuration(12 * 60_000)).toBe('12 min');
    expect(formatDuration(134 * 60_000)).toBe('2 h 14 min');
    expect(formatDuration(76 * 3_600_000)).toBe('3 T 4 h');
  });
  it('svgBar returns a valid data URI', () => {
    const uri = svgBar(42, 'ok', { label: '42 %' });
    expect(uri.startsWith('data:image/svg+xml;base64,')).toBe(true);
    expect(Buffer.from(uri.split(',')[1], 'base64').toString()).toContain('42 %');
  });
});

describe('projection', () => {
  const H = 3_600_000;
  it('extrapolates linearly up to the reset', () => {
    // 2.5 h of 5 h elapsed, 40 % used -> 80 %
    expect(projection({ percent: 40, resetsAt: 2.5 * H }, 5 * H, 0)).toBeCloseTo(80);
  });
  it('no prognosis at the start of the window', () => {
    expect(projection({ percent: 5, resetsAt: 4.9 * H }, 5 * H, 0)).toBeUndefined();
  });
});
