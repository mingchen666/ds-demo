import clsx from 'clsx'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import ContextIcon from '../../assets/icons/context.svg'
import MemoryIcon from '../../assets/icons/memory.svg'
import ModelIcon from '../../assets/icons/model.svg'
import {
  IconDataOutline16,
  IconDownloadOutline16,
  IconGlobeLanguageOutline14,
  IconInfoOutline16,
  IconPaletteOutline16,
  IconSettingsOutline16,
  IconUploadOutline14,
} from '../base/icons.js'
import {
  BackupError,
  clearHistory,
  exportHistory,
  importHistory,
  type HistoryImportProgress,
} from '../../services/chat/backup.js'
import { deliverHistoryArchive } from '../../services/chat/history/exportDelivery.js'
import {
  exportAppBackup,
  estimateAppBackupScope,
  inspectAppBackup,
  restoreAppBackup,
  type AppBackupPreview,
} from '../../services/chat/appBackup.js'
import { formatSize } from '../../services/attachments.js'
import { useChatStore } from '../../services/chat/store.js'
import { useProviders } from '../../services/providers/store.js'
import { regionCodes, getRegionName, provinces } from '../../services/location.js'
import {
  isChineseBrowser,
  setDocumentParseMode,
  setLocale,
  setLocation,
  setSearch,
  setSearchApiKey,
  setSearchMaxResults,
  setSearchProviderMode,
  setShowModelPicker,
  setTtsVoice,
  useSettings,
} from '../../services/settings.js'
import {
  isExternalSearchProvider,
  isSearchProviderWithKey,
  type SearchProviderMode,
} from '../../services/search/config.js'
import { useTranslate, type TranslationKey, type TranslationMessage } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { showToast } from '../base/toastState.js'
import { ProvidersPanel } from './ProvidersPanel.js'
import { ContextPanel } from './ContextPanel.js'
import { MemoryPanel } from './MemoryPanel.js'
import { PersonalizationPanel } from './PersonalizationPanel.js'
import { AboutPanel } from './AboutPanel.js'
import { ModelPicker } from '../chatInput/ModelPicker.js'
import { openHelp } from '../help/helpCenterState.js'
import { closeSettings, useSettingsDialog, type SettingsSection } from './settingsDialogState.js'
import styles from './Settings.module.css'

/**
 * 设置弹窗：分通用设置、个性化、模型、搜索和数据管理等页面。
 * 桌面端为居中弹窗、左侧导航；移动端为底部弹层、导航横排在内容上方
 */
export const SettingsDialog = () => {
  const open = useSettingsDialog((state) => state.open)
  return open ? <SettingsContent /> : null
}

const sections: { value: SettingsSection; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'general',
    label: 'settingDialogAsideGeneralOptionLabel',
    icon: <IconSettingsOutline16 />,
  },
  {
    value: 'providers',
    label: 'settingDialogAsideProvidersOptionLabel',
    icon: <ModelIcon />,
  },
  {
    value: 'context',
    label: 'settingDialogAsideContextOptionLabel',
    icon: <ContextIcon />,
  },
  {
    value: 'memory',
    label: 'settingDialogAsideMemoryOptionLabel',
    icon: <MemoryIcon className={styles.navMemoryIcon} />,
  },
  {
    value: 'search',
    label: 'settingDialogAsideSearchOptionLabel',
    icon: <IconGlobeLanguageOutline14 />,
  },
  {
    value: 'personalization',
    label: 'settingDialogAsidePersonalizationOptionLabel',
    icon: <IconPaletteOutline16 />,
  },
  { value: 'data', label: 'settingDialogAsideDataOptionLabel', icon: <IconDataOutline16 /> },

  { value: 'about', label: 'settingDialogAsideAboutOptionLabel', icon: <IconInfoOutline16 /> },
]

