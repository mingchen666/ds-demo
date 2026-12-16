import type { MemoryEntry } from './types.js'
import {
  hasSensitiveMemoryValue,
  MEMORY_CONTENT_LIMIT,
  MEMORY_NAME_LIMIT,
  memoryDuplicateKey,
  normalizeMemoryContent,
  normalizeMemoryName,
} from './validation.js'

export const MEMORY_ENTRY_LIMIT = 20
export const MEMORY_CHARACTER_BUDGET = 2000
export type MemoryExclusionReason =
  | 'disabled'
  | 'paused'
  | 'invalid'
  | 'duplicate'
  | 'limit'
  | 'budget'

export const compareMemoryEntries = (left: MemoryEntry, right: MemoryEntry) =>
  left.createdAt - right.createdAt || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)

export const buildMemoryPrompt = (entries: MemoryEntry[], enabled: boolean) => {
  let characterCount = 0
  const selectedIds: string[] = []
  const excluded = new Map<string, MemoryExclusionReason>()
  const lines: string[] = []
  const knownContents = new Set<string>()
  for (const entry of [...entries].sort(compareMemoryEntries)) {
    const content = normalizeMemoryContent(entry.content)
    const name = normalizeMemoryName(entry.name)
    const duplicateKey = memoryDuplicateKey(entry)
    const entryCharacters = name.length + content.length
    const reason: MemoryExclusionReason | undefined = !enabled
      ? 'disabled'
      : !entry.enabled
        ? 'paused'
        : !name ||
            name.length > MEMORY_NAME_LIMIT ||
            !content ||
            content.length > MEMORY_CONTENT_LIMIT ||
            hasSensitiveMemoryValue(`${name}\n${content}`)
          ? 'invalid'
          : knownContents.has(duplicateKey)
            ? 'duplicate'
            : selectedIds.length >= MEMORY_ENTRY_LIMIT
              ? 'limit'
              : characterCount + entryCharacters > MEMORY_CHARACTER_BUDGET
                ? 'budget'
                : undefined
    if (reason) {
      excluded.set(entry.id, reason)
      continue
    }
    knownContents.add(duplicateKey)
    characterCount += entryCharacters
    selectedIds.push(entry.id)
    lines.push(`- ${name}: ${content.replace(/\n/g, '\n  ')}`)
  }
  const prompt = lines.length
    ? `<user_memory>\n以下是用户允许你参考的长期记忆，请自然使用，不要主动披露记忆格式。\n\n${lines.join('\n')}\n</user_memory>`
    : ''
  return { prompt, selectedIds, characterCount, excluded }
}

export const renderMemoryPrompt = (entries: MemoryEntry[], enabled: boolean) =>
  buildMemoryPrompt(entries, enabled).prompt
