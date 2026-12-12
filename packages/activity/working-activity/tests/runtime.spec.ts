/**
 * Plugin runtime tests: one runtime per session, and no timer for a line that
 * cannot change (issue #14).
 *
 * These drive the real plugin against a stub context and fake timers, so the
 * assertions are about *when* the plugin wakes and for *which* session — the
 * two properties the previous single-`activeSession` + `setInterval` design got
 * wrong: a session that stopped emitting events was never redrawn again, and
 * every session paid for an idle heartbeat.
 * @module @deepseek-ai/dsh-working-activity/tests/runtime
 */

import { mkdtemp, readFile, rmdir, stat, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Session } from '@deepseek-ai/dsh-session'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The stub session cannot host the real private record append, so route the
// current publishing seam through its `append` recorder. This keeps the runtime
// tests on the plugin-record path (the shipped 0.2.x behaviour) without a live
// SessionStore.
vi.mock('@deepseek-ai/dsh-session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@deepseek-ai/dsh-session')>()
  return {
    ...actual,
    // Absent from DSH 0.3.0's `dsh-session` (it moved to `dsh-session-store`); declared so the
    // compat resolver reads `undefined` and falls back instead of tripping vitest's strict mock.
    pluginRecordOf: actual.pluginRecordOf,
    appendPluginRecord: (
      session: { append(type: string, data: unknown): void },
      type: string,
      data: unknown,
    ) => session.append(type, data),
  }
})

import * as WorkingActivity from '../src/index.ts'
import { setLangOverride } from '../src/lang.ts'
import { ActivityTracker } from '../src/status.ts'

const PLUGIN_RECORD_TYPE = 'plugin:working-activity/status'

/** One published snapshot, as the stub session recorded it. */
interface Published {
  readonly type: string
  readonly data: Record<string, unknown>
}

/** A session stand-in that records its appends. */
interface FakeSession {
  readonly session: Session
  readonly published: Published[]
}

function fakeSession(id: string): FakeSession {
  const published: Published[] = []
  const session = {
    id,
    append(type: string, data: Record<string, unknown>) {
      published.push({ type, data })
    },
  } as unknown as Session
  return { session, published }
}

/** The mounted plugin plus the handles a test drives it with. */
interface Harness {
  readonly a: FakeSession
  readonly b: FakeSession
  /** Deliver one session event. */
  readonly event: (session: Session, type: string, data?: Record<string, unknown>) => void
  /** Deliver one event of any subscribed name (e.g. `session/disposed`). */
  readonly fire: (name: string, ...args: unknown[]) => void
  /** Run every effect disposer, as fiber unload does. */
  readonly disposeFiber: () => void
}

/** Mount the plugin on a stub context. */
function mount(overrides: Record<string, unknown> = {}): Harness {
  const handlers = new Map<string, (...args: never[]) => void>()
  const disposers: Array<() => void> = []
  const ctx = {
    get: () => undefined,
    inject: () => undefined,
    on: (name: string, handler: (...args: never[]) => void) => {
      handlers.set(name, handler)
      return () => handlers.delete(name)
    },
    effect: (callback: () => unknown) => {
      const disposer = callback()
      if (typeof disposer === 'function') disposers.push(disposer as () => void)
    },
  } as unknown as Context
  WorkingActivity.apply(ctx, {
    publish: true,
    lang: 'zh',
    tickMs: 500,
    publishIntervalMs: 0,
    ...overrides,
  })

  const a = fakeSession('session-a')
  const b = fakeSession('session-b')
  const fire = (name: string, ...args: unknown[]): void => {
    const handler = handlers.get(name)
    if (handler === undefined) throw new Error(`plugin did not subscribe to ${name}`)
    ;(handler as (...rest: unknown[]) => void)(...args)
  }
  return {
    a,
    b,
    event: (session, type, data = {}) => fire('session/event', session, { type, seq: 0, time: Date.now(), data }),
    fire,
    disposeFiber: () => { for (const dispose of [...disposers].reverse()) dispose() },
  }
}

/** Let the plugin's `queueMicrotask` publishes land. */
const flush = (): Promise<void> => Promise.resolve()

beforeEach(() => {
  vi.useFakeTimers()
  setLangOverride('zh')
})
afterEach(() => {
  vi.useRealTimers()
  setLangOverride('auto')
})

