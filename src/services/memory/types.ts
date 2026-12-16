export type MemoryEntry = {
  id: string
  name: string
  content: string
  enabled: boolean
  createdAt: number
  updatedAt: number
}

export type MemoryExport = {
  version: 1
  exportedAt: string
  memoryEntries: MemoryEntry[]
}

export type MemoryEntryInput = Pick<MemoryEntry, 'name' | 'content' | 'enabled'>

export type MemoryImportResult = {
  entriesAdded: number
  duplicates: number
  invalid: number
  sensitive: number
}
