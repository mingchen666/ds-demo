import { getStorageBackend } from '../storage/platform.js'
import type { MemoryEntry } from './types.js'

const getAdapter = async () =>
  getStorageBackend() === 'sqlite' ? import('./sqlite.js') : import('./indexedDb.js')

export const loadMemoryEntries = async (): Promise<MemoryEntry[]> =>
  (await getAdapter()).loadMemoryEntries()

export const saveMemoryEntry = async (entry: MemoryEntry): Promise<void> =>
  (await getAdapter()).saveMemoryEntry(entry)

export const deleteMemoryEntry = async (id: string): Promise<void> =>
  (await getAdapter()).deleteMemoryEntry(id)

export const saveMemoryData = async (entries: MemoryEntry[]): Promise<void> =>
  (await getAdapter()).saveMemoryData(entries)

export const replaceMemoryData = async (entries: MemoryEntry[]): Promise<void> =>
  (await getAdapter()).replaceMemoryData(entries)
