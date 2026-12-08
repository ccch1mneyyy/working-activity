/**
 * `workingActivity` projection tests (the Web transport).
 *
 * The projection is the only path by which a browser sees the line, so these
 * cases pin the three things the host contract cares about — the shape a client
 * reads, the same-reference rule for unmodeled events, and the dual-spelling
 * definition that has to register on both supported host corridors.
 * @module @deepseek-ai/dsh-working-activity/tests/projection
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLangOverride } from '../src/lang.ts'
import {
  ACTIVITY_PROJECTION_KEY,
  ACTIVITY_PROJECTION_STATE_VERSION,
  createActivityProjection,
  workingActivityViewSchema,
  type LiveActivityOverlay,
  type WorkingActivityView,
} from '../src/projection.ts'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { ActivityTracker, type TrackerConfig } from '../src/status.ts'
import {
  THINKING_PHRASES, WAITING_PHRASES, EN_THINKING_PHRASES, EN_WAITING_PHRASES,
  THINKING_TIERS, EN_THINKING_TIERS,
} from '../src/phrases.ts'

const CONFIG: TrackerConfig = { phrases: true, detailLimit: 40, showIdle: false }
const START = new Date('2026-03-16T12:00:00').getTime()

beforeEach(() => setLangOverride('zh'))
afterEach(() => setLangOverride('auto'))

/** A projection on a clock the test drives. */
function build(start = START): {
  projection: ReturnType<typeof createActivityProjection>
  tick: (ms: number) => void
  at: () => number
} {
  let current = start
  const projection = createActivityProjection({
    trackerConfig: CONFIG,
    now: () => current,
    lang: () => 'zh',
  })
  return { projection, tick: (ms: number) => { current += ms }, at: () => current }
}

/** A durable session event with a chosen timestamp. */
function event(type: string, time: number, data: Record<string, unknown> = {}): SessionEvent {
  return { type, seq: 0, time, data } as unknown as SessionEvent
}

describe('narration through the projection', () => {  /** A settled assistant message whose text opens with the `⏵` line. */
  function narratedTurn(at: number): SessionEvent {
    return event('assistant/message', at, {
      usage: { inputTokens: 10, outputTokens: 5 },
      message: {
        role: 'assistant',
        id: 'm1',
        content: [{ type: 'text', text: '⏵ 正在修登录页样式。\n\n完事。' }],
      },
    })
  }

  it('recovers the model line from a settled message', () => {
    // Live narration arrives on stream frames, which a projection never sees;
    // the settled message is the durable half, so a replayed log (or a client
    // that missed the frames) still gets the model's own words.
    const { projection, at } = build()
    let state = projection.apply(projection.init(), event('turn/start', START, { turn: 1 }))
    state = projection.apply(state, narratedTurn(START + 500))

    const view = projection.view(state) as WorkingActivityView
    expect(view.line).toContain('⏵ 正在修登录页样式')
    expect(view.phrase).toBe('正在修登录页样式')
  })

  it('overlays the live narration a host supplies', () => {
    // The host that owns the frames hands the freshest line over per read; the
    // value keeps everything else from the log.
    let current = START
    const live = { narration: '跑一下测试', lastChunkAt: START + 1000 }
    const projection = createActivityProjection({
      trackerConfig: CONFIG,
      now: () => current,
      lang: () => 'zh',
      live: () => live,
    })
    let state = projection.apply(projection.init(), event('turn/start', START, { turn: 1 }))
    state = projection.apply(state, event('step/start', START + 100, { turn: 1, step: 1 }))
    current = START + 1200

    const view = projection.view(state) as WorkingActivityView
    expect(view.line).toContain('⏵ 跑一下测试')
    // Past the narration grace window the overlay stops showing, with no state
    // change: the live payload's own clock decides.
    current = START + 20_000
    expect((projection.view(state) as WorkingActivityView).line).not.toContain('跑一下测试')
  })
})

