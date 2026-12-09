import { DEFAULT_CONTEXT_LENGTH } from '../../services/providers/types.js'

export const CONTEXT_LENGTH_PRESETS = [
  '200K',
  '256K',
  '400K',
  '512K',
  '1M',
] as const

export const MAX_OUTPUT_PRESETS = ['8K', '16K', '32K', '64K'] as const

/** 会话级预算只允许调低模型窗口，因此单独提供一组常用档位。 */
export const SESSION_CONTEXT_BUDGET_PRESETS = [
  '128K',
  '200K',
  '256K',
  '300K',
  '400K',
  '512K',
  '1M',
] as const

export const parseContextLength = (input: string): number | null => {
  const value = input.trim()
  if (!value) {
    return DEFAULT_CONTEXT_LENGTH
  }
  const match = /^(\d+(?:\.\d+)?)\s*([km])?$/i.exec(value)
  if (!match) {
    return null
  }
  const unit = match[2]?.toLowerCase()
  const multiplier = unit === 'm' ? 1024 * 1024 : unit === 'k' ? 1024 : 1
  const tokens = Number(match[1]) * multiplier
  return Number.isSafeInteger(tokens) && tokens > 0 ? tokens : null
}

export const formatContextLength = (tokens: number): string => {
  if (tokens >= 1024 * 1024) {
    return `${Math.round((tokens / (1024 * 1024)) * 10) / 10}M`
  }
  if (tokens >= 1024) {
    return `${Math.round((tokens / 1024) * 10) / 10}K`
  }
  return String(tokens)
}
