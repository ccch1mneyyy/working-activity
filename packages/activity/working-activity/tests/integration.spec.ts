/**
 * Full-loop integration: a scripted mock model drives the REAL working-activity
 * plugin through the agent loop. Only the model is mocked; the plugin, the
 * session log, and the append guard are real. This is the regression net for
 * the synchronous-append reentry bug and for the current ignorable plugin-record
 * publishing path: snapshots deferred into a microtask must land for every
 * phase transition, including fast tools.
 * @module @deepseek-ai/dsh-working-activity/tests/integration
 */

import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId, type SessionEvent } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import * as WorkingActivity from '../src/index'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { MockAdapter, textResponse, toolCallResponse } from './mock-adapter'
import { setLangOverride } from '../src/lang.ts'
import { resolvePluginRecordHelpers } from '../src/compat/session-store.ts'

// `pluginRecordOf` left `dsh-session` for `dsh-session-store` in DSH 0.3.0; read
// records through the plugin's own resolver so the suite follows either host.
const pluginRecordOf = resolvePluginRecordHelpers().pluginRecordOf!

// Deterministic language: the ambient machine may carry DSH_TUI_LANG or a
// persisted ~/.dsh-tui/lang.json. The zh assertions below need zh pinned.
beforeEach(() => setLangOverride('zh'))
afterEach(() => setLangOverride('auto'))

/** Wire-narrowed view of the published snapshot (host merge not needed here). */
interface ActivitySnapshot {
  phase: string
  line: string
  label?: string
  detail?: string
  phrase?: string
  toolCount: number
  turnElapsedMs: number
  phaseStartedAt: number
}

/**
 * Published snapshots in either durable spelling: the current ignorable
 * `plugin:working-activity/status` record on 0.2.x, or the legacy
 * `activity/status` event older corridors still write.
 */
function activityEvents(log: readonly SessionEvent[]): Array<SessionEvent & { data: ActivitySnapshot }> {
  const events: Array<SessionEvent & { data: ActivitySnapshot }> = []
  for (const event of log) {
    if (event.type === 'activity/status') {
      events.push(event as unknown as SessionEvent & { data: ActivitySnapshot })
      continue
    }
    const record = pluginRecordOf(event)
    if (record?.type === 'plugin:working-activity/status') {
      events.push({ ...event, data: record.data } as unknown as SessionEvent & { data: ActivitySnapshot })
    }
  }
  return events
}

async function harness(adapter: MockAdapter): Promise<Context> {
  const ctx = new Context()
  await mountAgentLoopTestDependencies(ctx)
  // AgentLoop rejects an `agents` key from DSH 0.2.3-alpha.4 (published as 0.3.0).
  await ctx.plugin(AgentLoop, {})
  // Publish is opt-in in the shipped default (see Config.publish); these
  // integration tests exist to cover the publishing path, so enable it.
  // `lang: 'zh'` pins the copy through the plugin config (the ambient
  // machine may otherwise resolve en from the env/file/locale chain).
  await ctx.plugin(WorkingActivity, { publish: true, lang: 'zh' })
  // A real tool for the scripted tool call (bash is not composed here).
  ctx.tools.register(defineTool({
    name: 'mock_ls',
    description: 'List files (mock)',
    parameters: { path: { type: 'string' } },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute() {
      return 'file-a.txt'
    },
  }))
  ctx.tools.register(defineTool({
    name: 'mock_fail',
    description: 'Always fails (mock)',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute() {
      throw new Error('mock failure')
    },
  }))
  ctx.llm.registerAdapter(['mock'], adapter)
  return ctx
}

function waitForIdle(ctx: Context, agent: Agent): Promise<void> {
  return new Promise((resolve) => {
    const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
      if (subject === agent && status === 'idle') {
        dispose()
        resolve()
      }
    })
  })
}

/** Drain publish microtasks after the turn settles (append happens in a microtask). */
async function flushPublishes(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 20))
}

