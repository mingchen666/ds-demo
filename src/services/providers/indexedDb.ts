import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { ModelProfile, ModelProvider } from './types.js'

/** Web/H5 IndexedDB storage adapter for provider and model profiles. */
interface ProviderDB extends DBSchema {
  providers: { key: string; value: ModelProvider }
  models: { key: string; value: ModelProfile }
}

let dbPromise: Promise<IDBPDatabase<ProviderDB>> | null = null

const getDB = () =>
  (dbPromise ??= openDB<ProviderDB>('chat-demo-providers', 1, {
    upgrade(db) {
      db.createObjectStore('providers', { keyPath: 'id' })
      db.createObjectStore('models', { keyPath: 'id' })
    },
  }).catch((error: unknown) => {
    dbPromise = null
    throw error
  }))

export const loadProviders = async (): Promise<ModelProvider[]> =>
  (await getDB()).getAll('providers')

export const loadModels = async (): Promise<ModelProfile[]> => (await getDB()).getAll('models')

export const saveProvider = async (provider: ModelProvider): Promise<void> => {
  await (await getDB()).put('providers', provider)
}

export const saveModel = async (model: ModelProfile): Promise<void> => {
  await (await getDB()).put('models', model)
}

export const deleteProvider = async (providerId: string): Promise<void> => {
  const db = await getDB()
  const tx = db.transaction(['providers', 'models'], 'readwrite')
  await Promise.all([
    tx.objectStore('providers').delete(providerId),
    (async () => {
      for (let cursor = await tx.objectStore('models').openCursor(); cursor; cursor = await cursor.continue()) {
        if (cursor.value.providerId === providerId) {
          await cursor.delete()
        }
      }
    })(),
    tx.done,
  ])
}

export const deleteModel = async (modelId: string): Promise<void> => {
  await (await getDB()).delete('models', modelId)
}

export const replaceProviderData = async (providers: ModelProvider[], models: ModelProfile[]) => {
  const tx = (await getDB()).transaction(['providers', 'models'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        await tx.objectStore('providers').clear()
        await tx.objectStore('models').clear()
        for (const provider of providers) {
          await tx.objectStore('providers').put(provider)
        }
        for (const model of models) {
          await tx.objectStore('models').put(model)
        }
      } catch (error) {
        tx.abort()
        throw error
      }
    })(),
    tx.done,
  ])
}
