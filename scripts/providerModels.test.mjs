import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL) {
      const candidate = new URL(specifier.slice(0, -3) + '.ts', context.parentURL)
      if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})

const { fetchProviderModels } = await import('../src/services/providers/models.ts')

test('custom provider model discovery sends the API key to the normalized models endpoint', async () => {
  const originalFetch = globalThis.fetch
  let request
  globalThis.fetch = async (url, init) => {
    request = { url, init }
    return Response.json({ data: [{ id: 'custom-chat-model' }] })
  }

  try {
    const models = await fetchProviderModels('https://custom.example/v1/models/', ' Bearer test-key ')

    assert.equal(request.url, 'https://custom.example/v1/models')
    assert.equal(request.init.method, 'GET')
    assert.equal(request.init.headers.Authorization, 'Bearer test-key')
    assert.equal(request.init.headers.Accept, 'application/json')
    assert.deepEqual(models, [{ id: 'custom-chat-model' }])
  } finally {
    globalThis.fetch = originalFetch
  }
})
