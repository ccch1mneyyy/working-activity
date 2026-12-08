/**
 * Narration + token-summary tests: `⏵` self-narration extraction from the
 * stream, freshness window, tool-line prepend, and the done-line token total.
 * @module @deepseek-ai/dsh-working-activity/tests/narration
 */

import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { ActivityTracker, extractNarration, type TrackerConfig } from '../src/status.ts'
import { setLangOverride } from '../src/lang.ts'

// Deterministic language: the ambient machine may carry DSH_TUI_LANG or a
// persisted ~/.dsh-tui/lang.json. Pin zh for the legacy assertions.
beforeEach(() => setLangOverride('zh'))
afterEach(() => setLangOverride('auto'))

/** Deterministic clock: time advances only when told. */
function fixedClock(): { now: () => number; advance: (ms: number) => void } {
  let current = 2_000_000
  return {
    now: () => current,
    advance: (ms: number) => { current += ms },
  }
}

const LIVE_CONFIG: TrackerConfig = { phrases: true, detailLimit: 40, showIdle: false }

function eventAt(type: SessionEvent['type'], time: number, data: Record<string, unknown>): SessionEvent {
  return { type, seq: 0, time, data } as SessionEvent
}

function turnStart(time: number): SessionEvent {
  return eventAt('turn/start', time, { turn: 1, trigger: { kind: 'message', source: { kind: 'send' } } })
}

function reasoningDelta(time: number, text: string): SessionEvent {
  return eventAt('assistant/chunk', time, { turn: 1, step: 1, chunk: { type: 'reasoning-delta', index: 0, text } })
}

/** A visible-body delta: the only stream kind that may carry narration. */
function textDelta(time: number, text: string): SessionEvent {
  return eventAt('assistant/chunk', time, { turn: 1, step: 1, chunk: { type: 'text-delta', index: 0, text } })
}

function toolCall(time: number, callId: string, name: string, args = '{}'): SessionEvent {
  return eventAt('tool/call', time, { turn: 1, step: 1, callId, name, arguments: args })
}

function turnEnd(time: number): SessionEvent {
  return eventAt('turn/end', time, { turn: 1, reason: { kind: 'completed' } })
}

