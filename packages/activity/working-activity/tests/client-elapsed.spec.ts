/**
 * The Web row's local elapsed re-tick: replace the ONE moving segment of the
 * host-rendered line, and never anything else. These cases pin both sides of
 * that contract — the counter advances, and every non-counter shape (settled
 * durations, done summaries, unknown formats) passes through untouched.
 * @module @deepseek-ai/dsh-working-activity/tests/client-elapsed
 */

import { describe, expect, it } from 'vitest'
import { isSettledToolLine, refreshElapsedSuffix } from '../src/client/elapsed.ts'

const BASE = 1_700_000_000_000

function view(overrides: Partial<Parameters<typeof refreshElapsedSuffix>[1]> = {}) {
  return {
    phase: 'thinking',
    phaseStartedAt: BASE - 5_000,
    turnStartedAt: BASE - 5_000,
    lang: 'zh',
    ...overrides,
  } as const
}

describe('isSettledToolLine', () => {
  it('recognizes both succeeded (✓) and failed (✗) settled tool prefixes', () => {
    expect(isSettledToolLine('✓ 跑个命令 npm test · 887ms')).toBe(true)
    expect(isSettledToolLine('✗ 跑个命令 npm test · 887ms')).toBe(true)
    expect(isSettledToolLine('✗ running npm test · 1s · ctx 82% ⚠')).toBe(true)
    expect(isSettledToolLine('跑个命令 npm test · 887ms')).toBe(false)
    expect(isSettledToolLine('搞定 ✓ · 1 工具')).toBe(false)
    expect(isSettledToolLine('')).toBe(false)
  })
})

describe('refreshElapsedSuffix', () => {
  it('re-ticks the localized elapsed segment', () => {
    expect(refreshElapsedSuffix('脑子冒泡泡 · 总5s', view(), BASE)).toBe('脑子冒泡泡 · 总5s')
    expect(refreshElapsedSuffix('脑子冒泡泡 · 总5s', view(), BASE + 61_000)).toBe('脑子冒泡泡 · 总1m6s')
  })

  it('re-ticks the English segment in English', () => {
    expect(
      refreshElapsedSuffix('mulling it over · total 5s', view({ lang: 'en' }), BASE + 2_000),
    ).toBe('mulling it over · total 7s')
  })

  it('re-ticks a running tool counter even with trailing segments', () => {
    const line = '跑个命令 npm test · 800ms · git main · 工具x2'
    expect(refreshElapsedSuffix(line, view({ phase: 'tool', phaseStartedAt: BASE - 800 }), BASE + 3_200))
      .toBe('跑个命令 npm test · 4s · git main · 工具x2')
  })

  it('re-ticks a running tool or stalled line with HUD suffixes intact', () => {
    const toolHud = '跑个命令 rm -rf build · 2s · 等你点头 · ctx 85% ⚠ · 1/3 待办'
    expect(refreshElapsedSuffix(toolHud, view({ phase: 'tool', phaseStartedAt: BASE - 2_000 }), BASE + 3_000))
      .toBe('跑个命令 rm -rf build · 5s · 等你点头 · ctx 85% ⚠ · 1/3 待办')

    const retryHud = 'rate-limited, retrying · total 5s · ctx 92% ⚠'
    expect(refreshElapsedSuffix(retryHud, view({ phase: 'waiting', lang: 'en' }), BASE + 7_000))
      .toBe('rate-limited, retrying · total 12s · ctx 92% ⚠')
  })

  it('keeps both succeeded (✓) and failed (✗) settled tool lines untouched', () => {
    const okLine = '✓ 跑个命令 npm test · 887ms'
    expect(refreshElapsedSuffix(okLine, view(), BASE + 5_000)).toBe(okLine)

    const failedLine = '✗ 跑个命令 npm test · 887ms'
    expect(refreshElapsedSuffix(failedLine, view(), BASE + 5_000)).toBe(failedLine)

    const failedHudLine = '✗ running npm test · 1s · ctx 75%'
    expect(refreshElapsedSuffix(failedHudLine, view({ lang: 'en' }), BASE + 10_000)).toBe(failedHudLine)
  })

  it('keeps settled phases, empty lines, and unknown formats untouched', () => {
    const done = '搞定 ✓ · 3 工具 · 想12s 干11s'
    expect(refreshElapsedSuffix(done, view({ phase: 'done' }), BASE + 60_000)).toBe(done)
    expect(refreshElapsedSuffix('idle', view({ phase: 'idle' }), BASE + 60_000)).toBe('idle')
    expect(refreshElapsedSuffix('', view(), BASE + 60_000)).toBe('')
    // No segment matches the host's elapsed shapes → the host text wins.
    const odd = 'something · 后面还有话'
    expect(refreshElapsedSuffix(odd, view(), BASE + 60_000)).toBe(odd)
  })

  it('formats the same shapes and boundaries the host does', () => {
    expect(refreshElapsedSuffix('脑子冒泡泡 · 总0s', view({ turnStartedAt: BASE - 87 }), BASE))
      .toBe('脑子冒泡泡 · 总0s')
    expect(refreshElapsedSuffix('跑命令 ls · 0s', view({ phase: 'tool', phaseStartedAt: BASE - 87 }), BASE))
      .toBe('跑命令 ls · 87ms')
    expect(refreshElapsedSuffix('跑命令 ls · 0ms', view({ phase: 'tool', phaseStartedAt: BASE - 999 }), BASE))
      .toBe('跑命令 ls · 999ms')
    expect(refreshElapsedSuffix('跑命令 ls · 999ms', view({ phase: 'tool', phaseStartedAt: BASE - 1_000 }), BASE))
      .toBe('跑命令 ls · 1s')
    expect(refreshElapsedSuffix('跑命令 ls · 59s', view({ phase: 'tool', phaseStartedAt: BASE - 60_000 }), BASE))
      .toBe('跑命令 ls · 1m0s')
    expect(refreshElapsedSuffix('等等 · 总0s', view({ turnStartedAt: BASE - 3_723_000 }), BASE))
      .toBe('等等 · 总1h2m')
  })

  it('handles backward clock skew, non-finite inputs, and missing optional fields gracefully', () => {
    // Clock jumped backward before the anchor: clamps cleanly to 0 rather than negative.
    expect(refreshElapsedSuffix('盘一下 · 总5s', view({ turnStartedAt: BASE + 5_000 }), BASE))
      .toBe('盘一下 · 总0s')
    expect(refreshElapsedSuffix('跑命令 ls · 5s', view({ phase: 'tool', phaseStartedAt: BASE + 5_000 }), BASE))
      .toBe('跑命令 ls · 0ms')

    // Non-finite clock or absent positive anchor: falls back to host text verbatim.
    expect(refreshElapsedSuffix('盘一下 · 总5s', view(), Number.NaN)).toBe('盘一下 · 总5s')
    expect(refreshElapsedSuffix('盘一下 · 总5s', view({ turnStartedAt: 0 }), BASE)).toBe('盘一下 · 总5s')

    // Missing `lang` on older hosts preserves the segment's existing prefix language.
    expect(
      refreshElapsedSuffix(
        'mulling · total 5s',
        { phase: 'thinking', phaseStartedAt: BASE - 5_000, turnStartedAt: BASE - 5_000 },
        BASE + 3_000,
      ),
    ).toBe('mulling · total 8s')
  })

  it('preserves localized total elapsed if a tool phase falls back to an elapsed segment', () => {
    const line = '等等 · 总5s'
    expect(
      refreshElapsedSuffix(
        line,
        view({ phase: 'tool', phaseStartedAt: BASE - 1_000, turnStartedAt: BASE - 5_000 }),
        BASE + 4_000,
      ),
    ).toBe('等等 · 总9s')
  })
})

