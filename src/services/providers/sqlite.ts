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
import type { ModelProfile, ModelProvider } from './types.js'

const DATABASE = 'chat-demo-providers'

const migrations: readonly SQLiteMigration[] = [
  {
    version: 1,
    statements: [
      'CREATE TABLE providers (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL);',
      'CREATE TABLE models (id TEXT PRIMARY KEY NOT NULL, provider_id TEXT NOT NULL, payload TEXT NOT NULL);',
      'CREATE INDEX models_provider_id ON models (provider_id);',
    ],
  },
]

type PayloadRow = { payload: string }

export const initializeProviderDatabase = () => initializeDatabase(DATABASE, migrations)

export const loadProviders = async (): Promise<ModelProvider[]> =>
  withDatabase(DATABASE, async (connection) => {
    const rows = await queryRows<PayloadRow>(
      connection,
      'SELECT payload FROM providers ORDER BY id;'
    )
    return rows.map((row) => parseJson<ModelProvider>(row.payload))
  })

export const loadModels = async (): Promise<ModelProfile[]> =>
  withDatabase(DATABASE, async (connection) => {
    const rows = await queryRows<PayloadRow>(connection, 'SELECT payload FROM models ORDER BY id;')
    return rows.map((row) => parseJson<ModelProfile>(row.payload))
  })

export const saveProvider = async (provider: ModelProvider): Promise<void> =>
  withDatabase(DATABASE, async (connection) => {
    await runStatement(
      connection,
      'INSERT INTO providers (id, payload) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload;',
      [provider.id, jsonText(provider)]
    )
  })

export const saveModel = async (model: ModelProfile): Promise<void> =>
  withDatabase(DATABASE, async (connection) => {
    await runStatement(
      connection,
      `INSERT INTO models (id, provider_id, payload) VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET provider_id = excluded.provider_id, payload = excluded.payload;`,
      [model.id, model.providerId, jsonText(model)]
    )
  })

export const deleteProvider = async (providerId: string): Promise<void> =>
  withTransaction(DATABASE, async (connection) => {
    await runStatement(connection, 'DELETE FROM providers WHERE id = ?;', [providerId])
    await runStatement(connection, 'DELETE FROM models WHERE provider_id = ?;', [providerId])
  })

export const deleteModel = async (modelId: string): Promise<void> =>
  withDatabase(DATABASE, async (connection) => {
    await runStatement(connection, 'DELETE FROM models WHERE id = ?;', [modelId])
  })

export const replaceProviderData = (providers: ModelProvider[], models: ModelProfile[]) =>
  withTransaction(DATABASE, async (connection) => {
    await runStatement(connection, 'DELETE FROM models;')
    await runStatement(connection, 'DELETE FROM providers;')
    for (const provider of providers) {
      await runStatement(connection, 'INSERT INTO providers (id, payload) VALUES (?, ?);', [
        provider.id,
        jsonText(provider),
      ])
    }
    for (const model of models) {
      await runStatement(connection, 'INSERT INTO models (id, provider_id, payload) VALUES (?, ?, ?);', [
        model.id,
        model.providerId,
        jsonText(model),
      ])
    }
  })
