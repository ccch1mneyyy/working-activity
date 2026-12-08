/**
 * Config-parsing tests: the pi-style `working-activity.json` shape —
 * frames / customPhrases / customActions / mode / features and the
 * featureOn gate.
 * @module @deepseek-ai/dsh-working-activity/tests/config
 */

import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_ACTIVITY_CONFIG, FEATURE_FLAGS, featureLabel, featureOn, normalizeThresholds, parseWorkingActivityConfig,
} from '../src/config.ts'
import { setLangOverride } from '../src/lang.ts'

afterEach(() => setLangOverride('auto'))

describe('parseWorkingActivityConfig', () => {
  it('parses a full valid config', () => {
    const { config, raw } = parseWorkingActivityConfig(JSON.stringify({
      frames: 'whale-bubbles',
      mode: 'minimal',
      features: { rareEggs: false, cost: true },
      customPhrases: ['自定义一条', '', '另一条'],
      customActions: { my_tool: ['干我的活', '  '] },
      narrate: false,
    }))
    expect(config.frames).toBe('whale-bubbles')
    expect(config.mode).toBe('minimal')
    expect(config.features).toEqual({ rareEggs: false, cost: true })
    expect(config.customPhrases).toEqual(['自定义一条', '另一条'])
    expect(config.customActions).toEqual({ my_tool: ['干我的活'] })
    expect(config.narrate).toBe(false)
    expect(raw.frames).toBe('whale-bubbles')
  })

  it('parses the HUD switches and thresholds', () => {
    const { config } = parseWorkingActivityConfig(JSON.stringify({
      hud: false,
      contextWarnAt: 70,
      contextDangerAt: 90,
    }))
    expect(config.hud).toBe(false)
    expect(config.contextWarnAt).toBe(70)
    expect(config.contextDangerAt).toBe(90)
  })

  it('rejects an unknown frames value (falls back to default)', () => {
    const { config } = parseWorkingActivityConfig('{"frames":"no-such-preset"}')
    expect(config.frames).toBe(DEFAULT_ACTIVITY_CONFIG.frames)
  })

  it('accepts random frames', () => {
    const { config } = parseWorkingActivityConfig('{"frames":"random"}')
    expect(config.frames).toBe('random')
  })

  it('rejects invalid mode and non-boolean features', () => {
    const { config } = parseWorkingActivityConfig('{"mode":"turbo","features":{"rareEggs":"yes"}}')
    expect(config.mode).toBeUndefined()
    expect(config.features).toBeUndefined()
  })

  it('reports a localized error for a non-object root and for bad JSON', () => {
    setLangOverride('zh')
    expect(parseWorkingActivityConfig('"hi"').error).toBe('配置根节点必须是 JSON 对象')
    setLangOverride('en')
    expect(parseWorkingActivityConfig('"hi"').error).toBe('Config root must be a JSON object')
    expect(parseWorkingActivityConfig('{oops').error).toBeDefined()
  })

  it('provides localized feature labels for every flag', () => {
    for (const flag of FEATURE_FLAGS) {
      expect(featureLabel(flag, 'zh').length).toBeGreaterThan(0)
      expect(featureLabel(flag, 'en').length).toBeGreaterThan(0)
      expect(featureLabel(flag, 'en')).not.toMatch(/\p{Script=Han}/u)
    }
  })

  it('clamps danger threshold below warn threshold', () => {
    const { config } = parseWorkingActivityConfig('{"contextWarnAt":90,"contextDangerAt":50}')
    expect(config.contextDangerAt).toBe(90)
  })
})

describe('normalizeThresholds', () => {
  it('leaves sane thresholds untouched', () => {
    const cfg = normalizeThresholds({ contextWarnAt: 70, contextDangerAt: 90 })
    expect(cfg.contextDangerAt).toBe(90)
  })
})

describe('featureOn', () => {
  it('explicit features win over mode', () => {
    const config = { mode: 'minimal' as const, features: { rareEggs: true } }
    expect(featureOn(config, 'rareEggs')).toBe(true)
    expect(featureOn(config, 'weekend')).toBe(false)
  })

  it('keeps context pressure on in minimal mode', () => {
    expect(featureOn({ mode: 'minimal' as const }, 'context')).toBe(true)
    expect(featureOn({ mode: 'minimal' as const }, 'todos')).toBe(false)
  })

  it('cost is always on', () => {
    // `cost` (and `shimmer`) are pi-extension-only surfaces: the DSH line has
    // neither, so the flag list must not accept them — a parsed-but-ignored
    // switch is a silently broken user config.
    expect(FEATURE_FLAGS).not.toContain('cost')
    expect(FEATURE_FLAGS).not.toContain('shimmer')
    // The DSH HUD switches are real: every one must reach the tracker gate.
    for (const flag of ['context', 'todos', 'jobs', 'subagents', 'team', 'goal', 'plan', 'queue'] as const) {
      expect(FEATURE_FLAGS).toContain(flag)
    }
  })

  it('lively defaults everything on', () => {
    expect(featureOn({ mode: 'lively' as const }, 'holidays')).toBe(true)
    expect(featureOn({}, 'holidays')).toBe(true)
  })
})
