import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import {
  DEFAULT_SESSION_GROUP_ID,
  toSessionSummary,
  type ContextSummaryRecord,
  type StoredDraft,
  type Session,
  type SessionGroup,
  type SessionSummary,
  draftStorageId,
} from './types.js'
import { getVisibleMessages } from './branches.js'
import { getContextRounds } from './reply.js'
import { contextSourceHash } from './contextFingerprint.js'
import type { StagingCommitOptions } from './db.js'
import {
  buildMessageSearchRecords,
  SEARCH_INDEX_MARKER_ID,
  type MessageSearchRecord,
} from './messageSearch.js'

/** Web/H5 IndexedDB storage adapter. */
/** IndexedDB 存储结构版本；新增或调整存储、索引时递增。 */
const DB_VERSION = 16

/** 文件原件按附件的本地 id 存储，所有引用同一 id 的消息共用一份；用于缩略图、打开查看，以及没有 serverId 时补传。 */
export type StoredFile = {
  id: string
  blob: Blob
}

/** 文件引用留在摘要中，删除会话时通过索引判断原件是否仍被引用。 */
type StoredSessionSummary = SessionSummary & { fileIds: string[] }

interface ChatDB extends DBSchema {
  /** 当前使用的会话，界面读写都在这里 */
  sessions: { key: string; value: Session }
  sessionGroups: { key: string; value: SessionGroup }
  sessionSummaries: {
    key: string
    value: StoredSessionSummary
    indexes: { fileIds: string }
  }
  /** 当前使用的文件原件 */
  files: { key: string; value: StoredFile }
  /**
   * 历史导入的暂存：导入过程中会话与原件只写入这两个存储，`sessions` / `files` 保持不变；
   * 全部校验通过后在一个事务中替换正式数据并清空暂存，失败时只清空暂存。
   */
  sessionsStaging: { key: string; value: Session }
  filesStaging: { key: string; value: StoredFile }
  contextSummaries: {
    key: string
    value: ContextSummaryRecord
    indexes: { sessionId: string; status: string }
  }
  drafts: { key: string; value: StoredDraft }
  recovery: { key: string; value: { id: string; value: string } }
  messageSearch: { key: string; value: MessageSearchRecord; indexes: { sessionId: string } }
}

let dbPromise: Promise<IDBPDatabase<ChatDB>> | null = null

const storedSummary = (session: Session): StoredSessionSummary => ({
  ...toSessionSummary(session),
  fileIds: [
    ...new Set(
      session.messages.flatMap((message) =>
        message.role === 'user' ? message.files.map((file) => file.id) : []
      )
    ),
  ],
})

const abortTransaction = (tx: { abort(): void }) => {
  try {
    tx.abort()
  } catch {
    // 事务已因请求失败中止。
  }
}

// 每个操作拿到连接后立即创建事务；IndexedDB 按创建顺序执行范围重叠的事务，读取总能看到之前发起的写入。
const getDB = () =>
  (dbPromise ??= openDB<ChatDB>('chat-demo', DB_VERSION, {
    upgrade(db, _oldVersion, _newVersion, tx) {
      // 初始化当前格式需要的存储与索引，不迁移旧消息。
      for (const name of [
        'sessions',
        'sessionGroups',
        'files',
        'sessionsStaging',
        'filesStaging',
        'drafts',
        'recovery',
        'messageSearch',
      ] as const) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' })
        }
      }
      const messageSearch = db.objectStoreNames.contains('messageSearch')
        ? tx.objectStore('messageSearch')
        : db.createObjectStore('messageSearch', { keyPath: 'id' })
      if (!messageSearch.indexNames.contains('sessionId')) {
        messageSearch.createIndex('sessionId', 'sessionId')
      }
      const summaries = db.objectStoreNames.contains('sessionSummaries')
        ? tx.objectStore('sessionSummaries')
        : db.createObjectStore('sessionSummaries', { keyPath: 'id' })
      if (!summaries.indexNames.contains('fileIds')) {
        summaries.createIndex('fileIds', 'fileIds', { multiEntry: true })
      }
      const contextSummaries = db.objectStoreNames.contains('contextSummaries')
        ? tx.objectStore('contextSummaries')
        : db.createObjectStore('contextSummaries', { keyPath: 'id' })
      if (!contextSummaries.indexNames.contains('sessionId')) {
        contextSummaries.createIndex('sessionId', 'sessionId')
      }
      if (!contextSummaries.indexNames.contains('status')) {
        contextSummaries.createIndex('status', 'status')
      }
    },
  }).catch((error: unknown) => {
    // 打开失败后允许界面重试，避免一直复用已拒绝的 Promise。
    dbPromise = null
    throw error
  }))

