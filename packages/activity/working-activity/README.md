<p align="center">
  <b>English</b> · <a href="README.zh.md">中文</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../../docs/assets/hero-en-dark.webp">
    <img src="../../../docs/assets/hero-en-light.webp" alt="dsh-working-activity: live working-status line for DeepSeek Harness" width="100%">
  </picture>
</p>

<p align="center">
  A live working-status line plugin for <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a> (DSH). While an agent works, it folds the session's durable event stream and live model output into one line across TUI, Web UI, and desktop GUI via a session projection—without writing to the session log (<a href="../../../docs/dsh-working-activity.md">full guide</a> · <a href="../../../docs/gui-compatibility.md">GUI compatibility</a>).
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-working-activity"><img alt="npm version" src="https://img.shields.io/npm/v/dsh-working-activity?style=flat-square&label=npm&color=4B67B4&labelColor=2B3245"></a>
  <a href="https://github.com/ccch1mneyyy/working-activity/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/ccch1mneyyy/working-activity/ci.yml?style=flat-square&label=CI&color=4B67B4&labelColor=2B3245"></a>
  <a href="LICENSE"><img alt="License BSD-3-Clause" src="https://img.shields.io/npm/l/dsh-working-activity?style=flat-square&label=license&color=4B67B4&labelColor=2B3245"></a>
  <a href="package.json"><img alt="Node version" src="https://img.shields.io/node/v/dsh-working-activity?style=flat-square&label=node&color=4B67B4&labelColor=2B3245"></a>
</p>

