import { Capacitor } from '@capacitor/core'

export type StorageBackend = 'indexeddb' | 'sqlite'

let selectedBackend: StorageBackend = 'indexeddb'
let initialization: Promise<void> | null = null

const isAndroidApp = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'

export const getStorageBackend = (): StorageBackend => selectedBackend

/** Selects one storage backend for this application lifecycle and prepares it before stores mount. */
export const initializePlatformStorage = (): Promise<void> => {
  initialization ??= (async () => {
    selectedBackend = isAndroidApp() ? 'sqlite' : 'indexeddb'
    if (selectedBackend === 'sqlite') {
      const [chat, providers, memory] = await Promise.all([
        import('../chat/sqlite.js'),
        import('../providers/sqlite.js'),
        import('../memory/sqlite.js'),
      ])
      await Promise.all([
        chat.initializeChatDatabase(),
        providers.initializeProviderDatabase(),
        memory.initializeMemoryDatabase(),
      ])
    }
  })().catch((error: unknown) => {
    initialization = null
    throw error
  })
  return initialization
}
