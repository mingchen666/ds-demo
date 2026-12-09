import { DatabaseSync } from 'node:sqlite'

const databases = (globalThis.__CAPACITOR_TEST_DATABASES__ ??= new Map())

class SQLiteDBConnection {
  constructor(database) {
    this.database = database
    this.connection = new DatabaseSync(':memory:')
    this.opened = false
    this.inTransaction = false
  }

  async isDBOpen() {
    return { result: this.opened }
  }

  async open() {
    this.opened = true
  }

  async beginTransaction() {
    this.connection.exec('BEGIN;')
    this.inTransaction = true
  }

  async commitTransaction() {
    this.connection.exec('COMMIT;')
    this.inTransaction = false
  }

  async rollbackTransaction() {
    this.connection.exec('ROLLBACK;')
    this.inTransaction = false
  }

  async isTransactionActive() {
    return { result: this.inTransaction }
  }

  async execute(statement) {
    this.connection.exec(statement)
  }

  async run(statement, values = []) {
    return this.connection.prepare(statement).run(...values)
  }

  async query(statement, values = []) {
    const rows = this.connection.prepare(statement).all(...values)
    return {
      values: rows.map((row) =>
        Object.fromEntries(
          Object.entries(row).map(([key, value]) => [
            key,
            value instanceof Uint8Array ? Array.from(value) : value,
          ])
        )
      ),
    }
  }
}

export const CapacitorSQLite = {}

export class SQLiteConnection {
  async isConnection(database) {
    return { result: databases.has(database) }
  }

  async createConnection(database) {
    const connection = new SQLiteDBConnection(database)
    databases.set(database, connection)
    return connection
  }

  async retrieveConnection(database) {
    return databases.get(database)
  }
}
