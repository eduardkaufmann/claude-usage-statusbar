import * as fs from 'fs';
import * as vscode from 'vscode';
import { Dashboard } from './dashboard';
import { EfficiencyResult, rateEfficiency } from './efficiency';
import { estimateLocal } from './localEstimate';
import { findActiveTranscript, projectDir, resolveClaudeHome } from './paths';
import { BarStyle, formatTokens } from './render/bars';
import { ResetReason, SessionTracker } from './session';
import { StatusBar, ViewConfig, ViewState } from './statusBar';
import { LimitSnapshot, UsageApiError, fetchUsage } from './usageApi';

const SESSION_POLL_MS = 2_000;
const RENDER_TICK_MS = 30_000;
/** An API value that is younger than this is preferred over the local estimate when an error occurs. */
const API_STALE_MS = 15 * 60_000;

interface Config extends ViewConfig {
  source: 'auto' | 'api' | 'local';
  pollIntervalSeconds: number;
  contextWindow: number;
  fiveHourBudget: number;
  weeklyBudget: number;
  notifications: boolean;
  claudeHome: string;
}

function readConfig(): Config {
  const c = vscode.workspace.getConfiguration('claudeUsage');
  return {
    source: c.get('source', 'auto'),
    pollIntervalSeconds: Math.max(30, c.get('pollIntervalSeconds', 60)),
    contextWindow: c.get('contextWindow', 200_000),
    fiveHourBudget: c.get('local.fiveHourTokenLimit', 6_000_000),
    weeklyBudget: c.get('local.weeklyTokenLimit', 85_000_000),
    warn: c.get('thresholds.warn', 60),
    danger: c.get('thresholds.danger', 85),
    barWidth: Math.min(20, Math.max(4, c.get('barWidth', 8))),
    barStyle: c.get<BarStyle>('barStyle', 'blocks'),
    showTokens: c.get('showTokens', true),
    showEfficiency: c.get('showEfficiency', true),
    animateWarning: c.get('animateWarning', true),
    notifications: c.get('efficiencyNotifications', true),
    claudeHome: resolveClaudeHome(c.get('claudeHome', '')),
  };
}

class Controller implements vscode.Disposable {
  private cfg = readConfig();
  private readonly bar = new StatusBar(this.cfg);
  private readonly dashboard = new Dashboard(() => ({ warn: this.cfg.warn, danger: this.cfg.danger }));
  private readonly tracker = new SessionTracker((r) => this.onSessionReset(r));
  private limits?: LimitSnapshot;
  private lastApi?: LimitSnapshot;
  private limitError?: string;
  private loading = true;
  private flash?: string;
  private flashTimer?: NodeJS.Timeout;
  private efficiency!: EfficiencyResult;
  private lastLevel?: string;
  private dismissedFor?: string;
  private timers: NodeJS.Timeout[] = [];
  private limitTimer?: NodeJS.Timeout;
  private backoff = 1;
  private watchers: fs.FSWatcher[] = [];
  private disposables: vscode.Disposable[] = [];

  constructor(private readonly log: vscode.LogOutputChannel) {
    this.disposables.push(
      vscode.commands.registerCommand('claudeUsage.openDashboard', () => this.dashboard.open(this.state())),
      vscode.commands.registerCommand('claudeUsage.refresh', () => this.refreshAll()),
      vscode.commands.registerCommand('claudeUsage.resetSession', () => this.tracker.reset()),
      vscode.commands.registerCommand('claudeUsage.copyClear', () => this.copyClear()),
      vscode.commands.registerCommand('claudeUsage.efficiencyActions', () => this.efficiencyActions()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (!e.affectsConfiguration('claudeUsage')) return;
        this.cfg = readConfig();
        this.bar.setConfig(this.cfg);
        this.setupWatchers();
        this.refreshAll();
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        this.setupWatchers();
        this.refreshSession();
      }),
    );