export const loadSessionSummaries = async (): Promise<SessionSummary[]> =>
  (await (await getDB()).getAll('sessionSummaries')).map(toSessionSummary)

export const loadSessionGroups = async (): Promise<SessionGroup[]> =>
  (await (await getDB()).getAll('sessionGroups')).sort((a, b) => a.createdAt - b.createdAt)

export const saveSessionGroup = async (group: SessionGroup): Promise<void> => {
  await (await getDB()).put('sessionGroups', group)
}

/** 列表字段更新：未打开的会话只写摘要；打开的会话由 store 负责同步完整对象。 */
export const updateSessionSummary = async (
  id: string,
  changes: Pick<SessionSummary, 'pinned' | 'groupId'>
): Promise<void> => {
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const sessions = tx.objectStore('sessions')
        const session = await sessions.get(id)
        if (session) {
          await sessions.put({ ...session, ...changes })
        }
        const summaries = tx.objectStore('sessionSummaries')
        const summary = await summaries.get(id)
        if (summary) {
          await summaries.put({ ...summary, ...changes })
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/** 删除自定义分组时，组内会话回到内置默认分组，会话内容不变。 */
export const deleteSessionGroup = async (groupId: string): Promise<void> => {
  if (groupId === DEFAULT_SESSION_GROUP_ID) {
    return
  }
  const tx = (await getDB()).transaction(
    ['sessions', 'sessionSummaries', 'sessionGroups'],
    'readwrite'
  )
  await Promise.all([
    (async () => {
      try {
        const sessions = tx.objectStore('sessions')
        for (let cursor = await sessions.openCursor(); cursor; cursor = await cursor.continue()) {
          const session = cursor.value
          if (session.groupId === groupId) {
            session.groupId = DEFAULT_SESSION_GROUP_ID
            await cursor.update(session)
          }
        }
        const summaries = tx.objectStore('sessionSummaries')
        for (let cursor = await summaries.openCursor(); cursor; cursor = await cursor.continue()) {
          const summary = cursor.value
          if (summary.groupId === groupId) {
            await cursor.update({ ...summary, groupId: DEFAULT_SESSION_GROUP_ID })
          }
        }
        await tx.objectStore('sessionGroups').delete(groupId)
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

export const loadSession = async (id: string): Promise<Session | undefined> =>
  (await getDB()).get('sessions', id)

export const searchMessages = async (query: string): Promise<MessageSearchRecord[]> => {
  const normalized = query.toLowerCase()
  const matches: MessageSearchRecord[] = []
  const store = (await getDB()).transaction('messageSearch').store
  for (let cursor = await store.openCursor(); cursor; cursor = await cursor.continue()) {
    if (cursor.value.searchText.includes(normalized)) {
      matches.push(cursor.value)
    }
  }
  return matches
}

export const getSearchIndexedSessionIds = async () =>
  [...new Set(
    (await (await getDB()).getAll('messageSearch'))
      .filter((record) => record.messageId === SEARCH_INDEX_MARKER_ID)
      .map((record) => record.sessionId)
  )]

export const indexSessionSearch = async (session: Session) => {
  const tx = (await getDB()).transaction('messageSearch', 'readwrite')
  try {
    const store = tx.store
    for (
      let cursor = await store.index('sessionId').openCursor(session.id);
      cursor;
      cursor = await cursor.continue()
    ) {
      await cursor.delete()
    }
    for (const record of buildMessageSearchRecords(session)) {
      await store.put(record)
    }
    await tx.done
  } catch (error) {
    abortTransaction(tx)
    throw error
  }
}

export const saveSession = async (session: Session, files: StoredFile[] = []): Promise<void> => {
  const summary = storedSummary(session)
  const tx = (await getDB()).transaction(
    ['sessions', 'sessionSummaries', 'files', 'messageSearch'],
    'readwrite'
  )
  await Promise.all([
    (async () => {
      try {
        for (const file of files) {
          await tx.objectStore('files').put(file)
        }
        await tx.objectStore('sessions').put(session)
        await tx.objectStore('sessionSummaries').put(summary)
        const search = tx.objectStore('messageSearch')
        for (
          let cursor = await search.index('sessionId').openCursor(session.id);
          cursor;
          cursor = await cursor.continue()
        ) {
          await cursor.delete()
        }
        for (const record of buildMessageSearchRecords(session)) {
          await search.put(record)
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/** 未打开的会话也可重命名，只读取该会话，原子更新详情和列表。 */
export const renameSession = async (id: string, title: string): Promise<void> => {
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const sessions = tx.objectStore('sessions')
        const session = await sessions.get(id)
        if (session) {
          session.title = title
          await sessions.put(session)
          await tx.objectStore('sessionSummaries').put(storedSummary(session))
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/** 删除会话，仅清理已无会话引用的本地原件；远端文件不删。 */
export const deleteSession = async (sessionId: string): Promise<void> => {
  const tx = (await getDB()).transaction(
    ['sessions', 'sessionSummaries', 'files', 'contextSummaries', 'drafts', 'messageSearch'],
    'readwrite'
  )
  await Promise.all([
    (async () => {
      try {
        const summaries = tx.objectStore('sessionSummaries')
        const summary = await summaries.get(sessionId)
        await tx.objectStore('sessions').delete(sessionId)
        await summaries.delete(sessionId)
        await tx.objectStore('drafts').delete(draftStorageId(sessionId))
        const messageSearch = tx.objectStore('messageSearch')
        for (
          let cursor = await messageSearch.index('sessionId').openCursor(sessionId);
          cursor;
          cursor = await cursor.continue()
        ) {
          await cursor.delete()
        }
        const contextSummaries = tx.objectStore('contextSummaries')
        for (
          let cursor = await contextSummaries.index('sessionId').openCursor(sessionId);
          cursor;
          cursor = await cursor.continue()
        ) {
          await cursor.delete()
        }
        for (const id of summary?.fileIds ?? []) {
          if ((await summaries.index('fileIds').count(id)) === 0) {
            await tx.objectStore('files').delete(id)
          }
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

const putFiles = async (store: 'files' | 'filesStaging', files: StoredFile[]) => {
  const tx = (await getDB()).transaction(store, 'readwrite')
  await Promise.all([...files.map((file) => tx.store.put(file)), tx.done])
}

export const saveFiles = (files: StoredFile[]): Promise<void> => putFiles('files', files)

export const loadFile = async (id: string): Promise<Blob | undefined> =>
  (await (await getDB()).get('files', id))?.blob

export const loadDrafts = async (): Promise<StoredDraft[]> =>
  (await getDB()).getAll('drafts')

export const saveDraft = async (draft: StoredDraft): Promise<void> => {
  await (await getDB()).put('drafts', draft)
}

export const deleteDraft = async (sessionId: string | null): Promise<void> => {
  await (await getDB()).delete('drafts', draftStorageId(sessionId))
}

export const deleteAllDrafts = async (): Promise<void> => {
  await (await getDB()).clear('drafts')
}

export const loadContextSummaries = async (sessionId: string): Promise<ContextSummaryRecord[]> =>
  (await getDB()).getAllFromIndex('contextSummaries', 'sessionId', sessionId)

/** 删除本会话中不再需要的 checkpoint，只保留 `keepIds`。 */
export const pruneContextSummaries = async (sessionId: string, keepIds: string[]) => {
  const tx = (await getDB()).transaction('contextSummaries', 'readwrite')
  const store = tx.objectStore('contextSummaries')
  const keep = new Set(keepIds)
  for (let cursor = await store.index('sessionId').openCursor(sessionId); cursor; ) {
    if (!keep.has(cursor.value.id)) {
      await cursor.delete()
    }
    cursor = await cursor.continue()
  }
  await tx.done
}

export const saveContextSummary = async (summary: ContextSummaryRecord): Promise<void> => {
  await (await getDB()).put('contextSummaries', summary)
}

export const saveContextSummaryIfCurrent = async (summary: ContextSummaryRecord) => {
  const tx = (await getDB()).transaction(['sessions', 'contextSummaries'], 'readwrite')
  let saved = false
  await Promise.all([
    (async () => {
      const session = await tx.objectStore('sessions').get(summary.sessionId)
      if (!session) {
        return
      }
      const messages = getContextRounds(getVisibleMessages(session)).flat()
      const matches =
        summary.sourceMessageIds.length <= messages.length &&
        summary.sourceMessageIds.every((id, index) => messages[index]?.id === id) &&
        contextSourceHash(messages.slice(0, summary.sourceMessageIds.length)) === summary.sourceHash
      if (matches) {
        await tx.objectStore('contextSummaries').put(summary)
        saved = true
      }
    })(),
    tx.done,
  ])
  return saved
}

export const deleteContextSummaryIfSource = async (
  id: string,
  sourceHash: string
): Promise<void> => {
  const tx = (await getDB()).transaction('contextSummaries', 'readwrite')
  const store = tx.objectStore('contextSummaries')
  const current = await store.get(id)
  if (current?.sourceHash === sourceHash) {
    await store.delete(id)
  }
  await tx.done
}

/** 清空导入暂存：开始导入前清除上次中断（如关闭页面）遗留的数据，导入失败后清除本次写入。 */
export const clearStaging = async (): Promise<void> => {
  const tx = (await getDB()).transaction(['sessionsStaging', 'filesStaging'], 'readwrite')
  await Promise.all([
    tx.objectStore('sessionsStaging').clear(),
    tx.objectStore('filesStaging').clear(),
    tx.done,
  ])
}

export const addStagingSession = async (session: Session): Promise<void> => {
  await (await getDB()).add('sessionsStaging', session)
}

export const saveStagingFiles = (files: StoredFile[]): Promise<void> =>
  putFiles('filesStaging', files)

/** 图片位于会话 JSON 之后；全部读完后回填具体 MIME，保留归档给出的 isImage 标识。 */
export const updateStagingFileTypes = async (types: ReadonlyMap<string, string>): Promise<void> => {
  const tx = (await getDB()).transaction('sessionsStaging', 'readwrite')
  await Promise.all([
    (async () => {
      for (let cursor = await tx.store.openCursor(); cursor; cursor = await cursor.continue()) {
        const session = cursor.value
        let changed = false
        for (const message of session.messages) {
          if (message.role !== 'user') {
            continue
          }
          for (const file of message.files) {
            const type = types.get(file.id) ?? ''
            if (file.mimeType !== type) {
              file.mimeType = type
              changed = true
            }
          }
        }
        if (changed) {
          await cursor.update(session)
        }
      }
    })(),
    tx.done,
  ])
}

/**
 * 导入完成后用暂存替换正式数据：同一事务中替换会话、摘要和原件，并清空暂存。
 * 逐条游标复制，同一时间只读取一条记录；事务失败时整体回滚，正式数据不变。
 */
export const commitStaging = async (options?: StagingCommitOptions): Promise<SessionSummary[]> => {
  const summaries: SessionSummary[] = []
  const tx = (await getDB()).transaction(
    [
      'sessions',
      'sessionSummaries',
      'files',
      'sessionsStaging',
      'filesStaging',
      'contextSummaries',
      'drafts',
      'sessionGroups',
      'recovery',
      'messageSearch',
    ],
    'readwrite'
  )
  const move = async (from: 'sessionsStaging' | 'filesStaging', to: 'sessions' | 'files') => {
    try {
      const target = tx.objectStore(to)
      await target.clear()
      if (to === 'sessions') {
        await tx.objectStore('sessionSummaries').clear()
        await tx.objectStore('contextSummaries').clear()
        await tx.objectStore('drafts').clear()
        await tx.objectStore('messageSearch').clear()
      }
      for (
        let cursor = await tx.objectStore(from).openCursor();
        cursor;
        cursor = await cursor.continue()
      ) {
        await target.put(cursor.value)
        if (to === 'sessions') {
          const summary = storedSummary(cursor.value as Session)
          await tx.objectStore('sessionSummaries').put(summary)
          for (const record of buildMessageSearchRecords(cursor.value as Session)) {
            await tx.objectStore('messageSearch').put(record)
          }
          summaries.push(toSessionSummary(summary))
        }
      }
      await tx.objectStore(from).clear()
    } catch (error) {
      // 同步抛出的错误不会让事务自动回滚，需显式中止，避免只提交清空和部分移入。
      abortTransaction(tx)
      throw error
    }
  }
  const finish = async () => {
    try {
      if (options?.groups) {
        await tx.objectStore('sessionGroups').clear()
        for (const group of options.groups) {
          await tx.objectStore('sessionGroups').put(group)
        }
      }
      if (options?.completeAppRestore) {
        await tx.objectStore('recovery').delete('app-backup')
      }
    } catch (error) {
      abortTransaction(tx)
      throw error
    }
  }
  await Promise.all([move('sessionsStaging', 'sessions'), move('filesStaging', 'files'), finish(), tx.done])
  // 直接返回本次提交的列表，调用方无需在替换成功后再发起可能失败的读取。
  return summaries
}

export const loadRecoveryJournal = async () =>
  (await (await getDB()).get('recovery', 'app-backup'))?.value

export const saveRecoveryJournal = async (value: string | null) => {
  const database = await getDB()
  if (value === null) {
    await database.delete('recovery', 'app-backup')
  } else {
    await database.put('recovery', { id: 'app-backup', value })
  }
}

/** 本地存储失败不打断对话，只在控制台留痕 */
export const reportStorageError = (action: string) => (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error(`[storage] ${action} failed`, error)
}
