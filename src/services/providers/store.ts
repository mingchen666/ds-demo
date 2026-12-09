import { create } from 'zustand'
import { applySearchDefaults, readApiKey } from '../settings.js'
import { DEFAULT_MODELS, DEFAULT_PROVIDERS } from './defaults.js'
import {
  BUILTIN_CATALOG_VERSION,
  findBuiltinModelPreset,
  mergeBuiltinCatalog,
} from './builtinCatalog.js'
import { getOfficialKimiModel } from './kimiModels.js'
import type { RemoteModel } from './models.js'
import {
  deleteModel as deleteStoredModel,
  deleteProvider as deleteStoredProvider,
  loadModels,
  loadProviders,
  saveModel,
  saveProvider,
} from './storage.js'
import {
  DEFAULT_CONTEXT_LENGTH,
  DEFAULT_MODEL_ID,
  normalizeStoredModelCapabilities,
  resolveProviderBaseUrl,
  type ModelProfile,
  type ModelProvider,
} from './types.js'

type ProviderState = {
  ready: boolean
  providers: ModelProvider[]
  models: ModelProfile[]
  selectedModelId: string
  initError: string | null
  initialize: () => Promise<void>
  addProvider: (provider: Omit<ModelProvider, 'id'>) => Promise<string>
  updateProvider: (provider: ModelProvider) => Promise<void>
  removeProvider: (providerId: string) => Promise<void>
  toggleProvider: (providerId: string) => void
  addModel: (model: Omit<ModelProfile, 'id'>) => Promise<string>
  updateModel: (model: ModelProfile) => Promise<void>
  removeModel: (modelId: string) => Promise<void>
  restoreBuiltinModels: (providerId: string) => Promise<string[]>
  selectModel: (modelId: string) => void
  importModels: (providerId: string, remoteModels: RemoteModel[]) => Promise<string[]>
}

const createId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

const SELECTED_MODEL_KEY = 'chat-demo:selected-model'
const PROVIDER_ENABLED_PREFIX = 'chat-demo:provider-enabled:'
const BUILTIN_CATALOG_VERSION_KEY = 'chat-demo:builtin-model-catalog-version'

const readPreference = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const writePreference = (key: string, value: string | null) => {
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, value)
    }
  } catch {
    return
  }
}

const readProviderEnabled = (provider: ModelProvider) => {
  const saved = readPreference(`${PROVIDER_ENABLED_PREFIX}${provider.id}`)
  return saved === 'true' || saved === 'false'
    ? saved === 'true'
    : (provider.enabled ?? provider.id === 'deepseek-official')
}

const hasDeepSeekApiKey = (providers: readonly ModelProvider[]) =>
  providers.some((provider) => provider.id === 'deepseek-official' && provider.apiKey.trim())

const syncSearchDefaults = (providers: readonly ModelProvider[]) => {
  applySearchDefaults(hasDeepSeekApiKey(providers))
}

const availableModelId = (
  models: ModelProfile[],
  providers: ModelProvider[],
  selectedModelId: string
) => {
  const enabledProviders = new Set(
    providers.filter((provider) => provider.enabled).map((provider) => provider.id)
  )
  const available = models.filter((model) => enabledProviders.has(model.providerId))
  return available.some((model) => model.id === selectedModelId)
    ? selectedModelId
    : (available[0]?.id ?? '')
}

const stripLegacyModelPrompt = <T extends object>(model: T) => {
  const normalized = { ...model } as T & { systemPrompt?: string }
  const hadLegacyPrompt = 'systemPrompt' in normalized
  delete normalized.systemPrompt
  return { normalized: normalized as T, hadLegacyPrompt }
}

