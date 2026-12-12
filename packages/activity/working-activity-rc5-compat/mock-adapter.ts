import type { GenerateOptions, LlmResolvedModelInfo, StreamChunk } from '@deepseek-ai/dsh-llm'
import { LlmAdapter, ToolCallId } from '@deepseek-ai/dsh-llm'

/**
 * A pause point in a scripted response: the stream stops there, before its
 * next chunk, until `release` settles. A case uses it to observe the host
 * mid-stream, i.e. before the response can commit.
 */
export interface StreamHold {
  readonly type: 'hold'
  readonly release: Promise<void>
}

/** One scripted model response: its stream chunks, optionally with hold points. */
export type ScriptedResponse = readonly (StreamChunk | StreamHold)[]

/** Hold the scripted stream at this point until `release` settles. */
export function holdUntil(release: Promise<void>): StreamHold {
  return { type: 'hold', release }
}

/**
 * Build a one-block text response for the scripted adapter.
 *
 * Each string part streams as its own `text-delta`; a {@link StreamHold}
 * between parts pauses the stream after the parts before it. The block end,
 * usage, and finish chunks always follow the last part.
 */
export function textResponse(...parts: readonly (string | StreamHold)[]): ScriptedResponse {
  const text = parts.filter(part => typeof part === 'string').join('')
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    ...parts.map((part): StreamChunk | StreamHold => (
      typeof part === 'string' ? { type: 'text-delta', index: 0, text: part } : part
    )),
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: 10, outputTokens: text.length } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

/** Build a tool-call response for the scripted adapter. */
export function toolCallResponse(rawCallId: string, name: string, args: object): StreamChunk[] {
  const callId = ToolCallId(rawCallId)
  const argumentsJson = JSON.stringify(args)
  return [
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'tool-call-delta', index: 0, id: callId, name, argumentsDelta: argumentsJson },
    {
      type: 'block-end',
      index: 0,
      block: { type: 'tool-call', id: callId, name, arguments: argumentsJson },
    },
    { type: 'usage', usage: { inputTokens: 10, outputTokens: 5 } },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  ]
}

export class MockAdapter extends LlmAdapter {
  constructor(private readonly script: ScriptedResponse[]) {
    super()
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({ provider, id: model, name: model })
  }

  override async * stream(_options: GenerateOptions): AsyncIterable<StreamChunk> {
    const chunks = this.script.shift()
    if (chunks === undefined) throw new Error('mock adapter script exhausted')
    for (const chunk of chunks) {
      if (chunk.type === 'hold') await chunk.release
      else yield chunk
    }
  }
}
