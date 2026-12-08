/**
 * The `workingActivity` session projection — the Web transport for the line.
 *
 * The browser cannot see the host's in-process state, and the previous
 * transport (appending `activity/status` events into the shared session log)
 * made the log unreadable for other readers — the reason dsh-tui mounts this
 * plugin with `publish: false`. A **session projection** is the supported
 * replacement: the host folds committed events into a value and ships it to
 * clients through the projection store, so nothing is written to the log.
 *
 * ## One definition, two host contract shapes
 * The registry's definition contract changed between the corridors this package
 * supports, and every spelling below is still live somewhere:
 *
 * | field | `0.1.0-rc.6` | `0.1.2-alpha.2` | `0.1.7-rc.2` | `0.2.x` |
 * |---|---|---|---|---|
 * | state schema | — (every unit ships) | `stateSchema` | `stateSchema` | `stateSchema` |
 * | wire schema | `schema` | `viewSchema` | `wire.viewSchema` | `wire.viewSchema` |
 * | view | `view(state)` | `view(state)` | `wire.view(state)` | `wire.view(state)` |
 * | `init` arguments | none | `header` | `header`, inherited count | `header`, inherited count |
 *
 * Each `register` implementation reads only the fields it knows and ignores the
 * rest, so the definition below carries **every spelling at once** and registers
 * unchanged on any of them. That is cheaper and far more honest than probing a
 * host version at runtime, and it keeps working for a corridor that mixed the
 * spellings differently again.
 *
 * ## What a client gets, and what it must do itself
 * The projection is event-driven: a value changes when a committed event folds,
 * and never on its own. Elapsed seconds therefore CANNOT stream — the wire
 * carries the timestamps (`phaseStartedAt`, `turnStartedAt`) and the client
 * ticks locally. `line` is included as the host rendered it, which is exact for
 * the settled phases and for any client that does not tick.
 *
 * ## Fold state is self-sufficient on purpose
 * A checkpoint restores and then folds the log's tail without replaying the
 * whole session, so the state must be resumable: it carries an opaque
 * `ActivityTracker.snapshot()` plus the last folded event time. Checkpoints are
 * persisted, which is what {@link ACTIVITY_PROJECTION_STATE_VERSION} gates —
 * bump it whenever the tracker's snapshot shape changes.
 * @module dsh-working-activity/projection
 */

import { z } from 'zod'
import type { WaitingReason } from './activity-event.js'
import { toActivityEvents } from './compat/session-events.js'
import type { Lang } from './lang.js'
import {
  ActivityTracker,
  TRACKER_SNAPSHOT_VERSION,
  type ActivityPhase,
  type TrackerConfig,
} from './status.js'
import type { SessionEvent } from '@deepseek-ai/dsh-session'

/** Projection key a client reads: `useProjection('workingActivity')`. */
export const ACTIVITY_PROJECTION_KEY = 'workingActivity'

/**
 * Persisted-cache version of this unit's state. Derived from the tracker
 * snapshot version, so a change to what the fold stores invalidates old
 * checkpoints instead of forward-applying them into garbage.
 */
export const ACTIVITY_PROJECTION_STATE_VERSION = TRACKER_SNAPSHOT_VERSION

/** The client-facing value of the `workingActivity` projection. */
export interface WorkingActivityView {
  /** Which phase the line is in; `idle` means "render nothing". */
  readonly phase: ActivityPhase
  /** The line as the host rendered it at `updatedAt`. */
  readonly line: string
  /** Whether `line` counts elapsed time and a client should tick it locally. */
  readonly live: boolean
  /** Tool action verb (the tool phase's short label), when there is one. */
  readonly label?: string
  /** Tool detail fragment (path / command / pattern), when there is one. */
  readonly detail?: string
  /** The playful phrase or `⏵` narration currently shown, when there is one. */
  readonly phrase?: string
  /** Tools completed in the current turn (task-level total on `done`). */
  readonly toolCount: number
  /** Wall clock the current phase began. */
  readonly phaseStartedAt: number
  /** Wall clock the displayed tool started, when the phase is `tool`. */
  readonly toolStartedAt?: number
  /** Wall clock the current task started (spans user interjections). */
  readonly taskStartedAt?: number
  /** Wall clock the current turn began (0 when no turn has started). */
  readonly turnStartedAt: number
  /**
   * Wall clock of the last folded event — the freshness signal a client needs
   * to distrust a persisted `cached` row from a process that is gone. It is
   * session time (event timestamps), not the moment the fold ran, so it stays
   * meaningful across a restart.
   */
  readonly updatedAt: number
  /** Language `line` was rendered in, so a ticking client matches its copy. */
  readonly lang: Lang
  /** Structured stall reason when waiting on approval, retry, or compaction. */
  readonly stalled?: WaitingReason
  /** True when `done` ended in failure/error or while rendering a failed settled tool (`✗`). */
  readonly failed?: boolean
}

