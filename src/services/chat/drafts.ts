import { create } from 'zustand'
import type { TranslationMessage } from '../../i18n/index.js'
import { createId } from '../../utils/id.js'
import { useSettings } from '../settings.js'
import { isSearchModeUsable } from '../search/config.js'
import * as db from './db.js'
import { draftStorageId, type StoredDraft } from './types.js'
import {
  cancelUpload,
  isImageFile,
  markLocalAttachmentReady,
  resolveMimeType,
  uploadAttachment,
  validateFiles,
  type UploadTask,
} from '../attachments.js'
import type { FileAttachment } from './types.js'

export type DraftAttachment = {
  /** 本地标识，也是 IndexedDB 原件与上传任务的 key */
  id: string
  file: File
  isImage: boolean
  previewUrl: string | null
}

type Draft = {
  text: string
  attachments: DraftAttachment[]
  /** 新对话首条消息的搜索偏好；已有会话的偏好保存在 Session 中。 */
  searchRequested: boolean
}

export type DraftPersistenceStatus = 'idle' | 'saving' | 'saved' | 'error' | 'attachment-error'

type DraftState = {
  drafts: Map<string | null, Draft>
  persistenceStatus: Map<string | null, DraftPersistenceStatus>
  restoredDrafts: Set<string | null>
  externalUpdates: Set<string | null>
  hydrated: boolean
  storageError: boolean
}

export const EMPTY_DRAFT: Draft = { text: '', attachments: [], searchRequested: false }

/**
 * 新对话默认打开联网搜索：全局开关开启，且 DeepSeek 模式下已配置官方 Key；
 * 外置搜索服务（Exa/Bing 等）不依赖 DeepSeek Key。
 */
export const getDefaultSearchRequested = () => {
  const settings = useSettings.getState()
  if (
    !settings.search ||
    !isSearchModeUsable(settings.searchProviderMode, settings.deepSeekKeyReady)
  ) {
    return false
  }
  return true
}

export const createEmptyDraft = (): Draft => ({
  text: '',
  attachments: [],
  searchRequested: getDefaultSearchRequested(),
})

/** 草稿与会话详情分离；null 是新对话的草稿。 */
export const useDrafts = create<DraftState>(() => ({
  drafts: new Map(),
  persistenceStatus: new Map(),
  restoredDrafts: new Set(),
  externalUpdates: new Set(),
  hydrated: false,
  storageError: false,
}))

export const getDraft = (sessionId: string | null): Draft =>
  useDrafts.getState().drafts.get(sessionId) ?? createEmptyDraft()

const persistenceTimers = new Map<string | null, ReturnType<typeof setTimeout>>()
const saveRevisions = new Map<string | null, number>()
const pendingWrites = new Map<string | null, Promise<void>>()
const editingSessions = new Set<string | null>()
const pendingSyncMessages = new Map<string | null, DraftSyncMessage>()
let draftHydration: Promise<void> | null = null
let draftSyncChannel: BroadcastChannel | null = null

type DraftSyncMessage = {
  type: 'saved' | 'deleted'
  sessionId: string | null
}

const broadcastDraftSync = (message: DraftSyncMessage) => {
  draftSyncChannel?.postMessage(message)
}

const setPersistenceStatus = (sessionId: string | null, status: DraftPersistenceStatus) =>
  useDrafts.setState((state) => {
    const persistenceStatus = new Map(state.persistenceStatus)
    persistenceStatus.set(sessionId, status)
    return { persistenceStatus, storageError: status === 'error' }
  })

const toStoredDraft = (sessionId: string | null, draft: Draft): StoredDraft => ({
  id: draftStorageId(sessionId),
  sessionId,
  text: draft.text,
  searchRequested: draft.searchRequested,
  updatedAt: Date.now(),
  attachments: draft.attachments.map((attachment) => ({
    id: attachment.id,
    name: attachment.file.name,
    size: attachment.file.size,
    type: attachment.file.type,
    isImage: attachment.isImage,
    lastModified: attachment.file.lastModified,
    blob: attachment.file,
  })),
})

