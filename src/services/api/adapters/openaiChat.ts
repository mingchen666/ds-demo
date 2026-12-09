import type {
  CreateMessageRequest,
  ClientSearchTool,
  MessageStreamEvent,
  MessageUsage,
  StopReason,
} from '../types.js'
import type { ThinkingEffort, ThinkingPreset } from '../../providers/types.js'
import { preservesThinking } from '../../providers/thinkingPolicy.js'
import { getOfficialKimiModel } from '../../providers/kimiModels.js'
import { getClientWebTools } from '../../search/webTools.js'
import { createThinkingTagParser, type ReplyFragment } from './thinkingTags.js'

export type OpenAIConversationMessage =
  | {
      role: 'assistant'
      content: string | null
      tool_calls?: OpenAIToolCall[]
      reasoning_content?: string
      reasoning?: string
      partial?: true
    }
  | { role: 'tool'; tool_call_id: string; name: string; content: string }

export type OpenAIToolCall = {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

type OpenAIContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'auto' | 'low' | 'high' } }

type OpenAIChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | OpenAIContentPart[] }
  | OpenAIConversationMessage

type OpenAIChatRequest = {
  model: string
  messages: OpenAIChatMessage[]
  temperature?: number
  top_p?: number
  max_tokens?: number
  max_completion_tokens?: number
  stop?: string[]
  reasoning_effort?: ThinkingEffort | 'none'
  enable_thinking?: boolean
  thinking_budget?: number
  thinking?: { type: 'enabled' | 'disabled'; keep?: 'all' }
  tools?: {
    type: 'function'
    function: {
      name: ClientSearchTool['name']
      description: string
      parameters: ClientSearchTool['input_schema']
    }
  }[]
  tool_choice?: 'auto'
  stream: boolean
  stream_options?: { include_usage: true }
}

type OpenAIChatSourceRequest = Pick<CreateMessageRequest, 'messages'> & {
  additionalMessages?: OpenAIConversationMessage[]
}

export type OpenAIChatAdapterOptions = {
  model: string
  baseUrl: string
  apiKey: string
  systemPrompt: string
  temperature?: number
  topP?: number
  maxTokens?: number
  stopSequences?: string[]
  thinking?: boolean
  thinkingEffort?: ThinkingEffort
  thinkingPreset?: ThinkingPreset
  thinkingTokenBudget?: number
  /** Preserve the upstream field verbatim during this request's tool round trips. */
  onReasoning?: (text: string, field: 'reasoning_content' | 'reasoning') => void
  onText?: (text: string) => void
  webSearch?: boolean
  webRead?: boolean
  inlineImages?: ReadonlyMap<string, string>
  stream?: boolean
}

const toText = (content: CreateMessageRequest['messages']) =>
  content
    .map((message) => {
      if (typeof message.content === 'string') {
        return message.content
      }
      return message.content.map((block) => (block.type === 'text' ? block.text : '')).join('')
    })
    .join('\n\n')

const toOpenAIMessages = (
  request: OpenAIChatSourceRequest,
  systemPrompt: string,
  inlineImages?: ReadonlyMap<string, string>,
  preserveReasoning = false,
  officialKimi = false
): OpenAIChatMessage[] => {
  const messages: OpenAIChatRequest['messages'] = [{ role: 'system', content: systemPrompt }]
  for (const message of request.messages) {
    if (message.role === 'assistant') {
      if (preserveReasoning && message.openAIHistory?.length) {
        messages.push(...message.openAIHistory)
        continue
      }
      const reasoning = preserveReasoning
        ? message.content
            .flatMap((block) => (block.type === 'thinking' ? [block.thinking] : []))
            .join('')
        : ''
      const assistant: Extract<OpenAIConversationMessage, { role: 'assistant' }> = {
        role: 'assistant',
        content: toText([message]),
      }
      if (reasoning) {
        assistant.reasoning_content = reasoning
      }
      if (officialKimi && message === request.messages.at(-1) && assistant.content?.trim()) {
        assistant.partial = true
      }
      messages.push(assistant)
    } else if (message.role === 'user') {
      if (typeof message.content === 'string') {
        messages.push({ role: 'user', content: message.content })
        continue
      }
      const content: OpenAIContentPart[] = message.content.flatMap((block): OpenAIContentPart[] => {
        if (block.type === 'text') {
          return [{ type: 'text', text: block.text }]
        }
        if (
          block.type === 'image' &&
          block.source.type === 'file' &&
          inlineImages?.get(block.source.file_id)
        ) {
          return [
            {
              type: 'image_url',
              image_url: {
                url: inlineImages.get(block.source.file_id) as string,
                ...(!officialKimi ? { detail: 'auto' as const } : {}),
              },
            },
          ]
        }
        return []
      })
      messages.push({ role: 'user', content: content.length > 0 ? content : '' })
    }
  }
  messages.push(
    ...(preserveReasoning || officialKimi
      ? (request.additionalMessages ?? [])
      : (request.additionalMessages ?? []).map((message) => {
          if (message.role !== 'assistant') {
            return message
          }
          const assistant: Extract<OpenAIConversationMessage, { role: 'assistant' }> = {
            role: 'assistant',
            content: message.content,
          }
          if (message.tool_calls) {
            assistant.tool_calls = message.tool_calls
          }
          return assistant
        }))
  )
  return messages
}

