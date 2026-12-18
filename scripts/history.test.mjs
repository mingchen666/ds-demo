import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'
import { beforeEach, test } from 'node:test'
import { zipSync } from 'fflate'
import * as storage from './helpers/history-db.mjs'

// Rspack supplies this build-time constant in the application.
globalThis.__API_ORIGIN__ = 'https://example.invalid'

const sourceRoot = new URL('../src/', import.meta.url).href
const databaseUrl = new URL('../src/services/chat/db.js', import.meta.url).href
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL) {
      const url = new URL(specifier, context.parentURL)
      if (url.href === databaseUrl) {
        return {
          url: new URL('./helpers/history-db.mjs', import.meta.url).href,
          shortCircuit: true,
        }
      }
      if (url.href.startsWith(sourceRoot) && url.pathname.endsWith('.js')) {
        url.pathname = url.pathname.slice(0, -3) + '.ts'
        if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true }
      }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url.startsWith(sourceRoot) && url.endsWith('.ts')) {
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

const { checkArchiveFormat, importArchive } =
  await import('../src/services/chat/history/importArchive.js')
const { exportArchive } = await import('../src/services/chat/history/exportArchive.js')
const { readSessionFile } = await import('../src/services/chat/history/schema.js')
const { toLocalSession } = await import('../src/services/chat/history/toLocal.js')
const { getVisibleMessages } = await import('../src/services/chat/branches.js')

const timestamp = '2026-11-19T01:02:03.123456Z'
const json = (value) => new TextEncoder().encode(JSON.stringify(value))
const session = (overrides = {}) => ({
  id: 'session-1',
  title: '中文对话',
  pinned: false,
  current_message_id: 2,
  inserted_at: timestamp,
  updated_at: timestamp,
  messages: [
    {
      id: 1,
      parent_id: null,
      role: 'USER',
      status: 'FINISHED',
      thinking_enabled: false,
      search_enabled: false,
      accumulated_token_usage: 0,
      inserted_at: timestamp,
      fragments: [{ type: 'REQUEST', content: '你好' }],
    },
    {
      id: 2,
      parent_id: 1,
      role: 'ASSISTANT',
      status: 'FINISHED',
      thinking_enabled: true,
      search_enabled: false,
      accumulated_token_usage: 10,
      inserted_at: timestamp,
      fragments: [{ type: 'RESPONSE', content: '你好！' }],
    },
  ],
  ...overrides,
})
const indexEntry = (data) => ({
  id: data.id,
  title: data.title,
  pinned: data.pinned,
  message_count: data.messages.length,
  inserted_at: data.inserted_at,
  updated_at: data.updated_at,
})
const archive = (entries, level = 0) =>
  new File(
    [
      zipSync(
        Object.fromEntries(
          entries.map(([name, value]) => [name, value instanceof Uint8Array ? value : json(value)])
        ),
        { level }
      ),
    ],
    'deepseek_data.zip',
    { type: 'application/zip' }
  )
const entriesFor = (data) => [
  ['manifest.json', { export_format_version: 3 }],
  [`chat_sessions/${data.id}.json`, data],
  ['chat_session_index.json', [indexEntry(data)]],
]
const importFile = async (file) => {
  await checkArchiveFormat(file)
  await importArchive(file)
}
const failsWith = (key) => (error) => error?.key === key
const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)

beforeEach(() => storage.reset())

for (const level of [0, 6]) {
  test(`imports a v3 archive using ${level ? 'DEFLATE' : 'STORE'}`, async () => {
    await importFile(archive(entriesFor(session()), level))
    assert.equal(storage.sessions.get('session-1').messages[1].blocks[0].text, '你好！')
  })
}

test('reports uncompressed archive bytes while importing', async () => {
  const entries = entriesFor(session())
  const file = archive(entries, 6)
  const progress = []
  await checkArchiveFormat(file)
  await importArchive(file, (bytesRead, totalBytes) => {
    progress.push({ bytesRead, totalBytes })
  })

  const expectedBytes = entries.reduce(
    (total, [, value]) =>
      total + (value instanceof Uint8Array ? value.byteLength : json(value).byteLength),
    0
  )
  assert.ok(progress.length > 1)
  assert.equal(progress[0].bytesRead, 0)
  assert.equal(progress.at(-1).bytesRead, expectedBytes)
  assert.equal(progress.at(-1).totalBytes, expectedBytes)
})

