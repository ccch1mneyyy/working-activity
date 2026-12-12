/**
 * Pure activity state machine for the working-activity status line. Consumes
 * session events (turn/step/tool/stream) plus agent running/idle transitions
 * and renders a human-readable status line at any wall-clock instant. No I/O,
 * no timers, no cordis — deterministic given the event stream and a clock.
 * @module dsh-working-activity/status
 */

import type {
  ActivityEvent, ActivityGoal, ActivityJob, ActivitySubagent, ActivityTeamMember,
  ActivityTeamTask, WaitingReason,
} from './activity-event.js'
import {
  actionFor, compactPhrase, continuePhrase, donePhrase, failPhrase, fmtDuration,
  holidayPhrase, isGitTool, isNight, isWeekend, mixSlot, modelQuip, overflowPhrase, rarePhrase,
  RARE_CHANCE, thinkingPhrase, toolOpeningPhrase, weekendPhrase, waitingPhrase, waitingReasonPhrase,
  type PhraseSlot,
} from './phrases.js'
import { feedSessionEvent } from './compat/session-events.js'
import { langNow, t, withLang, type Lang } from './lang.js'

/** Public status phases a UI can render. */
export type ActivityPhase = 'idle' | 'waiting' | 'thinking' | 'tool' | 'done'

/**
 * Compatibility handle for {@link ActivityTracker.snapshot} output.
 *
 * The snapshot shape is private to this module; this number is the only part a
 * consumer may rely on. Bump it whenever the emitted shape changes, so a
 * persisted projection checkpoint from an older build is discarded (the host
 * refolds the log) instead of being misread as the new shape.
 */
export const TRACKER_SNAPSHOT_VERSION = 9

/** One snapshot of the model's activity, renderable by any UI. */
export interface ActivityState {
  /** Which activity phase the model is in right now. */
  readonly phase: ActivityPhase
  /** Full human-readable status line (plain text, no ANSI). */
  readonly line: string
  /** Short label of the current work (tool action or stage), when any. */
  readonly label?: string
  /** Detail fragment (path / command / search pattern), when any. */
  readonly detail?: string
  /** The playful phrase currently shown. */
  readonly phrase?: string
  /** Tools completed in the current turn (or task on `done`). */
  readonly toolCount: number
  /** Wall-clock milliseconds since the current turn started (0 when idle). */
  readonly turnElapsedMs: number
  /** Wall-clock time the current phase started, for animations. */
  readonly phaseStartedAt: number
  /**
   * Wall clock the displayed tool started, when the phase is `tool`.
   *
   * The line's tool counter uses the OLDEST active tool, which is not always
   * the current phase's start when tools overlap; a client that re-ticks the
   * counter needs this exact anchor.
   */
  readonly toolStartedAt?: number
  /** Wall clock the current task (across user interjections) started. */
  readonly taskStartedAt?: number
  /** Elapsed time of the current task at render time. */
  readonly taskElapsedMs?: number
  /** Structured stall reason when waiting on approval, retry, or compaction. */
  readonly stalled?: WaitingReason
  /** True when `done` ended in failure/error or while rendering a failed settled tool (`✗`). */
  readonly failed?: boolean
}

/** Per-turn thinking/tooling split, exposed for done summaries and stats. */
export interface TurnStats {
  /** Milliseconds the model was thinking (between turn start and first tool / turn end). */
  readonly thinkingMs: number
  /** Milliseconds spent inside tool executions. */
  readonly toolMs: number
  /** Tools completed in the turn. */
  readonly toolCount: number
}

/** Easter-egg toggles for the thinking phrase (pi extension parity). */
export interface TrackerFeatures {
  /** Rare 1/150 easter eggs. */
  readonly rareEggs?: boolean
  /** Weekend greetings on Sat/Sun. */
  readonly weekend?: boolean
  /** Date-matched holiday / Lunar New Year copy. */
  readonly holidays?: boolean
  /** Night-owl copy between 00:00 and 06:00. */
  readonly nightPhrases?: boolean
  /** Consecutive-tool streak badge. */
  readonly combo?: boolean
  /** Playful failure copy when the turn's last tool failed. */
  readonly failPhrases?: boolean
  /** Quips on a model route change. */
  readonly modelQuips?: boolean
  /** Comeback quip after the user interrupts. */
  readonly continuePhrases?: boolean
  /** Context-pressure HUD badge. */
  readonly context?: boolean
  /** Todo-progress HUD badge. */
  readonly todos?: boolean
  /** Running-background-job HUD badge. */
  readonly jobs?: boolean
  /** Direct-child subagent HUD badge. */
  readonly subagents?: boolean
  /** Agent Team HUD badge. */
  readonly team?: boolean
  /** Durable goal HUD badge. */
  readonly goal?: boolean
  /** Plan-mode HUD badge. */
  readonly plan?: boolean
  /** Queued-input HUD badge. */
  readonly queue?: boolean
}

/** Configuration knobs for the state machine (subset of plugin Config). */
export interface TrackerConfig {
  /** Playful copy pool on/off; false renders plain functional labels. */
  readonly phrases: boolean
  /** Maximum characters of a detail fragment (paths/commands). */
  readonly detailLimit: number
  /** Hide the status line while idle. */
  readonly showIdle: boolean
  /** Easter-egg toggles; absent flags default to on. */
  readonly features?: TrackerFeatures
  /** User custom phrases appended to the base thinking pool. */
  readonly customPhrases?: readonly string[]
  /** Show an estimated tokens/s prefix while streaming (pi parity). */
  readonly showTokPerSec?: boolean
  /** Work reminder after this many turn-hours (0 = off). */
  readonly workRemindAt?: number
  /** Master switch for the compact HUD suffix; false hides every badge. */
  readonly hud?: boolean
  /** `lively` shows the full HUD by default; `minimal` keeps only warnings. */
  readonly mode?: 'lively' | 'minimal'
  /** Context-pressure warning threshold, in percent (default 80). */
  readonly contextWarnAt?: number
  /** Context-pressure danger threshold, in percent (default 95). */
  readonly contextDangerAt?: number
  /** Parse and surface `⏵` self-narration lines (default true). */
  readonly narrate?: boolean
}

/** A tool execution in flight. */
interface ActiveTool {
  readonly callId: string
  readonly name: string
  readonly action: string
  readonly actionLang?: Lang
  readonly detail: string
  readonly isGit: boolean
  readonly startedAt: number
  /** Whether the tool failed; set on tool/result while the card lingers. */
  failed: boolean
  /** tool/result time when settled, else undefined. */
  endedAt?: number
}

/** A tool that finished but keeps its card in the replay queue. */
interface DoneTool {
  readonly name: string
  readonly action: string
  readonly actionLang?: Lang
  readonly detail: string
  readonly failed: boolean
  readonly endedAt: number
  /** How long the tool ran; shown while the settled line lingers. */
  readonly durationMs: number
}

/** Semantic origin of a one-off pending quip, so `/lang` flips re-render cleanly. */
type PendingKind =
  | { readonly kind: 'interrupt' }
  | { readonly kind: 'model'; readonly modelId: string }
  | { readonly kind: 'compact'; readonly compactKind: 'done' | 'overflow' }

/**
 * The wire shape of {@link ActivityTracker.snapshot} — module-private on
 * purpose. Consumers hand the value straight back to
 * {@link ActivityTracker.restore}; `snapshot()` is typed as `unknown` so the
 * field list never becomes published API that has to be kept stable.
 */
interface TrackerSnapshotShape {
  readonly version: number
  readonly phase: ActivityPhase
  readonly phaseStartedAt: number
  readonly turnStartedAt: number
  readonly thinkingStartedAt: number
  readonly thinkingMs: number
  readonly toolMs: number
  readonly toolCount: number
  readonly activeTools: readonly ActiveTool[]
  readonly doneQueue: readonly DoneTool[]
  /** Thinking phases entered this turn — the rare egg shows in the first one. */
  readonly thinkingPhases: number
  /** When the turn's first tool started (drives the thinking→doing opening line). */
  readonly firstToolStartedAt: number
  readonly waitingFirstToken: boolean
  /** When the first streamed token arrived (0 = none yet; live-only on rc.2). */
  readonly firstTokenAt: number
  readonly narratedText: string | null
  readonly lastChunkAt: number
  readonly recentStream: string
  readonly turnTokens: number
  readonly donePrefix: string
  readonly donePrefixLang: Lang
  readonly lastTurnFailed: boolean
  readonly pendingPhrase: string | null
  readonly pendingUntil: number
  readonly pendingKind: PendingKind | null
  readonly pendingLang: Lang | null
  readonly gitBranch: string | null
  /** Last announced model route, so a restored tracker keeps the dedupe. */
  readonly model: string | null
  readonly streak: number
  readonly lastToolEndAt: number
  readonly maxStreak: number
  readonly subagentCount: number
  /** Current stall, or null (`WaitingReason` for the reason). */
  readonly waitingReason: WaitingReason | null
  /** When the current stall began (0 with none). */
  readonly waitingReasonAt: number
  readonly pendingApprovalIds: readonly string[]
  readonly pendingAnonymousApprovals: number
  readonly compactionOverflow: boolean
  readonly lastCompactionSettledAt: number
  readonly tokBuf: number
  readonly tokWindowStart: number
  readonly contextWindow: number
  readonly contextTokens: number
  readonly todoDone: number
  readonly todoTotal: number
  readonly jobs: readonly ActivityJob[]
  readonly subagents: readonly ActivitySubagent[]
  readonly teamMembers: readonly ActivityTeamMember[]
  readonly teamTasks: readonly ActivityTeamTask[]
  readonly goal: ActivityGoal | null
  readonly planActive: boolean
  readonly queueNextTurn: number
  readonly queueNextStep: number
  readonly taskStartedAt: number
  readonly taskEndedAt: number
  readonly taskClosed: boolean
  readonly taskTurnCount: number
  readonly taskThinkingMs: number
  readonly taskToolMs: number
  readonly taskToolCount: number
  readonly taskTokens: number
  readonly taskSubagentCount: number
  readonly taskMaxStreak: number
  readonly cumulativeActiveMs: number
}

/** Format one tool into its display fragment (`跑个命令 npm test`). */
function toolFragment(tool: { action: string; detail: string }): string {
  return tool.detail.length === 0 ? tool.action : `${tool.action} ${tool.detail}`
}

/** The phase vocabulary, for snapshot shape validation (see {@link ActivityTracker.restore}). */
const PHASES: readonly ActivityPhase[] = ['idle', 'waiting', 'thinking', 'tool', 'done']

/** Whether `value` is one of {@link PHASES}. */
function isPhase(value: unknown): value is ActivityPhase {
  return PHASES.includes(value as ActivityPhase)
}

/**
 * Duration label for a settled tool: sub-second tools read in milliseconds.
 *
 * The shared `fmtDuration` is second-granular, which renders the measured
 * median tool (87 ms) as a meaningless `0s` — the settled line exists to make
 * that work visible, so it has to say how long it took.
 * @param ms - Tool duration in milliseconds.
 */
function durationLabel(ms: number): string {
  // Floor, not round: 999.6 ms is "999ms", not a "1000ms" that never happened.
  return ms < 1000 ? `${Math.max(0, Math.floor(ms))}ms` : fmtDuration(ms)
}

/** Shared grapheme segmenter so ZWJ emoji and variation-selector clusters are never split. */
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** Grapheme- and display-column-safe non-ANSI string shortener. */
function shorten(value: string, limit: number): string {
  if (limit <= 0) return ''
  let totalWidth = 0
  const segments: Array<{ readonly text: string; readonly width: number }> = []
  for (const { segment } of graphemeSegmenter.segment(value)) {
    const width = graphemeWidth(segment)
    totalWidth += width
    segments.push({ text: segment, width })
  }
  if (totalWidth <= limit) return value
  const budget = Math.max(0, limit - 1)
  let used = 0
  let out = ''
  for (const { text, width } of segments) {
    if (used + width > budget) break
    out += text
    used += width
  }
  return `${out}…`
}