    this.refreshSession(true);
    this.render();
    this.refreshLimits();
    this.setupWatchers();
    this.timers.push(
      setInterval(() => this.refreshSession(), SESSION_POLL_MS),
      setInterval(() => this.render(), RENDER_TICK_MS),
    );
  }

  // ------------------------------------------------------------------ Data

  private workspaceCwds(): string[] {
    return (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme === 'file').map((f) => f.uri.fsPath);
  }

  private refreshSession(force = false): void {
    const file = findActiveTranscript(this.cfg.claudeHome, this.workspaceCwds());
    let changed = false;
    try {
      changed = this.tracker.update(file);
    } catch (e) {
      this.log.warn(`Transcript konnte nicht gelesen werden: ${String(e)}`);
    }
    if (changed || force) this.render();
  }

  private async refreshLimits(): Promise<void> {
    if (this.limitTimer) clearTimeout(this.limitTimer);
    const { source, claudeHome } = this.cfg;
    try {
      if (source === 'local') {
        this.limits = this.localEstimate();
        this.limitError = undefined;
      } else {
        try {
          this.limits = await fetchUsage(claudeHome);
          this.lastApi = this.limits;
          this.limitError = undefined;
          this.backoff = 1;
        } catch (e) {
          const err = e instanceof UsageApiError ? e : new UsageApiError(String(e));
          this.log.info(`Usage-API: ${err.message}`);
          if (err.status === 429) this.backoff = Math.min(this.backoff * 2, 16);
          if (this.lastApi && Date.now() - this.lastApi.fetchedAt < API_STALE_MS) {
            this.limits = this.lastApi;
            this.limitError = `${err.message} – zeige letzten API-Stand`;
          } else if (source === 'auto') {
            this.limits = this.localEstimate();
            this.limitError = `API nicht erreichbar (${err.message}) – lokale Schätzung`;
          } else {
            this.limits = undefined;
            this.limitError = err.message;
          }
        }
      }
    } catch (e) {
      this.limitError = `Fehler: ${String(e)}`;
      this.log.error(String(e));
    } finally {
      this.loading = false;
      this.render();
      this.limitTimer = setTimeout(() => this.refreshLimits(), this.cfg.pollIntervalSeconds * 1000 * this.backoff);
    }
  }

  private localEstimate(): LimitSnapshot {
    return estimateLocal(this.cfg.claudeHome, { fiveHourBudget: this.cfg.fiveHourBudget, weeklyBudget: this.cfg.weeklyBudget });
  }

  private refreshAll(): void {
    this.loading = !this.limits;
    this.refreshSession(true);
    this.refreshLimits();
  }

  /** fs.watch on the project folders makes updates near-instant; polling remains as a safety net. */
  private setupWatchers(): void {
    this.watchers.forEach((w) => w.close());
    this.watchers = [];
    let timer: NodeJS.Timeout | undefined;
    const onChange = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => this.refreshSession(), 250);
    };
    for (const cwd of this.workspaceCwds()) {
      try {
        this.watchers.push(fs.watch(projectDir(this.cfg.claudeHome, cwd), onChange));
      } catch {
        /* folder does not exist yet – polling covers it */
      }
    }
  }

  // ------------------------------------------------------------------ View

  private state(): ViewState {
    return {
      limits: this.limits,
      limitError: this.limitError,
      loading: this.loading,
      stats: this.tracker.current,
      efficiency: this.efficiency,
      flash: this.flash,
    };
  }

  private render(): void {
    const stats = this.tracker.current;
    this.efficiency = rateEfficiency({
      stats,
      contextWindow: this.cfg.contextWindow,
      fiveHourPercent: this.limits?.fiveHour?.percent,
    });
    // "Hide warning for this session": show it as yellow instead of red.
    if (this.efficiency.level === 'bad' && this.dismissedFor && this.dismissedFor === stats.file) {
      this.efficiency = { ...this.efficiency, level: 'warn' };
    }
    this.maybeNotify();
    const state = this.state();
    this.bar.render(state);
    this.dashboard.update(state);
  }

  private maybeNotify(): void {
    const level = this.efficiency.level;
    const prev = this.lastLevel;
    this.lastLevel = level;
    if (level !== 'bad' || prev === 'bad' || prev === undefined || !this.cfg.notifications) return;

    const ctx = formatTokens(this.efficiency.metrics.context);
    vscode.window
      .showWarningMessage(
        `Claude: Diese Session arbeitet ineffizient (Kontext ${ctx} Tokens). Jeder weitere Prompt verarbeitet den gesamten Kontext erneut – ein /clear vor dem nächsten Prompt spart Limit.`,
        '/clear kopieren',
        'Details',
        'Für diese Session ausblenden',
      )
      .then((choice) => {
        if (choice === '/clear kopieren') this.copyClear();
        else if (choice === 'Details') this.dashboard.open(this.state());
        else if (choice === 'Für diese Session ausblenden') this.dismiss();
      });
  }

  private onSessionReset(reason: ResetReason): void {
    this.dismissedFor = undefined;
    this.lastLevel = undefined;
    const text = { clear: '/clear – Session zurückgesetzt', 'new-session': 'Neue Session', manual: 'Zähler zurückgesetzt' }[reason];
    this.log.info(`Session-Reset: ${reason}`);
    this.flash = text;
    if (this.flashTimer) clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => {
      this.flash = undefined;
      this.render();
    }, 3500);
    this.render();
  }

  // ------------------------------------------------------------------ Actions

  private async copyClear(): Promise<void> {
    await vscode.env.clipboard.writeText('/clear');
    vscode.window.setStatusBarMessage('$(check) „/clear“ kopiert – im Claude-Eingabefeld einfügen und Enter drücken', 4000);
  }

  private dismiss(): void {
    this.dismissedFor = this.tracker.current.file;
    this.render();
  }

  private async efficiencyActions(): Promise<void> {
    const r = this.efficiency;
    const head = { idle: '$(circle-large-outline) Noch keine Daten', ok: '$(zap) Effizient', warn: '$(dashboard) Wird ineffizient', bad: '$(warning) Ineffizient' }[r.level];
    type Item = vscode.QuickPickItem & { run?: () => void };
    const items: Item[] = [
      { label: `${head} · Score ${r.score}/100`, kind: vscode.QuickPickItemKind.Separator },
      ...r.reasons.map((x) => ({ label: `$(circle-small-filled) ${x}` })),
      ...r.tips.map((x) => ({ label: `$(lightbulb) ${x}` })),
      { label: 'Aktionen', kind: vscode.QuickPickItemKind.Separator },
      { label: '$(copy) /clear in die Zwischenablage kopieren', run: () => this.copyClear() },
      { label: '$(graph) Dashboard öffnen', run: () => this.dashboard.open(this.state()) },
      { label: '$(debug-restart) Session-Zähler manuell zurücksetzen', run: () => this.tracker.reset() },
    ];
    if (r.level === 'bad') items.push({ label: '$(eye-closed) Warnung für diese Session ausblenden', run: () => this.dismiss() });
    const pick = await vscode.window.showQuickPick(items, { title: 'Claude – Token-Effizienz', placeHolder: 'Aktion wählen' });
    pick?.run?.();
  }

  dispose(): void {
    this.timers.forEach(clearInterval);
    if (this.limitTimer) clearTimeout(this.limitTimer);
    if (this.flashTimer) clearTimeout(this.flashTimer);
    this.watchers.forEach((w) => w.close());
    this.disposables.forEach((d) => d.dispose());
    this.bar.dispose();
    this.dashboard.dispose();
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const log = vscode.window.createOutputChannel('Claude Usage', { log: true });
  context.subscriptions.push(log, new Controller(log));
}

export function deactivate(): void {}
