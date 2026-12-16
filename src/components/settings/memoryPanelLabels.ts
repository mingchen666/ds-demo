import type { TranslationKey } from '../../i18n/index.js'
import { MemoryValidationError } from '../../services/memory/validation.js'

export const memoryErrorLabel = (error: unknown): TranslationKey => {
  if (!(error instanceof MemoryValidationError)) {
    return 'memorySaveFailed'
  }
  switch (error.code) {
    case 'name-empty':
      return 'memoryNameRequired'
    case 'name-too-long':
      return 'memoryNameTooLong'
    case 'empty':
      return 'memoryContentRequired'
    case 'too-long':
      return 'memoryContentTooLong'
    case 'sensitive':
      return 'memorySensitiveRejected'
    case 'duplicate':
      return 'memoryDuplicate'
    case 'missing':
      return 'memoryRecordMissing'
    case 'invalid':
      return 'memoryInvalidFields'
  }
}
