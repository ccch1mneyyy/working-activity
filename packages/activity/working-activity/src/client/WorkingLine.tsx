/** @jsxRuntime automatic */
// Working-line dock entry: one dim full-width row above the composer card
// showing the live working-activity line — phase-colored breathing marker,
// the host-composed status line, and the turn's tool count badge.
// Renders for every live phase (waiting/thinking/tool) and the done summary;
// hides while idle or before the first frame.
//
// Data path: the host folds the `workingActivity` session projection and ships
// the whole value to clients; the session standard kit's `useProjection` reads
// it by key. Nothing is appended to the session log, and no client-runtime
// patch is involved — the old `ConversationSnapshot.activity` transport is dead
// on the current host line.
//
// The 'conversation.input.dock' SlotMap declaration lives in
// @deepseek-ai/dsh-client-ui-conversation/client (contract/slots.ts) and the
// `useProjection` standard seat in @deepseek-ai/dsh-client-ui-session/client;
// this entry contributes into the slot without owning it.
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only merges, erased at build time and never required by the bundle:
// the ui-conversation SlotMap entry (the dock seat's owner props) and the
// ui-session standard kit (`useProjection`). ./activity.ts carries this
// package's own projection-key merge, the key constant, and the view type.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import {
  ACTIVITY_PROJECTION_KEY,
  type WorkingActivityStallReason,
  type WorkingActivityView,
} from './activity.ts'
import { refreshElapsedSuffix } from './elapsed.js'
import css from './WorkingLine.module.css'

/** Full props of the dock entry: the input-zone runtime share (session standard kit). */
export type WorkingLineProps = PropsRuntime<'conversation.input.dock'>

/** Active 1Hz tick state attached to a single mounted text span. */
interface TickEntry {
  activity: WorkingActivityView
  readonly timer: ReturnType<typeof setInterval>
  detached: boolean
}

/** Per-element timer registry so split panes (DockKit) tick independently. */
const tickEntries = new WeakMap<HTMLElement, TickEntry>()
/** Connected live elements; drives the single shared `visibilitychange` listener. */
const activeElements = new Set<HTMLElement>()
let visibilityListenerAttached = false

function isDocumentHidden(): boolean {
  return typeof document !== 'undefined' && document.hidden === true
}

function isDisconnected(el: HTMLElement): boolean {
  return el.isConnected === false
}

function paintElement(el: HTMLElement, activity: WorkingActivityView): void {
  const next = refreshElapsedSuffix(activity.line, activity, Date.now())
  if (el.textContent !== next) el.textContent = next
  if (el.title !== next) el.title = next
}

function handleVisibilityChange(): void {
  if (isDocumentHidden()) return
  for (const el of [...activeElements]) {
    const entry = tickEntries.get(el)
    if (entry === undefined || entry.detached || isDisconnected(el)) {
      stopTick(el)
      continue
    }
    paintElement(el, entry.activity)
  }
}

function ensureVisibilityListener(): void {
  if (
    visibilityListenerAttached
    || typeof document === 'undefined'
    || typeof document.addEventListener !== 'function'
  ) {
    return
  }
  document.addEventListener('visibilitychange', handleVisibilityChange)
  visibilityListenerAttached = true
}

function releaseVisibilityListenerIfIdle(): void {
  if (!visibilityListenerAttached || activeElements.size > 0) return
  if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
    document.removeEventListener('visibilitychange', handleVisibilityChange)
  }
  visibilityListenerAttached = false
}

function stopTick(el: HTMLElement): void {
  const entry = tickEntries.get(el)
  if (entry !== undefined) {
    clearInterval(entry.timer)
    tickEntries.delete(el)
  }
  activeElements.delete(el)
  releaseVisibilityListenerIfIdle()
}

function scheduleDetach(el: HTMLElement): void {
  const entry = tickEntries.get(el)
  if (entry === undefined) return
  if (isDisconnected(el)) {
    stopTick(el)
    return
  }
  // React 18 invokes `prevRef(null)` in the mutation phase and `nextRef(el)`
  // synchronously in the layout phase on parent re-renders (e.g. typing in the
  // composer). Deferring teardown by a microtask lets `nextRef(el)` cancel it
  // in place without recreating `setInterval`, while true unmounts still tear
  // down before any interval tick fires.
  entry.detached = true
  const scheduled = entry
  queueMicrotask(() => {
    if (tickEntries.get(el) === scheduled && scheduled.detached) {
      stopTick(el)
    }
  })
}

