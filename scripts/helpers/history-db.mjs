// Only persistence is replaced; the tests exercise the production ZIP and conversion code.
export const sessions = new Map()
export const files = new Map()
export const originals = new Map()

export const reset = () => {
  sessions.clear()
  files.clear()
  originals.clear()
}

export const addStagingSession = async (session) => {
  if (sessions.has(session.id)) throw new Error('Duplicate staging session')
  sessions.set(session.id, structuredClone(session))
}

export const saveStagingFiles = async (entries) => {
  for (const { id, blob } of entries) files.set(id, blob)
}

export const updateStagingFileTypes = async (types) => {
  for (const session of sessions.values()) {
    for (const message of session.messages) {
      for (const file of message.files ?? []) file.mimeType = types.get(file.id) ?? ''
    }
  }
}

export const loadFile = async (id) => originals.get(id)
