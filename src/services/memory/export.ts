import type { MemoryEntry, MemoryExport } from './types.js'
import { isMemoryEntry, isMemoryObject, pickMemoryEntry } from './validation.js'

export const createMemoryExport = (entries: MemoryEntry[]): MemoryExport => ({
  version: 1,
  exportedAt: new Date().toISOString(),
  memoryEntries: entries.map(pickMemoryEntry),
})

export const parseMemoryExport = (text: string): MemoryExport & { invalidRecords: number } => {
  const value: unknown = JSON.parse(text)
  if (!isMemoryObject(value) || value.version !== 1 || !Array.isArray(value.memoryEntries)) {
    throw new Error('Invalid memory export')
  }
  const entries = value.memoryEntries.filter(isMemoryEntry).map(pickMemoryEntry)
  return {
    version: 1,
    exportedAt: typeof value.exportedAt === 'string' ? value.exportedAt : '',
    memoryEntries: entries,
    invalidRecords: value.memoryEntries.length - entries.length,
  }
}