const SettingsContent = () => {
  const t = useTranslate()
  const showModelPicker = useSettings((state) => state.showModelPicker)
  const documentParseMode = useSettings((state) => state.documentParseMode)
  const tabsId = useId()
  // 打开时按调用方指定的分组选中，之后在弹窗内切换
  const [section, setSection] = useState(() => useSettingsDialog.getState().section)
  const requestedSection = useSettingsDialog((state) => state.section)
  // 弹窗已打开时，其他面板调用 openSettings 仍能切换分组（例如上下文页跳转模型设置）。
  useEffect(() => {
    setSection(requestedSection)
  }, [requestedSection])
  // 切换分组不丢失正在输入的 API Key 与导入状态
  const historyImport = useHistoryImport()
  const historyDelete = useHistoryDelete()
  const replacingHistory = useChatStore((state) => state.importingHistory)
  const historyBusy = historyImport.busy || historyDelete.busy || replacingHistory

  useEffect(() => {
    if (!historyImport.busy) {
      return
    }
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [historyImport.busy])

  return (
    <>
      <Modal
        title={t('settings')}
        closable
        className={styles.dialog}
        mainClassName={styles.dialogMain}
        bottomSheetOnMobile
        onClose={() => {
          if (!historyBusy) {
            closeSettings()
          }
        }}
      >
        <div role="tablist" aria-label={t('settings')} className={styles.navigation}>
          {sections.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              id={`${tabsId}-${item.value}`}
              aria-controls={`${tabsId}-panel`}
              aria-selected={section === item.value}
              tabIndex={section === item.value ? 0 : -1}
              className={clsx(styles.navItem, section === item.value && styles.navItemActive)}
              onClick={() => setSection(item.value)}
              onKeyDown={(event) => {
                const index = sections.indexOf(item)
                const next =
                  event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? sections.length - 1
                      : event.key === 'ArrowRight' || event.key === 'ArrowDown'
                        ? (index + 1) % sections.length
                        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                          ? (index + sections.length - 1) % sections.length
                          : null
                const nextSection = next === null ? undefined : sections[next]
                if (nextSection && next !== null) {
                  event.preventDefault()
                  setSection(nextSection.value)
                  const button = event.currentTarget.parentElement?.querySelectorAll('button')[next]
                  button?.focus({ preventScroll: true })
                  button?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                }
              }}
            >
              {item.icon}
              {t(item.label)}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id={`${tabsId}-panel`}
          aria-labelledby={`${tabsId}-${section}`}
          className={styles.content}
        >
          {section === 'general' ? (
            <>
              <SettingCell
                label={t('settingsCurrentModel')}
                status={null}
                action={
                  <ModelPicker
                    className={styles.currentModelPicker}
                    popupClassName={styles.currentModelPickerPopup}
                    side="bottom"
                    align="end"
                    maxHeight={320}
                  />
                }
              />
              <SettingCell
                label={t('settingsShowModelPicker')}
                description={t('settingsShowModelPickerDescription')}
                status={null}
                action={
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showModelPicker}
                    aria-label={t('settingsShowModelPicker')}
                    className={clsx(styles.switchButton, showModelPicker && styles.switchButtonOn)}
                    onClick={() => setShowModelPicker(!showModelPicker)}
                  >
                    <span className={styles.switchKnob} />
                  </button>
                }
              />
              <SettingCell
                label={t('settingsDocumentParseMode')}
                description={t('settingsDocumentParseModeDescription')}
                status={null}
                action={
                  <Select<'text' | 'rich'>
                    ariaLabel={t('settingsDocumentParseMode')}
                    value={documentParseMode}
                    options={[
                      { value: 'rich', label: t('documentParseModeRich') },
                      { value: 'text', label: t('documentParseModeText') },
                    ]}
                    onChange={setDocumentParseMode}
                  />
                }
              />
              <LocaleSetting />
              <TtsVoiceSetting />
              <LocationSetting />
            </>
          ) : section === 'personalization' ? (
            <PersonalizationPanel />
          ) : section === 'providers' ? (
            <ProvidersPanel />
          ) : section === 'search' ? (
            <WebSearchSetting />
          ) : section === 'context' ? (
            <ContextPanel />
          ) : section === 'memory' ? (
            <MemoryPanel />
          ) : section === 'about' ? (
            <AboutPanel />
          ) : (
            <>
              <ImportHistory historyImport={historyImport} disabled={historyBusy} />
              <ExportHistory disabled={historyBusy} />
              <AppBackupPanel disabled={historyBusy} />
              <SettingCell
                label={t('deleteAllSessions')}
                status={null}
                action={
                  <Button
                    variant="dangerOutlined"
                    size="m"
                    className={styles.cellButton}
                    disabled={historyBusy}
                    onClick={historyDelete.open}
                  >
                    {t('delete')}
                  </Button>
                }
              />
            </>
          )}
        </div>
      </Modal>
      {historyImport.file ? <ImportConfirm historyImport={historyImport} /> : null}
      {historyDelete.opened ? <DeleteAllConfirm historyDelete={historyDelete} /> : null}
    </>
  )
}

const WebSearchSetting = () => {
  const t = useTranslate()
  const search = useSettings((state) => state.search)
  const mode = useSettings((state) => state.searchProviderMode)
  const deepSeekKeyReady = useProviders((state) =>
    state.providers.some(
      (provider) => provider.id === 'deepseek-official' && provider.apiKey.trim()
    )
  )
  const apiKeys = useSettings((state) => state.searchApiKeys)
  const maxResults = useSettings((state) => state.searchMaxResults)
  const apiKeyId = useId()
  const maxResultsId = useId()

  return (
    <div className={styles.webSearchSettings}>
      <SettingCell
        label={t('settingsWebSearch')}
        description={t('settingsWebSearchDescription')}
        status={null}
        action={
          <button
            type="button"
            role="switch"
            aria-checked={search}
            aria-label={t('settingsWebSearchEnabled')}
            className={clsx(styles.switchButton, search && styles.switchButtonOn)}
            onClick={() => {
              setSearch(!search)
              if (!search && mode === 'deepseek' && !deepSeekKeyReady) {
                showToast(t('settingsWebSearchDeepSeekKeyMissing'))
              }
            }}
          >
            <span className={styles.switchKnob} />
          </button>
        }
      />
      <SettingCell
        label={t('settingsWebSearchMode')}
        description={
          mode === 'deepseek'
            ? t('settingsWebSearchDeepSeekHint')
            : mode === 'bing'
              ? t('settingsWebSearchBingHint')
              : mode !== 'off'
                ? t('settingsWebReadHint')
                : undefined
        }
        status={null}
        action={
          <Select<SearchProviderMode>
            ariaLabel={t('settingsWebSearchMode')}
            value={mode}
            options={[
              { value: 'deepseek', label: t('settingsWebSearchModeDeepSeek') },
              { value: 'exa', label: t('settingsWebSearchModeExa') },
              { value: 'bing', label: t('settingsWebSearchModeBing') },
              { value: 'anysearch', label: t('settingsWebSearchModeAnySearch') },
              { value: 'firecrawl', label: t('settingsWebSearchModeFirecrawl') },
              { value: 'off', label: t('settingsWebSearchModeOff') },
            ]}
            onChange={setSearchProviderMode}
          />
        }
      />
      {mode === 'deepseek' && !deepSeekKeyReady ? (
        <div className={styles.error}>{t('settingsWebSearchDeepSeekKeyMissing')}</div>
      ) : null}
      {isExternalSearchProvider(mode) ? (
        <details className={styles.webSearchAdvanced}>
          <summary>{t('settingsWebSearchAdvanced')}</summary>
          <div className={styles.webSearchAdvancedFields}>
            {isSearchProviderWithKey(mode) ? (
              <label htmlFor={apiKeyId}>
                {t('settingsWebSearchApiKey')}
                <input
                  id={apiKeyId}
                  className={styles.providerInput}
                  type="password"
                  autoComplete="off"
                  value={apiKeys[mode]}
                  onChange={(event) => setSearchApiKey(mode, event.target.value)}
                />
              </label>
            ) : null}
            <label htmlFor={maxResultsId}>
              {t('settingsWebSearchMaxResults')}
              <input
                id={maxResultsId}
                className={styles.providerInput}
                type="number"
                inputMode="numeric"
                min={5}
                max={10}
                value={maxResults}
                onChange={(event) => {
                  if (event.target.value !== '') {
                    setSearchMaxResults(Number(event.target.value))
                  }
                }}
              />
              <span className={styles.webSearchHint}>{t('settingsWebSearchResultsHint')}</span>
            </label>
            {mode !== 'bing' ? (
              <div className={styles.webSearchHint}>
                {t(
                  mode === 'exa'
                    ? 'settingsWebSearchExaHint'
                    : mode === 'anysearch'
                      ? 'settingsWebSearchAnySearchHint'
                      : 'settingsWebSearchAnonymousHint'
                )}
              </div>
            ) : null}
          </div>
        </details>
      ) : null}
    </div>
  )
}

/** 删除确认保留在设置之上；失败可重试，成功只关闭确认弹窗。 */
const DeleteAllConfirm = ({
  historyDelete,
}: {
  historyDelete: ReturnType<typeof useHistoryDelete>
}) => {
  const t = useTranslate()
  return (
    <Modal
      title={t('deleteAllSessionsModalTitle')}
      className={styles.deleteConfirm}
      onClose={historyDelete.cancel}
      footer={
        <div className={styles.deleteActions} aria-busy={historyDelete.busy}>
          <Button
            variant="outlined"
            autoFocus
            disabled={historyDelete.busy}
            onClick={historyDelete.cancel}
          >
            {t('cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={historyDelete.busy}
            onClick={() => void historyDelete.confirm()}
          >
            {t(historyDelete.busy ? 'historyDeleting' : 'deleteAllSessions')}
          </Button>
        </div>
      }
    >
      {t('deleteAllSessionsModalDescription')}
    </Modal>
  )
}

const useHistoryDelete = () => {
  const [opened, setOpened] = useState(false)
  const [busy, setBusy] = useState(false)
  const deleting = useRef(false)

  const confirm = async () => {
    if (deleting.current) {
      return
    }
    deleting.current = true
    setBusy(true)
    try {
      await clearHistory()
      setOpened(false)
      showToast({ key: 'historyDeleted' })
    } catch {
      showToast({ key: 'historyDeleteFailed', type: 'error' })
    } finally {
      deleting.current = false
      setBusy(false)
    }
  }

  return {
    opened,
    busy,
    open: () => setOpened(true),
    cancel: () => {
      if (!deleting.current) {
        setOpened(false)
      }
    },
    confirm,
  }
}

const LocationSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const location = useSettings((state) => state.location)
  const province =
    location?.region === 'CN'
      ? provinces.find((item) => item.code === location.province)
      : undefined

  return (
    <SettingCell
      label={t('settingsLocation')}
      status={null}
      className={styles.locationCell}
      action={
        <div className={styles.locationSelectors}>
          {isChineseBrowser() ? (
            <>
              <Select
                ariaLabel={t('settingsLocationProvince')}
                className={styles.provinceSelect}
                value={province?.code ?? ''}
                placeholder={t('settingsLocationProvince')}
                options={provinces.map((item) => ({ value: item.code, label: item.name }))}
                onChange={(value) => {
                  if (value !== province?.code) {
                    setLocation({ region: 'CN', province: value })
                  }
                }}
              />
              <Select
                ariaLabel={t('settingsLocationCity')}
                className={styles.citySelect}
                value={province ? (location?.city ?? '') : ''}
                disabled={!province?.cities.length}
                placeholder={t('settingsLocationCity')}
                options={
                  province?.cities.map((item) => ({ value: item.code, label: item.name })) ?? []
                }
                onChange={(value) => {
                  if (province) {
                    setLocation({ region: 'CN', province: province.code, city: value })
                  }
                }}
              />
            </>
          ) : (
            <Select
              ariaLabel={t('settingsLocationRegion')}
              className={styles.regionSelect}
              value={location?.region ?? ''}
              placeholder={t('settingsLocationRegion')}
              options={regionCodes
                .map((code) => ({ value: code, label: getRegionName(code, locale) }))
                .sort((a, b) => a.label.localeCompare(b.label, locale))}
              onChange={(value) => setLocation({ region: value })}
            />
          )}
        </div>
      }
    />
  )
}

const LocaleSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  return (
    <SettingCell
      label={t('settingsLocalePreference')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsLocalePreference')}
          value={locale}
          options={[
            { value: 'zh-CN', label: t('settingsLocaleZhCN'), lang: 'zh-CN' },
            { value: 'en-US', label: t('settingsLocaleEnUS'), lang: 'en' },
          ]}
          onChange={setLocale}
        />
      }
    />
  )
}

/** 朗读音色：stella（海星，女声）/ tide（暗潮，男声） */
const TtsVoiceSetting = () => {
  const t = useTranslate()
  const ttsVoice = useSettings((state) => state.ttsVoice)
  return (
    <SettingCell
      label={t('settingsTtsVoice')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsTtsVoice')}
          value={ttsVoice}
          options={[
            { value: 'stella', label: t('settingsTtsVoiceStella') },
            { value: 'tide', label: t('settingsTtsVoiceTide') },
          ]}
          onChange={setTtsVoice}
        />
      }
    />
  )
}

/** 覆盖导入的二次确认，叠在设置弹窗上 */
const ImportConfirm = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  const importing = historyImport.busy
  const progress = historyImport.progress
  const readingArchive = progress?.stage === 'reading' && progress.totalBytes > 0
  const progressPercent = readingArchive
    ? Math.min(100, Math.floor((progress.bytesRead / progress.totalBytes) * 100))
    : 0
  return (
    <Modal
      title={t(importing ? 'historyImportProgressTitle' : 'historyImportConfirmTitle')}
      className={styles.importConfirm}
      bottomSheetOnMobile
      onClose={historyImport.cancel}
      footer={importing ? null : (
        <>
          <Button variant="outlined" size="m" autoFocus onClick={historyImport.cancel}>
            {t('cancel')}
          </Button>
          <Button variant="dangerOutlined" size="m" onClick={() => void historyImport.confirm()}>
            {t('historyImportConfirm')}
          </Button>
        </>
      )}
    >
      {importing && progress ? (
        <div className={styles.importProgress}>
          <div className={styles.importProgressStatus}>
            <span className={styles.importProgressSpinner} aria-hidden="true" />
            <p role="status" aria-live="polite">
              {t(
                progress.stage === 'preparing'
                  ? 'historyImporting'
                  : (`historyImportProgress_${progress.stage}` as TranslationKey)
              )}
            </p>
          </div>
          <div className={styles.importProgressMeter} aria-live="off">
            {readingArchive ? (
              <>
                <progress
                  value={progress.bytesRead}
                  max={progress.totalBytes}
                  aria-label={t('historyImportProgressReading')}
                />
                <div className={styles.importProgressSummary}>
                  <span>
                    {t('historyImportProgressBytes', {
                      completed: formatSize(progress.bytesRead),
                      total: formatSize(progress.totalBytes),
                    })}
                  </span>
                  <strong>{progressPercent}%</strong>
                </div>
              </>
            ) : (
              <progress aria-label={t('historyImportProgressReading')} />
            )}
          </div>
          <div className={styles.importProgressNotice}>
            <span aria-hidden="true">
              <IconInfoOutline16 />
            </span>
            <span>{t('historyImportProgressNotice')}</span>
          </div>
        </div>
      ) : (
        <div className={styles.importConfirmText}>{t('historyImportConfirmDescription')}</div>
      )}
    </Modal>
  )
}

