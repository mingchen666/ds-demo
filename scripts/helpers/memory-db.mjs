export const savedEntries = new Map()
let failure = false
let readFailure = false

export const failNextWrite = () => {
  failure = true
}
export const failNextRead = () => {
  readFailure = true
}
export const resetMemoryDatabase = () => {
  savedEntries.clear()
  failure = false
  readFailure = false
}
const checkWrite = () => {
  if (failure) {
    failure = false
    throw new Error('Storage write failed')
  }
}
export const loadMemoryEntries = async () => {
  if (readFailure) {
    readFailure = false
    throw new Error('Storage read failed')
  }
  return structuredClone([...savedEntries.values()])
}
export const saveMemoryEntry = async (entry) => {
  checkWrite()
  savedEntries.set(entry.id, structuredClone(entry))
}
export const saveMemoryData = async (entries) => {
  checkWrite()
  for (const entry of entries) savedEntries.set(entry.id, structuredClone(entry))
}
export const deleteMemoryEntry = async (id) => {
  checkWrite()
  savedEntries.delete(id)
}
