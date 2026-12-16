import clsx from 'clsx'
import { memo, useCallback, useEffect, useRef } from 'react'
import {
  IconGlobeLanguageOutline14,
  IconPaperclipOutline16,
  IconSendOutline16,
  IconStopFill16,
  IconThinkOutline14,
  IconChevronDownOutline14,
} from '../base/icons.js'
import { setThinking, setThinkingEffort, useSettings } from '../../services/settings.js'
import { useIsMobile } from '../../app/viewport.js'
import {
  sendMessage,
  setSessionSearch,
  stopReply,
  useChatStore,
} from '../../services/chat/store.js'
import {
  addDraftFiles,
  clearDraft,
  EMPTY_DRAFT,
  getDefaultSearchRequested,
  getDraft,
  keepCurrentDraft,
  prepareDraftMessage,
  reloadDraftFromStorage,
  removeDraftAttachment,
  retryDraftAttachment,
  setDraftEditing,
  setDraftText,
  useDrafts,
} from '../../services/chat/drafts.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import { IconButton } from '../base/IconButton.js'
import { Tooltip } from '../base/Tooltip.js'
import { ensureApiKey } from '../settings/settingsDialogState.js'
import { DragMask, useFileDrop } from './DragMask.js'
import { showToast } from '../base/toastState.js'
import {
  ACCEPT,
  ACCEPT_DEEPSEEK,
  ACCEPT_DEEPSEEK_IMAGE,
  ACCEPT_IMAGE,
  isImageFile,
  useUploads,
} from '../../services/attachments.js'
import { isDeepSeekImageExtension } from '../../services/uploadExts.js'
import { useProviders } from '../../services/providers/store.js'
import { getModelProvider, getSelectedModel } from '../../services/providers/store.js'
import { Menu, type MenuOption } from '../base/Menu.js'
import { getAvailableSearchExecution } from '../../services/search/config.js'
import { ModelPicker } from './ModelPicker.js'
import {
  getActiveThinkingEffort,
  getModelControls,
} from '../../services/providers/modelControls.js'
import { DraftAttachments } from './DraftAttachments.js'
import { useVoiceInput } from './useVoiceInput.js'
import { VoiceButton } from './VoiceButton.js'
import { Spectrum } from './Spectrum.js'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import styles from './ChatInput.module.css'

/** 输入框：自适应高度的文本框 + 文件 + 深度思考与智能搜索开关 + 语音输入 + 发送 / 停止 */
export const ChatInput = memo(function ChatInput({ sessionId }: { sessionId: string | null }) {
  // 切换目标时释放录音、转写和 DOM 状态；文字与附件由草稿服务保留。
  return <Input key={sessionId === null ? 'new' : `session:${sessionId}`} sessionId={sessionId} />
})

