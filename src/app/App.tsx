import { useEffect, useRef, useState } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { useTranslate } from '../i18n/index.js'
import { useSettings } from '../services/settings.js'
import { checkForUpdate, type PublishedAppUpdate } from '../services/appUpdate.js'
import {
  useIsMobile,
  useIsPhoneViewport,
  useMobileViewport,
  usePreventPageScroll,
} from './viewport.js'
import {
  bindChatPersistence,
  initChat,
  retrySaveSessions,
  selectSession,
  useChatStore,
} from '../services/chat/store.js'
import { bindDraftPersistence } from '../services/chat/drafts.js'
import { SearchPanel } from '../components/search/SearchPanel.js'
import { closeSearchPanel } from '../components/search/searchPanelState.js'
import { SessionView } from '../components/session/SessionView.js'
import { MobileHeader } from '../components/session/MobileHeader.js'
import { Welcome } from '../components/session/Welcome.js'
import {
  backFromSettings,
  bindSettingsNavigation,
  ensureApiKey,
  useSettingsDialog,
} from '../components/settings/settingsDialogState.js'
import { SettingsDialog } from '../components/settings/SettingsDialog.js'
import { UpdatePromptDialog } from '../components/settings/UpdatePromptDialog.js'
import { HelpCenter } from '../components/help/HelpCenter.js'
import { Toast } from '../components/base/Toast.js'
import { closeTopModal } from '../components/base/Modal.js'
import { showToast } from '../components/base/toastState.js'
import { onUploadNotice } from '../services/attachments.js'
import { useProviders } from '../services/providers/store.js'
import { Button } from '../components/base/Button.js'
import { stopReadAloud } from '../services/speech/readAloud.js'
import { CollapsedSider } from '../components/sider/CollapsedSider.js'
import { closeMobileSider } from '../components/sider/mobileSiderState.js'
import { MobileSider, Sider } from '../components/sider/Sider.js'
import styles from './App.module.css'

const API_KEY_PROMPTED_KEY = 'chat-demo:api-key-prompted-this-tab'

const DISMISSED_UPDATE_VERSION_KEY = 'ds-chat-dismissed-update-version-code'

