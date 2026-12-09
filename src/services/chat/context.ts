import type { MessageParam } from '../api/types.js'
import {
  DEFAULT_CONTEXT_LENGTH,
  DEFAULT_REPLY_OUTPUT_TOKENS,
  type ThinkingEffort,
} from '../providers/types.js'
import type { AssistantMessage, AssistantRequestSnapshot, Message, UserMessage } from './types.js'
import { getContextRounds, toRequestMessages } from './reply.js'

/** Maximum recent rounds kept before the token budget applies. */
export const RECENT_CONTEXT_ROUNDS = 12

export type ContextBudgetOptions = {
  history: Message[]
  question: UserMessage
  prefix?: AssistantMessage
  latestReminder?: string
  sessionSummary?: string
  sessionSummarySourceMessageIds?: string[]
  systemPrompt: string
  additionalInputTokens?: number
  contextLength?: number
  maxOutputTokens?: number
  maxTokens?: number
  thinking: boolean
  thinkingEffort?: ThinkingEffort
  thinkingIncludedInOutput?: boolean
  preserveThinkingFrom?: AssistantRequestSnapshot
  search: boolean
  providerProtocol: 'deepseek-anthropic' | 'openai-chat'
  aggressive?: boolean
}

export type BudgetedContext = {
  messages: MessageParam[]
  estimatedPromptTokens: number
  projectedContextTokens: number
  inputTokenBudget: number
  outputTokenBudget: number
  thinkingTokenBudget: number
  droppedRounds: number
  usedSummary: boolean
  overLimit: boolean
}

const isCjk = (code: number) =>
  (code >= 0x2e80 && code <= 0x9fff) ||
  (code >= 0xac00 && code <= 0xd7af) ||
  (code >= 0xf900 && code <= 0xfaff) ||
  (code >= 0xfe30 && code <= 0xfe4f) ||
  (code >= 0xff00 && code <= 0xffef)

/**
 * Character-class estimate that tracks common tokenizers more closely than
 * UTF-8 bytes: CJK ~1 token/char, ASCII ~4 chars/token, other scripts ~2 chars/token.
 */
export const estimateCharacterTokens = (character: string) => {
  const code = character.codePointAt(0) ?? 0
  if (isCjk(code)) {
    return 1
  }
  if (code <= 0x7f) {
    return 0.25
  }
  if (code >= 0x1f300) {
    return 1.5
  }
  return 0.5
}

/** A 10% safety margin keeps the request budget conservative. */
export const estimateTextTokens = (text: string) => {
  let tokens = 0
  for (const character of text) {
    tokens += estimateCharacterTokens(character)
  }
  return Math.ceil(tokens * 1.1)
}

export const estimateMessagesTokens = (messages: MessageParam[]) =>
  messages.reduce((total, message) => {
    if (message.role === 'latest_reminder') {
      return total + estimateTextTokens(message.content) + 4
    }
    if (typeof message.content === 'string') {
      return total + estimateTextTokens(message.content) + 4
    }
    if (message.role === 'assistant' && message.openAIHistory) {
      return total + estimateTextTokens(JSON.stringify(message.openAIHistory))
    }
    return (
      total +
      4 +
      message.content.reduce((contentTotal, block) => {
        if (block.type === 'text') {
          return contentTotal + estimateTextTokens(block.text)
        }
        if (block.type === 'thinking') {
          return contentTotal + estimateTextTokens(block.thinking)
        }
        if (block.type === 'tool_result' || block.type === 'tool_use') {
          return contentTotal + estimateTextTokens(JSON.stringify(block))
        }
        return contentTotal + (block.type === 'image' ? 2048 : 8192)
      }, 0)
    )
  }, 0)

const estimateRequestTokens = (systemPrompt: string, messages: MessageParam[]) =>
  estimateTextTokens(systemPrompt) + estimateMessagesTokens(messages)

