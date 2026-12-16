import {
  DEFAULT_SESSION_GROUP_ID,
  toSessionSummary,
  type ContextSummaryRecord,
  type StoredDraft,
  type StoredDraftAttachment,
  type Session,
  type SessionGroup,
  type SessionSummary,
  draftStorageId,
} from './types.js'
import { getVisibleMessages } from './branches.js'
import { getContextRounds } from './reply.js'
import { contextSourceHash } from './contextFingerprint.js'
import {
  decodeBlob,
  encodeBlob,
  encodeByteArray,
  initializeDatabase,
  jsonText,
  parseJson,
  queryRows,
  runStatement,
  withDatabase,
  withTransaction,
  type SQLiteMigration,
} from '../storage/sqlite.js'
import type { SQLiteDBConnection } from '@capacitor-community/sqlite'
import type { StoredFile } from './indexedDb.js'
import type { StagingCommitOptions } from './db.js'
import {
  buildMessageSearchRecords,
  SEARCH_INDEX_MARKER_ID,
  type MessageSearchRecord,
} from './messageSearch.js'

const DATABASE = 'chat-demo'

const migrations: readonly SQLiteMigration[] = [
  {
    version: 1,
    statements: [
      'CREATE TABLE sessions (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL);',
      'CREATE TABLE session_summaries (id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, pinned INTEGER NOT NULL, group_id TEXT NOT NULL);',
      'CREATE TABLE session_groups (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL);',
      'CREATE TABLE session_files (session_id TEXT NOT NULL, file_id TEXT NOT NULL, PRIMARY KEY (session_id, file_id));',
      'CREATE INDEX session_files_file_id ON session_files (file_id);',
      'CREATE TABLE files (id TEXT PRIMARY KEY NOT NULL, blob BLOB NOT NULL, mime_type TEXT NOT NULL);',
      'CREATE TABLE sessions_staging (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL);',
      'CREATE TABLE files_staging (id TEXT PRIMARY KEY NOT NULL, blob BLOB NOT NULL, mime_type TEXT NOT NULL);',
      'CREATE TABLE context_summaries (id TEXT PRIMARY KEY NOT NULL, session_id TEXT NOT NULL, status TEXT NOT NULL, updated_at INTEGER NOT NULL, payload TEXT NOT NULL);',
      'CREATE INDEX context_summaries_session_id ON context_summaries (session_id);',
      'CREATE INDEX context_summaries_status ON context_summaries (status);',
    ],
  },
  {
    version: 2,
    statements: [
      'CREATE TABLE drafts (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL);',
      'CREATE TABLE draft_files (draft_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, mime_type TEXT NOT NULL, is_image INTEGER NOT NULL, last_modified INTEGER NOT NULL, blob BLOB NOT NULL, PRIMARY KEY (draft_id, id));',
      'CREATE INDEX draft_files_draft_id ON draft_files (draft_id);',
    ],
  },
  {
    version: 3,
    statements: ['CREATE TABLE recovery (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL);'],
  },
  {
    version: 4,
    statements: [
      'CREATE TABLE message_search (id TEXT PRIMARY KEY NOT NULL, session_id TEXT NOT NULL, search_text TEXT NOT NULL, payload TEXT NOT NULL);',
      'CREATE INDEX message_search_session_id ON message_search (session_id);',
    ],
  },
]

type SummaryRow = {
  id: string
  title: string
  created_at: number
  updated_at: number
  pinned: number
  group_id: string
}

type PayloadRow = { payload: string }
type IdRow = { id: string }
type StoredDraftPayload = Omit<StoredDraft, 'attachments'> & {
  attachments: Omit<StoredDraftAttachment, 'blob'>[]
}

export const initializeChatDatabase = () => initializeDatabase(DATABASE, migrations)

