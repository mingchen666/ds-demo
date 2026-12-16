const storedDrafts = new Map()

export const loadDrafts = async () => [...storedDrafts.values()]
export const saveDraft = async (draft) => storedDrafts.set(draft.id, draft)
export const deleteDraft = async (sessionId) => storedDrafts.delete(sessionId === null ? 'new' : `session:${sessionId}`)
export const deleteAllDrafts = async () => storedDrafts.clear()
export const loadFile = async () => undefined
export const reportStorageError = () => (error) => {
  throw error
}
