/**
 * Simulated-DOM and lifecycle tests for the WebUI/GUI `WorkingLine` dock entry.
 *
 * Exercises the real hook-free component, its per-element `WeakMap` timer
 * registry, DockKit split-pane isolation, parent re-render stability,
 * `visibilitychange` pausing, detached-node cleanup, semantic data attributes,
 * accessibility, and localized `.tools` badge copy — all without a browser.
 * @module dsh-working-activity/tests/client-working-line
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apply, inject, WorkingLine, type WorkingLineProps } from '../src/client/index.ts'
import type { WorkingActivityView } from '../src/client/activity.ts'

const BASE = 1_700_000_000_000

interface MockTextElement {
  textContent: string
  title: string
  isConnected: boolean
  textWrites: number
  titleWrites: number
}

interface MockDocument {
  hidden: boolean
  listenerCount: number
  addEventListener: ReturnType<typeof vi.fn>
  removeEventListener: ReturnType<typeof vi.fn>
  dispatchVisibilityChange: () => void
}

function createMockElement(initialText = ''): MockTextElement {
  let text = initialText
  let title = initialText
  const el: MockTextElement = {
    isConnected: true,
    textWrites: 0,
    titleWrites: 0,
    get textContent() {
      return text
    },
    set textContent(value: string) {
      text = value
      el.textWrites += 1
    },
    get title() {
      return title
    },
    set title(value: string) {
      title = value
      el.titleWrites += 1
    },
  }
  return el
}

function installMockDocument(initialHidden = false): MockDocument {
  const listeners = new Set<() => void>()
  const doc: MockDocument = {
    hidden: initialHidden,
    get listenerCount() {
      return listeners.size
    },
    addEventListener: vi.fn((event: string, listener: () => void) => {
      if (event === 'visibilitychange') listeners.add(listener)
    }),
    removeEventListener: vi.fn((event: string, listener: () => void) => {
      if (event === 'visibilitychange') listeners.delete(listener)
    }),
    dispatchVisibilityChange() {
      for (const listener of [...listeners]) listener()
    },
  }
  vi.stubGlobal('document', doc)
  return doc
}

function activity(overrides: Partial<WorkingActivityView> = {}): WorkingActivityView {
  return {
    phase: 'thinking',
    line: '脑子冒泡泡 · 总5s',
    live: true,
    toolCount: 0,
    phaseStartedAt: BASE - 5_000,
    turnStartedAt: BASE - 5_000,
    updatedAt: BASE,
    lang: 'zh',
    ...overrides,
  }
}

interface RenderedElement {
  type: string
  /** React 18 stores `ref` directly on the ReactElement; React 19 puts it on `props.ref`. */
  ref?: ((el: HTMLElement | null) => void) | null
  props: {
    className?: string
    role?: string
    title?: string
    'aria-hidden'?: string
    'aria-label'?: string
    'aria-live'?: string
    'data-activity-phase'?: string
    'data-activity-stalled'?: string
    'data-activity-failed'?: string
    ref?: (el: HTMLElement | null) => void
    children?: unknown
  }
}

function refOf(el: RenderedElement): (node: HTMLElement | null) => void {
  const ref = el.ref ?? el.props.ref
  expect(typeof ref).toBe('function')
  return ref!
}

function renderRow(value: unknown): RenderedElement | null {
  const props = {
    useProjection: () => value,
  } as unknown as WorkingLineProps
  return WorkingLine(props) as RenderedElement | null
}

function textSpanOf(tree: RenderedElement | null): RenderedElement {
  expect(tree).not.toBeNull()
  const children = tree!.props.children as RenderedElement[]
  return children[1]!
}

