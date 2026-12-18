import * as db from '../db.js'
import { BackupError, fail } from './errors.js'
import { INDEX_PATH, MANIFEST_PATH, USER_PATH, parseSessionPath } from './paths.js'
import { checkManifest, readSessionFile, readSessionIndex } from './schema.js'
import { toLocalSession } from './toLocal.js'
import {
  ArchiveError,
  isZipFile,
  openArchive,
  readEntry,
  skipEntry,
  type ArchiveEntry,
} from './zipReader.js'

/** 从原件字节补充图片 MIME；无法识别时为空字符串，图片身份仍由归档的 is_image 决定。 */
const imageType = (bytes: Uint8Array): string => {
  const startsWith = (...prefix: number[]) => prefix.every((byte, index) => bytes[index] === byte)
  const header = new TextDecoder('ascii').decode(bytes.subarray(0, 12))
  if (startsWith(0xff, 0xd8, 0xff)) {
    return 'image/jpeg'
  }
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return 'image/png'
  }
  if (header.startsWith('GIF87a') || header.startsWith('GIF89a')) {
    return 'image/gif'
  }
  if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') {
    return 'image/webp'
  }
  if (startsWith(0x42, 0x4d)) {
    return 'image/bmp'
  }
  if (startsWith(0x49, 0x49, 0x2a, 0) || startsWith(0x4d, 0x4d, 0, 0x2a)) {
    return 'image/tiff'
  }
  if (header.slice(4, 8) === 'ftyp' && ['avif', 'avis'].includes(header.slice(8, 12))) {
    return 'image/avif'
  }
  return ''
}

const readJson = async (entry: ArchiveEntry): Promise<unknown> => {
  const text = await (await readEntry(entry)).text()
  try {
    return JSON.parse(text)
  } catch {
    return fail('backupInvalidJson')
  }
}

/** 只重排目录中的引用；实际仍逐条解压，允许索引、图片或 manifest 位于任意物理位置。 */
const entryPriority = (path: string) =>
  path === MANIFEST_PATH
    ? 0
    : path === USER_PATH
      ? 1
      : parseSessionPath(path) !== null
        ? 2
        : path === INDEX_PATH
          ? 3
          : 4

/** 官网 ZIP 有一层外目录，本应用的 ZIP 则直接在根目录写入文件。 */
const openHistoryArchive = async (file: File) => {
  const archive = await openArchive(file)
  let prefix = ''
  if (!archive.paths.includes(MANIFEST_PATH)) {
    const manifests = archive.paths.filter(
      (path) => path.endsWith(`/${MANIFEST_PATH}`) && path.indexOf('/') === path.lastIndexOf('/')
    )
    if (manifests.length !== 1) {
      fail('backupUnrecognized')
    }
    prefix = manifests[0].slice(0, -MANIFEST_PATH.length)
    if (archive.paths.some((path) => !path.startsWith(prefix))) {
      fail('backupIncomplete')
    }
  }
  return {
    prefix,
    totalBytes: archive.totalBytes,
    entries: archive.readEntries((path) => entryPriority(path.slice(prefix.length))),
  }
}

/**
 * 检查 ZIP 格式、按名称定位 manifest 并校验格式版本。
 * 校验失败时保留正在生成的回答和现有暂存数据。
 */
export const checkArchiveFormat = async (file: File): Promise<void> => {
  if (!(await isZipFile(file))) {
    fail('backupUnrecognized')
  }
  try {
    const { prefix, entries } = await openHistoryArchive(file)
    for await (const entry of entries) {
      if (entry.path !== prefix + MANIFEST_PATH) {
        fail('backupUnrecognized')
      }
      checkManifest(await readJson(entry))
      return
    }
  } catch (error) {
    throw error instanceof ArchiveError ? new BackupError('backupIncomplete') : error
  }
  fail('backupUnrecognized')
}