const thinkingFields = ({
  thinking,
  thinkingEffort,
  thinkingPreset = 'effort',
  thinkingTokenBudget,
}: OpenAIChatAdapterOptions): Pick<
  OpenAIChatRequest,
  'reasoning_effort' | 'thinking' | 'enable_thinking' | 'thinking_budget'
> => {
  if (thinking === undefined || thinkingPreset === 'uncontrolled') {
    return {}
  }
  const effort = thinkingEffort === 'auto' ? undefined : thinkingEffort
  const providerEffort = effort === 'medium' ? 'high' : effort === 'xhigh' ? 'max' : effort
  const toggle = { type: thinking ? 'enabled' : 'disabled' } as const
  switch (thinkingPreset) {
    case 'enable-thinking':
      return { enable_thinking: thinking }
    case 'siliconflow':
      return {
        enable_thinking: thinking,
        ...(thinking && effort && thinkingTokenBudget
          ? { thinking_budget: Math.max(128, thinkingTokenBudget) }
          : {}),
      }
    case 'thinking-type':
      return { thinking: toggle }
    case 'thinking-type-effort':
      return {
        thinking: toggle,
        ...(thinking && providerEffort ? { reasoning_effort: providerEffort } : {}),
      }
    case 'thinking-type-on':
      return { thinking: { type: 'enabled' } }
    case 'kimi-k2-preserved':
      return { thinking: { type: 'enabled', keep: 'all' } }
    case 'thinking-type-always':
      return {
        thinking: { type: 'enabled' },
        ...(providerEffort ? { reasoning_effort: providerEffort } : {}),
      }
    case 'kimi-preserved':
      return providerEffort ? { reasoning_effort: providerEffort } : {}
    case 'effort-none':
    case 'effort':
      return thinking && effort
        ? { reasoning_effort: effort }
        : !thinking
          ? { reasoning_effort: 'none' }
          : {}
  }
}

export const buildOpenAIChatRequest = (
  request: OpenAIChatSourceRequest,
  options: OpenAIChatAdapterOptions
): OpenAIChatRequest => {
  const kimi = getOfficialKimiModel(options.baseUrl, options.model)
  const thinkingPreset = kimi?.thinkingPreset ?? options.thinkingPreset
  const stream = options.stream ?? true
  return {
    model: options.model,
    messages: toOpenAIMessages(
      request,
      options.systemPrompt,
      options.inlineImages,
      preservesThinking(thinkingPreset) && (Boolean(kimi) || options.thinking !== false),
      Boolean(kimi)
    ),
    ...(options.temperature !== undefined && !kimi && thinkingPreset !== 'kimi-preserved'
      ? { temperature: options.temperature }
      : {}),
    ...(options.topP !== undefined && !kimi ? { top_p: options.topP } : {}),
    ...(options.maxTokens !== undefined
      ? kimi?.thinkingPreset === 'kimi-preserved'
        ? { max_completion_tokens: options.maxTokens }
        : { max_tokens: options.maxTokens }
      : {}),
    ...(options.stopSequences?.length ? { stop: options.stopSequences } : {}),
    ...(kimi?.thinkingPreset === 'kimi-k2-preserved'
      ? {} // The official endpoint always enables thinking and retention for K2.7 Code.
      : thinkingFields({
          ...options,
          thinkingPreset,
          thinking: kimi?.thinkingPreset === 'kimi-preserved' ? true : options.thinking,
        })),
    ...(options.webSearch || options.webRead
      ? {
          tools: getClientWebTools(Boolean(options.webSearch), Boolean(options.webRead)).map((tool) => ({
            type: 'function' as const,
            function: { name: tool.name, description: tool.description, parameters: tool.input_schema },
          })),
          tool_choice: 'auto' as const,
        }
      : {}),
    stream,
    ...(stream && kimi ? { stream_options: { include_usage: true } } : {}),
  }
}