const Input = ({ sessionId }: { sessionId: string | null }) => {
  const t = useTranslate()
  const draft = useDrafts((state) => state.drafts.get(sessionId) ?? EMPTY_DRAFT)
  const { text, attachments } = draft
  const sessionSearchRequested = useChatStore((state) =>
    sessionId === null ? false : (state.sessionCache[sessionId]?.searchRequested ?? false)
  )
  const draftExists = useDrafts((state) => state.drafts.has(sessionId))
  const draftRestored = useDrafts((state) => state.restoredDrafts.has(sessionId))
  const draftExternallyUpdated = useDrafts((state) => state.externalUpdates.has(sessionId))
  const draftPersistenceStatus = useDrafts(
    (state) => state.persistenceStatus.get(sessionId) ?? (state.storageError ? 'error' : 'idle')
  )
  const defaultSearchRequested = getDefaultSearchRequested()
  const searchRequested =
    sessionId === null
      ? draftExists
        ? draft.searchRequested
        : defaultSearchRequested
      : sessionSearchRequested
  const setText = (value: string) => setDraftText(sessionId, value)
  const draftReady = useUploads((state) => prepareDraftMessage(draft, state.tasks) !== null)
  const streaming = useChatStore(
    (state) => sessionId !== null && Object.hasOwn(state.streaming, sessionId)
  )
  const thinkingPreference = useSettings((state) => state.thinking)
  const thinkingEffort = useSettings((state) => state.thinkingEffort)
  const showModelPicker = useSettings((state) => state.showModelPicker)
  const importingHistory = useChatStore((state) => state.importingHistory)
  const isMobile = useIsMobile()
  const searchEnabled = useSettings((state) => state.search)
  const searchProviderMode = useSettings((state) => state.searchProviderMode)
  const models = useProviders((state) => state.models)
  const providers = useProviders((state) => state.providers)
  const providersReady = useProviders((state) => state.ready)
  const providerError = useProviders((state) => state.initError)
  const selectedModelId = useProviders((state) => state.selectedModelId)
  const speechProviderReady = useProviders((state) =>
    state.providers.some(
      (provider) => provider.id === 'deepseek-official' && provider.apiKey.trim()
    )
  )
  const deepSeekKeyReady = speechProviderReady
  const selectedModel = models.find(
    (model) =>
      model.id === selectedModelId &&
      providers.some((provider) => provider.id === model.providerId && provider.enabled)
  )
  const selectedProvider = providers.find((provider) => provider.id === selectedModel?.providerId)
  const deepSeekOfficial = selectedProvider?.protocol === 'deepseek-anthropic'
  const {
    thinkingSupported,
    thinkingPreset,
    thinkingAlwaysOn,
    thinkingCanToggle,
    effortOptions,
    nativeSearchSupported,
    toolCallingSupported,
    attachmentSupported,
    documentSupported,
    visionSupported,
  } = getModelControls(selectedModel, selectedProvider)
  const thinking = thinkingAlwaysOn || (thinkingCanToggle ? thinkingPreference : thinkingSupported)
  const searchExecution = getAvailableSearchExecution(
    { search: searchEnabled, searchProviderMode },
    nativeSearchSupported,
    toolCallingSupported
  )
  const nativeSearchAvailable = searchExecution === 'native'
  const deepSeekSearchReady = searchProviderMode !== 'deepseek' || deepSeekKeyReady
  const searchAvailable = searchExecution !== 'none' && deepSeekSearchReady
  const activeEffort = getActiveThinkingEffort(
    effortOptions,
    thinkingEffort,
    thinkingPreset === 'kimi-preserved' ? 'max' : undefined
  )
  const fileInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const modelReady = providersReady && !providerError && Boolean(selectedModel && selectedProvider)
  const connectionReady =
    modelReady && Boolean(selectedProvider?.apiKey.trim() && selectedProvider.baseUrl.trim())
  const isImageSupported = (file: File) =>
    visionSupported && (!deepSeekOfficial || isDeepSeekImageExtension(file.name))
  const hasUnsupportedImages = attachments.some(
    (attachment) => attachment.isImage && !isImageSupported(attachment.file)
  )
  const hasUnsupportedDocuments = attachments.some(
    (attachment) => !attachment.isImage && !documentSupported
  )
  const attachmentsAllowed =
    attachments.length === 0 || (attachmentSupported && !hasUnsupportedDocuments)
  const fileAccept = documentSupported
    ? deepSeekOfficial
      ? ACCEPT_DEEPSEEK
      : ACCEPT
    : deepSeekOfficial
      ? ACCEPT_DEEPSEEK_IMAGE
      : ACCEPT_IMAGE
  const thinkingOptions: MenuOption[] = [
    ...(thinkingCanToggle
      ? [
          {
            key: 'off',
            label: t('composerThinkingOff'),
            tag: 'off',
            description: t('thinkingEffort_offDescription'),
            icon: <IconThinkOutline14 />,
            checked: !thinking,
            onSelect: () => setThinking(false),
          },
        ]
      : []),
    ...effortOptions.map((effort) => ({
      key: effort,
      label: t(`thinkingEffort_${effort}` as TranslationKey),
      tag: effort,
      description: t(`thinkingEffort_${effort}Description` as TranslationKey),
      icon: <IconThinkOutline14 />,
      checked: thinking && activeEffort === effort,
      onSelect: () => {
        setThinkingEffort(effort)
        if (thinkingCanToggle) {
          setThinking(true)
        }
      },
    })),
  ]

  const acceptFiles = (files: File[]) => {
    if (
      files.length === 0 ||
      !attachmentSupported ||
      useChatStore.getState().importingHistory ||
      !ensureApiKey()
    ) {
      return
    }
    const supportedFiles = files.filter((file) =>
      isImageFile(file) ? isImageSupported(file) : documentSupported
    )
    const hasRejectedImages = files.some((file) => isImageFile(file) && !isImageSupported(file))
    const hasUnsupportedImageFormat = files.some(
      (file) => isImageFile(file) && visionSupported && !isImageSupported(file)
    )
    const hasRejectedDocuments = files.some((file) => !isImageFile(file) && !documentSupported)
    if (hasRejectedImages) {
      showToast({
        key: hasUnsupportedImageFormat ? 'uploadUnsupportedImageFormat' : 'visionUnsupported',
      })
    }
    if (hasRejectedDocuments) {
      showToast({ key: 'documentUnsupported' })
    }
    if (supportedFiles.length === 0) {
      return
    }
    const selectedModel = getSelectedModel()
    const selectedProvider = selectedModel ? getModelProvider(selectedModel) : undefined
    const error = addDraftFiles(
      sessionId,
      supportedFiles,
      selectedProvider?.apiKey ?? '',
      'local-image'
    )
    if (error) {
      showToast(error)
    }
  }
  const normalizeClipboardFiles = (files: File[]) =>
    files.map((file) => {
      if (!file.type.startsWith('image/') || file.name.includes('.')) {
        return file
      }
      const subtype = file.type.slice('image/'.length).toLowerCase()
      const extension = subtype === 'jpeg' ? 'jpg' : subtype === 'svg+xml' ? 'svg' : subtype
      return new File([file], `pasted-image.${extension || 'png'}`, {
        type: file.type,
        lastModified: file.lastModified,
      })
    })
  const retryFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory && ensureApiKey()) {
        const attachment = getDraft(sessionId).attachments.find((item) => item.id === id)
        const imageSupported =
          attachment !== undefined &&
          attachment.isImage &&
          visionSupported &&
          (!deepSeekOfficial || isDeepSeekImageExtension(attachment.file.name))
        if (attachment && (attachment.isImage ? !imageSupported : !documentSupported)) {
          showToast({
            key: attachment.isImage
              ? visionSupported
                ? 'uploadUnsupportedImageFormat'
                : 'visionUnsupported'
              : 'documentUnsupported',
          })
          return
        }
        const selectedModel = getSelectedModel()
        const selectedProvider = selectedModel ? getModelProvider(selectedModel) : undefined
        retryDraftAttachment(sessionId, id, selectedProvider?.apiKey ?? '', 'local-image')
      }
    },
    [sessionId, visionSupported, documentSupported, deepSeekOfficial]
  )
  const removeFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory) {
        removeDraftAttachment(sessionId, id)
      }
    },
    [sessionId]
  )
  const dragging = useFileDrop(acceptFiles)

  /** 转写结果插入到光标处，并把光标移到插入内容之后 */
  const voice = useVoiceInput((transcript) => {
    const textarea = textareaRef.current
    const current = getDraft(sessionId).text
    const start = textarea?.selectionStart ?? current.length
    const end = textarea?.selectionEnd ?? current.length
    setText(current.slice(0, start) + transcript + current.slice(end))
    requestAnimationFrame(() => {
      textarea?.focus({ preventScroll: true })
      textarea?.setSelectionRange(start + transcript.length, start + transcript.length)
    })
  })

  // 欢迎页导入后会话 ID 不变，不能依赖卸载取消语音；订阅开始事件也覆盖快速完成的导入。
  const cancelVoice = voice.cancel
  useEffect(
    () =>
      useChatStore.subscribe((state, previous) => {
        if (state.importingHistory && !previous.importingHistory) {
          cancelVoice()
        }
      }),
    [cancelVoice]
  )

  // 移动端录音时用频谱替代输入框内容
  const recording = voice.status === 'recording'

  // 排队、上传中或上传失败的附件都留在输入框，全部上传成功后才能发送
  const canSend =
    connectionReady &&
    attachmentsAllowed &&
    !hasUnsupportedImages &&
    !draftExternallyUpdated &&
    !importingHistory &&
    !streaming &&
    voice.status === 'idle' &&
    draftReady

  const send = () => {
    if (hasUnsupportedImages) {
      showToast({ key: 'visionUnsupported' })
      return
    }
    if (
      !connectionReady ||
      draftExternallyUpdated ||
      !attachmentsAllowed ||
      hasUnsupportedImages ||
      useChatStore.getState().importingHistory ||
      voice.status !== 'idle' ||
      !prepareDraftMessage(getDraft(sessionId), useUploads.getState().tasks)
    ) {
      return
    }
    // 文本与上传完成态由提交动作读取最新快照，不使用上一次渲染的草稿。
    if (!ensureApiKey() || !sendMessage(sessionId)) {
      return
    }
    stopReadAloud()
    if (isMobile) {
      textareaRef.current?.blur()
    } else {
      textareaRef.current?.focus()
    }
  }

  return (
    <div
      className={clsx(styles.wrapper, sessionId === null ? styles.home : styles.session)}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          textareaRef.current?.focus({ preventScroll: true })
        }
      }}
    >
      <DraftAttachments
        items={attachments}
        onRetry={retryFile}
        onRemove={removeFile}
        disabled={draftExternallyUpdated}
      />
      <div className={styles.textareaWrapper}>
        <textarea
          ref={textareaRef}
          className={clsx(styles.textarea, recording && isMobile && styles.textareaHidden)}
          placeholder={t(
            connectionReady
              ? 'chatInputPlaceholderChat'
              : modelReady
                ? 'composerConnectionRequired'
                : 'composerDraftPlaceholder'
          )}
          rows={2}
          // 移动端不自动聚焦，避免一打开就弹出键盘
          autoFocus={!isMobile}
          disabled={importingHistory || draftExternallyUpdated}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onFocus={() => setDraftEditing(sessionId, true)}
          onBlur={() => setDraftEditing(sessionId, false)}
          onMouseDown={(event) => {
            // 首次点击时手动聚焦，避免 Safari 把整个页面滚到输入框位置。
            if (isMobile && event.button === 0 && document.activeElement !== event.currentTarget) {
              event.preventDefault()
              event.currentTarget.focus({ preventScroll: true })
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              send()
            }
          }}
          onPaste={(event) => {
            const clipboardFiles = Array.from(event.clipboardData.files)
            const files =
              clipboardFiles.length > 0
                ? clipboardFiles
                : Array.from(event.clipboardData.items)
                    .filter((item) => item.kind === 'file')
                    .map((item) => item.getAsFile())
                    .filter((file): file is File => file !== null)
            if (files.length > 0) {
              event.preventDefault()
              acceptFiles(normalizeClipboardFiles(files))
            }
          }}
        />
        {recording && isMobile ? <Spectrum getAnalyser={voice.getAnalyser} /> : null}
        <div className={styles.mirror} aria-hidden>
          {`${text}\n`}
        </div>
      </div>
      {draftRestored || draftPersistenceStatus !== 'idle' || draftExternallyUpdated ? (
        <div
          className={styles.draftStatus}
          role={draftExternallyUpdated || draftPersistenceStatus === 'error' || draftPersistenceStatus === 'attachment-error' ? 'alert' : 'status'}
          aria-live="polite"
        >
          {draftExternallyUpdated ? (
            <>
              <span>{t('draftUpdatedInAnotherPage')}</span>
              <button type="button" onClick={() => void reloadDraftFromStorage(sessionId)}>
                {t('draftReloadLatest')}
              </button>
              <button type="button" onClick={() => keepCurrentDraft(sessionId)}>
                {t('draftKeepThisPage')}
              </button>
            </>
          ) : null}
          {draftRestored ? <span>{t('draftRestored')}</span> : null}
          {draftPersistenceStatus !== 'idle' ? (
            <span>
              {t(
                draftPersistenceStatus === 'saving'
                  ? 'draftSaving'
                  : draftPersistenceStatus === 'saved'
                    ? 'draftSaved'
                    : draftPersistenceStatus === 'attachment-error'
                      ? 'draftAttachmentsNotSaved'
                      : 'draftSaveFailed'
              )}
            </span>
          ) : null}
          {!draftExternallyUpdated && (text || attachments.length > 0) ? (
            <button type="button" onClick={() => clearDraft(sessionId)}>
              {t('draftClear')}
            </button>
          ) : null}
        </div>
      ) : null}
      <div className={styles.functionRow}>
        <div className={styles.toggles}>
          {showModelPicker ? <ModelPicker className={styles.modelPicker} /> : null}
          {thinkingSupported ? (
            <div
              className={clsx(styles.thinkingControl, thinking && styles.thinkingControlSelected)}
            >
              <Tooltip
                content={t(
                  thinkingCanToggle
                    ? 'deactivatedThinkTooltip'
                    : thinkingAlwaysOn
                      ? 'thinkingAlwaysOn'
                      : 'thinkingProviderDefault'
                )}
              >
                <button
                  type="button"
                  className={styles.thinkingToggle}
                  aria-label={t('thinkingSwitch')}
                  aria-pressed={thinking}
                  disabled={!thinkingCanToggle || importingHistory || !modelReady}
                  onClick={() => setThinking(!thinking)}
                >
                  <IconThinkOutline14 />
                  <span className={styles.toggleLabel}>{t('thinkingSwitch')}</span>
                </button>
              </Tooltip>
              {effortOptions.length ? (
                <Menu options={thinkingOptions} arrow>
                  {({ open, toggle }) => (
                    <button
                      type="button"
                      className={styles.thinkingMenuTrigger}
                      aria-label={t('thinkingEffortLabel')}
                      aria-haspopup="menu"
                      aria-expanded={open}
                      disabled={importingHistory || !modelReady}
                      onClick={toggle}
                    >
                      {thinking && effortOptions.length ? (
                        <span className={styles.toggleLabel}>
                          {t(`thinkingEffort_${activeEffort}` as TranslationKey)}
                        </span>
                      ) : null}
                      <IconChevronDownOutline14 />
                    </button>
                  )}
                </Menu>
              ) : null}
            </div>
          ) : null}
          {selectedModel ? (
            <Tooltip
              content={t(
                searchAvailable
                  ? nativeSearchAvailable
                    ? 'composerSearchNative'
                    : searchProviderMode === 'exa'
                      ? 'composerSearchExa'
                      : searchProviderMode === 'bing'
                        ? 'composerSearchBing'
                        : searchProviderMode === 'firecrawl'
                          ? 'composerSearchFirecrawl'
                          : 'composerSearchExternal'
                  : !searchEnabled || searchProviderMode === 'off'
                    ? 'composerSearchClosed'
                    : deepSeekOfficial && !deepSeekKeyReady
                      ? 'composerSearchDeepSeekKeyMissing'
                      : 'composerSearchDeepSeekOnly'
              )}
            >
              <button
                type="button"
                className={clsx(
                  styles.toggle,
                  searchAvailable && searchRequested && styles.selected
                )}
                aria-label={t('composerWebSearch')}
                aria-pressed={searchAvailable && searchRequested}
                disabled={!searchAvailable || importingHistory || !modelReady || draftExternallyUpdated}
                onClick={() => setSessionSearch(sessionId, !searchRequested)}
              >
                <IconGlobeLanguageOutline14 />
                <span className={styles.toggleLabel}>{t('composerWebSearch')}</span>
              </button>
            </Tooltip>
          ) : null}
        </div>
        <div className={styles.right}>
          {speechProviderReady ? (
            <VoiceButton
              status={voice.status}
              disabled={!voice.available || (voice.status === 'idle' && importingHistory)}
              seconds={voice.seconds}
              onClick={() => {
                if (voice.status !== 'idle' || !useChatStore.getState().importingHistory) {
                  void voice.toggle()
                }
              }}
            />
          ) : null}
          {attachmentSupported ? (
            <>
              <IconButton
                size="m"
                tone="primary"
                icon={<IconPaperclipOutline16 />}
                tooltip={t(documentSupported ? 'uploadFile' : 'uploadImage')}
                disabled={importingHistory}
                onClick={() => ensureApiKey() && fileInputRef.current?.click()}
              />
              <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                accept={fileAccept}
                onChange={(event) => {
                  acceptFiles(Array.from(event.target.files ?? []))
                  event.target.value = ''
                }}
              />
            </>
          ) : null}
          {streaming && sessionId ? (
            <button
              type="button"
              className={styles.sendButton}
              aria-label={t('chatInputStopButtonTooltip')}
              onClick={() => {
                stopReadAloud()
                stopReply(sessionId)
              }}
            >
              <IconStopFill16 />
            </button>
          ) : (
            <button
              type="button"
              className={clsx(styles.sendButton, !canSend && styles.disabled)}
              aria-label={t('send')}
              aria-disabled={!canSend}
              disabled={!canSend}
              onClick={send}
            >
              <IconSendOutline16 />
            </button>
          )}
        </div>
      </div>
      {dragging ? <DragMask /> : null}
    </div>
  )
}