/** Per-session fold state. Opaque outside this module (see the module doc). */
interface ActivityProjectionState {
  /** `ActivityTracker.snapshot()` of the session folded so far. */
  readonly tracker: unknown
  /** Timestamp of the last event that changed the fold. */
  readonly updatedAt: number
}

/** Anything the tracker's snapshot refuses to parse is a stale checkpoint. */
const stateSchema = z.object({
  tracker: z.unknown(),
  updatedAt: z.number(),
})

const viewSchema = z.object({
  phase: z.enum(['idle', 'waiting', 'thinking', 'tool', 'done']),
  line: z.string(),
  live: z.boolean(),
  label: z.string().optional(),
  detail: z.string().optional(),
  phrase: z.string().optional(),
  toolCount: z.number(),
  phaseStartedAt: z.number(),
  toolStartedAt: z.number().optional(),
  taskStartedAt: z.number().optional(),
  turnStartedAt: z.number(),
  updatedAt: z.number(),
  lang: z.enum(['zh', 'en']),
  stalled: z.enum(['approval', 'retry', 'compaction']).optional(),
  failed: z.boolean().optional(),
})

/** Exported Zod schema for {@link WorkingActivityView}. */
export const workingActivityViewSchema = viewSchema

/** What a live host can overlay onto the folded value (any subset). */
export interface LiveActivityOverlay {
  /** The `⏵` narration most recently streamed for this session. */
  readonly narration?: string
  /** When that narration arrived (its freshness clock). */
  readonly lastChunkAt?: number
  /**
   * When the first streamed token arrived, when the host knows it.
   *
   * Deltas are live frames on the current host line and never fold, so
   * without this the projected line sits in the waiting pool for the entire
   * generation — telling the user "still queuing" while the model writes.
   * Applying it promotes a waiting fold to thinking (the same rule a live
   * delta follows: never while a tool holds the phase).
   */
  readonly firstTokenAt?: number
  /** Live estimated streamed token count in the current window (for `showTokPerSec`). */
  readonly tokBuf?: number
  /** Wall clock when the live token-rate window opened. */
  readonly tokWindowStart?: number
}

/** Knobs a projection needs; all of them are also plugin configuration. */
export interface ActivityProjectionOptions {
  /** Behavioral knobs of the tracker to fold with. */
  readonly trackerConfig: TrackerConfig
  /** Custom action pools for tool copy. */
  readonly customActions?: Readonly<Record<string, readonly string[]>>
  /** Wall clock used to render the wire value (injectable for tests). */
  readonly now?: () => number
  /** Live UI language tag, so clients render in the same language. */
  readonly lang: () => Lang
  /**
   * Live narration for one folded state, when the host has any.
   *
   * The narration is streamed, and a projection only folds committed events, so
   * without this the projected line would never show the model's own words. The
   * host keeps the frames and hands the freshest line over per read; the value
   * still derives everything else from the log. Corridors whose registry has no
   * `stateOf` (rc.6) simply never call this and fall back to the narration that
   * settled messages carry.
   */
  readonly live?: (state: unknown) => LiveActivityOverlay | undefined
}

/** Shallow equality of two wire values; all fields are scalars or absent. */
function sameView(left: WorkingActivityView, right: WorkingActivityView): boolean {
  return left.phase === right.phase
    && left.line === right.line
    && left.live === right.live
    && left.label === right.label
    && left.detail === right.detail
    && left.phrase === right.phrase
    && left.toolCount === right.toolCount
    && left.phaseStartedAt === right.phaseStartedAt
    && left.toolStartedAt === right.toolStartedAt
    && left.taskStartedAt === right.taskStartedAt
    && left.turnStartedAt === right.turnStartedAt
    && left.updatedAt === right.updatedAt
    && left.lang === right.lang
    && left.stalled === right.stalled
    && left.failed === right.failed
}

/** Shallow equality of two optional live overlays. */
function sameLiveOverlay(
  left: LiveActivityOverlay | undefined,
  right: LiveActivityOverlay | undefined,
): boolean {
  if (left === right) return true
  if (left === undefined || right === undefined) return false
  return left.narration === right.narration
    && left.lastChunkAt === right.lastChunkAt
    && left.firstTokenAt === right.firstTokenAt
    && left.tokBuf === right.tokBuf
    && left.tokWindowStart === right.tokWindowStart
}

