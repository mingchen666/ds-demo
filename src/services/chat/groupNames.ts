import { en } from '../../i18n/en.js'
import { zh } from '../../i18n/zh.js'
import type { SessionGroup } from './types.js'

const nameKey = (name: string) => name.trim().normalize('NFKC').toLowerCase()
const reservedNames = new Set([zh.defaultSessionGroup, en.defaultSessionGroup].map(nameKey))

export const validateSessionGroupName = (
  name: string,
  groups: SessionGroup[],
  exceptId?: string
): 'sessionGroupNameRequired' | 'sessionGroupNameReserved' | 'sessionGroupAlreadyExists' | null => {
  const key = nameKey(name)
  if (!key) {
    return 'sessionGroupNameRequired'
  }
  if (reservedNames.has(key)) {
    return 'sessionGroupNameReserved'
  }
  return groups.some((group) => group.id !== exceptId && nameKey(group.name) === key)
    ? 'sessionGroupAlreadyExists'
    : null
}
