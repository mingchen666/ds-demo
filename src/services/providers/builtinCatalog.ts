import {
  normalizeModelCapabilities,
  type ModelCapability,
  type ModelProfile,
  type ModelProvider,
  type ThinkingPreset,
} from './types.js'

/**
 * 内置模型目录：每个内置服务商预置少量常用/最新模型，开箱即可选择。
 *
 * 模型 ID、上下文窗口和最大输出按各服务商 2026-11 的公开文档配置；
 * 同一模型在不同服务商的实际窗口可能不同（例如硅基流动的托管版本），
 * 因此这里按 providerId + model 逐条声明，不能跨服务商复用。
 */
export type BuiltinModelPreset = {
  /** 稳定标识；仅用于全新安装的初始档案和测试，已有安装按 providerId + model 匹配。 */
  id: string
  providerId: string
  name: string
  model: string
  contextLength: number
  maxOutputTokens: number
  capabilities: readonly ModelCapability[]
  thinkingPresetOverride?: ThinkingPreset
  /** 旧版默认显示名；命中时允许随目录刷新为新名称。 */
  previousNames?: readonly string[]
}

/** 1M 类窗口统一按 1,048,576 tokens；界面快捷键 1M 也使用该值。 */
const ONE_MILLION = 1_048_576

export const BUILTIN_MODEL_CATALOG: readonly BuiltinModelPreset[] = [
  {
    id: 'deepseek-flash',
    providerId: 'deepseek-official',
    name: 'DeepSeek V4.1 Flash',
    model: 'deepseek-flash',
    contextLength: ONE_MILLION,
    maxOutputTokens: 393_216,
    capabilities: ['thinking', 'vision'],
    previousNames: ['DeepSeek Flash'],
  },
  {
    id: 'deepseek-v4-pro',
    providerId: 'deepseek-official',
    name: 'DeepSeek V4 Pro',
    model: 'deepseek-v4-pro',
    contextLength: ONE_MILLION,
    maxOutputTokens: 393_216,
    capabilities: ['thinking'],
  },
  {
    id: 'dashscope-qwen4-max',
    providerId: 'dashscope',
    name: 'Qwen4-Max',
    model: 'qwen4-max',
    contextLength: ONE_MILLION,
    maxOutputTokens: 262_144,
    capabilities: ['thinking', 'vision'],
  },
  {
    id: 'dashscope-qwen3.7-plus',
    providerId: 'dashscope',
    name: 'Qwen3.7-Plus',
    model: 'qwen3.7-plus',
    contextLength: ONE_MILLION,
    maxOutputTokens: 131_072,
    capabilities: ['thinking', 'vision'],
  },
  {
    id: 'dashscope-qwen3.8-flash',
    providerId: 'dashscope',
    name: 'Qwen3.8-Flash',
    model: 'qwen3.8-flash',
    contextLength: ONE_MILLION,
    maxOutputTokens: 131_072,
    capabilities: ['thinking', 'vision'],
  },
  {
    id: 'zhipu-glm-5.3',
    providerId: 'zhipu',
    name: 'GLM-5.3',
    model: 'glm-5.3',
    contextLength: ONE_MILLION,
    maxOutputTokens: 131_072,
    capabilities: ['thinking'],
    thinkingPresetOverride: 'thinking-type-always',
  },
  {
    id: 'zhipu-glm-5.3-flash',
    providerId: 'zhipu',
    name: 'GLM-5.3-Flash',
    model: 'glm-5.3-flash',
    contextLength: ONE_MILLION,
    maxOutputTokens: 131_072,
    capabilities: ['thinking', 'vision'],
    thinkingPresetOverride: 'thinking-type-always',
  },
  {
    id: 'moonshot-kimi-k3.1-pro',
    providerId: 'moonshot',
    name: 'Kimi K3.1 Pro',
    model: 'kimi-k3.1-pro',
    contextLength: ONE_MILLION,
    maxOutputTokens: 131_072,
    capabilities: ['thinking', 'vision'],
    thinkingPresetOverride: 'kimi-preserved',
  },
  {
    id: 'moonshot-kimi-k3.1-pro-highspeed',
    providerId: 'moonshot',
    name: 'Kimi K3.1 Pro Highspeed',
    model: 'kimi-k3.1-pro-highspeed',
    contextLength: ONE_MILLION,
    maxOutputTokens: 131_072,
    capabilities: ['thinking', 'vision'],
    thinkingPresetOverride: 'kimi-preserved',
  },
  {
    id: 'moonshot-kimi-k3',
    providerId: 'moonshot',
    name: 'Kimi K3',
    model: 'kimi-k3',
    contextLength: ONE_MILLION,
    maxOutputTokens: 131_072,
    capabilities: ['thinking', 'vision'],
    thinkingPresetOverride: 'kimi-preserved',
  },
  {
    id: 'siliconflow-deepseek-v4.1-flash',
    providerId: 'siliconflow',
    name: 'DeepSeek V4.1 Flash',
    model: 'deepseek-ai/DeepSeek-V4.1-Flash',
    contextLength: ONE_MILLION,
    maxOutputTokens: 393_216,
    capabilities: ['thinking', 'vision'],
    thinkingPresetOverride: 'siliconflow',
  },
  {
    id: 'siliconflow-deepseek-v3.2',
    providerId: 'siliconflow',
    name: 'DeepSeek V3.2',
    model: 'deepseek-ai/DeepSeek-V3.2',
    contextLength: 167_936,
    maxOutputTokens: 167_936,
    capabilities: ['thinking'],
    thinkingPresetOverride: 'siliconflow',
  },
  {
    id: 'siliconflow-qwen3.8-27b',
    providerId: 'siliconflow',
    name: 'Qwen3.8-27B',
    model: 'Qwen/Qwen3.8-27B',
    contextLength: 262_144,
    maxOutputTokens: 262_144,
    capabilities: ['thinking', 'vision'],
    thinkingPresetOverride: 'enable-thinking',
  },
]

