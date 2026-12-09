import type { ModelCapability, ThinkingPreset } from './types.js'

type KimiModel = {
  name: string
  contextLength: number
  capabilities: readonly ModelCapability[]
  thinkingPreset: ThinkingPreset
}

const k3 = {
  contextLength: 1_048_576,
  capabilities: ['thinking', 'vision'],
  thinkingPreset: 'kimi-preserved',
} as const
const k2Code = {
  contextLength: 262_144,
  capabilities: ['thinking'],
  thinkingPreset: 'kimi-k2-preserved',
} as const

// Exact IDs from https://platform.kimi.com/docs/api/models-overview.
const KIMI_MODELS: Readonly<Record<string, KimiModel>> = {
  'kimi-k3.1-pro': { ...k3, name: 'Kimi K3.1 Pro' },
  'kimi-k3.1-pro-highspeed': { ...k3, name: 'Kimi K3.1 Pro Highspeed' },
  'kimi-k3': { ...k3, name: 'Kimi K3' },
  'kimi-k2.7-code': { ...k2Code, name: 'Kimi K2.7 Code' },
  'kimi-k2.7-code-highspeed': { ...k2Code, name: 'Kimi K2.7 Code Highspeed' },
  'kimi-k2.6': { ...k2Code, name: 'Kimi K2.6', thinkingPreset: 'thinking-type' },
}

export const KIMI_MODEL_SUGGESTIONS = ['kimi-k3.1-pro', 'kimi-k3.1-pro-highspeed', 'kimi-k3'].map(
  (id) => ({ id, name: KIMI_MODELS[id].name })
)

export const isOfficialKimiEndpoint = (baseUrl: string) => {
  try {
    const url = new URL(baseUrl.trim())
    return (
      (url.origin === 'https://api.moonshot.cn' || url.origin === 'https://api.moonshot.ai') &&
      /^\/v1(?:\/(?:chat\/completions|models))?\/?$/.test(url.pathname)
    )
  } catch {
    return false
  }
}

export const getOfficialKimiModel = (baseUrl: string, modelId: string) => {
  const id = modelId.trim()
  return Object.hasOwn(KIMI_MODELS, id) && isOfficialKimiEndpoint(baseUrl)
    ? KIMI_MODELS[id]
    : undefined
}

export const getKimiBackgroundOptions = (baseUrl: string, modelId: string, maxTokens: number) => {
  const model = getOfficialKimiModel(baseUrl, modelId)
  switch (model?.thinkingPreset) {
    case 'kimi-preserved':
      return {
        thinking: true,
        thinkingEffort: 'low' as const,
        maxTokens: Math.max(maxTokens, 4096),
      }
    case 'kimi-k2-preserved':
      return { maxTokens: Math.max(maxTokens, 16_384) }
    case 'thinking-type':
      return { thinking: false, maxTokens }
    default:
      return { maxTokens }
  }
}