const insertSummary = async (connection: SQLiteDBConnection, session: Session) => {
  const summary = toSessionSummary(session)
  await runStatement(
    connection,
    `INSERT INTO session_summaries (id, title, created_at, updated_at, pinned, group_id)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, created_at = excluded.created_at,
       updated_at = excluded.updated_at, pinned = excluded.pinned, group_id = excluded.group_id;`,
    [
      summary.id,
      summary.title,
      summary.createdAt,
      summary.updatedAt,
      summary.pinned ? 1 : 0,
      summary.groupId ?? DEFAULT_SESSION_GROUP_ID,
    ]
  )

  const fileIds = [
    ...new Set(
      session.messages.flatMap((message) =>
        message.role === 'user' ? message.files.map((file) => file.id) : []
      )
    ),
  ]
  await runStatement(connection, 'DELETE FROM session_files WHERE session_id = ?;', [session.id])
  for (const fileId of fileIds) {
    await runStatement(
      connection,
      'INSERT OR IGNORE INTO session_files (session_id, file_id) VALUES (?, ?);',
      [session.id, fileId]
    )
  }
}

const readSummary = (row: SummaryRow): SessionSummary =>
  toSessionSummary({
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    pinned: row.pinned === 1,
    groupId: row.group_id,
  })

const readSession = async (connection: SQLiteDBConnection, id: string) => {
  const [row] = await queryRows<PayloadRow>(
    connection,
    'SELECT payload FROM sessions WHERE id = ?;',
    [id]
  )
  return row ? parseJson<Session>(row.payload) : undefined
}

const saveSessionRow = async (connection: SQLiteDBConnection, session: Session) => {
  await runStatement(
    connection,
    'INSERT INTO sessions (id, payload) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload;',
    [session.id, jsonText(session)]
  )
  await insertSummary(connection, session)
  await runStatement(connection, 'DELETE FROM message_search WHERE session_id = ?;', [session.id])
  for (const record of buildMessageSearchRecords(session)) {
    await runStatement(
      connection,
      'INSERT INTO message_search (id, session_id, search_text, payload) VALUES (?, ?, ?, ?);',
      [record.id, record.sessionId, record.searchText, jsonText(record)]
    )
  }
}

const saveFile = async (
  connection: SQLiteDBConnection,
  table: 'files' | 'files_staging',
  file: StoredFile
) => {
  const blob = await encodeBlob(file.blob)
  await runStatement(
    connection,
    `INSERT INTO ${table} (id, blob, mime_type) VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET blob = excluded.blob, mime_type = excluded.mime_type;`,
    [file.id, blob, file.blob.type]
  )
}

export const loadSessionSummaries = async (): Promise<SessionSummary[]> =>
  withDatabase(DATABASE, async (connection) => {
    const rows = await queryRows<SummaryRow>(
      connection,
      'SELECT id, title, created_at, updated_at, pinned, group_id FROM session_summaries ORDER BY id;'
    )
    return rows.map(readSummary)
  })

export const loadSessionGroups = async (): Promise<SessionGroup[]> =>
  withDatabase(DATABASE, async (connection) => {
    const rows = await queryRows<PayloadRow>(connection, 'SELECT payload FROM session_groups;')
    return rows
      .map((row) => parseJson<SessionGroup>(row.payload))
      .sort((a, b) => a.createdAt - b.createdAt)
  })

export const saveSessionGroup = async (group: SessionGroup): Promise<void> =>
  withDatabase(DATABASE, async (connection) => {
    await runStatement(
      connection,
      'INSERT INTO session_groups (id, payload) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload;',
      [group.id, jsonText(group)]
    )
  })

export const updateSessionSummary = async (
  id: string,
  changes: Pick<SessionSummary, 'pinned' | 'groupId'>
): Promise<void> =>
  withTransaction(DATABASE, async (connection) => {
    const session = await readSession(connection, id)
    if (session) {
      await saveSessionRow(connection, { ...session, ...changes })
    }
    await runStatement(
      connection,
      'UPDATE session_summaries SET pinned = COALESCE(?, pinned), group_id = COALESCE(?, group_id) WHERE id = ?;',
      [
        changes.pinned === undefined ? null : changes.pinned ? 1 : 0,
        changes.groupId === undefined ? null : (changes.groupId ?? DEFAULT_SESSION_GROUP_ID),
        id,
      ]
    )
  })