/**
 * Flatten model-written text for the single-line render path.
 *
 * The line is composed from text the model wrote (its `⏵` narration, the path
 * or command inside a tool call), and it is displayed by a terminal and by the
 * Web UI. So this is where that text stops being able to do anything but be
 * read: complete ANSI/OSC sequences go first (stripping only their control
 * bytes would leave `[31m` residue behind), every remaining C0/C1 control char
 * becomes a space — a `\n` inside a multi-line shell command would otherwise
 * split the status line in two — and whitespace collapses, because a render
 * path is one line by definition.
 * @param value - Raw model-written fragment.
 * @returns the fragment, safe and single-line.
 */
function sanitizeFragment(value: string): string {
  return value
    .replace(/\u001B\][^\u0007]*(?:\u0007|\u001B\\)/gu, '')
    .replace(/\u001B\[[0-?]*[ -/]*[@-~]/gu, '')
    // eslint-disable-next-line no-control-regex -- deliberate: model text is untrusted render input
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Extract a displayable detail fragment from a tool call's parsed arguments.
 * @param toolName - Registry tool name.
 * @param args - Parsed tool arguments (lossless JSON by registry contract).
 */
export function detailFor(toolName: string, args: Readonly<Record<string, unknown>> | undefined, limit: number): string {
  if (args === undefined) return ''
  const pickString = (...keys: readonly string[]): string => {
    for (const key of keys) {
      const value = args[key]
      if (typeof value === 'string' && value.trim().length > 0) return sanitizeFragment(value)
    }
    return ''
  }
  const normalized = toolName.toLowerCase()
  if (normalized === 'mcp' || normalized.startsWith('mcp__') || normalized.includes('__')) {
    const action = pickString('action', 'tool', 'server', 'connect', 'describe')
    if (action.length > 0) return shorten(action, limit)
  }
  const path = pickString('path', 'file', 'file_path', 'filepath', 'target')
  if (path.length > 0) return shorten(path, limit)
  const command = pickString('command', 'cmd', 'cmdline')
  if (command.length > 0) return shorten(command, limit)
  const pattern = pickString('pattern', 'query', 'search')
  if (pattern.length > 0) return shorten(pattern, limit)
  const url = pickString('url')
  if (url.length > 0) return shorten(url, limit)
  if (/^(?:subagent|agent|task)$/i.test(toolName)) {
    const description = pickString('description')
    if (description.length > 0) return shorten(description, limit)
    const prompt = pickString('prompt')
    if (prompt.length > 0) return shorten(prompt, limit)
  }
  const named = pickString('name', 'server', 'tool', 'id', 'goal')
  if (named.length > 0) return shorten(named, limit)
  return ''
}

/**
 * Track one agent's activity from its durable session events. Events from
 * other sessions are ignored (the owning plugin feeds only the agent it
 * displays). The tracker is deliberately single-agent: multi-session UIs
 * instantiate one tracker per agent.
 */
export class ActivityTracker {
  private phase: ActivityPhase = 'idle'
  private phaseStartedAt = 0
  private turnStartedAt = 0
  private thinkingStartedAt = 0
  private thinkingMs = 0
  private toolMs = 0
  private toolCount = 0
  /** When the turn's first tool started; 0 until it does (see {@link toolOpening}). */
  private firstToolStartedAt = 0
  private activeTools = new Map<string, ActiveTool>()
  private doneQueue: DoneTool[] = []
  private thinkingPhases = 0
  private waitingFirstToken = false
  /**
   * When the first streamed token arrived (0 = none yet).
   *
   * Live-only knowledge on the current host line (deltas are frames, not
   * durable events), so the projection learns it through the live overlay —
   * without it the projected line stays in the waiting pool all generation.
   */
  private firstTokenAt = 0
  /** Latest `⏵` self-narration line extracted from the stream, or null. */
  private narratedText: string | null = null
  /** Wall-clock time of the most recent stream delta (narration freshness). */
  private lastChunkAt = 0
  /** Rolling window of VISIBLE text deltas, for `⏵` extraction (see onEvent). */
  private recentStream = ''
  /** Total tokens reported across the turn's assistant messages. */
  private turnTokens = 0
  /** Completion prefix drawn ONCE at turn end so the done line stays stable. */
  private donePrefix = t('done-prefix')
  /** Language `donePrefix` was drawn in; triggers pure re-derivation on `/lang` flip. */
  private donePrefixLang: Lang = langNow()
  /** Whether the most recently ended turn failed (error turn-end or failed last tool). */
  private lastTurnFailed = false
  /** One-off copy pinned by an external event (interrupt / model switch /
   *  compaction / work reminder), shown until it expires. */
  private pendingPhrase: string | null = null
  private pendingUntil = 0
  private pendingKind: PendingKind | null = null
  private pendingLang: Lang | null = null
  /** Git branch of the session cwd (fed by the host, best-effort). */
  private gitBranch: string | undefined
  /** Last model route announced, so a repeated selection stays quiet. */
  private model: string | undefined
  /** Consecutive fast tool streak (combo). */
  private streak = 0
  private lastToolEndAt = 0
  private maxStreak = 0
  /** Subagent (agent/task) calls in the current turn. */
  private subagentCount = 0
  /**
   * Why the turn is stalled, when it is (retry / approval / compaction).
   *
   * A stall is state, not decoration: "waiting on the model" and "the model is
   * waiting on YOU" need different copy, so it outranks the phrase pools and
   * survives `phrases: false`.
   */
  private waitingReason: WaitingReason | undefined
  /** When the current stall began (seeds its copy; 0 with no stall). */
  private waitingReasonAt = 0
  /** Pending approval requests keyed by id (prevents premature clear on concurrent asks). */
  private pendingApprovalIds = new Set<string>()
  /** Pending approval asks that carried no request id. */
  private pendingAnonymousApprovals = 0
  /** Whether the active compaction was triggered by context overflow. */
  private compactionOverflow = false
  /** Timestamp of the last checkpoint-settled compaction (dedupes paired `compaction/end`). */
  private lastCompactionSettledAt = 0
  /** Streaming token estimate for the tps prefix. */
  private tokBuf = 0
  private tokWindowStart = 0
  /** Newest provider-advertised request-context capacity. */
  private contextWindow = 0
  /** Latest provider-reported prompt pressure (uncached input + cache buckets). */
  private contextTokens = 0
  /** Whole current todo list counts from the latest `todo/write`. */
  private todoDone = 0
  private todoTotal = 0
  /** Live background jobs keyed by job id. */
  private jobs = new Map<string, ActivityJob>()
  /** Direct child sessions announced by `subagent/catalog`, keyed by child id. */
  private subagents = new Map<string, ActivitySubagent>()
  /** Durable Agent Team members/tasks, keyed by id. */
  private teamMembers = new Map<string, ActivityTeamMember>()
  private teamTasks = new Map<string, ActivityTeamTask>()
  /** Current durable goal, absent before create and after clear. */
  private goal: ActivityGoal | undefined
  /** Whether plan mode is active. */
  private planActive = false
  /** Queued input counts, by inbox target. */
  private queueNextTurn = 0
  private queueNextStep = 0
  /**
   * Task timer. A task spans consecutive turns while queued next-turn input
   * remains: that is what a user interjection during a running turn produces.
   * A turn that ends with no queued input closes the task; the next turn is a
   * new task. Durable queue events make this work in a replayed projection too,
   * where `agent/status` is unavailable.
   */
  private taskStartedAt = 0
  private taskEndedAt = 0
  private taskClosed = false
  private taskTurnCount = 0
  private taskThinkingMs = 0
  private taskToolMs = 0
  private taskToolCount = 0
  private taskTokens = 0
  private taskSubagentCount = 0
  private taskMaxStreak = 0
  /** Cumulative active time across completed tasks in this session (drives `workRemindAt`). */
  private cumulativeActiveMs = 0

  /**
   * @param config - Behavioral knobs.
   * @param now - Wall-clock supplier (injectable for tests).
   * @param customActions - Exact-name custom action pools for {@link actionFor}.
   */
  constructor(
    private readonly config: TrackerConfig,
    private readonly now: () => number = Date.now,
    private readonly customActions?: Readonly<Record<string, readonly string[]>>,
  ) {}

  /** Agent transitioned to running/idle. */
  onAgentStatus(status: 'idle' | 'running', at: number = this.now()): void {
    if (status === 'idle') {
      // A live host can go idle with a canceled queue and no further durable
      // event; close the task at this point so its timer cannot run forever.
      if (this.taskStartedAt > 0 && !this.taskClosed
        && this.queueNextTurn + this.queueNextStep === 0) {
        this.closeTask(at)
      }
      // The turn end already moved us to the done phase; idle only clears the
      // lingering done card after its display window.
      if (this.phase !== 'done') this.phase = 'idle'
      return
    }
    if (this.phase === 'idle') {
      this.phase = 'waiting'
      this.phaseStartedAt = at
      this.waitingFirstToken = true
      this.firstTokenAt = 0
    }
  }

  /** The user interrupted the running turn: show a comeback quip next. */
  onInterrupted(at: number = this.now()): void {
    if (!this.config.phrases) return
    if ((this.config.features ?? {}).continuePhrases === false) return
    this.pendingPhrase = continuePhrase()
    this.pendingUntil = at + PENDING_MS
    this.pendingKind = { kind: 'interrupt' }
    this.pendingLang = langNow()
  }

  /**
   * The model was switched: quip for the new model id.
   *
   * Repeats are ignored. A `model/selection` event is logged whenever the host
   * validates a selection — including a re-selection of the current model and
   * every replay of the log — and re-announcing the same model would replace
   * whatever the line is saying with a stale quip.
   */
  onModelSwitch(modelId: string, at: number = this.now()): void {
    if (modelId === this.model) return
    this.model = modelId
    if (!this.config.phrases) return
    if ((this.config.features ?? {}).modelQuips === false) return
    const quip = modelQuip(modelId)
    if (quip !== null) {
      this.pendingPhrase = quip
      this.pendingUntil = at + PENDING_MS
      this.pendingKind = { kind: 'model', modelId }
      this.pendingLang = langNow()
    }
  }

  /** A context compaction finished (or overflowed): quip about it. */
  onCompact(kind: 'done' | 'overflow', at: number = this.now()): void {
    this.handleCompact(kind, false, at)
  }

  private handleCompact(kind: 'done' | 'overflow', fromEnd: boolean, at: number): void {
    const wasCompacting = this.waitingReason === 'compaction'
    const effectiveKind: 'done' | 'overflow' =
      kind === 'overflow' || this.compactionOverflow ? 'overflow' : 'done'
    this.compactionOverflow = false
    if (wasCompacting) this.clearWaitingReason()
    // Summarizing compactions emit `user/message (compact-checkpoint)` right
    // before `compaction/end`. Avoid re-rolling the quip on the trailing end
    // marker when the checkpoint just settled it.
    if (fromEnd && !wasCompacting && this.lastCompactionSettledAt > 0
      && at - this.lastCompactionSettledAt <= PENDING_MS) {
      return
    }
    if (!fromEnd) this.lastCompactionSettledAt = at
    // The old provider sample priced a surface that no longer exists; hide the
    // context badge until the next request reports a fresh usage sample.
    this.contextTokens = 0
    if (!this.config.phrases) return
    this.pendingPhrase = effectiveKind === 'overflow' ? overflowPhrase() : compactPhrase()
    this.pendingUntil = at + PENDING_MS
    this.pendingKind = { kind: 'compact', compactKind: effectiveKind }
    this.pendingLang = langNow()
  }

  /** Feed the session cwd's git branch (best-effort, host-resolved). */
  onGitBranch(branch: string | undefined): void {
    this.gitBranch = branch
  }

  /**
   * Consume one normalized activity event. This is the state machine's only
   * input: host payload shapes are normalized in `src/compat/*` first, so a
   * host-line drift never reaches this switch.
   */
  onEvent(event: ActivityEvent): void {
    switch (event.kind) {
      case 'turn-start': {
        const at = event.at
        const unclosedPriorTurn = this.turnStartedAt > 0 && this.phase !== 'idle' && this.phase !== 'done'
        if (unclosedPriorTurn) {
          if (this.queueNextTurn + this.queueNextStep > 0) {
            // An unclosed turn with queued input continues the same task: fold
            // its elapsed work before resetting per-turn counters.
            if (this.activeTools.size > 0) {
              for (const tool of this.activeTools.values()) {
                this.toolMs += Math.max(0, at - tool.startedAt)
              }
              this.activeTools.clear()
            } else if (this.phase === 'thinking' || this.phase === 'waiting') {
              this.thinkingMs += Math.max(0, at - this.thinkingStartedAt)
            }
            if (this.taskStartedAt === 0) {
              this.taskStartedAt = this.turnStartedAt
              this.taskTurnCount = 1
            }
            this.taskThinkingMs += this.thinkingMs
            this.taskToolMs += this.toolMs
            this.taskToolCount += this.toolCount
            this.taskTokens += this.turnTokens
            this.taskSubagentCount += this.subagentCount
            this.taskMaxStreak = Math.max(this.taskMaxStreak, this.maxStreak)
          } else if (this.taskStartedAt > 0 && !this.taskClosed) {
            // Crash / partial log with no queued interjection: close the
            // orphaned task using only already-measured work so a later turn
            // starts fresh instead of inheriting a multi-hour crash gap.
            const measuredMs = this.taskThinkingMs + this.taskToolMs + this.thinkingMs + this.toolMs
            this.taskClosed = true
            this.taskEndedAt = this.taskStartedAt + measuredMs
            this.cumulativeActiveMs += Math.max(0, measuredMs)
          }
        }
        // A turn begins either a new task or a continuation of the current one.
        // The durable queue is the boundary: input queued while a turn was
        // running keeps the task open across the turn break; a turn that ended
        // with an empty queue closed the task, so this start is a new task.
        if (this.taskStartedAt === 0 || this.taskClosed) {
          this.taskStartedAt = at
          this.taskEndedAt = 0
          this.taskClosed = false
          this.taskTurnCount = 1
          this.taskThinkingMs = 0
          this.taskToolMs = 0
          this.taskToolCount = 0
          this.taskTokens = 0
          this.taskSubagentCount = 0
          this.taskMaxStreak = 0
        } else {
          this.taskTurnCount += 1
        }
        this.turnStartedAt = at
        this.thinkingStartedAt = at
        this.thinkingMs = 0
        this.toolMs = 0
        this.toolCount = 0
        this.turnTokens = 0
        this.lastTurnFailed = false
        this.activeTools.clear()
        this.doneQueue = []
        this.waitingFirstToken = true
        this.firstTokenAt = 0
        this.narratedText = null
        this.lastChunkAt = 0
        this.recentStream = ''
        // Eggs are once-per-turn and derived from the turn's seed, so a fresh
        // turn only needs its phase counter cleared.
        this.thinkingPhases = 0
        this.firstToolStartedAt = 0
        // Per-turn stats reset; the pending quip (interrupt/model/compact)
        // survives across the turn boundary so it shows on the next think.
        this.streak = 0
        this.maxStreak = 0
        this.subagentCount = 0
        // dsh-tool-todo drops its list on every turn/start (the next todo/write
        // starts a new one), so the badge must not carry the last turn's counts.
        this.todoDone = 0
        this.todoTotal = 0
        this.clearWaitingReason()
        this.tokBuf = 0
        this.tokWindowStart = at
        this.setPhase('waiting', at)
        return
      }
      case 'step-start':
        // No phase change of its own: a step without streamed output stays
        // waiting until its first delta promotes it.
        return
      case 'stream-start':
        // A new attempt must not inherit the previous attempt's provisional
        // text: the narration buffer and the token estimate are attempt-scoped.
        // The phase is untouched — the first delta promotes waiting → thinking.
        this.recentStream = ''
        this.narratedText = null
        this.tokBuf = 0
        this.lastChunkAt = 0
        return
      case 'stream-delta': {
        const at = event.at
        this.lastChunkAt = at
        // Output is flowing again — whatever stalled the turn is over.
        this.clearWaitingReason()
        this.promoteFirstToken(at)
        // Streaming token estimate for the tps prefix (pi parity).
        this.tokBuf += estimateTokens(event.text)
        // Only VISIBLE output narrates (and only when `narrate !== false`).
        if (this.config.narrate === false || event.stream !== 'text') return
        this.recentStream = trimStreamBuffer(this.recentStream + event.text, STREAM_BUFFER_CHARS)
        const narration = extractNarration(this.recentStream)
        if (narration !== null) this.narratedText = narration
        return
      }
      case 'stream-reset': {
        // An abandoned attempt (or a partial settlement) must not leave its
        // provisional narration or token estimate behind for the next attempt.
        this.recentStream = ''
        this.narratedText = null
        this.tokBuf = 0
        this.lastChunkAt = 0
        this.waitingFirstToken = true
        this.firstTokenAt = 0
        if (this.activeTools.size === 0) this.setPhase('waiting', event.at)
        return
      }
      case 'assistant-settled': {
        const usage = event.usage
        if (usage !== undefined) {
          this.turnTokens += usage.inputTokens + usage.outputTokens
            + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0)
          // The provider-reported prompt size is the same anchor the token
          // meter uses: uncached input plus both cache buckets, output excluded.
          const promptTokens = usage.inputTokens + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0)
          if (promptTokens > 0) this.contextTokens = promptTokens
        }
        // A settled assistant message proves any retry backoff resolved.
        if (this.waitingReason === 'retry') this.clearWaitingReason()
        // A settled message proves tokens existed, so a fold (or replay) that
        // never saw the frames still leaves the waiting pool: the first token
        // really happened, just earlier than this event's timestamp.
        this.promoteFirstToken(event.at)
        // The settled text is where a projection (or a replayed log) recovers
        // the narration: frames are live-only, this event is durable.
        if (this.config.narrate !== false && event.text !== undefined) {
          const narration = extractNarration(event.text)
          if (narration !== null) {
            this.narratedText = narration
            this.lastChunkAt = event.at
          }
        }
        return
      }
      case 'tool-start': {
        const at = event.at
        if (this.waitingReason === 'retry') this.clearWaitingReason()
        if (this.phase === 'thinking' || this.phase === 'waiting') {
          this.thinkingMs += at - this.thinkingStartedAt
        }
        // The turn's first tool is where "thinking" turns into "doing": its
        // opening line is derived from this instant (see toolOpening).
        if (this.firstToolStartedAt === 0) this.firstToolStartedAt = at
        // Combo streak: consecutive tools within COMBO_GAP_MS count up.
        this.streak = (this.lastToolEndAt > 0 && at - this.lastToolEndAt <= COMBO_GAP_MS)
          ? this.streak + 1
          : 1
        if (this.streak > this.maxStreak) this.maxStreak = this.streak
        if (/^(?:subagent|agent|task)$/i.test(event.name)) this.subagentCount += 1
        const parsed = parseArguments(event.arguments)
        const actionLang = langNow()
        const action = this.config.phrases ? actionFor(event.name, this.customActions) : event.name
        const detail = detailFor(event.name, parsed, this.config.detailLimit)
        const active: ActiveTool = {
          callId: event.callId,
          name: event.name,
          action,
          actionLang,
          detail,
          isGit: isGitTool(event.name, parsed),
          startedAt: at,
          failed: false,
        }
        this.activeTools.set(event.callId, active)
        this.setPhase('tool', at)
        return
      }
      case 'tool-end': {
        const at = event.at
        const callId = event.callId
        const active = this.activeTools.get(callId)
        if (active === undefined) return
        active.failed = event.failed
        active.endedAt = at
        this.toolMs += at - active.startedAt
        this.toolCount += 1
        this.lastToolEndAt = at
        this.doneQueue.push({
          name: active.name,
          action: active.action,
          ...(active.actionLang === undefined ? {} : { actionLang: active.actionLang }),
          detail: active.detail,
          failed: active.failed,
          endedAt: at,
          // Kept so the settled line can show how long it took: on real
          // sessions the median tool is 87 ms, so the duration is most of what
          // there is to read.
          durationMs: Math.max(0, at - active.startedAt),
        })
        if (this.doneQueue.length > DONE_QUEUE_MAX) this.doneQueue.shift()
        this.activeTools.delete(callId)
        // An approval-parked tool resolved the moment it settled (when no other
        // concurrent approvals remain open).
        if (this.activeTools.size === 0) {
          if (this.waitingReason === 'approval') this.clearWaitingReason()
          // Back to thinking (or a trailing done card if the turn just closed).
          this.setPhase('thinking', at)
          this.thinkingStartedAt = at
        } else if (this.waitingReason === 'approval' && this.pendingApprovalCount() <= 1) {
          this.clearWaitingReason()
        }
        return
      }
      case 'context-window':
        if (Number.isFinite(event.window) && event.window > 0) this.contextWindow = event.window
        return
      case 'todo-write':
        this.todoDone = event.counts.done
        this.todoTotal = event.counts.total
        return
      case 'job-start':
        this.jobs.set(event.job.id, event.job)
        return
      case 'job-end':
        this.jobs.delete(event.jobId)
        return
      case 'subagent-catalog':
        this.subagents.set(event.subagent.id, event.subagent)
        return
      case 'subagent-end':
        this.subagents.delete(event.subagentId)
        this.teamMembers.delete(event.subagentId)
        return
      case 'team-member':
        if (
          event.member.phase === 'stopped'
          || event.member.phase === 'shutdown'
          || event.member.phase === 'removed'
          || event.member.phase === 'completed'
        ) {
          this.teamMembers.delete(event.member.id)
          this.subagents.delete(event.member.id)
        } else {
          this.teamMembers.set(event.member.id, event.member)
        }
        return
      case 'team-task':
        if (event.task.status === 'deleted') {
          this.teamTasks.delete(event.task.id)
        } else {
          this.teamTasks.set(event.task.id, event.task)
        }
        return
      case 'goal-change':
        this.goal = event.goal
        return
      case 'plan-mode':
        this.planActive = event.plan.active
        return
      case 'queue-change': {
        const current = event.target === 'next-turn' ? this.queueNextTurn : this.queueNextStep
        const next = Math.max(0, current + event.delta)
        if (event.target === 'next-turn') this.queueNextTurn = next
        else this.queueNextStep = next
        // A queued interjection may be canceled before it starts the next turn.
        // Once the visible turn is done and the queue is empty, close the task.
        if (this.phase === 'done' && this.queueNextTurn + this.queueNextStep === 0
          && this.taskStartedAt > 0 && !this.taskClosed) {
          this.closeTask(event.at)
        }
        return
      }
      case 'turn-end': {
        const at = event.at
        if (this.activeTools.size > 0) {
          // Tools still running at turn end: count their elapsed time as tool time.
          for (const tool of this.activeTools.values()) {
            this.toolMs += Math.max(0, at - tool.startedAt)
          }
          this.activeTools.clear()
        } else if (this.phase === 'thinking' || this.phase === 'waiting') {
          this.thinkingMs += Math.max(0, at - this.thinkingStartedAt)
        }
        // Aggregate this turn into the task summary. A turn is only a task
        // boundary when no queued input remains: that queue is precisely what
        // an interjection during the running turn produces.
        if (this.taskStartedAt === 0) {
          this.taskStartedAt = this.turnStartedAt || at
          this.taskTurnCount = 1
        }
        this.taskThinkingMs += this.thinkingMs
        this.taskToolMs += this.toolMs
        this.taskToolCount += this.toolCount
        this.taskTokens += this.turnTokens
        this.taskSubagentCount += this.subagentCount
        this.taskMaxStreak = Math.max(this.taskMaxStreak, this.maxStreak)
        // A cancelled/interrupted turn drops any leftover steering `next-step`
        // messages from that turn so the unified queue check can close cleanly.
        if (event.interrupted === true) this.queueNextStep = 0
        if (this.queueNextTurn + this.queueNextStep === 0) {
          this.closeTask(at)
        }
        // Draw the completion prefix ONCE so repeated renders of the done line
        // stay stable (a fresh random per render would make it flicker). Record
        // the language so a `/lang` flip while `done` re-derives cleanly.
        const lastTool = this.doneQueue.at(-1)
        const endedFailed = event.failed === true || lastTool?.failed === true
        this.lastTurnFailed = endedFailed
        this.donePrefixLang = langNow()
        if (this.config.phrases) {
          this.donePrefix = endedFailed
            ? ((this.config.features ?? {}).failPhrases !== false ? failPhrase() : t('done-prefix'))
            : donePhrase()
        } else {
          this.donePrefix = t('done-prefix')
        }
        if (event.interrupted === true) this.onInterrupted(at)
        this.clearWaitingReason()
        this.setPhase('done', at)
        return
      }
      case 'route-change':
        this.onModelSwitch(event.model, event.at)
        return
      case 'compaction':
        this.handleCompact(event.overflow === true ? 'overflow' : 'done', event.fromEnd === true, event.at)
        return
      case 'waiting-reason':
        if (event.reason === 'approval') {
          if (event.requestId !== undefined) this.pendingApprovalIds.add(event.requestId)
          else this.pendingAnonymousApprovals += 1
        }
        if (event.reason === 'compaction' && event.overflow === true) {
          this.compactionOverflow = true
        }
        this.waitingReason = event.reason
        this.waitingReasonAt = event.at
        return
      case 'waiting-cleared':
        if (event.reason === 'compaction') {
          this.compactionOverflow = false
          if (this.waitingReason === 'compaction') {
            if (this.pendingApprovalCount() > 0) {
              this.waitingReason = 'approval'
              this.waitingReasonAt = event.at
            } else {
              this.clearWaitingReason()
            }
          }
          return
        }
        if (event.requestId !== undefined) {
          this.pendingApprovalIds.delete(event.requestId)
        } else if (this.pendingAnonymousApprovals > 0) {
          this.pendingAnonymousApprovals -= 1
        } else if (this.pendingApprovalIds.size > 0) {
          const first = this.pendingApprovalIds.values().next().value
          if (first !== undefined) this.pendingApprovalIds.delete(first)
        }
        if (this.waitingReason !== 'approval' || this.pendingApprovalCount() === 0) {
          this.clearWaitingReason()
        }
        return
      case 'agent-status':
        this.onAgentStatus(event.status, event.at)
        return
      default:
        return
    }
  }

  /**
   * Feed one raw durable session event.
   * @deprecated Host-shape input kept for one release so an already-published
   * consumer that drives this tracker itself (dsh-TUI ≤ 0.11.x calls this
   * method) keeps working across the upgrade. New code normalizes through
   * `src/compat/*` and calls {@link onEvent}. The parameter type is inferred
   * from the compat function on purpose — this module must not import a DSH
   * type.
   * @param event - Raw durable session event.
   */
  onSessionEvent(event: Parameters<typeof feedSessionEvent>[1]): void {
    feedSessionEvent(this, event)
  }

  /** Render the current status snapshot at a wall-clock instant (optionally pinned to `lang`). */
  render(nowMs: number = this.now(), lang?: Lang): ActivityState {
    const run = (): ActivityState => {
      const state = this.renderBase(nowMs)
      return this.withHud({
        ...state,
        ...(this.taskStartedAt > 0 ? { taskStartedAt: this.taskStartedAt } : {}),
        taskElapsedMs: this.taskElapsedMs(nowMs),
      })
    }
    return lang === undefined ? run() : withLang(lang, run)
  }

  /** Phase-specific render, before the compact HUD suffix. */
  private renderBase(nowMs: number = this.now()): ActivityState {
    switch (this.phase) {
      case 'idle':
        return {
          phase: 'idle',
          line: '',
          toolCount: 0,
          turnElapsedMs: 0,
          phaseStartedAt: this.phaseStartedAt,
        }
      case 'done': {
        const summary = this.doneSummary(nowMs)
        const doneToolCount = this.taskStartedAt > 0 ? this.taskToolCount : this.toolCount
        return {
          phase: 'done',
          line: summary.line,
          toolCount: doneToolCount,
          turnElapsedMs: this.turnElapsedMs(nowMs),
          phaseStartedAt: this.phaseStartedAt,
          ...(summary.phrase === undefined ? {} : { phrase: summary.phrase }),
          ...(this.lastTurnFailed ? { failed: true } : {}),
        }
      }
      case 'tool': {
        const tool = this.primaryTool()
        if (tool === undefined) {
          return this.renderThinking(nowMs)
        }
        const action = this.toolActionLabel(tool.name, tool.action, tool.actionLang, tool.startedAt)
        const fragment = toolFragment({ action, detail: tool.detail })
        // Same granularity as the settled line: a fast tool's counter would
        // otherwise sit at `0s` for its whole (measured 87 ms median) life.
        const elapsed = durationLabel(Math.max(0, nowMs - tool.startedAt))
        const git = tool.isGit
          ? (this.gitBranch !== undefined ? ` · git ${this.gitBranch}` : ' · git')
          : ''
        const combo = (this.config.features ?? {}).combo !== false && this.streak >= COMBO_SHOW_AT
          ? ` · ${t('tool-streak', { count: this.streak })}`
          : ''
        // An approval-parked tool says so even in minimal mode: this is the one
        // state where the user, not the model, is the one being waited on.
        const approval = this.waitingReason === 'approval' ? ` · ${t('tool-waiting-approval')}` : ''
        const narration = this.freshNarration(nowMs)
        // The turn's first tool opens with a short "thought it through, getting
        // to work" line, prepended so the tool's own copy stays readable.
        const opening = this.toolOpening(nowMs)
        const prefix = opening === '' ? '' : `${opening} · `
        const line = narration === null
          ? `${prefix}${fragment} · ${elapsed}${git}${combo}${approval}`
          : `⏵ ${narration} · ${prefix}${fragment} · ${elapsed}${git}${combo}${approval}`
        return {
          phase: 'tool',
          line,
          label: action,
          detail: tool.detail,
          ...(narration === null ? (opening === '' ? {} : { phrase: opening }) : { phrase: narration }),
          toolCount: this.toolCount,
          turnElapsedMs: this.turnElapsedMs(nowMs),
          phaseStartedAt: this.phaseStartedAt,
          toolStartedAt: tool.startedAt,
          ...(this.waitingReason === undefined ? {} : { stalled: this.waitingReason }),
        }
      }
      case 'waiting':
      case 'thinking':
        return this.renderThinking(nowMs)
    }
  }

  /** Append the compact HUD suffix (context, jobs, todos, team, goal, plan). */
  private withHud(state: ActivityState): ActivityState {
    if (state.phase === 'idle' || state.line.length === 0 || this.config.hud === false) return state
    const suffix = this.hudSuffix(state.phase)
    return suffix.length === 0 ? state : { ...state, line: `${state.line} · ${suffix}` }
  }

  /** Whether one HUD signal is enabled for this composition. */
  private hudOn(feature: 'context' | 'todos' | 'jobs' | 'subagents' | 'team' | 'goal' | 'plan' | 'queue'): boolean {
    const explicit = (this.config.features ?? {})[feature]
    if (typeof explicit === 'boolean') return explicit
    // Context pressure is functional information, so it survives minimal mode;
    // the rest are decorative/verbose and yield to it.
    return feature === 'context' ? true : this.config.mode !== 'minimal'
  }

  /** Active Agent Team member count across historical `team/member` and 0.2.2+ continuable children. */
  private activeTeamCount(): number {
    const ids = new Set<string>()
    for (const member of this.teamMembers.values()) {
      if (member.phase === 'active') ids.add(member.id)
    }
    for (const sub of this.subagents.values()) {
      if (sub.mode === 'continuable') ids.add(sub.id)
    }
    return ids.size
  }

  /** Compose the compact HUD badges for one phase. */
  private hudSuffix(phase: ActivityPhase): string {
    const zh = langNow() === 'zh'
    const badges: string[] = []
    const teamActive = this.activeTeamCount()

    if (this.hudOn('context') && this.contextWindow > 0 && this.contextTokens > 0) {
      const percent = Math.min(999, Math.round((this.contextTokens / this.contextWindow) * 100))
      const warnAt = this.config.contextWarnAt ?? 80
      const dangerAt = this.config.contextDangerAt ?? 95
      const marker = dangerAt > 0 && percent >= dangerAt
        ? ' ⛔'
        : warnAt > 0 && percent >= warnAt ? ' ⚠' : ''
      badges.push(`ctx ${percent}%${marker}`)
    }
    if (this.hudOn('jobs') && this.jobs.size > 0) {
      badges.push(zh ? `${this.jobs.size} 任务` : `${this.jobs.size} job${this.jobs.size === 1 ? '' : 's'}`)
    }
    if (this.hudOn('todos') && this.todoTotal > 0) {
      badges.push(zh ? `${this.todoDone}/${this.todoTotal} 待办` : `${this.todoDone}/${this.todoTotal} todo`)
    }
    if (this.hudOn('team') && teamActive > 0) {
      badges.push(zh ? `${teamActive} 团队` : `${teamActive} team`)
    } else if (this.hudOn('subagents') && this.subagents.size > 0) {
      badges.push(zh ? `${this.subagents.size} 子代理` : `${this.subagents.size} sub`)
    }
    if (this.hudOn('team') && this.teamTasks.size > 0) {
      let done = 0
      let total = 0
      for (const task of this.teamTasks.values()) {
        if (task.status === 'deleted') continue
        total += 1
        if (task.status === 'completed') done += 1
      }
      if (total > 0) {
        badges.push(zh ? `${done}/${total} 团队任务` : `${done}/${total} team ${total === 1 ? 'task' : 'tasks'}`)
      }
    }
    if (this.hudOn('goal') && this.goal !== undefined && this.goal.phase !== 'complete') {
      const rounds = this.goal.maxRounds > 0 ? `${this.goal.rounds}/${this.goal.maxRounds}` : `${this.goal.rounds}`
      badges.push(zh ? `目标 ${rounds}` : `goal ${rounds}`)
    }
    if (this.hudOn('plan') && this.planActive) {
      badges.push(zh ? '计划' : 'plan')
    }
    if (this.hudOn('queue')) {
      const queued = this.queueNextTurn + this.queueNextStep
      if (queued > 0) badges.push(zh ? `+${queued} 排队` : `+${queued} queued`)
    }
    // The line is shared by TUI, WebUI, and GUI: keep the suffix scannable.
    return badges.slice(0, phase === 'done' ? 5 : 4).join(' · ')
  }

  /** Per-turn thinking/tooling split for stats consumers. */
  stats(): TurnStats {
    return {
      thinkingMs: this.thinkingMs,
      toolMs: this.toolMs,
      toolCount: this.toolCount,
    }
  }

  /**
   * Opaque, JSON-safe snapshot of this tracker's complete state.
   *
   * A persisted projection checkpoint has to resume folding **without**
   * replaying a session's whole log, so the state machine must be able to hand
   * its state out and take it back. The shape is not public API: pass the value
   * straight back to {@link ActivityTracker.restore}. {@link TRACKER_SNAPSHOT_VERSION}
   * is the compatibility handle between the two.
   * @returns every field the fold depends on, as JSON-safe values.
   */
  snapshot(): unknown {
    const data: TrackerSnapshotShape = {
      version: TRACKER_SNAPSHOT_VERSION,
      phase: this.phase,
      phaseStartedAt: this.phaseStartedAt,
      turnStartedAt: this.turnStartedAt,
      thinkingStartedAt: this.thinkingStartedAt,
      thinkingMs: this.thinkingMs,
      toolMs: this.toolMs,
      toolCount: this.toolCount,
      activeTools: [...this.activeTools.values()].map(tool => ({ ...tool })),
      doneQueue: this.doneQueue.map(tool => ({ ...tool })),
      thinkingPhases: this.thinkingPhases,
      firstToolStartedAt: this.firstToolStartedAt,
      waitingFirstToken: this.waitingFirstToken,
      firstTokenAt: this.firstTokenAt,
      narratedText: this.narratedText,
      lastChunkAt: this.lastChunkAt,
      recentStream: this.recentStream,
      turnTokens: this.turnTokens,
      donePrefix: this.donePrefix,
      donePrefixLang: this.donePrefixLang,
      lastTurnFailed: this.lastTurnFailed,
      pendingPhrase: this.pendingPhrase,
      pendingUntil: this.pendingUntil,
      pendingKind: this.pendingKind,
      pendingLang: this.pendingLang,
      gitBranch: this.gitBranch ?? null,
      model: this.model ?? null,
      streak: this.streak,
      lastToolEndAt: this.lastToolEndAt,
      maxStreak: this.maxStreak,
      subagentCount: this.subagentCount,
      waitingReason: this.waitingReason ?? null,
      waitingReasonAt: this.waitingReasonAt,
      pendingApprovalIds: [...this.pendingApprovalIds],
      pendingAnonymousApprovals: this.pendingAnonymousApprovals,
      compactionOverflow: this.compactionOverflow,
      lastCompactionSettledAt: this.lastCompactionSettledAt,
      tokBuf: this.tokBuf,
      tokWindowStart: this.tokWindowStart,
      contextWindow: this.contextWindow,
      contextTokens: this.contextTokens,
      todoDone: this.todoDone,
      todoTotal: this.todoTotal,
      jobs: [...this.jobs.values()].map(job => ({ ...job })),
      subagents: [...this.subagents.values()].map(sub => ({ ...sub })),
      teamMembers: [...this.teamMembers.values()].map(member => ({ ...member })),
      teamTasks: [...this.teamTasks.values()].map(task => ({ ...task })),
      goal: this.goal === undefined ? null : { ...this.goal },
      planActive: this.planActive,
      queueNextTurn: this.queueNextTurn,
      queueNextStep: this.queueNextStep,
      taskStartedAt: this.taskStartedAt,
      taskEndedAt: this.taskEndedAt,
      taskClosed: this.taskClosed,
      taskTurnCount: this.taskTurnCount,
      taskThinkingMs: this.taskThinkingMs,
      taskToolMs: this.taskToolMs,
      taskToolCount: this.taskToolCount,
      taskTokens: this.taskTokens,
      taskSubagentCount: this.taskSubagentCount,
      taskMaxStreak: this.taskMaxStreak,
      cumulativeActiveMs: this.cumulativeActiveMs,
    }
    return data
  }

  /**
   * Rebuild a tracker from {@link snapshot} output.
   *
   * The behavioral knobs are not part of the snapshot, so they are passed in
   * again; everything the fold accumulates is restored. Mutable entries are
   * cloned, so the restored tracker can never write back into the value the
   * caller still holds as a checkpoint.
   * @param config - Behavioral knobs.
   * @param now - Wall-clock supplier.
   * @param customActions - Custom action pools.
   * @param payload - A value previously returned by `snapshot()`.
   * @returns an equivalent tracker that can keep folding.
   * @throws when the payload is not a snapshot of {@link TRACKER_SNAPSHOT_VERSION}
   * — a caller holding a stale checkpoint must refold the log rather than render
   * a state it cannot interpret.
   */
  static restore(
    config: TrackerConfig,
    now: () => number = Date.now,
    customActions?: Readonly<Record<string, readonly string[]>>,
    payload?: unknown,
  ): ActivityTracker {
    const data = payload as TrackerSnapshotShape | undefined
    // The shape guards are deliberately cheap (phase + the two anchor clocks):
    // they catch the torn-write / hand-edited cache cases a version number
    // alone cannot, so a corrupt-but-current-version checkpoint fails HERE —
    // where the projection can catch it and refold — instead of mid-render.
    if (data === undefined || data === null || typeof data !== 'object'
      || data.version !== TRACKER_SNAPSHOT_VERSION
      || !isPhase(data.phase)
      || typeof data.phaseStartedAt !== 'number'
      || typeof data.turnStartedAt !== 'number') {
      throw new Error(
        `working-activity: unsupported tracker snapshot (expected version ${TRACKER_SNAPSHOT_VERSION})`,
      )
    }
    const tracker = new ActivityTracker(config, now, customActions)
    tracker.phase = data.phase
    tracker.phaseStartedAt = data.phaseStartedAt
    tracker.turnStartedAt = data.turnStartedAt
    tracker.thinkingStartedAt = data.thinkingStartedAt
    tracker.thinkingMs = data.thinkingMs
    tracker.toolMs = data.toolMs
    tracker.toolCount = data.toolCount
    tracker.activeTools = new Map(data.activeTools.map(tool => [tool.callId, { ...tool }]))
    tracker.doneQueue = data.doneQueue.map(tool => ({ ...tool }))
    tracker.thinkingPhases = data.thinkingPhases
    tracker.firstToolStartedAt = data.firstToolStartedAt
    tracker.waitingFirstToken = data.waitingFirstToken
    tracker.firstTokenAt = data.firstTokenAt
    tracker.narratedText = data.narratedText
    tracker.lastChunkAt = data.lastChunkAt
    tracker.recentStream = data.recentStream
    tracker.turnTokens = data.turnTokens
    tracker.donePrefix = data.donePrefix
    tracker.donePrefixLang = data.donePrefixLang ?? 'zh'
    tracker.lastTurnFailed = data.lastTurnFailed === true
    tracker.pendingPhrase = data.pendingPhrase
    tracker.pendingUntil = data.pendingUntil
    tracker.pendingKind = data.pendingKind ? { ...data.pendingKind } : null
    tracker.pendingLang = data.pendingLang ?? null
    tracker.gitBranch = data.gitBranch ?? undefined
    tracker.model = data.model ?? undefined
    tracker.streak = data.streak
    tracker.lastToolEndAt = data.lastToolEndAt
    tracker.maxStreak = data.maxStreak
    tracker.subagentCount = data.subagentCount
    tracker.waitingReason = data.waitingReason ?? undefined
    tracker.waitingReasonAt = data.waitingReasonAt
    tracker.pendingApprovalIds = new Set(data.pendingApprovalIds ?? [])
    tracker.pendingAnonymousApprovals = data.pendingAnonymousApprovals ?? 0
    tracker.compactionOverflow = data.compactionOverflow === true
    tracker.lastCompactionSettledAt = data.lastCompactionSettledAt ?? 0
    tracker.tokBuf = data.tokBuf
    tracker.tokWindowStart = data.tokWindowStart
    tracker.contextWindow = data.contextWindow ?? 0
    tracker.contextTokens = data.contextTokens ?? 0
    tracker.todoDone = data.todoDone ?? 0
    tracker.todoTotal = data.todoTotal ?? 0
    tracker.jobs = new Map((data.jobs ?? []).map(job => [job.id, { ...job }]))
    tracker.subagents = new Map((data.subagents ?? []).map(subagent => [subagent.id, { ...subagent }]))
    tracker.teamMembers = new Map((data.teamMembers ?? []).map(member => [member.id, { ...member }]))
    tracker.teamTasks = new Map((data.teamTasks ?? []).map(task => [task.id, { ...task }]))
    tracker.goal = data.goal ? { ...data.goal } : undefined
    tracker.planActive = data.planActive === true
    tracker.queueNextTurn = data.queueNextTurn ?? 0
    tracker.queueNextStep = data.queueNextStep ?? 0
    tracker.taskStartedAt = data.taskStartedAt ?? 0
    tracker.taskEndedAt = data.taskEndedAt ?? 0
    tracker.taskClosed = data.taskClosed === true
    tracker.taskTurnCount = data.taskTurnCount ?? 0
    tracker.taskThinkingMs = data.taskThinkingMs ?? 0
    tracker.taskToolMs = data.taskToolMs ?? 0
    tracker.taskToolCount = data.taskToolCount ?? 0
    tracker.taskTokens = data.taskTokens ?? 0
    tracker.taskSubagentCount = data.taskSubagentCount ?? 0
    tracker.taskMaxStreak = data.taskMaxStreak ?? 0
    tracker.cumulativeActiveMs = data.cumulativeActiveMs ?? 0
    return tracker
  }

  /**
   * The next instant at which {@link render} can produce a different line, or
   * `undefined` when the line stays exactly as it is until another event
   * arrives.
   *
   * A status line does not need a heartbeat: it needs to be redrawn when
   * something it displays moves. Those movements are all known here — the
   * elapsed second, the phrase rotation, a narration or tok/s window closing,
   * and the done card swapping its tool fragment for the summary — so a caller
   * can sleep exactly that long instead of polling. Idle and settled lines
   * return `undefined`: nothing about them changes on its own, so they need no
   * timer at all. Transitions on a longer horizon than the displayed second
   * (the work reminder, for one) need no candidate of their own: the elapsed
   * counter redraws long before them.
   *
   * The value is a lower bound on the next visible change, so waking at it can
   * only be early, never late.
   * @param nowMs - Wall-clock instant to measure from.
   * @returns the next wake instant in epoch milliseconds, or `undefined`.
   */
  nextWakeAt(nowMs: number = this.now()): number | undefined {
    switch (this.phase) {
      case 'idle':
        return undefined
      case 'done': {
        // Minimal mode (`phrases: false`) skips the temporary tool fragment and
        // renders the final summary immediately, so it needs no wake-up.
        if (!this.config.phrases) return undefined
        // The done line shows the last tool's fragment for a short window and
        // then the summary; after that it is static until the next turn.
        const last = this.doneQueue.at(-1)
        if (last === undefined) return undefined
        const swapAt = last.endedAt + DONE_FRAGMENT_MS
        return nowMs < swapAt ? swapAt : undefined
      }
      case 'tool': {
        const tool = this.primaryTool()
        // `render` falls back to the thinking line when no tool is tracked.
        if (tool === undefined) {
          return this.liveWakeAt(nowMs, this.taskStartedAt || this.turnStartedAt)
        }
        const openingWakeAt = this.config.phrases && this.firstToolStartedAt > 0
          && nowMs < this.firstToolStartedAt + TOOL_OPENING_MS
          ? this.firstToolStartedAt + TOOL_OPENING_MS
          : undefined
        return minWake(
          secondBoundary(tool.startedAt, nowMs),
          openingWakeAt,
          this.narrationWakeAt(nowMs),
          this.tpsWakeAt(nowMs),
        )
      }
      case 'waiting':
      case 'thinking':
        return this.liveWakeAt(nowMs, this.taskStartedAt || this.turnStartedAt)
    }
  }

  /**
   * Wake instant for a live phase that displays the task/turn elapsed second:
   * the next whole second, whichever of the other displayed windows closes
   * first (settled tool linger, narration, tok/s), and phrase rotation / quip
   * expiry.
   * @param nowMs - Wall-clock instant to measure from.
   * @param elapsedFrom - Instant the displayed second counter counts from (0 if no turn yet).
   */
  private liveWakeAt(nowMs: number, elapsedFrom: number): number | undefined {
    return minWake(
      elapsedFrom > 0 ? secondBoundary(elapsedFrom, nowMs) : undefined,
      this.settledToolWakeAt(nowMs),
      this.rotationWakeAt(nowMs),
      this.narrationWakeAt(nowMs),
      this.tpsWakeAt(nowMs),
    )
  }

  /** When the lingering settled-tool line expires, if one is currently shown. */
  private settledToolWakeAt(nowMs: number): number | undefined {
    const last = this.doneQueue.at(-1)
    if (last === undefined) return undefined
    const endAt = last.endedAt + TOOL_LINGER_MS
    return nowMs >= last.endedAt && nowMs < endAt ? endAt : undefined
  }

  /** When the displayed phrase is replaced: a rotation, or a quip expiring. */
  private rotationWakeAt(nowMs: number): number | undefined {
    if (!this.config.phrases) return undefined
    // An expired quip is no longer displayed (see pendingPhraseAt), so the
    // wake falls through to the pool rotation — returning its past expiry
    // would arm a zero-delay timer that re-arms forever.
    if (this.pendingPhrase !== null && nowMs < this.pendingUntil) return this.pendingUntil
    // The next window boundary of the phase's own pool. Derived rather than
    // remembered: a read must never be what advances the copy (see phraseForSlot).
    const rotateMs = this.rarePool() ? RARE_ROTATE_MS : PHRASE_ROTATE_MS
    return this.phraseAnchorAt() + (this.phraseSlot(nowMs, rotateMs) + 1) * rotateMs
  }

  /** When the currently displayed narration expires, if one is displayed. */
  private narrationWakeAt(nowMs: number): number | undefined {
    if (this.freshNarration(nowMs) === null) return undefined
    return this.lastChunkAt + NARRATE_GRACE_MS
  }

  /** When the displayed tok/s estimate ages out, if one is displayed. */
  private tpsWakeAt(nowMs: number): number | undefined {
    if (this.config.showTokPerSec !== true || this.tokBuf <= 0) return undefined
    if (this.tpsPrefix(nowMs) === '') return undefined
    return this.lastChunkAt + TPS_WINDOW_MS
  }

  private renderThinking(nowMs: number): ActivityState {
    const hasTurn = this.taskStartedAt > 0 || this.turnStartedAt > 0
    const elapsedSuffix = hasTurn
      ? ` · ${t('line-elapsed', { elapsed: fmtDuration(this.taskElapsedMs(nowMs)) })}`
      : ''
    const stalledField = this.waitingReason === undefined ? {} : { stalled: this.waitingReason }
    // A tool that just settled keeps its own copy on screen for a beat. Measured
    // on real sessions: the median tool lasts 87 ms and 73% last under 500 ms, so
    // without this the tool line is a single frame nobody can read. It outranks
    // the narration for its window — the narration is usually the same `⏵` line
    // from before the tool, while this one is the news.
    const settled = this.settledToolLine(nowMs)
    if (settled !== null) return settled
    const narration = this.freshNarration(nowMs)
    if (narration !== null) {
      return {
        phase: this.phase,
        line: `⏵ ${narration}${elapsedSuffix}`,
        phrase: narration,
        toolCount: this.toolCount,
        turnElapsedMs: this.turnElapsedMs(nowMs),
        phaseStartedAt: this.phaseStartedAt,
        ...stalledField,
      }
    }
    // A stall outranks the copy pools (and survives minimal mode): the pool
    // says "still queuing", which reads as model latency — a retry or a parked
    // approval is a different fact the user cannot act on unless it is said.
    const stall = this.stallPhrase()
    if (stall !== null) {
      return {
        phase: this.phase,
        line: `${stall}${elapsedSuffix}`,
        phrase: stall,
        toolCount: this.toolCount,
        turnElapsedMs: this.turnElapsedMs(nowMs),
        phaseStartedAt: this.phaseStartedAt,
        ...stalledField,
      }
    }
    if (this.config.phrases) {
      const pending = this.pendingPhraseAt(nowMs)
      // Waiting (pre-first-token) draws from the waiting pool; thinking draws
      // the egg-aware lively pool (holiday / rare / weekend / night). The pool
      // follows the CURRENT phase and the window follows the phase's own start,
      // so neither the copy nor the cadence depends on how often this is read.
      const rotateMs = this.rarePool() ? RARE_ROTATE_MS : PHRASE_ROTATE_MS
      const phrase = pending ?? this.phraseForSlot(this.phraseSlot(nowMs, rotateMs), rotateMs, nowMs)
      // The indicator animation (whale etc.) already signals activity, so the
      // pi DOT_FRAMES ellipsis breathing is dropped for the DSH line.
      const tps = this.tpsPrefix(nowMs)
      return {
        phase: this.phase,
        line: `${tps}${phrase}${elapsedSuffix}`,
        phrase,
        toolCount: this.toolCount,
        turnElapsedMs: this.turnElapsedMs(nowMs),
        phaseStartedAt: this.phaseStartedAt,
        ...stalledField,
      }
    }
    const label = this.phase === 'waiting' ? t('waiting-label') : t('thinking-label')
    return {
      phase: this.phase,
      line: `${label}${elapsedSuffix}`,
      label,
      toolCount: this.toolCount,
      turnElapsedMs: this.turnElapsedMs(nowMs),
      phaseStartedAt: this.phaseStartedAt,
      ...stalledField,
    }
  }

  /**
   * The live facts a projection cannot fold, when any.
   *
   * A projection folds DURABLE events only, but three things the line displays
   * are born on live stream frames: the `⏵` narration, **that the first token
   * already arrived**, and the live token-rate window (`tokBuf`/`tokWindowStart`).
   * A live host hands them over per read (see `ActivityProjectionOptions.live`).
   */
  liveState(): {
    readonly narration?: string
    readonly lastChunkAt?: number
    readonly firstTokenAt?: number
    readonly tokBuf?: number
    readonly tokWindowStart?: number
  } {
    const overlay: {
      narration?: string
      lastChunkAt?: number
      firstTokenAt?: number
      tokBuf?: number
      tokWindowStart?: number
    } = {}
    if (this.narratedText !== null) {
      overlay.narration = this.narratedText
      overlay.lastChunkAt = this.lastChunkAt
    }
    if (this.firstTokenAt > 0) {
      overlay.firstTokenAt = this.firstTokenAt
      if (overlay.lastChunkAt === undefined && this.lastChunkAt > 0) {
        overlay.lastChunkAt = this.lastChunkAt
      }
    }
    if (this.tokBuf > 0) {
      overlay.tokBuf = this.tokBuf
      overlay.tokWindowStart = this.tokWindowStart
      if (overlay.lastChunkAt === undefined && this.lastChunkAt > 0) {
        overlay.lastChunkAt = this.lastChunkAt
      }
    }
    return Object.keys(overlay).length > 0 ? overlay : {}
  }

  /**
   * The live narration this tracker is currently showing, if any.
   *
   * Narrow view of {@link liveState} for callers that only narrate.
   */
  liveNarration(): { readonly narration: string; readonly lastChunkAt: number } | undefined {
    if (this.narratedText === null) return undefined
    return { narration: this.narratedText, lastChunkAt: this.lastChunkAt }
  }

  /**
   * Apply the live host's facts to a (restored) projected copy.
   *
   * The state itself never changes — the overlay paints a throwaway render:
   * the narration when the host has one, the first-token promotion (clearing
   * any prior stall that predates the live output), and live token-rate counters.
   * @param live - What the live host knows (any subset).
   */
  applyLiveState(live: {
    narration?: string
    lastChunkAt?: number
    firstTokenAt?: number
    tokBuf?: number
    tokWindowStart?: number
  }): void {
    if (this.config.narrate !== false && live.narration !== undefined && live.lastChunkAt !== undefined) {
      this.narratedText = live.narration
      this.lastChunkAt = live.lastChunkAt
    } else if (live.lastChunkAt !== undefined && live.lastChunkAt > this.lastChunkAt) {
      this.lastChunkAt = live.lastChunkAt
    }
    if (live.firstTokenAt !== undefined) {
      const liveTokenAt = Math.max(live.firstTokenAt, live.lastChunkAt ?? 0)
      if (this.waitingReason !== undefined && liveTokenAt >= this.waitingReasonAt) {
        this.clearWaitingReason()
      }
      this.promoteFirstToken(live.firstTokenAt)
    }
    if (live.tokBuf !== undefined && live.tokBuf > 0) {
      this.tokBuf = live.tokBuf
      if (live.tokWindowStart !== undefined) this.tokWindowStart = live.tokWindowStart
    }
  }

  /**
   * Show `narration` as if it had just streamed in.
   *
   * Used by the live overlay: the projected state carries no frames, so the
   * host paints the freshest narration it has over the folded value.
   */
  applyLiveNarration(narration: string, at: number): void {
    this.applyLiveState({ narration, lastChunkAt: at })
  }

  /**
   * The first streamed token arrived at `at` — leave the waiting pool.
   *
   * Idempotent (a second call does nothing), and a delta that arrives while a
   * tool runs must not steal the phase: models may stream text after a tool
   * call inside the same attempt, and the tool is what the user is actually
   * waiting on — the tool result hands the phase back to thinking on its own.
   */
  private promoteFirstToken(at: number): void {
    if (!this.waitingFirstToken) return
    this.waitingFirstToken = false
    this.firstTokenAt = at
    if (this.activeTools.size === 0) {
      this.setPhase('thinking', at)
      this.thinkingStartedAt = at
    }
  }

  /**
   * The "thought it through, getting to work" line for the turn's first tool.
   *
   * Shown as a prefix for a short window after that tool starts, then gone: it
   * marks the thinking→doing boundary once per turn, and being derived (like
   * every other phrase) it neither rotates nor repeats within the window.
   * @param nowMs - Wall-clock instant to test.
   * @returns the opening copy, or '' when the window is closed.
   */
  private toolOpening(nowMs: number): string {
    if (!this.config.phrases) return ''
    if (this.firstToolStartedAt === 0) return ''
    if (nowMs - this.firstToolStartedAt >= TOOL_OPENING_MS) return ''
    return toolOpeningPhrase({ seed: this.turnStartedAt, slot: 0 })
  }

  /**
   * Resolve a tool's display verb in the active language without mutating state.
   * If `/lang` flipped mid-tool or while lingering, re-derive deterministically
   * from the tool name and timestamp so no stale-language copy sticks around.
   */
  private toolActionLabel(name: string, action: string, actionLang: Lang | undefined, seed: number): string {
    if (!this.config.phrases) return name
    if (actionLang === undefined || actionLang === langNow()) return action
    return actionFor(name, this.customActions, { seed, slot: 0 })
  }

  /** Resolve the done prefix in the active language (pure re-derivation on `/lang` flip). */
  private currentDonePrefix(): string {
    if (!this.config.phrases) return t('done-prefix')
    if (langNow() === this.donePrefixLang) return this.donePrefix
    const slot: PhraseSlot = { seed: this.turnStartedAt + this.phaseStartedAt, slot: 0 }
    if (this.lastTurnFailed) {
      return (this.config.features ?? {}).failPhrases !== false ? failPhrase(slot) : t('done-prefix')
    }
    return donePhrase(slot)
  }

  /**
   * The just-finished tool, while its copy is still worth reading.
   *
   * Derived from the last settled tool's end time, so it neither lingers past
   * its window nor depends on how often the line is read. `✓` / `✗` marks it as
   * settled, so it cannot be mistaken for the running-tool line. Survives
   * `phrases: false` (minimal mode) since tool outcome is functional state.
   * @param nowMs - Wall-clock instant to test.
   * @returns the settled-tool state, or null when the window is closed.
   */
  private settledToolLine(nowMs: number): ActivityState | null {
    const last = this.doneQueue.at(-1)
    if (last === undefined) return null
    const age = nowMs - last.endedAt
    if (age < 0 || age >= TOOL_LINGER_MS) return null
    const action = this.toolActionLabel(last.name, last.action, last.actionLang, last.endedAt)
    const fragment = toolFragment({ action, detail: last.detail })
    const mark = last.failed ? '✗' : '✓'
    return {
      phase: this.phase,
      line: `${mark} ${fragment} · ${durationLabel(last.durationMs)}`,
      label: action,
      detail: last.detail,
      phrase: action,
      toolCount: this.toolCount,
      turnElapsedMs: this.turnElapsedMs(nowMs),
      phaseStartedAt: this.phaseStartedAt,
      ...(last.failed ? { failed: true } : {}),
      ...(this.waitingReason === undefined ? {} : { stalled: this.waitingReason }),
    }
  }

  /**
   * The pending one-off quip (interrupt / model / compact), while fresh.
   *
   * A pure read: an expired quip is simply not returned (the field is
   * overwritten by the next one), and the work reminder has its own derived
   * window — the old version wrote here (`pendingPhrase = null`,
   * `reminded = true`), which a projection's throwaway restore discarded, so
   * the reminder re-fired on EVERY read and pinned the line for the rest of
   * the turn.
   */
  private pendingPhraseAt(nowMs: number): string | null {
    if (this.pendingPhrase !== null && nowMs < this.pendingUntil) {
      if (this.pendingLang === null || this.pendingLang === langNow() || this.pendingKind === null) {
        return this.pendingPhrase
      }
      const slot: PhraseSlot = { seed: this.pendingUntil, slot: 0 }
      switch (this.pendingKind.kind) {
        case 'interrupt':
          return continuePhrase(slot)
        case 'model':
          return modelQuip(this.pendingKind.modelId, slot) ?? this.pendingPhrase
        case 'compact':
          return this.pendingKind.compactKind === 'overflow'
            ? overflowPhrase(slot)
            : compactPhrase(slot)
      }
    }
    return this.workReminderAt(nowMs)
  }

  /**
   * The work reminder, purely derived from cumulative session/task active time.
   *
   * Shown for {@link PENDING_MS} of wall time each time another `workRemindAt`
   * hours of active work accumulate (`hours % workRemindAt` is the distance
   * into the current bucket). Uses cumulative active time across turns and
   * tasks so short multi-turn sessions still trigger the reminder accurately.
   */
  private workReminderAt(nowMs: number): string | null {
    const remindAt = this.config.workRemindAt ?? 0
    if (remindAt <= 0) return null
    const activeMs = this.cumulativeActiveMs + (this.taskClosed ? 0 : this.taskElapsedMs(nowMs))
    const hours = activeMs / 3_600_000
    if (hours < remindAt) return null
    const intoBucketMs = (hours % remindAt) * 3_600_000
    if (intoBucketMs >= PENDING_MS) return null
    return t('work-remind', { hours: Math.floor(hours) })
  }

  /** Estimated tokens/s while the stream is fresh (pi parity, opt-in). */
  private tpsPrefix(nowMs: number): string {
    if (!this.config.showTokPerSec || this.tokBuf <= 0) return ''
    if (nowMs - this.lastChunkAt >= TPS_WINDOW_MS) return ''
    const windowSec = Math.max(1, (nowMs - this.tokWindowStart) / 1000)
    const tps = Math.round(this.tokBuf / windowSec)
    return tps > 0 ? `~${tps} tok/s · ` : ''
  }

  private doneSummary(nowMs: number): { line: string; phrase?: string } {
    // Task-level totals: a task can span several turns when the user
    // interjects while the agent is still working.
    const thinkingMs = this.taskStartedAt > 0 ? this.taskThinkingMs : this.thinkingMs
    const toolMs = this.taskStartedAt > 0 ? this.taskToolMs : this.toolMs
    const toolCount = this.taskStartedAt > 0 ? this.taskToolCount : this.toolCount
    const taskTokensTotal = this.taskStartedAt > 0 ? this.taskTokens : this.turnTokens
    const tokens = taskTokensTotal > 0 ? ` · 🔥 ${fmtTokens(taskTokensTotal)}` : ''
    const subCount = this.taskStartedAt > 0 ? this.taskSubagentCount : this.subagentCount
    const sub = subCount > 0 ? ` · ${t('subagent-count', { count: subCount })}` : ''
    const streak = this.taskStartedAt > 0 ? this.taskMaxStreak : this.maxStreak
    const combo = (this.config.features ?? {}).combo !== false && streak >= COMBO_SHOW_AT
      ? ` · ${t('tool-streak', { count: streak })}`
      : ''
    const total = this.taskStartedAt > 0
      ? ` · ${t('line-elapsed', { elapsed: fmtDuration(this.taskElapsedMs(nowMs)) })}`
      : ''
    const tools = t(toolCount === 1 ? 'tool-count-one' : 'tool-count-many', { count: toolCount })
    // Sub-second splits read in milliseconds for the same reason a settled
    // tool does: a quick turn would otherwise summarize as 想0s 干0s.
    const summary = t('done-summary', {
      tools,
      thinking: durationLabel(thinkingMs),
      tooling: durationLabel(toolMs),
    })
    if (!this.config.phrases) {
      return { line: `${t('done-prefix')} · ${summary}${total}${sub}${combo}${tokens}` }
    }
    const prefix = this.currentDonePrefix()
    const last = this.doneQueue.at(-1)
    if (last !== undefined && nowMs - last.endedAt < DONE_FRAGMENT_MS) {
      const action = this.toolActionLabel(last.name, last.action, last.actionLang, last.endedAt)
      const fragment = toolFragment({ action, detail: last.detail })
      return { line: `${prefix} · ${fragment} · ${tools}${total}${sub}${combo}${tokens}`, phrase: prefix }
    }
    return { line: `${prefix} · ${summary}${total}${sub}${combo}${tokens}`, phrase: prefix }
  }

  /** The fresh self-narration line, or null once the stream has been quiet. */
  private freshNarration(nowMs: number): string | null {
    if (this.narratedText === null) return null
    if (nowMs - this.lastChunkAt >= NARRATE_GRACE_MS) return null
    return this.narratedText
  }

  private primaryTool(): ActiveTool | undefined {
    let primary: ActiveTool | undefined
    for (const tool of this.activeTools.values()) {
      if (primary === undefined || tool.startedAt < primary.startedAt) primary = tool
    }
    return primary
  }

  private turnElapsedMs(nowMs: number): number {
    return this.turnStartedAt === 0 ? 0 : Math.max(0, nowMs - this.turnStartedAt)
  }

  /** Elapsed time of the whole task, frozen at the turn that closed it. */
  private taskElapsedMs(nowMs: number): number {
    if (this.taskStartedAt === 0) return 0
    const end = this.taskClosed && this.taskEndedAt > 0 ? this.taskEndedAt : nowMs
    return Math.max(0, end - this.taskStartedAt)
  }

  /** Close the current task once and fold its duration into cumulative active work. */
  private closeTask(at: number): void {
    if (this.taskStartedAt === 0 || this.taskClosed) return
    this.taskClosed = true
    this.taskEndedAt = at
    this.cumulativeActiveMs += Math.max(0, at - this.taskStartedAt)
  }

  /** Number of outstanding approval requests (keyed + anonymous). */
  private pendingApprovalCount(): number {
    return this.pendingApprovalIds.size + this.pendingAnonymousApprovals
  }

  /** Drop the current stall and any pending approval counters. */
  private clearWaitingReason(): void {
    this.waitingReason = undefined
    this.waitingReasonAt = 0
    this.pendingApprovalIds.clear()
    this.pendingAnonymousApprovals = 0
    this.compactionOverflow = false
  }

  /**
   * Copy for the current stall, or null when the turn is not stalled.
   *
   * Deterministic per stall — seeded by the turn and the stall's start, so
   * every read of one stall shows the same line (a per-read re-roll is the
   * flicker bug the slot scheme exists to prevent).
   */
  private stallPhrase(): string | null {
    if (this.waitingReason === undefined) return null
    return waitingReasonPhrase(this.waitingReason, {
      seed: this.turnStartedAt + this.waitingReasonAt,
      slot: 0,
    })
  }

  /**
   * How the current line is derived — the debug trace behind the optional
   * `debugLog`, so "why did it say THAT" is answerable from a file instead of
   * from memory.
   * @param nowMs - Wall-clock instant to describe.
   * @returns the derivation inputs of the current render.
   */
  describe(nowMs: number = this.now()): Record<string, unknown> {
    const rotateMs = this.rarePool() ? RARE_ROTATE_MS : PHRASE_ROTATE_MS
    return {
      phase: this.phase,
      phraseSlot: this.phraseSlot(nowMs, rotateMs),
      rotateMs,
      rarePool: this.rarePool(),
      thinkingPhases: this.thinkingPhases,
      waitingReason: this.waitingReason ?? null,
      pendingPhrase: this.pendingPhrase ?? null,
      narration: this.narratedText ?? null,
      toolCount: this.toolCount,
      turnElapsedMs: this.turnElapsedMs(nowMs),
      contextWindow: this.contextWindow,
      contextTokens: this.contextTokens,
      todoDone: this.todoDone,
      todoTotal: this.todoTotal,
      jobs: this.jobs.size,
      subagents: this.subagents.size,
      teamActive: this.activeTeamCount(),
      teamTasks: this.teamTasks.size,
      goal: this.goal ?? null,
      planActive: this.planActive,
      queued: this.queueNextTurn + this.queueNextStep,
    }
  }

  private setPhase(phase: ActivityPhase, atMs: number): void {
    // A phase change switches copy pools at once — the phrase is derived from
    // the CURRENT phase, so nothing from the previous phase can linger.
    if (phase === 'thinking' && this.phase !== 'thinking') this.thinkingPhases += 1
    this.phase = phase
    this.phaseStartedAt = atMs
  }

  /**
   * The instant the current phrase's rotation window starts from.
   *
   * The phase's own start, so entering a phase immediately shows that phase's
   * copy; a phase still needs a turn to belong to, hence the fallback.
   */
  private phraseAnchorAt(): number {
    return this.phaseStartedAt > 0 ? this.phaseStartedAt : this.turnStartedAt
  }

  /** The rotation window index of the current phase at `nowMs`. */
  private phraseSlot(nowMs: number, rotateMs: number): number {
    return Math.max(0, Math.floor((nowMs - this.phraseAnchorAt()) / rotateMs))
  }

  /**
   * Whether this phase draws from the rare pool.
   *
   * Once per turn, in the turn's FIRST thinking phase, decided by the seed — a
   * per-read dice roll would pop an egg in and out of the line (the egg's own
   * display window then lasts for the whole phase).
   */
  private rarePool(): boolean {
    const features = this.config.features ?? {}
    if (features.rareEggs === false) return false
    if (this.phase !== 'thinking' || this.thinkingPhases !== 1) return false
    return mixSlot(this.turnStartedAt, 0x5EED) % Math.round(1 / RARE_CHANCE) === 0
  }

  /**
   * The phrase for one rotation window — a PURE function of the state and `nowMs`.
   *
   * This used to be stateful (`previousPhrase` + `phraseChangedAt` mutated on
   * render). That works for a long-lived in-process tracker, but a projected
   * value is read far more often than it is written: the read renders a
   * throwaway copy, so every read rolled a new phrase (measured: three different
   * phrases in three consecutive 500 ms reads) and a phase change could carry the
   * previous phase's pool in. Deriving from (phase, phase start, seed, slot)
   * makes a read idempotent and keeps the pools apart by construction.
   */
  private phraseForSlot(slot: number, rotateMs: number, nowMs: number): string {
    const at: PhraseSlot = { seed: this.turnStartedAt, slot }
    const features = this.config.features ?? {}
    // The RENDER instant, not the tracker's clock supplier: one render, one
    // time source. Night/holiday copy used to read `this.now()` while the
    // elapsed read `nowMs`, so rendering "as of" another instant (a test, a
    // historical value) picked copy from a different moment than it displayed.
    const now = new Date(nowMs)
    if (this.phase === 'waiting') return waitingPhrase(undefined, at)
    // Eggs belong to the turn's first thinking window — the waiting phase is
    // usually over before a window elapses, so a greeting shown there would
    // flash by. Order matches the pi extension: holiday → rare → weekend, and
    // "first thinking phase, first window" is what makes them once per turn.
    if (this.thinkingPhases === 1 && slot === 0) {
      if (features.holidays !== false) {
        const holiday = holidayPhrase(now, at)
        if (holiday !== null) return holiday
      }
      if (this.rarePool()) return rarePhrase(undefined, at)
      if (features.weekend !== false && isWeekend(now)) return weekendPhrase(undefined, at)
    }
    if (this.rarePool()) return rarePhrase(undefined, at)
    // The long-thinking tiers are chosen at the WINDOW's start, not at the
    // instant of the read: a tier boundary crossed mid-window would otherwise
    // swap the copy seconds into a window the reader is still on.
    const windowStart = this.phraseAnchorAt() + slot * rotateMs
    const thinkingAtWindowStart = Math.max(0, windowStart - this.thinkingStartedAt)
    return thinkingPhrase(
      this.thinkingStartedAt === 0 ? this.thinkingMs : thinkingAtWindowStart,
      undefined,
      features.nightPhrases !== false && isNight(now.getHours()),
      this.config.customPhrases,
      at,
    )
  }
}

