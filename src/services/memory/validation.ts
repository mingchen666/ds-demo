import type { MemoryEntry, MemoryEntryInput } from './types.js'

export const MEMORY_CONTENT_LIMIT = 500
export const MEMORY_NAME_LIMIT = 80
export type MemoryErrorCode =
  | 'name-empty'
  | 'name-too-long'
  | 'empty'
  | 'too-long'
  | 'sensitive'
  | 'duplicate'
  | 'missing'
  | 'invalid'

export class MemoryValidationError extends Error {
  readonly code: MemoryErrorCode

  constructor(code: MemoryErrorCode) {
    super(`Memory validation failed: ${code}`)
    this.name = 'MemoryValidationError'
    this.code = code
  }
}

export const normalizeMemoryContent = (content: string) => content.trim().replace(/\r\n?/g, '\n')
export const normalizeMemoryName = (name: string) => name.trim().replace(/\s+/g, ' ')
export const memoryDuplicateKey = (entry: Pick<MemoryEntry, 'name' | 'content'>) =>
  JSON.stringify([normalizeMemoryName(entry.name), normalizeMemoryContent(entry.content)])

export const hasSensitiveMemoryValue = (content: string) =>
  /(?:\b(?:api[_ -]?key|password|passwd|token|secret)\b\s*(?:is|[:=])\s*\S+|(?:密码|密钥|令牌)\s*(?:是|为|[:：=])\s*\S+|\bsk-[a-z0-9_-]{12,})/i.test(
    content
  )

export const isMemoryObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

export const isMemoryEntry = (value: unknown): value is MemoryEntry =>
  isMemoryObject(value) &&
  typeof value.id === 'string' &&
  Boolean(value.id.trim()) &&
  typeof value.name === 'string' &&
  typeof value.content === 'string' &&
  typeof value.enabled === 'boolean' &&
  typeof value.createdAt === 'number' &&
  Number.isFinite(value.createdAt) &&
  typeof value.updatedAt === 'number' &&
  Number.isFinite(value.updatedAt)

export const normalizeMemoryEntry = (entry: MemoryEntryInput): MemoryEntryInput => {
  const name = normalizeMemoryName(entry.name)
  if (!name) {
    throw new MemoryValidationError('name-empty')
  }
  if (name.length > MEMORY_NAME_LIMIT) {
    throw new MemoryValidationError('name-too-long')
  }
  const content = normalizeMemoryContent(entry.content)
  if (!content) {
    throw new MemoryValidationError('empty')
  }
  if (content.length > MEMORY_CONTENT_LIMIT) {
    throw new MemoryValidationError('too-long')
  }
  if (hasSensitiveMemoryValue(`${name}\n${content}`)) {
    throw new MemoryValidationError('sensitive')
  }
  if (typeof entry.enabled !== 'boolean') {
    throw new MemoryValidationError('invalid')
  }
  return { name, content, enabled: entry.enabled }
}

export const pickMemoryEntry = (entry: MemoryEntry): MemoryEntry => ({
  id: entry.id,
  name: entry.name,
  content: entry.content,
  enabled: entry.enabled,
  createdAt: entry.createdAt,
  updatedAt: entry.updatedAt,
})
