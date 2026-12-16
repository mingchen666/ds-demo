import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  failNextRead,
  failNextWrite,
  resetMemoryDatabase,
  savedEntries,
} from './helpers/memory-db.mjs'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === './db.js' && context.parentURL?.endsWith('/memory/store.ts')) {
      return { url: new URL('./helpers/memory-db.mjs', import.meta.url).href, shortCircuit: true }
    }
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL) {
      const candidate = new URL(specifier.slice(0, -3) + '.ts', context.parentURL)
      if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})

const { useMemoryStore } = await import('../src/services/memory/store.ts')
const { createMemoryId } = await import('../src/services/memory/id.ts')
const { MemoryValidationError } = await import('../src/services/memory/validation.ts')
const { buildMemoryPrompt, renderMemoryPrompt } = await import('../src/services/memory/prompt.ts')
const { createMemoryExport, parseMemoryExport } = await import('../src/services/memory/export.ts')
const entry = (id, content, overrides = {}) => ({
  id,
  name: 'Memory',
  content,
  enabled: true,
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
})
const add = (content, name = 'Memory') => useMemoryStore.getState().addEntry({ name, content })
const isValidation = (code) => (error) =>
  error instanceof MemoryValidationError && error.code === code

beforeEach(() => {
  resetMemoryDatabase()
  useMemoryStore.setState({ ready: true, enabled: true, entries: [] })
})

test('first use loads individual memories without a container and retries after a read failure', async () => {
  useMemoryStore.setState({ ready: false })
  failNextRead()
  await assert.rejects(useMemoryStore.getState().initialize(), /Storage read failed/)
  assert.equal(useMemoryStore.getState().ready, false)
  await useMemoryStore.getState().initialize()
  assert.deepEqual(useMemoryStore.getState().entries, [])
  assert.equal(Object.hasOwn(useMemoryStore.getState(), 'sets'), false)
  assert.equal(Object.hasOwn(await add('First memory'), 'memorySetId'), false)
})

test('new memories have UUID v4 identities; names and content are editable without changing IDs', async () => {
  assert.match(
    createMemoryId(),
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  )
  const first = await add('First', 'Preferences')
  const second = await add('Second', 'Preferences')
  assert.notEqual(first.id, second.id)
  assert.match(first.id, /^[0-9a-f-]{36}$/i)
  const updated = await useMemoryStore
    .getState()
    .updateEntry(first.id, { name: 'Writing style', content: 'Keep answers short', enabled: false })
  assert.equal(updated.id, first.id)
  assert.equal(updated.createdAt, first.createdAt)
  assert.equal(updated.name, 'Writing style')
  assert.equal(updated.content, 'Keep answers short')
  assert.equal(savedEntries.get(first.id).enabled, false)
})

test('name and content validation are shared; exact duplicates are rejected but matching just one field is allowed', async () => {
  const first = await add('  First\r\nline  ', '  Response   preferences ')
  assert.equal(first.name, 'Response preferences')
  assert.equal(first.content, 'First\nline')
  const second = await add('Other')
  for (const [changes, code] of [
    [{ name: ' ' }, 'name-empty'],
    [{ name: 'n'.repeat(81) }, 'name-too-long'],
    [{ content: ' ' }, 'empty'],
    [{ content: 'z'.repeat(501) }, 'too-long'],
    [{ name: 'password: sample-value' }, 'sensitive'],
    [{ content: 'password: sample-value' }, 'sensitive'],
    [{ name: first.name, content: first.content }, 'duplicate'],
  ]) {
    await assert.rejects(
      useMemoryStore.getState().updateEntry(second.id, changes),
      isValidation(code)
    )
    assert.equal(savedEntries.get(second.id).content, 'Other')
  }
  await assert.rejects(add(first.content, first.name), isValidation('duplicate'))
  await add(first.content, 'Different name')
  await add('Different content', first.name)
  assert.equal(savedEntries.size, 4)
})

test('concurrent duplicate creation stores one record, and partial updates preserve unrelated fields', async () => {
  const results = await Promise.allSettled([add('Same'), add('Same')])
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
  const saved = useMemoryStore.getState().entries[0]
  await Promise.all([
    useMemoryStore.getState().updateEntry(saved.id, { name: 'Changed name', content: 'Changed' }),
    useMemoryStore.getState().updateEntry(saved.id, { enabled: false }),
  ])
  assert.equal(savedEntries.size, 1)
  assert.equal(savedEntries.get(saved.id).name, 'Changed name')
  assert.equal(savedEntries.get(saved.id).content, 'Changed')
  assert.equal(savedEntries.get(saved.id).enabled, false)
})

test('write and delete failures preserve state, and a later retry succeeds', async () => {
  const state = useMemoryStore.getState()
  const original = await add('Original')
  failNextWrite()
  await assert.rejects(
    state.updateEntry(original.id, { name: 'Changed', content: 'Changed' }),
    /Storage write failed/
  )
  assert.equal(savedEntries.get(original.id).name, 'Memory')
  assert.equal(savedEntries.get(original.id).content, 'Original')
  await state.updateEntry(original.id, { content: 'Changed' })
  failNextWrite()
  await assert.rejects(state.deleteEntry(original.id), /Storage write failed/)
  assert.equal(useMemoryStore.getState().entries.length, 1)
  await state.deleteEntry(original.id)
  assert.equal(useMemoryStore.getState().entries.length, 0)
  await assert.rejects(state.updateEntry(original.id, { enabled: true }), isValidation('missing'))
})