describe('projection definition shape', () => {
  it('carries every host contract spelling', () => {
    const { projection } = build()
    // Three corridors, three spellings: 0.1.7-rc.2 reads `stateSchema` + `wire`;
    // 0.1.2-alpha.2 reads `stateSchema` + top-level `viewSchema` + `view`; the
    // rc.6-era contract reads `schema` + `view`. One definition satisfies all.
    expect(projection.key).toBe(ACTIVITY_PROJECTION_KEY)
    expect(projection.stateVersion).toBe(ACTIVITY_PROJECTION_STATE_VERSION)
    expect(typeof projection.init).toBe('function')
    expect(typeof projection.apply).toBe('function')
    expect(projection.stateSchema).toBeDefined()
    expect(projection.wire.viewSchema).toBeDefined()
    expect(projection.schema).toBeDefined()
    expect(projection.viewSchema).toBeDefined()
    expect(projection.view).toBe(projection.wire.view)
    // All three schema spellings describe the same payload.
    expect(projection.schema).toBe(projection.wire.viewSchema)
    expect(projection.viewSchema).toBe(projection.wire.viewSchema)
    // DSH 0.2.2+: excluded from sidebar session-list summary materializations.
    expect(projection.wire.summary).toBe(false)
  })

  it('validates optional stalled and failed fields on WorkingActivityView', () => {
    const { projection } = build()
    const base = projection.view(projection.init()) as WorkingActivityView
    expect(() => workingActivityViewSchema.parse({ ...base, stalled: 'approval' })).not.toThrow()
    expect(() => workingActivityViewSchema.parse({ ...base, stalled: 'retry' })).not.toThrow()
    expect(() => workingActivityViewSchema.parse({ ...base, stalled: 'compaction' })).not.toThrow()
    expect(() => workingActivityViewSchema.parse({ ...base, failed: true })).not.toThrow()
    expect(() => workingActivityViewSchema.parse({ ...base, stalled: 'unknown' })).toThrow()
  })

  it('validates its own wire value', () => {
    const { projection } = build()
    const state = projection.init()
    expect(() => projection.wire.viewSchema.parse(projection.view(state))).not.toThrow()
    // A value the schema would reject must fail loudly rather than reach a client.
    expect(() => projection.wire.viewSchema.parse({ phase: 'nonsense' })).toThrow()
  })

  it('validates the fold state it persists', () => {
    const { projection } = build()
    expect(() => projection.stateSchema.parse(projection.init())).not.toThrow()
    expect(() => projection.stateSchema.parse({ tracker: {}, updatedAt: 'later' })).toThrow()
  })
})