/** `reason` 为失败原因的文案 key，展示时按当前语言翻译后填入 `message` 参数。 */
type Status = (TranslationMessage & { error?: boolean; reason?: TranslationKey }) | null

/** 导入或导出失败附带原因：预期错误用对应文案，其他错误用错误信息。 */
const errorStatus = (key: TranslationKey, error: unknown): Status => ({
  key,
  ...(error instanceof BackupError
    ? { reason: error.key }
    : { params: { message: error instanceof Error ? error.message : String(error) } }),
  error: true,
})

export const SettingCell = ({
  label,
  description,
  status,
  action,
  className,
}: {
  label: string
  description?: string
  status: Status
  action: ReactNode
  className?: string
}) => {
  const t = useTranslate()
  return (
    <div className={clsx(styles.cell, styles.row, className)}>
      <div className={styles.text}>
        <div className={styles.label}>{label}</div>
        {status || description ? (
          <div className={clsx(styles.description, status?.error && styles.error)}>
            {status
              ? t(status.key, status.reason ? { message: t(status.reason) } : status.params)
              : description}
          </div>
        ) : null}
      </div>
      {action}
    </div>
  )
}

/** 选文件后先提示覆盖；确认后才检查文件并执行导入，失败时展示具体原因。 */
const useHistoryImport = () => {
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)
  const [progress, setProgress] = useState<HistoryImportProgress | null>(null)
  const importing = useRef(false)
  const lastProgressUpdate = useRef(0)

  const confirm = async () => {
    if (!file || importing.current) {
      return
    }
    importing.current = true
    setBusy(true)
    setProgress({ stage: 'preparing' })
    lastProgressUpdate.current = 0
    setStatus(null)
    try {
      const count = await importHistory(file, (nextProgress) => {
        const now = Date.now()
        if (
          nextProgress.stage !== 'reading' ||
          now - lastProgressUpdate.current >= 150 ||
          nextProgress.bytesRead === nextProgress.totalBytes
        ) {
          setProgress(nextProgress)
          lastProgressUpdate.current = now
        }
      })
      setFile(null)
      setStatus({ key: count === 1 ? 'historyImportedOne' : 'historyImported', params: { count } })
    } catch (error) {
      setFile(null)
      setStatus(errorStatus('historyImportFailed', error))
    } finally {
      importing.current = false
      setBusy(false)
      setProgress(null)
    }
  }

  return {
    file,
    busy,
    progress,
    status,
    select: (selected: File) => {
      setStatus(null)
      setFile(selected)
    },
    cancel: () => {
      if (!importing.current) {
        setFile(null)
      }
    },
    confirm,
  }
}