const persistDraft = async (
  sessionId: string | null,
  draft: Draft,
  revision: number
) => {
  const stored = toStoredDraft(sessionId, draft)
  setPersistenceStatus(sessionId, 'saving')
  try {
    await db.saveDraft(stored)
    broadcastDraftSync({ type: 'saved', sessionId })
    if (saveRevisions.get(sessionId) === revision) {
      setPersistenceStatus(sessionId, 'saved')
      useDrafts.setState({ storageError: false })
    }
  } catch (error) {
    if (stored.attachments.length > 0) {
      try {
        await db.saveDraft({ ...stored, attachments: [] })
        broadcastDraftSync({ type: 'saved', sessionId })
        if (saveRevisions.get(sessionId) === revision) {
          setPersistenceStatus(sessionId, 'attachment-error')
        }
        return
      } catch {
        // Preserve the original storage error below when even the text-only draft cannot be saved.
      }
    }
    if (saveRevisions.get(sessionId) === revision) {
      setPersistenceStatus(sessionId, 'error')
    }
    db.reportStorageError('save local draft')(error)
  }
}

const beginPersistDraft = (sessionId: string | null, draft: Draft, revision: number) => {
  const pending = persistDraft(sessionId, draft, revision)
  pendingWrites.set(sessionId, pending)
  void pending.then(() => {
    if (pendingWrites.get(sessionId) === pending) {
      pendingWrites.delete(sessionId)
    }
    if (
      useDrafts.getState().externalUpdates.has(sessionId) &&
      useDrafts.getState().persistenceStatus.get(sessionId) === 'saving'
    ) {
      setPersistenceStatus(sessionId, 'idle')
    }
  })
  return pending
}

const scheduleDraftSave = (sessionId: string | null, draft: Draft) => {
  const previous = persistenceTimers.get(sessionId)
  if (previous) {
    clearTimeout(previous)
  }
  const revision = (saveRevisions.get(sessionId) ?? 0) + 1
  saveRevisions.set(sessionId, revision)
  setPersistenceStatus(sessionId, 'saving')
  persistenceTimers.set(
    sessionId,
    setTimeout(() => {
      persistenceTimers.delete(sessionId)
      if (!useDrafts.getState().externalUpdates.has(sessionId)) {
        void beginPersistDraft(sessionId, draft, revision)
      }
    }, 500)
  )
}

const cancelPendingSave = (sessionId: string | null) => {
  const timer = persistenceTimers.get(sessionId)
  if (timer) {
    clearTimeout(timer)
    persistenceTimers.delete(sessionId)
  }
  saveRevisions.set(sessionId, (saveRevisions.get(sessionId) ?? 0) + 1)
}

const deleteStoredDraft = (sessionId: string | null) => {
  cancelPendingSave(sessionId)
  const revision = saveRevisions.get(sessionId)
  const pending = pendingWrites.get(sessionId) ?? Promise.resolve()
  void pending
    .catch(() => {})
    .then(() => db.deleteDraft(sessionId))
    .then(() => {
      if (saveRevisions.get(sessionId) === revision) {
        setPersistenceStatus(sessionId, 'idle')
      }
      broadcastDraftSync({ type: 'deleted', sessionId })
    })
    .catch((error: unknown) => {
      setPersistenceStatus(sessionId, 'error')
      db.reportStorageError('delete local draft')(error)
    })
}

const restoreStoredDraft = (record: StoredDraft) => {
  const restoredImages: string[] = []
  const attachments = record.attachments.map((attachment): DraftAttachment => {
    const file = new File([attachment.blob], attachment.name, {
      type: attachment.type,
      lastModified: attachment.lastModified,
    })
    if (attachment.isImage) {
      restoredImages.push(attachment.id)
    }
    return {
      id: attachment.id,
      file,
      isImage: attachment.isImage,
      previewUrl: attachment.isImage ? URL.createObjectURL(file) : null,
    }
  })
  return {
    draft: { text: record.text, attachments, searchRequested: record.searchRequested },
    restoredImages,
  }
}

export const initializeDrafts = (): Promise<void> => {
  ensureDraftSync()
  if (draftHydration) {
    return draftHydration
  }
  draftHydration = (async () => {
    try {
      const records = await db.loadDrafts()
      const drafts = new Map<string | null, Draft>()
      const restoredDrafts = new Set<string | null>()
      const persistenceStatus = new Map<string | null, DraftPersistenceStatus>()
      const restoredImages: string[] = []
      for (const record of records) {
        const { draft, restoredImages: images } = restoreStoredDraft(record)
        restoredImages.push(...images)
        drafts.set(record.sessionId, draft)
        persistenceStatus.set(record.sessionId, 'saved')
        if (record.text || draft.attachments.length > 0) {
          restoredDrafts.add(record.sessionId)
        }
      }
      useDrafts.setState({
        drafts,
        restoredDrafts,
        persistenceStatus,
        externalUpdates: new Set(),
        hydrated: true,
      })
      restoredImages.forEach(markLocalAttachmentReady)
      for (const message of pendingSyncMessages.values()) {
        processDraftSyncMessage(message)
      }
      pendingSyncMessages.clear()
    } catch (error) {
      useDrafts.setState({ hydrated: true, storageError: true })
      db.reportStorageError('load local drafts')(error)
      for (const message of pendingSyncMessages.values()) {
        processDraftSyncMessage(message)
      }
      pendingSyncMessages.clear()
    }
  })().finally(() => {
    draftHydration = null
  })
  return draftHydration
}