/** Earliest of the candidate wake instants, ignoring the absent ones. */
function minWake(...candidates: readonly (number | undefined)[]): number | undefined {
  let earliest: number | undefined
  for (const candidate of candidates) {
    if (candidate === undefined) continue
    if (earliest === undefined || candidate < earliest) earliest = candidate
  }
  return earliest
}

/**
 * The next whole second after `nowMs`, counted from `from`. The line renders
 * elapsed time with second resolution, so this is the finest cadence a live
 * phase can actually show.
 * @param from - Instant the displayed counter counts from.
 * @param nowMs - Current instant.
 */
function secondBoundary(from: number, nowMs: number): number {
  const elapsed = Math.max(0, nowMs - from)
  return from + (Math.floor(elapsed / 1000) + 1) * 1000
}

/**
 * How long one phrase stays on screen.
 *
 * This is the pi extension's cadence, unchanged: the copy was never rotating
 * too fast — it was being re-rolled on every read (see phraseForSlot), which is
 * what read as flicker. With the read made pure, one phrase per window is
 * exactly what a reader sees, and 4 s is the pace that felt right.
 */
const PHRASE_ROTATE_MS = 4000
/** Rare easter-egg phrases linger longer, since they are a one-off per turn. */
const RARE_ROTATE_MS = 7500
/** One-off quips (interrupt / model / compact) display window. */
const PENDING_MS = 6000
/** How long the thinking→doing opening line rides the turn's first tool. */
const TOOL_OPENING_MS = 2500
/**
 * How long a settled tool keeps its own line before the copy returns to phrases.
 *
 * Real-session measurement: median tool 87 ms, 73% under 500 ms — shorter than a
 * single client re-read, so without a linger the tool line is unreadable.
 */
