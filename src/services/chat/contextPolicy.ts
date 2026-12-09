import { DEFAULT_CONTEXT_LENGTH } from '../providers/types.js'

export const DEFAULT_CONTEXT_COMPRESSION_THRESHOLD_PERCENT = 80
export const MIN_CONTEXT_COMPRESSION_THRESHOLD_PERCENT = 50
export const MAX_CONTEXT_COMPRESSION_THRESHOLD_PERCENT = 95

export const DEFAULT_RECENT_CONTEXT_WINDOW_PERCENT = 20
export const MIN_RECENT_CONTEXT_WINDOW_PERCENT = 5
export const MAX_RECENT_CONTEXT_WINDOW_PERCENT = 50

const normalizePercent = (value: number | undefined, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback

export const normalizeContextCompressionThresholdPercent = (value?: number) =>
  normalizePercent(
    value,
    MIN_CONTEXT_COMPRESSION_THRESHOLD_PERCENT,
    MAX_CONTEXT_COMPRESSION_THRESHOLD_PERCENT,
    DEFAULT_CONTEXT_COMPRESSION_THRESHOLD_PERCENT
  )

export const normalizeRecentContextWindowPercent = (value?: number) =>
  normalizePercent(
    value,
    MIN_RECENT_CONTEXT_WINDOW_PERCENT,
    MAX_RECENT_CONTEXT_WINDOW_PERCENT,
    DEFAULT_RECENT_CONTEXT_WINDOW_PERCENT
  )

export const isContextCompressionThresholdReached = (
  projectedContextTokens: number,
  contextLength: number,
  thresholdPercent?: number
) =>
  projectedContextTokens >=
  contextLength * (normalizeContextCompressionThresholdPercent(thresholdPercent) / 100)

/**
 * Determines how many latest conversation rounds stay raw. The window is measured
 * by estimated context tokens and always keeps at least two complete rounds.
 */
export const getRecentContextWindowRoundCount = (
  roundTokens: number[],
  contextLength: number,
  recentWindowPercent?: number
) => {
  const targetTokens = Math.max(
    0,
    Math.floor(contextLength * (normalizeRecentContextWindowPercent(recentWindowPercent) / 100))
  )
  let retainedRounds = 0
  let retainedTokens = 0
  for (let index = roundTokens.length - 1; index >= 0; index -= 1) {
    const roundTokenCount = Math.max(0, roundTokens[index] ?? 0)
    if (retainedRounds >= 2 && retainedTokens + roundTokenCount > targetTokens) {
      break
    }
    retainedRounds += 1
    retainedTokens += roundTokenCount
  }
  return retainedRounds
}

/** 手动压缩至少要覆盖这么多估算 tokens，否则压缩收益不足以抵消摘要开销。 */
export const MANUAL_SUMMARY_MIN_SOURCE_TOKENS = 2_000
export const MANUAL_SUMMARY_MAX_OUTPUT_TOKENS = 32_768
export const MANUAL_SUMMARY_OUTPUT_RATIO = 0.15

export const canCompressManually = (sourceTokens: number) =>
  sourceTokens >= MANUAL_SUMMARY_MIN_SOURCE_TOKENS

/**
 * Manual compression targets roughly a quarter of the covered raw history so that
 * clicking the button always reduces the next request, not just rewrites it.
 */
export const getManualSummaryOutputTokens = (sourceTokens: number, maxOutputTokens: number) =>
  Math.max(
    256,
    Math.min(
      MANUAL_SUMMARY_MAX_OUTPUT_TOKENS,
      maxOutputTokens,
      Math.max(512, Math.floor(Math.max(0, sourceTokens) * MANUAL_SUMMARY_OUTPUT_RATIO))
    )
  )

/** 手动压缩默认保留最近一轮；最近两轮都很小（≤10% 窗口）时保留两轮。 */
export const getManualRetainedRounds = (roundTokens: number[], contextLength: number) => {
  if (roundTokens.length === 0) {
    return 0
  }
  const recentTokens = (roundTokens.at(-1) ?? 0) + (roundTokens.at(-2) ?? 0)
  return roundTokens.length >= 2 && recentTokens <= contextLength * 0.1 ? 2 : 1
}

/**
 * A session budget can only lower the model window. Overrides above the model
 * profile would produce requests the provider rejects, so they never take effect.
 */
export const resolveContextLength = (modelContextLength?: number, sessionBudget?: number) =>
  Math.min(
    modelContextLength ?? DEFAULT_CONTEXT_LENGTH,
    sessionBudget !== undefined && sessionBudget > 0 ? sessionBudget : Number.POSITIVE_INFINITY
  )
