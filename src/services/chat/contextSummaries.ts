import { ApiError, streamMessage, streamOpenAIChatMessage } from '../api/client.js'
import { isContextLengthExceededError, isRetryableApiError } from '../api/errors.js'
import type { AssistantRequestSnapshot, ContextSummaryRecord, Message } from './types.js'
import { DEFAULT_CONTEXT_LENGTH, resolveProviderBaseUrl } from '../providers/types.js'
import { getKimiBackgroundOptions } from '../providers/kimiModels.js'
import { getContextRounds } from './reply.js'
import { estimateCharacterTokens, estimateTextTokens } from './context.js'
import {
  canCompressManually,
  getManualSummaryOutputTokens,
  getManualRetainedRounds,
  getRecentContextWindowRoundCount,
  normalizeRecentContextWindowPercent,
} from './contextPolicy.js'
import {
  contextSourceHash,
  contextSourceText,
  contextSourceTextForSummary,
} from './contextFingerprint.js'
import { filterSummariesForBranch, selectSummaryStatus } from './contextSummaryStatus.js'
import * as db from './db.js'
import { getModelProvider, useProviders } from '../providers/store.js'
import { useSettings } from '../settings.js'

const INITIAL_SUMMARY_PROMPT = `你正在为一个长对话生成“交接摘要”（context checkpoint），供另一个模型在后续轮次继续对话。只根据输入材料写事实性摘要，不回答用户问题，不编造材料中没有的内容，不输出分析过程。

优先保留：
1. 用户明确提出的目标、约束、偏好和禁止事项；尽量保留原话或关键措辞。
2. 已确认的事实、决定和理由；具体名称、数字、日期、文件路径、接口和错误信息。
3. 已完成的工作、当前进行中的工作、未完成事项和明确的下一步。
4. 对后续回答有影响的工具结果结论；只写结论，不复制原始工具输出。
5. 仍未解决的问题、假设和不确定信息，明确标注“未确认”。

丢弃寒暄、重复内容、低置信度猜测、已被推翻的方案和与后续无关的原始工具输出。使用稳定的 Markdown 小节；某节没有内容时写“无”。输出语言与会话主要语言一致，长度控制在输入材料的 10% 以内。

## Goal
## Constraints & Preferences
## Progress
## Key Decisions
## Open Questions / Next Steps
## Critical Context
## Files / Tools`

const UPDATE_SUMMARY_PROMPT = `你正在合并长对话分段生成的交接摘要。输入包含同一段原始会话的多个部分摘要。请综合去重，形成一个完整、事实准确的 Markdown 交接文档。

优先保留用户原话中的约束和偏好、已确认的决定及理由、具体名称/数字/路径/接口/错误信息、当前进展、未完成事项和下一步；删除重复内容、寒暄、推理过程和已被推翻的方案。不要把摘要写成 system prompt，不要回答用户问题，不要编造信息，不要输出分析过程。输出语言与会话主要语言一致，长度控制在输入材料的 10% 以内。使用以下稳定小节：

## Goal
## Constraints & Preferences
## Progress
## Key Decisions
## Open Questions / Next Steps
## Critical Context
## Files / Tools`

const SUMMARY_OUTPUT_TOKEN_CAP = 65_536

/** Why a summary task was or was not scheduled; surfaced in the context settings panel. */
export type SummaryScheduleResult = 'started' | 'busy' | 'no-provider' | 'too-short'

/** Summary output is independent from the main reply's max_tokens setting. */
export const getSummaryOutputTokens = (contextLength = DEFAULT_CONTEXT_LENGTH) =>
  Math.max(
    256,
    Math.min(
      SUMMARY_OUTPUT_TOKEN_CAP,
      Math.floor(Math.max(2_048, contextLength) * 0.2),
      Math.max(1_024, Math.floor(Math.max(2_048, contextLength) * 0.1))
    )
  )

const getIntermediateSummaryTokens = (contextLength: number, inputTokens: number) =>
  Math.min(getSummaryOutputTokens(contextLength), Math.max(1_024, Math.floor(inputTokens * 0.1)))
const activeTasks = new Map<string, Promise<void>>()
let taskQueue: Promise<unknown> = Promise.resolve()

class StaleContextSummaryError extends Error {}

const saveIfCurrent = async (summary: ContextSummaryRecord) => {
  if (!(await db.saveContextSummaryIfCurrent(summary))) {
    throw new StaleContextSummaryError()
  }
}