describe('per-session runtimes', () => {
  it('keeps redrawing a live session while another session takes the events', async () => {
    const harness = mount()
    harness.event(harness.a.session, 'turn/start', { turn: 1 })
    await flush()
    const afterTurnStart = harness.a.published.length
    expect(afterTurnStart).toBeGreaterThan(0)

    // From here on, ONLY session B receives events.
    harness.event(harness.b.session, 'turn/start', { turn: 1 })
    await flush()
    await vi.advanceTimersByTimeAsync(1200)

    // Session A's line kept moving on its own armed wake-ups; under the old
    // single-active-session design it froze on its last snapshot.
    expect(harness.a.published.length).toBeGreaterThan(afterTurnStart)
    expect(harness.b.published.length).toBeGreaterThan(0)
  })

  it('publishes each session from its own tracker state', async () => {
    const harness = mount()
    harness.event(harness.a.session, 'turn/start', { turn: 1 })
    harness.event(harness.b.session, 'turn/start', { turn: 1 })
    harness.event(harness.b.session, 'tool/call', { turn: 1, step: 1, callId: 'c1', name: 'bash', arguments: '{}' })
    await flush()

    expect(harness.a.published.every(entry => entry.type === PLUGIN_RECORD_TYPE)).toBe(true)
    expect(harness.b.published.every(entry => entry.type === PLUGIN_RECORD_TYPE)).toBe(true)
    expect(harness.a.published.at(-1)?.data.phase).toBe('waiting')
    expect(harness.b.published.at(-1)?.data.phase).toBe('tool')
  })
})

