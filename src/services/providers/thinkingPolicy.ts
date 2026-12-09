import {
  THINKING_EFFORTS,
  type ModelProfile,
  type ModelProvider,
  type ThinkingPreset,
} from './types.js'
import { getOfficialKimiModel } from './kimiModels.js'

/** Defaults are keyed by the configured service, with model exceptions chosen explicitly. */
const providerDefaults: Readonly<Record<string, ThinkingPreset>> = {
  dashscope: 'enable-thinking',
  zhipu: 'thinking-type',
  moonshot: 'thinking-type',
  siliconflow: 'siliconflow',
}

export const resolveThinkingPreset = (
  provider: Pick<ModelProvider, 'id' | 'baseUrl' | 'thinkingPreset'>,
  model?: Partial<Pick<ModelProfile, 'model' | 'thinkingPresetOverride'>>
): ThinkingPreset => {
  return (
    (model?.model
      ? getOfficialKimiModel(provider.baseUrl, model.model)?.thinkingPreset
      : undefined) ??
    model?.thinkingPresetOverride ??
    provider.thinkingPreset ??
    (Object.hasOwn(providerDefaults, provider.id) ? providerDefaults[provider.id] : 'effort')
  )
}

export const isAlwaysThinking = (preset: ThinkingPreset | undefined) =>
  preset === 'thinking-type-on' ||
  preset === 'thinking-type-always' ||
  preset === 'kimi-preserved' ||
  preset === 'kimi-k2-preserved'

/** Only Kimi's preserved-thinking APIs require raw reasoning from earlier turns. */
export const preservesThinking = (preset: ThinkingPreset | undefined) =>
  preset === 'kimi-preserved' || preset === 'kimi-k2-preserved'

export const thinkingCountsTowardOutput = (preset: ThinkingPreset | undefined) =>
  preservesThinking(preset) ||
  preset === 'thinking-type' ||
  preset === 'thinking-type-effort' ||
  preset === 'thinking-type-on' ||
  preset === 'thinking-type-always'

const thinkingParameterNames =
  '(?:enable_thinking|thinking_budget|reasoning_effort|thinking|output_config)'

export const isUnsupportedThinkingParameterMessage = (message: string) =>
  new RegExp(
    `(?:(?:does not support (?:the )?parameter|unsupported parameter)\\s*[\\x60'"“”]?\\s*${thinkingParameterNames}\\b|parameter\\s*[\\x60'"“”]?\\s*${thinkingParameterNames}\\b.{0,30}(?:not supported|unsupported))`,
    'i'
  ).test(message)

const fullEffort = ['auto', 'low', 'high', 'max'] as const

export const getPresetEfforts = (
  preset: ThinkingPreset | undefined
): readonly (typeof THINKING_EFFORTS)[number][] => {
  switch (preset) {
    case 'uncontrolled':
    case 'enable-thinking':
    case 'thinking-type':
    case 'thinking-type-on':
    case 'kimi-k2-preserved':
      return []
    case 'thinking-type-effort':
    case 'thinking-type-always':
      return fullEffort
    case 'kimi-preserved':
      return ['low', 'high', 'max']
    default:
      return THINKING_EFFORTS
  }
}
