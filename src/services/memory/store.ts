import { create } from 'zustand'
import * as db from './db.js'
import { createMemoryId } from './id.js'
import type { MemoryEntry, MemoryEntryInput, MemoryImportResult } from './types.js'
import {
  isMemoryEntry,
  MemoryValidationError,
  memoryDuplicateKey,
  normalizeMemoryEntry,
  pickMemoryEntry,
} from './validation.js'

const MEMORY_ENABLED_KEY = 'chat-demo:memory-enabled'
let initialization: Promise<void> | null = null
let mutationQueue: Promise<unknown> = Promise.resolve()

const mutate = <Result>(operation: () => Promise<Result>): Promise<Result> => {
  const result = mutationQueue.then(operation)
  mutationQueue = result.catch(() => {})
  return result
}

const readEnabled = () => {
  try {
    return localStorage.getItem(MEMORY_ENABLED_KEY) !== 'false'
  } catch {
    return true
  }
}

type MemoryState = {
  ready: boolean
  enabled: boolean
  entries: MemoryEntry[]
  initialize: () => Promise<void>
  setEnabled: (enabled: boolean) => void
  addEntry: (input: Pick<MemoryEntryInput, 'name' | 'content'>) => Promise<MemoryEntry>
  updateEntry: (id: string, changes: Partial<MemoryEntryInput>) => Promise<MemoryEntry>
  deleteEntry: (id: string) => Promise<void>
  importData: (entries: MemoryEntry[]) => Promise<MemoryImportResult>
}

export const useMemoryStore = create<MemoryState>((set, get) => {
  const checkDuplicate = (input: MemoryEntryInput, existing?: MemoryEntry) => {
    const duplicateKey = memoryDuplicateKey(input)
    if (existing && memoryDuplicateKey(existing) === duplicateKey) {
      return
    }
    if (
      get().entries.some(
        (entry) => entry.id !== existing?.id && memoryDuplicateKey(entry) === duplicateKey
      )
    ) {
      throw new MemoryValidationError('duplicate')
    }
  }
  return {
    ready: false,
    enabled: readEnabled(),
    entries: [],
    initialize: () => {
      if (get().ready) {
        return Promise.resolve()
      }
      initialization ??= db
        .loadMemoryEntries()
        .then((entries) => {
          set({ ready: true, enabled: readEnabled(), entries })
        })
        .finally(() => {
          initialization = null
        })
      return initialization
    },
    setEnabled: (enabled) => {
      try {
        localStorage.setItem(MEMORY_ENABLED_KEY, String(enabled))
      } catch {
        set({ enabled })
        return
      }
      set({ enabled })
    },
    addEntry: (input) =>
      mutate(async () => {
        const normalized = normalizeMemoryEntry({ ...input, enabled: true })
        checkDuplicate(normalized)
        let id = createMemoryId()
        while (get().entries.some((entry) => entry.id === id)) {
          id = createMemoryId()
        }
        const now = Date.now()
        const entry: MemoryEntry = {
          ...normalized,
          id,
          createdAt: now,
          updatedAt: now,
        }
        await db.saveMemoryEntry(entry)
        set((state) => ({ entries: [...state.entries, entry] }))
        return entry
      }),
    updateEntry: (id, changes) =>
      mutate(async () => {
        const existing = get().entries.find((entry) => entry.id === id)
        if (!existing) {
          throw new MemoryValidationError('missing')
        }
        const candidate = {
          name: changes.name ?? existing.name,
          content: changes.content ?? existing.content,
          enabled: changes.enabled ?? existing.enabled,
        }
        const normalized =
          candidate.name === existing.name &&
          candidate.content === existing.content &&
          !candidate.enabled
            ? candidate
            : normalizeMemoryEntry(candidate)
        checkDuplicate(normalized, existing)
        const entry = pickMemoryEntry({ ...existing, ...normalized, updatedAt: Date.now() })
        await db.saveMemoryEntry(entry)
        set((state) => ({ entries: state.entries.map((item) => (item.id === id ? entry : item)) }))
        return entry
      }),
    deleteEntry: (id) =>
      mutate(async () => {
        await db.deleteMemoryEntry(id)
        set((state) => ({ entries: state.entries.filter((entry) => entry.id !== id) }))
      }),
    importData: (incomingEntries) =>
      mutate(async () => {
        const result: MemoryImportResult = {
          entriesAdded: 0,
          duplicates: 0,
          invalid: 0,
          sensitive: 0,
        }
        const knownIds = new Set(get().entries.map((entry) => entry.id))
        const knownContents = new Set(get().entries.map(memoryDuplicateKey))
        const entries: MemoryEntry[] = []
        for (const incoming of incomingEntries) {
          if (!isMemoryEntry(incoming)) {
            result.invalid += 1
            continue
          }
          if (knownIds.has(incoming.id)) {
            result.duplicates += 1
            continue
          }
          try {
            const normalized = normalizeMemoryEntry(incoming)
            const duplicateKey = memoryDuplicateKey(normalized)
            if (knownContents.has(duplicateKey)) {
              result.duplicates += 1
              continue
            }
            entries.push(pickMemoryEntry({ ...incoming, ...normalized }))
            knownIds.add(incoming.id)
            knownContents.add(duplicateKey)
          } catch (error) {
            if (error instanceof MemoryValidationError && error.code === 'sensitive') {
              result.sensitive += 1
            } else {
              result.invalid += 1
            }
          }
        }
        await db.saveMemoryData(entries)
        set((state) => ({ entries: [...state.entries, ...entries] }))
        return { ...result, entriesAdded: entries.length }
      }),
  }
})
