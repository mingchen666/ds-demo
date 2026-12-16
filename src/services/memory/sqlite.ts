import {
  initializeDatabase,
  jsonText,
  parseJson,
  queryRows,
  runStatement,
  withDatabase,
  withTransaction,
  type SQLiteMigration,
} from '../storage/sqlite.js'
import type { MemoryEntry } from './types.js'

const DATABASE = 'chat-demo-memory-v1'

const migrations: readonly SQLiteMigration[] = [
  {
    version: 1,
    statements: [
      'CREATE TABLE memory_entries (id TEXT PRIMARY KEY NOT NULL, enabled INTEGER NOT NULL, updated_at INTEGER NOT NULL, payload TEXT NOT NULL);',
      'CREATE INDEX memory_entries_updated_at ON memory_entries (updated_at);',
      'CREATE INDEX memory_entries_enabled ON memory_entries (enabled);',
    ],
  },
]

type PayloadRow = { payload: string }

export const initializeMemoryDatabase = () => initializeDatabase(DATABASE, migrations)

export const loadMemoryEntries = async (): Promise<MemoryEntry[]> =>
  withDatabase(DATABASE, async (connection) => {
    const rows = await queryRows<PayloadRow>(
      connection,
      'SELECT payload FROM memory_entries ORDER BY id;'
    )
    return rows.map((row) => parseJson<MemoryEntry>(row.payload))
  })

export const saveMemoryEntry = async (entry: MemoryEntry): Promise<void> =>
  withDatabase(DATABASE, async (connection) => {
    await runStatement(
      connection,
      `INSERT INTO memory_entries (id, enabled, updated_at, payload) VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled,
       updated_at = excluded.updated_at, payload = excluded.payload;`,
      [entry.id, entry.enabled ? 1 : 0, entry.updatedAt, jsonText(entry)]
    )
  })

export const deleteMemoryEntry = async (id: string): Promise<void> =>
  withDatabase(DATABASE, async (connection) => {
    await runStatement(connection, 'DELETE FROM memory_entries WHERE id = ?;', [id])
  })

export const saveMemoryData = async (entries: MemoryEntry[]): Promise<void> =>
  withTransaction(DATABASE, async (connection) => {
    for (const entry of entries) {
      await runStatement(
        connection,
        `INSERT INTO memory_entries (id, enabled, updated_at, payload) VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled,
         updated_at = excluded.updated_at, payload = excluded.payload;`,
        [entry.id, entry.enabled ? 1 : 0, entry.updatedAt, jsonText(entry)]
      )
    }
  })

export const replaceMemoryData = (entries: MemoryEntry[]) =>
  withTransaction(DATABASE, async (connection) => {
    await runStatement(connection, 'DELETE FROM memory_entries;')
    for (const entry of entries) {
      await runStatement(
        connection,
        'INSERT INTO memory_entries (id, enabled, updated_at, payload) VALUES (?, ?, ?, ?);',
        [entry.id, entry.enabled ? 1 : 0, entry.updatedAt, jsonText(entry)]
      )
    }
  })
