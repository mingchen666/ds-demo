import { getStorageBackend } from '../storage/platform.js'
import type { ModelProfile, ModelProvider } from './types.js'

const getAdapter = async () =>
  getStorageBackend() === 'sqlite' ? import('./sqlite.js') : import('./indexedDb.js')

export const loadProviders = async (): Promise<ModelProvider[]> =>
  (await getAdapter()).loadProviders()

export const loadModels = async (): Promise<ModelProfile[]> => (await getAdapter()).loadModels()

export const saveProvider = async (provider: ModelProvider): Promise<void> =>
  (await getAdapter()).saveProvider(provider)

export const saveModel = async (model: ModelProfile): Promise<void> =>
  (await getAdapter()).saveModel(model)

export const deleteProvider = async (providerId: string): Promise<void> =>
  (await getAdapter()).deleteProvider(providerId)

export const deleteModel = async (modelId: string): Promise<void> =>
  (await getAdapter()).deleteModel(modelId)

export const replaceProviderData = async (
  providers: ModelProvider[],
  models: ModelProfile[]
): Promise<void> => (await getAdapter()).replaceProviderData(providers, models)
