import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@capacitor/core') {
      return {
        url: new URL('./helpers/capacitor-core-mock.mjs', import.meta.url).href,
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
})

const { getStorageBackend, initializePlatformStorage } =
  await import('../src/services/storage/platform.ts')

test('browser and mobile H5 initialize without selecting the SQLite backend', async () => {
  await initializePlatformStorage()
  assert.equal(getStorageBackend(), 'indexeddb')
})
