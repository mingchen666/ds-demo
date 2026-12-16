import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const sourceRoot = new URL('../src/', import.meta.url).href
const databaseUrl = new URL('../src/services/chat/db.ts', import.meta.url).href
const databaseMockUrl = new URL('./helpers/drafts-db.mjs', import.meta.url).href
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL) {
      const url = new URL(specifier, context.parentURL)
      if (url.pathname.endsWith('.js')) {
        url.pathname = `${url.pathname.slice(0, -3)}.ts`
        if (url.href === databaseUrl) {
          return { url: databaseMockUrl, shortCircuit: true }
        }
        if (url.href.startsWith(sourceRoot) && existsSync(fileURLToPath(url))) {
          return { url: url.href, shortCircuit: true }
        }
      }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url.startsWith(sourceRoot) && new URL(url).pathname.endsWith('.ts')) {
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

const values = new Map()
globalThis.__API_ORIGIN__ = 'https://example.invalid'
globalThis.localStorage = {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: (key) => values.delete(key),
}
globalThis.window = {}

const channels = []
globalThis.BroadcastChannel = class TestBroadcastChannel {
  onmessage = null

  constructor(name) {
    this.name = name
    channels.push(this)
  }

  postMessage(data) {
    for (const channel of channels) {
      if (channel !== this && channel.name === this.name) {
        queueMicrotask(() => channel.onmessage?.({ data }))
      }
    }
  }
}

const first = await import('../src/services/chat/drafts.ts?tab=first')
const second = await import('../src/services/chat/drafts.ts?tab=second')
const { loadDrafts } = await import('./helpers/drafts-db.mjs')

const waitFor = async (predicate) => {
  for (let attempt = 0; attempt < 30; attempt++) {
    if (predicate()) {
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  assert.fail('Timed out waiting for the other tab to synchronize its draft')
}

test('loads clean drafts across tabs and warns instead of overwriting an edited draft', async () => {
  await Promise.all([first.initializeDrafts(), second.initializeDrafts()])
  first.setDraftText('session-1', 'First tab version')
  await first.flushDraftPersistence()
  await waitFor(() => second.getDraft('session-1').text === 'First tab version')

  first.setDraftEditing('session-1', true)
  second.setDraftText('session-1', 'Second tab version')
  await second.flushDraftPersistence()
  await waitFor(() => first.useDrafts.getState().externalUpdates.has('session-1'))
  assert.equal(first.getDraft('session-1').text, 'First tab version')

  await first.reloadDraftFromStorage('session-1')
  assert.equal(first.getDraft('session-1').text, 'Second tab version')
  assert.equal(first.useDrafts.getState().externalUpdates.has('session-1'), false)

  first.setDraftText('session-1', 'First tab choice')
  await first.flushDraftPersistence()
  await waitFor(() => second.useDrafts.getState().externalUpdates.has('session-1'))
  first.keepCurrentDraft('session-1')
  await first.flushDraftPersistence()
  assert.equal((await loadDrafts())[0].text, 'First tab choice')

  first.setDraftEditing('session-1', false)
})