const usage = (value: unknown): MessageUsage | undefined => {
  if (typeof value !== 'object' || value === null) {
    return undefined
  }
  const usage = value as {
    prompt_tokens?: number
    completion_tokens?: number
    prompt_cache_hit_tokens?: number
    prompt_cache_miss_tokens?: number
  }
  if (!Number.isFinite(usage.prompt_tokens) || !Number.isFinite(usage.completion_tokens)) {
    return undefined
  }
  return {
    input_tokens: usage.prompt_tokens ?? 0,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
    output_tokens: usage.completion_tokens ?? 0,
    ...(Number.isFinite(usage.prompt_cache_hit_tokens)
      ? { prompt_cache_hit_tokens: usage.prompt_cache_hit_tokens }
      : {}),
    ...(Number.isFinite(usage.prompt_cache_miss_tokens)
      ? { prompt_cache_miss_tokens: usage.prompt_cache_miss_tokens }
      : {}),
  }
}

export class OpenAIChatStreamError extends Error {}

export async function* readOpenAIChatEvents(
  response: Response,
  signal: AbortSignal,
  onReasoning?: OpenAIChatAdapterOptions['onReasoning'],
  onText?: OpenAIChatAdapterOptions['onText']
): AsyncGenerator<MessageStreamEvent> {
  const reader = response.body?.getReader()
  if (!reader) {
    return
  }
  const decoder = new TextDecoder()
  let buffer = ''
  let started = false
  let activeBlock: ReplyFragment['type'] | undefined
  let nextBlockIndex = 0
  let receivedDone = false
  let receivedEof = false
  let usageBeforeFinish: MessageUsage | undefined
  const splitThinkingTags = createThinkingTagParser()
  let stopReason: StopReason | undefined
  const toolCalls = new Map<number, { id: string; name: string; arguments: string }>()

  const appendFragments = (parts: ReplyFragment[], events: MessageStreamEvent[]) => {
    for (const { type, text } of parts) {
      if (activeBlock !== type) {
        if (activeBlock) {
          events.push({ type: 'content_block_stop', index: nextBlockIndex - 1 })
        }
        activeBlock = type
        events.push({
          type: 'content_block_start',
          index: nextBlockIndex++,
          content_block:
            type === 'thinking' ? { type, thinking: '', signature: '' } : { type, text: '' },
        })
      }
      events.push({
        type: 'content_block_delta',
        index: nextBlockIndex - 1,
        delta:
          type === 'thinking'
            ? { type: 'thinking_delta', thinking: text }
            : { type: 'text_delta', text },
      })
    }
  }

  const processLine = (line: string): MessageStreamEvent[] => {
    const data = line.startsWith('data:') ? line.slice(5).trim() : ''
    if (data === '[DONE]') {
      receivedDone = true
    }
    if (!data || receivedDone) {
      return []
    }
    let payload: unknown
    try {
      payload = JSON.parse(data)
    } catch {
      return []
    }
    if (!payload || typeof payload !== 'object') {
      return []
    }
    const chunk = payload as {
      error?: { message?: unknown }
      choices?: {
        delta?: {
          content?: string
          reasoning_content?: unknown
          reasoning?: unknown
          tool_calls?: {
            index?: number
            id?: string
            function?: { name?: string; arguments?: string }
          }[]
        }
        finish_reason?: string | null
      }[]
      usage?: unknown
    }
    if (chunk.error) {
      const message = chunk.error.message
      throw new OpenAIChatStreamError(typeof message === 'string' ? message : data)
    }
    const events: MessageStreamEvent[] = []
    const choice = chunk.choices?.[0]
    if (!started) {
      started = true
      events.push({
        type: 'message_start',
        message: { id: '', model: '', usage: undefined },
      })
    }
    const delta = choice?.delta
    const reasoningField =
      typeof delta?.reasoning_content === 'string' && delta.reasoning_content
        ? 'reasoning_content'
        : 'reasoning'
    const reasoning = delta?.[reasoningField]
    if (reasoning) {
      if (typeof reasoning === 'string') {
        onReasoning?.(reasoning, reasoningField)
        appendFragments([{ type: 'thinking', text: reasoning }], events)
      }
    }
    if (typeof delta?.content === 'string' && delta.content) {
      onText?.(delta.content)
      appendFragments(splitThinkingTags(delta.content), events)
    }
    for (const part of choice?.delta?.tool_calls ?? []) {
      const partIndex = part.index
      if (partIndex === undefined || !Number.isSafeInteger(partIndex) || partIndex < 0) {
        continue
      }
      const current = toolCalls.get(partIndex) ?? { id: '', name: '', arguments: '' }
      if (part.id) {
        current.id = part.id
      }
      if (part.function?.name) {
        current.name += part.function.name
      }
      if (part.function?.arguments) {
        current.arguments += part.function.arguments
      }
      toolCalls.set(partIndex, current)
    }
    if (choice?.finish_reason) {
      stopReason =
        choice.finish_reason === 'length'
          ? 'max_tokens'
          : choice.finish_reason === 'tool_calls' && toolCalls.size > 0
            ? 'tool_use'
            : choice.finish_reason === 'content_filter'
              ? 'refusal'
              : 'end_turn'
    }
    const chatUsage = usage(chunk.usage)
    if (chatUsage && !stopReason) {
      usageBeforeFinish = chatUsage
    }
    if (stopReason && (chatUsage || choice?.finish_reason)) {
      events.push({
        type: 'message_delta',
        delta: {
          stop_reason: stopReason,
          stop_sequence: null,
        },
        usage: chatUsage ?? usageBeforeFinish,
      })
      usageBeforeFinish = undefined
    }
    return events
  }

  const onAbort = () => {
    void reader.cancel(signal.reason).catch(() => {})
  }
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    while (!receivedDone) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) {
        receivedEof = true
        buffer += decoder.decode()
        // Some gateways close without the final line break.
        yield* processLine(buffer)
        break
      }
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        yield* processLine(line)
        if (receivedDone) {
          break
        }
      }
    }
  } finally {
    signal.removeEventListener('abort', onAbort)
    if (!receivedEof && !signal.aborted) {
      void reader.cancel().catch(() => {})
    }
    reader.releaseLock()
  }
  signal.throwIfAborted()
  if (started) {
    const tail: MessageStreamEvent[] = []
    appendFragments(splitThinkingTags('', true), tail)
    yield* tail
    if (activeBlock) {
      yield { type: 'content_block_stop', index: nextBlockIndex - 1 }
    }
    if (!receivedDone && !stopReason) {
      return
    }
    if (!stopReason) {
      yield {
        type: 'message_delta',
        delta: { stop_reason: 'end_turn', stop_sequence: null },
        usage: usageBeforeFinish,
      }
    }
    if (stopReason === 'tool_use') {
      for (const [index, call] of [...toolCalls].sort(([a], [b]) => a - b)) {
        let input: unknown = {}
        try {
          input = JSON.parse(call.arguments)
        } catch {
          input = { __invalid: true }
        }
        const blockIndex = nextBlockIndex++
        yield {
          type: 'content_block_start',
          index: blockIndex,
          content_block: {
            type: 'tool_use',
            id: call.id || `call_${index}`,
            name: call.name,
            input,
            rawArguments: call.arguments,
          },
        }
        yield { type: 'content_block_stop', index: blockIndex }
      }
    }
    yield { type: 'message_stop' }
  }
}