function badgeOf(tree: RenderedElement | null): RenderedElement | false {
  expect(tree).not.toBeNull()
  const children = tree!.props.children as [RenderedElement, RenderedElement, RenderedElement | false]
  return children[2]
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

describe('WorkingLine rendering, a11y, i18n, and semantic attributes', () => {
  it('returns null safely for missing props, null/undefined projection, idle phase, or empty line', () => {
    expect(WorkingLine(undefined as unknown as WorkingLineProps)).toBeNull()
    expect(WorkingLine({} as unknown as WorkingLineProps)).toBeNull()
    expect(renderRow(undefined)).toBeNull()
    expect(renderRow(null)).toBeNull()
    expect(renderRow(activity({ phase: 'idle', line: 'still idle', live: false }))).toBeNull()
    expect(renderRow(activity({ phase: 'thinking', line: '' }))).toBeNull()
  })

  it('renders role="status" with aria-live="off" to avoid 1Hz screen-reader spam, plus hover title', () => {
    const view = activity({ phase: 'thinking', line: 'mulling it over · total 5s', lang: 'en' })
    const tree = renderRow(view)
    expect(tree).not.toBeNull()
    expect(tree!.type).toBe('div')
    expect(tree!.props.role).toBe('status')
    expect(tree!.props['aria-live']).toBe('off')
    expect(tree!.props['data-activity-phase']).toBe('thinking')
    expect(tree!.props['data-activity-stalled']).toBeUndefined()
    expect(tree!.props['data-activity-failed']).toBeUndefined()

    const children = tree!.props.children as [RenderedElement, RenderedElement, false]
    expect(children[0].type).toBe('span')
    expect(children[0].props['aria-hidden']).toBe('true')
    expect(children[1].type).toBe('span')
    expect(children[1].props.children).toBe(view.line)
    expect(children[1].props.title).toBe(view.line)
    expect(children[1].props['aria-live']).toBeUndefined()
    expect(children[2]).toBe(false)
  })

  it('localizes the .tools badge tooltip and aria-label for zh, en, singular, plural, and missing lang', () => {
    const zhOne = badgeOf(renderRow(activity({ lang: 'zh', toolCount: 1 })))
    expect(zhOne && zhOne.props.title).toBe('本回合 1 个工具')
    expect(zhOne && zhOne.props['aria-label']).toBe('本回合 1 个工具')

    const zhTwo = badgeOf(renderRow(activity({ lang: 'zh', toolCount: 2 })))
    expect(zhTwo && zhTwo.props.children).toBe(2)
    expect(zhTwo && zhTwo.props.title).toBe('本回合 2 个工具')
    expect(zhTwo && zhTwo.props['aria-label']).toBe('本回合 2 个工具')

    const enOne = badgeOf(renderRow(activity({ lang: 'en', toolCount: 1 })))
    expect(enOne && enOne.props.title).toBe('1 tool this turn')
    expect(enOne && enOne.props['aria-label']).toBe('1 tool this turn')

    const enTwo = badgeOf(renderRow(activity({ lang: 'en', toolCount: 2 })))
    expect(enTwo && enTwo.props.title).toBe('2 tools this turn')
    expect(enTwo && enTwo.props['aria-label']).toBe('2 tools this turn')

    const noLang = { ...activity({ toolCount: 2 }), lang: undefined } as unknown as WorkingActivityView
    const defaultBadge = badgeOf(renderRow(noLang))
    expect(defaultBadge && defaultBadge.props.title).toBe('2 tools this turn')
    expect(defaultBadge && defaultBadge.props['aria-label']).toBe('2 tools this turn')
  })

  it('exposes data-activity-stalled for approval, retry, and compaction and ignores unknown values', () => {
    for (const reason of ['approval', 'retry', 'compaction'] as const) {
      const tree = renderRow(activity({ phase: 'waiting', stalled: reason }))
      expect(tree!.props['data-activity-stalled']).toBe(reason)
    }
    const invalid = renderRow(activity({ stalled: 'unknown' as WorkingActivityView['stalled'] }))
    expect(invalid!.props['data-activity-stalled']).toBeUndefined()
  })

  it('exposes data-activity-failed from explicit failed flag or older-host ✗ prefix fallback', () => {
    const explicitFailedDone = renderRow(activity({
      phase: 'done',
      live: false,
      failed: true,
      line: '出错了 · 1 工具',
    }))
    expect(explicitFailedDone!.props['data-activity-failed']).toBe('true')

    const legacyFailedDone = renderRow(activity({
      phase: 'done',
      live: false,
      line: '✗ 运行失败 · 1 工具',
    }))
    expect(legacyFailedDone!.props['data-activity-failed']).toBe('true')

    const legacyFailedSettledTool = renderRow(activity({
      phase: 'thinking',
      live: true,
      line: '✗ 跑个命令 npm test · 887ms',
    }))
    expect(legacyFailedSettledTool!.props['data-activity-failed']).toBe('true')

    const normalDone = renderRow(activity({
      phase: 'done',
      live: false,
      line: '搞定 ✓ · 1 工具',
    }))
    expect(normalDone!.props['data-activity-failed']).toBeUndefined()
  })
})

describe('WorkingLine ref lifecycle, multi-pane isolation, and visibility pause', () => {
  let mockDoc: MockDocument
  const mountedRefs: Array<{ ref: (el: HTMLElement | null) => void; el: MockTextElement }> = []

  function attach(tree: RenderedElement | null, el: MockTextElement): (el: HTMLElement | null) => void {
    const ref = refOf(textSpanOf(tree))
    ref(el as unknown as HTMLElement)
    mountedRefs.push({ ref, el })
    return ref
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(BASE)
    mockDoc = installMockDocument(false)
    mountedRefs.length = 0
  })

  afterEach(async () => {
    for (const item of mountedRefs) {
      item.el.isConnected = false
      item.ref(null)
    }
    mountedRefs.length = 0
    await flushMicrotasks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('ticks two simultaneous split-pane WorkingLine elements independently without colliding', async () => {
    const elA = createMockElement()
    const elB = createMockElement()

    const refA = attach(
      renderRow(activity({ phase: 'thinking', line: '脑子冒泡泡 · 总5s', turnStartedAt: BASE - 5_000 })),
      elA,
    )
    const refB = attach(
      renderRow(activity({ phase: 'tool', line: 'running pytest · 1s', phaseStartedAt: BASE - 1_000, lang: 'en' })),
      elB,
    )

    expect(vi.getTimerCount()).toBe(2)
    expect(mockDoc.listenerCount).toBe(1)
    expect(elA.textContent).toBe('脑子冒泡泡 · 总5s')
    expect(elA.title).toBe('脑子冒泡泡 · 总5s')
    expect(elB.textContent).toBe('running pytest · 1s')
    expect(elB.title).toBe('running pytest · 1s')

    vi.advanceTimersByTime(3_000)
    expect(elA.textContent).toBe('脑子冒泡泡 · 总8s')
    expect(elA.title).toBe('脑子冒泡泡 · 总8s')
    expect(elB.textContent).toBe('running pytest · 4s')
    expect(elB.title).toBe('running pytest · 4s')

    // Unmounting pane A stops only pane A; pane B keeps ticking and listener stays active.
    refA(null)
    await flushMicrotasks()
    expect(vi.getTimerCount()).toBe(1)
    expect(mockDoc.listenerCount).toBe(1)

    vi.advanceTimersByTime(2_000)
    expect(elA.textContent).toBe('脑子冒泡泡 · 总8s')
    expect(elB.textContent).toBe('running pytest · 6s')

    // Unmounting pane B leaves 0 timers and detaches the visibilitychange listener.
    refB(null)
    await flushMicrotasks()
    expect(vi.getTimerCount()).toBe(0)
    expect(mockDoc.listenerCount).toBe(0)
  })

  it('updates activity in place across same-el parent re-renders without recreating setInterval', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval')
    const el = createMockElement()

    // Initial mount
    const ref1 = attach(
      renderRow(activity({ phase: 'thinking', line: '脑子冒泡泡 · 总5s', turnStartedAt: BASE - 5_000 })),
      el,
    )
    expect(setIntervalSpy).toHaveBeenCalledTimes(1)
    expect(clearIntervalSpy).toHaveBeenCalledTimes(0)

    // Direct same-el re-render (e.g., parent state change)
    const ref2 = attach(
      renderRow(activity({ phase: 'thinking', line: '⏵ 正在看代码 · 总5s', turnStartedAt: BASE - 5_000 })),
      el,
    )
    expect(setIntervalSpy).toHaveBeenCalledTimes(1)
    expect(clearIntervalSpy).toHaveBeenCalledTimes(0)
    expect(el.textContent).toBe('⏵ 正在看代码 · 总5s')
    expect(el.title).toBe('⏵ 正在看代码 · 总5s')

    // React 18 inline-ref commit sequence: prevRef(null) synchronously followed by nextRef(el)
    ref1(null)
    ref2(null)
    attach(
      renderRow(activity({ phase: 'tool', line: '跑命令 vitest · 0s', phaseStartedAt: BASE })),
      el,
    )
    await flushMicrotasks()
    expect(setIntervalSpy).toHaveBeenCalledTimes(1)
    expect(clearIntervalSpy).toHaveBeenCalledTimes(0)
    expect(vi.getTimerCount()).toBe(1)

    vi.advanceTimersByTime(2_000)
    expect(el.textContent).toBe('跑命令 vitest · 2s')
    expect(el.title).toBe('跑命令 vitest · 2s')
  })

  it('clears the interval immediately when live transitions from true to false on the same element', () => {
    const el = createMockElement()

    attach(
      renderRow(activity({ phase: 'thinking', line: '脑子冒泡泡 · 总5s', live: true })),
      el,
    )
    expect(vi.getTimerCount()).toBe(1)
    expect(mockDoc.listenerCount).toBe(1)

    // Transition to settled `done` on the same DOM element
    attach(
      renderRow(activity({ phase: 'done', line: '搞定 ✓ · 2 工具 · 想5s 干3s', live: false, toolCount: 2 })),
      el,
    )
    expect(vi.getTimerCount()).toBe(0)
    expect(mockDoc.listenerCount).toBe(0)
    expect(el.textContent).toBe('搞定 ✓ · 2 工具 · 想5s 干3s')
    expect(el.title).toBe('搞定 ✓ · 2 工具 · 想5s 干3s')
  })

  it('automatically stops and prunes timers for disconnected elements (isConnected === false)', () => {
    const el = createMockElement()

    attach(
      renderRow(activity({ phase: 'thinking', line: '脑子冒泡泡 · 总5s', turnStartedAt: BASE - 5_000 })),
      el,
    )
    expect(vi.getTimerCount()).toBe(1)
    expect(mockDoc.listenerCount).toBe(1)

    // Element removed externally without ref(null) being invoked
    el.isConnected = false
    const writesBefore = el.textWrites
    vi.advanceTimersByTime(1_000)

    expect(el.textWrites).toBe(writesBefore)
    expect(vi.getTimerCount()).toBe(0)
    expect(mockDoc.listenerCount).toBe(0)
  })

  it('pauses DOM writes while document.hidden is true and repaints immediately on visibilitychange', () => {
    const el = createMockElement()

    attach(
      renderRow(activity({ phase: 'thinking', line: '脑子冒泡泡 · 总5s', turnStartedAt: BASE - 5_000 })),
      el,
    )
    expect(el.textContent).toBe('脑子冒泡泡 · 总5s')
    expect(mockDoc.listenerCount).toBe(1)

    // Hide the tab and advance 5 seconds: zero DOM writes while hidden
    mockDoc.hidden = true
    const textWritesWhileHiddenStart = el.textWrites
    const titleWritesWhileHiddenStart = el.titleWrites
    vi.advanceTimersByTime(5_000)

    expect(el.textWrites).toBe(textWritesWhileHiddenStart)
    expect(el.titleWrites).toBe(titleWritesWhileHiddenStart)
    expect(el.textContent).toBe('脑子冒泡泡 · 总5s')

    // Become visible again: immediately refreshes without waiting for the next 1s tick
    mockDoc.hidden = false
    mockDoc.dispatchVisibilityChange()

    expect(el.textContent).toBe('脑子冒泡泡 · 总10s')
    expect(el.title).toBe('脑子冒泡泡 · 总10s')
    expect(el.textWrites).toBe(textWritesWhileHiddenStart + 1)
    expect(el.titleWrites).toBe(titleWritesWhileHiddenStart + 1)
  })

  it('leaves failed settled tool lines (✗) static while live and still syncs title', () => {
    const el = createMockElement()
    const failedLine = '✗ 跑个命令 npm test · 887ms'

    attach(
      renderRow(activity({ phase: 'thinking', live: true, line: failedLine, failed: true })),
      el,
    )
    expect(el.textContent).toBe(failedLine)
    expect(el.title).toBe(failedLine)
    const writesAfterMount = el.textWrites

    vi.advanceTimersByTime(3_000)
    expect(el.textContent).toBe(failedLine)
    expect(el.title).toBe(failedLine)
    // No redundant DOM mutations when the formatted string does not change
    expect(el.textWrites).toBe(writesAfterMount)
  })

  it('skips initial DOM write if mounted while hidden, and prunes disconnected nodes on visibilitychange', () => {
    mockDoc.hidden = true
    const elVisible = createMockElement('stale')
    const elDetached = createMockElement('stale')

    attach(
      renderRow(activity({ phase: 'thinking', line: '脑子冒泡泡 · 总5s', turnStartedAt: BASE - 5_000 })),
      elVisible,
    )
    attach(
      renderRow(activity({ phase: 'thinking', line: '盘一下 · 总2s', turnStartedAt: BASE - 2_000 })),
      elDetached,
    )
    expect(elVisible.textWrites).toBe(0)
    expect(elDetached.textWrites).toBe(0)
    expect(vi.getTimerCount()).toBe(2)

    elDetached.isConnected = false
    vi.advanceTimersByTime(4_000)
    // Disconnected element is cleaned up even while hidden; connected element does zero writes.
    expect(vi.getTimerCount()).toBe(1)
    expect(elVisible.textWrites).toBe(0)

    mockDoc.hidden = false
    mockDoc.dispatchVisibilityChange()
    expect(elVisible.textContent).toBe('脑子冒泡泡 · 总9s')
    expect(elVisible.title).toBe('脑子冒泡泡 · 总9s')
    expect(elDetached.textWrites).toBe(0)
  })

  it('stops timers synchronously when ref(null) is called on an already-disconnected element', () => {
    const el = createMockElement()
    const ref = attach(
      renderRow(activity({ phase: 'thinking', line: '脑子冒泡泡 · 总5s', turnStartedAt: BASE - 5_000 })),
      el,
    )
    expect(vi.getTimerCount()).toBe(1)
    expect(mockDoc.listenerCount).toBe(1)

    el.isConnected = false
    ref(null)
    // No microtask flush required when already disconnected
    expect(vi.getTimerCount()).toBe(0)
    expect(mockDoc.listenerCount).toBe(0)
  })
})

describe('client dock registration and stylesheet contracts', () => {
  it('registers WorkingLine into conversation.input.dock at id activity, order 15', () => {
    expect(inject).toEqual(['slots'])
    const registered: Array<{ options: Record<string, unknown>; component: unknown }> = []
    const disposer = vi.fn()
    const stubCtx = {
      slots: {
        inject: vi.fn((slot: string, factory: () => unknown) => {
          expect(slot).toBe('conversation.input.dock')
          return factory()
        }),
        register: vi.fn((options: Record<string, unknown>, component: unknown) => {
          registered.push({ options, component })
          return disposer
        }),
      },
    }
    apply(stubCtx as unknown as Parameters<typeof apply>[0])
    expect(registered).toHaveLength(1)
    expect(registered[0]).toEqual({
      options: {
        name: 'conversation.input.dock',
        id: 'activity',
        order: 15,
        registrant: 'dsh-working-activity',
      },
      component: WorkingLine,
    })
  })

  it('keeps tabular-nums, dedicated waiting keyframes, state hooks, reduced-motion, mobile media, and var() fallbacks', () => {
    const cssPath = resolve(fileURLToPath(new URL('../src/client/WorkingLine.module.css', import.meta.url)))
    const cssText = readFileSync(cssPath, 'utf8')

    // Balanced-parenthesis extractor: visits BOTH outer and nested `var(...)` calls.
    const extractVarCalls = (source: string): Array<{ token: string; fallback: string | undefined }> => {
      const calls: Array<{ token: string; fallback: string | undefined }> = []
      let pos = 0
      while (pos < source.length) {
        const idx = source.indexOf('var(', pos)
        if (idx === -1) break
        const open = idx + 3
        let depth = 0
        let close = -1
        for (let i = open; i < source.length; i += 1) {
          const ch = source[i]
          if (ch === '(') depth += 1
          else if (ch === ')') {
            depth -= 1
            if (depth === 0) {
              close = i
              break
            }
          }
        }
        expect(close, `unclosed var( at offset ${idx}`).toBeGreaterThan(open)
        const inner = source.slice(open + 1, close)
        let innerDepth = 0
        let commaIdx = -1
        for (let i = 0; i < inner.length; i += 1) {
          const ch = inner[i]
          if (ch === '(') innerDepth += 1
          else if (ch === ')') innerDepth -= 1
          else if (ch === ',' && innerDepth === 0) {
            commaIdx = i
            break
          }
        }
        const token = (commaIdx === -1 ? inner : inner.slice(0, commaIdx)).trim()
        const fallback = commaIdx === -1 ? undefined : inner.slice(commaIdx + 1).trim()
        calls.push({ token, fallback })
        // Advance just past `var(` so nested `var(...)` inside the fallback is also inspected.
        pos = open + 1
      }
      return calls
    }

    const varCalls = extractVarCalls(cssText)
    expect(varCalls.length).toBeGreaterThan(0)
    for (const call of varCalls) {
      expect(call.token, `unexpected var() token: ${call.token}`).toMatch(/^--[a-z0-9-]+$/)
      expect(call.fallback, `var(${call.token}) must declare a non-empty fallback`).toBeTruthy()
    }
    // Verify nested fallback `var(--dsw-alias-label-primary, var(--dsw-alias-label-secondary, #667085))`
    // parsed both outer and inner calls cleanly.
    const approvalPrimary = varCalls.find(c => c.token === '--dsw-alias-label-primary')
    expect(approvalPrimary?.fallback).toBe('var(--dsw-alias-label-secondary, #667085)')
    expect(varCalls.some(c => c.token === '--dsw-alias-label-secondary' && c.fallback === '#667085')).toBe(true)

    expect(cssText).toContain('font-variant-numeric: tabular-nums')
    expect(cssText).toContain('working-pulse-subtle')
    expect(cssText).toContain("[data-activity-stalled]")
    expect(cssText).toContain("[data-activity-failed='true']")
    expect(cssText).toContain('@media (prefers-reduced-motion: reduce)')
    // Reduced-motion waiting dim rule must NOT dim stalled amber indicators.
    expect(cssText).toContain(".line[data-activity-phase='waiting']:not([data-activity-stalled])")
    expect(cssText).toContain('@media (max-width: 480px)')
  })
})
