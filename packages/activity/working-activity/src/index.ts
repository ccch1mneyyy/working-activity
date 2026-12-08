/**
 * working-activity — a live "working line" for DeepSeek Harness agents.
 *
 * Folds the durable session stream (turn/step/tool/stream events) plus
 * `agent/status` into a playful real-time status line, then publishes it two
 * ways, both optional:
 *
 * - TUI: registers the `${activity}` prompt slot on `ctx.tuiPrompt` when the
 *   TUI is composed; add `${activity}` to `theme.leftPrompt` to see it.
 * - Session log (opt-in): appends log-only working-activity snapshots for
 *   log-replaying consumers. On DSH 0.2.x this uses `appendPluginRecord()`
 *   (an ignorable `plugin:` record, so resume stays safe); older corridors
 *   fall back to the legacy `activity/status` event.
 *
 * The state machine itself lives in `./status.ts` (pure, clock-injected); this
 * module only wires events, the render tick, and the two sinks.
 * @module dsh-working-activity
 */

import { appendFile, mkdir, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { Session } from '@deepseek-ai/dsh-session'
// Type-only: resolves the agent/status cordis event declaration.
import type { Agent } from '@deepseek-ai/dsh-agent'
// Type-only: resolves ctx.systemPrompt for the narration section injection.
import type {} from '@deepseek-ai/dsh-system-prompt'
import { ActivityTracker } from './status.js'
import type { TrackerConfig } from './status.js'
import { feedStreamFrame } from './compat/assistant-stream.js'
import { resolvePluginRecordHelpers } from './compat/session-store.js'
import {
  createActivityProjection,
  ACTIVITY_PROJECTION_KEY,
  type LiveActivityOverlay,
} from './projection.js'
import { registerActivityEventType } from './registration.js'
import { langNow, setLangOverride, t } from './lang.js'
import { DEFAULT_PRESET } from './frames.js'
import { featureOn, normalizeThresholds, type FeatureFlag } from './config.js'
import type { ActivityState } from './status.js'
import type { ActivityStatusEvent } from './events.js'
// Re-export the event type + SessionEventMap merge: the package root must carry
// the declare-module side effect for consumers resolving the built d.ts.
export type * from './events.js'

export const name = 'working-activity'

/** Configurable knobs; every key has a sane default. */
export type Config = {
  /** Playful copy pool; false renders plain functional labels. */
  phrases?: boolean
  /** Append working-activity snapshots for log-replaying UI consumers.
   *  Default OFF. On DSH 0.2.x the snapshot is written through
   *  `appendPluginRecord()` as an ignorable `plugin:working-activity/status`
   *  record, so resuming the session stays safe. Older corridors fall back to
   *  the legacy `activity/status` event, which their resume path may refuse —
   *  keep this off there unless the consumer supports it. The live status line
   *  (TUI slot / Web projection) is unaffected by this flag. */
  publish?: boolean
  /**
   * Host redraw timer control: `0` disables the host timer for event-only mode;
   * any positive `100..5000` value enables the event-driven `nextWakeAt`
   * one-shot scheduler without an artificial 500 ms polling cap.
   */
  tickMs?: number
  /** Minimum interval in ms between published events while the line is stable. */
  publishIntervalMs?: number
  /** Maximum displayed detail length (paths/commands/patterns). */
  detailLimit?: number
  /** Exact tool-name → action-copy pools (case-insensitive match). */
  customActions?: Record<string, string[]>
  /** Inject the `⏵` self-narration contract into the system prompt and surface it. */
  narrate?: boolean
  /** UI language: `auto` follows `DSH_TUI_LANG` → `~/.dsh-tui/lang.json` →
   *  OS locale → zh; `zh`/`en` pin the copy directly. */
  lang?: 'auto' | 'zh' | 'en'
  /** Default frame preset name (informational for UI consumers; the TUI
   *  resolves the persisted `frames` choice itself). */
  frames?: string
  /** lively: full flourish (default) / minimal: functional labels only. */
  mode?: 'lively' | 'minimal'
  /** Per-feature switches; explicit values override `mode` defaults. */
  features?: Record<string, boolean>
  /** Extra thinking phrases appended to the base pool. */
  customPhrases?: string[]
  /** Show an estimated tokens/s prefix while streaming. */
  showTokPerSec?: boolean
  /** Work reminder after this many turn-hours (0 = off). */
  workRemindAt?: number
  /** Master switch for the compact HUD suffix. */
  hud?: boolean
  /** Context-pressure warning threshold, in percent. */
  contextWarnAt?: number
  /** Context-pressure danger threshold, in percent. */
  contextDangerAt?: number
  /**
   * Append a JSON trace of every distinct rendered line (phase, copy-pool
   * inputs, slot) to the debug log — the only way to answer "why did it say
   * THAT" after the fact, since the line is derived, not stored. Default OFF.
   */
  debugLog?: boolean
}

// Explicit annotation: the inferred z.dict output references cosmokit's
// Dict through a pnpm-virtual path, which is not portable in declaration
// emit (TS2883) when the dependency graph shifts. The global `Schemastery`
// interface comes from schemastery's own d.ts (declare global).
export const Config: Schemastery<Config> = z.object({
  phrases: z.boolean().default(true),
  publish: z.boolean().default(false),
  tickMs: z.union([
    z.const(0),
    z.number().step(50).min(100).max(5000),
  ]).default(500),
  publishIntervalMs: z.number().step(500).min(500).max(30_000).default(2000),
  detailLimit: z.number().step(1).min(8).max(120).default(40),
  customActions: z.dict(z.array(z.string())).default({}),
  narrate: z.boolean().default(true),
  lang: z.union(['auto', 'zh', 'en']).default('auto'),
  frames: z.string().default(DEFAULT_PRESET),
  mode: z.union(['lively', 'minimal']).default('lively'),
  features: z.dict(z.boolean()).default({}),
  customPhrases: z.array(z.string()).default([]),
  showTokPerSec: z.boolean().default(false),
  workRemindAt: z.number().min(0).max(24).default(0),
  debugLog: z.boolean().default(false),
  hud: z.boolean().default(true),
  contextWarnAt: z.number().min(0).max(100).default(80),
  contextDangerAt: z.number().min(0).max(100).default(95),
})

/** Structural view of the TUI prompt service; the real type lives in dsh-tui. */
interface TuiPromptLike {
  register(name: string, initialValue?: string): {
    set(value: string | undefined): void
    dispose(): void
  }
}

/** Resolved plugin configuration after schema defaults. */
interface ResolvedConfig {
  phrases: boolean
  publish: boolean
  tickMs: number
  publishIntervalMs: number
  detailLimit: number
  customActions: Record<string, string[]>
  narrate: boolean
  lang: 'auto' | 'zh' | 'en'
  frames: string
  mode: 'lively' | 'minimal'
  features: Record<string, boolean>
  customPhrases: string[]
  showTokPerSec: boolean
  workRemindAt: number
  debugLog: boolean
  hud: boolean
  contextWarnAt: number
  contextDangerAt: number
}

/** Maximum size of `working-activity-debug.log` before truncation (512 KB). */
const DEBUG_LOG_MAX_BYTES = 512 * 1024

/** Structural view of `ProjectionHandle<S>` returned by `sessionProjections.register()` on DSH 0.2.2+. */
interface ProjectionHandleLike {
  stateOf(session: Session): unknown
  dispose?: () => void | Promise<void>
}

/** Structural view of `ctx.sessionProjections` across 0.1.x–0.2.x corridors. */
interface ProjectionRegistryLike {
  register(definition: unknown): unknown
  /** Present on 0.1.7–0.2.1; deprecated on 0.2.2+ in favor of `ProjectionHandle.stateOf`. */
  stateOf?: (session: Session, key: string) => unknown
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return value !== null
    && (typeof value === 'object' || typeof value === 'function')
    && typeof (value as { then?: unknown }).then === 'function'
}

function isProjectionHandle(value: unknown): value is ProjectionHandleLike {
  return value !== null
    && typeof value === 'object'
    && typeof (value as { stateOf?: unknown }).stateOf === 'function'
}

/**
 * Wire the working-activity plugin.
 * @param ctx - Cordis context (agent loop + session services composed).
 * @param config - Validated plugin config (schema defaults applied).
 */
export function apply(ctx: Context, config: Config = {}): void {
  // Register the event type BEFORE anything can publish or validate: the
  // strict read paths (resume seed validation, persistence load) refuse
  // logs with unknown non-ignorable types. Registration is unconditional —
  // it also protects READING logs written by an earlier publish:true era
  // in processes where publishing itself is off. See registration.ts.
  registerActivityEventType()
  const mode = config.mode ?? 'lively'
  const features = config.features ?? {}
  const explicitFeaturePhrases = features.phrases
  // Preserve explicit `features.phrases: true` even when `mode: 'minimal'`,
  // while keeping explicit `phrases: false` or `features.phrases: false` authoritative.
  const phrasesEnabled = typeof explicitFeaturePhrases === 'boolean'
    ? (config.phrases === false ? false : explicitFeaturePhrases)
    : (config.phrases ?? mode !== 'minimal')
  const thresholds = normalizeThresholds({
    contextWarnAt: config.contextWarnAt ?? 80,
    contextDangerAt: config.contextDangerAt ?? 95,
  })
  const resolved: ResolvedConfig = {
    phrases: phrasesEnabled,
    publish: config.publish ?? false,
    tickMs: config.tickMs ?? 500,
    publishIntervalMs: config.publishIntervalMs ?? 2000,
    detailLimit: config.detailLimit ?? 40,
    narrate: config.narrate ?? true,
    lang: config.lang ?? 'auto',
    customActions: config.customActions ?? {},
    frames: config.frames ?? DEFAULT_PRESET,
    mode,
    features,
    customPhrases: config.customPhrases ?? [],
    showTokPerSec: config.showTokPerSec ?? false,
    workRemindAt: config.workRemindAt ?? 0,
    debugLog: config.debugLog ?? false,
    hud: config.hud ?? true,
    contextWarnAt: thresholds.contextWarnAt ?? 80,
    contextDangerAt: thresholds.contextDangerAt ?? 95,
  }
  // Trace target for {@link traceLine}: `~/.dsh-tui` mirrors where the UI keeps
  // this plugin's config file; the env var redirects it (tests, bug reports).
  const debugLogPath = resolved.debugLog
    ? process.env.DSH_WORKING_ACTIVITY_DEBUG_LOG
      ?? join(homedir(), '.dsh-tui', 'working-activity-debug.log')
    : undefined
  // A pinned plugin-level language beats the env/file chain; releasing it on
  // dispose restores `auto` for any other composition in the process.
  setLangOverride(resolved.lang)
  ctx.effect(() => () => setLangOverride('auto'), 'working-activity lang override')
  /**
   * One session's live activity state.
   *
   * Every session owns its tracker, its pending wake-up and its publish
   * throttle. A single shared "active session" made the line of a session that
   * stopped emitting events freeze entirely (only the last session to emit was
   * ever redrawn), and made two concurrent sessions — a background session and
   * the one on screen, say — consume each other's throttle state.
   */
  interface SessionRuntime {
    readonly session: Session
    readonly tracker: ActivityTracker
    timer?: NodeJS.Timeout
    lastPublishedLine?: string
    lastPublishedPhase?: string
    lastPublishAt: number
    /** Last line written to the debug trace (dedupe; see {@link traceLine}). */
    lastLoggedLine?: string
  }

  const runtimes = new Map<Session, SessionRuntime>()
  /**
   * The session whose line currently owns the single TUI prompt slot. The slot
   * is one global seat with no notion of a foreground session, so the
   * most-recently-active session keeps it; the per-session event log above is
   * unaffected by this choice.
   */
  let slotSession: Session | undefined

  // Optional TUI seam: no TUI composed -> no slot, no error. The register()
  // call is itself effect-owned, so fiber disposal unregisters the slot.
  const prompt = ctx.get('tuiPrompt', false) as TuiPromptLike | undefined
  const promptHandle = prompt?.register('activity', undefined)
  // With no prompt slot, no debug trace and publish off, `publish` would queue
  // an empty microtask per session event and `armTimer` would keep a per-session
  // timer alive for a line nobody consumes. The projection and live-overlay
  // paths do not use `publish`/`armTimer`, so the whole line sink can be skipped.
  const hasLineSink = promptHandle !== undefined || debugLogPath !== undefined || resolved.publish

  // The `⏵` self-narration contract rides the stable system-prompt sections:
  // injected when the systemPrompt service is composed (agent assemblies
  // always mount it), removed with this fiber. The text is resolved at every
  // assembly in the live language, so a `/lang` switch applies to the next
  // turn without rebuilding the agent.
  if (resolved.narrate) {
    ctx.inject(['systemPrompt'], (promptCtx) => {
      promptCtx.systemPrompt.section({
        name: 'working-activity:narrate',
        order: 60,
        text: () => t('narrate-instruction'),
      })
    })
  }

  /** Tracker knobs shared by the live runtimes and the Web projection. */
  // Feature flags resolve ONCE here (an explicit `features` entry beats the
  // mode default) so every consumer applies the same gates. `features.phrases`
  // folds into the master switch — the schema's `phrases` default must not
  // mask a user's explicit `features: { phrases: false }`.
  const fileLike = { features: resolved.features, mode: resolved.mode }
  const on = (name: FeatureFlag): boolean => featureOn(fileLike, name)
  const trackerConfig: TrackerConfig = {
    phrases: resolved.phrases,
    detailLimit: resolved.detailLimit,
    showIdle: false,
    narrate: resolved.narrate,
    features: {
      rareEggs: on('rareEggs'),
      weekend: on('weekend'),
      holidays: on('holidays'),
      nightPhrases: on('nightPhrases'),
      combo: on('combo'),
      failPhrases: on('failPhrases'),
      modelQuips: on('modelQuips'),
      continuePhrases: on('continuePhrases'),
      // Context pressure is functional, so it survives minimal mode unless the
      // user explicitly turns it off (unlike the decorative badges below).
      context: resolved.features?.context ?? true,
      todos: on('todos'),
      jobs: on('jobs'),
      subagents: on('subagents'),
      team: on('team'),
      goal: on('goal'),
      plan: on('plan'),
      queue: on('queue'),
    },
    customPhrases: resolved.customPhrases,
    showTokPerSec: resolved.showTokPerSec,
    workRemindAt: resolved.workRemindAt,
    hud: resolved.hud,
    mode: resolved.mode,
    contextWarnAt: resolved.contextWarnAt,
    contextDangerAt: resolved.contextDangerAt,
  }

  // Web transport: a client-visible session projection. Registered only when the
  // host provides the registry (the TUI-only composition does not), and only
  // after it is mounted, hence `inject`. One definition serves both host
  // contract shapes — see src/projection.ts for why that is a dual-spelling
  // object rather than a version probe.
  //
  // The live narration overlay is keyed by the projection's own state object:
  // on DSH 0.2.2+ we read it through `ProjectionHandle.stateOf(session)` (zero
  // deprecation warnings); older 0.1.7–0.2.1 registries fall back to
  // `projectionService.stateOf(session, key)`.
  const liveNarration = new WeakMap<object, LiveActivityOverlay>()
  let projectionService: ProjectionRegistryLike | undefined
  let projectionHandle: ProjectionHandleLike | undefined
  let awaitingProjectionHandle = false

  /** Read the current folded state object for `session` across 0.1.7–0.2.3+ registries. */
  const projectionStateOf = (session: Session): unknown => {
    if (projectionHandle !== undefined) return projectionHandle.stateOf(session)
    // On 0.2.2+ while registration's promise is settling, avoid calling
    // deprecated `registry.stateOf(session, key)`.
    if (awaitingProjectionHandle) return undefined
    return projectionService?.stateOf?.(session, ACTIVITY_PROJECTION_KEY)
  }

  /**
   * Publish (or clear) the tracker's live-only facts for the projected value to overlay.
   *
   * When the tracker's live overlay is empty (e.g. after `stream-reset` / abandon),
   * delete any prior entry on `state` so stale narration or `firstTokenAt` never lingers.
   */
  const noteLiveOverlay = (session: Session, tracker: ActivityTracker): void => {
    const state = projectionStateOf(session)
    if (state === null || typeof state !== 'object') return
    const overlay = tracker.liveState()
    if (
      overlay.narration === undefined
      && overlay.firstTokenAt === undefined
      && overlay.tokBuf === undefined
    ) {
      liveNarration.delete(state)
      return
    }
    liveNarration.set(state, overlay)
  }

  ctx.inject(['sessionProjections'] as never, ((projectionCtx: Context) => {
    const registry = (projectionCtx as unknown as {
      sessionProjections?: ProjectionRegistryLike
    }).sessionProjections
    if (registry === undefined) return
    projectionService = registry
    let active = true
    let syncDisposer: (() => unknown) | undefined
    const registration = registry.register(createActivityProjection({
      trackerConfig,
      customActions: resolved.customActions,
      lang: langNow,
      live: state => (state !== null && typeof state === 'object' ? liveNarration.get(state) : undefined),
    }))
    if (typeof registration === 'function') {
      syncDisposer = registration as () => unknown
    }
    projectionCtx.effect?.(() => () => {
      active = false
      const handle = projectionHandle
      projectionHandle = undefined
      awaitingProjectionHandle = false
      if (projectionService === registry) projectionService = undefined
      if (handle?.dispose !== undefined) {
        void Promise.resolve(handle.dispose()).catch(() => {})
      } else if (syncDisposer !== undefined) {
        void Promise.resolve(syncDisposer()).catch(() => {})
      }
    }, 'working-activity projection handle')
    if (isProjectionHandle(registration)) {
      projectionHandle = registration
      return
    }
    if (isPromiseLike(registration)) {
      awaitingProjectionHandle = true
      return Promise.resolve(registration).then(
        (resolvedHandle) => {
          awaitingProjectionHandle = false
          if (!active) {
            if (isProjectionHandle(resolvedHandle) && resolvedHandle.dispose !== undefined) {
              void Promise.resolve(resolvedHandle.dispose()).catch(() => {})
            }
            return
          }
          if (isProjectionHandle(resolvedHandle)) {
            projectionHandle = resolvedHandle
          }
        },
        () => {
          awaitingProjectionHandle = false
        },
      )
    }
  }) as never)

  const runtimeFor = (session: Session): SessionRuntime => {
    let runtime = runtimes.get(session)
    if (runtime === undefined) {
      runtime = {
        session,
        tracker: new ActivityTracker(trackerConfig, Date.now, resolved.customActions),
        lastPublishAt: 0,
      }
      runtimes.set(session, runtime)
    }
    return runtime
  }

  /** Stop one runtime's pending wake-up. */
  const stopTimer = (runtime: SessionRuntime): void => {
    if (runtime.timer === undefined) return
    clearTimeout(runtime.timer)
    runtime.timer = undefined
  }

  /**
   * Arm the next redraw, if this line has one coming.
   *
   * The tracker knows when its own line can next change (`nextWakeAt`), so an
   * idle or settled line arms nothing at all — and `tickMs: 0` runs strictly
   * event-driven with zero timers even when a sink is active. Live phases sleep
   * straight to `nextWakeAt` without an artificial 500 ms wake cap.
   */
  const armTimer = (runtime: SessionRuntime): void => {
    if (!hasLineSink || resolved.tickMs === 0) return
    stopTimer(runtime)
    const nowMs = Date.now()
    const wakeAt = runtime.tracker.nextWakeAt(nowMs)
    if (wakeAt === undefined) return
    const delayMs = Math.max(0, wakeAt - nowMs)
    runtime.timer = setTimeout(() => {
      runtime.timer = undefined
      publish(runtime, runtime.tracker.render())
      armTimer(runtime)
    }, delayMs)
    // A status line must never be the reason a process stays alive.
    runtime.timer.unref()
  }

  /**
   * Feed one runtime and republish. Callers snapshot the tracker state at event
   * time and hand it here, so a burst of fast events (e.g. a synchronous tool
   * call+result) cannot lose an intermediate phase; the append itself runs
   * inside a microtask because the session's appending guard is still set while
   * session/event callbacks run.
   */
  const feed = (runtime: SessionRuntime, state: ActivityState): void => {
    if (!hasLineSink) return
    slotSession = runtime.session
    publish(runtime, state)
    // A pending wake-up will refresh the line soon enough; re-arming on every
    // streamed token would churn timers at the token rate.
    if (runtime.timer === undefined) armTimer(runtime)
  }

  let debugDirReady = false
  let debugWriteChain = Promise.resolve()

  /**
   * Append one JSON line per distinct rendered line to the debug log (opt-in:
   * {@link Config.debugLog}). Creates the parent directory on first write and
   * caps/truncates the file at 512 KB so long-running hosts never grow without bound.
   */
  const traceLine = (logPath: string, runtime: SessionRuntime, state: ActivityState): void => {
    if (state.line === runtime.lastLoggedLine) return
    runtime.lastLoggedLine = state.line
    const at = Date.now()
    const entry = {
      at,
      session: String((runtime.session as unknown as { id: unknown }).id ?? ''),
      line: state.line,
      ...runtime.tracker.describe(at),
    }
    const serialized = `${JSON.stringify(entry)}\n`
    debugWriteChain = debugWriteChain.then(async () => {
      if (!debugDirReady) {
        await mkdir(dirname(logPath), { recursive: true })
        debugDirReady = true
      }
      let existingSize = 0
      try {
        existingSize = (await stat(logPath)).size
      } catch {
        // File does not exist yet — appendFile creates it.
      }
      if (existingSize >= DEBUG_LOG_MAX_BYTES) {
        await writeFile(logPath, serialized, 'utf8')
      } else {
        await appendFile(logPath, serialized, 'utf8')
      }
    }).catch(() => {
      // A debug log that cannot be written (permissions, disk full) must
      // never break the line itself.
    })
  }

  /**
   * Durable-record sink available on the current host line.
   *
   * `appendPluginRecord` lives on `@deepseek-ai/dsh-session` (0.2.0–0.2.2) and
   * moves to `@deepseek-ai/dsh-session-store` on 0.2.3+; older 0.1.x corridors
   * export neither and gracefully fall back to the legacy `activity/status` event.
   */
  const { appendPluginRecord } = resolvePluginRecordHelpers()
  const PLUGIN_RECORD_TYPE = 'plugin:working-activity/status'

  /** Publish one rendered snapshot: TUI slot update + throttled session event. */
  const publish = (runtime: SessionRuntime, state: ActivityState): void => {
    if (!hasLineSink) return
    // Trace synchronously, from the tracker state that produced this line. The
    // session append must be deferred (the appending guard is still held in
    // session/event callbacks), but the trace is read-only and would otherwise
    // describe a LATER tracker state after a fast event burst.
    if (debugLogPath !== undefined) traceLine(debugLogPath, runtime, state)
    queueMicrotask(() => {
      if (!runtimes.has(runtime.session)) return
      const line = state.phase === 'idle' ? undefined : state.line
      if (runtime.session === slotSession) promptHandle?.set(line)
      if (!resolved.publish) return
      const nowMs = Date.now()
      const lineChanged = state.line !== runtime.lastPublishedLine
      const phaseChanged = state.phase !== runtime.lastPublishedPhase
      // Live phases republish on a throttle so elapsed times stay current;
      // settled phases (idle/done) publish only when the line itself changes.
      const liveThrottle = state.phase !== 'idle' && state.phase !== 'done'
        && nowMs - runtime.lastPublishAt >= resolved.publishIntervalMs
      if (!lineChanged && !phaseChanged && !liveThrottle) return
      // Optional fields must be omitted (not undefined): both the legacy event
      // and the plugin record must be lossless JSON.
      const payload: ActivityStatusEvent = {
        phase: state.phase,
        line: state.line,
        toolCount: state.toolCount,
        turnElapsedMs: state.turnElapsedMs,
        phaseStartedAt: state.phaseStartedAt,
        ...(state.label === undefined ? {} : { label: state.label }),
        ...(state.detail === undefined ? {} : { detail: state.detail }),
        ...(state.phrase === undefined ? {} : { phrase: state.phrase }),
      }
      try {
        if (appendPluginRecord !== undefined) {
          appendPluginRecord(runtime.session, PLUGIN_RECORD_TYPE, payload)
        } else {
          runtime.session.append('activity/status', payload)
        }
        runtime.lastPublishedLine = state.line
        runtime.lastPublishedPhase = state.phase
        runtime.lastPublishAt = nowMs
      } catch {
        // Session closed or the append guard still held: drop this snapshot;
        // the next wake retries the same line.
      }
    })
  }

  ctx.on('session/event', (session, event) => {
    const runtime = runtimeFor(session)
    runtime.tracker.onSessionEvent(event)
    // Re-key the live overlay onto the fold's new state object: `apply`
    // returns a fresh cell per fold, so without this the overlay would stay on
    // the previous cell and a read right after a durable event (a tool
    // starting, say) would lose the freshest `⏵` line until the next frame.
    noteLiveOverlay(session, runtime.tracker)
    if (hasLineSink) feed(runtime, runtime.tracker.render())
  })

  // Live model output. On the current host line the durable `assistant/chunk`
  // event this plugin used to fold is gone — streamed deltas arrive as
  // transient `agent/assistant-stream` frames instead — so the realtime half of
  // the line (first-token promotion, `⏵` narration, tok/s) rides on these
  // frames. Subscribed through a cast so the one build still loads on older
  // corridors, where the event never fires and the durable path above carries
  // the line.
  // The cursor that orders frames lives with the emitting agent, so a replaced
  // agent (whose revision restarts at 1) is never mistaken for a stale one.
  ctx.on('agent/assistant-stream' as never, (({ agent, frame }: { agent: Agent; frame: unknown }) => {
    const runtime = runtimeFor(agent.session)
    feedStreamFrame(runtime.tracker, agent, frame)
    // Hand the live facts to the projected value as well: a projection folds
    // committed events only, so without this overlay the line a client reads
    // would never carry the model's own `⏵` words — nor learn that the first
    // token already arrived (frames never fold; see src/projection.ts).
    noteLiveOverlay(agent.session, runtime.tracker)
    if (hasLineSink) feed(runtime, runtime.tracker.render())
  }) as never)

  ctx.on('session/disposed', (session) => {
    const runtime = runtimes.get(session)
    if (runtime !== undefined) stopTimer(runtime)
    runtimes.delete(session)
    if (slotSession === session) {
      slotSession = undefined
      promptHandle?.set(undefined)
    }
  })

  ctx.on('agent/status', ({ agent, status }) => {
    const runtime = runtimeFor(agent.session)
    runtime.tracker.onAgentStatus(status)
    if (hasLineSink) feed(runtime, runtime.tracker.render())
  })

  // No interval: each session's next redraw is armed from its own tracker
  // (`nextWakeAt`), so idle and settled lines hold no timer at all. The effect
  // disposer stops every pending wake-up and drops retained references on unload.
  // Projection handle teardown stays exclusively in `projectionCtx.effect` so
  // Cordis's reverse-order fiber disposal never clears `projectionHandle` before
  // `handle.dispose()` runs.
  ctx.effect(() => () => {
    for (const runtime of runtimes.values()) stopTimer(runtime)
    runtimes.clear()
    slotSession = undefined
    promptHandle?.set(undefined)
  }, 'working-activity session timers')
}
