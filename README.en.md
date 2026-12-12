<p align="center">
  <a href="README.md">简体中文</a> · <b>English</b>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-en-dark.webp">
    <img src="docs/assets/hero-en-light.webp" alt="working-activity: live working-status line for coding agents" width="100%">
  </picture>
</p>

<p align="center">
  A live working-status line for coding agents. One repository maintains two independent npm packages: the <a href="#install">pi CLI extension</a> (<code>pi-working-activity</code>) and the <a href="packages/activity/working-activity/README.md">DeepSeek Harness plugin</a> (<code>dsh-working-activity</code>, covering TUI, Web UI, and desktop GUI; <a href="docs/dsh-working-activity.md">DSH guide</a> · <a href="docs/gui-compatibility.md">GUI compatibility</a>).
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/pi-working-activity"><img alt="pi-working-activity" src="https://img.shields.io/npm/v/pi-working-activity?style=flat-square&label=pi-working-activity&color=4B67B4&labelColor=2B3245"></a>
  <a href="https://www.npmjs.com/package/dsh-working-activity"><img alt="dsh-working-activity" src="https://img.shields.io/npm/v/dsh-working-activity?style=flat-square&label=dsh-working-activity&color=4B67B4&labelColor=2B3245"></a>
  <a href="https://github.com/ccch1mneyyy/working-activity/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/ccch1mneyyy/working-activity/ci.yml?style=flat-square&label=CI&color=4B67B4&labelColor=2B3245"></a>
  <a href="LICENSE"><img alt="License MIT / BSD-3-Clause" src="https://img.shields.io/badge/license-MIT%20%2F%20BSD--3--Clause-4B67B4?style=flat-square&labelColor=2B3245"></a>
  <a href="https://github.com/ccch1mneyyy/working-activity/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/ccch1mneyyy/working-activity?style=flat-square&logo=github&label=Star&color=4B67B4&labelColor=2B3245"></a>
</p>

<br>

<a id="install"></a>
<h3 align="center">Quick install</h3>

<p align="center">Each platform has its own runtime, configuration, and package—install the one that matches your agent.</p>

| Platform | npm package | Install command | Source |
| --- | --- | --- | --- |
| **pi CLI** | `pi-working-activity` (`v1.10.0`) | `pi install npm:pi-working-activity` | [`extensions/index.ts`](extensions/index.ts) |
| **DeepSeek Harness (DSH)** | `dsh-working-activity` (`v0.7.1`) | `dsh plugin --profile <profile> add dsh-working-activity` | [`packages/activity/working-activity/`](packages/activity/working-activity/) |

<p align="center">
  <sub>The DSH package is a self-mounting bundle covering TUI, Web UI, and desktop GUI—no manual mounting or runtime patches required.</sub><br>
  <sub>Using <code>dsh-tui</code>? It already bundles this plugin automatically—just install <code>@deepseek-harness-tui/dsh-tui</code> and do not add <code>dsh-working-activity</code> a second time to the same profile.</sub>
</p>

<br>

<h3 align="center">One status line across terminal, web, and desktop</h3>

<p align="center">See which file is open, which command is running, and how long it has been going—all in one line. On DSH, a single host-side fold drives TUI, Web UI, and desktop GUI without writing extra noise to your session log.</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/f-surfaces-en-dark.webp">
    <img src="docs/assets/f-surfaces-en-light.webp" width="100%" alt="Live working-status line across terminal, Web UI, and desktop GUI">
  </picture>
</p>

<br>

<h3 align="center">Live model self-narration, tidy chat transcript</h3>

<p align="center">Before each step, the model drops a short "<code>⏵ Checking test failures</code>" line straight into the status bar. On pi 1.8+, dim or hide raw <code>⏵</code> lines in chat without touching history or breaking prompt caching.</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/f-narration-en-dark.webp">
    <img src="docs/assets/f-narration-en-light.webp" width="100%" alt="Model ⏵ narration surfacing in the status line while keeping chat tidy">
  </picture>
</p>

<br>

<h3 align="center">Approvals, retries, queues, and team tasks at a glance</h3>

<p align="center">Context pressure, todos, background jobs, Agent Teams, and queued follow-ups fold into a compact HUD. When work pauses for approval, retry backoff, compaction, or your prompt, the line tells you straight.</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/f-hud-states-en-dark.webp">
    <img src="docs/assets/f-hud-states-en-light.webp" width="100%" alt="Compact HUD badges and approval, retry, compaction, and queued states">
  </picture>
