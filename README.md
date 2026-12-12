# Claude Usage Statusbar

**Dein Claude-Code-Verbrauch auf einen Blick – direkt in der VS-Code-Statusleiste.**

![Vorschau](media/preview.png)

- 🕑 **5-Stunden-Limit** als Balken, der sich füllt, mit Prozent, Reset-Countdown und Prognose
- 📅 **Wochenlimit** genauso, mit Aufteilung nach Produkt (Claude Code / Chats)
- ∿ **Tokens der aktuellen Session**, wird bei **`/clear`** automatisch auf 0 gesetzt
- ⚡ **Effizienz-Icon**: grün = effizient, gelb = wird teuer, orange pulsierend = **`/clear` empfohlen**
- 📊 **Dashboard** mit animierten Balken, Effizienz-Score und Verlauf der Kontextgröße

## So sieht es aus

| Element | Beispiel | Klick |
|---|---|---|
| 5-Stunden-Limit | `🕑 5h ███▓░░░░ 46%` | Dashboard |
| Wochenlimit | `📅 Woche █░░░░░░░ 14%` | Dashboard |
| Session-Tokens | `∿ 84k` | Dashboard |
| Effizienz | `⚡ effizient` · `◔ mäßig` · `⚠ /clear?` | Hinweise & Aktionen |

Die Balken füllen sich in halben Zeichen-Schritten (optional `smooth`: Achtel-Schritte) und färben sich je nach Verbrauch **grün → gelb → rot**. Ab der Gefahrenschwelle wird zusätzlich der Hintergrund rot hinterlegt. Fährst du mit der Maus über ein Element, erscheint ein Tooltip mit Gradient-Balken, Reset-Zeit, Prognose („bei gleichem Tempo erreichst du 92 % bis zum Reset“) und Detailaufschlüsselung.

## Effizienz-Bewertung

Bei jedem Prompt schickt Claude Code den **gesamten bisherigen Kontext** erneut ans Modell. Je größer die Unterhaltung, desto teurer wird jede weitere Nachricht, auch wenn die Antwort kurz ist. Die Erweiterung bewertet deshalb laufend:

| Kriterium | Wird kritisch, wenn … |
|---|---|
| Kontextgröße | > 50 % / 75 % / 90 % des Kontextfensters oder > 100k / 160k Tokens |
| Ergebnis pro Aufwand | weniger als 1 % der verarbeiteten Tokens sind Ausgabe |
| Länge der Unterhaltung | mehr als 30 Prompts seit dem letzten `/clear` |
| Lange Pause | > 60 min Pause: der Prompt-Cache ist abgelaufen, der nächste Prompt schreibt den ganzen Kontext neu |
| Limit fast erreicht | 5h-Limit > 80 % bei großem Kontext |

Daraus ergibt sich ein **Score von 0 bis 100** und eine Stufe. Bei „ineffizient“ wird das Icon orange und pulsiert, und es erscheint einmalig ein Hinweis mit den Aktionen **„/clear kopieren“**, **„Details“** und **„Für diese Session ausblenden“**.

## Woher kommen die Daten?

| Anzeige | Quelle |
|---|---|
| 5h- und Wochenlimit | `https://api.anthropic.com/api/oauth/usage` mit deinem lokalen Claude-Code-Login (`~/.claude/.credentials.json`) |
| Fallback für die Limits | lokale Schätzung aus `~/.claude/projects/**/*.jsonl` |
| Session-Tokens & Effizienz | Transcript der aktiven Session in `~/.claude/projects/<workspace>/` |

> **Hinweis:** Der Usage-Endpunkt ist nicht offiziell dokumentiert. Claude Code nutzt ihn selbst für `/usage`. Die Erweiterung liest den Token **nur**, erneuert ihn nie und schreibt nie in die Datei. Er wird ausschließlich an `api.anthropic.com` gesendet. Ändert sich der Endpunkt, schaltet die Erweiterung automatisch auf die lokale Schätzung um (erkennbar am `~` vor der Prozentzahl).