describe('working-activity through the agent loop', () => {
  it('publishes tool-phase lines during a tool call and a done summary at turn end', async () => {
    // Responses are consumed in call order: the first model call must be the
    // tool call so the tool phase actually happens.
    const adapter = new MockAdapter([
      toolCallResponse('call-1', 'mock_ls', { path: 'src/dir' }, 'Listing files.'),
      textResponse('Done listing.'),
    ])
    const ctx = await harness(adapter)
    const agent = await ctx.agentLoop.create(SessionId('it-activity'), { provider: 'mock', model: 'mock' })

    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'list files' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    await flushPublishes()

    const log = agent.session.snapshotEvents()
    const events = activityEvents(log)
    expect(events.length).toBeGreaterThan(0)
    // The 0.2.x path writes ignorable plugin records, never the legacy
    // `activity/status` event that older resume paths refuse.
    expect(log.some(event => event.type === 'activity/status')).toBe(false)
    expect(log.some(event => pluginRecordOf(event)?.type === 'plugin:working-activity/status')).toBe(true)
    expect(events.every(event => event.ignorable === true)).toBe(true)
    const phases = events.map(event => event.data.phase)
    expect(phases).toContain('tool')
    expect(phases).toContain('thinking')
    expect(phases).toContain('done')
    const toolLines = events.filter(event => event.data.phase === 'tool').map(event => event.data.line)
    expect(toolLines[0]).toContain('src/dir')
    const done = events.findLast(event => event.data.phase === 'done')
    expect(done?.data.line).toContain('1 工具')
  })

  it('a failed tool flags the done line', async () => {
    const adapter = new MockAdapter([
      toolCallResponse('call-1', 'mock_fail', {}, 'Failing.'),
      textResponse('It failed.'),
    ])
    const ctx = await harness(adapter)
    const agent = await ctx.agentLoop.create(SessionId('it-activity-fail'), { provider: 'mock', model: 'mock' })

    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'run failing command' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    await flushPublishes()

    const done = activityEvents(agent.session.snapshotEvents()).findLast(event => event.data.phase === 'done')
    // Failure prefix draws from FAIL_PHRASES; assert the failure semantics.
    expect(done?.data.line).not.toContain('搞定')
  })

  it('each published snapshot is lossless JSON with optional fields omitted', async () => {
    const adapter = new MockAdapter([
      textResponse('Thinking hard.'),
      textResponse('All done.'),
    ])
    const ctx = await harness(adapter)
    const agent = await ctx.agentLoop.create(SessionId('it-activity-json'), { provider: 'mock', model: 'mock' })

    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'think' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    await flushPublishes()

    for (const event of activityEvents(agent.session.snapshotEvents())) {
      const data = event.data as Record<string, unknown>
      expect(data.phase).toBeTruthy()
      // Idle bootstrap frames legitimately carry an empty line (see the
      // webui runtime patch's relaxed idle-frame validation); live phases
      // must always render a line.
      if (data.phase !== 'idle') expect(data.line).toBeTruthy()
      expect(JSON.stringify(data)).toBe(JSON.stringify(JSON.parse(JSON.stringify(data))))
    }
  })

  it('injects the narration contract and surfaces the ⏵ line from the stream', async () => {
    // First response: the narration line rides the visible text block. A
    // reasoning delta must NOT narrate (its ⏵ mentions are the model talking
    // about the format, not using it), so the fixture carries one of those too.
    const adapter = new MockAdapter([
      [
        { type: 'block-start', index: 0, blockType: 'reasoning' },
        { type: 'reasoning-delta', index: 0, text: '用户要求 ⏵ 引用一下这个格式' },
        { type: 'block-end', index: 0, block: { type: 'reasoning', text: '用户要求 ⏵ 引用一下这个格式' } },
        { type: 'block-start', index: 1, blockType: 'text' },
        { type: 'text-delta', index: 1, text: '⏵ 查一下报错原因\n好的，我来看看。' },
        { type: 'block-end', index: 1, block: { type: 'text', text: '⏵ 查一下报错原因\n好的，我来看看。' } },
        { type: 'usage', usage: { inputTokens: 10, outputTokens: 20 } },
        { type: 'finish', reason: { kind: 'stop' } },
      ],
      textResponse('Done.'),
    ])
    const ctx = await harness(adapter)
    const agent = await ctx.agentLoop.create(SessionId('it-activity-narrate'), { provider: 'mock', model: 'mock' })

    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'look into it' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    await flushPublishes()

    // The narration contract rides the assembled system prompt. On the 0.2.x
    // line a loop-built request carries it as the leading system-role message
    // instead of the one-shot `system` field.
    const firstRequest = adapter.requests[0]
    const promptText = `${firstRequest?.system ?? ''}\n${JSON.stringify(firstRequest?.messages ?? [])}`
    expect(promptText).toContain('[状态栏]')
    // The streamed ⏵ line lands in the published status lines.
    const lines = activityEvents(agent.session.snapshotEvents()).map(event => event.data.line)
    expect(lines.some(line => line.includes('⏵ 查一下报错原因'))).toBe(true)
  })
})