</p>

<br>

<h3 align="center">31 animations, instant zh/en switching, and late-night company</h3>

<p align="center">Moon phases, spouting whales, sparks, and braille spinners—plus instant bilingual switching. Long thinks shift gear, midnight sessions get night-owl copy, rare rainbow eggs drop at 1/150—or switch to minimal mode anytime.</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/f-craft-en-dark.webp">
    <img src="docs/assets/f-craft-en-light.webp" width="100%" alt="Animation presets, bilingual copy, easter eggs, and minimal mode">
  </picture>
</p>

<br>

## Two platforms, one status line

Both editions share the same phase rhythm—waiting, thinking, tool execution, and turn summary—and the same understated voice, while playing cleanly to each host's native APIs.

| Dimension | pi edition (`pi-working-activity` `v1.10.0`) | DSH edition (`dsh-working-activity` `v0.7.1`) |
| --- | --- | --- |
| **Host & runtime** | pi CLI `>= 0.81.0` (full PI `1.8+` support), Node `>= 22.19.0`, zero-build TypeScript | DSH `0.1.0-rc.6`–`0.3.0-rc.1` (main development line `0.3.0-rc.1`; npm `latest` is `0.2.2-rc.5`), Node `^22.19 \|\| >= 24` (the DSH `0.3.0` host CLI itself requires `^24.22.3 \|\| >= 26.13.1`), Cordis plugin + Web bundle |
| **Surfaces** | pi CLI terminal (plus `working-activity:status` event bus for extensions like `PiPilot`) | `dsh-tui`, DSH Web UI, desktop GUI (`deepseek-harness-desktop`) |
| **Transport & config** | `ctx.ui.setWorkingMessage` / `setWorkingIndicator`; `~/.pi/agent/working-activity.json` | `workingActivity` session projection (zero log writes by default); optional `publish: true` ignorable records |
| **Platform highlights** | Live progress % & remaining-time ETA, fast-tool queue with sub-second ms stickiness, nested tools (`codemode`), prompt-wait timer pause, chat `⏵` dim/hide, cost & token accounting, compaction feedback, `git` branch context, `/activity settings` & `/activity doctor` | Single fold for three surfaces, task-level elapsed across interjections, compact HUD (`ctx`, todos, jobs, subagents, Agent Teams & `teamTasks`, goal, plan, queue), Web/GUI `stalled` (`approval`/`retry`/`compaction`) & `failed` states, per-pane local ticks, 9 subpath exports |
| **Presets & switches** | 31 built-in presets (+ `random`, default `moon8`), `lively` / `minimal` + 13 feature flags | Shared `./frames` presets (default `moon8`), `lively` / `minimal` + 17 feature flags |
| **License** | MIT | BSD-3-Clause |

What stays the same on both sides:

- **Real tool activity:** shows the actual running verb, argument detail, and elapsed time (e.g., `Reading src/index.ts`, `Running npm test · 12s`), with `✗` and failure copy when a tool errors out.
- **Human copy without noise:** 100+ bilingual thinking phrases (including deadpan English like `lol`, `hm`, `rgrg`), automatic long-thinking tiers at 30s / 1m / 5m, late-night 0–6 AM lines, weekend greetings, holiday copy, and 1/150 rare rainbow eggs—all individually toggleable.
- **Live self-narration (`⏵`):** enabled by default so the model can announce each step directly in the status line; set `narrate: false` anytime to turn it off completely.
- **Task-level timing & wrap-up:** total elapsed time carries across user interjections; settled turns show tools completed and thinking vs. working split (plus cost and tokens on pi turns ≥3s).
- **Non-invasive & zero telemetry:** registers no tools, never pollutes model history, and makes zero network requests—everything is derived locally.

## Reference & deep dives

Expand the section you need below. For the full DSH specification and contracts, you can also jump straight to the [DSH package README](packages/activity/working-activity/README.md) ([中文](packages/activity/working-activity/README.zh.md)).

<details>
<summary><b>pi edition: /activity command reference & interactive panels</b></summary>
<br>

Tab autocomplete (`getArgumentCompletions`) covers every subcommand, all 31 animation presets, languages, narration display modes, and all 13 feature flags.

#### `/activity` commands