/** 导入 = 覆盖：用选中文件替换本地全部会话与附件。 */
const ImportHistory = ({
  historyImport,
  disabled,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
  disabled: boolean
}) => {
  const t = useTranslate()
  const inputRef = useRef<HTMLInputElement>(null)

  return (
    <SettingCell
      label={t('historyImport')}
      description={t('historyImportDescription')}
      status={historyImport.status}
      action={
        <>
          <button
            type="button"
            className={styles.textLink}
            onClick={() => {
              closeSettings()
              openHelp('import')
            }}
          >
            {t('historyImportGuide')}
          </button>
          <Button
            variant="outlined"
            size="m"
            className={clsx(styles.cellButton, styles.uploadButton)}
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            <IconUploadOutline14 />
            {t('upload')}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) {
                historyImport.select(file)
              }
            }}
          />
        </>
      }
    />
  )
}

/** 将全部会话及图片导出为 ZIP 文件并下载 */
const ExportHistory = ({ disabled }: { disabled: boolean }) => {
  const t = useTranslate()
  const empty = useChatStore((state) => state.sessions.length === 0)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)

  const onExport = async () => {
    setBusy(true)
    setStatus(null)
    try {
      const { name, blob } = await exportHistory()
      await deliverHistoryArchive(name, blob)
    } catch (error) {
      setStatus(errorStatus('historyExportFailed', error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCell
      label={t('exportAllLabel')}
      description={t(empty ? 'historyExportEmpty' : 'historyExportDescription')}
      status={status}
      action={
        <Button
          variant="outlined"
          size="m"
          className={styles.cellButton}
          disabled={disabled || busy || empty}
          onClick={() => void onExport()}
        >
          <IconDownloadOutline16 />
          {t('exportAllDownload')}
        </Button>
      }
    />
  )
}

const AppBackupPanel = ({ disabled }: { disabled: boolean }) => {
  const t = useTranslate()
  const [includeAttachments, setIncludeAttachments] = useState(true)
  const [includeCredentials, setIncludeCredentials] = useState(false)
  const [exportOptionsOpen, setExportOptionsOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<AppBackupPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)
  const [exportStatus, setExportStatus] = useState<Status>(null)
  const [scope, setScope] = useState<AppBackupPreview | null>(null)
  const [scopeError, setScopeError] = useState(false)
  const [restoreProgress, setRestoreProgress] = useState<{ completed: number; total: number } | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!exportOptionsOpen) {
      return
    }
    let current = true
    setScope(null)
    setScopeError(false)
    void estimateAppBackupScope(includeAttachments, includeCredentials)
      .then((value) => {
        if (current) {
          setScope(value)
        }
      })
      .catch(() => {
        if (current) {
          setScopeError(true)
        }
      })
    return () => {
      current = false
    }
  }, [exportOptionsOpen, includeAttachments, includeCredentials])

  const onExport = async () => {
    setBusy(true)
    setExportStatus({ key: 'appBackupWorking' })
    try {
      const { name, blob, preview: result } = await exportAppBackup({
        includeAttachments,
        includeCredentials,
      })
      await deliverHistoryArchive(name, blob)
      setExportOptionsOpen(false)
      setExportStatus(null)
      setStatus({
        key: 'appBackupExported',
        params: {
          sessions: result.sessionCount,
          attachments: result.attachmentCount,
          size: formatSize(blob.size),
        },
      })
    } catch (error) {
      setExportStatus(errorStatus('appBackupFailed', error))
    } finally {
      setBusy(false)
    }
  }

  const chooseFile = async (selected: File | undefined) => {
    setFile(null)
    setPreview(null)
    setStatus(null)
    if (!selected) {
      return
    }
    setBusy(true)
    try {
      setPreview(await inspectAppBackup(selected))
      setFile(selected)
    } catch (error) {
      setStatus(errorStatus('appBackupFailed', error))
    } finally {
      setBusy(false)
    }
  }

  const confirmRestore = async () => {
    if (!file || !preview || busy) {
      return
    }
    setBusy(true)
    setStatus(null)
    setRestoreProgress({ completed: 0, total: preview.sessionCount + preview.attachmentCount + 1 })
    try {
      const result = await restoreAppBackup(file, (completed, total) => {
        setRestoreProgress({ completed, total })
      })
      setFile(null)
      setPreview(null)
      setRestoreProgress(null)
      setStatus({
        key: 'appBackupRestored',
        params: { sessions: result.sessionCount, attachments: result.attachmentCount },
      })
    } catch (error) {
      setRestoreProgress(null)
      setStatus(errorStatus('appBackupFailed', error))
    } finally {
      setBusy(false)
    }
  }

  const previewDescription = (value: AppBackupPreview) =>
    t('appBackupPreview', {
      sessions: value.sessionCount,
      groups: value.groupCount,
      models: value.modelCount,
      memories: value.memoryCount,
      attachments: value.attachmentCount,
      size: formatSize(value.estimatedBytes),
      attachmentSize: formatSize(value.attachmentBytes),
    })

  return (
    <>
      <SettingCell
        label={t('appBackupLabel')}
        description={t('appBackupDescription')}
        status={null}
        action={
          <Button
            variant="outlined"
            size="m"
            className={styles.cellButton}
            disabled={disabled || busy}
            onClick={() => {
              setIncludeAttachments(true)
              setIncludeCredentials(false)
              setStatus(null)
              setExportStatus(null)
              setExportOptionsOpen(true)
            }}
          >
            <IconDownloadOutline16 />
            {t(busy ? 'appBackupWorking' : 'appBackupExport')}
          </Button>
        }
      />
      <SettingCell
        label={t('appBackupRestore')}
        description={t('appBackupRestoreDescription')}
        status={null}
        action={
          <>
            <Button
              variant="outlined"
              size="m"
              className={styles.cellButton}
              disabled={disabled || busy}
              onClick={() => fileInput.current?.click()}
            >
              <IconUploadOutline14 />
              {t('upload')}
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept=".zip,application/zip,application/x-zip-compressed"
              hidden
              onChange={(event) => {
                const selected = event.target.files?.[0]
                event.target.value = ''
                void chooseFile(selected)
              }}
            />
          </>
        }
      />
      {status ? (
        <div className={clsx(styles.backupStatus, status.error && styles.error)} role="status">
          {t(status.key, status.reason ? { message: t(status.reason) } : status.params)}
        </div>
      ) : null}
      {exportOptionsOpen ? (
        <Modal
          title={t('appBackupOptionsTitle')}
          className={styles.deleteConfirm}
          bottomSheetOnMobile
          onClose={() => {
            if (!busy) {
              setExportOptionsOpen(false)
            }
          }}
          footer={
            <div className={styles.deleteActions} aria-busy={busy}>
              <Button
                variant="outlined"
                disabled={busy}
                onClick={() => setExportOptionsOpen(false)}
              >
                {t('cancel')}
              </Button>
              <Button disabled={disabled || busy} onClick={() => void onExport()}>
                {t(busy ? 'appBackupWorking' : 'appBackupExport')}
              </Button>
            </div>
          }
        >
          <div className={styles.backupOptions}>
            <p>{t('appBackupOptionsDescription')}</p>
            {scope ? (
              <p role="status">
                {t('appBackupScope', {
                  sessions: scope.sessionCount,
                  groups: scope.groupCount,
                  models: scope.modelCount,
                  memories: scope.memoryCount,
                  attachments: scope.attachmentCount,
                  size: formatSize(scope.estimatedBytes),
                })}
              </p>
            ) : null}
            {scopeError ? <p role="alert">{t('appBackupScopeFailed')}</p> : null}
            <label>
              <input
                type="checkbox"
                checked={includeAttachments}
                disabled={disabled || busy}
                onChange={(event) => setIncludeAttachments(event.target.checked)}
              />
              <span>{t('appBackupIncludeAttachments')}</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={includeCredentials}
                disabled={disabled || busy}
                onChange={(event) => setIncludeCredentials(event.target.checked)}
              />
              <span>{t('appBackupIncludeCredentials')}</span>
            </label>
            {includeCredentials ? <p role="alert">{t('appBackupCredentialsWarning')}</p> : null}
            {!includeCredentials ? <p>{t('appBackupCredentialsOmitted')}</p> : null}
            {exportStatus ? (
              <div
                className={clsx(styles.backupStatus, exportStatus.error && styles.error)}
                role={exportStatus.error ? 'alert' : 'status'}
              >
                {t(
                  exportStatus.key,
                  exportStatus.reason
                    ? { message: t(exportStatus.reason) }
                    : exportStatus.params
                )}
              </div>
            ) : null}
          </div>
        </Modal>
      ) : null}
      {file && preview ? (
        <Modal
          title={t('appBackupConfirmTitle')}
          className={styles.deleteConfirm}
          onClose={() => {
            if (!busy) {
              setFile(null)
              setPreview(null)
            }
          }}
          footer={
            <div className={styles.deleteActions} aria-busy={busy}>
              <Button
                variant="outlined"
                disabled={busy}
                onClick={() => {
                  setFile(null)
                  setPreview(null)
                }}
              >
                {t('cancel')}
              </Button>
              <Button variant="danger" disabled={busy} onClick={() => void confirmRestore()}>
                {t(busy ? 'appBackupWorking' : 'appBackupReplace')}
              </Button>
            </div>
          }
        >
          <div className={styles.importConfirmText}>
            <p>{t('appBackupConfirmDescription')}</p>
            <p>{previewDescription(preview)}</p>
            {preview.credentialsIncluded ? <p>{t('appBackupCredentialsIncluded')}</p> : null}
            {!preview.credentialsIncluded ? <p>{t('appBackupCredentialsOmitted')}</p> : null}
            {restoreProgress ? (
              <p role="status">
                {t('appBackupRestoreProgress', restoreProgress)}
              </p>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </>
  )
}