/** 内置目录版本；变更预置模型或窗口数据时递增，已有安装会合并新增并修正同名内置档案。 */
export const BUILTIN_CATALOG_VERSION = 1

export const findBuiltinModelPreset = (providerId: string, modelId: string) =>
  BUILTIN_MODEL_CATALOG.find(
    (preset) => preset.providerId === providerId && preset.model === modelId
  )

export const hasBuiltinModels = (providerId: string) =>
  BUILTIN_MODEL_CATALOG.some((preset) => preset.providerId === providerId)

export const toModelProfile = (preset: BuiltinModelPreset, id = preset.id): ModelProfile => ({
  id,
  providerId: preset.providerId,
  name: preset.name,
  model: preset.model,
  enabled: true,
  capabilities: preset.capabilities,
  contextLength: preset.contextLength,
  maxOutputTokens: preset.maxOutputTokens,
  ...(preset.thinkingPresetOverride
    ? { thinkingPresetOverride: preset.thinkingPresetOverride }
    : {}),
})

const shouldRefreshName = (current: ModelProfile, preset: BuiltinModelPreset) =>
  current.name === current.model ||
  current.name === preset.name ||
  (preset.previousNames ?? []).includes(current.name)

const sameFacts = (current: ModelProfile, next: ModelProfile) =>
  current.name === next.name &&
  current.contextLength === next.contextLength &&
  current.maxOutputTokens === next.maxOutputTokens &&
  (current.capabilities ?? []).join(',') === next.capabilities.join(',') &&
  current.thinkingPresetOverride === next.thinkingPresetOverride

export type BuiltinCatalogMerge = {
  models: ModelProfile[]
  added: ModelProfile[]
  updated: ModelProfile[]
}

/**
 * 将内置目录合并进现有档案：
 * - 缺少的预置模型按新档案加入；
 * - 同名内置模型修正上下文窗口、最大输出和能力，保留用户的思考覆盖；
 * - 自定义模型及名称保留不动。
 */
export const mergeBuiltinCatalog = (
  models: readonly ModelProfile[],
  providers: readonly Pick<ModelProvider, 'id'>[],
  createId: () => string,
  /** false 时只补入缺少的预置模型，不修改已有档案。 */
  updateExisting = true
): BuiltinCatalogMerge => {
  const availableProviders = new Set(providers.map((provider) => provider.id))
  const next = models.map((model) => ({ ...model }))
  const added: ModelProfile[] = []
  const updated: ModelProfile[] = []

  for (const preset of BUILTIN_MODEL_CATALOG) {
    if (!availableProviders.has(preset.providerId)) {
      continue
    }
    const index = next.findIndex(
      (model) => model.providerId === preset.providerId && model.model === preset.model
    )
    if (index === -1) {
      const profile = toModelProfile(preset, createId())
      next.push(profile)
      added.push(profile)
      continue
    }
    if (!updateExisting) {
      continue
    }
    const current = next[index]
    const profile: ModelProfile = {
      ...current,
      name: shouldRefreshName(current, preset) ? preset.name : current.name,
      capabilities: normalizeModelCapabilities([
        ...(current.capabilities ?? []),
        ...preset.capabilities,
      ]),
      contextLength: preset.contextLength,
      maxOutputTokens: preset.maxOutputTokens,
      thinkingPresetOverride: current.thinkingPresetOverride ?? preset.thinkingPresetOverride,
    }
    if (!sameFacts(current, profile)) {
      next[index] = profile
      updated.push(profile)
    }
  }

  return { models: next, added, updated }
}