describe('projection folding', () => {
  it('starts idle and renders nothing', () => {
    const { projection } = build()
    const view = projection.view(projection.init()) as WorkingActivityView
    expect(view.phase).toBe('idle')
    expect(view.line).toBe('')
    expect(view.live).toBe(false)
    expect(view.lang).toBe('zh')
    expect(view.updatedAt).toBe(0)
  })

  it('follows a turn from waiting through a tool to its count', () => {
    const { projection, tick, at } = build()
    let state = projection.init()

    state = projection.apply(state, event('turn/start', START, { turn: 1 }))
    let view = projection.view(state) as WorkingActivityView
    expect(view.phase).toBe('waiting')
    expect(view.live).toBe(true)
    expect(view.updatedAt).toBe(START)
    expect(view.turnStartedAt).toBe(START)

    tick(1500)
    state = projection.apply(state, event('tool/call', at(), {
      turn: 1, step: 1, callId: 'c1', name: 'bash', arguments: '{"command":"npm test"}',
    }))
    view = projection.view(state) as WorkingActivityView
    expect(view.phase).toBe('tool')
    expect(view.label).toBeDefined()
    expect(view.detail).toBe('npm test')
    // A live tool phase counts its own elapsed, so a client needs the instant.
    expect(view.phaseStartedAt).toBe(at())

    tick(2000)
    state = projection.apply(state, event('tool/result', at(), {
      turn: 1,
      step: 1,
      message: {
        role: 'tool',
        id: 'm1',
        source: { kind: 'tool', callId: 'c1' },
        toolCallId: 'c1',
        content: [{ type: 'text', text: 'ok' }],
        isError: false,
      },
    }))
    view = projection.view(state) as WorkingActivityView
    expect(view.phase).toBe('thinking')
    expect(view.toolCount).toBe(1)
  })

  it('returns the same state reference for a step opening', () => {
    const { projection, at } = build()
    const state = projection.apply(projection.init(), event('turn/start', START, { turn: 1 }))
    // A step boundary is bookkeeping in the tracker; it must not broadcast.
    expect(projection.apply(state, event('step/start', at(), { turn: 1, step: 1 }))).toBe(state)
  })

  it('returns the same state reference for an event it does not model', () => {
    const { projection, at } = build()
    const state = projection.apply(projection.init(), event('turn/start', START, { turn: 1 }))
    // The host treats an unchanged reference as "zero downstream work"; a
    // rebuilt state on every durable event would broadcast for nothing.
    expect(projection.apply(state, event('step/end', at(), { turn: 1, step: 1 }))).toBe(state)
    expect(projection.apply(state, event('some/unmodelled', at(), {}))).toBe(state)
  })

  it('reuses the same wire value when a read does not change it', () => {
    const { projection, at } = build()
    const state = projection.apply(projection.init(), event('turn/start', START, { turn: 1 }))
    const first = projection.view(state)
    expect(projection.view(state)).toBe(first)
    expect(projection.view(state)).toBe(first)
    expect(at()).toBe(START)
  })

  it('exposes the oldest active tool as toolStartedAt for the client tick', () => {
    const { projection, tick, at } = build()
    let state = projection.apply(projection.init(), event('turn/start', START, { turn: 1 }))
    state = projection.apply(state, event('tool/call', at(), {
      turn: 1, step: 1, callId: 'a', name: 'bash', arguments: '{"command":"sleep 10"}',
    }))
    tick(5_000)
    state = projection.apply(state, event('tool/call', at(), {
      turn: 1, step: 1, callId: 'b', name: 'bash', arguments: '{"command":"echo b"}',
    }))
    tick(5_000)
    const value = projection.view(state) as WorkingActivityView
    expect(value.line).toContain('10s')
    expect(value.toolStartedAt).toBe(START)
    expect(value.phaseStartedAt).toBe(START + 5_000)
  })

  it('keeps the task anchor across a queued interjection', () => {
    const { projection, tick, at } = build()
    let state = projection.apply(projection.init(), event('turn/start', START, { turn: 1 }))
    tick(1_000)
    state = projection.apply(state, event('agent/inbox/spliced', at(), {
      target: 'next-turn', start: 0, removedCount: 0, inserted: [{ id: 'm1' }],
    }))
    tick(1_000)
    state = projection.apply(state, event('turn/end', at(), { turn: 1, reason: { kind: 'completed' } }))
    tick(2_000)
    state = projection.apply(state, event('turn/start', at(), { turn: 2 }))
    state = projection.apply(state, event('agent/inbox/spliced', at(), {
      target: 'next-turn', start: 0, removedCount: 1, inserted: [],
    }))
    tick(1_000)
    state = projection.apply(state, event('turn/end', at(), { turn: 2, reason: { kind: 'completed' } }))
    const value = projection.view(state) as WorkingActivityView
    expect(value.taskStartedAt).toBe(START)
    expect(value.line).toContain('总5s')
  })

  it('carries the language through to both view.lang and rendered view.line even when global langNow() differs', () => {
    // beforeEach pins global setLangOverride('zh'); a projection configured with
    // `lang: () => 'en'` must render English copy rather than leaking Chinese.
    let current = START
    const projection = createActivityProjection({
      trackerConfig: CONFIG,
      now: () => current,
      lang: () => 'en',
    })
    let state = projection.apply(projection.init(), event('turn/start', current, { turn: 1 }))
    current += 10
    const waitingView = projection.view(state) as WorkingActivityView
    expect(waitingView.lang).toBe('en')
    expect(waitingView.line).toContain('total 0s')
    expect(EN_WAITING_PHRASES).toContain(waitingView.phrase)

    // Tool + HUD + done phases must also match `options.lang()` = 'en'.
    current += 1_000
    state = projection.apply(state, event('todo/write', current, {
      todos: [{ id: '1', content: 'fix', status: 'in_progress' }],
    }))
    state = projection.apply(state, event('tool/call', current, {
      turn: 1, step: 1, callId: 'c1', name: 'bash', arguments: '{"command":"npm test"}',
    }))
    const toolView = projection.view(state) as WorkingActivityView
    expect(toolView.lang).toBe('en')
    expect(toolView.line).toContain('0/1 todo')
    expect(toolView.line).not.toContain('待办')
    expect(toolView.label).not.toMatch(/[\u4e00-\u9fff]/)

    current += 500
    state = projection.apply(state, event('tool/result', current, {
      turn: 1, step: 1,
      message: {
        role: 'tool', id: 'm1', source: { kind: 'tool', callId: 'c1' },
        toolCallId: 'c1', content: [{ type: 'text', text: 'ok' }], isError: false,
      },
    }))
    state = projection.apply(state, event('turn/end', current, { turn: 1, reason: { kind: 'completed' } }))
    current += 4_000
    const doneView = projection.view(state) as WorkingActivityView
    expect(doneView.lang).toBe('en')
    expect(doneView.line).toContain('1 tool')
    expect(doneView.line).toContain('total 1s')
    expect(doneView.line).not.toMatch(/[\u4e00-\u9fff]/)
  })

  it('durable historical replay stamps event.at instead of wall-clock Date.now() for pending quips and agent-status', () => {
    // Wall clock is 1 hour AFTER the historical events being replayed into projection.apply().
    const historicalAt = START
    const wallClockNow = START + 3_600_000
    let current = wallClockNow
    const projection = createActivityProjection({
      trackerConfig: CONFIG,
      now: () => current,
      lang: () => 'zh',
    })

    // Replay an hour-old session containing model switch, compaction, and an interrupted turn.
    let state = projection.init()
    state = projection.apply(state, event('model/selection', historicalAt + 100, { model: 'deepseek-chat' }))
    state = projection.apply(state, event('turn/start', historicalAt + 200, { turn: 1 }))
    state = projection.apply(state, event('user/message', historicalAt + 300, {
      message: { role: 'user', source: { kind: 'compact-checkpoint' }, content: [] },
    }))
    state = projection.apply(state, event('compaction/end', historicalAt + 400, {}))
    state = projection.apply(state, event('turn/end', historicalAt + 500, {
      turn: 1, reason: { kind: 'aborted' },
    }))

    // Now start a live turn at current wall-clock time (1 hour later): none of the
    // historical 6s quips (model / compact / interrupt) may resurrect as live phrases!
    state = projection.apply(state, event('turn/start', wallClockNow, { turn: 2 }))
    const liveView = projection.view(state) as WorkingActivityView
    expect(liveView.phase).toBe('waiting')
    expect(WAITING_PHRASES).toContain(liveView.phrase)

    // Verify `agent-status` event also uses event.at (not wall-clock this.now()) on replay.
    const tracker = new ActivityTracker(CONFIG, () => wallClockNow)
    tracker.onEvent({ kind: 'agent-status', at: historicalAt + 1_000, status: 'running' })
    expect(tracker.render(historicalAt + 2_000).phaseStartedAt).toBe(historicalAt + 1_000)
    tracker.onEvent({ kind: 'turn-start', at: historicalAt + 2_000 })
    tracker.onEvent({ kind: 'agent-status', at: historicalAt + 5_000, status: 'idle' })
    // Task closed at event.at (3s duration), NOT wallClockNow (1h duration).
    expect(tracker.render(wallClockNow).taskElapsedMs).toBe(3_000)
  })

  it('survives a persisted checkpoint round trip', () => {
    const { projection, tick, at } = build()
    let state = projection.apply(projection.init(), event('turn/start', START, { turn: 1 }))
    tick(1000)
    state = projection.apply(state, event('tool/call', at(), {
      turn: 1, step: 1, callId: 'c1', name: 'read', arguments: '{"file_path":"a.ts"}',
    }))
    const before = projection.view(state) as WorkingActivityView

    // Exactly what the host persists and hands back: plain JSON.
    const checkpoint = JSON.parse(JSON.stringify(state)) as unknown
    const resumed = projection.view(checkpoint) as WorkingActivityView
    expect(resumed.phase).toBe(before.phase)
    expect(resumed.line).toBe(before.line)
    expect(resumed.toolCount).toBe(before.toolCount)
    expect(resumed.phaseStartedAt).toBe(before.phaseStartedAt)

    // And it keeps folding from there.
    tick(500)
    const next = projection.apply(checkpoint, event('tool/result', at(), {
      turn: 1,
      step: 1,
      message: {
        role: 'tool',
        id: 'm2',
        source: { kind: 'tool', callId: 'c1' },
        toolCallId: 'c1',
        content: [{ type: 'text', text: 'ok' }],
        isError: false,
      },
    }))
    expect((projection.view(next) as WorkingActivityView).toolCount).toBe(1)
  })
})