test('accepts the index and account entry before the session', async () => {
  const [manifest, conversation, index] = entriesFor(session())
  await importFile(archive([manifest, index, ['user.json', {}], conversation]))
  assert.equal(storage.sessions.size, 1)
})

test('finds the manifest by name rather than requiring the first entry', async () => {
  const [manifest, conversation, index] = entriesFor(session())
  await importFile(archive([['user.json', {}], index, conversation, manifest]))
  assert.equal(storage.sessions.size, 1)
})

test('imports the official ZIP layout with the manifest and sessions inside one folder', async () => {
  const prefix = 'deepseek_data-2026-11-20/'
  const data = session({ pinned: true })
  const path = `chat_sessions/${data.id}_files/image-1_图片.png`
  const secondPath = `chat_sessions/${data.id}_files/image-2_图片.png`
  data.messages[0].fragments.push({
    type: 'FILE',
    files: [
      { id: 'image-1', file_name: '图片.png', is_image: true, export_path: path },
      { id: 'image-2', file_name: '图片.png', is_image: true, export_path: prefix + secondPath },
    ],
  })
  const [manifest, conversation, index] = entriesFor(data)
  const entries = [conversation, [path, png], [secondPath, png], index, ['user.json', {}], manifest]
  await importFile(
    archive(
      [[prefix, new Uint8Array()], ...entries.map(([name, value]) => [prefix + name, value])],
      6
    )
  )
  const imported = storage.sessions.get(data.id)
  assert.equal(storage.sessions.size, 1)
  assert.equal(imported.pinned, true)
  assert.equal(imported.messages[1].blocks[0].text, '你好！')
  assert.deepEqual(
    imported.messages[0].files.map((file) => file.mimeType),
    ['image/png', 'image/png']
  )
})

test('requires a wrapped manifest, index and sessions to share a single folder', async () => {
  const [manifest, conversation, index] = entriesFor(session())
  const inFolder = ([path, value]) => [`export/${path}`, value]
  const differentRoots = archive([inFolder(manifest), inFolder(conversation), index])
  await assert.rejects(importFile(differentRoots), failsWith('backupIncomplete'))
  assert.equal(storage.sessions.size, 0)
})

test('accepts missing nullable metadata and selects the newest branch when no current id is recorded', async () => {
  const data = session()
  delete data.current_message_id
  delete data.updated_at
  for (const message of data.messages) {
    delete message.thinking_enabled
    delete message.search_enabled
    delete message.accumulated_token_usage
  }
  const local = toLocalSession(readSessionFile(data)).session
  assert.deepEqual(
    getVisibleMessages(local).map((message) => message.id),
    ['1', '2']
  )
})

test('accepts a null current id, including an empty session', () => {
  for (const messages of [[], session().messages]) {
    const local = toLocalSession(
      readSessionFile(session({ current_message_id: null, messages }))
    ).session
    assert.equal(getVisibleMessages(local).length, messages.length)
  }
})

test('keeps thinking and files when optional fragment metadata is absent', () => {
  const data = session()
  data.messages[0].fragments.push({
    type: 'FILE',
    files: [
      {
        id: 'image-1',
        file_name: '图片.png',
        is_image: true,
        export_path: null,
      },
    ],
  })
  data.messages[1].fragments.unshift({ type: 'THINK', content: '思考内容' })
  const local = toLocalSession(readSessionFile(data)).session
  assert.equal(local.messages[0].files[0]?.name, '图片.png')
  assert.equal(local.messages[1].blocks[0]?.thinking, '思考内容')
})