export const App = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const isPhoneViewport = useIsPhoneViewport()
  const locale = useSettings((state) => state.locale)
  // 移动端侧边栏以独立抽屉管理开合状态
  const siderCollapsed = useSettings((state) => state.siderCollapsed) && !isMobile
  const ready = useChatStore((state) => state.ready)
  const initError = useChatStore((state) => state.initError)
  const saveError = useChatStore((state) => Object.values(state.sessionSaveErrors).some(Boolean))
  const importingHistory = useChatStore((state) => state.importingHistory)
  const session = useChatStore((state) =>
    state.activeId !== null && Object.hasOwn(state.sessionCache, state.activeId)
      ? state.sessionCache[state.activeId]
      : undefined
  )
  const sessionLoadError = useChatStore((state) =>
    state.activeId === null ? false : state.sessionLoadErrors[state.activeId] === true
  )
  const streaming = useChatStore((state) =>
    state.activeId === null ? false : Object.hasOwn(state.streaming, state.activeId)
  )
  const activeId = useChatStore((state) => state.activeId)
  const settingsDialogOpen = useSettingsDialog((state) => state.open)
  useMobileViewport(isMobile || isPhoneViewport || settingsDialogOpen)
  const [availableUpdate, setAvailableUpdate] = useState<PublishedAppUpdate | null>(null)
  const updateCheckStarted = useRef(false)

  usePreventPageScroll(isMobile)

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  // 文件数、存储空间达到上限时，附件上只显示「上传失败」，原因用 toast 说明
  useEffect(() => onUploadNotice(showToast), [])
  useEffect(bindSettingsNavigation, [])
  useEffect(bindChatPersistence, [])
  useEffect(bindDraftPersistence, [])

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') {
      return
    }
    const listener = CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (closeTopModal()) {
        return
      }
      if (useSettingsDialog.getState().open) {
        if (!useChatStore.getState().importingHistory) {
          backFromSettings()
        }
      } else if (canGoBack) {
        window.history.back()
      } else {
        void CapacitorApp.minimizeApp().catch(() => {})
      }
    })
    return () => void listener.then((handle) => handle.remove()).catch(() => {})
  }, [])

  // 首次使用时提示设置 API Key；刷新同一标签页不重复打断对话。
  useEffect(() => {
    const initialized = useProviders.getState().initialize()
    try {
      if (sessionStorage.getItem(API_KEY_PROMPTED_KEY) === 'true') {
        return
      }
      sessionStorage.setItem(API_KEY_PROMPTED_KEY, 'true')
    } catch {
      // Storage 不可用时仍显示首次使用提示；明确发起请求时也会再次检查 Key。
    }
    void initialized.then(() => {
      if (!useSettingsDialog.getState().open) {
        ensureApiKey()
      }
    })
  }, [])

  // 搜索结果面板只属于当前会话
  useEffect(closeSearchPanel, [activeId])
  // 切换会话时停止朗读
  useEffect(stopReadAloud, [activeId])
  // 移动端选中会话、切换布局后收起抽屉
  useEffect(closeMobileSider, [activeId, isMobile])

  const dismissUpdate = () => {
    if (availableUpdate) {
      try {
        localStorage.setItem(DISMISSED_UPDATE_VERSION_KEY, String(availableUpdate.versionCode))
      } catch {
        // The prompt closes for this app session even when storage is unavailable.
      }
    }
    setAvailableUpdate(null)
  }

  useEffect(() => {
    void initChat()
  }, [])

  useEffect(() => {
    if (
      !ready ||
      updateCheckStarted.current ||
      !__UPDATE_JSON_URL__ ||
      !Capacitor.isNativePlatform() ||
      Capacitor.getPlatform() !== 'android'
    ) {
      return
    }

    updateCheckStarted.current = true
    let active = true
    void checkForUpdate()
      .then((manifest) => {
        if (!active || !manifest) {
          return
        }

        try {
          if (localStorage.getItem(DISMISSED_UPDATE_VERSION_KEY) === String(manifest.versionCode)) {
            return
          }
        } catch {
          // The prompt can still be dismissed for this app session when storage is unavailable.
        }

        setAvailableUpdate(manifest)
      })
      .catch(() => {
        // Automatic checks stay quiet when the network or update metadata is unavailable.
      })

    return () => {
      active = false
    }
  }, [ready])

  return (
    <>
      <div className={styles.frame} hidden={isPhoneViewport && settingsDialogOpen}>
        {isMobile ? <MobileSider /> : siderCollapsed ? null : <Sider />}
        <main className={styles.main}>
          {saveError ? (
            <div className={styles.saveError} role="alert">
              <span>{t('sessionSaveFailed')}</span>
              <Button
                variant="outlined"
                size="s"
                disabled={importingHistory}
                onClick={retrySaveSessions}
              >
                {t('retry')}
              </Button>
            </div>
          ) : null}
          <div className={styles.content}>
            {siderCollapsed ? <CollapsedSider /> : null}
            {!ready || (activeId !== null && !session) ? (
              <div className={styles.loadingView}>
                {isMobile ? <MobileHeader /> : null}
                <div className={styles.loadingState} role="status" aria-live="polite">
                  <span>
                    {(!ready ? initError : sessionLoadError)
                      ? t(!ready ? 'sessionListLoadFailed' : 'sessionLoadFailed')
                      : t('sessionLoading')}
                  </span>
                  {(!ready ? initError : sessionLoadError) ? (
                    <Button
                      variant="outlined"
                      size="m"
                      onClick={() => {
                        if (!ready) {
                          void initChat()
                        } else if (activeId !== null) {
                          selectSession(activeId)
                        }
                      }}
                    >
                      {t('retry')}
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : session ? (
              <SessionView
                session={session}
                streaming={streaming}
                siderCollapsed={siderCollapsed}
              />
            ) : (
              <Welcome />
            )}
          </div>
        </main>
        <SearchPanel />
      </div>
      <SettingsDialog page={isPhoneViewport} />
      {availableUpdate && !settingsDialogOpen ? (
        <UpdatePromptDialog manifest={availableUpdate} onDismiss={dismissUpdate} />
      ) : null}
      <HelpCenter />
      <Toast />
    </>
  )
}
