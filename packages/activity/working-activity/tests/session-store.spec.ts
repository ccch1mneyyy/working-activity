/**
 * Forward-compat lookup tests for `appendPluginRecord` / `pluginRecordOf`
 * across `@deepseek-ai/dsh-session` (0.2.0–0.2.2) and
 * `@deepseek-ai/dsh-session-store` (0.2.3-alpha.4+).
 * @module dsh-working-activity/tests/session-store
 */

import { describe, expect, it, vi } from 'vitest'
import { resolvePluginRecordHelpers, sessionStoreResolutionAnchors } from '../src/compat/session-store.ts'

describe('resolvePluginRecordHelpers', () => {
  it('prefers primary @deepseek-ai/dsh-session exports without invoking fallback loader', () => {
    const append = vi.fn()
    const read = vi.fn()
    const fallback = vi.fn()

    const resolved = resolvePluginRecordHelpers(
      { appendPluginRecord: append, pluginRecordOf: read },
      fallback,
    )
    expect(resolved.appendPluginRecord).toBe(append)
    expect(resolved.pluginRecordOf).toBe(read)
    expect(fallback).not.toHaveBeenCalled()
  })

  it('falls back to @deepseek-ai/dsh-session-store when primary omits helpers (DSH 0.2.3+)', () => {
    const storeAppend = vi.fn()
    const storeRead = vi.fn()
    const fallback = vi.fn(() => ({
      appendPluginRecord: storeAppend,
      pluginRecordOf: storeRead,
    }))

    const resolved = resolvePluginRecordHelpers({}, fallback)
    expect(resolved.appendPluginRecord).toBe(storeAppend)
    expect(resolved.pluginRecordOf).toBe(storeRead)
    expect(fallback).toHaveBeenCalledTimes(1)
  })

  it('fills only missing helpers when primary provides a partial surface', () => {
    const primaryRead = vi.fn()
    const storeAppend = vi.fn()
    const storeRead = vi.fn()

    const resolved = resolvePluginRecordHelpers(
      { pluginRecordOf: primaryRead },
      () => ({ appendPluginRecord: storeAppend, pluginRecordOf: storeRead }),
    )
    expect(resolved.appendPluginRecord).toBe(storeAppend)
    expect(resolved.pluginRecordOf).toBe(primaryRead)
  })

  it('returns undefined cleanly on legacy 0.1.x corridors exporting neither', () => {
    const resolved = resolvePluginRecordHelpers({}, () => undefined)
    expect(resolved.appendPluginRecord).toBeUndefined()
    expect(resolved.pluginRecordOf).toBeUndefined()
  })

  it('includes the resolved @deepseek-ai/dsh-session package anchor for pnpm/Windows strict shims', () => {
    const anchors = sessionStoreResolutionAnchors()
    expect(anchors.length).toBeGreaterThanOrEqual(2)
    expect(anchors.some(anchor => anchor.includes('dsh-session'))).toBe(true)
  })
})
