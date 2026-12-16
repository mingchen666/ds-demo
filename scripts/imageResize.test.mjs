import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { after, beforeEach, test } from 'node:test'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'
import { getImageFileReadCount, resetImageFiles, setImageFile } from './helpers/image-resize-db.mjs'

globalThis.__API_ORIGIN__ = 'https://deepseek.example.invalid'

const sourceRoot = new URL('../src/', import.meta.url).href
const databaseUrl = new URL('../src/services/chat/db.ts', import.meta.url).href
const imageDimensions = new WeakMap()
let latestDimensions
let objectUrlIndex = 0
const createdUrls = new Set()
const canvasDimensions = []
const originalCreateObjectURL = URL.createObjectURL
const originalRevokeObjectURL = URL.revokeObjectURL
const originalFetch = globalThis.fetch
const originalImage = globalThis.Image
const originalDocument = globalThis.document

URL.createObjectURL = (blob) => {
  const url = `blob:image-resize/${++objectUrlIndex}`
  latestDimensions = imageDimensions.get(blob) ?? { width: 640, height: 480 }
  createdUrls.add(url)
  return url
}
URL.revokeObjectURL = (url) => createdUrls.delete(url)

globalThis.Image = class {
  naturalWidth = 0
  naturalHeight = 0

  set src(url) {
    assert.ok(createdUrls.has(url))
    this.naturalWidth = latestDimensions.width
    this.naturalHeight = latestDimensions.height
  }

  decode() {
    return Promise.resolve()
  }
}

globalThis.document = {
  createElement(tagName) {
    assert.equal(tagName, 'canvas')
    let width = 0
    let height = 0
    return {
      get width() {
        return width
      },
      set width(value) {
        width = value
      },
      get height() {
        return height
      },
      set height(value) {
        height = value
      },
      getContext(kind) {
        assert.equal(kind, '2d')
        return {
          drawImage(_image, _x, _y, targetWidth, targetHeight) {
            canvasDimensions.push([targetWidth, targetHeight])
          },
        }
      },
      toBlob(callback, type) {
        callback(new Blob([new Uint8Array([1, 2, 3, 4])], { type }))
      },
    }
  },
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === './chat/db.js' && context.parentURL?.endsWith('/services/attachments.ts')) {
      return {
        url: new URL('./helpers/image-resize-db.mjs', import.meta.url).href,
        shortCircuit: true,
      }
    }
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL) {
      const candidate = new URL(specifier.slice(0, -3) + '.ts', context.parentURL)
      if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url === databaseUrl) {
      return {
        format: 'module',
        source: 'export const loadFile = async () => undefined',
        shortCircuit: true,
      }
    }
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

const { resizeUploadImage, isUploadImageOversized } =
  await import('../src/utils/resizeUploadImage.ts')
const { uploadFile } = await import('../src/services/api/client.ts')
const { checkImageFileIds, useUploads } = await import('../src/services/attachments.ts')

const imageFile = (name, type, width, height, bytes = [1, 2, 3, 4, 5, 6]) => {
  const file = new File([new Uint8Array(bytes)], name, { type })
  imageDimensions.set(file, { width, height })
  return file
}

beforeEach(() => {
  resetImageFiles()
  canvasDimensions.length = 0
  useUploads.setState({ tasks: {} })
})

after(() => {
  URL.createObjectURL = originalCreateObjectURL
  URL.revokeObjectURL = originalRevokeObjectURL
  globalThis.fetch = originalFetch
  globalThis.Image = originalImage
  globalThis.document = originalDocument
})

test('images above 4096px on the long edge are resized proportionally while smaller files are reused', async () => {
  const oversized = imageFile('panorama.jpg', 'image/jpeg', 10000, 5000)
  const resized = await resizeUploadImage(oversized)
  assert.notEqual(resized, oversized)
  assert.equal(resized.name, 'panorama.jpg')
  assert.equal(resized.type, 'image/jpeg')
  assert.deepEqual(canvasDimensions, [[4096, 2048]])
  assert.equal(resized.size, 4)
  assert.equal(await isUploadImageOversized(oversized), true)

  const withinLimit = imageFile('regular.png', 'image/png', 4096, 2160)
  assert.equal(await resizeUploadImage(withinLimit), withinLimit)
  assert.equal(await isUploadImageOversized(withinLimit), false)
})

test('DeepSeek Files API uploads resized image copies and leaves non-image files untouched', async () => {
  const image = imageFile('map.jpg', 'image/jpeg', 8192, 4096, new Array(100).fill(7))
  let uploaded
  globalThis.fetch = async (_url, init) => {
    uploaded = init.body.get('file')
    return Response.json({ id: 'file-image' })
  }
  assert.equal((await uploadFile('key', image, null)).id, 'file-image')
  assert.equal(uploaded.name, 'map.jpg')
  assert.equal(uploaded.size, 4)
  assert.equal(image.size, 100)
  assert.deepEqual(canvasDimensions, [[4096, 2048]])

  canvasDimensions.length = 0
  const documentFile = new File([new Uint8Array([8, 9, 10])], 'report.pdf', {
    type: 'application/pdf',
  })
  await uploadFile('key', documentFile, 'rich_layout_recognition')
  assert.equal(uploaded.size, documentFile.size)
  assert.deepEqual(canvasDimensions, [])
})

test('legacy remote image IDs are invalidated only when their local originals exceed the limit', async () => {
  const large = imageFile('large.png', 'image/png', 9000, 4500)
  const small = imageFile('small.jpg', 'image/jpeg', 2048, 1536)
  setImageFile('large', large)
  setImageFile('small', small)
  const files = [
    { id: 'large', serverId: 'file-old-large', isImage: true },
    { id: 'small', serverId: 'file-old-small', isImage: true },
    { id: 'already-checked', serverId: 'file-checked', isImage: true, imageSizeChecked: true },
    { id: 'local-image', serverId: 'local:local-image', isImage: true },
    { id: 'document', serverId: 'file-document', isImage: false },
    { id: 'missing-original', serverId: 'file-without-local-copy', isImage: true },
  ]
  useUploads.setState({ tasks: { large: { status: 'done', serverId: 'file-old-large' } } })
  const checked = await checkImageFileIds(files, new AbortController().signal)
  assert.deepEqual(
    [...checked],
    [
      ['large', null],
      ['small', 'file-old-small'],
    ]
  )
  assert.equal(getImageFileReadCount('already-checked'), 0)
  assert.equal(getImageFileReadCount('local-image'), 0)
  assert.equal(getImageFileReadCount('document'), 0)
  assert.equal(checked.has('missing-original'), false)
  assert.equal(useUploads.getState().tasks.large, undefined)
})
