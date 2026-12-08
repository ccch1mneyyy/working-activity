/**
 * Copy-pool and formatter tests for the working-activity phrases module.
 * @module @deepseek-ai/dsh-working-activity/tests/phrases
 */

import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import {
  actionFor, EN_FALLBACK_ACTIONS, EN_NIGHT_PHRASES, EN_THINKING_TIERS,
  fmtDuration, isGitTool, isNight, NIGHT_PHRASES, pickPhrase, thinkingPhrase,
  THINKING_TIERS, waitingPhrase,
} from '../src/phrases.ts'
import { setLangOverride } from '../src/lang.ts'

// Deterministic language: the ambient machine may have DSH_TUI_LANG or a
// persisted ~/.dsh-tui/lang.json (the user's own prefs), which would flip
// the pools mid-suite. Pin zh for the legacy assertions and reset after.
beforeEach(() => setLangOverride('zh'))
afterEach(() => setLangOverride('auto'))

describe('pickPhrase', () => {
  it('returns entries from the pool and avoids the previous one', () => {
    const pool = ['a', 'b', 'c'] as const
    for (let i = 0; i < 50; i++) {
      expect(pool).toContain(pickPhrase(pool, 'a'))
    }
  })

  it('throws on an empty pool', () => {
    expect(() => pickPhrase([])).toThrow(/non-empty/)
  })
})

describe('thinkingPhrase', () => {
  it('returns a phrase for fresh thinking', () => {
    const phrase = thinkingPhrase(0)
    expect(phrase.length).toBeGreaterThan(0)
  })

  it('mixes night copy into the base pool at night', () => {
    const phrases = new Set<string>()
    for (let i = 0; i < 200; i++) {
      phrases.add(thinkingPhrase(0, undefined, true))
    }
    expect(phrases.size).toBeGreaterThan(10)
  })

  it('switches to the 30s, 60s, and 300s long-thinking tiers as elapsed grows', () => {
    const tier30 = new Set(THINKING_TIERS[0]!.pool)
    const tier60 = new Set(THINKING_TIERS[1]!.pool)
    const tier300 = new Set(THINKING_TIERS[2]!.pool)
    for (let seed = 0; seed < 30; seed++) {
      expect(tier30.has(thinkingPhrase(31_000, undefined, false, undefined, { seed, slot: 0 }))).toBe(true)
      expect(tier60.has(thinkingPhrase(61_000, undefined, false, undefined, { seed, slot: 0 }))).toBe(true)
      expect(tier300.has(thinkingPhrase(301_000, undefined, false, undefined, { seed, slot: 0 }))).toBe(true)
    }
    setLangOverride('en')
    const en30 = new Set(EN_THINKING_TIERS[0]!.pool)
    const en60 = new Set(EN_THINKING_TIERS[1]!.pool)
    const en300 = new Set(EN_THINKING_TIERS[2]!.pool)
    for (let seed = 0; seed < 30; seed++) {
      expect(en30.has(thinkingPhrase(31_000, undefined, false, undefined, { seed, slot: 0 }))).toBe(true)
      expect(en60.has(thinkingPhrase(61_000, undefined, false, undefined, { seed, slot: 0 }))).toBe(true)
      expect(en300.has(thinkingPhrase(301_000, undefined, false, undefined, { seed, slot: 0 }))).toBe(true)
    }
  })

  it('still mixes night copy when customPhrases are configured', () => {
    const zhSeen = new Set<string>()
    for (let seed = 0; seed < 500; seed++) {
      zhSeen.add(thinkingPhrase(0, undefined, true, ['自定义夜猫子'], { seed, slot: 0 }))
    }
    expect(zhSeen).toContain('自定义夜猫子')
    expect(NIGHT_PHRASES.some(p => zhSeen.has(p))).toBe(true)

    setLangOverride('en')
    const enSeen = new Set<string>()
    for (let seed = 0; seed < 500; seed++) {
      enSeen.add(thinkingPhrase(0, undefined, true, ['custom night'], { seed, slot: 0 }))
    }
    expect(enSeen).toContain('custom night')
    expect(EN_NIGHT_PHRASES.some(p => enSeen.has(p))).toBe(true)
  })
})