test('only version 1 memory backups are supported', () => {
  assert.throws(() => parseMemoryExport(JSON.stringify({ version: 2, memoryEntries: [] })))
  assert.throws(() => parseMemoryExport(JSON.stringify({ version: 3, memoryEntries: [] })))
})

test('imports keep existing IDs and deduplicate identical name/content pairs while reporting rejected records', async () => {
  const original = await add('Existing')
  const incoming = [
    entry('new', '  Accepted\r\nentry  '),
    entry('new', 'Another'),
    entry('duplicate-content', 'Accepted\nentry'),
    { ...original, name: 'Do not overwrite', content: 'Different' },
    entry('existing-content', ' Existing '),
    entry('sensitive', 'password: sample-value'),
    entry('empty', ' '),
    entry('long', 'z'.repeat(501)),
    entry('other-name', 'Existing', { name: 'Another context' }),
  ]
  assert.deepEqual(await useMemoryStore.getState().importData(incoming), {
    entriesAdded: 2,
    duplicates: 4,
    invalid: 2,
    sensitive: 1,
  })
  assert.deepEqual(savedEntries.get('new'), entry('new', 'Accepted\nentry'))
  assert.equal(savedEntries.get(original.id).name, 'Memory')
  assert.equal(savedEntries.get(original.id).content, 'Existing')
})

test('version 1 exports preserve names and IDs, reject missing-name records, and failed batches are atomic', async () => {
  const source = entry('one', 'One', { name: 'My name', enabled: false, memorySetId: 'discard-me' })
  const exported = createMemoryExport([source])
  assert.equal(exported.version, 1)
  assert.equal(Object.hasOwn(exported, 'memorySets'), false)
  assert.equal(Object.hasOwn(exported.memoryEntries[0], 'memorySetId'), false)
  const parsed = parseMemoryExport(
    JSON.stringify({
      ...exported,
      memoryEntries: [...exported.memoryEntries, { ...source, id: 'bad', name: undefined }],
    })
  )
  assert.equal(parsed.invalidRecords, 1)
  assert.deepEqual(parsed.memoryEntries, exported.memoryEntries)
  failNextWrite()
  await assert.rejects(
    useMemoryStore.getState().importData(parsed.memoryEntries),
    /Storage write failed/
  )
  assert.equal(useMemoryStore.getState().entries.length, 0)
  assert.equal(savedEntries.size, 0)
  assert.throws(() => parseMemoryExport('{"version":2,"memoryEntries":[]}'))
  assert.throws(() => parseMemoryExport('invalid JSON'))
})

test('budget includes names and content, selects whole records, and can fill remaining space with a smaller record', () => {
  const entries = Array.from({ length: 5 }, (_, index) =>
    entry(`long-${index}`, String(index).repeat(498), { name: 'x' })
  )
  entries.push(entry('short', 'End', { name: 'x' }))
  const preview = buildMemoryPrompt(entries, true)
  assert.equal(preview.characterCount, 2000)
  assert.equal(preview.selectedIds.length, 5)
  assert.equal(preview.excluded.get('long-4'), 'budget')
  assert.ok(preview.selectedIds.includes('short'))
  assert.ok(!preview.prompt.includes('4444'))
  assert.ok(preview.prompt.includes('- x: End'))
  assert.equal(renderMemoryPrompt(entries, true), preview.prompt)
})

test('prompt ordering is stable and names supply the context of each record', () => {
  const entries = Array.from({ length: 25 }, (_, index) =>
    entry(String(index).padStart(2, '0'), `Memory ${index}`, { name: `Topic ${index}` })
  )
  const result = buildMemoryPrompt(entries, true)
  assert.equal(result.selectedIds.length, 20)
  assert.equal(result.excluded.size, 5)
  assert.equal(
    renderMemoryPrompt(
      entries.toReversed().map((item) => ({ ...item, updatedAt: 999 })),
      true
    ),
    result.prompt
  )
  assert.ok(result.prompt.includes('Topic 0: Memory 0'))
  assert.ok(!result.prompt.includes('[全局偏好]'))
  assert.equal(
    renderMemoryPrompt([entry('multiline', 'One\nTwo', { name: 'Notes' })], true).includes(
      '- Notes: One\n  Two'
    ),
    true
  )
})

test('disabled, invalid, and exact duplicate records stay out of requests, while distinct names remain independent', async () => {
  const entries = [
    entry('active', 'Active'),
    entry('paused', 'Paused', { enabled: false }),
    entry('long', 'x'.repeat(501)),
    entry('duplicate', 'Active'),
    entry('sensitive', 'password: sample-value'),
    entry('other', 'Active', { name: 'Other context' }),
  ]
  const preview = buildMemoryPrompt(entries, true)
  assert.deepEqual(preview.selectedIds, ['active', 'other'])
  assert.equal(preview.excluded.get('paused'), 'paused')
  assert.equal(preview.excluded.get('long'), 'invalid')
  assert.equal(preview.excluded.get('duplicate'), 'duplicate')
  assert.equal(preview.excluded.get('sensitive'), 'invalid')
  assert.equal(renderMemoryPrompt(entries, false), '')
  useMemoryStore.setState({ entries: [entries[2]] })
  assert.equal(
    (await useMemoryStore.getState().updateEntry('long', { enabled: false })).enabled,
    false
  )
  await assert.rejects(
    useMemoryStore.getState().updateEntry('long', { enabled: true }),
    isValidation('too-long')
  )
})