| Command | Description |
| --- | --- |
| `/activity settings` | Opens a searchable settings panel (with mouse support via `handleMouse` and OSC 7501 blocking-state reporting), live theme-matched animation & phrase preview at the top, and instant save |
| `/activity doctor` | Validates config JSON, field types and threshold ordering, all 31 presets, known feature keys, theme appearance/color mode/RGB accent extraction, and config file read/write permissions |
| `/activity` | Opens the interactive animation preset picker |
| `/activity frames <name>` | Switches preset immediately (e.g. `/activity frames claude`); `random` picks one per turn |
| `/activity lang auto\|zh\|en` | Hot-switches language (`auto`, Chinese, or English) |
| `/activity narrate on\|off` | Toggles `⏵` model self-narration |
| `/activity narration show\|dim\|hide` | Controls how standalone `⏵` lines outside code blocks appear in chat: raw, dimmed blockquote, or hidden (PI `1.8+`) |
| `/activity mode lively\|minimal` | Switches between full playful copy + eggs (`lively`) and functional output only (`minimal`) |
| `/activity feature` | Lists all 13 feature flags (`*` marks explicit overrides) |
| `/activity feature <name> on\|off\|auto` | Toggles one feature; `auto` restores the current mode's default |
| `/activity status` | Displays the full active configuration summary |
| `/activity warn <0-100>` | Sets the yellow context warning threshold (`0` disables warning without disabling danger) |
| `/activity danger <0\|n>` | Sets the red context danger threshold (`0` disables) |
| `/activity tps on\|off` | Toggles live streaming `~tok/s` estimate |
| `/activity remind <0-24>` | Sets cumulative active-work break reminder interval in hours (`0` disables) |
| `/activity phrase add <text>` | Appends a custom thinking phrase (up to 48 characters) |
| `/activity phrase list` | Lists saved custom phrases |
| `/activity stats` | Turn + session totals: tools, thought/worked split, max combo, subagents, cost, tokens, cache hit rate, reasoning tokens, and real active duration |
| `/activity config export` | Exports current configuration JSON to `working-activity.export.json` in `ctx.cwd` |
| `/activity config import <path>` | Imports configuration from disk immediately (supports quoted paths with spaces, resolved against `ctx.cwd`) |

#### pi-specific features & PI 1.8+ capabilities

- **Tool progress & remaining-time ETA:** listens to `tool_execution_update`, reading structured `percent` / `percentage` / `progressPercent` / `current/total` as well as download, build, test, and deploy stages or `%` from streaming tool output (ordinary log lines stay out of the status line). Once a tool has run ≥1s with a percentage, an ETA is projected (`XmYs` above 60s, e.g. `Pulling weights · 42% · ~11s left`).
- **Fast-tool queue & sub-second stickiness:** tools finishing in under 1.5s are never dropped—they queue for ~1s each, the last item sticks for ~3s, and PI's monotonic `durationMs` is preferred down to milliseconds (`✓ Read foo.ts · 87ms`, `✗ Run npm test · 420ms`). Entering the first tool from thinking flashes a short transition phrase.
- **Nested tools & streaming args (PI 1.8+):** tracks nested calls from `codemode` / `ctx.executeTool()` via `parentToolCallId`, displaying `↳ <subcall>` beside the parent without inflating top-level tool counts or streaks; listens to `toolcall_start` / `toolcall_delta` so streaming large `write`/`edit` payloads leaves the waiting state immediately; includes fallback argument extraction for `tool_search`, `codemode`, `pwsh`, and generic MCP tools.
- **Waiting-for-user awareness (PI 1.8+):** listens to `ui_prompt_start` / `ui_prompt_end`. When a tool or extension opens a blocking confirmation, selector, or input prompt, the status line switches to `Waiting for your input…` / `等待你确认…` and pauses thinking, tool, and active-work clocks so human wait time is never billed to the model.
- **Streaks, slow tools, subagents & queued input:** 5+ consecutive tools trigger a streak badge (parallel tools counted) and 10+ marks a ten-streak at turn end; tools running past 30s get a slow-tool prefix; parallel subagents display a live count; `input` + `ctx.hasPendingMessages()` renders `+N queued` / `+N 排队`; early aborts are accurately detected via `agent_settled.aborted`.
- **Git branch context:** detects `git`/`gh` tools or `git ` inside `bash`/`pwsh`/`powershell`/`cmd` (`command`/`cmd`/`cmdline`) and shows the current branch (`Pulling · main · 3s`), refreshed asynchronously on a 20s cache without TTL flicker and hidden outside git repos.
- **Context pressure & optional HUD:** checks context usage every 3s, turning yellow at `contextWarnAt` (default 80%) and red at `contextDangerAt` (default 95%). `contextWarnAt: 0` turns off the yellow warning while leaving `contextDangerAt` active. Enable the optional `contextHud` flag to show a subtle `ctx XX%` suffix even below thresholds.
- **Cost, tokens & compaction awareness:** turns lasting ≥3s append cost and token totals to the end-of-turn notification. Listens to `session_compact` and `session_compact_failed` for clear compaction feedback (preserving `tokensBefore` if `tokensAfter` is omitted, and respecting `minimal`/`phrases`); compaction cost and tokens are included in turn/session totals.