describe('concurrent tool anchor', () => {
  it('counts the tool phase from the displayed (oldest) tool, not the newest phase start', () => {
    // Two tools overlap: the host line shows the oldest tool's 10s, while the
    // phase started when the second tool arrived. The client must use the
    // explicit tool anchor instead of phaseStartedAt.
    const line = '跑命令 sleep 10 · 10s'
    const value = view({
      phase: 'tool',
      phaseStartedAt: BASE - 5_000,
      toolStartedAt: BASE - 10_000,
    })
    expect(refreshElapsedSuffix(line, value, BASE + 2_000)).toBe('跑命令 sleep 10 · 12s')
  })

  it('falls back to phaseStartedAt when toolStartedAt is 0', () => {
    const line = '跑命令 sleep 5 · 5s'
    const value = view({
      phase: 'tool',
      phaseStartedAt: BASE - 5_000,
      toolStartedAt: 0,
    })
    expect(refreshElapsedSuffix(line, value, BASE + 2_000)).toBe('跑命令 sleep 5 · 7s')
  })
})

describe('task anchor', () => {
  it('counts thinking/waiting elapsed from the task start, not the turn start', () => {
    const line = '盘一下 · 总5s'
    const value = view({
      phase: 'thinking',
      turnStartedAt: BASE - 5_000,
      taskStartedAt: BASE - 10_000,
    })
    // An interjection opened a second turn, but the task started 10s ago.
    expect(refreshElapsedSuffix(line, value, BASE)).toBe('盘一下 · 总10s')
  })

  it('falls back to turnStartedAt when taskStartedAt is 0', () => {
    const line = '盘一下 · 总5s'
    const value = view({
      phase: 'thinking',
      turnStartedAt: BASE - 5_000,
      taskStartedAt: 0,
    })
    expect(refreshElapsedSuffix(line, value, BASE + 3_000)).toBe('盘一下 · 总8s')
  })
})
