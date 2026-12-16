import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { zipSync } from 'fflate'

globalThis.__API_ORIGIN__ = 'https://example.invalid'

const sourceRoot = new URL('../src/', import.meta.url).href
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL) {
      const url = new URL(specifier, context.parentURL)
      if (url.href.startsWith(sourceRoot) && url.pathname.endsWith('.js')) {
        url.pathname = `${url.pathname.slice(0, -3)}.ts`
        if (existsSync(fileURLToPath(url))) {
          return { url: url.href, shortCircuit: true }
        }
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

const { inspectAppBackup } = await import('../src/services/chat/appBackup.js')

const manifest = {
  format: 'chat-demo-app-backup',
  version: 1,
  createdAt: new Date().toISOString(),
  credentialsIncluded: false,
  sessions: [],
  attachments: [],
  groups: [],
  providers: [],
  models: [],
  memories: [],
  preferences: {},
}

const archive = (value, extra = {}) =>
  new File(
    [
      zipSync({
        'app-backup.json': new TextEncoder().encode(JSON.stringify(value)),
        ...extra,
      }),
    ],
    'backup.zip',
    { type: 'application/zip' }
  )

test('previews a complete, empty application backup', async () => {
  const file = archive(manifest)
  assert.deepEqual(await inspectAppBackup(file), {
    sessionCount: 0,
    groupCount: 0,
    modelCount: 0,
    memoryCount: 0,
    attachmentCount: 0,
    attachmentBytes: 0,
    credentialsIncluded: false,
    estimatedBytes: file.size,
  })
})

test('rejects unrelated files in an application backup', async () => {
  await assert.rejects(inspectAppBackup(archive(manifest, { 'unexpected.txt': new Uint8Array() })))
})

test('rejects a malformed manifest instead of treating it as a valid backup', async () => {
  await assert.rejects(inspectAppBackup(archive({ ...manifest, version: 2 })))
})

test('previews indexed attachment originals', async () => {
  const file = archive(
    {
      ...manifest,
      attachments: [{ id: 'file-1', path: 'attachments/file-1', size: 3, type: 'text/plain' }],
    },
    { 'attachments/file-1': Uint8Array.of(1, 2, 3) }
  )

  assert.deepEqual(await inspectAppBackup(file), {
    sessionCount: 0,
    groupCount: 0,
    modelCount: 0,
    memoryCount: 0,
    attachmentCount: 1,
    attachmentBytes: 3,
    credentialsIncluded: false,
    estimatedBytes: file.size,
  })
})