const estimateReserves = (options: ContextBudgetOptions, contextLength: number) => {
  const reasoningReserve = options.thinking
    ? options.thinkingEffort === 'max'
      ? Math.min(16384, Math.floor(contextLength * 0.22))
      : options.thinkingEffort === 'high'
        ? Math.min(8192, Math.floor(contextLength * 0.16))
        : options.thinkingEffort === 'low'
          ? Math.min(2048, Math.floor(contextLength * 0.06))
          : Math.min(4096, Math.floor(contextLength * 0.1))
    : 0
  const combined = options.thinkingIncludedInOutput === true
  const outputTokenBudget = Math.max(
    256,
    Math.min(
      options.maxTokens ??
        (DEFAULT_REPLY_OUTPUT_TOKENS + (combined ? reasoningReserve : 0)),
      Math.floor(contextLength * 0.4),
      options.maxOutputTokens ?? Number.POSITIVE_INFINITY
    )
  )
  const thinkingTokenBudget = combined ? 0 : reasoningReserve
  const toolTokenBudget = options.search
    ? 2048
    : options.providerProtocol === 'deepseek-anthropic'
      ? 1024
      : 0
  const safetyTokenBudget = Math.max(512, Math.ceil(contextLength * 0.06))
  return {
    outputTokenBudget,
    thinkingTokenBudget,
    toolTokenBudget,
    safetyTokenBudget,
    inputTokenBudget: Math.max(
      0,
      contextLength - outputTokenBudget - thinkingTokenBudget - toolTokenBudget - safetyTokenBudget
    ),
  }
}

export const buildBudgetedContext = (options: ContextBudgetOptions): BudgetedContext => {
  const contextLength = Math.max(2_048, options.contextLength ?? DEFAULT_CONTEXT_LENGTH)
  const additionalInputTokens = Math.max(0, options.additionalInputTokens ?? 0)
  const reserves = estimateReserves(options, contextLength)
  const rounds = getContextRounds(options.history)
  const summary = options.sessionSummary?.trim() || undefined
  const summarySourceIds = summary ? (options.sessionSummarySourceMessageIds ?? []) : []
  const summaryCoversPrefix =
    summarySourceIds.length > 0 &&
    summarySourceIds.every((id, index) => rounds.flat()[index]?.id === id)
  const usableSummary = summaryCoversPrefix ? summary : undefined
  const unsummarizedRounds = summaryCoversPrefix
    ? rounds.slice(Math.floor(summarySourceIds.length / 2))
    : rounds
  const activeRounds = unsummarizedRounds
  const projectedMessages = toRequestMessages(
    (summaryCoversPrefix ? unsummarizedRounds : rounds).flat(),
    options.question,
    options.prefix,
    options.thinking,
    options.latestReminder,
    usableSummary,
    options.preserveThinkingFrom
  )
  const projectedContextTokens =
    estimateRequestTokens(options.systemPrompt, projectedMessages) +
    additionalInputTokens +
    reserves.outputTokenBudget +
    reserves.thinkingTokenBudget +
    reserves.toolTokenBudget +
    reserves.safetyTokenBudget

  let remainingRounds = [...activeRounds]
  let activeSummary = usableSummary
  let messages: MessageParam[] = []
  let estimatedPromptTokens = 0
  let droppedRounds = 0
  const inputTokenBudget = options.aggressive
    ? Math.floor(reserves.inputTokenBudget * 0.8)
    : reserves.inputTokenBudget

  for (;;) {
    messages = toRequestMessages(
      remainingRounds.flat(),
      options.question,
      options.prefix,
      options.thinking,
      options.latestReminder,
      activeSummary,
      options.preserveThinkingFrom
    )
    estimatedPromptTokens =
      estimateRequestTokens(options.systemPrompt, messages) + additionalInputTokens
    if (estimatedPromptTokens <= inputTokenBudget) {
      break
    }
    if (remainingRounds.length > 0) {
      remainingRounds.shift()
      droppedRounds += 1
      continue
    }
    break
  }

  return {
    messages,
    estimatedPromptTokens,
    projectedContextTokens,
    inputTokenBudget,
    outputTokenBudget: reserves.outputTokenBudget,
    thinkingTokenBudget: reserves.thinkingTokenBudget,
    droppedRounds,
    usedSummary: activeSummary !== undefined,
    overLimit: estimatedPromptTokens > inputTokenBudget,
  }
}
