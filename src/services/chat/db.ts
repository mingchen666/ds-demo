import { getStorageBackend } from '../storage/platform.js'
import type {
  ContextSummaryRecord,
  Session,
  SessionGroup,
  SessionSummary,
  StoredDraft,
} from './types.js'
import type { StoredFile } from './indexedDb.js'
import type { MessageSearchRecord } from './messageSearch.js'

export type { StoredFile } from './indexedDb.js'

const getAdapter = async () =>
  getStorageBackend() === 'sqlite' ? import('./sqlite.js') : import('./indexedDb.js')

export const loadSessionSummaries = async (): Promise<SessionSummary[]> =>
  (await getAdapter()).loadSessionSummaries()

export const loadSessionGroups = async (): Promise<SessionGroup[]> =>
  (await getAdapter()).loadSessionGroups()

export const saveSessionGroup = async (group: SessionGroup): Promise<void> =>
  (await getAdapter()).saveSessionGroup(group)

export const updateSessionSummary = async (
  id: string,
  changes: Pick<SessionSummary, 'pinned' | 'groupId'>
): Promise<void> => (await getAdapter()).updateSessionSummary(id, changes)

export const deleteSessionGroup = async (groupId: string): Promise<void> =>
  (await getAdapter()).deleteSessionGroup(groupId)

export const loadSession = async (id: string): Promise<Session | undefined> =>
  (await getAdapter()).loadSession(id)

export const saveSession = async (session: Session, files: StoredFile[] = []): Promise<void> =>
  (await getAdapter()).saveSession(session, files)

export const searchMessages = async (query: string): Promise<MessageSearchRecord[]> =>
  (await getAdapter()).searchMessages(query)

export const getSearchIndexedSessionIds = async (): Promise<string[]> =>
  (await getAdapter()).getSearchIndexedSessionIds()

export const indexSessionSearch = async (session: Session): Promise<void> =>
  (await getAdapter()).indexSessionSearch(session)

export const renameSession = async (id: string, title: string): Promise<void> =>
  (await getAdapter()).renameSession(id, title)

export const deleteSession = async (sessionId: string): Promise<void> =>
  (await getAdapter()).deleteSession(sessionId)

export const saveFiles = (files: StoredFile[]): Promise<void> =>
  getAdapter().then((adapter) => adapter.saveFiles(files))

export const loadFile = async (id: string): Promise<Blob | undefined> =>
  (await getAdapter()).loadFile(id)

export const loadDrafts = async (): Promise<StoredDraft[]> => (await getAdapter()).loadDrafts()

export const saveDraft = async (draft: StoredDraft): Promise<void> =>
  (await getAdapter()).saveDraft(draft)

export const deleteDraft = async (sessionId: string | null): Promise<void> =>
  (await getAdapter()).deleteDraft(sessionId)

export const deleteAllDrafts = async (): Promise<void> => (await getAdapter()).deleteAllDrafts()

export const loadContextSummaries = async (sessionId: string): Promise<ContextSummaryRecord[]> =>
  (await getAdapter()).loadContextSummaries(sessionId)

export const pruneContextSummaries = async (sessionId: string, keepIds: string[]): Promise<void> =>
  (await getAdapter()).pruneContextSummaries(sessionId, keepIds)

export const saveContextSummary = async (summary: ContextSummaryRecord): Promise<void> =>
  (await getAdapter()).saveContextSummary(summary)

export const saveContextSummaryIfCurrent = async (
  summary: ContextSummaryRecord
): Promise<boolean> => (await getAdapter()).saveContextSummaryIfCurrent(summary)

export const deleteContextSummaryIfSource = async (id: string, sourceHash: string): Promise<void> =>
  (await getAdapter()).deleteContextSummaryIfSource(id, sourceHash)

export const clearStaging = async (): Promise<void> => (await getAdapter()).clearStaging()

export const addStagingSession = async (session: Session): Promise<void> =>
  (await getAdapter()).addStagingSession(session)

export const saveStagingFiles = (files: StoredFile[]): Promise<void> =>
  getAdapter().then((adapter) => adapter.saveStagingFiles(files))

export const updateStagingFileTypes = async (types: ReadonlyMap<string, string>): Promise<void> =>
  (await getAdapter()).updateStagingFileTypes(types)

export type StagingCommitOptions = { groups?: SessionGroup[]; completeAppRestore?: boolean }

export const commitStaging = async (options?: StagingCommitOptions): Promise<SessionSummary[]> =>
  (await getAdapter()).commitStaging(options)

export const loadRecoveryJournal = async (): Promise<string | undefined> =>
  (await getAdapter()).loadRecoveryJournal()

export const saveRecoveryJournal = async (value: string | null): Promise<void> =>
  (await getAdapter()).saveRecoveryJournal(value)

export const reportStorageError = (action: string) => (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error(`[storage] ${action} failed`, error)
}
