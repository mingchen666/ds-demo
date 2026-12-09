import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const sourceRoot = new URL('../src/', import.meta.url).href

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL) {
      const candidate = new URL(specifier.slice(0, -3) + '.ts', context.parentURL)
      if (existsSync(fileURLToPath(candidate))) {
        return { url: candidate.href, shortCircuit: true }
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
        }),
        shortCircuit: true,
      }
    }
    return nextLoad(url, context)
  },
})

const values = new Map()
values.set('chat-demo:search', 'false')
globalThis.localStorage = {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: (key) => values.delete(key),
}

globalThis.__API_ORIGIN__ = 'https://api.deepseek.com'

const { applyDefaultSearch, applySearchDefaults, setSearch, setSearchProviderMode, useSettings } =
  await import('../src/services/settings.ts')
const { isSearchModeUsable } = await import('../src/services/search/config.ts')
const { getDefaultSearchRequested } = await import('../src/services/chat/drafts.ts')

test('existing search preferences are treated as explicit user choices', () => {
  assert.equal(useSettings.getState().search, false)

  applyDefaultSearch(true)
  assert.equal(useSettings.getState().search, false)
  assert.equal(values.get('chat-demo:search-user-set'), 'true')
})

test('defaults apply only while the user has never chosen a search state', () => {
  values.delete('chat-demo:search-user-set')
  values.delete('chat-demo:search')

  applyDefaultSearch(true)
  assert.equal(useSettings.getState().search, true)
  assert.equal(values.get('chat-demo:search'), 'true')
  assert.equal(values.get('chat-demo:search-user-set'), 'false')

  applyDefaultSearch(false)
  assert.equal(useSettings.getState().search, false)
  assert.equal(values.get('chat-demo:search'), 'false')
  assert.equal(values.get('chat-demo:search-user-set'), 'false')
})

test('manual toggles lock the default away from provider updates', () => {
  setSearch(true)
  assert.equal(values.get('chat-demo:search-user-set'), 'true')

  applyDefaultSearch(false)
  assert.equal(useSettings.getState().search, true)
})

test('external search services stay usable without a DeepSeek key', () => {
  values.set('chat-demo:search-user-set', 'false')
  useSettings.setState({
    search: false,
    searchProviderMode: 'exa',
    deepSeekKeyReady: false,
  })

  applySearchDefaults(false)
  assert.equal(useSettings.getState().search, true)

  setSearchProviderMode('exa')
  assert.equal(useSettings.getState().search, true)
  assert.equal(values.get('chat-demo:search'), 'true')

  applySearchDefaults(false)
  assert.equal(useSettings.getState().search, true)
  assert.equal(isSearchModeUsable('exa', false), true)
  assert.equal(getDefaultSearchRequested(), true)

  setSearchProviderMode('deepseek')
  assert.equal(useSettings.getState().search, false)
  assert.equal(isSearchModeUsable('deepseek', false), false)
  assert.equal(getDefaultSearchRequested(), false)

  applySearchDefaults(true)
  assert.equal(useSettings.getState().search, true)
  assert.equal(isSearchModeUsable('deepseek', true), true)
  assert.equal(getDefaultSearchRequested(), true)
})

test('manual search choices survive search-service changes', () => {
  setSearch(true)
  setSearchProviderMode('deepseek')
  assert.equal(useSettings.getState().search, true)

  setSearch(false)
  setSearchProviderMode('exa')
  assert.equal(useSettings.getState().search, false)
})