describe('extractNarration', () => {
  it('extracts the latest ⏵ line from a buffer', () => {
    expect(extractNarration('⏵ 查一下报错原因 先看看日志')).toBe('查一下报错原因 先看看日志')
    expect(extractNarration('前面的话\n⏵ 修复登录页样式。')).toBe('修复登录页样式')
    expect(extractNarration('⏵ 第一个\n⏵ 第二个')).toBe('第二个')
  })

  it('ignores a marker the model only mentions inside a sentence', () => {
    // Measured live: the line quoted a fragment out of the middle of the
    // model's prose, because the contract itself is written with ⏵ in it.
    expect(extractNarration('前面的话 ⏵ 修复登录页样式。')).toBeNull()
    expect(extractNarration('状态栏会显示 `⏵ 你在做的事情` 这一行')).toBeNull()
    expect(extractNarration('like ⏵ this')).toBeNull()
    // A real line still wins when it follows the quote.
    expect(extractNarration('它会显示 ⏵ 引用\n⏵ 真正的那一行')).toBe('真正的那一行')
  })

  it('flattens whatever the model wrote into one readable line', () => {
    // ANSI/OSC go as complete sequences, never as `[2J`-style residue.
    expect(extractNarration('⏵ 修样式\u001B[2J 然后重跑')).toBe('修样式 然后重跑')
    expect(extractNarration('⏵ 修样式\u001B]0;标题\u0007继续')).toBe('修样式继续')
    expect(extractNarration('⏵ 修\u0007样式\r继续')).toBe('修 样式 继续')
  })

  it('counts emoji as two columns in the narration budget', () => {
    // The pools carry 🧧 🐳 🎃; at one column each, an "80-column" narration
    // ran ~40 columns over.
    const narration = extractNarration(`⏵ ${'🧧'.repeat(60)}`)
    const emoji = Array.from(narration ?? '').filter(ch => ch === '🧧').length
    expect(emoji).toBeLessThanOrEqual(40)
  })

  it('keeps a long English narration intact through the newline', () => {
    expect(extractNarration(
      '⏵ Updating the plan-exit test to wait for the final assistant response\nContinuing normally.',
    )).toBe('Updating the plan-exit test to wait for the final assistant response')
  })

  it('stops missing-newline continuation at a clause boundary', () => {
    expect(extractNarration(
      '⏵ Help-scroll verify crashed on the fork subagent hook; checking whether we can degrade safely.The stub agent.ctx only has `on`, not more reasoning',
    )).toBe('Help-scroll verify crashed on the fork subagent hook')
  })

  it('treats full-width period and semicolons as boundaries', () => {
    expect(extractNarration('⏵ 修复登录．继续检查')).toBe('修复登录')
    expect(extractNarration('⏵ 修复登录；继续检查')).toBe('修复登录')
    expect(extractNarration('⏵ First task; Next task')).toBe('First task')
  })

  it('preserves dotted identifiers and caps by display width', () => {
    expect(extractNarration('⏵ Checking ink.tsx and agent.ctx before retrying')).toBe(
      'Checking ink.tsx and agent.ctx before retrying',
    )
    // Uppercase extensions are identifiers, not sentence ends.
    expect(extractNarration('⏵ Checking README.MD before retrying')).toBe(
      'Checking README.MD before retrying',
    )
    // A Title-case word after the dot still ends the sentence.
    expect(extractNarration('⏵ Checking README.MD now.The stub only has `on`')).toBe(
      'Checking README.MD now',
    )
    // English cuts at a word boundary (~12 words fit in 80 columns), never
    // mid-word like the old fixed 40-character capture.
    expect(extractNarration(`⏵ ${Array.from({ length: 21 }, (_, i) => `word${i + 1}`).join(' ')}`)).toBe(
      Array.from({ length: 12 }, (_, i) => `word${i + 1}`).join(' '),
    )
    expect(extractNarration(
      '⏵ Refactoring the narration extraction pipeline so long status lines stop splitting words in half',
    )).toBe('Refactoring the narration extraction pipeline so long status lines stop')
    // Chinese keeps the original 40-character budget, hard-cut like main.
    expect(extractNarration(`⏵ ${'一二三四五六七八九十'.repeat(4)}继续`)).toBe(
      '一二三四五六七八九十'.repeat(4),
    )
  })

  it('applies the same width budget to mixed-language lines', () => {
    expect(extractNarration(
      '⏵ 修复登录页 checking build pipeline for the release branch and rerunning tests 更新快照',
    )).toBe('修复登录页 checking build pipeline for the release branch and rerunning tests')
    expect(extractNarration(
      '⏵ 正在修复登录页面的表单校验逻辑，同时调整侧边栏的样式和布局，然后重新运行所有测试并更新快照确保完全一致',
    )).toBe('正在修复登录页面的表单校验逻辑，同时调整侧边栏的样式和布局')
  })

  it('returns null without a ⏵ marker', () => {
    expect(extractNarration('没有标记的思考')).toBeNull()
    expect(extractNarration('')).toBeNull()
  })

  it('stops before Markdown bold, backticks, contractions, and numbered lists after a period (Issue #11)', () => {
    // Issue #11 comment #2 exact repro:
    expect(extractNarration(
      '⏵ Reading cwd validation and import route internals.**Investigating the harness',
    )).toBe('Reading cwd validation and import route internals')
    expect(extractNarration('⏵ Inspecting src/index.ts.`run` failed here')).toBe('Inspecting src/index.ts')
    expect(extractNarration("⏵ Checking parser edge cases.I'll run tests next")).toBe('Checking parser edge cases')
    expect(extractNarration('⏵ Checking parser edge cases.I will verify it now')).toBe('Checking parser edge cases')
    expect(extractNarration('⏵ Checking parser edge cases.1. First verify schema')).toBe('Checking parser edge cases')
    // Dotted paths and prerelease version numbers must remain intact.
    expect(extractNarration(
      '⏵ Upgrading baseline to v0.2.2-rc.5 and 0.2.3-alpha.4 in src/index.ts',
    )).toBe('Upgrading baseline to v0.2.2-rc.5 and 0.2.3-alpha.4 in src/index.ts')
  })

  it('stops no-punctuation CJK→English prose leakage while keeping technical identifiers (Issue #11)', () => {
    // Issue #11 original repro #1:
    expect(extractNarration(
      '⏵ 开始实施 #412 修复，先建任务清单再细读改动点Let me re-read the files',
    )).toBe('开始实施 #412 修复，先建任务清单再细读改动点')
    expect(extractNarration("⏵ 开始修样式I'll inspect WorkingLine.tsx")).toBe('开始修样式')
    expect(extractNarration('⏵ 修复 API 和 README.md 拼写')).toBe('修复 API 和 README.md 拼写')
    expect(extractNarration('⏵ 修一下WebUI样式')).toBe('修一下WebUI样式')
  })
})