describe('unusable checkpoints degrade, never throw', () => {
  /**
   * A checkpoint with ONE field corrupted, built from a real snapshot so the
   * rest of the shape is exactly what a healthy fold emits — each case feeds
   * the one guard that must refuse it (a torn write can corrupt any single
   * field while leaving the others intact).
   */
  function corrupted(mutate: (tracker: Record<string, unknown>) => void): unknown {
    const tracker = new ActivityTracker(CONFIG, () => START)
    tracker.onEvent({ kind: 'turn-start', at: START })
    // Wrap the tracker snapshot exactly the way a persisted state carries it.
    const payload = {
      tracker: JSON.parse(JSON.stringify(tracker.snapshot())) as Record<string, unknown>,
      updatedAt: START,
    }
    mutate(payload.tracker)
    return payload
  }

  it('falls back to a fresh fold instead of throwing, whatever broke', () => {
    const { projection } = build()
    const payloads: readonly unknown[] = [
      // Torn write: barely any shape at all.
      { tracker: { version: ACTIVITY_PROJECTION_STATE_VERSION, phase: 'busy' }, updatedAt: 5 },
      // Phase corrupted, everything else intact — the case the numeric
      // guards cannot see (`render` would return nothing for an unknown
      // phase, which is what makes this payload dangerous).
      corrupted(tracker => { tracker.phase = 'busy' }),
      // An anchor clock corrupted.
      corrupted(tracker => { tracker.turnStartedAt = 'when?' }),
    ]
    for (const payload of payloads) {
      // `view` runs inside the host's synchronous dispatch: it must answer.
      const view = projection.view(payload) as WorkingActivityView
      expect(view.phase).toBe('idle')
      expect(view.line).toBe('')
      // And the fold continues from the fresh state.
      const next = projection.apply(payload, event('turn/start', START, { turn: 1 }))
      expect((projection.view(next) as WorkingActivityView).phase).toBe('waiting')
    }
  })
})

