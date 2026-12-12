import * as vscode from 'vscode';
import { EfficiencyResult } from './efficiency';
import { projection } from './forecast';
import {
  BarStyle,
  Severity,
  formatDateTime,
  formatDuration,
  formatNumber,
  formatPercent,
  formatTokens,
  severity,
  severityColor,
  svgBar,
  textBar,
} from './render/bars';
import { SessionStats } from './session';
import { totalTokens } from './transcript';
import { LimitSnapshot, LimitWindow } from './usageApi';

export interface ViewConfig {
  warn: number;
  danger: number;
  barWidth: number;
  barStyle: BarStyle;
  showTokens: boolean;
  showEfficiency: boolean;
  animateWarning: boolean;
}

export interface ViewState {
  limits?: LimitSnapshot;
  limitError?: string;
  loading: boolean;
  stats: SessionStats;
  efficiency: EfficiencyResult;
  flash?: string;
}

const FIVE_HOURS = 5 * 3_600_000;
const WEEK = 7 * 24 * 3_600_000;

const SEVERITY_THEME: Record<Severity, string> = { ok: 'charts.green', warn: 'charts.yellow', danger: 'charts.red' };

export class StatusBar implements vscode.Disposable {
  private readonly five: vscode.StatusBarItem;
  private readonly week: vscode.StatusBarItem;
  private readonly tokens: vscode.StatusBarItem;
  private readonly eff: vscode.StatusBarItem;
  private pulseTimer?: NodeJS.Timeout;
  private pulseOn = false;
  private lastState?: ViewState;

  constructor(private cfg: ViewConfig) {
    const mk = (id: string, prio: number, name: string, cmd: string) => {
      const it = vscode.window.createStatusBarItem(`claudeUsage.${id}`, vscode.StatusBarAlignment.Right, prio);
      it.name = `Claude Usage – ${name}`;
      it.command = cmd;
      return it;
    };
    this.five = mk('fiveHour', 1004, '5-Stunden-Limit', 'claudeUsage.openDashboard');
    this.week = mk('weekly', 1003, 'Wochenlimit', 'claudeUsage.openDashboard');
    this.tokens = mk('tokens', 1002, 'Session-Tokens', 'claudeUsage.openDashboard');
    this.eff = mk('efficiency', 1001, 'Effizienz', 'claudeUsage.efficiencyActions');
  }

  setConfig(cfg: ViewConfig): void {
    this.cfg = cfg;
    if (this.lastState) this.render(this.lastState);
  }

  render(state: ViewState): void {
    this.lastState = state;
    this.renderLimit(this.five, '$(clock)', '5h', '5-Stunden-Limit', state.limits?.fiveHour, FIVE_HOURS, state);
    this.renderLimit(this.week, '$(calendar)', 'Woche', 'Wochenlimit', state.limits?.weekly, WEEK, state);
    this.renderTokens(state);
    this.renderEfficiency(state);
  }

  // ---------------------------------------------------------------- Limits

