import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { MemoryEntry } from './types.js'

/** Web/H5 IndexedDB storage adapter for global memory entries. */
interface MemoryDB extends DBSchema {
  memory_entries: { key: string; value: MemoryEntry }
}

let dbPromise: Promise<IDBPDatabase<MemoryDB>> | null = null
let connection: IDBPDatabase<MemoryDB> | undefined

const getDB = () =>
  (dbPromise ??= openDB<MemoryDB>('chat-demo-memory-v1', 1, {
    upgrade(database, oldVersion, _newVersion, transaction) {
      void transaction.done.catch(() => {})
      if (oldVersion === 0) {
        database.createObjectStore('memory_entries', { keyPath: 'id' })
      } else {
        transaction.abort()
      }
    },
    blocking() {
      connection?.close()
      connection = undefined
      dbPromise = null
    },
    terminated() {
      connection = undefined
      dbPromise = null
    },
  })
    .then((database) => {
      connection = database
      return database
    })
    .catch((error: unknown) => {
      dbPromise = null
      throw error
    }))

export const loadMemoryEntries = async () => (await getDB()).getAll('memory_entries')

export const saveMemoryEntry = async (entry: MemoryEntry) => {
  await (await getDB()).put('memory_entries', entry)
}

export const deleteMemoryEntry = async (id: string) => {
  await (await getDB()).delete('memory_entries', id)
}

export const saveMemoryData = async (entries: MemoryEntry[]) => {
  const transaction = (await getDB()).transaction('memory_entries', 'readwrite')
  await Promise.all([...entries.map((entry) => transaction.store.put(entry)), transaction.done])
}

export const replaceMemoryData = async (entries: MemoryEntry[]) => {
  const tx = (await getDB()).transaction('memory_entries', 'readwrite')
  await Promise.all([
    (async () => {
      try {
        await tx.store.clear()
        for (const entry of entries) {
          await tx.store.put(entry)
        }
      } catch (error) {
        tx.abort()
        throw error
      }
    })(),
    tx.done,
  ])
}