const TOOL_LINGER_MS = 2500
/** Tools closer than this count as one combo streak. */
const COMBO_GAP_MS = 10_000
/** Streak at which the combo badge shows. */
const COMBO_SHOW_AT = 2
/** The tps estimate stays fresh this long after the last chunk. */
const TPS_WINDOW_MS = 3500
/** Cap on replayed done cards; older entries drop. */
const DONE_QUEUE_MAX = 6
/** Show the last tool's fragment in the done line for this long after it ends. */
const DONE_FRAGMENT_MS = 3000
/** Rolling stream buffer size for `⏵` narration extraction. */
const STREAM_BUFFER_CHARS = 300
/** A narration stays visible this long after the stream went quiet. */
const NARRATE_GRACE_MS = 5000

/** Narration budget in display columns: 40 CJK chars ≈ 12 English words. */
const NARRATION_MAX_COLUMNS = 80

/** Whether a code point occupies zero display columns (combining marks, variation selectors, ZWJ). */
function isZeroWidth(cp: number): boolean {
  return (
    (cp >= 0x0300 && cp <= 0x036f) || // Combining Diacritical Marks
    (cp >= 0x1ab0 && cp <= 0x1aff) ||
    (cp >= 0x1dc0 && cp <= 0x1dff) ||
    (cp >= 0x200b && cp <= 0x200d) || // ZWSP, ZWNJ, ZWJ
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) || // Variation Selectors (\uFE0E, \uFE0F)
    (cp >= 0xfe20 && cp <= 0xfe2f) ||
    cp === 0xfeff ||
    (cp >= 0xe0100 && cp <= 0xe01ef)
  )
}