const splitText = (text: string, maxTokens: number) => {
  const chunks: string[] = []
  let current = ''
  let currentTokens = 0
  for (const paragraph of text.split(/(?<=\n)/)) {
    const paragraphTokens = estimateTextTokens(paragraph)
    if (currentTokens + paragraphTokens <= maxTokens) {
      current += paragraph
      currentTokens += paragraphTokens
      continue
    }
    if (current) {
      chunks.push(current)
      current = ''
      currentTokens = 0
    }
    if (paragraphTokens <= maxTokens) {
      current = paragraph
      currentTokens = paragraphTokens
      continue
    }
    for (const character of paragraph) {
      const cost = estimateCharacterTokens(character) * 1.1
      if (currentTokens + cost > maxTokens && current) {
        chunks.push(current)
        current = ''
        currentTokens = 0
      }
      current += character
      currentTokens += cost
    }
  }
  if (current) {
    chunks.push(current)
  }
  return chunks
}

const buildInputChunks = (rounds: string[], maxTokens: number) => {
  const chunks: string[] = []
  let current = ''
  let currentTokens = 0
  for (const round of rounds) {
    const roundTokens = estimateTextTokens(round)
    const separatorTokens = current ? 1 : 0
    if (currentTokens + separatorTokens + roundTokens <= maxTokens) {
      current = current ? `${current}\n\n${round}` : round
      currentTokens += separatorTokens + roundTokens
      continue
    }
    if (current) {
      chunks.push(current)
      current = ''
      currentTokens = 0
    }
    if (roundTokens <= maxTokens) {
      current = round
      currentTokens = roundTokens
    } else {
      chunks.push(...splitText(round, maxTokens))
    }
  }
  if (current) {
    chunks.push(current)
  }
  return chunks
}

const groupTexts = (texts: string[], maxTokens: number) => {
  const groups: string[][] = []
  let group: string[] = []
  let size = 0
  for (const text of texts) {
    const textSize = estimateTextTokens(text) + 8
    if (group.length > 0 && size + textSize > maxTokens) {
      groups.push(group)
      group = []
      size = 0
    }
    group.push(text)
    size += textSize
  }
  if (group.length > 0) {
    groups.push(group)
  }
  return groups
}

const callSummaryModel = async (
  text: string,
  request: AssistantRequestSnapshot,
  signal: AbortSignal,
  prompt: string,
  maxTokens: number
) => {
  const { providers, models } = useProviders.getState()
  const model = models.find((item) => item.id === request.modelId)
  const provider = model
    ? getModelProvider(model)
    : providers.find((item) => item.id === request.providerId)
  if (!provider?.apiKey) {
    throw new ApiError('protocol', 'Summary provider is unavailable')
  }
  const baseUrl = resolveProviderBaseUrl(provider, request.providerBaseUrlSnapshot)
  const events =
    request.providerProtocol === 'openai-chat'
      ? streamOpenAIChatMessage(
          provider.apiKey,
          baseUrl,
          { messages: [{ role: 'user', content: text }] },
          {
            model: request.model,
            systemPrompt: prompt,
            ...getKimiBackgroundOptions(baseUrl, request.model, maxTokens),
          },
          signal
        )
      : streamMessage(
          provider.apiKey,
          {
            model: request.model,
            system: prompt,
            messages: [{ role: 'user', content: text }],
            max_tokens: maxTokens,
            thinking: { type: 'disabled' },
            tools: [],
            ...(useSettings.getState().deepSeekSafetyCheck
              ? { safety_check: { level: 'high' as const } }
              : {}),
          },
          signal,
          { baseUrl }
        )
  let result = ''
  for await (const event of events) {
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      result += event.delta.text
    }
  }
  if (!result.trim()) {
    throw new ApiError('protocol', 'Summary model returned no text')
  }
  return result.trim()
}

const callSummaryModelWithRetry = async (
  text: string,
  request: AssistantRequestSnapshot,
  signal: AbortSignal,
  prompt: string,
  maxTokens: number
) => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await callSummaryModel(text, request, signal, prompt, maxTokens)
    } catch (error) {
      if (!isRetryableApiError(error) || attempt >= 2) {
        throw error
      }
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
          clearTimeout(timer)
          reject(signal.reason)
        }
        const timer = setTimeout(
          () => {
            signal.removeEventListener('abort', onAbort)
            resolve()
          },
          500 * 2 ** attempt
        )
        signal.addEventListener('abort', onAbort, { once: true })
      })
    }
  }
}