export const flushDraftPersistence = async () => {
  const pending = [...persistenceTimers.keys()]
  for (const sessionId of pending) {
    const timer = persistenceTimers.get(sessionId)
    if (timer) {
      clearTimeout(timer)
      persistenceTimers.delete(sessionId)
    }
    const draft = useDrafts.getState().drafts.get(sessionId)
    if (draft) {
      const revision = saveRevisions.get(sessionId) ?? 0
      if (!useDrafts.getState().externalUpdates.has(sessionId)) {
        await beginPersistDraft(sessionId, draft, revision)
      }
    }
  }
}

export const bindDraftPersistence = () => {
  const flush = () => {
    void flushDraftPersistence()
  }
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      flush()
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('pagehide', flush)
  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('pagehide', flush)
  }
}

const updateDraft = (sessionId: string | null, update: (draft: Draft) => Draft) => {
  if (useDrafts.getState().externalUpdates.has(sessionId)) {
    return
  }
  let retained: Draft | undefined
  useDrafts.setState((state) => {
    const draft = update(state.drafts.get(sessionId) ?? createEmptyDraft())
    const drafts = new Map(state.drafts)
    const restoredDrafts = new Set(state.restoredDrafts)
    if (
      draft.text ||
      draft.attachments.length > 0 ||
      draft.searchRequested ||
      state.drafts.has(sessionId)
    ) {
      drafts.set(sessionId, draft)
      retained = draft
    } else {
      drafts.delete(sessionId)
      restoredDrafts.delete(sessionId)
    }
    return { drafts, restoredDrafts }
  })
  if (retained) {
    scheduleDraftSave(sessionId, retained)
  } else {
    deleteStoredDraft(sessionId)
  }
}

export const setDraftText = (sessionId: string | null, text: string) =>
  updateDraft(sessionId, (draft) => ({ ...draft, text }))

export const setDraftSearch = (sessionId: string | null, searchRequested: boolean) => {
  if (useDrafts.getState().externalUpdates.has(sessionId)) {
    return
  }
  useDrafts.setState((state) => {
    const existing = state.drafts.get(sessionId)
    const draft = { ...(existing ?? createEmptyDraft()), searchRequested }
    const drafts = new Map(state.drafts)
    drafts.set(sessionId, draft)
    return { drafts }
  })
  const draft = useDrafts.getState().drafts.get(sessionId)
  if (draft) {
    scheduleDraftSave(sessionId, draft)
  }
}

const upload = (attachment: DraftAttachment, apiKey: string) => {
  // 上传任务负责记录错误，输入框的附件卡片展示失败及重试入口。
  void uploadAttachment(
    apiKey,
    attachment.id,
    attachment.file,
    attachment.file.name,
    attachment.isImage,
    useSettings.getState().documentParseMode
  ).catch(() => {})
}

/** 整批校验通过后才创建预览和开始上传。 */
export const addDraftFiles = (
  sessionId: string | null,
  files: File[],
  apiKey: string,
  uploadMode: 'remote' | 'local-image' = 'remote'
): TranslationMessage | null => {
  if (files.length === 0 || useDrafts.getState().externalUpdates.has(sessionId)) {
    return null
  }
  const error = validateFiles(files, getDraft(sessionId).attachments)
  if (error) {
    return error
  }
  const added = files.map((file): DraftAttachment => {
    const image = isImageFile(file)
    return {
      id: createId(),
      file,
      isImage: image,
      previewUrl: image ? URL.createObjectURL(file) : null,
    }
  })
  updateDraft(sessionId, (draft) => ({ ...draft, attachments: [...draft.attachments, ...added] }))
  added.forEach((attachment) => {
    if (uploadMode === 'local-image' && attachment.isImage) {
      markLocalAttachmentReady(attachment.id)
    } else {
      upload(attachment, apiKey)
    }
  })
  return null
}