/**
 * Re-tick the elapsed counter on a mounted text node, once per second.
 *
 * The projection only pushes when a committed event folds (measured: three
 * pushes per turn), so the host-rendered `line` ages between folds — the
 * elapsed text would freeze for the length of a tool. Each mounted row owns
 * its own entry in `tickEntries` (safe across DockKit split panes), updates
 * `activity` in place across parent re-renders, pauses DOM writes while the
 * tab is hidden, and cleans up as soon as it settles or disconnects.
 *
 * Imperative and hook-free on purpose: the bundle gate invokes `WorkingLine`
 * as a plain function without a React renderer, and the emitted client bundle
 * must depend only on `react/jsx-runtime`.
 */
function attachElapsedTick(el: HTMLElement, activity: WorkingActivityView): void {
  if (activity.live !== true || isDisconnected(el)) {
    const hadEntry = tickEntries.has(el)
    stopTick(el)
    if (hadEntry && !isDisconnected(el)) {
      if (el.textContent !== activity.line) el.textContent = activity.line
      if (el.title !== activity.line) el.title = activity.line
    }
    return
  }

  const existing = tickEntries.get(el)
  if (existing !== undefined) {
    existing.activity = activity
    existing.detached = false
    if (!isDocumentHidden()) paintElement(el, activity)
    return
  }

  const entry: TickEntry = {
    activity,
    detached: false,
    timer: setInterval(() => {
      const current = tickEntries.get(el)
      if (current === undefined || current !== entry || current.detached || isDisconnected(el)) {
        if (current === entry) stopTick(el)
        return
      }
      if (isDocumentHidden()) return
      paintElement(el, current.activity)
    }, 1000),
  }
  tickEntries.set(el, entry)
  activeElements.add(el)
  ensureVisibilityListener()
  if (!isDocumentHidden()) paintElement(el, activity)
}

function createElapsedRef(activity: WorkingActivityView): (el: HTMLElement | null) => void {
  let boundEl: HTMLElement | null = null
  return (el: HTMLElement | null): void => {
    if (el !== null) {
      boundEl = el
      attachElapsedTick(el, activity)
      return
    }
    if (boundEl !== null) {
      const target = boundEl
      boundEl = null
      scheduleDetach(target)
    }
  }
}

function formatToolsLabel(count: number, lang: WorkingActivityView['lang'] | undefined): string {
  if (lang === 'zh') return `本回合 ${count} 个工具`
  return count === 1 ? '1 tool this turn' : `${count} tools this turn`
}

function normalizeStalled(
  stalled: WorkingActivityView['stalled'],
): WorkingActivityStallReason | undefined {
  return stalled === 'approval' || stalled === 'retry' || stalled === 'compaction'
    ? stalled
    : undefined
}

/**
 * Working-line dock entry: reads the session's latest `workingActivity`
 * projection value and renders the row, or nothing when idle/absent.
 */
export function WorkingLine(props: WorkingLineProps) {
  const useProjection = props?.useProjection
  if (typeof useProjection !== 'function') return null
  // `undefined` is the uniform absence signal: the host unit is unmounted, no
  // frame carried the key for this session yet, or no session is current.
  // Rendering nothing (rather than an empty row) keeps the dock from reserving
  // space ahead of the first committed event.
  //
  // The annotation is load-bearing: `useProjection`'s precise engine type lives
  // in the session kit's own dependency (`@deepseek-ai/dsh-api-session-controller`),
  // which this package deliberately does not install (it would drag the whole
  // client peer closure into the dev tree). The key is pinned in ./activity.ts
  // against the merged table; this keeps the render body checked against the
  // host's view type.
  const activity: WorkingActivityView | undefined = useProjection(ACTIVITY_PROJECTION_KEY)
  if (
    activity == null
    || activity.phase === 'idle'
    || typeof activity.line !== 'string'
    || activity.line === ''
  ) {
    return null
  }
  const displayLine = activity.line
  const stalled = normalizeStalled(activity.stalled)
  const isFailed = activity.failed === true
    || (activity.failed !== false && displayLine.startsWith('✗ '))
  const toolsLabel = activity.toolCount > 0
    ? formatToolsLabel(activity.toolCount, activity.lang)
    : undefined
  return (
    <div
      className={css.line}
      role="status"
      aria-live="off"
      data-activity-phase={activity.phase}
      data-activity-stalled={stalled}
      data-activity-failed={isFailed ? 'true' : undefined}
    >
      <span className={css.marker} aria-hidden="true" />
      <span
        className={css.text}
        title={displayLine}
        ref={createElapsedRef(activity)}
      >
        {displayLine}
      </span>
      {activity.toolCount > 0 && (
        <span
          className={css.tools}
          title={toolsLabel}
          aria-label={toolsLabel}
        >
          {activity.toolCount}
        </span>
      )}
    </div>
  )
}