export const useProviders = create<ProviderState>((set, get) => ({
  ready: false,
  providers: [],
  models: [],
  selectedModelId: readPreference(SELECTED_MODEL_KEY) ?? DEFAULT_MODEL_ID,
  initError: null,
  initialize: async () => {
    try {
      let providers = (await loadProviders()).map((provider) => ({
        ...provider,
        name: provider.id === 'deepseek-official' ? 'DeepSeek' : provider.name,
        baseUrl: resolveProviderBaseUrl(provider),
        enabled: readProviderEnabled(provider),
      }))
      if (providers.length === 0) {
        const apiKey = readApiKey()
        providers = DEFAULT_PROVIDERS.map((provider) =>
          provider.id === 'deepseek-official' ? { ...provider, apiKey: apiKey ?? '' } : provider
        )
        for (const provider of providers) {
          await saveProvider(provider)
        }
        for (const model of DEFAULT_MODELS) {
          await saveModel(model)
        }
      }
      if (!providers.some((provider) => provider.id === 'custom-provider')) {
        const customProvider = DEFAULT_PROVIDERS.find(
          (provider) => provider.id === 'custom-provider'
        )
        if (customProvider) {
          await saveProvider(customProvider)
          providers = [...providers, customProvider]
        }
      }
      const order = new Map(DEFAULT_PROVIDERS.map((provider, index) => [provider.id, index]))
      providers = [...providers].sort((a, b) => {
        const aIndex = order.get(a.id) ?? Number.MAX_SAFE_INTEGER
        const bIndex = order.get(b.id) ?? Number.MAX_SAFE_INTEGER
        return aIndex - bIndex
      })
      syncSearchDefaults(providers)
      const storedModels = await loadModels()
      let models: ModelProfile[] = await Promise.all(
        storedModels.map(async (model) => {
          const { normalized, hadLegacyPrompt } = stripLegacyModelPrompt(model)
          const capabilities = normalizeStoredModelCapabilities(
            normalized.id,
            normalized.providerId,
            normalized.model,
            normalized.capabilities
          )
          const provider = providers.find((item) => item.id === normalized.providerId)
          const contextLength =
            normalized.contextLength ??
            (provider?.protocol === 'openai-chat'
              ? getOfficialKimiModel(provider.baseUrl, normalized.model)?.contextLength
              : undefined) ??
            DEFAULT_CONTEXT_LENGTH
          const next = {
            ...normalized,
            enabled: normalized.enabled ?? true,
            capabilities,
            contextLength,
          }
          if (
            hadLegacyPrompt ||
            capabilities.join(',') !== (model.capabilities ?? []).join(',') ||
            contextLength !== model.contextLength
          ) {
            await saveModel(next)
          }
          return next
        })
      )
      if (
        Number(readPreference(BUILTIN_CATALOG_VERSION_KEY) ?? 0) < BUILTIN_CATALOG_VERSION
      ) {
        const merged = mergeBuiltinCatalog(models, providers, createId)
        for (const model of [...merged.updated, ...merged.added]) {
          await saveModel(model)
        }
        models = merged.models
        writePreference(BUILTIN_CATALOG_VERSION_KEY, String(BUILTIN_CATALOG_VERSION))
      }
      providers = providers.map((provider) => ({
        ...provider,
        enabled: readProviderEnabled(provider),
      }))
      const selectedModelId = availableModelId(models, providers, get().selectedModelId)
      writePreference(SELECTED_MODEL_KEY, selectedModelId)
      set({ ready: true, providers, models, selectedModelId, initError: null })
    } catch (error) {
      set({
        ready: true,
        initError: error instanceof Error ? error.message : String(error),
      })
    }
  },
  addProvider: async (provider) => {
    const id = createId()
    const next = { ...provider, id }
    await saveProvider(next)
    set((state) => ({ providers: [...state.providers, next] }))
    return id
  },
  updateProvider: async (provider) => {
    const next = { ...provider, baseUrl: resolveProviderBaseUrl(provider) }
    await saveProvider(next)
    const providers = get().providers.map((item) =>
      item.id === next.id ? { ...next, enabled: item.enabled } : item
    )
    syncSearchDefaults(providers)
    set({
      providers,
    })
  },
  removeProvider: async (providerId) => {
    await deleteStoredProvider(providerId)
    writePreference(`${PROVIDER_ENABLED_PREFIX}${providerId}`, null)
    set((state) => {
      const models = state.models.filter((model) => model.providerId !== providerId)
      const providers = state.providers.filter((provider) => provider.id !== providerId)
      const selectedModelId = availableModelId(models, providers, state.selectedModelId)
      writePreference(SELECTED_MODEL_KEY, selectedModelId)
      return {
        providers,
        models,
        selectedModelId,
      }
    })
  },
  toggleProvider: (providerId) => {
    set((state) => {
      const providers = state.providers.map((provider) =>
        provider.id === providerId ? { ...provider, enabled: !provider.enabled } : provider
      )
      const provider = providers.find((item) => item.id === providerId)
      if (!provider) {
        return state
      }
      const selectedModelId = availableModelId(state.models, providers, state.selectedModelId)
      writePreference(`${PROVIDER_ENABLED_PREFIX}${providerId}`, String(provider.enabled))
      writePreference(SELECTED_MODEL_KEY, selectedModelId)
      return { providers, selectedModelId }
    })
  },
  addModel: async (model) => {
    const id = createId()
    const preset = findBuiltinModelPreset(model.providerId, model.model)
    const maxOutputTokens = model.maxOutputTokens ?? preset?.maxOutputTokens
    const next = {
      ...stripLegacyModelPrompt(model).normalized,
      id,
      contextLength:
        model.contextLength ?? preset?.contextLength ?? DEFAULT_CONTEXT_LENGTH,
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
    }
    await saveModel(next)
    set((state) => {
      const models = [...state.models, next]
      const selectedModelId = availableModelId(models, state.providers, state.selectedModelId)
      writePreference(SELECTED_MODEL_KEY, selectedModelId)
      return { models, selectedModelId }
    })
    return id
  },
  updateModel: async (model) => {
    const next = {
      ...stripLegacyModelPrompt(model).normalized,
      contextLength: model.contextLength ?? DEFAULT_CONTEXT_LENGTH,
    }
    await saveModel(next)
    set((state) => ({
      models: state.models.map((item) => (item.id === model.id ? next : item)),
    }))
  },
  removeModel: async (modelId) => {
    await deleteStoredModel(modelId)
    set((state) => {
      const models = state.models.filter((model) => model.id !== modelId)
      const selectedModelId = availableModelId(models, state.providers, state.selectedModelId)
      writePreference(SELECTED_MODEL_KEY, selectedModelId)
      return { models, selectedModelId }
    })
  },
  restoreBuiltinModels: async (providerId) => {
    const provider = get().providers.find((item) => item.id === providerId)
    if (!provider) {
      return []
    }
    const merged = mergeBuiltinCatalog(get().models, [provider], createId, false)
    for (const model of [...merged.updated, ...merged.added]) {
      await saveModel(model)
    }
    set({ models: merged.models })
    return merged.added.map((model) => model.name)
  },
  selectModel: (modelId) => {
    const { models, providers } = get()
    if (
      !models.some(
        (model) =>
          model.id === modelId &&
          providers.some((provider) => provider.id === model.providerId && provider.enabled)
      )
    ) {
      return
    }
    writePreference(SELECTED_MODEL_KEY, modelId)
    set({ selectedModelId: modelId })
  },
  importModels: async (providerId, remoteModels) => {
    const provider = get().providers.find((item) => item.id === providerId)
    const existing = new Set(
      get()
        .models.filter((model) => model.providerId === providerId)
        .map((model) => model.model)
    )
    const imports = remoteModels
      .filter((model) => !existing.has(model.id))
      .map((model) => {
        const kimi = provider?.protocol === 'openai-chat'
          ? getOfficialKimiModel(provider.baseUrl, model.id)
          : undefined
        const preset = findBuiltinModelPreset(providerId, model.id)
        return {
          providerId,
          name: preset?.name ?? kimi?.name ?? model.id,
          model: model.id,
          enabled: true,
          capabilities: preset?.capabilities ?? ([] as const),
          contextLength:
            preset?.contextLength ??
            kimi?.contextLength ??
            model.contextLength ??
            DEFAULT_CONTEXT_LENGTH,
          ...(preset?.maxOutputTokens ? { maxOutputTokens: preset.maxOutputTokens } : {}),
          ...(preset?.thinkingPresetOverride
            ? { thinkingPresetOverride: preset.thinkingPresetOverride }
            : {}),
        }
      })
    for (const model of imports) {
      await get().addModel(model)
    }
    return imports.map((model) => model.model)
  },
}))

export const getSelectedModel = () => {
  const { models, providers, selectedModelId } = useProviders.getState()
  return models.find(
    (model) =>
      model.id === selectedModelId &&
      providers.some((provider) => provider.id === model.providerId && provider.enabled)
  )
}

export const SPEECH_PROVIDER_ID = 'deepseek-official'

export const getSpeechProvider = () => {
  const provider = useProviders.getState().providers.find((item) => item.id === SPEECH_PROVIDER_ID)
  if (!provider) {
    throw new Error('Speech provider is unavailable')
  }
  return provider
}

export const getModelProvider = (model: ModelProfile) => {
  const { providers } = useProviders.getState()
  return providers.find((provider) => provider.id === model.providerId)
}
