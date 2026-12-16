import type {
  OpenAIChatAdapterOptions,
  OpenAIConversationMessage,
} from '../api/adapters/openaiChat.js'
import { streamMessage, streamOpenAIChatMessage } from '../api/client.js'
import { readAnthropicToolEvents } from '../api/adapters/anthropic.js'
import { getClientWebTools } from '../search/webTools.js'
import type { CreateMessageRequest } from '../api/types.js'
import { getDeepSeekThinkingEffort } from '../providers/modelControls.js'
import { thinkingCountsTowardOutput } from '../providers/thinkingPolicy.js'
import type {
  ModelProfile,
  ModelProvider,
  ThinkingEffort,
  ThinkingPreset,
} from '../providers/types.js'
import { buildBudgetedContext, type BudgetedContext, type ContextBudgetOptions } from './context.js'

export const buildModelRequestContext = (
  options: Omit<ContextBudgetOptions, 'thinkingIncludedInOutput'> & {
    thinkingPreset?: ThinkingPreset
  }
) =>
  buildBudgetedContext({
    ...options,
    thinkingIncludedInOutput: thinkingCountsTowardOutput(options.thinkingPreset),
    thinkingEffort:
      options.thinkingEffort ?? (options.thinkingPreset === 'kimi-preserved' ? 'max' : undefined),
  })

/** Main reply request shared by conversations and text model tests. */
export const streamModelReply = (
  connection: Pick<ModelProvider, 'apiKey' | 'baseUrl' | 'protocol'>,
  model: Pick<ModelProfile, 'model' | 'temperature' | 'topP' | 'stopSequences'>,
  context: Pick<BudgetedContext, 'messages' | 'outputTokenBudget' | 'thinkingTokenBudget'>,
  options: Pick<
    OpenAIChatAdapterOptions,
    'systemPrompt' | 'thinkingPreset' | 'inlineImages' | 'onText' | 'onReasoning'
  > & {
    thinking?: boolean
    thinkingEffort?: ThinkingEffort
    search?: boolean
    deepSeekSafetyCheck?: boolean
    webRead?: boolean
    additionalMessages?: OpenAIConversationMessage[]
    clientSearch?: boolean
    additionalNativeMessages?: CreateMessageRequest['messages']
  },
  signal: AbortSignal
) => {
  const { apiKey, baseUrl, protocol } = connection
  const { model: modelId, temperature, topP, stopSequences } = model
  const { systemPrompt, thinking, thinkingEffort, search, inlineImages } = options
  const { messages, outputTokenBudget, thinkingTokenBudget } = context
  if (protocol === 'openai-chat') {
    return streamOpenAIChatMessage(
      apiKey,
      baseUrl,
      { messages },
      {
        ...options,
        model: modelId,
        temperature,
        topP,
        stopSequences,
        maxTokens: outputTokenBudget,
        thinkingTokenBudget,
        webSearch: search,
      },
      signal
    )
  }
  const effort = getDeepSeekThinkingEffort(thinkingEffort)
  if (options.clientSearch) {
    return readAnthropicToolEvents(
      streamMessage(
        apiKey,
        {
          model: modelId,
          system: systemPrompt,
          messages: [...messages, ...(options.additionalNativeMessages ?? [])],
          max_tokens: outputTokenBudget,
          thinking: { type: thinking ? 'enabled' : 'disabled' },
          ...(thinking && effort ? { output_config: { effort } } : {}),
          tools: getClientWebTools(Boolean(search), Boolean(options.webRead)),
          tool_choice: { type: search || options.webRead ? 'auto' : 'none' },
        },
        signal,
        { baseUrl, inlineImages }
      )
    )
  }
  const tools: CreateMessageRequest['tools'] = [
    { type: 'deepseek_read_url', name: 'deepseek_read_url' },
  ]
  if (search) {
    tools.push({ type: 'deepseek_web_search', name: 'deepseek_web_search' })
  }
  return streamMessage(
    apiKey,
    {
      model: modelId,
      system: systemPrompt,
      messages,
      max_tokens: outputTokenBudget,
      thinking: { type: thinking ? 'enabled' : 'disabled' },
      ...(thinking && effort ? { output_config: { effort } } : {}),
      ...(options.deepSeekSafetyCheck ? { safety_check: { level: 'high' as const } } : {}),
      tools,
    },
    signal,
    { baseUrl, inlineImages }
  )
}