const summarizeWithRetry = async (
  text: string,
  request: AssistantRequestSnapshot,
  signal: AbortSignal,
  maxInputTokens: number,
  contextLength: number,
  update = false,
  outputTokenOverride?: number
): Promise<string> => {
  const prompt = update ? UPDATE_SUMMARY_PROMPT : INITIAL_SUMMARY_PROMPT
  const outputTokens = outputTokenOverride ?? getSummaryOutputTokens(contextLength)
  try {
    return await callSummaryModelWithRetry(text, request, signal, prompt, outputTokens)
  } catch (error) {
    if (!isContextLengthExceededError(error) || estimateTextTokens(text) <= 512) {
      throw error
    }
    const halves = splitText(text, Math.max(256, Math.floor(maxInputTokens / 2)))
    if (halves.length < 2) {
      throw error
    }
    const parts = await Promise.all(
      halves.map((part) => callSummaryModelWithRetry(part, request, signal, prompt, outputTokens))
    )
    return callSummaryModelWithRetry(parts.join('\n\n'), request, signal, prompt, outputTokens)
  }
}

const samePrefix = (candidate: string[], current: string[]) =>
  candidate.length <= current.length && candidate.every((id, index) => id === current[index])

const commonChunkPrefix = (left: string[], right: string[]) => {
  let index = 0
  while (index < left.length && index < right.length && left[index] === right[index]) {
    index += 1
  }
  return index
}

const resolveRequest = (request: AssistantRequestSnapshot) => {
  const { providers, models } = useProviders.getState()
  const model = models.find((item) => item.id === request.modelId)
  const provider = model
    ? getModelProvider(model)
    : providers.find((item) => item.id === request.providerId)
  if (!provider?.apiKey) {
    return null
  }
  return { provider, model }
}

const runTask = async (
  record: ContextSummaryRecord,
  sourceText: string[],
  request: AssistantRequestSnapshot,
  outputTokenCap?: number,
  seedRecord?: ContextSummaryRecord
) => {
  const contextLength = Math.max(2_048, request.contextLength ?? DEFAULT_CONTEXT_LENGTH)
  const modelMaxOutput =
    useProviders.getState().models.find((model) => model.id === request.modelId)?.maxOutputTokens ??
    request.maxOutputTokens
  const summaryOutputTokens = Math.max(
    256,
    Math.min(outputTokenCap ?? getSummaryOutputTokens(contextLength), modelMaxOutput ?? 65_536)
  )
  const summarizerOverhead = Math.min(4_096, Math.floor(contextLength * 0.05))
  const maxInputTokens = Math.max(
    256,
    Math.min(
      524_288,
      Math.floor(contextLength * 0.65),
      contextLength - summaryOutputTokens - summarizerOverhead
    )
  )
  const plannedChunks = buildInputChunks(sourceText, maxInputTokens)
  const persistedChunks = record.inputChunks ?? []
  const chunks = persistedChunks.length > 0 ? persistedChunks : plannedChunks
  // 增量摘要：上一份 checkpoint 的分块与本次前缀一致时，只补新增轮次，避免整段历史重算。
  const reusableChunkCount =
    record.chunkSummaries.length === 0 && seedRecord
      ? Math.min(
          seedRecord.chunkSummaries.length,
          commonChunkPrefix(seedRecord.inputChunks ?? [], plannedChunks)
        )
      : 0
  const seededSummaries =
    reusableChunkCount > 0 && seedRecord
      ? seedRecord.chunkSummaries.slice(0, reusableChunkCount)
      : record.chunkSummaries
  const controller = new AbortController()
  let current: ContextSummaryRecord = {
    ...record,
    inputChunks: chunks,
    chunkSummaries: seededSummaries,
    status: 'running',
    error: undefined,
  }
  try {
    await saveIfCurrent(current)
    while (current.chunkSummaries.length < chunks.length) {
      const chunk = chunks[current.chunkSummaries.length]
      if (chunk === undefined) {
        throw new Error('Summary chunk progress is inconsistent')
      }
      const next = await summarizeWithRetry(
        chunk,
        request,
        controller.signal,
        maxInputTokens,
        contextLength,
        false,
        chunks.length === 1
          ? summaryOutputTokens
          : getIntermediateSummaryTokens(contextLength, maxInputTokens)
      )
      current = {
        ...current,
        chunkSummaries: [...current.chunkSummaries, next],
        updatedAt: Date.now(),
      }
      await saveIfCurrent(current)
    }

    if (current.mergeInput.length === 0) {
      const initial = [
        ...current.chunkSummaries.map(
          (summary, index) => `[CONVERSATION CHUNK ${index + 1}]\n${summary}`
        ),
      ]
      current = { ...current, mergeInput: initial, mergeResults: [], updatedAt: Date.now() }
      await saveIfCurrent(current)
    }

    while (current.mergeInput.length > 1) {
      const groups = groupTexts(current.mergeInput, maxInputTokens)
      if (groups.length >= current.mergeInput.length) {
        throw new ApiError('protocol', 'Summary merge did not reduce input')
      }
      while (current.mergeResults.length < groups.length) {
        const group = groups[current.mergeResults.length]
        if (group === undefined) {
          throw new Error('Summary merge progress is inconsistent')
        }
        const merged = await summarizeWithRetry(
          group.join('\n\n'),
          request,
          controller.signal,
          maxInputTokens,
          contextLength,
          true,
          groups.length === 1
            ? summaryOutputTokens
            : getIntermediateSummaryTokens(contextLength, maxInputTokens)
        )
        current = {
          ...current,
          mergeResults: [...current.mergeResults, merged],
          updatedAt: Date.now(),
        }
        await saveIfCurrent(current)
      }
      current = {
        ...current,
        mergeInput: current.mergeResults,
        mergeResults: [],
        updatedAt: Date.now(),
      }
      await saveIfCurrent(current)
    }

    const content = current.mergeInput[0] ?? current.chunkSummaries[0] ?? ''
    current = { ...current, content, status: 'complete', error: undefined, updatedAt: Date.now() }
    await saveIfCurrent(current)
    await pruneContextSummaries(current.sessionId, current.id)
  } catch (error) {
    if (error instanceof StaleContextSummaryError) {
      await db.deleteContextSummaryIfSource(current.id, current.sourceHash)
      return
    }
    current = {
      ...current,
      status: 'failed',
      error: error instanceof Error ? error.message : String(error),
      updatedAt: Date.now(),
    }
    try {
      await db.saveContextSummaryIfCurrent(current)
    } catch {
      // The raw history is canonical; a failed summary checkpoint can be retried.
    }
    throw error
  }
}

