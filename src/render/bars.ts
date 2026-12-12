export type BarStyle = 'blocks' | 'smooth' | 'pills' | 'line';

const EIGHTHS = ['', '▏', '▎', '▍', '▌', '▋', '▊', '▉'];

/**
 * Text bar for the status bar.
 * - `blocks`: █ ▓ ░ – half steps; classic CP437 glyphs, present in every font (default)
 * - `smooth`: eighth steps (▏▎▍▌▋▊▉), finer, but not every font has these glyphs
 * - `pills` / `line`: ▰▱ / ━─
 */
export function textBar(percent: number, width: number, style: BarStyle = 'blocks'): string {
  const p = clamp(percent, 0, 100) / 100;
  if (style === 'blocks' || style === 'smooth') {
    const steps = style === 'smooth' ? 8 : 2;
    let units = Math.round(p * width * steps);
    if (units === 0 && p > 0) units = 1; // anything used should be visible
    const full = Math.floor(units / steps);
    const part = units % steps;
    const partial = part ? (style === 'smooth' ? EIGHTHS[part] : '▓') : '';
    const empty = width - full - (part ? 1 : 0);
    return '█'.repeat(full) + partial + '░'.repeat(Math.max(0, empty));
  }
  const filled = Math.round(p * width);
  const [on, off] = style === 'pills' ? ['▰', '▱'] : ['━', '─'];
  return on.repeat(filled) + off.repeat(width - filled);
}

export type Severity = 'ok' | 'warn' | 'danger';

export function severity(percent: number, warn: number, danger: number): Severity {
  return percent >= danger ? 'danger' : percent >= warn ? 'warn' : 'ok';
}

const PALETTE: Record<Severity, [string, string]> = {
  ok: ['#2ecc71', '#27ae60'],
  warn: ['#f1c40f', '#e67e22'],
  danger: ['#e74c3c', '#c0392b'],
};

export function severityColor(s: Severity): string {
  return PALETTE[s][0];
}

/**
 * SVG bar with a gradient, gloss and scale marks, as a data URI for Markdown tooltips.
 */
export function svgBar(percent: number, sev: Severity, opts: { width?: number; height?: number; label?: string } = {}): string {
  const w = opts.width ?? 280;
  const h = opts.height ?? 16;
  const p = clamp(percent, 0, 100);
  const fillW = Math.max(p > 0 ? h : 0, (w * p) / 100);
  const [c1, c2] = PALETTE[sev];
  const r = h / 2;
  const ticks = [25, 50, 75]
    .map((t) => `<line x1="${(w * t) / 100}" y1="3" x2="${(w * t) / 100}" y2="${h - 3}" stroke="#ffffff" stroke-opacity="0.18" stroke-width="1"/>`)
    .join('');
  const label = opts.label
    ? `<text x="${w / 2}" y="${h / 2 + 4}" text-anchor="middle" font-family="Segoe UI,Ubuntu,sans-serif" font-size="11" font-weight="600" fill="#ffffff" fill-opacity="0.95">${escapeXml(opts.label)}</text>`
    : '';
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<defs>` +
    `<linearGradient id="g" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>` +
    `<linearGradient id="s" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.35"/><stop offset="0.5" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `<clipPath id="c"><rect width="${w}" height="${h}" rx="${r}"/></clipPath>` +
    `</defs>` +
    `<g clip-path="url(#c)">` +
    `<rect width="${w}" height="${h}" fill="#808080" fill-opacity="0.22"/>` +
    `<rect width="${fillW.toFixed(1)}" height="${h}" fill="url(#g)"/>` +
    `<rect width="${fillW.toFixed(1)}" height="${h}" fill="url(#s)"/>` +
    ticks +
    `</g>` +
    label +
    `</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2).replace('.', ',')} M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1_000) return `${(n / 1000).toFixed(1).replace('.', ',')}k`;
  return String(Math.round(n));
}

export function formatNumber(n: number): string {
  return Math.round(n).toLocaleString('de-DE');
}

export function formatPercent(p: number): string {
  return p < 10 && p > 0 ? `${p.toFixed(1).replace('.', ',')} %` : `${Math.round(p)} %`;
}

/** "2 h 14 min", "3 T 4 h", "12 min" */
export function formatDuration(ms: number): string {
  if (ms <= 0) return 'jetzt';
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ${min % 60} min`;
  const d = Math.floor(h / 24);
  return `${d} T ${h % 24} h`;
}

/** "Mo, 15.12. 10:00" */
export function formatDateTime(ms: number): string {
  const d = new Date(ms);
  const day = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()];
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${day}, ${pad(d.getDate())}.${pad(d.getMonth() + 1)}. ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : 0));
}

function escapeXml(s: string): string {
  return s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);
}
