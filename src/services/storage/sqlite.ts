import { Buffer } from 'buffer'
import {
  CapacitorSQLite,
  SQLiteConnection,
  type SQLiteDBConnection,
} from '@capacitor-community/sqlite'

export type SQLiteRow = Record<string, unknown>
export type SQLiteMigration = {
  version: number
  statements: readonly string[]
}

const sqlite = new SQLiteConnection(CapacitorSQLite)
const connections = new Map<string, Promise<SQLiteDBConnection>>()
const operationQueues = new Map<string, Promise<unknown>>()

const getConnection = (database: string): Promise<SQLiteDBConnection> => {
  let connection = connections.get(database)
  if (!connection) {
    connection = (async () => {
      const existing = await sqlite.isConnection(database, false)
      const databaseConnection = existing.result
        ? await sqlite.retrieveConnection(database, false)
        : await sqlite.createConnection(database, false, 'no-encryption', 1, false)
      const isOpen = await databaseConnection.isDBOpen()
      if (!isOpen.result) {
        await databaseConnection.open()
      }
      return databaseConnection
    })()
    connections.set(database, connection)
    void connection.catch(() => connections.delete(database))
  }
  return connection
}

const serialize = async <Result>(database: string, operation: () => Promise<Result>) => {
  const previous = operationQueues.get(database) ?? Promise.resolve()
  const current = previous.catch(() => {}).then(operation)
  operationQueues.set(
    database,
    current.catch(() => {})
  )
  return current
}

export const withDatabase = <Result>(
  database: string,
  operation: (connection: SQLiteDBConnection) => Promise<Result>
): Promise<Result> => serialize(database, async () => operation(await getConnection(database)))

export const withTransaction = <Result>(
  database: string,
  operation: (connection: SQLiteDBConnection) => Promise<Result>
): Promise<Result> =>
  withDatabase(database, async (connection) => {
    await connection.beginTransaction()
    try {
      const result = await operation(connection)
      await connection.commitTransaction()
      return result
    } catch (error) {
      const active = await connection.isTransactionActive().catch(() => ({ result: false }))
      if (active.result) {
        await connection.rollbackTransaction().catch(() => {})
      }
      throw error
    }
  })

export const queryRows = async <Row extends SQLiteRow>(
  connection: SQLiteDBConnection,
  statement: string,
  values: unknown[] = []
): Promise<Row[]> => {
  const result = await connection.query(statement, values)
  return (result.values ?? []) as Row[]
}

export const runStatement = (
  connection: SQLiteDBConnection,
  statement: string,
  values: unknown[] = []
) => connection.run(statement, values, false, 'no')

export const initializeDatabase = async (
  database: string,
  migrations: readonly SQLiteMigration[]
): Promise<void> =>
  withDatabase(database, async (connection) => {
    await connection.execute(
      'CREATE TABLE IF NOT EXISTS app_schema_version (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL);',
      false
    )
    await runStatement(
      connection,
      'INSERT OR IGNORE INTO app_schema_version (id, version) VALUES (1, 0);'
    )
    const [{ version: currentVersion = 0 } = {}] = await queryRows<{
      version?: number
    }>(connection, 'SELECT version FROM app_schema_version WHERE id = 1;')
    const latestVersion = migrations.at(-1)?.version ?? 0
    if (currentVersion > latestVersion) {
      throw new Error(`Database ${database} schema ${currentVersion} is newer than this app.`)
    }

    for (const migration of migrations) {
      if (migration.version <= currentVersion) {
        continue
      }
      await connection.beginTransaction()
      try {
        for (const statement of migration.statements) {
          await connection.execute(statement, false)
        }
        await runStatement(connection, 'UPDATE app_schema_version SET version = ? WHERE id = 1;', [
          migration.version,
        ])
        await connection.commitTransaction()
      } catch (error) {
        const active = await connection.isTransactionActive().catch(() => ({ result: false }))
        if (active.result) {
          await connection.rollbackTransaction().catch(() => {})
        }
        throw error
      }
    }
  })

export const jsonText = (value: unknown): string => JSON.stringify(value)

export const parseJson = <Value>(value: unknown): Value => {
  if (typeof value !== 'string') {
    throw new Error('SQLite row did not contain a JSON payload.')
  }
  return JSON.parse(value) as Value
}

export const encodeBlob = async (blob: Blob): Promise<Buffer> =>
  Buffer.from(await blob.arrayBuffer())

export const encodeByteArray = (value: unknown): Buffer => {
  if (!Array.isArray(value)) {
    throw new Error('SQLite row did not contain attachment bytes.')
  }
  return Buffer.from(value as number[])
}

export const decodeBlob = (value: unknown, mimeType: unknown): Blob => {
  if (!Array.isArray(value)) {
    throw new Error('SQLite row did not contain an attachment BLOB.')
  }
  const bytes = Uint8Array.from(value as number[])
  return new Blob([bytes], { type: typeof mimeType === 'string' ? mimeType : '' })
}