test('reads an image that precedes its conversation and index', async () => {
  const data = session()
  const path = 'chat_sessions/session-1_files/image-1_图片.png'
  data.messages[0].fragments.push({
    type: 'FILE',
    files: [
      {
        id: 'image-1',
        file_name: '图片.png',
        file_size: 8,
        token_usage: null,
        inserted_at: timestamp,
        export_path: path,
        is_image: true,
        width: null,
        height: null,
      },
    ],
  })
  const [manifest, conversation, index] = entriesFor(data)
  await importFile(archive([manifest, [path, png], index, conversation]))
  assert.equal(storage.files.get('image-1')?.type, 'image/png')
  assert.equal(storage.sessions.get(data.id).messages[0].files[0]?.mimeType, 'image/png')
})

test('preserves pinned state through conversion and export/import', async () => {
  const local = toLocalSession(readSessionFile(session({ pinned: true }))).session
  assert.equal(local.pinned, true)
  const exported = new File([await exportArchive([local])], 'roundtrip.zip')
  await importFile(exported)
  assert.equal(storage.sessions.get(local.id).pinned, true)
  assert.equal(storage.sessions.get(local.id).messages[1].blocks[0].text, '你好！')
})

test('requires a matching index and rejects broken branches', async () => {
  const data = session()
  const entries = entriesFor(data)
  entries[2][1] = []
  await assert.rejects(importFile(archive(entries)), failsWith('backupIncomplete'))
  data.messages[1].parent_id = 99
  await assert.rejects(importFile(archive(entriesFor(data))), failsWith('backupInvalidBranches'))
})

test('rejects newer and invalid versions before staging any data', async () => {
  for (const [version, key] of [
    [4, 'backupNewerVersion'],
    [2, 'backupInvalidVersion'],
  ]) {
    const entries = entriesFor(session())
    entries[0][1] = { export_format_version: version }
    await assert.rejects(importFile(archive(entries)), failsWith(key))
    assert.equal(storage.sessions.size, 0)
  }
})

test('rejects a damaged CRC', async () => {
  const file = archive(entriesFor(session()))
  const bytes = new Uint8Array(await file.arrayBuffer())
  // First local header: 30-byte header followed by the filename and JSON.
  bytes[30 + 'manifest.json'.length + 1] ^= 1
  await assert.rejects(importFile(new File([bytes], 'damaged.zip')), failsWith('backupIncomplete'))
})

test('accepts an index containing only identifiers', async () => {
  const entries = entriesFor(session())
  entries[2][1] = [{ id: 'session-1' }]
  await importFile(archive(entries))
  assert.equal(storage.sessions.size, 1)
})

test('accepts timezone offsets and rejects invalid calendar dates', () => {
  const data = session({ inserted_at: '2026-11-19T09:02:03.123456+08:00' })
  const local = toLocalSession(readSessionFile(data)).session
  assert.equal(local.createdAt, Date.parse(timestamp))
  for (const inserted_at of ['2026-02-30T01:02:03Z', '2026-11-19T09:02:03+25:00']) {
    assert.throws(() => readSessionFile(session({ inserted_at })), failsWith('backupIncomplete'))
  }
})

test('still requires explicit, valid parents and known message roles', () => {
  for (const changes of [{ parent_id: undefined }, { role: 'SYSTEM' }, { id: -1 }]) {
    const data = session()
    Object.assign(data.messages[0], changes)
    assert.throws(() => readSessionFile(data), failsWith('backupIncomplete'))
  }
})

test('does not lose supported content around an unknown fragment', () => {
  const data = session()
  data.messages[1].fragments.push({ type: 'FUTURE_TOOL', payload: {} })
  const local = toLocalSession(readSessionFile(data)).session
  assert.equal(local.messages[1].blocks[0].text, '你好！')
})