/** 每个会话只保留最近三份 checkpoint，避免长会话无限堆积分块数据。 */
const pruneContextSummaries = async (sessionId: string, keepId: string) => {
  const summaries = await db.loadContextSummaries(sessionId)
  const keep = [...summaries]
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .slice(0, 3)
    .map((summary) => summary.id)
  if (!keep.includes(keepId)) {
    keep.push(keepId)
  }
  await db.pruneContextSummaries(sessionId, keep)
}

export const loadSummaryForBranch = async (sessionId: string, history: Message[]) => {
  const sourceIds = getContextRounds(history).flatMap(([user, reply]) => [user.id, reply.id])
  if (sourceIds.length === 0) {
    return undefined
  }
  const summaries = await db.loadContextSummaries(sessionId)
  return summaries
    .filter(
      (item) =>
        item.status === 'complete' &&
        item.content &&
        item.sourceMessageIds.length > 0 &&
        samePrefix(item.sourceMessageIds, sourceIds)
    )
    .sort(
      (left, right) =>
        right.sourceMessageIds.length - left.sourceMessageIds.length ||
        right.updatedAt - left.updatedAt
    )[0]
}

/** `sourceMessageIds` scopes the status to checkpoints that still match the current branch. */
export const getSummaryStatus = async (sessionId: string, sourceMessageIds?: string[]) => {
  const summaries = await db.loadContextSummaries(sessionId)
  return selectSummaryStatus(
    filterSummariesForBranch(summaries, sourceMessageIds),
    activeTasks.has(sessionId)
  )
}

export const isContextSummaryActive = (sessionId: string) => activeTasks.has(sessionId)