/** A CJK/full-width/emoji-symbol code point renders 2 terminal columns; the rest render 1. */
function isWide(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) || // Hangul Jamo
    (cp >= 0x231a && cp <= 0x231b) || // Watch / Hourglass
    (cp >= 0x23e9 && cp <= 0x23f3) || // Media / Timer symbols (⏱, ⏳)
    (cp >= 0x23f8 && cp <= 0x23fa) ||
    (cp >= 0x25fd && cp <= 0x25fe) ||
    (cp >= 0x2600 && cp <= 0x26ff) || // Miscellaneous Symbols (⚠, ⛔, ⚡)
    (cp >= 0x2700 && cp <= 0x27bf && cp !== 0x2713 && cp !== 0x2717) || // Dingbats (✅, ❌, ✨; ✓/✗ stay 1-col)
    (cp >= 0x2e80 && cp <= 0xa4cf) || // CJK radicals, kana, Yi
    (cp >= 0xac00 && cp <= 0xd7a3) || // Hangul syllables
    (cp >= 0xf900 && cp <= 0xfaff) || // CJK compatibility ideographs
    (cp >= 0xfe30 && cp <= 0xfe4f) || // CJK compatibility forms
    (cp >= 0xff00 && cp <= 0xff60) || // full-width forms
    (cp >= 0xffe0 && cp <= 0xffe6) || // full-width signs
    (cp >= 0x1f000 && cp <= 0x1faff) || // cards, emoji, symbols, pictographs
    (cp >= 0x20000 && cp <= 0x3fffd) // CJK extensions
  )
}

