import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

globalThis.__CAPACITOR_TEST_NATIVE__ = true
globalThis.__CAPACITOR_TEST_PLATFORM__ = 'android'
globalThis.__CAPACITOR_TEST_DATABASES__ = new Map()

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@capacitor/core') {
      return {
        url: new URL('./helpers/capacitor-core-mock.mjs', import.meta.url).href,
        shortCircuit: true,
      }
    }
    if (specifier === '@capacitor-community/sqlite') {
      return {
        url: new URL('./helpers/capacitor-sqlite-mock.mjs', import.meta.url).href,
        shortCircuit: true,
      }
    }
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL) {
      const candidate = new URL(specifier.slice(0, -3) + '.ts', context.parentURL)
      if (existsSync(fileURLToPath(candidate))) {
        return { url: candidate.href, shortCircuit: true }
      }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url.startsWith(new URL('../src/', import.meta.url).href) && url.endsWith('.ts')) {
      return {
        format: 'module',
        source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'), {
          mode: 'transform',
          sourceUrl: url,
        }),
        shortCircuit: true,
      }
    }
    return nextLoad(url, context)
  },
})

const { initializePlatformStorage, getStorageBackend } =
  await import('../src/services/storage/platform.ts')
const chatDb = await import('../src/services/chat/db.ts')
const providers = await import('../src/services/providers/storage.ts')
const memoryDb = await import('../src/services/memory/db.ts')
const { contextSourceHash } = await import('../src/services/chat/contextFingerprint.ts')

test('SQLite adapters persist all local data domains and preserve chat transactions', async () => {
  await initializePlatformStorage()
  assert.equal(getStorageBackend(), 'sqlite')

  const provider = {
    id: 'provider-1',
    name: 'Test Provider',
    protocol: 'openai-chat',
    baseUrl: 'https://api.example.test/v1',
    apiKey: 'local-key',
    enabled: true,
  }
  const model = {
    id: 'model-1',
    providerId: provider.id,
    name: 'Test Model',
    model: 'test-model',
    enabled: true,
    capabilities: [],
  }
  await providers.saveProvider(provider)
  await providers.saveModel(model)
  assert.deepEqual(await providers.loadProviders(), [provider])
  assert.deepEqual(await providers.loadModels(), [model])

  const memory = {
    id: 'memory-1',
    name: 'Preference',
    content: 'Use concise Chinese.',
    enabled: true,
    createdAt: 10,
    updatedAt: 11,
  }
  await memoryDb.saveMemoryEntry(memory)
  assert.deepEqual(await memoryDb.loadMemoryEntries(), [memory])

  const file = {
    id: 'file-1',
    blob: new Blob([Uint8Array.of(1, 2, 3, 4)], { type: 'image/png' }),
  }
  const fileAttachment = {
    id: file.id,
    serverId: null,
    name: 'image.png',
    size: 4,
    isImage: true,
    mimeType: 'image/png',
  }
  const session = {
    id: 'session-1',
    title: 'Conversation',
    createdAt: 1,
    updatedAt: 2,
    messages: [
      {
        id: 'user-1',
        role: 'user',
        content: 'Hello',
        files: [fileAttachment],
        createdAt: 1,
      },
    ],
    rootMessageId: 'user-1',
  }
  await chatDb.saveSessionGroup({ id: 'group-1', name: 'Work', createdAt: 1 })
  await chatDb.saveSession(session, [file])
  await chatDb.saveSession({ ...session, id: 'session-2', title: 'Shared file' })
  assert.deepEqual(await chatDb.loadSession('session-1'), session)
  assert.equal((await chatDb.loadSessionSummaries())[0].id, 'session-1')
  assert.deepEqual(
    await (await chatDb.loadFile(file.id)).arrayBuffer(),
    await file.blob.arrayBuffer()
  )

  await chatDb.updateSessionSummary('session-1', { pinned: true, groupId: 'group-1' })
  await chatDb.renameSession('session-1', 'Renamed')
  assert.equal((await chatDb.loadSession('session-1')).title, 'Renamed')
  await chatDb.deleteSessionGroup('group-1')
  assert.equal((await chatDb.loadSession('session-1')).groupId, 'default')

  const contextSummary = {
    id: 'summary-1',
    sessionId: 'session-1',
    branchKey: '',
    sourceMessageIds: [],
    sourceHash: contextSourceHash([]),
    taskConfigHash: '',
    baseSummary: '',
    chunkSummaries: [],
    mergeInput: [],
    mergeResults: [],
    content: 'Checkpoint',
    providerId: provider.id,
    modelId: model.id,
    status: 'complete',
    updatedAt: 3,
  }
  assert.equal(await chatDb.saveContextSummaryIfCurrent(contextSummary), true)
  assert.deepEqual(await chatDb.loadContextSummaries('session-1'), [contextSummary])

  await chatDb.deleteSession('session-1')
  assert.ok(await chatDb.loadFile(file.id))
  await chatDb.deleteSession('session-2')
  assert.equal(await chatDb.loadFile(file.id), undefined)

  const importedFile = {
    id: 'imported-file',
    blob: new Blob([Uint8Array.of(9, 8, 7)], { type: 'image/jpeg' }),
  }
  const importedSession = {
    ...session,
    id: 'imported-session',
    title: 'Imported',
    messages: [
      {
        ...session.messages[0],
        files: [{ ...fileAttachment, id: importedFile.id, mimeType: '' }],
      },
    ],
  }
  await chatDb.clearStaging()
  await chatDb.addStagingSession(importedSession)
  await chatDb.saveStagingFiles([importedFile])
  await chatDb.updateStagingFileTypes(new Map([[importedFile.id, 'image/jpeg']]))
  assert.deepEqual(
    (await chatDb.commitStaging()).map((item) => item.id),
    ['imported-session']
  )
  assert.deepEqual(
    await chatDb.loadSessionSummaries().then((items) => items.map((item) => item.id)),
    ['imported-session']
  )
  assert.equal((await chatDb.loadFile(importedFile.id)).type, 'image/jpeg')

  await memoryDb.deleteMemoryEntry(memory.id)
  await providers.deleteProvider(provider.id)
  assert.deepEqual(await memoryDb.loadMemoryEntries(), [])
  assert.deepEqual(await providers.loadModels(), [])
})

test('replacing SQLite history removes search records for the previous sessions', async () => {
  await initializePlatformStorage()
  const previous = {
    id: 'previous-search-session',
    title: 'Previous',
    createdAt: 1,
    updatedAt: 2,
    rootMessageId: 'previous-question',
    messages: [
      {
        id: 'previous-question',
        role: 'user',
        content: 'previous-only-search-text',
        files: [],
        createdAt: 1,
      },
    ],
  }
  const replacement = {
    ...previous,
    id: 'replacement-search-session',
    messages: [{ ...previous.messages[0], content: 'replacement-only-search-text' }],
  }
  const empty = {
    ...replacement,
    id: 'empty-search-session',
    messages: [],
  }
  await chatDb.saveSession(previous)
  assert.equal((await chatDb.searchMessages('previous-only-search-text')).length, 1)
  await chatDb.clearStaging()
  await chatDb.addStagingSession(replacement)
  await chatDb.addStagingSession(empty)
  await chatDb.commitStaging()
  await chatDb.deleteAllDrafts()

  assert.deepEqual(await chatDb.searchMessages('previous-only-search-text'), [])
  assert.deepEqual(
    await chatDb.getSearchIndexedSessionIds(),
    [empty.id, replacement.id].sort()
  )
  assert.equal((await chatDb.searchMessages('replacement-only-search-text')).length, 1)
})