export const retryDraftAttachment = (
  sessionId: string | null,
  attachmentId: string,
  apiKey: string,
  uploadMode: 'remote' | 'local-image' = 'remote'
) => {
  if (useDrafts.getState().externalUpdates.has(sessionId)) {
    return
  }
  const attachment = getDraft(sessionId).attachments.find((item) => item.id === attachmentId)
  if (attachment) {
    if (uploadMode === 'local-image' && attachment.isImage) {
      markLocalAttachmentReady(attachment.id)
    } else {
      upload(attachment, apiKey)
    }
  }
}

/** 发送按钮和实际提交共用规则：有内容，且全部附件已上传成功。 */
export const prepareDraftMessage = (draft: Draft, tasks: Record<string, UploadTask>) => {
  const text = draft.text.trim()
  if (!text && draft.attachments.length === 0) {
    return null
  }
  const files: (FileAttachment & { serverId: string; blob: Blob })[] = []
  for (const attachment of draft.attachments) {
    const task = tasks[attachment.id]
    if (task?.status !== 'done' || !task.serverId) {
      return null
    }
    files.push({
      id: attachment.id,
      serverId: task.serverId,
      name: attachment.file.name,
      size: attachment.file.size,
      isImage: attachment.isImage,
      mimeType: resolveMimeType(attachment.file),
      blob: attachment.file,
    })
  }
  return { text, files }
}

const releaseAttachment = (attachment: DraftAttachment, cancel: boolean) => {
  if (cancel) {
    cancelUpload(attachment.id)
  }
  if (attachment.previewUrl) {
    URL.revokeObjectURL(attachment.previewUrl)
  }
}

const markExternalDraftUpdate = (sessionId: string | null) => {
  if (persistenceTimers.has(sessionId)) {
    cancelPendingSave(sessionId)
  }
  useDrafts.setState((state) => {
    const externalUpdates = new Set(state.externalUpdates)
    externalUpdates.add(sessionId)
    const persistenceStatus = new Map(state.persistenceStatus)
    if (persistenceStatus.get(sessionId) === 'saving' && !pendingWrites.has(sessionId)) {
      persistenceStatus.set(sessionId, 'idle')
    }
    return { externalUpdates, persistenceStatus }
  })
}

const onDraftSyncMessage = (message: DraftSyncMessage) => {
  if (
    !message ||
    (message.type !== 'saved' && message.type !== 'deleted') ||
    (message.sessionId !== null && typeof message.sessionId !== 'string')
  ) {
    return
  }
  const state = useDrafts.getState()
  if (!state.hydrated) {
    pendingSyncMessages.set(message.sessionId, message)
    return
  }
  processDraftSyncMessage(message)
}

const processDraftSyncMessage = (message: DraftSyncMessage) => {
  const state = useDrafts.getState()
  const status = state.persistenceStatus.get(message.sessionId)
  if (
    persistenceTimers.has(message.sessionId) ||
    pendingWrites.has(message.sessionId) ||
    editingSessions.has(message.sessionId) ||
    state.drafts.has(message.sessionId) ||
    status === 'saving' ||
    status === 'error' ||
    status === 'attachment-error'
  ) {
    markExternalDraftUpdate(message.sessionId)
    return
  }
  void reloadDraftFromStorage(message.sessionId)
}

const ensureDraftSync = () => {
  if (draftSyncChannel || typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return
  }
  try {
    draftSyncChannel = new BroadcastChannel('chat-demo-drafts')
    draftSyncChannel.onmessage = (event: MessageEvent<DraftSyncMessage>) => {
      onDraftSyncMessage(event.data)
    }
  } catch {
    draftSyncChannel = null
  }
}

export const setDraftEditing = (sessionId: string | null, editing: boolean) => {
  if (editing) {
    editingSessions.add(sessionId)
  } else {
    editingSessions.delete(sessionId)
  }
}

