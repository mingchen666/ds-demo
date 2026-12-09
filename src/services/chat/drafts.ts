import { create } from 'zustand'
import type { TranslationMessage } from '../../i18n/index.js'
import { createId } from '../../utils/id.js'
import { useSettings } from '../settings.js'
import { isSearchModeUsable } from '../search/config.js'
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

/** 草稿只保存在本次页面的内存中，独立于会话详情缓存；null 是新对话的草稿。 */
export const useDrafts = create<{ drafts: Map<string | null, Draft> }>(() => ({
  drafts: new Map(),
}))

export const getDraft = (sessionId: string | null): Draft =>
  useDrafts.getState().drafts.get(sessionId) ?? createEmptyDraft()

const updateDraft = (sessionId: string | null, update: (draft: Draft) => Draft) =>
  useDrafts.setState((state) => {
    const draft = update(state.drafts.get(sessionId) ?? createEmptyDraft())
    const drafts = new Map(state.drafts)
    if (
      draft.text ||
      draft.attachments.length > 0 ||
      draft.searchRequested ||
      state.drafts.has(sessionId)
    ) {
      drafts.set(sessionId, draft)
    } else {
      drafts.delete(sessionId)
    }
    return { drafts }
  })

export const setDraftText = (sessionId: string | null, text: string) =>
  updateDraft(sessionId, (draft) => ({ ...draft, text }))

export const setDraftSearch = (sessionId: string | null, searchRequested: boolean) =>
  useDrafts.setState((state) => {
    const existing = state.drafts.get(sessionId)
    const draft = { ...(existing ?? createEmptyDraft()), searchRequested }
    const drafts = new Map(state.drafts)
    drafts.set(sessionId, draft)
    return { drafts }
  })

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
  if (files.length === 0) {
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

export const removeDraftAttachment = (sessionId: string | null, attachmentId: string) => {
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
    drafts.delete(sessionId)
    return { drafts }
  })
}

/** 删除会话或替换历史成功后，释放尚未发送的草稿及上传任务。 */
export const clearDraft = (sessionId: string | null) => {
  getDraft(sessionId).attachments.forEach((attachment) => releaseAttachment(attachment, true))
  useDrafts.setState((state) => {
    const drafts = new Map(state.drafts)
    drafts.delete(sessionId)
    return { drafts }
  })
}

export const clearAllDrafts = () => {
  for (const draft of useDrafts.getState().drafts.values()) {
    draft.attachments.forEach((attachment) => releaseAttachment(attachment, true))
  }
  useDrafts.setState({ drafts: new Map() })
}
