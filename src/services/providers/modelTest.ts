import type { TranslationKey } from '../../i18n/index.js'
import type { StopReason } from '../api/types.js'
import { ApiError, deepSeekMessagesUrl } from '../api/client.js'
import { useSettings } from '../settings.js'
import { classifyApiError, isUnsupportedThinkingParameterError } from '../api/errors.js'
import { normalizeOpenAIApiKey, openAIApiUrl } from '../api/openaiConnection.js'
import { buildModelRequestContext, streamModelReply } from '../chat/modelRequest.js'
import { getModelControls, getModelThinking } from './modelControls.js'
import {
  resolveProviderBaseUrl,
  type ModelProfile,
  type ModelProvider,
  type ThinkingEffort,
} from './types.js'

export const MODEL_TEST_TIMEOUT_MS = 60_000
const PREVIEW_LENGTH = 400

export type ModelTestResult =
  | { kind: 'passed'; elapsedMs: number; preview: string }
  | { kind: 'failed'; message: TranslationKey; detail?: string; status?: number }

const failureMessages = {
  unauthorized: 'modelTestUnauthorized',
  insufficientBalance: 'modelTestBalance',
  tooLarge: 'modelTestFailed',
  rateLimited: 'modelTestRateLimited',
  serverBusy: 'modelTestServerBusy',
  network: 'modelTestNetwork',
  other: 'modelTestFailed',
} as const

const failed = (message: TranslationKey): ModelTestResult => ({ kind: 'failed', message })

const formatError = (error: unknown, apiKey: string): ModelTestResult => {
  if (!(error instanceof ApiError)) {
    return failed('modelTestFailed')
  }
  const { kind, status, message: detail } = error
  const message = isUnsupportedThinkingParameterError(error)
    ? 'modelTestThinkingRejected'
    : status === 403 || status === 404
      ? 'modelTestModelUnavailable'
      : kind === 'interrupted'
        ? 'modelTestInterrupted'
        : kind === 'protocol'
          ? 'modelTestInvalidResponse'
          : failureMessages[classifyApiError(error)]
  return {
    kind: 'failed',
    message,
    status,
    detail: detail.replaceAll(apiKey, '••••').slice(0, 2000),
  }
}

export const testModelRequest = async (
  provider: ModelProvider,
  model: ModelProfile,
  preference: { thinking: boolean; thinkingEffort: ThinkingEffort },
  signal: AbortSignal
): Promise<ModelTestResult> => {
  const apiKey = normalizeOpenAIApiKey(provider.apiKey)
  const baseUrl = resolveProviderBaseUrl(provider).trim()
  if (!apiKey || !baseUrl) {
    return failed('providerConnectionRequired')
  }
  const openAI = provider.protocol === 'openai-chat'
  try {
    if (openAI) {
      openAIApiUrl(baseUrl, 'chat/completions')
    } else {
      deepSeekMessagesUrl(baseUrl)
    }
  } catch {
    return failed('providerInvalidBaseUrl')
  }

  const startedAt = performance.now()
  const controls = getModelControls(model, provider)
  const { thinking, thinkingEffort } = getModelThinking(controls, preference)
  const systemPrompt = 'This is a connection test. Reply with OK only.'
  const deepSeekSafetyCheck =
    provider.protocol === 'deepseek-anthropic' && useSettings.getState().deepSeekSafetyCheck
  const context = buildModelRequestContext({
    history: [],
    question: {
      role: 'user',
      id: 'model-test',
      createdAt: 0,
      content: 'Reply with OK.',
      files: [],
    },
    systemPrompt,
    contextLength: model.contextLength,
    maxOutputTokens: model.maxOutputTokens,
    maxTokens: model.maxTokens,
    thinking,
    thinkingEffort,
    thinkingPreset: controls.thinkingPreset,
    search: false,
    providerProtocol: provider.protocol,
  })
  if (context.overLimit) {
    return failed('contextTooLarge')
  }
  const events = streamModelReply(
    { ...provider, baseUrl },
    model,
    context,
    {
      systemPrompt,
      thinking: controls.thinkingSupported ? thinking : undefined,
      thinkingPreset: controls.thinkingPreset,
      thinkingEffort,
      deepSeekSafetyCheck,
    },
    signal
  )

  let preview = ''
  let hasText = false
  let stopReason: StopReason | undefined
  const textBlocks = new Set<number>()
  const addText = (text: string) => {
    hasText ||= Boolean(text.trim())
    if (preview.length <= PREVIEW_LENGTH) {
      preview += text.slice(0, PREVIEW_LENGTH + 1 - preview.length)
      if (!hasText) {
        preview = ''
      }
    }
  }
  try {
    for await (const event of events) {
      if (event.type === 'content_block_start' && event.content_block.type === 'text') {
        textBlocks.add(event.index)
        addText(event.content_block.text)
      }
      if (
        event.type === 'content_block_delta' &&
        event.delta.type === 'text_delta' &&
        textBlocks.has(event.index)
      ) {
        addText(event.delta.text)
      }
      if (event.type === 'message_delta') {
        stopReason = event.delta.stop_reason
      }
      if (event.type === 'message_stop') {
        if (stopReason === 'max_tokens') {
          return failed('modelTestOutputLimit')
        }
        if (!hasText || stopReason === 'refusal' || stopReason === 'tool_use') {
          return failed('modelTestNoText')
        }
        return {
          kind: 'passed',
          elapsedMs: performance.now() - startedAt,
          preview:
            preview.length > PREVIEW_LENGTH
              ? `${preview.slice(0, PREVIEW_LENGTH).trim()}…`
              : preview.trim(),
        }
      }
    }
    return failed('modelTestInterrupted')
  } catch (error) {
    if (signal.aborted) {
      throw signal.reason
    }
    return formatError(error, apiKey)
  }
}