describe('ActivityTracker narration', () => {
  it('shows the ⏵ line while the stream is fresh', () => {
    const clock = fixedClock()
    const tracker = new ActivityTracker(LIVE_CONFIG, clock.now)
    tracker.onSessionEvent(turnStart(clock.now()))
    tracker.onSessionEvent(textDelta(clock.now(), '⏵ 查一下报错原因 先看看日志'))
    clock.advance(1000)
    const state = tracker.render()
    expect(state.phase).toBe('thinking')
    expect(state.line).toContain('⏵ 查一下报错原因')
  })

  it('never narrates from reasoning deltas', () => {
    // The line is the model's VISIBLE status; its private thinking quotes the
    // ⏵ contract itself, and quoting it back at the user is the defect.
    const clock = fixedClock()
    const tracker = new ActivityTracker(LIVE_CONFIG, clock.now)
    tracker.onSessionEvent(turnStart(clock.now()))
    tracker.onSessionEvent(reasoningDelta(clock.now(), '用户说 ⏵ ..." line at the start'))
    tracker.onSessionEvent(reasoningDelta(clock.now(), '\n⏵ 这是思考里的引用'))
    clock.advance(1000)
    const state = tracker.render()
    // Reasoning still promotes the phase (it is a first token) — it just
    // never becomes copy.
    expect(state.phase).toBe('thinking')
    expect(state.line).not.toContain('⏵')
    expect(state.line).not.toContain('line at the start')
  })

  it('keeps the latest narration across deltas', () => {
    const clock = fixedClock()
    const tracker = new ActivityTracker(LIVE_CONFIG, clock.now)
    tracker.onSessionEvent(turnStart(clock.now()))
    tracker.onSessionEvent(textDelta(clock.now(), '⏵ 修复登录页样式'))
    clock.advance(3000)
    tracker.onSessionEvent(textDelta(clock.now(), '\n⏵ 给补丁跑个验证'))
    expect(tracker.render().line).toContain('⏵ 给补丁跑个验证')
  })

  it('flattens a multi-line tool fragment onto the one line', () => {
    const clock = fixedClock()
    const tracker = new ActivityTracker(LIVE_CONFIG, clock.now)
    tracker.onSessionEvent(turnStart(clock.now()))
    tracker.onSessionEvent(toolCall(
      clock.now(), 'c1', 'bash', JSON.stringify({ command: 'npm test\nnpm run lint' }),
    ))
    clock.advance(1000)
    const state = tracker.render()
    expect(state.phase).toBe('tool')
    expect(state.line).not.toMatch(/[\n\r\u001b]/)
    expect(state.line).toContain('npm test npm run lint')
  })

  it('falls back to the copy pool once the stream is quiet', () => {
    const clock = fixedClock()
    const tracker = new ActivityTracker(LIVE_CONFIG, clock.now)
    tracker.onSessionEvent(turnStart(clock.now()))
    tracker.onSessionEvent(textDelta(clock.now(), '⏵ 修复登录页样式'))
    clock.advance(6000)
    const line = tracker.render().line
    expect(line).not.toContain('⏵ 修复登录页样式')
    expect(line.length).toBeGreaterThan(0)
  })

  it('prepends narration to the tool line', () => {
    const clock = fixedClock()
    const tracker = new ActivityTracker(LIVE_CONFIG, clock.now)
    tracker.onSessionEvent(turnStart(clock.now()))
    tracker.onSessionEvent(textDelta(clock.now(), '⏵ 跑一下测试'))
    tracker.onSessionEvent(toolCall(clock.now(), 'c1', 'bash', JSON.stringify({ command: 'npm test' })))
    clock.advance(2000)
    const state = tracker.render()
    expect(state.phase).toBe('tool')
    expect(state.line).toContain('⏵ 跑一下测试')
    expect(state.line).toContain('npm test')
  })

  it('does not promote an inline ⏵ to line-start when the 300-char stream buffer rolls over', () => {
    const clock = fixedClock()
    const tracker = new ActivityTracker(LIVE_CONFIG, clock.now)
    tracker.onSessionEvent(turnStart(clock.now()))
    // Stream >300 chars on one line with an inline `⏵ quoted` placed right at
    // the slice(-300) boundary so a naive tail slice would promote it to `^⏵`.
    tracker.onSessionEvent(textDelta(clock.now(), 'a'.repeat(120) + '⏵ quoted inline ' + 'b'.repeat(284)))
    expect(tracker.render().line).not.toContain('quoted inline')
    // Surrogate pairs near the rollover boundary must also stay intact, and a
    // subsequent real line-start ⏵ still extracts cleanly.
    tracker.onSessionEvent(textDelta(clock.now(), '🧧'.repeat(180)))
    tracker.onSessionEvent(textDelta(clock.now(), '\n⏵ 真正的状态'))
    expect(tracker.render().line).toContain('⏵ 真正的状态')
  })

  it('skips ⏵ extraction in streaming, settled, and live-overlay paths when narrate is false', () => {
    const clock = fixedClock()
    const tracker = new ActivityTracker({ ...LIVE_CONFIG, narrate: false }, clock.now)
    tracker.onSessionEvent(turnStart(clock.now()))
    tracker.onSessionEvent(textDelta(clock.now(), '⏵ 不该出现的流式文案\n正文'))
    expect(tracker.render().line).not.toContain('不该出现的流式文案')
    expect(tracker.render().line).not.toContain('⏵')

    tracker.onEvent({ kind: 'assistant-settled', at: clock.now(), text: '⏵ 不该出现的落盘文案\n正文' })
    expect(tracker.render().line).not.toContain('不该出现的落盘文案')

    tracker.applyLiveState({ narration: '不该出现的叠加文案', lastChunkAt: clock.now() })
    expect(tracker.render().line).not.toContain('不该出现的叠加文案')
  })

  it('recovers ⏵ from a non-first text block in a settled assistant/message', () => {
    const clock = fixedClock()
    const tracker = new ActivityTracker(LIVE_CONFIG, clock.now)
    tracker.onSessionEvent(turnStart(clock.now()))
    tracker.onSessionEvent(eventAt('assistant/message', clock.now(), {
      turn: 1, step: 1,
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'First block.' },
          { type: 'text', text: '⏵ 第二块里的状态' },
        ],
      },
    }))
    expect(tracker.render().line).toContain('⏵ 第二块里的状态')
  })
})