  private renderLimit(
    item: vscode.StatusBarItem,
    icon: string,
    short: string,
    title: string,
    w: LimitWindow | undefined,
    windowMs: number,
    state: ViewState,
  ): void {
    const { warn, danger, barWidth, barStyle } = this.cfg;
    if (!w) {
      item.text = state.loading ? `$(sync~spin) ${short}` : `${icon} ${short} –`;
      item.color = undefined;
      item.backgroundColor = undefined;
      const md = this.md();
      md.appendMarkdown(`### ${icon} ${title}\n\n`);
      md.appendMarkdown(state.limitError ? `$(error) ${escapeMd(state.limitError)}\n\n` : 'Noch keine Daten …\n\n');
      md.appendMarkdown(footer(state));
      item.tooltip = md;
      item.show();
      return;
    }

    const sev = severity(w.percent, warn, danger);
    const estimate = state.limits?.source === 'local' ? '~' : '';
    item.text = `${icon} ${short} ${textBar(w.percent, barWidth, barStyle)} ${estimate}${Math.round(w.percent)}%`;
    item.color = new vscode.ThemeColor(SEVERITY_THEME[sev]);
    item.backgroundColor =
      sev === 'danger' ? new vscode.ThemeColor('statusBarItem.errorBackground') : undefined;

    const md = this.md();
    md.appendMarkdown(`### ${icon} ${title}\n\n`);
    md.appendMarkdown(`![${formatPercent(w.percent)}](${svgBar(w.percent, sev, { label: formatPercent(w.percent) })})\n\n`);
    md.appendMarkdown(
      `<span style="color:${severityColor(sev)};">**${formatPercent(w.percent)}**</span> verbraucht · noch **${formatPercent(Math.max(0, 100 - w.percent))}** frei\n\n`,
    );
    if (w.resetsAt) {
      md.appendMarkdown(`$(history) Reset in **${formatDuration(w.resetsAt - Date.now())}** (${formatDateTime(w.resetsAt)})\n\n`);
      const proj = projection(w, windowMs);
      if (proj !== undefined) {
        const projSev = severity(proj, warn, danger);
        const icon2 = proj >= 100 ? '$(flame)' : '$(graph-line)';
        md.appendMarkdown(
          `${icon2} Prognose bei gleichem Tempo: <span style="color:${severityColor(projSev)};">**${formatPercent(proj)}**</span> bis zum Reset\n\n`,
        );
      }
    } else if (state.limits?.source === 'local') {
      md.appendMarkdown(windowMs === WEEK ? `$(history) Rollierendes 7-Tage-Fenster\n\n` : `$(history) Kein aktives 5h-Fenster\n\n`);
    }
    if (state.limits?.details?.length) {
      md.appendMarkdown(state.limits.details.map((d) => `$(info) ${escapeMd(d)}`).join('  \n') + '\n\n');
    }
    if (state.limitError) md.appendMarkdown(`$(warning) ${escapeMd(state.limitError)}\n\n`);
    md.appendMarkdown(footer(state));
    item.tooltip = md;
    item.show();
  }

  // ---------------------------------------------------------------- Tokens

  private renderTokens(state: ViewState): void {
    if (!this.cfg.showTokens) {
      this.tokens.hide();
      return;
    }
    const s = state.stats;
    const total = totalTokens(s.total);
    this.tokens.text = state.flash ? `$(check) ${state.flash}` : `$(pulse) ${formatTokens(total)}`;
    this.tokens.color = state.flash ? new vscode.ThemeColor('charts.green') : undefined;

    const e = state.efficiency.metrics;
    const md = this.md();
    md.appendMarkdown(`### $(pulse) Tokens dieser Session\n\n`);
    if (!s.file) {
      md.appendMarkdown('Keine Claude-Code-Session für diesen Workspace gefunden.\n\n');
    } else {
      md.appendMarkdown(`**${formatNumber(total)}** Tokens seit ${s.startedAt ? formatDateTime(s.startedAt) : 'Sessionstart'}\n\n`);
      md.appendMarkdown(
        [
          '| | Tokens |',
          '|:--|--:|',
          `| $(arrow-right) Eingabe | ${formatNumber(s.total.input)} |`,
          `| $(arrow-left) Ausgabe | ${formatNumber(s.total.output)} |`,
          `| $(database) Cache gelesen | ${formatNumber(s.total.cacheRead)} |`,
          `| $(save) Cache geschrieben | ${formatNumber(s.total.cacheWrite)} |`,
          totalTokens(s.subagents) > 0 ? `| $(organization) davon Subagents | ${formatNumber(totalTokens(s.subagents))} |` : '',
        ]
          .filter(Boolean)
          .join('\n') + '\n\n',
      );
      const fillPct = e.fill * 100;
      const sev = severity(fillPct, 50, 75);
      md.appendMarkdown(`**Kontext:** ${formatTokens(e.context)} von ${formatTokens(e.contextWindow)}\n\n`);
      md.appendMarkdown(`![Kontext](${svgBar(fillPct, sev, { height: 12 })})\n\n`);
      md.appendMarkdown(`$(comment-discussion) ${s.promptCount} Prompts · $(server-process) ${s.requestCount} API-Anfragen\n\n`);
    }
    md.appendMarkdown(`---\n\n$(info) Wird bei **/clear** automatisch auf 0 gesetzt · [Manuell zurücksetzen](command:claudeUsage.resetSession)`);
    this.tokens.tooltip = md;
    this.tokens.show();
  }