describe('actionFor', () => {
  it('maps known tool names to playful verbs (including pwsh)', () => {
    expect(actionFor('bash')).toMatch(/跑|命令|敲|终端|执行|bash/)
    expect(actionFor('pwsh')).toMatch(/跑|命令|敲|终端|执行|bash/)
    expect(actionFor('read_file')).toMatch(/读|看|翻|瞄|康/)
  })

  it('falls back for unknown tools', () => {
    const verb = actionFor('mystery_tool_xyz')
    expect(verb.length).toBeGreaterThan(0)
  })

  it('prefers exact-name custom pools', () => {
    expect(actionFor('my_deploy', { my_deploy: ['部署一下'] })).toBe('部署一下')
  })
})

describe('isGitTool', () => {
  it('matches git tool names directly', () => {
    expect(isGitTool('git_commit')).toBe(true)
    expect(isGitTool('gh')).toBe(true)
  })

  it('detects git inside shell commands (including exec/run and args.cmd)', () => {
    expect(isGitTool('bash', { command: 'git status' })).toBe(true)
    expect(isGitTool('exec', { command: 'git diff' })).toBe(true)
    expect(isGitTool('run', { cmd: 'git log -n 5' })).toBe(true)
    expect(isGitTool('pwsh', { cmd: 'git status' })).toBe(true)
    expect(isGitTool('bash', { command: 'npm test' })).toBe(false)
    expect(isGitTool('bash', {})).toBe(false)
  })
})

describe('fmtDuration', () => {
  it('formats seconds, minutes, and hours', () => {
    expect(fmtDuration(0)).toBe('0s')
    expect(fmtDuration(999)).toBe('0s')
    expect(fmtDuration(1000)).toBe('1s')
    expect(fmtDuration(83_000)).toBe('1m23s')
    expect(fmtDuration(3_660_000)).toBe('1h1m')
  })
})

describe('isNight', () => {
  it('detects the 00:00–06:00 window', () => {
    expect(isNight(0)).toBe(true)
    expect(isNight(3)).toBe(true)
    expect(isNight(5)).toBe(true)
    expect(isNight(6)).toBe(false)
    expect(isNight(12)).toBe(false)
    expect(isNight(23)).toBe(false)
  })
})

describe('English pools', () => {
  it('draws playful English thinking phrases without Han', () => {
    setLangOverride('en')
    const phrases = new Set<string>()
    for (let i = 0; i < 80; i++) {
      const phrase = thinkingPhrase(0)
      expect(phrase).not.toMatch(/\p{Script=Han}/u)
      phrases.add(phrase)
    }
    expect(phrases.size).toBeGreaterThan(5)
  })

  it('draws English waiting phrases without Han', () => {
    setLangOverride('en')
    const phrases = new Set<string>()
    for (let i = 0; i < 40; i++) {
      const phrase = waitingPhrase()
      expect(phrase).not.toMatch(/\p{Script=Han}/u)
      phrases.add(phrase)
    }
    expect(phrases.size).toBeGreaterThan(5)
  })

  it('maps tools and all parity aliases to dedicated English verbs without fallback', () => {
    setLangOverride('en')
    const fallbacks = new Set(EN_FALLBACK_ACTIONS)
    const aliases = [
      'bash', 'pwsh', 'read_file', 'web_search',
      'ffgrep', 'fffind', 'search-layer', 'get_search_content',
      'batch_web_fetch', 'agent_browser', 'chrome_devtools',
    ]
    for (const tool of aliases) {
      const verb = actionFor(tool, undefined, { seed: 42, slot: 0 })
      expect(verb, `${tool} should not have Han`).not.toMatch(/\p{Script=Han}/u)
      expect(fallbacks.has(verb), `${tool} fell back to generic verb "${verb}"`).toBe(false)
    }
    expect(actionFor('mystery_tool_xyz')).not.toMatch(/\p{Script=Han}/u)
  })

  it('keeps user custom pools verbatim in English mode', () => {
    setLangOverride('en')
    expect(actionFor('my_deploy', { my_deploy: ['部署一下'] })).toBe('部署一下')
  })

  it('switches back to zh pools when the language flips', () => {
    setLangOverride('en')
    const enVerb = actionFor('read_file')
    expect(enVerb).not.toMatch(/\p{Script=Han}/u)
    setLangOverride('zh')
    expect(actionFor('read_file')).toMatch(/读|看|翻|瞄|康/)
  })
})