describe('ActivityTracker token summary', () => {
  it('appends the turn token total to the done line', () => {
    const clock = fixedClock()
    const tracker = new ActivityTracker(LIVE_CONFIG, clock.now)
    tracker.onSessionEvent(turnStart(clock.now()))
    tracker.onSessionEvent(eventAt('assistant/message', clock.now(), {
      turn: 1, step: 1,
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: 'hi' }],
        source: { kind: 'model', provider: 'mock', model: 'm' },
      },
      usage: { inputTokens: 100, outputTokens: 1234, cacheReadTokens: 200 },
    }))
    tracker.onSessionEvent(turnEnd(clock.now()))
    const state = tracker.render()
    expect(state.phase).toBe('done')
    expect(state.line).toContain('🔥 1.5k')
  })
})

describe('ActivityTracker done-line stability', () => {
  it('keeps the completion prefix stable across repeated renders', () => {
    const clock = fixedClock()
    const tracker = new ActivityTracker(LIVE_CONFIG, clock.now)
    tracker.onSessionEvent(turnStart(clock.now()))
    tracker.onSessionEvent(toolCall(clock.now(), 'c1', 'bash', JSON.stringify({ command: 'npm test' })))
    tracker.onSessionEvent(eventAt('tool/result', clock.now(), {
      turn: 1, step: 1,
      message: {
        role: 'user',
        content: [{ type: 'tool-result', toolCallId: 'c1', content: [{ type: 'text', text: 'ok' }], isError: false }],
      },
    }))
    tracker.onSessionEvent(turnEnd(clock.now()))
    const first = tracker.render().line
    // Repeated renders inside the 3s fragment window must not re-roll the
    // randomly drawn completion prefix (a per-render pick would flicker).
    clock.advance(500)
    for (let i = 0; i < 4; i++) {
      expect(tracker.render().line).toBe(first)
      clock.advance(500)
    }
    clock.advance(4000)
    const later = tracker.render().line
    expect(later).not.toBe(first) // fragment window expired -> base line
    const again = tracker.render().line
    expect(again).toBe(later) // base line stays stable too
  })
})

describe('English narration', () => {
  it('shows the ⏵ line with an English elapsed suffix', () => {
    setLangOverride('en')
    const clock = fixedClock()
    const tracker = new ActivityTracker(LIVE_CONFIG, clock.now)
    tracker.onSessionEvent(turnStart(clock.now()))
    tracker.onSessionEvent(textDelta(clock.now(), '⏵ Inspecting auth'))
    clock.advance(2000)
    const state = tracker.render()
    expect(state.phase).toBe('thinking')
    expect(state.line).toBe('⏵ Inspecting auth · total 2s')
  })
})