export const reloadDraftFromStorage = async (sessionId: string | null) => {
  cancelPendingSave(sessionId)
  await (pendingWrites.get(sessionId) ?? Promise.resolve()).catch(() => {})
  try {
    const record = (await db.loadDrafts()).find((draft) => draft.sessionId === sessionId)
    const { drafts: currentDrafts } = useDrafts.getState()
    currentDrafts.get(sessionId)?.attachments.forEach((attachment) => releaseAttachment(attachment, true))
    useDrafts.setState((state) => {
      const drafts = new Map(state.drafts)
      const persistenceStatus = new Map(state.persistenceStatus)
      const restoredDrafts = new Set(state.restoredDrafts)
      const externalUpdates = new Set(state.externalUpdates)
      externalUpdates.delete(sessionId)
      if (!record) {
        drafts.delete(sessionId)
        persistenceStatus.delete(sessionId)
        restoredDrafts.delete(sessionId)
        return { drafts, persistenceStatus, restoredDrafts, externalUpdates }
      }
      const { draft, restoredImages } = restoreStoredDraft(record)
      drafts.set(sessionId, draft)
      persistenceStatus.set(sessionId, 'saved')
      if (record.text || draft.attachments.length > 0) {
        restoredDrafts.add(sessionId)
      } else {
        restoredDrafts.delete(sessionId)
      }
      restoredImages.forEach(markLocalAttachmentReady)
      return { drafts, persistenceStatus, restoredDrafts, externalUpdates }
    })
  } catch (error) {
    markExternalDraftUpdate(sessionId)
    db.reportStorageError('reload local draft')(error)
  }
}

export const keepCurrentDraft = (sessionId: string | null) => {
  useDrafts.setState((state) => {
    const externalUpdates = new Set(state.externalUpdates)
    externalUpdates.delete(sessionId)
    return { externalUpdates }
  })
  const draft = useDrafts.getState().drafts.get(sessionId)
  if (draft) {
    scheduleDraftSave(sessionId, draft)
  } else {
    deleteStoredDraft(sessionId)
  }
}

export const removeDraftAttachment = (sessionId: string | null, attachmentId: string) => {
  if (useDrafts.getState().externalUpdates.has(sessionId)) {
    return
  }
  const attachment = getDraft(sessionId).attachments.find((item) => item.id === attachmentId)
  if (!attachment) {
    return
  }
  releaseAttachment(attachment, true)
  updateDraft(sessionId, (draft) => ({
    ...draft,
    attachments: draft.attachments.filter((item) => item.id !== attachmentId),
  }))
}

/** 发送成功后原件与 serverId 已交给会话，释放预览但保留上传完成态。 */
export const clearSentDraft = (sessionId: string | null) => {
  getDraft(sessionId).attachments.forEach((attachment) => releaseAttachment(attachment, false))
  useDrafts.setState((state) => {
    const drafts = new Map(state.drafts)
    const persistenceStatus = new Map(state.persistenceStatus)
    const restoredDrafts = new Set(state.restoredDrafts)
    const externalUpdates = new Set(state.externalUpdates)
    drafts.delete(sessionId)
    persistenceStatus.delete(sessionId)
    restoredDrafts.delete(sessionId)
    externalUpdates.delete(sessionId)
    return { drafts, persistenceStatus, restoredDrafts, externalUpdates }
  })
  deleteStoredDraft(sessionId)
}

/** 删除会话或替换历史成功后，释放尚未发送的草稿及上传任务。 */
export const clearDraft = (sessionId: string | null) => {
  getDraft(sessionId).attachments.forEach((attachment) => releaseAttachment(attachment, true))
  useDrafts.setState((state) => {
    const drafts = new Map(state.drafts)
    const persistenceStatus = new Map(state.persistenceStatus)
    const restoredDrafts = new Set(state.restoredDrafts)
    const externalUpdates = new Set(state.externalUpdates)
    drafts.delete(sessionId)
    persistenceStatus.delete(sessionId)
    restoredDrafts.delete(sessionId)
    externalUpdates.delete(sessionId)
    return { drafts, persistenceStatus, restoredDrafts, externalUpdates }
  })
  deleteStoredDraft(sessionId)
}

export const clearAllDrafts = () => {
  const state = useDrafts.getState()
  const changedSessionIds = new Set([
    ...state.drafts.keys(),
    ...persistenceTimers.keys(),
    ...pendingWrites.keys(),
  ])
  const writes = [...pendingWrites.values()]
  for (const sessionId of persistenceTimers.keys()) {
    cancelPendingSave(sessionId)
  }
  for (const draft of useDrafts.getState().drafts.values()) {
    draft.attachments.forEach((attachment) => releaseAttachment(attachment, true))
  }
  useDrafts.setState({
    drafts: new Map(),
    persistenceStatus: new Map(),
    restoredDrafts: new Set(),
    externalUpdates: new Set(),
  })
  void Promise.all(writes.map((write) => write.catch(() => {})))
    .then(() => db.deleteAllDrafts())
    .then(() => changedSessionIds.forEach((sessionId) => broadcastDraftSync({ type: 'deleted', sessionId })))
    .catch((error: unknown) => db.reportStorageError('delete all local drafts')(error))
}