/** Terminal display width of one grapheme cluster (`0`, `1`, or `2`). */
function graphemeWidth(grapheme: string): number {
  const first = grapheme.codePointAt(0)
  if (first === undefined) return 0
  if (grapheme.includes('\u200d')) return 2 // ZWJ emoji sequence
  if (grapheme.includes('\ufe0f')) return 2 // Emoji presentation selector
  if (grapheme.includes('\ufe0e')) {
    // Text presentation selector keeps symbols monochrome / 1-col unless CJK.
    return first >= 0x2e80 ? (isWide(first) ? 2 : 1) : 1
  }
  if (isZeroWidth(first)) return 0
  return isWide(first) ? 2 : 1
}

/** Cut before `max` columns, backing off to the last word or clause boundary. */
function cutToWidth(text: string, max: number): string {
  let width = 0
  let cut = text.length
  for (const { segment, index } of graphemeSegmenter.segment(text)) {
    const w = graphemeWidth(segment)
    if (width + w > max) {
      cut = index
      break
    }
    width += w
  }
  if (cut === text.length) return text
  // Back off to a soft boundary so English words survive intact; dense CJK has
  // none and hard-cuts at the budget like the original fixed 40-char capture.
  const head = text.slice(0, cut)
  const soft = Math.max(
    head.lastIndexOf(' '),
    head.lastIndexOf('\t'),
    head.lastIndexOf('，'),
    head.lastIndexOf('、'),
    head.lastIndexOf(';'),
    head.lastIndexOf('；'),
    head.lastIndexOf(','),
  )
  return soft > 0 ? head.slice(0, soft) : head
}

