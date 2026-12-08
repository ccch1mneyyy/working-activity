/**
 * Forward-compatible lookup of `appendPluginRecord` / `pluginRecordOf`.
 *
 * On DSH 0.2.0–0.2.2 both live on `@deepseek-ai/dsh-session`. On DSH 0.2.3+
 * the runtime store splits out into `@deepseek-ai/dsh-session-store` and both
 * helpers move there. Probing `@deepseek-ai/dsh-session` first and falling back
 * to `@deepseek-ai/dsh-session-store` via `createRequire` keeps one build
 * writing and validating ignorable plugin records across every host corridor.
 * @module dsh-working-activity/compat/session-store
 */

import { createRequire } from 'node:module'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import * as dshSession from '@deepseek-ai/dsh-session'

const SESSION_STORE_PACKAGE = '@deepseek-ai/dsh-session-store'

/** Durable ignorable plugin-record writer (`dsh-session` on 0.2.0–0.2.2, `dsh-session-store` on 0.2.3+). */
export type PluginRecordAppender = (session: Session, type: string, data: unknown) => unknown

/** Durable ignorable plugin-record reader (`dsh-session` on 0.2.0–0.2.2, `dsh-session-store` on 0.2.3+). */
export type PluginRecordReader = (event: SessionEvent) => { type: string; data: unknown } | undefined

/** Structural subset of the exports shared by `dsh-session` and `dsh-session-store`. */
export interface SessionPluginRecordExports {
  readonly appendPluginRecord?: PluginRecordAppender
  readonly pluginRecordOf?: PluginRecordReader
}

function loadSessionStoreExports(): SessionPluginRecordExports | undefined {
  const anchors = [import.meta.url, process.argv[1]].filter(
    (anchor): anchor is string => typeof anchor === 'string' && anchor.length > 0,
  )
  for (const anchor of anchors) {
    try {
      const req = createRequire(anchor)
      const mod = req(SESSION_STORE_PACKAGE) as SessionPluginRecordExports | undefined
      if (mod !== undefined && (typeof mod.appendPluginRecord === 'function' || typeof mod.pluginRecordOf === 'function')) {
        return mod
      }
    } catch {
      // Package absent on <= 0.2.2 hosts or anchor unresolvable — try next anchor.
    }
  }
  return undefined
}

/**
 * Resolve `appendPluginRecord` and `pluginRecordOf` from `@deepseek-ai/dsh-session`,
 * falling back to `@deepseek-ai/dsh-session-store` when absent (DSH 0.2.3+).
 */
export function resolvePluginRecordHelpers(
  primary: SessionPluginRecordExports = dshSession as SessionPluginRecordExports,
  fallbackLoader: () => SessionPluginRecordExports | undefined = loadSessionStoreExports,
): {
  readonly appendPluginRecord: PluginRecordAppender | undefined
  readonly pluginRecordOf: PluginRecordReader | undefined
} {
  let appendPluginRecord = typeof primary.appendPluginRecord === 'function'
    ? primary.appendPluginRecord
    : undefined
  let pluginRecordOf = typeof primary.pluginRecordOf === 'function'
    ? primary.pluginRecordOf
    : undefined
  if (appendPluginRecord === undefined || pluginRecordOf === undefined) {
    const fallback = fallbackLoader()
    if (fallback !== undefined) {
      if (appendPluginRecord === undefined && typeof fallback.appendPluginRecord === 'function') {
        appendPluginRecord = fallback.appendPluginRecord
      }
      if (pluginRecordOf === undefined && typeof fallback.pluginRecordOf === 'function') {
        pluginRecordOf = fallback.pluginRecordOf
      }
    }
  }
  return { appendPluginRecord, pluginRecordOf }
}