/**
 * Build the `workingActivity` projection definition.
 * @param options - tracker configuration, clock and language supplier.
 * @returns a definition object registerable on every supported host corridor.
 */
export function createActivityProjection(options: ActivityProjectionOptions): {
  key: string
  stateVersion: number
  stateSchema: typeof stateSchema
  wire: { viewSchema: typeof viewSchema; view: (state: unknown) => WorkingActivityView; summary: false }
  schema: typeof viewSchema
  viewSchema: typeof viewSchema
  view: (state: unknown) => WorkingActivityView
  init: () => ActivityProjectionState
  apply: (state: unknown, event: SessionEvent) => ActivityProjectionState
} {
  const now = options.now ?? Date.now
  // Cache read-only restored trackers keyed by fold state object so `view()`
  // performs zero per-read `restore()` allocations (`render()` is pure).
  // Pure folded trackers stay separate from live-overlaid copies so clearing
  // or changing an overlay can never leak onto the base folded state.
  const baseTrackerCache = new WeakMap<object, ActivityTracker>()
  const liveTrackerCache = new WeakMap<object, {
    readonly live: LiveActivityOverlay
    readonly tracker: ActivityTracker
  }>()
  // The RC2+ registry suppresses publication by `Object.is` on consecutive view
  // results. Cache the last value per state object (plus static-settled flag
  // to short-circuit settled states before touching the tracker at all).
  const viewCache = new WeakMap<object, {
    readonly view: WorkingActivityView
    readonly lang: Lang
    readonly liveKey: LiveActivityOverlay | undefined
    readonly staticSettled: boolean
  }>()
  let lastView: WorkingActivityView | undefined
  const fresh = (): ActivityTracker =>
    new ActivityTracker(options.trackerConfig, now, options.customActions)
  // A checkpoint the tracker refuses is stale, not fatal: `view` runs inside
  // the host's synchronous dispatch, and a same-version-but-unusable payload
  // (torn write, hand-edited cache) must degrade to "fold from here" rather
  // than throw through every listener. The host's own version gate still
  // discards checkpoints from older builds before they get here.
  const restoreOrFresh = (state: ActivityProjectionState): ActivityTracker => {
    try {
      return ActivityTracker.restore(
        options.trackerConfig,
        now,
        options.customActions,
        state.tracker,
      )
    } catch {
      return fresh()
    }
  }

  /**
   * Obtain a read-only tracker for `(state, live)` without repeating
   * `ActivityTracker.restore()` on every tick or read.
   */
  const trackerFor = (
    state: ActivityProjectionState,
    live: LiveActivityOverlay | undefined,
    cacheable: boolean,
  ): ActivityTracker => {
    if (live === undefined) {
      if (cacheable) {
        const cached = baseTrackerCache.get(state)
        if (cached !== undefined) return cached
      }
      const restored = restoreOrFresh(state)
      if (cacheable) baseTrackerCache.set(state, restored)
      return restored
    }
    if (cacheable) {
      const cached = liveTrackerCache.get(state)
      if (cached !== undefined && sameLiveOverlay(cached.live, live)) {
        return cached.tracker
      }
    }
    const restored = restoreOrFresh(state)
    restored.applyLiveState(live)
    if (cacheable) liveTrackerCache.set(state, { live: { ...live }, tracker: restored })
    return restored
  }

  /**
   * Render the current value. Called by the host when a fold changes and on
   * every read, so the line it returns is as fresh as the read.
   */
  const view = (raw: unknown): WorkingActivityView => {
    const state = raw as ActivityProjectionState
    const cacheable = state !== null && typeof state === 'object'
    const lang = options.lang()
    const live = options.live?.(state)
    const cachedEntry = cacheable ? viewCache.get(state) : undefined
    // Short-circuit BEFORE restoring the tracker for settled static states
    // (`idle`, or `done` past its fragment window) when lang & live overlay
    // are unchanged — zero allocations on repeated cold/idle reads.
    if (
      cachedEntry !== undefined
      && cachedEntry.staticSettled
      && cachedEntry.lang === lang
      && sameLiveOverlay(cachedEntry.liveKey, live)
    ) {
      return cachedEntry.view
    }
    // One clock read for the whole value: rendering and deriving the turn's
    // start instant from the rendered elapsed must agree exactly.
    const at = now()
    const tracker = trackerFor(state, live, cacheable)
    const rendered = tracker.render(at, lang)
    const running = rendered.phase !== 'idle' && rendered.phase !== 'done'
    // Only a state with an active/completed turn has a real turnStartedAt;
    // `onAgentStatus('running')` before `turn/start` has neither `taskStartedAt`
    // nor `turnElapsedMs > 0` and must keep `turnStartedAt: 0`.
    const hasTurn = rendered.phase !== 'idle'
      && (rendered.taskStartedAt !== undefined || rendered.turnElapsedMs > 0)
    const next: WorkingActivityView = {
      phase: rendered.phase,
      line: rendered.line,
      live: running,
      ...(rendered.label === undefined ? {} : { label: rendered.label }),
      ...(rendered.detail === undefined ? {} : { detail: rendered.detail }),
      ...(rendered.phrase === undefined ? {} : { phrase: rendered.phrase }),
      toolCount: rendered.toolCount,
      phaseStartedAt: rendered.phaseStartedAt,
      ...(rendered.toolStartedAt === undefined ? {} : { toolStartedAt: rendered.toolStartedAt }),
      ...(rendered.taskStartedAt === undefined ? {} : { taskStartedAt: rendered.taskStartedAt }),
      turnStartedAt: hasTurn ? at - rendered.turnElapsedMs : 0,
      updatedAt: state !== null && typeof state === 'object' && typeof state.updatedAt === 'number'
        ? state.updatedAt
        : 0,
      lang,
      ...(rendered.stalled === undefined ? {} : { stalled: rendered.stalled }),
      ...(rendered.failed === true ? { failed: true } : {}),
    }
    const staticSettled = !running && tracker.nextWakeAt(at) === undefined
    const liveSnapshot = live === undefined ? undefined : { ...live }
    if (cachedEntry !== undefined && sameView(cachedEntry.view, next)) {
      if (cacheable && (staticSettled !== cachedEntry.staticSettled
        || cachedEntry.lang !== lang || !sameLiveOverlay(cachedEntry.liveKey, liveSnapshot))) {
        viewCache.set(state, { view: cachedEntry.view, lang, liveKey: liveSnapshot, staticSettled })
      }
      return cachedEntry.view
    }
    if (lastView !== undefined && sameView(lastView, next)) {
      if (cacheable) viewCache.set(state, { view: lastView, lang, liveKey: liveSnapshot, staticSettled })
      return lastView
    }
    if (cacheable) viewCache.set(state, { view: next, lang, liveKey: liveSnapshot, staticSettled })
    lastView = next
    return next
  }

  return {
    key: ACTIVITY_PROJECTION_KEY,
    stateVersion: ACTIVITY_PROJECTION_STATE_VERSION,
    stateSchema,
    // `summary: false` (DSH 0.2.2+): session-list sidebar summary reads must
    // not materialize `workingActivity` for every cold session.
    wire: { viewSchema, view, summary: false },
    // The rc.6-era and alpha.2-era spellings of the same two fields (see the
    // module doc): every register implementation reads only what it knows.
    schema: viewSchema,
    viewSchema,
    view,
    init: (): ActivityProjectionState => {
      const tracker = fresh()
      const state: ActivityProjectionState = { tracker: tracker.snapshot(), updatedAt: 0 }
      baseTrackerCache.set(state, tracker)
      return state
    },
    apply: (raw: unknown, event: SessionEvent): ActivityProjectionState => {
      const state = raw as ActivityProjectionState
      const events = toActivityEvents(event)
      // An event this unit does not model MUST return the same reference: the
      // host treats it as "zero downstream work".
      if (events.length === 0) return state
      // `step/start` carries no tracker state change (the tracker opens a step
      // only for bookkeeping); rebuilding the cell would publish a new
      // `updatedAt` for a line no reader can see change.
      if (events.every(item => item.kind === 'step-start')) return state
      const tracker = restoreOrFresh(state)
      for (const activityEvent of events) tracker.onEvent(activityEvent)
      const next = tracker.snapshot()
      const updatedAt = typeof event.time === 'number'
        ? event.time
        : (state !== null && typeof state === 'object' && typeof state.updatedAt === 'number' ? state.updatedAt : 0)
      const nextState: ActivityProjectionState = { tracker: next, updatedAt }
      // Pre-seed the read cache with this exact post-apply tracker (it is never
      // mutated again), so the immediate `wire.view(nextState)` costs zero restores.
      baseTrackerCache.set(nextState, tracker)
      return nextState
    },
  }
}
