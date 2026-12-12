import * as vscode from 'vscode';
import { contextTokens, totalTokens } from './transcript';
import { ViewState } from './statusBar';

/** Serialisable data for the webview. */
function toPayload(state: ViewState, thresholds: { warn: number; danger: number }) {
  const s = state.stats;
  return {
    thresholds,
    loading: state.loading,
    error: state.limitError,
    limits: state.limits && {
      source: state.limits.source,
      fetchedAt: state.limits.fetchedAt,
      details: state.limits.details ?? [],
      fiveHour: state.limits.fiveHour,
      weekly: state.limits.weekly,
    },
    session: {
      hasSession: !!s.file,
      startedAt: s.startedAt,
      total: totalTokens(s.total),
      usage: s.total,
      subagents: totalTokens(s.subagents),
      prompts: s.promptCount,
      requests: s.requestCount,
      contextSeries: s.recent.map((r) => contextTokens(r)),
    },
    efficiency: state.efficiency,
    now: Date.now(),
  };
}

export class Dashboard implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private lastState?: ViewState;

  constructor(private thresholds: () => { warn: number; danger: number }) {}

  open(state: ViewState): void {
    this.lastState = state;
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Beside, true);
      this.update(state);
      return;
    }
    this.panel = vscode.window.createWebviewPanel('claudeUsage.dashboard', 'Claude Verbrauch', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, {
      enableScripts: true,
      retainContextWhenHidden: false,
    });
    this.panel.webview.html = html(nonce());
    this.panel.webview.onDidReceiveMessage((m) => {
      if (m?.type === 'ready' && this.lastState) this.update(this.lastState);
      if (m?.type === 'command' && typeof m.command === 'string' && m.command.startsWith('claudeUsage.')) {
        vscode.commands.executeCommand(m.command);
      }
    });
    this.panel.onDidDispose(() => (this.panel = undefined));
  }

  update(state: ViewState): void {
    this.lastState = state;
    this.panel?.webview.postMessage({ type: 'state', payload: toPayload(state, this.thresholds()) });
  }

  dispose(): void {
    this.panel?.dispose();
  }
}

function nonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 32; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function html(n: string): string {
  return /* html */ `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${n}'; script-src 'nonce-${n}'; img-src data:;">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style nonce="${n}">
  :root {
    --ok1:#2ecc71; --ok2:#27ae60; --warn1:#f1c40f; --warn2:#e67e22; --bad1:#e74c3c; --bad2:#c0392b;
    --card: color-mix(in srgb, var(--vscode-editor-foreground) 5%, transparent);
    --border: color-mix(in srgb, var(--vscode-editor-foreground) 12%, transparent);
    --muted: var(--vscode-descriptionForeground);
  }
  * { box-sizing: border-box; }
  body { font-family: var(--vscode-font-family); color: var(--vscode-editor-foreground); padding: 20px 24px; margin: 0; }
  header { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:18px; }
  h1 { font-size: 1.35em; margin:0; font-weight:600; letter-spacing:.2px; }
  h1 .dot { display:inline-block; width:10px; height:10px; border-radius:50%; margin-right:8px; background:var(--ok1); box-shadow:0 0 10px var(--ok1); vertical-align:middle; }
  .src { color: var(--muted); font-size:.85em; }
  .grid { display:grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap:14px; }
  .card { background: var(--card); border:1px solid var(--border); border-radius:12px; padding:16px 18px; }
  .card h2 { font-size:.8em; text-transform:uppercase; letter-spacing:1.2px; color:var(--muted); margin:0 0 10px; font-weight:600; }
  .big { font-size:2.1em; font-weight:700; line-height:1.1; font-variant-numeric: tabular-nums; }
  .big small { font-size:.45em; color:var(--muted); font-weight:500; margin-left:4px; }
  .bar { position:relative; height:14px; border-radius:7px; background: color-mix(in srgb, var(--vscode-editor-foreground) 12%, transparent); overflow:hidden; margin:12px 0 8px; }
  .bar .fill { position:absolute; inset:0 auto 0 0; width:0; border-radius:7px; transition: width 1.1s cubic-bezier(.2,.8,.2,1), background .6s; }
  .bar .fill::after { content:''; position:absolute; inset:0; background: linear-gradient(180deg, rgba(255,255,255,.35), rgba(255,255,255,0) 55%); }
  .bar .fill.shine::before { content:''; position:absolute; top:0; bottom:0; width:60px; background: linear-gradient(90deg, transparent, rgba(255,255,255,.35), transparent); animation: shine 2.8s infinite; }
  @keyframes shine { from { left:-60px; } to { left:100%; } }
  .bar .proj { position:absolute; top:-2px; bottom:-2px; width:2px; background: var(--vscode-editor-foreground); opacity:.55; transition:left 1.1s; }
  .bar .ticks { position:absolute; inset:0; background: repeating-linear-gradient(90deg, transparent 0 calc(25% - 1px), rgba(255,255,255,.15) calc(25% - 1px) 25%); }
  .ok   { background: linear-gradient(90deg, var(--ok1), var(--ok2)); }
  .warn { background: linear-gradient(90deg, var(--warn1), var(--warn2)); }
  .bad  { background: linear-gradient(90deg, var(--bad1), var(--bad2)); }
  .meta { display:flex; justify-content:space-between; color:var(--muted); font-size:.85em; gap:8px; flex-wrap:wrap; }
  .stack { display:flex; height:12px; border-radius:6px; overflow:hidden; margin:12px 0 10px; }
  .stack span { transition: flex-grow 1s; min-width:0; }
  .legend { display:grid; grid-template-columns: auto 1fr auto; gap:4px 10px; font-size:.88em; align-items:center; }
  .legend i { width:10px; height:10px; border-radius:3px; display:inline-block; }
  .legend .n { text-align:right; font-variant-numeric: tabular-nums; }
  .c-in{background:#3498db}.c-out{background:#9b59b6}.c-cr{background:#1abc9c}.c-cw{background:#e67e22}
  .eff { display:flex; gap:18px; align-items:center; }
  .gauge { position:relative; width:110px; height:110px; flex:none; }
  .gauge svg { transform: rotate(-90deg); }
  .gauge circle { fill:none; stroke-width:10; }
  .gauge .bg { stroke: color-mix(in srgb, var(--vscode-editor-foreground) 12%, transparent); }
  .gauge .fg { stroke-linecap:round; transition: stroke-dashoffset 1.2s cubic-bezier(.2,.8,.2,1), stroke .6s; }
  .gauge .val { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; font-weight:700; font-size:1.6em; }
  .gauge .val small { font-size:.45em; color:var(--muted); font-weight:500; }
  .badge { display:inline-block; padding:3px 10px; border-radius:999px; font-size:.8em; font-weight:600; margin-bottom:6px; }
  .badge.ok{background:color-mix(in srgb,var(--ok1) 22%,transparent);color:var(--ok1)}
  .badge.warn{background:color-mix(in srgb,var(--warn1) 22%,transparent);color:var(--warn1)}
  .badge.bad{background:color-mix(in srgb,var(--bad1) 25%,transparent);color:var(--bad1); animation: pulse 1.6s infinite;}
  .badge.idle{background:var(--card);color:var(--muted)}
  @keyframes pulse { 0%,100% { box-shadow:0 0 0 0 color-mix(in srgb,var(--bad1) 60%,transparent);} 50% { box-shadow:0 0 0 6px transparent; } }
  ul { margin:6px 0; padding-left:18px; } li { margin:3px 0; }
  .tips { color:var(--muted); font-size:.9em; }
  .spark { width:100%; height:70px; margin-top:8px; }
  .spark path.area { fill: url(#sg); } .spark path.line { fill:none; stroke:#3498db; stroke-width:2; }
  .spark line { stroke: var(--bad1); stroke-dasharray: 4 3; opacity:.7; }
  .actions { display:flex; gap:8px; flex-wrap:wrap; }
  button { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border:0; border-radius:6px; padding:6px 12px; cursor:pointer; font: inherit; }
  button:hover { background: var(--vscode-button-secondaryHoverBackground); }
  button.primary { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  button.primary:hover { background: var(--vscode-button-hoverBackground); }
  .wide { grid-column: 1 / -1; }
  .mt { margin-top:10px; }
  .err { color: var(--vscode-errorForeground); font-size:.85em; margin-top:6px; }
</style>
</head>
<body>
<header>
  <h1><span class="dot" id="dot"></span>Claude Verbrauch</h1>
  <div class="actions">
    <button data-cmd="claudeUsage.refresh">⟳ Aktualisieren</button>
    <button data-cmd="claudeUsage.resetSession">↺ Session zurücksetzen</button>
    <button class="primary" data-cmd="claudeUsage.copyClear">/clear kopieren</button>
  </div>
</header>

<div class="grid">
  <section class="card">
    <h2>5-Stunden-Limit</h2>
    <div class="big" id="fiveP">–</div>
    <div class="bar"><div class="ticks"></div><div class="fill" id="fiveBar"></div><div class="proj" id="fiveProj" hidden></div></div>
    <div class="meta"><span id="fiveReset"></span><span id="fiveProjTxt"></span></div>
  </section>

  <section class="card">
    <h2>Wochenlimit</h2>
    <div class="big" id="weekP">–</div>
    <div class="bar"><div class="ticks"></div><div class="fill" id="weekBar"></div><div class="proj" id="weekProj" hidden></div></div>
    <div class="meta"><span id="weekReset"></span><span id="weekProjTxt"></span></div>
  </section>

  <section class="card">
    <h2>Diese Session</h2>
    <div class="big" id="tokTotal">–</div>
    <div class="stack" id="stack"><span class="c-in"></span><span class="c-out"></span><span class="c-cr"></span><span class="c-cw"></span></div>
    <div class="legend" id="legend"></div>
    <div class="meta mt"><span id="sessMeta"></span></div>
  </section>

  <section class="card">
    <h2>Effizienz</h2>
    <div class="eff">
      <div class="gauge">
        <svg width="110" height="110" viewBox="0 0 110 110"><circle class="bg" cx="55" cy="55" r="46"/><circle class="fg" id="gauge" cx="55" cy="55" r="46" stroke-dasharray="289" stroke-dashoffset="289"/></svg>
        <div class="val"><span id="score">–</span><small>Score</small></div>
      </div>
      <div>
        <span class="badge idle" id="badge">–</span>
        <ul id="reasons"></ul>
      </div>
    </div>
    <div class="tips" id="tips"></div>
  </section>

  <section class="card wide">
    <h2>Kontextgröße pro Anfrage</h2>
    <div class="meta"><span id="ctxNow"></span><span>gestrichelt = 75 % des Kontextfensters</span></div>
    <svg class="spark" id="spark" viewBox="0 0 600 70" preserveAspectRatio="none">
      <defs><linearGradient id="sg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#3498db" stop-opacity=".45"/><stop offset="1" stop-color="#3498db" stop-opacity="0"/></linearGradient></defs>
    </svg>
    <div class="src" id="src"></div>
    <div class="err" id="err"></div>
  </section>
</div>

<script nonce="${n}">
  const vscode = acquireVsCodeApi();
  document.querySelectorAll('button[data-cmd]').forEach(b => b.addEventListener('click', () => vscode.postMessage({ type:'command', command: b.dataset.cmd })));
  const $ = id => document.getElementById(id);
  const de = n => Math.round(n).toLocaleString('de-DE');
  const pct = p => (p > 0 && p < 10 ? p.toFixed(1).replace('.', ',') : Math.round(p)) + ' %';
  const tok = n => n >= 1e6 ? (n/1e6).toFixed(2).replace('.', ',') + ' M' : n >= 1e4 ? Math.round(n/1e3) + 'k' : n >= 1e3 ? (n/1e3).toFixed(1).replace('.', ',') + 'k' : String(Math.round(n));
  const dur = ms => { if (ms <= 0) return 'jetzt'; const m = Math.round(ms/6e4); if (m < 60) return m + ' min'; const h = Math.floor(m/60); if (h < 24) return h + ' h ' + (m%60) + ' min'; return Math.floor(h/24) + ' T ' + (h%24) + ' h'; };
  const sevCls = (p, t) => p >= t.danger ? 'bad' : p >= t.warn ? 'warn' : 'ok';

  function limit(prefix, w, windowMs, t, now, local) {
    const fill = $(prefix + 'Bar'), proj = $(prefix + 'Proj');
    if (!w) { $(prefix + 'P').textContent = '–'; fill.style.width = '0'; return; }
    $(prefix + 'P').innerHTML = (local ? '~' : '') + pct(w.percent) + '<small>verbraucht</small>';
    fill.className = 'fill shine ' + sevCls(w.percent, t);
    requestAnimationFrame(() => fill.style.width = Math.min(100, w.percent) + '%');
    $(prefix + 'Reset').textContent = w.resetsAt ? 'Reset in ' + dur(w.resetsAt - now) : (local ? 'rollierend / geschätzt' : '');
    let p;
    if (w.resetsAt) { const el = windowMs - (w.resetsAt - now); if (el > windowMs * 0.1) p = w.percent / el * windowMs; }
    if (p !== undefined) {
      proj.hidden = false; proj.style.left = Math.min(99.5, p) + '%';
      $(prefix + 'ProjTxt').textContent = 'Prognose: ' + pct(p) + (p >= 100 ? ' ⚠' : '');
    } else { proj.hidden = true; $(prefix + 'ProjTxt').textContent = ''; }
  }

  function spark(series, windowSize) {
    const svg = $('spark');
    svg.querySelectorAll('path,line').forEach(e => e.remove());
    if (!series.length) return;
    const W = 600, H = 70, max = Math.max(windowSize * 0.8, ...series) * 1.05;
    const pts = series.map((v, i) => [series.length === 1 ? W : i / (series.length - 1) * W, H - v / max * (H - 4)]);
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    const ns = 'http://www.w3.org/2000/svg';
    const area = document.createElementNS(ns, 'path'); area.setAttribute('class', 'area'); area.setAttribute('d', d + ' L' + W + ' ' + H + ' L0 ' + H + ' Z');
    const line = document.createElementNS(ns, 'path'); line.setAttribute('class', 'line'); line.setAttribute('d', d);
    const y = H - windowSize * 0.75 / max * (H - 4);
    const lim = document.createElementNS(ns, 'line'); lim.setAttribute('x1', 0); lim.setAttribute('x2', W); lim.setAttribute('y1', y); lim.setAttribute('y2', y);
    svg.append(area, line, lim);
  }

  window.addEventListener('message', e => {
    if (e.data?.type !== 'state') return;
    const s = e.data.payload, t = s.thresholds, now = s.now, local = s.limits?.source === 'local';
    limit('five', s.limits?.fiveHour, 5*3600e3, t, now, local);
    limit('week', s.limits?.weekly, 7*24*3600e3, t, now, local);

    const ss = s.session, u = ss.usage;
    $('tokTotal').innerHTML = ss.hasSession ? de(ss.total) + '<small>Tokens</small>' : '–';
    const parts = [u.input, u.output, u.cacheRead, u.cacheWrite];
    const sum = parts.reduce((a, b) => a + b, 0) || 1;
    [...$('stack').children].forEach((el, i) => el.style.flexGrow = String(parts[i] / sum));
    const names = ['Eingabe', 'Ausgabe', 'Cache gelesen', 'Cache geschrieben'], cls = ['c-in','c-out','c-cr','c-cw'];
    $('legend').innerHTML = names.map((nm, i) => '<i class="' + cls[i] + '"></i><span>' + nm + '</span><span class="n">' + de(parts[i]) + '</span>').join('');
    $('sessMeta').textContent = ss.hasSession
      ? ss.prompts + ' Prompts · ' + ss.requests + ' Anfragen' + (ss.subagents ? ' · Subagents ' + tok(ss.subagents) : '') + (ss.startedAt ? ' · seit ' + new Date(ss.startedAt).toLocaleTimeString('de-DE', {hour:'2-digit', minute:'2-digit'}) : '')
      : 'Keine Claude-Code-Session für diesen Workspace gefunden';

    const ef = s.efficiency, lvlCls = { idle:'idle', ok:'ok', warn:'warn', bad:'bad' }[ef.level];
    const label = { idle:'Noch keine Daten', ok:'⚡ Effizient', warn:'Wird ineffizient', bad:'⚠ Ineffizient – /clear empfohlen' }[ef.level];
    $('badge').className = 'badge ' + lvlCls; $('badge').textContent = label;
    $('score').textContent = ef.level === 'idle' ? '–' : ef.score;
    const g = $('gauge'); const col = { idle:'#888', ok:'#2ecc71', warn:'#f1c40f', bad:'#e74c3c' }[ef.level];
    g.style.stroke = col; g.style.strokeDashoffset = String(289 * (1 - (ef.level === 'idle' ? 0 : ef.score / 100)));
    $('dot').style.background = col; $('dot').style.boxShadow = '0 0 10px ' + col;
    $('reasons').innerHTML = ef.reasons.map(r => '<li>' + r.replace(/</g, '&lt;') + '</li>').join('');
    $('tips').innerHTML = ef.tips.map(r => '💡 ' + r.replace(/</g, '&lt;')).join('<br>');

    const m = ef.metrics;
    $('ctxNow').textContent = 'Aktuell ' + tok(m.context) + ' von ' + tok(m.contextWindow) + ' (' + Math.round(m.fill * 100) + ' %)';
    spark(ss.contextSeries, m.contextWindow);

    $('src').textContent = s.limits ? 'Quelle: ' + (local ? 'lokale Schätzung' : 'Claude-API') + ' · Stand ' + new Date(s.limits.fetchedAt).toLocaleTimeString('de-DE') + (s.limits.details.length ? ' · ' + s.limits.details.join(' · ') : '') : '';
    $('err').textContent = s.error || '';
  });
  vscode.postMessage({ type: 'ready' });
</script>
</body>
</html>`;
}