/**
 * Trim the rolling stream narration buffer without splitting UTF-16 surrogate
 * pairs or promoting a mid-line `⏵` mention to line-start (`^⏵`).
 */
function trimStreamBuffer(buf: string, maxChars: number): string {
  if (buf.length <= maxChars) return buf
  let start = buf.length - maxChars
  const code = buf.charCodeAt(start)
  if (code >= 0xdc00 && code <= 0xdfff && start + 1 < buf.length) {
    start += 1
  }
  const nl = buf.indexOf('\n', start)
  if (nl >= 0) return buf.slice(nl + 1)
  // One long line with no newline in the tail: prepend a space sentinel so any
  // inline `⏵` inside this mid-line slice cannot sit at index 0.
  return ` ${buf.slice(start)}`
}

/**
 * Sentence/clause delimiters ending a missing-newline `⏵` narration.
 *
 * Preserves dotted identifiers (`ink.tsx`, `agent.ctx`, `README.MD`), file
 * paths (`src/index.ts`), and version strings (`v0.2.2`, `0.2.2-rc.5`,
 * `0.2.3-alpha.4`, `file.1.ts`), while cutting before whitespace, EOL,
 * Title-case words (`safely.The`), Markdown bold/code (`.**Investigating`,
 * ``.`code` ``), contractions (`I'll`, `I will`), and numbered lists (`.1. `).
 */