export const scheduleContextSummary = (
  sessionId: string,
  history: Message[],
  request: AssistantRequestSnapshot,
  force = false
): SummaryScheduleResult => {
  const rounds = getContextRounds(history)
  const contextLength = Math.max(2_048, request.contextLength ?? DEFAULT_CONTEXT_LENGTH)
  const roundTokens = rounds.map((round) =>
    estimateTextTokens(round.map(contextSourceText).join('\n'))
  )
  const retainedRounds = force
    ? getManualRetainedRounds(roundTokens, contextLength)
    : getRecentContextWindowRoundCount(
        roundTokens,
        contextLength,
        request.contextPolicy.recentContextWindowPercent
      )
  if (rounds.length <= retainedRounds) {
    return 'too-short'
  }
  if (activeTasks.has(sessionId)) {
    return 'busy'
  }
  const oldRounds = rounds.slice(0, -retainedRounds)
  const sourceMessageIds = oldRounds.flatMap(([user, reply]) => [user.id, reply.id])
  const branchKey = sourceMessageIds.at(-1) ?? ''
  if (!branchKey) {
    return 'too-short'
  }
  if (!resolveRequest(request)) {
    return 'no-provider'
  }
  const sourceMessages = oldRounds.flat()
  const sourceText = oldRounds
    .map((round) => round.map(contextSourceTextForSummary).join('\n'))
    .filter(Boolean)
  const sourceTokens = estimateTextTokens(sourceText.join('\n'))
  // 自动任务只需避免空内容；手动压缩要求更高的最低收益。
  if (force ? !canCompressManually(sourceTokens) : sourceTokens < 512) {
    return 'too-short'
  }
  const outputTokenCap = force
    ? getManualSummaryOutputTokens(sourceTokens, getSummaryOutputTokens(contextLength))
    : undefined
  const sourceHash = contextSourceHash(sourceMessages)
  const taskConfigHash = `${request.providerId}:${request.modelId}:${request.contextLength ?? DEFAULT_CONTEXT_LENGTH}:window-${normalizeRecentContextWindowPercent(
    request.contextPolicy.recentContextWindowPercent
  )}:summary-v5:full-checkpoint`
  // 手动压缩用独立记录，失败时不会覆盖上一份可用 checkpoint。
  const taskId = force
    ? `${sessionId}:${branchKey}:manual-${Date.now()}`
    : `${sessionId}:${branchKey}`

  const task = taskQueue.then(async () => {
    const summaries = await db.loadContextSummaries(sessionId)
    const previous = summaries.find((item) => item.id === taskId)
    if (
      !force &&
      previous?.status === 'complete' &&
      previous.sourceHash === sourceHash &&
      previous.taskConfigHash === taskConfigHash &&
      previous.providerId === request.providerId &&
      previous.modelId === request.modelId
    ) {
      return
    }
    const chosenRequest = request
    // 自动摘要复用兼容的旧分块，只生成新增轮次；手动压缩总是从原文重新生成。
    const seedRecord = force
      ? undefined
      : summaries
          .filter(
            (item) =>
              item.status === 'complete' &&
              Boolean(item.content) &&
              item.taskConfigHash === taskConfigHash &&
              item.providerId === chosenRequest.providerId &&
              item.modelId === chosenRequest.modelId &&
              item.inputChunks !== undefined &&
              item.inputChunks.length > 0 &&
              item.chunkSummaries.length === item.inputChunks.length &&
              samePrefix(item.sourceMessageIds, sourceMessageIds)
          )
          .sort((left, right) => right.sourceMessageIds.length - left.sourceMessageIds.length)[0]
    const initial: ContextSummaryRecord =
      !force &&
      previous?.sourceHash === sourceHash &&
      previous.taskConfigHash === taskConfigHash &&
      previous.providerId === chosenRequest.providerId &&
      previous.modelId === chosenRequest.modelId
        ? { ...previous, status: 'pending', updatedAt: Date.now() }
        : {
            id: taskId,
            sessionId,
            branchKey,
            sourceMessageIds,
            sourceHash,
            taskConfigHash,
            baseSummary: '',
            inputChunks: [],
            chunkSummaries: [],
            mergeInput: [],
            mergeResults: [],
            content: '',
            providerId: chosenRequest.providerId,
            modelId: chosenRequest.modelId,
            status: 'pending',
            updatedAt: Date.now(),
          }
    if (!(await db.saveContextSummaryIfCurrent(initial))) {
      return
    }
    await runTask(initial, sourceText, chosenRequest, outputTokenCap, seedRecord)
  })
  taskQueue = task.catch(() => {})
  const tracked = task
    .catch(() => {})
    .finally(() => {
      activeTasks.delete(sessionId)
    })
  activeTasks.set(sessionId, tracked)
  return 'started'
}