export const deleteSessionGroup = async (groupId: string): Promise<void> => {
  if (groupId === DEFAULT_SESSION_GROUP_ID) {
    return
  }
  await withTransaction(DATABASE, async (connection) => {
    const rows = await queryRows<PayloadRow>(connection, 'SELECT payload FROM sessions;')
    for (const row of rows) {
      const session = parseJson<Session>(row.payload)
      if (session.groupId === groupId) {
        await saveSessionRow(connection, { ...session, groupId: DEFAULT_SESSION_GROUP_ID })
      }
    }
    await runStatement(
      connection,
      'UPDATE session_summaries SET group_id = ? WHERE group_id = ?;',
      [DEFAULT_SESSION_GROUP_ID, groupId]
    )
    await runStatement(connection, 'DELETE FROM session_groups WHERE id = ?;', [groupId])
  })
}

export const loadSession = (id: string): Promise<Session | undefined> =>
  withDatabase(DATABASE, (connection) => readSession(connection, id))

export const searchMessages = async (query: string): Promise<MessageSearchRecord[]> =>
  withDatabase(DATABASE, async (connection) => {
    const rows = await queryRows<PayloadRow>(
      connection,
      'SELECT payload FROM message_search WHERE INSTR(search_text, ?) > 0;',
      [query.toLowerCase()]
    )
    return rows.map((row) => parseJson<MessageSearchRecord>(row.payload))
  })

export const getSearchIndexedSessionIds = () =>
  withDatabase(DATABASE, async (connection) => {
    const rows = await queryRows<{ session_id: string }>(
      connection,
      'SELECT DISTINCT session_id FROM message_search WHERE INSTR(id, ?) > 0;',
      [`:${SEARCH_INDEX_MARKER_ID}`]
    )
    return rows.map((row) => row.session_id).sort()
  })

export const indexSessionSearch = (session: Session) =>
  withTransaction(DATABASE, async (connection) => {
    await runStatement(connection, 'DELETE FROM message_search WHERE session_id = ?;', [session.id])
    for (const record of buildMessageSearchRecords(session)) {
      await runStatement(
        connection,
        'INSERT INTO message_search (id, session_id, search_text, payload) VALUES (?, ?, ?, ?);',
        [record.id, record.sessionId, record.searchText, jsonText(record)]
      )
    }
  })

export const saveSession = async (session: Session, files: StoredFile[] = []): Promise<void> =>
  withTransaction(DATABASE, async (connection) => {
    for (const file of files) {
      await saveFile(connection, 'files', file)
    }
    await saveSessionRow(connection, session)
  })

export const renameSession = async (id: string, title: string): Promise<void> =>
  withTransaction(DATABASE, async (connection) => {
    const session = await readSession(connection, id)
    if (session) {
      await saveSessionRow(connection, { ...session, title })
    }
  })

export const deleteSession = async (sessionId: string): Promise<void> =>
  withTransaction(DATABASE, async (connection) => {
    const fileIds = await queryRows<IdRow>(
      connection,
      'SELECT file_id AS id FROM session_files WHERE session_id = ?;',
      [sessionId]
    )
    await runStatement(connection, 'DELETE FROM sessions WHERE id = ?;', [sessionId])
    await runStatement(connection, 'DELETE FROM session_summaries WHERE id = ?;', [sessionId])
    await runStatement(connection, 'DELETE FROM session_files WHERE session_id = ?;', [sessionId])
    await runStatement(connection, 'DELETE FROM context_summaries WHERE session_id = ?;', [
      sessionId,
    ])
    const draftId = draftStorageId(sessionId)
    await runStatement(connection, 'DELETE FROM draft_files WHERE draft_id = ?;', [draftId])
    await runStatement(connection, 'DELETE FROM drafts WHERE id = ?;', [draftId])
    await runStatement(connection, 'DELETE FROM message_search WHERE session_id = ?;', [sessionId])
    for (const { id } of fileIds) {
      const [reference] = await queryRows<IdRow>(
        connection,
        'SELECT file_id AS id FROM session_files WHERE file_id = ? LIMIT 1;',
        [id]
      )
      if (!reference) {
        await runStatement(connection, 'DELETE FROM files WHERE id = ?;', [id])
      }
    }
  })