describe('line sinks', () => {
  it('arms no timer or microtask publish and skips render() on hot path when no line sink exists', async () => {
    // dsh-TUI mounts this plugin with publish:false and no tuiPrompt; the
    // projection is folded by the host registry and live narration is noted on
    // the event path, so neither timers nor tracker.render() should run.
    const renderSpy = vi.spyOn(ActivityTracker.prototype, 'render')
    try {
      const harness = mount({ publish: false })
      harness.event(harness.a.session, 'turn/start', { turn: 1 })
      harness.fire(
        'agent/assistant-stream',
        { agent: { session: harness.a.session }, frame: { type: 'start', attemptId: 'a', revision: 1, turn: 1, step: 1 } },
      )
      harness.fire(
        'agent/assistant-stream',
        {
          agent: { session: harness.a.session },
          frame: {
            type: 'chunk',
            attemptId: 'a',
            revision: 2,
            index: 0,
            time: Date.now(),
            chunk: { type: 'text-delta', index: 0, text: '⏵ 修样式' },
          },
        },
      )
      harness.fire('agent/status', { agent: { session: harness.a.session }, status: 'running' })
      await flush()
      expect(harness.a.published).toEqual([])
      expect(vi.getTimerCount()).toBe(0)
      expect(renderSpy).not.toHaveBeenCalled()
    } finally {
      renderSpy.mockRestore()
    }
  })

  it('supports tickMs: 0 event-only mode (zero timers even when publish is true)', async () => {
    // Schema validation must accept tickMs: 0 as well as 100..5000.
    expect(WorkingActivity.Config({ tickMs: 0 }).tickMs).toBe(0)
    expect(WorkingActivity.Config({ tickMs: 500 }).tickMs).toBe(500)

    const harness = mount({ publish: true, tickMs: 0 })
    harness.event(harness.a.session, 'turn/start', { turn: 1 })
    await flush()
    expect(harness.a.published.length).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(harness.a.published.length).toBe(1)
  })

  it('sleeps straight to nextWakeAt (1000ms) instead of waking every 500ms tickMs', async () => {
    const harness = mount({ publish: true, tickMs: 500, phrases: false })
    harness.event(harness.a.session, 'turn/start', { turn: 1 })
    await flush()
    const initialCount = harness.a.published.length
    // At +600ms (past 500ms tickMs but before 1000ms nextWakeAt), no extra wake occurred.
    await vi.advanceTimersByTimeAsync(600)
    expect(harness.a.published.length).toBe(initialCount)
    // At +1000ms, the exact nextWakeAt fires once.
    await vi.advanceTimersByTimeAsync(450)
    expect(harness.a.published.length).toBe(initialCount + 1)
  })

  it('clears tuiPrompt slot when the active session is disposed', async () => {
    const slotValues: Array<string | undefined> = []
    const handlers = new Map<string, (...args: never[]) => void>()
    const ctx = {
      get: (name: string) => name === 'tuiPrompt'
        ? {
          register: () => ({
            set: (value: string | undefined) => { slotValues.push(value) },
            dispose: () => {},
          }),
        }
        : undefined,
      inject: () => undefined,
      on: (name: string, handler: (...args: never[]) => void) => {
        handlers.set(name, handler)
        return () => handlers.delete(name)
      },
      effect: () => undefined,
    } as unknown as Context

    WorkingActivity.apply(ctx, { publish: false, lang: 'zh' })
    const session = fakeSession('slot-session').session
    ;(handlers.get('session/event') as (...args: unknown[]) => void)(
      session, { type: 'turn/start', seq: 0, time: Date.now(), data: { turn: 1 } },
    )
    await flush()
    expect(slotValues.at(-1)).toBeTruthy()

    ;(handlers.get('session/disposed') as (...args: unknown[]) => void)(session)
    expect(slotValues.at(-1)).toBeUndefined()
  })

  it('honors features.phrases: true over mode: minimal and normalizes context thresholds', async () => {
    const harness = mount({
      mode: 'minimal',
      features: { phrases: true },
      contextWarnAt: 90,
      contextDangerAt: 50,
    })
    harness.event(harness.a.session, 'turn/start', { turn: 1 })
    harness.event(harness.a.session, 'request/context', { contextWindow: 100_000 })
    harness.event(harness.a.session, 'assistant/message', {
      turn: 1, step: 1,
      message: { role: 'assistant', content: [{ type: 'text', text: 'hi' }] },
      usage: { inputTokens: 70_000, outputTokens: 10 },
    })
    await flush()
    const line = String(harness.a.published.at(-1)?.data.line ?? '')
    // Playful copy enabled (not plain "思考中") despite mode: 'minimal'.
    expect(line).not.toContain('思考中')
    // contextDangerAt (50) was clamped up to contextWarnAt (90), so 70% has NO ⛔!
    expect(line).toContain('ctx 70%')
    expect(line).not.toContain('⛔')
  })

  it('deletes stale live narration overlay on stream-reset (abandon) and disposes ProjectionHandle on unload', async () => {
    const handlers = new Map<string, (...args: never[]) => void>()
    const disposers: Array<() => void> = []
    let registeredDef: {
      init: () => unknown
      apply: (s: unknown, e: unknown) => unknown
      wire: { view: (s: unknown) => { phase: string; line: string } }
    } | undefined
    let currentState: unknown
    let handleDisposed = false
    const legacyStateOf = vi.fn()

    const ctx = {
      get: () => undefined,
      inject: (deps: string[], cb: (pctx: Context) => unknown) => {
        if (!deps.includes('sessionProjections')) return
        const pctx = {
          sessionProjections: {
            stateOf: legacyStateOf,
            register: (def: typeof registeredDef) => {
              registeredDef = def
              currentState = def!.init()
              return Promise.resolve({
                stateOf: () => currentState,
                dispose: async () => { handleDisposed = true },
              })
            },
          },
          effect: (callback: () => unknown) => {
            const d = callback()
            if (typeof d === 'function') disposers.push(d as () => void)
          },
        } as unknown as Context
        return cb(pctx)
      },
      on: (name: string, handler: (...args: never[]) => void) => {
        handlers.set(name, handler)
        return () => handlers.delete(name)
      },
      effect: (callback: () => unknown) => {
        const d = callback()
        if (typeof d === 'function') disposers.push(d as () => void)
      },
    } as unknown as Context

    WorkingActivity.apply(ctx, { publish: false, lang: 'zh' })
    await flush() // let Promise.resolve(handle) settle

    const session = fakeSession('overlay-session').session
    const agent = { session }
    const turnStartEv = { type: 'turn/start', seq: 0, time: Date.now(), data: { turn: 1 } }
    currentState = registeredDef!.apply(currentState, turnStartEv)
    ;(handlers.get('session/event') as (...args: unknown[]) => void)(session, turnStartEv)

    // Stream a narration line onto the overlay.
    const streamHandler = handlers.get('agent/assistant-stream') as (...args: unknown[]) => void
    streamHandler({
      agent,
      frame: {
        type: 'chunk', attemptId: 'a1', revision: 1, index: 0, time: Date.now(),
        chunk: { type: 'text-delta', index: 0, text: '⏵ 临时文案' },
      },
    })
    expect(registeredDef!.wire.view(currentState).line).toContain('⏵ 临时文案')
    expect(legacyStateOf).not.toHaveBeenCalled()

    // Abandon the attempt: overlay MUST be deleted so stale narration & firstTokenAt vanish!
    streamHandler({
      agent,
      frame: { type: 'end', attemptId: 'a1', revision: 2, index: 1, time: Date.now(), outcome: { kind: 'abandoned' } },
    })
    const afterAbandon = registeredDef!.wire.view(currentState)
    expect(afterAbandon.line).not.toContain('临时文案')
    expect(afterAbandon.phase).toBe('waiting')

    // Fiber unload invokes disposers in Cordis reverse registration order and calls handle.dispose().
    for (const d of [...disposers].reverse()) d()
    await flush()
    expect(handleDisposed).toBe(true)
  })

  it('calls pure-Promise (non-callable) ProjectionHandle.dispose() under Cordis reverse-order fiber disposal', async () => {
    const disposers: Array<{ label: string; fn: () => void }> = []
    const disposalOrder: string[] = []
    const disposeHandle = vi.fn(async () => {})

    const ctx = {
      get: () => undefined,
      inject: (deps: string[], cb: (pctx: Context) => unknown) => {
        if (!deps.includes('sessionProjections')) return
        const pctx = {
          sessionProjections: {
            register: () => {
              // Pure Promise (typeof !== 'function'): relies exclusively on handle.dispose().
              const registration = Promise.resolve({
                stateOf: () => undefined,
                dispose: disposeHandle,
              })
              expect(typeof registration).not.toBe('function')
              return registration
            },
          },
          effect: (callback: () => unknown, label = 'projection') => {
            const d = callback()
            if (typeof d === 'function') disposers.push({ label, fn: d as () => void })
          },
        } as unknown as Context
        return cb(pctx)
      },
      on: () => () => {},
      effect: (callback: () => unknown, label = 'outer') => {
        const d = callback()
        if (typeof d === 'function') disposers.push({ label, fn: d as () => void })
      },
    } as unknown as Context

    WorkingActivity.apply(ctx, { publish: false, lang: 'zh' })
    await flush()

    // Real Cordis disposes effects in reverse registration order: outer session-timers
    // effect runs BEFORE projectionCtx.effect.
    for (const entry of [...disposers].reverse()) {
      disposalOrder.push(entry.label)
      entry.fn()
    }
    await flush()

    const outerIdx = disposalOrder.indexOf('working-activity session timers')
    const projIdx = disposalOrder.indexOf('working-activity projection handle')
    expect(outerIdx).toBeGreaterThanOrEqual(0)
    expect(projIdx).toBeGreaterThan(outerIdx)
    expect(disposeHandle).toHaveBeenCalledTimes(1)
  })
})