  // ---------------------------------------------------------------- Efficiency

  private renderEfficiency(state: ViewState): void {
    if (!this.cfg.showEfficiency) {
      this.eff.hide();
      this.stopPulse();
      return;
    }
    const r = state.efficiency;
    const it = this.eff;
    it.backgroundColor = undefined;
    it.color = undefined;

    switch (r.level) {
      case 'idle':
        it.text = '$(circle-large-outline)';
        it.color = new vscode.ThemeColor('descriptionForeground');
        this.stopPulse();
        break;
      case 'ok':
        it.text = '$(zap) effizient';
        it.color = new vscode.ThemeColor('charts.green');
        this.stopPulse();
        break;
      case 'warn':
        it.text = '$(dashboard) mäßig';
        it.color = new vscode.ThemeColor('charts.yellow');
        this.stopPulse();
        break;
      case 'bad':
        it.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
        it.color = new vscode.ThemeColor('statusBarItem.warningForeground');
        it.text = '$(warning) /clear?';
        this.startPulse();
        break;
    }

    const titles = { idle: 'Noch keine Daten', ok: 'Effizient', warn: 'Wird ineffizient', bad: 'Ineffizient – /clear empfohlen' };
    const icons = { idle: '$(circle-large-outline)', ok: '$(zap)', warn: '$(dashboard)', bad: '$(warning)' };
    const sev: Severity = r.level === 'bad' ? 'danger' : r.level === 'warn' ? 'warn' : 'ok';

    const md = this.md();
    md.appendMarkdown(`### ${icons[r.level]} ${titles[r.level]}\n\n`);
    md.appendMarkdown(`![Score ${r.score}](${svgBar(r.score, sev, { label: `Effizienz-Score ${r.score}/100` })})\n\n`);
    if (r.reasons.length) {
      md.appendMarkdown(r.reasons.map((x) => `- ${escapeMd(x)}`).join('\n') + '\n\n');
    }
    if (r.tips.length) {
      md.appendMarkdown(r.tips.map((x) => `$(lightbulb) ${escapeMd(x)}`).join('  \n') + '\n\n');
    }
    md.appendMarkdown(`---\n\n[$(copy) /clear kopieren](command:claudeUsage.copyClear) · [$(list-unordered) Optionen](command:claudeUsage.efficiencyActions)`);
    it.tooltip = md;
    it.show();
  }

  private startPulse(): void {
    if (this.pulseTimer || !this.cfg.animateWarning) return;
    this.pulseTimer = setInterval(() => {
      this.pulseOn = !this.pulseOn;
      this.eff.text = this.pulseOn ? '$(flame) /clear?' : '$(warning) /clear?';
    }, 1200);
  }

  private stopPulse(): void {
    if (this.pulseTimer) clearInterval(this.pulseTimer);
    this.pulseTimer = undefined;
  }

  private md(): vscode.MarkdownString {
    const md = new vscode.MarkdownString(undefined, true);
    md.isTrusted = { enabledCommands: ['claudeUsage.refresh', 'claudeUsage.openDashboard', 'claudeUsage.resetSession', 'claudeUsage.copyClear', 'claudeUsage.efficiencyActions'] };
    md.supportHtml = true;
    return md;
  }

  dispose(): void {
    this.stopPulse();
    for (const it of [this.five, this.week, this.tokens, this.eff]) it.dispose();
  }
}

function footer(state: ViewState): string {
  const src = state.limits?.source === 'api' ? '$(cloud) Claude-API' : state.limits?.source === 'local' ? '$(file) lokale Schätzung' : '';
  const at = state.limits ? ` · ${new Date(state.limits.fetchedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : '';
  return `---\n\n${src}${at} · [$(refresh) Aktualisieren](command:claudeUsage.refresh) · [$(graph) Dashboard](command:claudeUsage.openDashboard)`;
}

function escapeMd(s: string): string {
  return s.replace(/[\\`*_[\]<>|]/g, (c) => `\\${c}`);
}