export const saveFiles = (files: StoredFile[]): Promise<void> =>
  withTransaction(DATABASE, async (connection) => {
    for (const file of files) {
      await saveFile(connection, 'files', file)
    }
  })

export const loadFile = async (id: string): Promise<Blob | undefined> =>
  withDatabase(DATABASE, async (connection) => {
    const [row] = await queryRows<{ blob: unknown; mime_type: unknown }>(
      connection,
      'SELECT blob, mime_type FROM files WHERE id = ?;',
      [id]
    )
    return row ? decodeBlob(row.blob, row.mime_type) : undefined
  })

export const loadDrafts = async (): Promise<StoredDraft[]> =>
  withDatabase(DATABASE, async (connection) => {
    const rows = await queryRows<{ id: string; payload: string }>(
      connection,
      'SELECT id, payload FROM drafts ORDER BY id;'
    )
    const drafts: StoredDraft[] = []
    for (const row of rows) {
      const payload = parseJson<StoredDraftPayload>(row.payload)
      const fileRows = await queryRows<{
        id: string
        name: string
        size: number
        mime_type: string
        is_image: number
        last_modified: number
        blob: unknown
      }>(connection, 'SELECT id, name, size, mime_type, is_image, last_modified, blob FROM draft_files WHERE draft_id = ?;', [row.id])
      const files = new Map(fileRows.map((file) => [file.id, file]))
      drafts.push({
        ...payload,
        attachments: payload.attachments.flatMap((attachment) => {
          const file = files.get(attachment.id)
          return file
            ? [{
                ...attachment,
                name: file.name,
                size: file.size,
                type: file.mime_type,
                isImage: file.is_image === 1,
                lastModified: file.last_modified,
                blob: decodeBlob(file.blob, file.mime_type),
              }]
            : []
        }),
      })
    }
    return drafts
  })

export const saveDraft = (draft: StoredDraft): Promise<void> =>
  withTransaction(DATABASE, async (connection) => {
    const { attachments, ...metadata } = draft
    const payload: StoredDraftPayload = {
      ...metadata,
      attachments: attachments.map(({ id, name, size, type, isImage, lastModified }) => ({
        id,
        name,
        size,
        type,
        isImage,
        lastModified,
      })),
    }
    await runStatement(
      connection,
      'INSERT INTO drafts (id, payload) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload;',
      [draft.id, jsonText(payload)]
    )
    await runStatement(connection, 'DELETE FROM draft_files WHERE draft_id = ?;', [draft.id])
    for (const attachment of attachments) {
      await runStatement(
        connection,
        'INSERT INTO draft_files (draft_id, id, name, size, mime_type, is_image, last_modified, blob) VALUES (?, ?, ?, ?, ?, ?, ?, ?);',
        [
          draft.id,
          attachment.id,
          attachment.name,
          attachment.size,
          attachment.type,
          attachment.isImage ? 1 : 0,
          attachment.lastModified,
          await encodeBlob(attachment.blob),
        ]
      )
    }
  })

export const deleteDraft = (sessionId: string | null): Promise<void> =>
  withTransaction(DATABASE, async (connection) => {
    const id = draftStorageId(sessionId)
    await runStatement(connection, 'DELETE FROM draft_files WHERE draft_id = ?;', [id])
    await runStatement(connection, 'DELETE FROM drafts WHERE id = ?;', [id])
  })

export const deleteAllDrafts = (): Promise<void> =>
  withTransaction(DATABASE, async (connection) => {
    await runStatement(connection, 'DELETE FROM draft_files;')
    await runStatement(connection, 'DELETE FROM drafts;')
  })