describe('debugLog directory creation and 512KB cap', () => {
  it('creates missing parent dirs and truncates once the log exceeds 512KB', async () => {
    vi.useRealTimers()
    const root = await mkdtemp(join(tmpdir(), 'wa-debug-'))
    const nestedDir = join(root, 'nested')
    const logPath = join(nestedDir, 'trace.log')
    const prevEnv = process.env.DSH_WORKING_ACTIVITY_DEBUG_LOG
    process.env.DSH_WORKING_ACTIVITY_DEBUG_LOG = logPath
    try {
      const harness = mount({ publish: false, debugLog: true, tickMs: 0 })
      harness.event(harness.a.session, 'turn/start', { turn: 1 })
      await new Promise(resolve => setTimeout(resolve, 60))
      const firstText = await readFile(logPath, 'utf8')
      expect(firstText.trim().length).toBeGreaterThan(0)
      expect(() => JSON.parse(firstText.trim())).not.toThrow()

      // Grow the file past 512KB, then trigger a new distinct line -> truncated!
      await writeFile(logPath, 'x'.repeat(520 * 1024), 'utf8')
      harness.event(harness.a.session, 'tool/call', {
        turn: 1, step: 1, callId: 'c1', name: 'bash', arguments: '{"command":"echo hi"}',
      })
      await new Promise(resolve => setTimeout(resolve, 60))
      const afterSize = (await stat(logPath)).size
      expect(afterSize).toBeLessThan(10 * 1024)
      const secondText = await readFile(logPath, 'utf8')
      expect(secondText).toContain('echo hi')
    } finally {
      if (prevEnv === undefined) delete process.env.DSH_WORKING_ACTIVITY_DEBUG_LOG
      else process.env.DSH_WORKING_ACTIVITY_DEBUG_LOG = prevEnv
      await unlink(logPath).catch(() => {})
      await rmdir(nestedDir).catch(() => {})
      await rmdir(root).catch(() => {})
    }
  })
})

