export type ProviderProtocol = 'deepseek-anthropic' | 'openai-chat'

export type ModelCapability =
  | 'thinking'
  /** @deprecated Web search is controlled by the conversation and search service settings. */
  | 'web-search'
  /** @deprecated Retained for stored profiles and historical reply snapshots. */
  | 'tool-calling'
  /** @deprecated Web reading is controlled by the search service, not individual models. */
  | 'read-url'
  | 'vision'
  /** @deprecated Speech uses an independent provider, not a chat-model capability. */
  | 'speech'

const MODEL_CAPABILITIES: readonly ModelCapability[] = [
  'thinking',
  'web-search',
  'tool-calling',
  'read-url',
  'vision',
  'speech',
]

export const normalizeModelCapabilities = (
  capabilities: readonly string[] | undefined
): readonly ModelCapability[] => {
  const normalized = (capabilities ?? []).map((capability) =>
    capability === 'attachments' ? 'vision' : capability
  )
  return [
    ...new Set(
      normalized.filter((capability): capability is ModelCapability =>
        MODEL_CAPABILITIES.includes(capability as ModelCapability)
      )
    ),
  ]
}

export const normalizeStoredModelCapabilities = (
  profileId: string,
  providerId: string,
  modelId: string,
  capabilities: readonly string[] | undefined
): readonly ModelCapability[] => {
  const normalized = normalizeModelCapabilities(capabilities)
  const hasLegacyVisionDeclaration =
    capabilities?.includes('attachments') ||
    (capabilities?.includes('web-search') === true && capabilities.includes('speech'))
  if (
    profileId === 'deepseek-v4-pro' &&
    providerId === 'deepseek-official' &&
    modelId === 'deepseek-v4-pro' &&
    hasLegacyVisionDeclaration
  ) {
    return normalized.filter((capability) => capability !== 'vision')
  }
  return normalized
}

/** Shared composer choices for every model with the thinking capability. */
export const THINKING_EFFORTS = ['auto', 'low', 'medium', 'high', 'max'] as const
/** `xhigh` remains readable in historical reply snapshots. */
export type ThinkingEffort = (typeof THINKING_EFFORTS)[number] | 'xhigh'

export const THINKING_PRESETS = [
  'effort',
  'effort-none',
  'enable-thinking',
  'thinking-type',
  'thinking-type-effort',
  'thinking-type-on',
  'thinking-type-always',
  'kimi-preserved',
  'kimi-k2-preserved',
  'siliconflow',
  'uncontrolled',
] as const
export type ThinkingPreset = (typeof THINKING_PRESETS)[number]

/** Fallback for models that do not publish context length metadata. */
export const DEFAULT_CONTEXT_LENGTH = 262_144
/** Default ceiling for model output; most current chat models support at least this much. */
export const DEFAULT_MODEL_MAX_OUTPUT_TOKENS = 65_536
/** Default visible reply budget when a model profile has no explicit maxTokens. */
export const DEFAULT_REPLY_OUTPUT_TOKENS = 8_192

export type ModelProvider = {
  id: string
  name: string
  protocol: ProviderProtocol
  baseUrl: string
  apiKey: string
  enabled: boolean
  thinkingPreset?: ThinkingPreset
}

export type ModelProfile = {
  id: string
  providerId: string
  name: string
  model: string
  enabled: boolean
  capabilities: readonly ModelCapability[]
  contextLength?: number
  /** 模型单次最大输出 tokens；用于限制回复和摘要的输出预算。 */
  maxOutputTokens?: number
  thinkingPresetOverride?: ThinkingPreset
  /** @deprecated Legacy data only; the composer uses the shared THINKING_EFFORTS. */
  thinkingEffortOptions?: readonly ThinkingEffort[]
  temperature?: number
  topP?: number
  maxTokens?: number
  stopSequences?: string[]
}

export const DEFAULT_PROVIDER_ID = 'deepseek-official'
export const DEFAULT_MODEL_ID = 'deepseek-flash'

export const resolveProviderBaseUrl = (
  provider: Pick<ModelProvider, 'id' | 'baseUrl'>,
  snapshotBaseUrl?: string
) => (provider.id === DEFAULT_PROVIDER_ID ? __API_ORIGIN__ : (snapshotBaseUrl ?? provider.baseUrl))