describe('the waiting pool ends when output exists', () => {
  const waiting = new Set<string>([...WAITING_PHRASES, ...EN_WAITING_PHRASES])
  /** The thinking side includes the long-thinking tier pools. */
  const thinking = new Set<string>([
    ...THINKING_PHRASES, ...EN_THINKING_PHRASES,
    ...THINKING_TIERS.flatMap(tier => [...tier.pool]),
    ...EN_THINKING_TIERS.flatMap(tier => [...tier.pool]),
  ])

  it('a live first-token overlay promotes the fold out of the waiting pool', () => {
    // rc.2 reality: deltas are transient frames and never fold, so between
    // the first token and the next durable event the fold still says waiting —
    // reported live, the line said "still queuing" while the model had been
    // writing for a minute. The host hands the first-token instant over with
    // the narration overlay.
    let current = START
    const overlay = {
      narration: '修池切换的问题',
      lastChunkAt: START + 2_000,
      firstTokenAt: START + 2_000,
    }
    const projection = createActivityProjection({
      trackerConfig: CONFIG,
      now: () => current,
      lang: () => 'zh',
      live: () => overlay,
    })
    let state = projection.init()
    state = projection.apply(state, event('turn/start', START, { turn: 1 }))
    // The honest fold, no host knowledge: waiting copy.
    current = START + 2_500
    const bare = createActivityProjection({
      trackerConfig: CONFIG, now: () => current, lang: () => 'zh',
    })
    const folded = bare.view(state) as WorkingActivityView
    expect(folded.phase).toBe('waiting')
    expect(waiting.has(folded.phrase ?? '')).toBe(true)
    // Narration long stale (past the 5s grace) + the first token: the pool
    // the reader sees must be the THINKING one.
    current = START + 40_000
    const viewed = projection.view(state) as WorkingActivityView
    expect(viewed.phase).toBe('thinking')
    expect(thinking.has(viewed.phrase ?? ''), `thinking phrase expected, got ${viewed.phrase}`).toBe(true)
  })

  it('a settled message promotes a replayed fold to thinking', () => {
    // A fold that never saw frames (a replayed log, a restart) still learns
    // from the durable settlement that tokens existed.
    const { projection, tick } = build()
    let state = projection.init()
    state = projection.apply(state, event('turn/start', START, { turn: 1 }))
    tick(9_000)
    state = projection.apply(state, event('assistant/message', START + 9_000, {
      turn: 1,
      step: 1,
      message: { role: 'assistant', id: 'm1', content: [{ type: 'text', text: '好的' }] },
      usage: { inputTokens: 10, outputTokens: 5 },
    }))
    const viewed = projection.view(state) as WorkingActivityView
    expect(viewed.phase).toBe('thinking')
    expect(thinking.has(viewed.phrase ?? ''), `thinking phrase expected, got ${viewed.phrase}`).toBe(true)
  })

  it('live overlay clears prior retry stall, propagates tok/s, and never leaks when removed', () => {
    let current = START
    let overlay: LiveActivityOverlay | undefined
    const projection = createActivityProjection({
      trackerConfig: { ...CONFIG, showTokPerSec: true },
      now: () => current,
      lang: () => 'zh',
      live: () => overlay,
    })
    let state = projection.init()
    state = projection.apply(state, event('turn/start', START, { turn: 1 }))
    state = projection.apply(state, event('llm/retry', START + 500, {}))
    current = START + 600
    expect(projection.view(state).stalled).toBe('retry')

    // Live tokens arrive after the retry started: stall clears and tok/s renders.
    overlay = {
      firstTokenAt: START + 1_000,
      lastChunkAt: START + 2_000,
      tokBuf: 120,
      tokWindowStart: START + 1_000,
    }
    current = START + 2_000
    const liveView = projection.view(state)
    expect(liveView.phase).toBe('thinking')
    expect(liveView.stalled).toBeUndefined()
    expect(liveView.line).toMatch(/~120 tok\/s/)

    // Overlay cleared (e.g. stream-reset): base folded state was never mutated!
    overlay = undefined
    const reverted = projection.view(state)
    expect(reverted.phase).toBe('waiting')
    expect(reverted.stalled).toBe('retry')
  })

  it('caches read-only trackers and short-circuits settled views with zero extra restore() calls', () => {
    let current = START
    const projection = createActivityProjection({
      trackerConfig: CONFIG,
      now: () => current,
      lang: () => 'zh',
    })
    const restoreSpy = vi.spyOn(ActivityTracker, 'restore')
    try {
      const idle = projection.init()
      const firstIdle = projection.view(idle)
      expect(projection.view(idle)).toBe(firstIdle)
      expect(projection.view(idle)).toBe(firstIdle)
      expect(restoreSpy).toHaveBeenCalledTimes(0)

      let state = projection.apply(idle, event('turn/start', START, { turn: 1 }))
      restoreSpy.mockClear()
      // Pre-seeded by apply(): repeated live reads perform ZERO restore() allocations.
      current = START + 1_000
      projection.view(state)
      current = START + 2_000
      projection.view(state)
      current = START + 3_000
      projection.view(state)
      expect(restoreSpy).toHaveBeenCalledTimes(0)

      // Deserialized JSON checkpoint restores ONCE on first read, then 0 times thereafter.
      const checkpoint = JSON.parse(JSON.stringify(state)) as unknown
      projection.view(checkpoint)
      current = START + 4_000
      projection.view(checkpoint)
      current = START + 5_000
      projection.view(checkpoint)
      expect(restoreSpy).toHaveBeenCalledTimes(1)
    } finally {
      restoreSpy.mockRestore()
    }
  })
})