export const loadContextSummaries = async (sessionId: string): Promise<ContextSummaryRecord[]> =>
  withDatabase(DATABASE, async (connection) => {
    const rows = await queryRows<PayloadRow>(
      connection,
      'SELECT payload FROM context_summaries WHERE session_id = ? ORDER BY id;',
      [sessionId]
    )
    return rows.map((row) => parseJson<ContextSummaryRecord>(row.payload))
  })

export const pruneContextSummaries = async (sessionId: string, keepIds: string[]): Promise<void> =>
  withTransaction(DATABASE, async (connection) => {
    const rows = await queryRows<IdRow>(
      connection,
      'SELECT id FROM context_summaries WHERE session_id = ?;',
      [sessionId]
    )
    const keep = new Set(keepIds)
    for (const { id } of rows) {
      if (!keep.has(id)) {
        await runStatement(connection, 'DELETE FROM context_summaries WHERE id = ?;', [id])
      }
    }
  })

export const saveContextSummary = async (summary: ContextSummaryRecord): Promise<void> =>
  withDatabase(DATABASE, async (connection) => {
    await runStatement(
      connection,
      `INSERT INTO context_summaries (id, session_id, status, updated_at, payload)
       VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET session_id = excluded.session_id,
       status = excluded.status, updated_at = excluded.updated_at, payload = excluded.payload;`,
      [summary.id, summary.sessionId, summary.status, summary.updatedAt, jsonText(summary)]
    )
  })

export const saveContextSummaryIfCurrent = (summary: ContextSummaryRecord): Promise<boolean> =>
  withTransaction(DATABASE, async (connection) => {
    const session = await readSession(connection, summary.sessionId)
    if (!session) {
      return false
    }
    const messages = getContextRounds(getVisibleMessages(session)).flat()
    const matches =
      summary.sourceMessageIds.length <= messages.length &&
      summary.sourceMessageIds.every((id, index) => messages[index]?.id === id) &&
      contextSourceHash(messages.slice(0, summary.sourceMessageIds.length)) === summary.sourceHash
    if (!matches) {
      return false
    }
    await runStatement(
      connection,
      `INSERT INTO context_summaries (id, session_id, status, updated_at, payload)
       VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET session_id = excluded.session_id,
       status = excluded.status, updated_at = excluded.updated_at, payload = excluded.payload;`,
      [summary.id, summary.sessionId, summary.status, summary.updatedAt, jsonText(summary)]
    )
    return true
  })

export const deleteContextSummaryIfSource = (id: string, sourceHash: string): Promise<void> =>
  withTransaction(DATABASE, async (connection) => {
    const [row] = await queryRows<PayloadRow>(
      connection,
      'SELECT payload FROM context_summaries WHERE id = ?;',
      [id]
    )
    if (row && parseJson<ContextSummaryRecord>(row.payload).sourceHash === sourceHash) {
      await runStatement(connection, 'DELETE FROM context_summaries WHERE id = ?;', [id])
    }
  })

export const clearStaging = (): Promise<void> =>
  withTransaction(DATABASE, async (connection) => {
    await runStatement(connection, 'DELETE FROM sessions_staging;')
    await runStatement(connection, 'DELETE FROM files_staging;')
  })

export const addStagingSession = (session: Session): Promise<void> =>
  withDatabase(DATABASE, async (connection) => {
    await runStatement(connection, 'INSERT INTO sessions_staging (id, payload) VALUES (?, ?);', [
      session.id,
      jsonText(session),
    ])
  })

export const saveStagingFiles = (files: StoredFile[]): Promise<void> =>
  withTransaction(DATABASE, async (connection) => {
    for (const file of files) {
      await saveFile(connection, 'files_staging', file)
    }
  })