describe('armed wake-ups', () => {
  it('holds no timer once a turn without tools has settled', async () => {
    const harness = mount()
    harness.event(harness.a.session, 'turn/start', { turn: 1 })
    harness.event(harness.a.session, 'turn/end', { turn: 1, reason: { kind: 'completed' } })
    await flush()
    // Drain whatever was already armed, then watch a long idle window.
    await vi.advanceTimersByTimeAsync(1000)
    const settled = harness.a.published.length
    expect(harness.a.published.at(-1)?.data.phase).toBe('done')

    await vi.advanceTimersByTimeAsync(30_000)
    expect(harness.a.published.length).toBe(settled)
  })

  it('wakes exactly once to swap a done card from the tool fragment to its summary', async () => {
    const harness = mount()
    const start = Date.now()
    harness.event(harness.a.session, 'turn/start', { turn: 1 })
    harness.event(harness.a.session, 'tool/call', { turn: 1, step: 1, callId: 'c1', name: 'bash', arguments: '{}' })
    vi.setSystemTime(start + 1000)
    harness.event(harness.a.session, 'tool/result', {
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
    })
    harness.event(harness.a.session, 'turn/end', { turn: 1, reason: { kind: 'completed' } })
    await flush()
    await vi.advanceTimersByTimeAsync(1000)
    const settled = harness.a.published.length

    // The fragment window closes 3 s after the tool ended (at +1000).
    await vi.advanceTimersByTimeAsync(1500)
    expect(harness.a.published.length).toBe(settled)
    await vi.advanceTimersByTimeAsync(600)
    expect(harness.a.published.length).toBe(settled + 1)
    expect(String(harness.a.published.at(-1)?.data.line)).toContain('1 工具')

    // And then nothing more: the summary is static until the next turn.
    await vi.advanceTimersByTimeAsync(30_000)
    expect(harness.a.published.length).toBe(settled + 1)
  })

  it('stops a disposed session from waking again', async () => {
    const harness = mount()
    harness.event(harness.a.session, 'turn/start', { turn: 1 })
    await flush()
    harness.fire('session/disposed', harness.a.session)
    await flush()
    const afterDispose = harness.a.published.length

    await vi.advanceTimersByTimeAsync(5000)
    expect(harness.a.published.length).toBe(afterDispose)
  })

  it('clears every pending wake-up when the fiber unloads', async () => {
    const harness = mount()
    harness.event(harness.a.session, 'turn/start', { turn: 1 })
    harness.event(harness.b.session, 'turn/start', { turn: 1 })
    await flush()
    harness.disposeFiber()
    const a = harness.a.published.length
    const b = harness.b.published.length

    await vi.advanceTimersByTimeAsync(10_000)
    expect(harness.a.published.length).toBe(a)
    expect(harness.b.published.length).toBe(b)
  })
})

describe('live stream frames drive the runtime', () => {
  it('publishes the narration that arrives as a frame', async () => {
    const harness = mount()
    harness.event(harness.a.session, 'turn/start', { turn: 1 })
    harness.fire(
      'agent/assistant-stream',
      { agent: { session: harness.a.session }, frame: { type: 'start', attemptId: 'at-1', revision: 1, turn: 1, step: 1 } },
    )
    harness.fire(
      'agent/assistant-stream',
      {
        agent: { session: harness.a.session },
        frame: {
          type: 'chunk',
          attemptId: 'at-1',
          revision: 2,
          index: 0,
          time: Date.now(),
          chunk: { type: 'text-delta', index: 0, text: '⏵ 修样式' },
        },
      },
    )
    await flush()

    const last = harness.a.published.at(-1)
    expect(last?.data.phase).toBe('thinking')
    expect(String(last?.data.line)).toContain('⏵ 修样式')
  })
})
