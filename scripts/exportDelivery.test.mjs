import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const sourceRoot = new URL('../src/', import.meta.url).href
const mocksUrl = new URL('./helpers/capacitor-export-mocks.mjs', import.meta.url).href
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@capacitor/core' || specifier === '@capacitor/filesystem' || specifier === '@capacitor/share') {
      return { url: mocksUrl, shortCircuit: true }
    }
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

class TestFileReader {
  result = null
  onload = null
  onerror = null

  readAsDataURL(blob) {
    void blob.arrayBuffer().then((value) => {
      this.result = `data:${blob.type};base64,${Buffer.from(value).toString('base64')}`
      this.onload?.()
    }, this.onerror)
  }
}

globalThis.FileReader = TestFileReader
const { deliverHistoryArchive } = await import('../src/services/chat/history/exportDelivery.js')
const { Filesystem, shareCalls, writtenChunks } = await import('./helpers/capacitor-export-mocks.mjs')

test('shares Android archives by appending bounded base64 chunks', async () => {
  const original = Uint8Array.from({ length: 2_000_000 }, (_, index) => index % 251)
  await deliverHistoryArchive('backup.zip', new Blob([original], { type: 'application/zip' }))

  assert.ok(Buffer.from(Filesystem.getFileBytes()).equals(Buffer.from(original)))
  assert.ok(writtenChunks.length > 1)
  assert.ok(writtenChunks.every((size) => size <= 3 * 256 * 1024))
  assert.deepEqual(shareCalls.at(-1).files, ['file:///cache/archive.zip'])
})