| Field | Source |
| --- | --- |
| Cost | pi official `usage.cost.total` (deduplicated main messages, `tool_result.usage`, compaction, and `pi.appendUsage()` `UsageEntry` records) |
| Tokens | `input + output + cacheRead + cacheWrite` |
| Cache hit | `cacheRead / (input + cacheRead)` |
| Reasoning | Reasoning tokens (subset of output, never double-counted) |

- **Streaming rate, quips, holidays & break reminders:** `showTokPerSec: true` estimates `~tok/s` live from `text_delta` character counts (final summaries always use real provider usage); `/model` flashes a 2.5s model-specific quip (suppressed on `source === "restore"`), and `thinking_level_select` briefly notes the chosen level; 10 holidays (New Year, Spring Festival, Valentine's Day, April Fools', Labor Day, Children's Day, Halloween, Christmas Eve, Christmas, New Year's Eve) mix festive lines in rainbow shimmer; active-work reminders fire every `workRemindAt` hours (default 3h, real wall-clock active delta excluding idle and `ui_prompt` pauses).

</details>

<details>
<summary><b>pi edition: full configuration, 31 animation presets, event bus & troubleshooting</b></summary>
<br>

Configuration lives at `~/.pi/agent/working-activity.json` (auto-created on first run):

```json
{
  "frames": "moon8",
  "lang": "auto",
  "mode": "lively",
  "narrate": true,
  "narrationDisplay": "show",
  "contextWarnAt": 80,
  "contextDangerAt": 95,
  "showTokPerSec": false,
  "workRemindAt": 3,
  "customPhrases": ["Refilling coffee"],
  "customActions": {
    "my_deploy": ["Deploying", "Shipping build"],
    "format_code": ["Formatting", "Tidying code"]
  },
  "features": {
    "rareEggs": true,
    "contextHud": false
  },
  "debugLog": false
}
```

#### Configuration reference

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `frames` | `string` | `"moon8"` | Animation preset name (31 built-in); `"random"` picks a fresh preset each turn |
| `lang` | `"auto" \| "zh" \| "en"` | `"auto"` | Copy & UI language; `"auto"` checks `PI_LANG` / `LC_ALL` / `LC_MESSAGES` / `LANG` → `Intl` → `zh` |
| `narrate` | `boolean` | `true` | Toggle `⏵` self-narration (set explicitly to `false` to disable) |
| `narrationDisplay` | `"show" \| "dim" \| "hide"` | `"show"` | Chat rendering of raw `⏵` lines via `registerMarkdownTransformer` (PI `1.8+`) |
| `contextWarnAt` | `number` | `80` | Yellow warning threshold (%), `0` disables warning without affecting danger |
| `contextDangerAt` | `number` | `95` | Red danger threshold (%), `0` disables |
| `showTokPerSec` | `boolean` | `false` | Show live streaming `~tok/s` estimate |
| `workRemindAt` | `number` | `3` | Break reminder every N cumulative active hours, `0` disables |
| `customPhrases` | `string[]` | `[]` | Extra thinking phrases appended to the pool |
| `customActions` | `object` | — | Custom tool-name → copy pools (exact match, never evaluated as regex) |
| `debugLog` | `boolean` | `false` | Debug log at `~/.pi/agent/working-activity-debug.log` (capped at 512KB on startup and runtime) |
| `mode` | `"lively" \| "minimal"` | `"lively"` | `"minimal"` keeps functional information only |
| `features` | `object` | — | Per-feature booleans overriding `mode` defaults |

#### All 13 feature flags (`features`)