test('imports UTF-8 attachment names even when the language flag is not set', async () => {
  const data = session()
  const path = 'chat_sessions/session-1_files/image-1_图片.png'
  data.messages[0].fragments.push({
    type: 'FILE',
    files: [
      {
        id: 'image-1',
        file_name: '图片.png',
        is_image: true,
        export_path: path,
      },
    ],
  })
  const file = archive([...entriesFor(data), [path, png]])
  const bytes = new Uint8Array(await file.arrayBuffer())
  const view = new DataView(bytes.buffer)
  const end = bytes.length - 22
  let cursor = view.getUint32(end + 16, true)
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    const local = view.getUint32(cursor + 42, true)
    view.setUint16(cursor + 8, view.getUint16(cursor + 8, true) & ~0x800, true)
    view.setUint16(local + 6, view.getUint16(local + 6, true) & ~0x800, true)
    cursor +=
      46 +
      view.getUint16(cursor + 28, true) +
      view.getUint16(cursor + 30, true) +
      view.getUint16(cursor + 32, true)
  }
  await importFile(new File([bytes], 'unmarked-utf8.zip'))
  assert.equal(storage.files.get('image-1')?.type, 'image/png')
})

test('exports and reimports all branches while preserving the selected path and image originals', async () => {
  const data = session()
  data.messages.push(
    {
      ...data.messages[0],
      id: 3,
      parent_id: 2,
      fragments: [{ type: 'REQUEST', content: '第二问' }],
    },
    {
      ...data.messages[1],
      id: 4,
      parent_id: 3,
      fragments: [{ type: 'RESPONSE', content: '第二答' }],
    },
    {
      ...data.messages[1],
      id: 5,
      parent_id: 1,
      fragments: [{ type: 'RESPONSE', content: '另一分支' }],
    }
  )
  data.current_message_id = 4
  data.messages[0].fragments.push({
    type: 'FILE',
    files: [
      {
        id: 'image-1',
        file_name: '图片.png',
        is_image: true,
        export_path: null,
      },
    ],
  })
  const local = toLocalSession(readSessionFile(data)).session
  storage.originals.set('image-1', new Blob([png], { type: 'image/png' }))
  await importFile(new File([await exportArchive([local])], 'roundtrip-images.zip'))
  const imported = storage.sessions.get(data.id)
  assert.equal(imported.messages.length, 5)
  assert.deepEqual(
    getVisibleMessages(imported).map((message) => message.role),
    ['user', 'assistant', 'user', 'assistant']
  )
  assert.equal(getVisibleMessages(imported).at(-1).blocks[0].text, '第二答')
  assert.equal(imported.messages.at(-1).blocks[0].text, '另一分支')
  assert.deepEqual(new Uint8Array(await storage.files.get('image-1').arrayBuffer()), png)
})

test('allows referenced images to be missing without losing the file metadata', async () => {
  const data = session()
  data.messages[0].fragments.push({
    type: 'FILE',
    files: [
      {
        id: 'image-1',
        file_name: '图片.png',
        is_image: true,
        export_path: 'chat_sessions/session-1_files/image-1_图片.png',
      },
    ],
  })
  await importFile(archive(entriesFor(data)))
  assert.equal(storage.sessions.get(data.id).messages[0].files[0].name, '图片.png')
  assert.equal(storage.files.size, 0)
})

test('rejects path traversal, duplicate normalized paths, and files from another session', async () => {
  await assert.rejects(
    importFile(archive([...entriesFor(session()), ['../outside.json', {}]])),
    failsWith('backupIncomplete')
  )
  await assert.rejects(
    importFile(archive([...entriesFor(session()), ['é.json', {}], ['e\u0301.json', {}]])),
    failsWith('backupIncomplete')
  )
  const data = session()
  data.messages[0].fragments.push({
    type: 'FILE',
    files: [
      {
        id: 'image-1',
        file_name: '图片.png',
        is_image: true,
        export_path: 'chat_sessions/other-session_files/image-1_图片.png',
      },
    ],
  })
  await assert.rejects(importFile(archive(entriesFor(data))), failsWith('backupInvalidFiles'))
})

test('rejects malformed session JSON, a missing index, and a dangling current id', async () => {
  const entries = entriesFor(session())
  entries[1][1] = new TextEncoder().encode('{')
  await assert.rejects(importFile(archive(entries)), failsWith('backupInvalidJson'))
  await assert.rejects(
    importFile(archive(entriesFor(session()).slice(0, 2))),
    failsWith('backupIncomplete')
  )
  await assert.rejects(
    importFile(archive(entriesFor(session({ current_message_id: 99 })))),
    failsWith('backupInvalidBranches')
  )
})