| | |
| --- | --- |
| **Package** | `dsh-working-activity` (`v0.7.1`) |
| **Host** | DSH `0.1.0-rc.6` through `0.3.0-rc.1` (main development line; npm `latest` is `0.2.2-rc.5`; see [Compatibility](#compatibility)) |
| **Surfaces** | TUI (`dsh-tui`) · Web UI · desktop GUI (`deepseek-harness-desktop`) |
| **Wire transport** | Session projection `workingActivity`; optional ignorable `plugin:working-activity/status` records |
| **Subpath exports** | `.`, `./client`, `./config`, `./events`, `./frames`, `./invariant`, `./lang`, `./projection`, `./status` |
| **Peer policy** | All 12 framework `peerDependencies` marked `optional: true` in `peerDependenciesMeta` |
| **Runtime** | Node `^22.19 \|\| >=24` |
| **License** | BSD-3-Clause |

<br>

<a id="quick-install"></a>
<h3 align="center">Quick install</h3>

<p align="center">Self-mounting bundle—one command mounts it into your profile for Web UI and desktop GUI, with zero manual wiring.</p>

```sh
dsh plugin --profile <profile> add dsh-working-activity
```

<p align="center">
  <sub>Using <code>dsh-tui</code>? It already depends on and mounts this plugin automatically (with <code>publish: false</code>)—install <code>@deepseek-harness-tui/dsh-tui</code> directly and do not add <code>dsh-working-activity</code> a second time to the same profile.</sub>
</p>

<br>

<h3 align="center">One fold, three surfaces</h3>

<p align="center">The Node half owns the state machine and exports the <code>workingActivity</code> session projection. <code>dsh-tui</code>, Web UI, and the Tauri desktop GUI all render the exact same line with zero duplicated phase logic.</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../../docs/assets/f-surfaces-en-dark.webp">
    <img src="../../../docs/assets/f-surfaces-en-light.webp" width="100%" alt="One status line rendered across TUI, Web UI, and desktop GUI">
  </picture>
</p>

<br>

<h3 align="center">Compact HUD &amp; live stall states</h3>

<p align="center">Context pressure, todos, background jobs, Agent Teams, goals, plan mode, and queued follow-ups sit neatly at the end of the line. Waiting for approval, retrying, or compacting surfaces distinct visual states in Web UI and desktop GUI.</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../../docs/assets/f-hud-states-en-dark.webp">
    <img src="../../../docs/assets/f-hud-states-en-light.webp" width="100%" alt="Compact HUD badges and approval, retry, compaction, and failed states">
  </picture>
</p>

<br>

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Requirements](#requirements)
- [Installation](#installation)
  - [TUI](#tui)
  - [Web UI](#web-ui)
  - [Desktop GUI](#desktop-gui)
- [Configuration](#configuration)
- [Projection contract](#projection-contract)
- [Session-record contract](#session-record-contract)
- [Compatibility](#compatibility)
- [Architecture](#architecture)
- [Development](#development)
- [Troubleshooting](#troubleshooting)
- [Privacy and security](#privacy-and-security)
- [License](#license)

## Features

- **Phase-aware status line.** The line moves through `waiting` → `thinking` → `tool` → `done`. Each phase has its own copy, its own rotation cadence, and its own elapsed formatting; settled phases carry a fixed summary rather than a counter.
- **Real tool activity.** A running tool renders as *verb + argument detail + elapsed* (`跑个命令 npm test · 12s`). Results are paired with calls by exact call id; settled failed tools render the failure copy and a `✗` marker (including in `minimal` mode).
- **Turn summary.** On `turn/end` the line becomes `搞定 ✓ · 4 工具 · 总1m23s · 想12s 干11s` — tools completed, thinking time, and working time — and pins the last tool fragment briefly.
- **Task-level elapsed.** The `总` counter measures the whole task, not just the current message turn. A task spans consecutive turns while a next-turn message is queued during a running turn (what a user interjection produces); a turn ending with an empty queue closes the task, so the next message starts a new one. The done summary aggregates tools, thinking/working time, and tokens across that task. Task boundaries rely on durable `agent/inbox/spliced` events (`0.1.7+`); older lines without that signal keep a per-turn counter.
- **Compact HUD.** A short suffix folds operational session facts into the line: context pressure (`ctx 62%`, `⚠` at the warning threshold, `⛔` at danger), todo progress (`2/5 待办`), running background jobs, direct subagents or Agent Team members and active `teamTasks` (including graduated `0.2.2+` continuable teammates), durable goal rounds, plan mode, and queued input. Every signal is feature-flagged; a host that does not publish one simply renders nothing.
- **Live self-narration.** With `narrate` on (the default), the plugin adds one short system-prompt contract asking the model to write a `⏵ …` line at the start of each step. That line surfaces live in the status bar while the durable message keeps it in the transcript. Setting `narrate: false` omits the prompt section and suppresses `⏵` extraction from model output.
- **Bilingual, feature-flagged copy.** Chinese and English pools, day/night variants, long-thinking tiers, weekend and holiday copy, rare eggs, tool combos, model-switch quips, and failure copy are each switchable. `phrases: false` or `mode: minimal` renders plain functional labels.
- **Non-invasive by construction.** The plugin registers no tools, appends no surface events, and never enters derived model history. Its only prompt contribution is the optional narration contract.
- **Optional invariant companion.** `./invariant` validates this package's own activity snapshots — both the legacy `activity/status` event and the current `plugin:working-activity/status` record — checking the phase vocabulary, non-empty `line`, and finite non-negative metrics for loaded sessions and every append thereafter.
- **One fold, three surfaces.** The Node half owns the state machine; the TUI, Web UI, and GUI only render the projected value. No surface re-implements phase logic.

## How it works

The Node half keeps one `ActivityTracker` per session, fed from four inputs:

1. **Durable session events** — `turn/start`, `step/start`, `assistant/message`, `tool/call`, `tool/result`, `turn/end`, `assistant/attempt`, `model/selection`, plus compaction and approval/retry signals.
2. **Live assistant-stream frames** — `agent/assistant-stream` (`start` / `chunk` / `end`), carrying streamed deltas, the first-token instant, and `⏵` narration on the current host line.
3. **Agent status** — `agent/status` (`idle` / `running`).
4. **HUD feature events** — `request/context` (route context window), `todo/write`, `job/registered` / `job/settled`, `subagent/catalog`, `team/member` / `team/task` / `team/mode`, `goal/change`, `plan/mode`, and `agent/inbox/spliced`. Missing signals on older host lines are capability absence, not corruption: the badge is simply omitted.

The tracker renders a plain-text line and exposes the same value in two directions:

- **Projection** — a `workingActivity` session projection folds the durable log and ships to clients. This is the transport for TUI, Web UI, and desktop GUI.
- **Durable records** — with `publish: true`, the rendered snapshot is also appended as a log-only record for consumers that replay the session log. On DSH `0.2.x` this is an ignorable `plugin:working-activity/status` record; older corridors fall back to the legacy `activity/status` event.

| Phase | Entered when | Example line |
| --- | --- | --- |
| `waiting` | A turn is open and the model has not produced a token yet | `等待模型响应 · 总3s` |
| `thinking` | A live token or reasoning delta arrived | `嗯…让我捋捋 · 总12s` |
| `tool` | A `tool/call` is pending its result | `跑个命令 npm test · 12s` |
| `done` | The turn closed | `搞定 ✓ · 4 工具 · 总1m23s · 想12s 干11s` |
| `idle` | No turn is active | *(nothing rendered)* |

## Requirements

- A DSH profile that composes the agent loop and a surface (TUI, Web UI, or desktop GUI).
- Node `^22.19 || >=24`.
- `pnpm` (invoked by the official `dsh plugin` CLI when installing profile plugins).

## Installation

The package is a **self-mounting bundle** whose 12 framework peers (`@deepseek-ai/*`, `react`) are all marked `"optional": true` in `peerDependenciesMeta`, preventing `pnpm` from materializing duplicate host packages and keeping absent optional host services (such as frozen `@deepseek-ai/dsh-invariants` on `0.2.1+`) non-blocking. It declares `dsh.bundle.patch` (`cordis.patch.yml`), so the official CLI installs it and appends it to `dsh.profile.bundles`. At boot, the bundle patch inserts the `working-activity` row into the composition tree automatically.

```sh
dsh plugin --profile <profile> add dsh-working-activity
```

To change a setting, override the row's config **by id** in the profile's user layer (`$DSH_HOME/profiles/<profile>/cordis.patch.yml`). Do not insert a second row with the same id:

```yaml
- id: working-activity
  config:
    lang: en
    publishIntervalMs: 500
```

Check the composed tree:

```sh
dsh --profile <profile> --dump-config
```

### TUI

TUI support ships with `dsh-tui` (e.g. `0.20.2`, validated against DSH `0.2.2-rc.5`). `dsh-tui` depends on this package and mounts it via `@deepseek-harness-tui/dsh-tui/working-activity` (a re-export pinning `publish: false`); the status line is rendered from the `workingActivity` projection. `dsh-tui` and other hosts can also import `./frames` presets, `./config` parser, `./lang` helpers (`langNow`, `setLangOverride`, `invalidateLangCache`), and `./projection` definitions directly.

Install `dsh-tui` into the profile; this plugin arrives as its dependency and must not be added a second time to the same profile:

```sh
dsh plugin --profile <profile> add @deepseek-harness-tui/dsh-tui
dsh --profile <profile>
```

A host that composes this package directly can still use it standalone; when `ctx.tuiPrompt` is provided, the `${activity}` template value is registered and can be enabled with:

```yaml
- id: tui
  config:
    theme:
      leftPrompt: '${cwd}${git/worktree}${activity}${model}${context}'
```

The current DSH line does not compose `tuiPrompt`; on that line the projection is the only TUI transport and this template value is inert.

### Web UI

Install into a profile that composes the Web client, then boot that profile (the shipped `web` profile can also be started directly with `dsh web`):

```sh
dsh plugin --profile <profile> add dsh-working-activity
dsh --profile <profile>
```

The browser half is a published client bundle (`lib/client.js`). The host's client-module loader scans loader entries for `dsh.client` declarations and serves the bundle to the shell. It registers one entry on `conversation.input.dock` — id `activity`, order `15` — rendered as a single dim row above the composer:

- phase-colored breathing marker, host-composed line, and turn tool count (plus distinct `stalled` and `failed` visual states);
- nothing rendered before the first value arrives or while the phase is `idle`;
- elapsed segments re-tick locally every second per mounted pane while `live` (pausing when the tab is hidden), because the projection updates only when a committed event folds.

Declared client cohort in `package.json`:

```json
"dsh": {
  "bundle": { "patch": "./cordis.patch.yml" },
  "client": {
    "platform": "web",
    "inject": [
      "@deepseek-ai/dsh-client-ui-conversation",
      "@deepseek-ai/dsh-client-ui-renderer",
      "@deepseek-ai/dsh-client-ui-session"
    ]
  }
}
```

`dsh.client.inject` lists **boot rows** (package dependencies that must arrive first), not Cordis services. The client plugin's own `inject` export is `['slots']`. `@deepseek-ai/dsh-client-ui-slots` is a shell seed, not a boot row, so it is omitted from `dsh.client.inject`.

### Desktop GUI

The desktop GUI (`deepseek-harness-desktop`, Tauri) shares the Web client entry: the same `platform: "web"` declaration, the same `conversation.input.dock` seat, the same `useProjection('workingActivity')` read, and the same host session projection. The plugin runs inside the kernel Web client (React `18.3.1` on `0.2.0–0.2.2`, React `19` on `0.2.3-alpha.4+` / `0.3.0`), not the GUI host's React tree; the `react` peer range (`^18.2.0 || ^19.0.0`) covers both so a React 19 host does not force a second React copy into the bundle.

Requirements match Web UI: compose the three boot rows above and expose `react/jsx-runtime` in the shell's module seed table. See [`docs/gui-compatibility.md`](../../../docs/gui-compatibility.md) for the verified contract, evidence, and known limits.

## Configuration

All keys are optional; schema defaults apply when omitted. Override them by `id` on the `working-activity` row in the profile's user layer.

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `phrases` | `boolean` | `true` | Playful copy pool. `false` renders plain functional labels. `mode: minimal` turns it off unless set explicitly. |
| `publish` | `boolean` | `false` | Append a log-only working-activity record for log-replaying consumers. On DSH `0.2.x` the record is ignorable (`plugin:working-activity/status`) and does not affect resume; older corridors fall back to legacy `activity/status`. First-party surfaces read the projection and do not need it. See [Session-record contract](#session-record-contract). |
| `tickMs` | `number` | `500` | Host redraw timer toggle (`0` disables the host timer for pure event-only mode; any positive `100–5000` value, step `50`, enables the event-driven `nextWakeAt` one-shot scheduler without an artificial 500 ms polling cap). |
| `publishIntervalMs` | `number` | `2000` | Minimum interval between published records while the line is stable (`500–30000`, step `500`). |
| `detailLimit` | `number` | `40` | Maximum displayed detail length for paths, commands, and patterns (`8–120`). |
| `customActions` | `object` | `{}` | Tool-name → action-copy pools, matched case-insensitively. Example: `{"my_deploy": ["部署一下", "上线中"]}`. |
| `narrate` | `boolean` | `true` | Inject the `⏵` self-narration contract into the system prompt and surface extracted lines. Set `false` to omit the prompt section and suppress `⏵` extraction for a purely event-derived line. |
| `lang` | `'auto' \| 'zh' \| 'en'` | `'auto'` | Copy language. `auto` resolves explicit `./lang` override → `DSH_TUI_LANG` → `~/.dsh-tui/lang.json` → OS locale → default fallback. |
| `frames` | `string` | `'moon8'` | Frame preset name. Informational for UI consumers; `dsh-tui` resolves the persisted frame choice itself. |
| `mode` | `'lively' \| 'minimal'` | `'lively'` | `minimal` keeps functional information only (plain labels, `✗` on failed tools, no playful pools); the `context` HUD remains. |
| `features` | `object` | `{}` | Per-feature switches; explicit values override `mode` defaults. |
| `customPhrases` | `string[]` | `[]` | Extra thinking phrases appended to the base pool (also honored during night hours). |
| `showTokPerSec` | `boolean` | `false` | Show an estimated `~tok/s` prefix while streaming (derived from delta text, not provider usage). |
| `workRemindAt` | `number` | `0` | After this many hours of cumulative active work time across turns (excluding idle gaps), surface a break reminder (`0–24`; `0` disables). |
| `hud` | `boolean` | `true` | Master switch for the compact HUD suffix. `false` hides every badge. |
| `contextWarnAt` | `number` | `80` | Context-pressure percentage that adds `⚠` to the `ctx` badge. |
| `contextDangerAt` | `number` | `95` | Context-pressure percentage that switches the badge to `⛔`. |
| `debugLog` | `boolean` | `false` | Append a JSON trace of each distinct rendered line to `~/.dsh-tui/working-activity-debug.log` (or `DSH_WORKING_ACTIVITY_DEBUG_LOG`). |

Feature flags accepted by `features` and honored by the tracker (17 total):

`phrases`, `rareEggs`, `nightPhrases`, `weekend`, `holidays`, `combo`, `failPhrases`, `modelQuips`, `continuePhrases`, `context`, `todos`, `jobs`, `subagents`, `team`, `goal`, `plan`, `queue`.

HUD switches default on in `lively` mode. `minimal` keeps `context` (the warning is functional) and turns the rest off unless explicitly enabled in `features`. The suffix is capped at four badges (five at `done`) and ordered by operational priority: `context`, `jobs`, `todos`, `team`/`subagents`, `goal`, `plan`, `queue`.

## Projection contract

The projection key is `workingActivity`. It registers when the host composes `sessionProjections`; a profile without a projection registry skips it cleanly without error.

| Field (`0.2.x` definition) | Meaning |
| --- | --- |
| `key` | `'workingActivity'` |
| `stateSchema` | Validates the persisted fold state before it seeds a fold. |
| `stateVersion` | Persisted-cache invalidation version; bumped whenever snapshot shape or fold semantics change. |
| `init(header, inheritedEventCount)` | Initial state for an empty log. |
| `apply(state, event)` | Pure transition. Returns the **same reference** for unmodeled events so the host does zero downstream work. |
| `wire.viewSchema` | Validates the client-facing value before it leaves the host. |
| `wire.view(state)` | Renders the complete client value. |
| `wire.summary` | Set to `false` so DSH `0.2.2+` session-list summary reads do not eagerly fold `workingActivity` for every cold sidebar session. |

The same definition object also carries legacy registry spellings — top-level `schema`, `viewSchema`, `view`, and zero-arg `init` — so one object registers on `0.1.0-rc.6`, `0.1.2-alpha.2`, `0.1.7-rc.2`, and `0.2.x` without version probing. On DSH `0.2.2+`, the plugin retains the `ProjectionHandle` returned by `register()` and reads via `handle.stateOf(session)` (falling back to `registry.stateOf(session, key)` on older lines) to overlay live-only facts (current `⏵` narration and first-token instant) onto the folded value; hosts without it fall back to narration carried by settled messages.

Read the value from a client plugin via the session standard kit:

```ts
const activity = useProjection('workingActivity')
```

<details>
<summary><b>WorkingActivityView wire schema, local ticking &amp; reference reuse</b></summary>
<br>

```ts
interface WorkingActivityView {
  phase: 'idle' | 'waiting' | 'thinking' | 'tool' | 'done'
  line: string            // the line as the host rendered it
  live: boolean           // a live phase whose elapsed text should tick
  label?: string          // current tool action or stage label
  detail?: string         // path / command / pattern fragment
  phrase?: string         // current playful phrase or ⏵ narration
  toolCount: number       // tools completed this turn (task-level total on done)
  phaseStartedAt: number  // epoch ms the current phase began
  toolStartedAt?: number  // epoch ms the displayed (oldest) tool started
  taskStartedAt?: number  // epoch ms the current task began (spans interjections)
  turnStartedAt: number   // epoch ms the current turn began (0 when idle)
  updatedAt: number       // timestamp of the last folded event
  lang: 'zh' | 'en'       // language `line` was rendered in
  stalled?: 'approval' | 'retry' | 'compaction' // active stall reason for UI styling
  failed?: boolean        // whether the settled tool or turn ended in failure
}
```

Because the projection is event-driven, `line` can trail wall-clock time between folds. The wire payload carries timestamps so clients can re-tick the moving segment locally (falling back to host text if the segment shape is unknown). Tool phases expose `toolStartedAt` separately because the displayed tool is the **oldest** active one, whereas `phaseStartedAt` may shift when a concurrent tool starts. Non-tool phases tick `总` from `taskStartedAt`, while `turnStartedAt` tracks the current turn.

`view` reuses the previous wire object whenever every field is unchanged. The RC2 registry compares consecutive results with `Object.is`, so reference reuse suppresses broadcasts for internal-only state changes (such as the no-op portion of a step boundary).

</details>

## Session-record contract

`publish: true` appends a log-only working-activity record for consumers that replay the session log. It is **off by default**: first-party TUI, Web UI, and desktop GUI all read the projection and do not need log publishing.

- **DSH `0.2.x` / `0.3.0` (`0.2.0-rc.2` / `0.2.1-rc.2` / `0.2.2-rc.5` / `0.3.0-alpha.1` / `0.3.0-rc.1`).** Writes via `appendPluginRecord()` with record type `plugin:working-activity/status` (with fallback resolution to `@deepseek-ai/dsh-session-store` on `0.2.3-alpha.4+` / `0.3.0`; on `0.3.0` `dsh-session` is a library). The host marks the record `ignorable: true`; unrecognized records are retained and skipped, so resume stays safe.
- **Older corridors (`0.1.0-rc.6` through `0.1.7-rc.2`).** `appendPluginRecord` does not exist there, so the plugin falls back to the legacy `activity/status` event via `session.append()`. Because that generation lacks an ignorable marker, the plugin unconditionally and idempotently registers the type in every reachable `dsh-session` copy at load time (including the copy resolved by the persistence validator) so resume and reads keep working, including for logs written earlier. A residual risk remains if a reader resolves a `dsh-session` copy unreachable from the plugin's anchors; first-party surfaces do not need publishing.

<details>
<summary><b>Record payload schema, publishing cadence &amp; invariant companion</b></summary>
<br>

Both spellings carry the same lossless JSON payload (optional fields omitted when absent):

```ts
{
  phase: 'idle' | 'waiting' | 'thinking' | 'tool' | 'done'
  line: string            // plain-text status line, no ANSI
  label?: string          // current work label (tool action / stage)
  detail?: string         // path / command / pattern fragment
  phrase?: string         // current playful phrase
  toolCount: number       // tools completed this turn (task-level total on done)
  turnElapsedMs: number   // ms since turn start
  phaseStartedAt: number  // epoch ms the phase started (animation anchor)
}
```

Neither spelling carries a `surfaceOp`, and neither enters derived model history.

- **Publishing rules:** line changes publish immediately; a stable line republishes at most every `publishIntervalMs`, keeping a long tool's elapsed time live without flooding the log.
- **Invariant companion:** `./invariant` validates both spellings — legacy `activity/status` events and current `plugin:working-activity/status` records.

</details>

## Compatibility

The Node half supports the host lines below. Surface columns describe which rendering surfaces are available on that line; the transport is always the `workingActivity` projection (except for opt-in log-replaying consumers using `publish: true`).

| DSH host line | TUI (`dsh-tui`) | Web UI | Desktop GUI | Verification |
| --- | --- | --- | --- | --- |
| `0.1.0-rc.6` | Maintained¹ | Not supported | Not supported | Legacy projection-shape test; runtime registration fixture |
| `0.1.2-alpha.2` | Maintained¹ | Not supported | Not supported | `pnpm run test:alpha2` (published host graph fixture) |
| `0.1.7-rc.2` | Supported | Supported | Not applicable² | Compatible peer range & `0.1.7` host audit baseline |
| `0.2.0-rc.2` | Supported | Supported | Supported³ | GUI `0.22.4` recommended baseline + GUI contract gate |
| `0.2.1-rc.2` | Supported | Supported | Supported³ | `pnpm run test:rc2` (isolated host fixture) + vocabulary gate |
| `0.2.2-rc.5` (npm `latest`) | Supported (`dsh-tui@0.20.2`) | Supported | Supported³ | `pnpm run test:rc5` (isolated host fixture) + vocabulary gate |
| `0.3.0-alpha.1` (npm `alpha`) | Supported⁴ | Supported⁴ | Supported³ ⁴ | Main-suite baseline before `0.3.0-rc.1`; admitted by the same `^0.3.0-alpha.1` peers |
| `0.3.0-rc.1` (npm `next`) | Supported (`dsh-tui` adapter moving here)⁴ | Supported⁴ | Supported³ ⁴ | Main suite + all publish gates + client-bundle + GUI contract gate |

¹ Maintained for compatibility and exercised by isolated fixtures / shape assertions; the main development tree is no longer compiled against this line.
² The desktop GUI ships the `0.2.x` kernel line; `0.1.7-rc.2` is not a GUI target.
³ The desktop GUI reuses the Web client entry. `deepseek-harness-desktop@0.22.4` recommends DSH `0.2.0-rc.2`, which the peer range covers. [`docs/gui-compatibility.md`](../../../docs/gui-compatibility.md) records the verified contract, evidence, and remaining limits.
⁴ `0.3.0-alpha.1` (npm dist-tag `alpha`) is the upstream `0.2.3` train renumbered and replaces the former `0.2.3-alpha.4+` forward-compatibility row. It moves `appendPluginRecord` / `pluginRecordOf` into `@deepseek-ai/dsh-session-store` (`dsh-session` is now a library) and keeps the same shared module baseline with split suppliers (React `^19.3.1` from the `immediately` row `@deepseek-ai/dsh-client-ui-react`; `dsh-client-ui-slots` / `-ui-primitives` / `-ui-dockkit` as `immediately` rows). Every `@deepseek-ai/dsh-*` peer, `dsh-invariants` included, ends with `|| ^0.3.0-alpha.1` because the 0.3.0 core skips a plugin unless each such peer admits the running core; that range also admits `0.3.0-rc.1`. `0.3.0-rc.1` (npm dist-tag `next`) moves Cordis / Schemastery to the stable `4.2.0` / `3.20.0`, removes the experimental `@deepseek-ai/dsh-client-ui-rewind`, and changes only the session-panel and subagent client rows, which this plugin does not touch; the shell module table, the dock contract and the React row are unchanged. No plugin source change was needed on either release; Web and GUI are covered by the static client-bundle and GUI contract gates, not yet by a live run. The released `dsh-tui@0.20.2` targets `0.2.2-rc.5`; `dsh-tui`'s DSH adapter is moving to `0.3.0-rc.1`.

Notes:

- **TUI** requires a `dsh-tui` release whose DSH adapter supports the same host line. `dsh-tui@0.20.2` validates against DSH `0.2.2-rc.5` (and bundles `dsh-working-activity@^0.6.0` from npm); `dsh-tui`'s DSH adapter is moving to `0.3.0-rc.1`. Both maintain their own projection consumption and mount this package with `publish: false`. `${activity}` registers only when `ctx.tuiPrompt` is composed, which current DSH lines omit.
- **Web UI** supports the `0.1.7-rc.2`, `0.2.x` (`0.2.0-rc.2` through `0.2.2-rc.5`), and `0.3.0` (`0.3.0-alpha.1`, `0.3.0-rc.1`) client cohorts. On `0.2.0–0.2.2` the browser bundle builds against the shell seed table (`react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, `@deepseek-ai/cordis`, `zod`, `@tanstack/react-virtual`, `@deepseek-ai/dsh-client-store`, `-ui-slots`, `-ui-primitives`, `-ui-dockkit`). `0.3.0` keeps the same baseline but splits its suppliers: the shell seeds only `@deepseek-ai/cordis`, `zod`, and `@deepseek-ai/dsh-client-store`; the `immediately` row `@deepseek-ai/dsh-client-ui-react` provides `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, and `@tanstack/react-virtual`; `-ui-slots` / `-ui-primitives` / `-ui-dockkit` are `immediately` rows answering their own names. The bundle's sole runtime import (`react/jsx-runtime`) is therefore served by `@deepseek-ai/dsh-client-ui-react` there.
- **Node**: the plugin declares `engines` `^22.19 || >=24`; the DSH `0.3.0` host CLI itself requires Node `^24.22.3 || >=26.13.1` (its library packages declare no engines).
- **Desktop GUI** shares the Web entry: `platform: "web"`, the same dock seat, and the same projection. React 19 is covered by the peer range; on `0.2.0–0.2.2` the plugin runs inside the kernel Web client (React `18.3.1`), not the GUI host's React 19 tree. Run `pnpm run verify:gui` to check the GUI contract (plugin-self checks always run; GUI checkout checks skip when absent).
- **Legacy record consumers** (e.g. terminal UIs replaying session logs) can set `publish: true` on any supported line: ignorable plugin records on `0.2.x`, or legacy `activity/status` events backed by the registration shim on older lines.
- **HUD availability** depends on host composition and log signals: `request/context`, `todo/write`, `goal/change`, `plan/mode`, `team/*`, and `subagent/catalog` exist on `0.1.2-alpha.2`; `job/*` and `agent/inbox/spliced` arrive on `0.1.7+` (absent on `0.1.2-alpha.2`). Missing sources render no badge—never a guessed value.

## Architecture

```text
src/
  index.ts                 plugin entry: row config, per-session runtimes,
                           TUI prompt slot, narration section, publish sink
  status.ts                pure ActivityTracker state machine and renderer
  phrases.ts               bilingual copy pools and selection
  frames.ts                frame presets (shared with dsh-tui)
  lang.ts                  language resolution and copy dictionary
  config.ts                file-based working-activity config parser
  projection.ts            workingActivity session projection (all corridors)
  events.ts                activity/status event + plugin-record type merge
  registration.ts          legacy-corridor session-event type registration shim
  invariant.ts             optional dsh-invariants companion
  compat/
    session-events.ts      durable SessionEvent → ActivityEvent
    session-store.ts       appendPluginRecord / pluginRecordOf lookup (0.2.0–0.3.0)
    assistant-stream.ts    live agent/assistant-stream frame → ActivityEvent
    tool-result.ts         tool/result call-id and failure readers
  client/
    index.ts               client entry: dock registration
    WorkingLine.tsx        dock component
    elapsed.ts             local elapsed re-tick
    activity.ts            projection-key type merge
    WorkingLine.module.css
cordis.patch.yml           self-mounting bundle patch
```

The split is deliberate: `status.ts`, `phrases.ts`, `frames.ts`, and `lang.ts` are pure and clock-injected; every host-shape assumption stays inside `src/compat/`; the client half imports types only and performs no domain folding.

### Model impact

- **Tools:** none registered.
- **Surface events:** none appended by default. Published snapshots are log-only (ignorable plugin record on `0.2.x`, or legacy `activity/status` event on older lines) and never reach the model.
- **Prompt:** one fixed system-prompt section when `narrate: true` (the `⏵` contract). Set `narrate: false` for zero prompt contribution.
- **Tokens per request:** zero beyond that fixed narration section.
- **KV cache:** the narration section is static per language and never changes across turns.

## Development

```sh
cd packages/activity/working-activity
pnpm install --frozen-lockfile
pnpm run build               # host tsc + client tsc into lib/types/
pnpm run build:client        # browser bundle into lib/client.js
pnpm test                    # unit + host integration tests (vitest)
pnpm run verify:deps         # manifest dependency & optional-peer gate
pnpm run verify:lockfiles    # lockfile agreement gate (incl. peerDependenciesMeta)
pnpm run verify:host-vocabulary
pnpm run verify:registration # split-tree validator registration gate
pnpm run verify:client-bundle
pnpm run verify:gui          # desktop GUI contract (plugin-self checks always run)
pnpm run prepublishOnly      # all publish gates
pnpm run test:alpha2         # isolated 0.1.2-alpha.2 host fixture
pnpm run test:rc2            # isolated 0.2.1-rc.2 host fixture
pnpm run test:rc5            # isolated 0.2.2-rc.5 host fixture (npm latest)
```

The main development graph is pinned to DSH `0.3.0-rc.1` (npm dist-tag `next`; Cordis `4.2.0`, Schemastery `3.20.0`; frozen `@deepseek-ai/dsh-invariants@0.2.0-rc.2`, which has no newer release). The `test:alpha2`, `test:rc2`, and `test:rc5` fixtures each carry their own lockfile and published host graph so mutually exclusive peer sets never mix; `test:rc5` covers npm `latest` (`0.2.2-rc.5`). A parent rebuild must be followed by a fixture reinstall (`pnpm run test:rc2` / `test:rc5` run both).

The client bundle is a closure-factory artifact loaded with `window.__ModuleLoader__.load({ id, factory })`, verified headlessly for loader contract, module-specifier purity against the RC2 seed table, declared client row, and dock registration + render branches.

## Troubleshooting

<details>
<summary><b>No line in the TUI</b></summary>
<br>

Confirm the plugin appears in the composed profile (`dsh --profile <profile> --dump-config`) and that your `dsh-tui` release supports the host line. The TUI reads the `workingActivity` projection; `publish` does not affect it.

</details>

<details>
<summary><b>No line in the Web UI</b></summary>
<br>

Confirm the installed package includes `lib/client.js`, the profile composes the three boot rows (`conversation`, `renderer`, `session`), and the browser console shows no `MissingClientBundleError`. After packaging changes, run `pnpm run verify:client-bundle`.

</details>

<details>
<summary><b>Tool count stays at 0 and the line freezes on the first tool</b></summary>
<br>

That is the pre-`0.1.7-rc.2` `tool/result` correlation mismatch. Upgrade to the current release, which reads the call id from `message.source.callId` / `message.toolCallId` and the failure flag from `message.isError`.

</details>

<details>
<summary><b>A session fails to resume after enabling publish</b></summary>
<br>

On DSH `0.2.x` / `0.3.0` (`0.2.0-rc.2` through `0.3.0-rc.1`), published snapshots are ignorable plugin records and cannot block resume. On older corridors the plugin registers the legacy type in every reachable `dsh-session` copy; if a reader resolves a copy the plugin cannot reach, disable `publish`. First-party surfaces do not need it.

</details>

<details>
<summary><b>The invariant companion does not run</b></summary>
<br>

The bundle patch mounts only the `working-activity` row. Insert the registry and companion rows explicitly in your profile's user layer (skip `invariants` if already mounted):

```yaml
- insert:
    - id: invariants
      name: '@deepseek-ai/dsh-invariants'
    - id: working-activity-invariant
      name: 'dsh-working-activity/invariant'
```

</details>

<details>
<summary><b>Copy appears in the wrong language</b></summary>
<br>

Set `lang: zh` or `lang: en` on the `working-activity` row, or control the shared resolution chain (`./lang` override, `DSH_TUI_LANG`, `~/.dsh-tui/lang.json`, OS locale). The resolved language rides along in the projection so clients tick in the same language.

</details>

<details>
<summary><b>The line says something unexpected</b></summary>
<br>

Enable `debugLog: true`: each distinct rendered line is appended as JSON with its derivation inputs (phase, copy pool, slot) to `~/.dsh-tui/working-activity-debug.log`. Set `DSH_WORKING_ACTIVITY_DEBUG_LOG` to redirect the trace file.

</details>

## Privacy and security

The plugin collects no data, makes no network requests, and has no telemetry. Status values are derived locally from the session stream. With `publish: true`, snapshots are written only to the local session log — as an ignorable plugin record on `0.2.x`, or a log-only `activity/status` event on older corridors — and never enter model history. `customActions`, copy pools, and language preferences stay in local configuration.

## License

BSD-3-Clause. See [`LICENSE`](LICENSE).

The `pi-working-activity` extension in the repository root is a separate package under the MIT license; see the [repository README](../../../README.en.md).

<br>

<p align="center"><sub>dsh-working-activity is an unofficial community plugin by chimney (<a href="https://github.com/ccch1mneyyy">@ccch1mneyyy</a>). It is not affiliated with or endorsed by DeepSeek.</sub></p>
