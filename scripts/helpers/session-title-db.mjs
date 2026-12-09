export const savedSessions = new Map()
const savedFiles = new Map()

export const saveSession = async (session, files = []) => {
  savedSessions.set(session.id, structuredClone(session))
  for (const file of files) {
    savedFiles.set(file.id, file.blob)
  }
}

export const loadSession = async (id) => structuredClone(savedSessions.get(id))
export const loadFile = async (id) => savedFiles.get(id)
export const loadContextSummaries = async () => []
export const reportStorageError = () => (error) => {
  throw error
}