`phrases` (playful copy) · `rareEggs` (rainbow eggs) · `nightPhrases` (late-night copy) · `weekend` (weekend greeting) · `holidays` (holiday eggs) · `combo` (tool streaks) · `failPhrases` (failure copy) · `modelQuips` (model & thinking-level quips) · `shimmer` (accent shimmer sweep) · `continuePhrases` (interruption comebacks) · `cost` (cost & token accounting) · `contextHud` (subtle always-on `ctx XX%`, off by default) · `queue` (queued-message badge).

#### All 31 built-in animation presets (+ `random`)

`moon8` (default) · `claude` · `star2` · `sand` · `triangle` · `box` · `box2` · `corners` · `point` · `layer` · `flip` · `aesthetic` · `hamburger` · `moon` · `whale-spout` · `whale-spin` · `comet` · `breathe` · `dots` · `arrow` · `spark` · `bar` · `braille` · `arc` · `circle` · `grow` · `noise` · `bounce` · `bar2` · `dqpb` · `toggle` (plus `random`).

#### How `⏵` self-narration works

1. On `before_agent_start`, the extension writes a short static instruction into `event.systemPromptOptions.sections.working_activity` (PI `1.8+`, preserving provider prompt caching; older pi falls back to `{ systemPrompt }`), asking the model to open each step with a standalone `⏵ …` line.
2. Buffers reset at the start of every turn and message. Only line-leading `⏵` markers are parsed, handling consecutive `⏵` lines and missing-newline leaks while keeping dotted identifiers (`foo.ts`, `v1.8.0`), stripping ANSI/OSC escape sequences, and capping output at 80 display columns.
3. Extracted narration stays visible for at least 2s, persists while streaming, and falls back to regular copy after 5s of silence.
4. When `narrationDisplay` is `dim` or `hide`, `pi.registerMarkdownTransformer` styles or hides standalone `⏵` lines outside fenced code blocks in the chat view only—never altering session history or LLM context.

#### Event bus (`working-activity:status`)

Every working-line change is emitted on the pi event bus with terminal escape codes stripped:

```ts
pi.events.on("working-activity:status", ({ text }: { text: string | null }) => {
  // Plain-text working line while busy; null when idle or settled
});
```

Companion extensions such as `PiPilot` or custom status bars can subscribe directly without coupling to terminal rendering.

#### Theme adaptation & troubleshooting

- **Background-safe colors:** both the accent shimmer and the 4-layer rainbow egg (hue gradient, luminance wave, underlined sweep, rotating gold sparkles) use foreground-only resets (`\x1b[39m`, `\x1b[22;39m`, `\x1b[24m`) so outer backgrounds stay intact. Light themes (`theme.appearance === "light"`) darken the shimmer band for contrast; non-truecolor terminals (`theme.getColorMode()`) gracefully fall back to theme `accent`.
- **Width budgeting:** uses `pi-tui`'s `visibleWidth`, `truncateToWidth`, and `stripTerminalSequences` so narrow terminals never wrap or flicker.
- **Diagnostics:** run `/activity doctor` to inspect config, presets, theme extraction, and file permissions; set `"debugLog": true` to write a 512KB-capped trace to `~/.pi/agent/working-activity-debug.log`.

</details>

<details>
<summary><b>DSH edition: configuration, projection/record contracts & compatibility matrix</b></summary>
<br>

The DSH package is a self-mounting Cordis bundle. All 12 framework `peerDependencies` are marked `optional: true` in `peerDependenciesMeta` so `pnpm` never materializes duplicate host copies and optional services (such as frozen `@deepseek-ai/dsh-invariants@0.2.0-rc.2` on `0.2.1+`) never block installation. `dsh plugin add` appends the bundle to `dsh.profile.bundles`, and `cordis.patch.yml` mounts the `working-activity` row automatically at boot.

#### Overriding config & inspecting the profile

Override settings **by `id`** in your profile's user layer (`$DSH_HOME/profiles/<profile>/cordis.patch.yml`)—never insert a second row with the same `id`:

```yaml
- id: working-activity
  config:
    lang: en
    publishIntervalMs: 500
```

Verify the composed tree with `dsh --profile <profile> --dump-config`. If you use `dsh-tui`, install `@deepseek-harness-tui/dsh-tui` directly: it mounts this plugin via `@deepseek-harness-tui/dsh-tui/working-activity` with `publish: false` and reuses the `./frames`, `./config`, `./lang`, and `./projection` subpath exports—do not add `dsh-working-activity` a second time. All 9 subpath exports: `.`, `./client`, `./config`, `./events`, `./frames`, `./invariant`, `./lang`, `./projection`, `./status`.