/**
 * 流式导入：manifest → user（不导入）→ 全部会话 JSON → index → 全部图片。
 * 通过中央目录按需重排读取，不要求 ZIP 的物理条目顺序。
 * 会话读完立即暂存，只保留图片路径映射；图片全部读完后逐会话回填 MIME，不改变图片身份。
 * 写入导入暂存存储；调用方负责先清空暂存，成功后替换正式数据，失败时清理暂存。
 */
export const importArchive = async (
  file: File,
  onProgress?: (bytesRead: number, totalBytes: number) => void
): Promise<void> => {
  if (!(await isZipFile(file))) {
    fail('backupUnrecognized')
  }
  const imported = new Set<string>()
  const images = new Map<string, string>()
  /** 已保存的原件：文件 ID → MIME。同一图片出现在多个会话目录时只保存一次。 */
  const stored = new Map<string, string>()
  let manifest = false
  let index: ReturnType<typeof readSessionIndex> | undefined
  let bytesRead = 0
  let totalBytes = 0

  const trackProgress = (entry: ArchiveEntry): ArchiveEntry => ({
    ...entry,
    stream: (async function* () {
      for await (const chunk of entry.stream) {
        bytesRead += chunk.byteLength
        onProgress?.(bytesRead, totalBytes)
        yield chunk
      }
    })(),
  })

  const saveImage = async (entry: ArchiveEntry, id: string) => {
    if (stored.has(id)) {
      await skipEntry(entry)
      return
    }
    const data = await readEntry(entry)
    const type = imageType(new Uint8Array(await data.slice(0, 16).arrayBuffer()))
    await db.saveStagingFiles([{ id, blob: new Blob([data], { type }) }])
    stored.set(id, type)
  }

  try {
    const { prefix, entries, totalBytes: archiveBytes } = await openHistoryArchive(file)
    totalBytes = archiveBytes
    onProgress?.(bytesRead, totalBytes)
    for await (const entry of entries) {
      const trackedEntry = trackProgress(entry)
      const path = entry.path.slice(prefix.length)
      const sessionId = parseSessionPath(path)
      if (!manifest) {
        if (path !== MANIFEST_PATH) {
          fail('backupUnrecognized')
        }
        checkManifest(await readJson(trackedEntry))
        manifest = true
      } else if (path === USER_PATH && !index && imported.size === 0) {
        // 账号信息（已脱敏）不导入；文件可能缺失。
        await skipEntry(trackedEntry)
      } else if (sessionId !== null && !index) {
        const local = toLocalSession(readSessionFile(await readJson(trackedEntry)), prefix)
        if (local.session.id !== sessionId || imported.has(sessionId)) {
          fail('backupIncomplete')
        }
        imported.add(sessionId)
        for (const [imagePath, id] of local.images) {
          images.set(imagePath, id)
        }
        await db.addStagingSession(local.session)
      } else if (path === INDEX_PATH && !index) {
        index = readSessionIndex(await readJson(trackedEntry))
      } else if (imported.has(/^chat_sessions\/([^/]+)_files\//.exec(path)?.[1] ?? '')) {
        // 没有被引用的条目不保存，引用了但缺失的图片只展示文件名。
        const id = images.get(path)
        await (id === undefined ? skipEntry(trackedEntry) : saveImage(trackedEntry, id))
      } else {
        fail('backupIncomplete')
      }
    }
  } catch (error) {
    throw error instanceof ArchiveError ? new BackupError('backupIncomplete') : error
  }
  if (!manifest) {
    fail('backupUnrecognized')
  }
  // index 只列出成功写出的会话，与会话文件一一对应。
  const listed = new Set(index?.map((entry) => entry.id))
  if (
    !index ||
    listed.size !== index.length ||
    listed.size !== imported.size ||
    [...imported].some((id) => !listed.has(id))
  ) {
    fail('backupIncomplete')
  }
  await db.updateStagingFileTypes(stored)
}
