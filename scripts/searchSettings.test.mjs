import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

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
})

const values = new Map()
values.set('chat-demo:thinking-effort', 'xhigh')
values.set('chat-demo:search-provider-mode', 'custom')
values.set('chat-demo:search-endpoint', 'https://search.example.invalid/search')
values.set('chat-demo:search-api-key', 'legacy-custom-key')
globalThis.localStorage = {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: (key) => values.delete(key),
}

const { setSearchApiKey, setSearchMaxResults, setSearchProviderMode, setThinking, setThinkingEffort, useSettings } =
  await import('../src/services/settings.ts')

test('thinking migrates xhigh to max and retains the preferred effort while switched off', () => {
  assert.equal(useSettings.getState().thinkingEffort, 'max')
  assert.equal(values.get('chat-demo:thinking-effort'), 'max')
  setThinkingEffort('max')
  setThinking(false)
  assert.equal(useSettings.getState().thinking, false)
  assert.equal(useSettings.getState().thinkingEffort, 'max')
  assert.equal(values.get('chat-demo:thinking-effort'), 'max')
  setThinking(true)
  assert.equal(useSettings.getState().thinkingEffort, 'max')
  setThinkingEffort('auto')
  assert.equal(useSettings.getState().thinkingEffort, 'auto')
  assert.equal(values.get('chat-demo:thinking-effort'), 'auto')
})

test('search result setting defaults to 8 and persists values clamped to 5-10', () => {
  assert.equal(useSettings.getState().searchMaxResults, 8)

  setSearchMaxResults(1)
  assert.equal(useSettings.getState().searchMaxResults, 5)
  assert.equal(values.get('chat-demo:search-max-results'), '5')

  setSearchMaxResults(100)
  assert.equal(useSettings.getState().searchMaxResults, 10)
  assert.equal(values.get('chat-demo:search-max-results'), '10')
})

test('retired search settings fall back to DeepSeek and do not reuse custom credentials', () => {
  assert.equal(useSettings.getState().searchProviderMode, 'deepseek')
  assert.deepEqual(useSettings.getState().searchApiKeys, { anysearch: '', firecrawl: '' })

  setSearchApiKey('anysearch', 'anysearch-test-key')
  setSearchApiKey('firecrawl', 'firecrawl-test-key')
  assert.deepEqual(useSettings.getState().searchApiKeys, {
    anysearch: 'anysearch-test-key',
    firecrawl: 'firecrawl-test-key',
  })
  assert.equal(values.get('chat-demo:search-api-key:anysearch'), 'anysearch-test-key')
  assert.equal(values.get('chat-demo:search-api-key:firecrawl'), 'firecrawl-test-key')
})

test('keyless search choices persist without adding an API key setting', () => {
  for (const provider of ['exa', 'bing']) {
    setSearchProviderMode(provider)
    assert.equal(values.get('chat-demo:search-provider-mode'), provider)
    assert.equal(useSettings.getState().searchProviderMode, provider)
    assert.equal(Object.hasOwn(useSettings.getState().searchApiKeys, provider), false)
  }
})