#### Three surfaces

| Surface | Transport | Integration |
| --- | --- | --- |
| **TUI (`dsh-tui`)** | `workingActivity` projection | Mounted by `dsh-tui` (`publish: false`); also registers `${activity}` if a host composes `ctx.tuiPrompt` (inert on current DSH lines) |
| **Web UI** | `workingActivity` projection | Published `lib/client.js` registers `activity` (order `15`) on `conversation.input.dock`, reads `useProjection('workingActivity')`, renders `stalled` (`approval` / `retry` / `compaction`) & `failed` states, re-ticks elapsed per pane, and pauses when hidden |
| **Desktop GUI** | `workingActivity` projection | `deepseek-harness-desktop` (Tauri) shares the `platform: "web"` entry, dock seat, and `useProjection`; runs inside the kernel Web client with `react` peer `^18.2.0 \|\| ^19.0.0` covering both React 18 and 19 (see [`docs/gui-compatibility.md`](docs/gui-compatibility.md)) |

No `dsh-client-runtime` patch is needed on DSH `0.2.x` (`patches/webui-working-activity.patch` is retired history for `0.1.0-rc.6`).

#### DSH configuration reference

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `phrases` | `boolean` | `true` | Playful copy pool; `false` renders plain functional labels |
| `publish` | `boolean` | `false` | Append log-only snapshots for log-replaying consumers: ignorable `plugin:working-activity/status` on `0.2.x` (resume-safe) or legacy `activity/status` on older corridors; first-party surfaces read the projection and do not need it |
| `tickMs` | `number` | `500` | Host redraw timer toggle (`0` or `100–5000`, step `50`): `0` enters pure event-only mode (zero timers); positive values run an event-driven `nextWakeAt` one-shot scheduler |
| `publishIntervalMs` | `number` | `2000` | Minimum interval between published records while stable (`500–30000`, step `500`) |
| `detailLimit` | `number` | `40` | Maximum displayed detail length for paths, commands, and patterns (`8–120`) |
| `customActions` | `object` | `{}` | Tool-name → action-copy pools (case-insensitive match) |
| `narrate` | `boolean` | `true` | Inject the `⏵` contract and extract live narration; `false` omits both |
| `lang` | `'auto' \| 'zh' \| 'en'` | `'auto'` | `auto` resolves `./lang` override → `DSH_TUI_LANG` → `~/.dsh-tui/lang.json` → OS locale |
| `frames` | `string` | `'moon8'` | Frame preset name (informational for UI consumers) |
| `mode` | `'lively' \| 'minimal'` | `'lively'` | `minimal` keeps plain labels, `✗` on failed tools, and the `context` HUD |
| `features` | `object` | `{}` | 17 feature flags: `phrases`, `rareEggs`, `nightPhrases`, `weekend`, `holidays`, `combo`, `failPhrases`, `modelQuips`, `continuePhrases`, `context`, `todos`, `jobs`, `subagents`, `team`, `goal`, `plan`, `queue` |
| `customPhrases` | `string[]` | `[]` | Extra thinking phrases (also honored during night hours) |
| `showTokPerSec` | `boolean` | `false` | Estimated streaming `~tok/s` prefix |
| `workRemindAt` | `number` | `0` | Cumulative active work hours before a break reminder (`0–24`, `0` disables) |
| `hud` | `boolean` | `true` | Master toggle for the compact HUD (capped at 4 badges, 5 at `done`, ordered context → jobs → todos → team/subagents → goal → plan → queue) |
| `contextWarnAt` | `number` | `80` | Percentage adding `⚠` to the `ctx` badge |
| `contextDangerAt` | `number` | `95` | Percentage switching the `ctx` badge to `⛔` |
| `debugLog` | `boolean` | `false` | JSON trace of each distinct rendered line to `~/.dsh-tui/working-activity-debug.log` (or `DSH_WORKING_ACTIVITY_DEBUG_LOG`) |

#### Projection & session-record contracts