const SENTENCE_BOUNDARY_RE =
  /[。．!?！？;；]|\.(?=\s|$|[A-Z][a-z]|\*\*|`|I(?:'|\s|$))|(?<![\d.])(?<!\b(?:rc|alpha|beta|dev|pre|next|canary|v))\.(?=\d+(?!\.[a-z]))/

/**
 * No-punctuation CJK→English prose boundary (e.g. `...改动点Let me re-read...`).
 * Cuts only when an English sentence-starter is glued immediately after a Han
 * character with NO space, leaving `修复 API` / `读取 README.md` / `修WebUI样式` intact.
 */
const CJK_EN_PROSE_LEAK_RE =
  /(?<=\p{Script=Han})(?=(?:Let(?:'s|\s+me)\b|I(?:'ll|'m|'ve|'d|\s+(?:will|need|should|can|have|am|was|just|want|see|think|found)\b)|(?:Now|First|Next|Here|Okay|Ok|Sure|Wait|Actually|Note|Sorry|Great|Good|Alright|Well)(?:'s|,|\s+[a-z])|(?:The|This|That|These|We|You|It|There|To)(?:'s|'ll|'re|\s+[a-z])))/u

/**
 * Extract the latest `⏵` self-narration line from a stream buffer.
 *
 * The marker has to START a line. The injected contract asks for one standalone
 * line, so a `⏵` inside a sentence is the model *mentioning* the format rather
 * than narrating with it — measured on a live session, where the line quoted a
 * fragment out of the middle of the model's own prose.
 *
 * Scans backwards from the last line-start `⏵` in O(1) allocations rather than
 * allocating a match array per streamed token.
 * @param buffer - Rolling window of the visible streamed text.
 * @returns the narration, or null when the buffer carries none.
 */
export function extractNarration(buffer: string): string | null {
  let pos = buffer.length
  let markerIdx = -1
  while (pos > 0) {
    const idx = buffer.lastIndexOf('⏵', pos - 1)
    if (idx < 0) break
    if (idx === 0 || buffer.charCodeAt(idx - 1) === 0x0a) {
      markerIdx = idx
      break
    }
    pos = idx
  }
  if (markerIdx < 0) return null

  let start = markerIdx + 1
  while (start < buffer.length && (buffer.charCodeAt(start) === 0x20 || buffer.charCodeAt(start) === 0x09)) {
    start += 1
  }
  let end = start
  while (end < buffer.length) {
    const ch = buffer.charCodeAt(end)
    if (ch === 0x0a || ch === 0x23f5) break // '\n' or '⏵'
    end += 1
  }
  const latest = sanitizeFragment(buffer.slice(start, end))
  if (!latest) return null

  const sentenceEnd = latest.search(SENTENCE_BOUNDARY_RE)
  const cjkLeakEnd = latest.search(CJK_EN_PROSE_LEAK_RE)
  let sentence = latest
  if (sentenceEnd >= 0 && (cjkLeakEnd < 0 || sentenceEnd < cjkLeakEnd)) {
    sentence = latest.slice(0, sentenceEnd + 1)
  } else if (cjkLeakEnd >= 0) {
    sentence = latest.slice(0, cjkLeakEnd)
  }

  // The budget is display width, so English and Chinese render equally long:
  // 40 CJK characters and ~12 English words share the same line budget.
  const text = cutToWidth(sentence, NARRATION_MAX_COLUMNS).replace(/[。．.!！,，、;；]+$/, '').trim()
  return text.length === 0 ? null : text
}

/** Format a token count compactly (`12.3k`, `1.2M`). */
function fmtTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(1)}k`
  return String(tokens)
}

/** Coarse streaming token estimate (pi parity: CJK ×1.5, others ÷4). */
function estimateTokens(text: string): number {
  const compact = text.replace(/\s/g, '')
  if (compact.length === 0) return 0
  const cjkCount = (compact.match(/[\u3400-\u9fff]/g) ?? []).length
  return Math.max(1, Math.ceil(cjkCount * 1.5 + (compact.length - cjkCount) / 4))
}

/** Parse a tool call's raw arguments JSON defensively. */
function parseArguments(raw: string): Readonly<Record<string, unknown>> | undefined {
  if (raw.trim().length === 0) return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Readonly<Record<string, unknown>>
    }
    return undefined
  } catch {
    return undefined
  }
}
