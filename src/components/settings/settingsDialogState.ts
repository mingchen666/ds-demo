import { create } from 'zustand'
import { settingsPath, settingsSectionFromPath, type SettingsSection } from '../../app/settingsPaths.js'
import {
  getSelectedModel,
  getModelProvider,
  getSpeechProvider,
} from '../../services/providers/store.js'

type SettingsEntry = {
  hasHome?: boolean
  exitDepth?: 1 | 2
  providerId?: string
  modelId?: string
}

const currentSection = () => {
  const { pathname, hash, protocol } = window.location
  return settingsSectionFromPath(protocol === 'file:' ? hash.slice(1) : pathname)
}

export const settingsHref = (section: SettingsSection | null) =>
  (window.location.protocol === 'file:' ? '#' : '') + settingsPath(section)

const readEntry = (): SettingsEntry => window.history.state?.chatDemoSettingsEntry ?? {}

export const useSettingsDialog = create(() => {
  const section = typeof window === 'undefined' ? undefined : currentSection()
  const { providerId, modelId } = section ? readEntry() : {}
  return { open: section !== undefined, section: section ?? null, providerId, modelId, requestId: 0 }
})

const syncLocation = (explicitRequest = false) => {
  const section = currentSection()
  const state = useSettingsDialog.getState()
  const open = section !== undefined
  // 嵌套弹窗使用同一地址，关闭时保留当前设置面板及其表单状态。
  if (!explicitRequest && open === state.open && (section ?? null) === state.section) {
    return
  }
  const { providerId, modelId } = section ? readEntry() : {}
  useSettingsDialog.setState({
    open,
    section: section ?? null,
    providerId,
    modelId,
    requestId: state.requestId + 1,
  })
}

export const bindSettingsNavigation = () => {
  const onLocationChange = () => syncLocation()
  syncLocation()
  window.addEventListener('popstate', onLocationChange)
  window.addEventListener('hashchange', onLocationChange)
  return () => {
    window.removeEventListener('popstate', onLocationChange)
    window.removeEventListener('hashchange', onLocationChange)
  }
}

const writeRoute = (section: SettingsSection | null, entry: SettingsEntry, replace = false) => {
  const method = replace ? 'replaceState' : 'pushState'
  window.history[method](
    { chatDemoSettingsEntry: entry },
    '',
    settingsHref(section)
  )
}

export const closeSettings = () => {
  if (currentSection() === undefined) {
    return
  }
  const { exitDepth } = readEntry()
  if (exitDepth) {
    window.history.go(-exitDepth)
    return
  }
  const { href, protocol } = window.location
  window.history.replaceState(null, '', protocol === 'file:' ? href.split('#')[0] : '/')
  syncLocation()
}

export const backFromSettings = () => {
  if (currentSection() == null) {
    closeSettings()
    return
  }
  const entry = readEntry()
  if (entry.hasHome) {
    window.history.back()
  } else {
    // 从地址栏直达子页时，返回按钮仍可进入本应用的分类首页。
    writeRoute(null, { exitDepth: entry.exitDepth }, true)
    syncLocation()
  }
}

export const openSettingsHome = () => {
  const section = currentSection()
  if (section === undefined) {
    writeRoute(null, { exitDepth: 1 })
    syncLocation()
  } else if (section !== null) {
    backFromSettings()
  }
}

export const openSettings = (section: SettingsSection, providerId?: string, modelId?: string) => {
  const current = currentSection()
  if (current === undefined) {
    writeRoute(null, { exitDepth: 1 })
  }
  const entry = readEntry()
  const fromHome = current == null
  // 子页间直达使用同一层，返回时仍能到分类首页。
  writeRoute(
    section,
    {
      hasHome: fromHome || entry.hasHome,
      exitDepth: fromHome && entry.exitDepth === 1 ? 2 : entry.exitDepth,
      providerId,
      modelId,
    },
    !fromHome
  )
  syncLocation(true)
}

/** 没有 API Key 时打开对应服务商的设置，返回是否已有 Key。 */
export const ensureApiKey = () => {
  const model = getSelectedModel()
  const provider = model ? getModelProvider(model) : undefined
  if (provider?.apiKey) {
    return true
  }
  openSettings('providers', provider?.id)
  return false
}

export const ensureSpeechApiKey = () => {
  const provider = getSpeechProvider()
  if (provider.apiKey) {
    return true
  }
  openSettings('providers', provider.id)
  return false
}