- **`workingActivity` projection:** sets `wire.summary: false` so DSH `0.2.2+` does not eagerly fold cold sidebar sessions; retains `ProjectionHandle` from `register()` and prefers `handle.stateOf(session)` (falling back to `registry.stateOf`) to overlay live `⏵` narration and first-token timestamps; carries `phaseStartedAt`, `toolStartedAt`, `taskStartedAt`, `turnStartedAt`, `stalled`, and `failed` for client-side ticking and styling; reuses wire references so `Object.is` suppresses no-op broadcasts.
- **Optional session records (`publish: true`):** on `0.2.x` / `0.3.0`, writes `ignorable: true` `plugin:working-activity/status` records via `appendPluginRecord()` (falling back to `@deepseek-ai/dsh-session-store` on `0.2.3-alpha.4+` / `0.3.0`) so resume stays safe. Older corridors (`0.1.0-rc.6`–`0.1.7-rc.2`) fall back to legacy `activity/status` backed by an idempotent registration shim. The optional `./invariant` companion validates both spellings (mount explicitly in the profile user layer).

#### Compatibility matrix

| DSH host line | TUI (`dsh-tui`) | Web UI | Desktop GUI | Verification |
| --- | --- | --- | --- | --- |
| `0.1.0-rc.6` | Maintained | Not supported | Not supported | Legacy projection-shape test, registration fixture |
| `0.1.2-alpha.2` | Maintained | Not supported | Not supported | `pnpm run test:alpha2` |
| `0.1.7-rc.2` | Supported | Supported | Not applicable | Compatible peer range & `0.1.7` host audit baseline |
| `0.2.0-rc.2` | Supported | Supported | Supported (GUI `0.22.4` baseline) | GUI contract gate & compatible peer range |
| `0.2.1-rc.2` | Supported | Supported | Supported | `pnpm run test:rc2`, host vocabulary gate |
| `0.2.2-rc.5` (npm `latest`) | Supported (`dsh-tui@0.20.2`) | Supported | Supported | `pnpm run test:rc5`, host vocabulary gate |
| `0.3.0-alpha.1` (npm `alpha`, the former `0.2.3` train) | Supported | Supported | Supported | Main test suite baseline before `0.3.0-rc.1`; same `^0.3.0-alpha.1` peer range |
| `0.3.0-rc.1` (npm `next`) | Supported (`dsh-tui` adapter moving here) | Supported | Supported | Main test suite, all publish gates, client bundle & GUI contract gate |