**Wie wird `/clear` erkannt?** Claude Code legt nach `/clear` eine neue Session-Datei an und schreibt einen `local_command`-Eintrag hinein. Die Erweiterung erkennt beides und setzt den Zähler sofort auf 0 (kurze Bestätigung „/clear – Session zurückgesetzt“ in der Statusleiste). Subagent-Tokens werden zur Session dazugezählt.

## Installation

### Aus dem Release / CI-Artefakt
1. `.vsix` aus den [Releases](https://github.com/eduardkaufmann/claude-usage-statusbar/releases) oder dem CI-Artefakt laden
2. In VS Code: `Erweiterungen` → `…` → **Aus VSIX installieren…**  
   oder: `code --install-extension claude-usage-statusbar-0.1.0.vsix`

### Selbst bauen
```bash
git clone https://github.com/eduardkaufmann/claude-usage-statusbar.git
cd claude-usage-statusbar
npm install
npm run package          # erzeugt claude-usage-statusbar-x.y.z.vsix
code --install-extension claude-usage-statusbar-*.vsix
```

Zum Entwickeln: Ordner in VS Code öffnen, `npm run watch` starten und **F5** drücken (Extension Development Host).

## Befehle

| Befehl | Funktion |
|---|---|
| `Claude Usage: Dashboard öffnen` | Großes Dashboard mit allen Werten |
| `Claude Usage: Jetzt aktualisieren` | Limits sofort neu abfragen |
| `Claude Usage: Session-Zähler zurücksetzen` | Zähler manuell auf 0 setzen |
| `Claude Usage: Effizienz-Hinweise anzeigen` | Begründungen und Aktionen |
| `Claude Usage: /clear in Zwischenablage kopieren` | Zum schnellen Einfügen in Claude Code |

## Einstellungen

| Einstellung | Standard | Beschreibung |
|---|---|---|
| `claudeUsage.source` | `auto` | `auto` (API, sonst Schätzung), `api` oder `local` |
| `claudeUsage.pollIntervalSeconds` | `60` | Abfrageintervall der Limits (min. 30 s) |
| `claudeUsage.contextWindow` | `200000` | Kontextfenster für die Effizienz-Bewertung (1M wird automatisch erkannt) |
| `claudeUsage.thresholds.warn` / `.danger` | `60` / `85` | Farbwechsel der Balken in % |
| `claudeUsage.barWidth` | `8` | Balkenbreite in Zeichen |
| `claudeUsage.barStyle` | `blocks` | `blocks` █▓░ (halbe Schritte), `smooth` (Achtel-Schritte), `pills` ▰▱, `line` ━─ |
| `claudeUsage.showTokens` / `showEfficiency` | `true` | Elemente ein- und ausblenden |
| `claudeUsage.animateWarning` | `true` | Warn-Icon pulsieren lassen |
| `claudeUsage.efficiencyNotifications` | `true` | Einmaliger Hinweis bei „ineffizient“ |
| `claudeUsage.local.fiveHourTokenLimit` | `6000000` | Budget der lokalen Schätzung (gewichtete Tokens) |
| `claudeUsage.local.weeklyTokenLimit` | `85000000` | Budget der lokalen Schätzung pro Woche |
| `claudeUsage.claudeHome` | – | Anderer Pfad als `~/.claude` (auch `$CLAUDE_CONFIG_DIR`) |

**Lokale Schätzung:** Tokens werden nach Preis gewichtet (Output ×5, Cache-Write ×1,25, Cache-Read ×0,1), weil sich die Plan-Limits am Rechenaufwand orientieren. Die Standard-Budgets sind auf einen Pro-Plan mit Opus kalibriert. Für Max-Pläne entsprechend erhöhen.

## Entwicklung

```bash
npm run build       # bundelt nach dist/ (esbuild)
npm run typecheck   # tsc --noEmit
npm test            # vitest
npm run icon        # media/icon.png neu erzeugen
```

Aufbau: `src/usageApi.ts` (Limits), `src/localEstimate.ts` (Fallback), `src/transcript.ts` + `src/session.ts` (Session-Tokens, `/clear`), `src/efficiency.ts` (Bewertung), `src/statusBar.ts` + `src/render/bars.ts` (Darstellung), `src/dashboard.ts` (Webview).

## Lizenz

MIT