export const updateStagingFileTypes = async (types: ReadonlyMap<string, string>): Promise<void> =>
  withTransaction(DATABASE, async (connection) => {
    const rows = await queryRows<PayloadRow>(connection, 'SELECT payload FROM sessions_staging;')
    for (const row of rows) {
      const session = parseJson<Session>(row.payload)
      let changed = false
      for (const message of session.messages) {
        if (message.role !== 'user') {
          continue
        }
        for (const file of message.files) {
          const mimeType = types.get(file.id) ?? ''
          if (file.mimeType !== mimeType) {
            file.mimeType = mimeType
            changed = true
          }
        }
      }
      if (changed) {
        await runStatement(connection, 'UPDATE sessions_staging SET payload = ? WHERE id = ?;', [
          jsonText(session),
          session.id,
        ])
      }
    }
  })

export const commitStaging = async (options?: StagingCommitOptions): Promise<SessionSummary[]> =>
  withTransaction(DATABASE, async (connection) => {
    const summaries: SessionSummary[] = []
    await runStatement(connection, 'DELETE FROM sessions;')
    await runStatement(connection, 'DELETE FROM session_summaries;')
    await runStatement(connection, 'DELETE FROM session_files;')
    await runStatement(connection, 'DELETE FROM files;')
    await runStatement(connection, 'DELETE FROM context_summaries;')
    await runStatement(connection, 'DELETE FROM draft_files;')
    await runStatement(connection, 'DELETE FROM drafts;')
    await runStatement(connection, 'DELETE FROM message_search;')

    let lastRowId = 0
    while (true) {
      const [row] = await queryRows<{ rowid: number; payload: string }>(
        connection,
        'SELECT rowid, payload FROM sessions_staging WHERE rowid > ? ORDER BY rowid LIMIT 1;',
        [lastRowId]
      )
      if (!row) {
        break
      }
      lastRowId = row.rowid
      const session = parseJson<Session>(row.payload)
      await saveSessionRow(connection, session)
      summaries.push(toSessionSummary(session))
    }

    lastRowId = 0
    while (true) {
      const [row] = await queryRows<{
        rowid: number
        id: string
        blob: unknown
        mime_type: unknown
      }>(
        connection,
        'SELECT rowid, id, blob, mime_type FROM files_staging WHERE rowid > ? ORDER BY rowid LIMIT 1;',
        [lastRowId]
      )
      if (!row) {
        break
      }
      lastRowId = row.rowid
      await runStatement(
        connection,
        `INSERT INTO files (id, blob, mime_type) VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET blob = excluded.blob, mime_type = excluded.mime_type;`,
        [row.id, encodeByteArray(row.blob), typeof row.mime_type === 'string' ? row.mime_type : '']
      )
    }

    await runStatement(connection, 'DELETE FROM sessions_staging;')
    await runStatement(connection, 'DELETE FROM files_staging;')
    if (options?.groups) {
      await runStatement(connection, 'DELETE FROM session_groups;')
      for (const group of options.groups) {
        await runStatement(connection, 'INSERT INTO session_groups (id, payload) VALUES (?, ?);', [
          group.id,
          jsonText(group),
        ])
      }
    }
    if (options?.completeAppRestore) {
      await runStatement(connection, 'DELETE FROM recovery WHERE id = ?;', ['app-backup'])
    }
    summaries.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0))
    return summaries
  })

export const loadRecoveryJournal = () =>
  withDatabase(DATABASE, async (connection) => {
    const [row] = await queryRows<PayloadRow>(connection, 'SELECT payload FROM recovery WHERE id = ?;', ['app-backup'])
    return row?.payload
  })

export const saveRecoveryJournal = (value: string | null) =>
  withDatabase(DATABASE, async (connection) => {
    if (value === null) {
      await runStatement(connection, 'DELETE FROM recovery WHERE id = ?;', ['app-backup'])
    } else {
      await runStatement(connection, 'INSERT INTO recovery (id, payload) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload;', ['app-backup', value])
    }
  })

export const reportStorageError = (action: string) => (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error(`[storage] ${action} failed`, error)
}