<sub>HUD badges appear only when the host emits those events: <code>request/context</code>, <code>todo/write</code>, <code>goal/change</code>, <code>plan/mode</code>, <code>team/*</code>, and <code>subagent/catalog</code> exist on <code>0.1.2-alpha.2</code>; <code>job/*</code> and task-boundary <code>agent/inbox/spliced</code> arrive on <code>0.1.7+</code> (older hosts fall back to per-turn elapsed). Known limits: one status line per session; DSH emits no tool progress %, so long tools show elapsed time only; Web/GUI ticks locally between folds; the invariant companion requires explicit profile rows. Full details in the <a href="packages/activity/working-activity/README.md">DSH package README</a> and <a href="docs/dsh-working-activity.md">docs/dsh-working-activity.md</a>.</sub>

</details>

<details>
<summary><b>FAQ</b></summary>
<br>

**Does `⏵` self-narration break prompt caching?**

No. On pi `1.8+`, the extension writes to `event.systemPromptOptions.sections.working_activity` (static per language, unchanged across turns). On DSH, the system-prompt section is likewise static per language and KV-cache safe. Set `narrate: false` if you want zero prompt contribution.

**Does it register tools or alter conversation history?**

No. Neither package registers tools or appends synthetic turns to model history. DSH surfaces read the in-memory `workingActivity` session projection without writing to the session log. Even if you opt into `publish: true` for a log-replaying consumer, DSH `0.2.x` writes `ignorable: true` `plugin:working-activity/status` records that never reach the model and cannot break session resume.

**How do I disable playful phrases, easter eggs, or self-narration?**

- **pi:** run `/activity mode minimal` for plain functional output, `/activity narrate off` to stop `⏵` narration, `/activity narration dim` or `hide` to clean up raw `⏵` lines in chat, or `/activity feature rareEggs off` to turn off individual flourishes.
- **DSH:** set `mode: minimal`, `phrases: false`, `narrate: false`, or specific `features` keys on the `working-activity` row in your profile override.

**How does `dsh-tui` coordinate with `features.context`?**

`dsh-tui` already bundles and mounts `dsh-working-activity` (with `publish: false`)—never add it a second time to the same profile. Because `dsh-tui` renders context usage in its own chrome, set `features: { context: false }` on the `working-activity` config (or toggle it in `dsh-tui` settings) if you prefer not to repeat `ctx XX%` inside the status line.

**What about privacy, telemetry, and local files?**

Zero telemetry, zero network requests, zero data collection. All status text is computed locally from session events. pi reads/writes `~/.pi/agent/working-activity.json` (plus an optional 512KB-capped `~/.pi/agent/working-activity-debug.log` when `debugLog: true`); DSH reads host profile config and optional `~/.dsh-tui/lang.json` (plus optional `~/.dsh-tui/working-activity-debug.log` or `DSH_WORKING_ACTIVITY_DEBUG_LOG`).

</details>

## Repository layout

| Path | Contents |
| --- | --- |
| [`extensions/`](extensions/) | Single-file pi extension source (`extensions/index.ts`, loaded directly without a build step) |
| [`tests/`](tests/) | pi edition test suite |
| [`package.json`](package.json) | pi edition package manifest (publishes `pi-working-activity`) |
| [`packages/activity/working-activity/`](packages/activity/working-activity/) | DSH Cordis host plugin and Web client bundle (publishes `dsh-working-activity`) |
| [`packages/activity/working-activity-alpha2-compat/`](packages/activity/working-activity-alpha2-compat/) | Isolated DSH `0.1.2-alpha.2` compatibility fixture |
| [`packages/activity/working-activity-rc2-compat/`](packages/activity/working-activity-rc2-compat/) | Isolated DSH `0.2.1-rc.2` compatibility fixture (peer coverage includes `0.2.0-rc.2`) |
| [`packages/activity/working-activity-rc5-compat/`](packages/activity/working-activity-rc5-compat/) | Isolated DSH `0.2.2-rc.5` (npm `latest`) compatibility fixture |
| [`docs/`](docs/) | [DSH guide](docs/dsh-working-activity.md), [desktop GUI compatibility](docs/gui-compatibility.md), [0.1.7-rc.2 host audit](docs/host-shape-audit-0.1.7-rc.2.md), and showcase assets (`docs/assets/`) |
| [`patches/webui-working-activity.patch`](patches/webui-working-activity.patch) | Legacy Web runtime patch for DSH `0.1.0-rc.6` (retired, kept for historical reference) |

## Development & verification

**pi edition** (requires Node.js `>= 22.19.0`, aligned with PI `1.8.0`; no build step—`extensions/index.ts` is the published source):

```sh
npm run check       # alias for npm run typecheck
npm run typecheck   # TypeScript type check
npm test            # test suite (all timers exit cleanly without --test-force-exit)
```

**DSH edition** (development graph pinned to DSH `0.3.0-rc.1` (npm dist-tag `next`), Cordis `4.2.0`, Schemastery `3.20.0`, and frozen `@deepseek-ai/dsh-invariants@0.2.0-rc.2`; npm `latest` `0.2.2-rc.5` is covered by the `test:rc5` fixture):

```sh
cd packages/activity/working-activity
pnpm install --frozen-lockfile
pnpm run build               # host tsc + client tsc -> lib/types/
pnpm run build:client        # browser bundle -> lib/client.js
pnpm test                    # unit + host integration tests (vitest)
pnpm run verify:deps         # manifest & 12 optional-peer gate
pnpm run verify:lockfiles    # lockfile agreement gate
pnpm run verify:host-vocabulary
pnpm run verify:registration # split-tree validator registration gate
pnpm run verify:client-bundle
pnpm run verify:gui          # desktop GUI contract (plugin-self checks always run)
pnpm run prepublishOnly      # run all publish gates
pnpm run test:alpha2         # isolated 0.1.2-alpha.2 compatibility fixture
pnpm run test:rc2            # isolated 0.2.1-rc.2 compatibility fixture
pnpm run test:rc5            # isolated 0.2.2-rc.5 compatibility fixture (npm latest)
```

## License

- Root repository documentation and the pi extension (`pi-working-activity`): [MIT](LICENSE).
- DSH plugin package (`packages/activity/working-activity/`, `dsh-working-activity`): [BSD-3-Clause](packages/activity/working-activity/LICENSE) — see its [`package.json`](packages/activity/working-activity/package.json).

<br>

<p align="center"><sub>working-activity is an unofficial community project by chimney (<a href="https://github.com/ccch1mneyyy">@ccch1mneyyy</a>). It is not affiliated with or endorsed by DeepSeek.</sub></p>
