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
    return nextResolve(specifier)
  },
})

const { checkForUpdate } = await import('../src/services/appUpdate.ts')

const createManifest = (changes = {}) => ({
  schemaVersion: 1,
  platform: 'android',
  appId: 'com.dschat.mobile',
  versionName: '1.3.0',
  versionCode: 4,
  changelog: ['A new Android release'],
  download: { shareUrl: 'https://pan.quark.cn/s/new-release', extractionCode: null },
  ...changes,
})

test('an Android update is available only when a newer release has an HTTPS download URL', async (t) => {
  const globalNames = [
    'window',
    'fetch',
    '__UPDATE_JSON_URL__',
    '__ANDROID_APP_ID__',
    '__ANDROID_VERSION_CODE__',
  ]
  const originalGlobals = new Map(
    globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  )
  let remoteManifest = createManifest()

  globalThis.window = { setTimeout, clearTimeout }
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => remoteManifest,
  })
  globalThis.__UPDATE_JSON_URL__ = 'https://updates.example.test/update.json'
  globalThis.__ANDROID_APP_ID__ = 'com.dschat.mobile'
  globalThis.__ANDROID_VERSION_CODE__ = 3

  try {
    await t.test('returns no update while the newer release has no download link', async () => {
      remoteManifest = createManifest({ download: { shareUrl: null, extractionCode: null } })

      assert.equal(await checkForUpdate(), null)
    })

    await t.test('returns an available update with its verified HTTPS link', async () => {
      remoteManifest = createManifest()

      const update = await checkForUpdate()

      assert.equal(update?.versionCode, 4)
      assert.equal(update?.download.shareUrl, 'https://pan.quark.cn/s/new-release')
    })

    await t.test('ignores a manifest that is not newer than the installed app', async () => {
      remoteManifest = createManifest({ versionCode: 3, download: { shareUrl: null, extractionCode: null } })

      assert.equal(await checkForUpdate(), null)
    })

    await t.test('rejects non-HTTPS download links before an update can be offered', async () => {
      remoteManifest = createManifest({
        download: { shareUrl: 'http://pan.quark.cn/s/new-release', extractionCode: null },
      })

      await assert.rejects(checkForUpdate(), /must use HTTPS/)
    })
  } finally {
    for (const name of globalNames) {
      const descriptor = originalGlobals.get(name)
      if (descriptor) {
        Object.defineProperty(globalThis, name, descriptor)
      } else {
        Object.defineProperty(globalThis, name, {
          configurable: true,
          value: undefined,
        })
      }
    }
  }
})
