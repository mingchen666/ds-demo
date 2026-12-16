import { create } from 'zustand'
import { THINKING_EFFORTS, type ThinkingEffort } from './providers/types.js'
import type { TtsVoice } from './api/speech.js'
import { normalizeLocation, type UserLocation } from './location.js'
import { DEFAULT_SYSTEM_PROMPT } from './chat/systemPrompt.js'
import {
  normalizeContextCompressionThresholdPercent,
  normalizeRecentContextWindowPercent,
} from './chat/contextPolicy.js'
import {
  isSearchModeUsable,
  parseSearchProviderMode,
  SEARCH_ENDPOINTS,
  type SearchProviderWithKey,
  type SearchProviderMode,
} from './search/config.js'

export type Locale = 'zh-CN' | 'en-US'

/** 主题偏好；默认跟随系统 */
export type ThemePreference = 'light' | 'dark' | 'system'

export type ThemePreset = 'deepseek' | 'graphite' | 'forest' | 'lavender' | 'amber' | 'rose'

export const THEME_PRESET_ACCENTS: Record<ThemePreset, string> = {
  deepseek: '#3964fe',
  graphite: '#596575',
  forest: '#33865f',
  lavender: '#8b5cf6',
  amber: '#d97728',
  rose: '#d94678',
}

/** 个性化设置保存在本地；自定义颜色为空时跟随当前主题的推荐强调色 */
export const THEME_ACCENT_OPTIONS = [
  '#3964fe',
  '#33865f',
  '#c49f0a',
  '#d97728',
  '#d94678',
  '#8b5cf6',
  '#596575',
] as const

const isHexColor = (value: string | null): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

const initialThemePreset = (): ThemePreset => {
  const saved = read(KEYS.themePreset)
  return saved === 'graphite' ||
    saved === 'forest' ||
    saved === 'lavender' ||
    saved === 'amber' ||
    saved === 'rose'
    ? saved
    : 'deepseek'
}

const initialThemeAccentColor = () => {
  const saved = read(KEYS.themeAccentColor)
  return isHexColor(saved) ? saved.toLowerCase() : null
}

/** 本机设置，存 localStorage；API Key 与模型档案分开保存。 */
type Settings = {
  locale: Locale
  themePreference: ThemePreference
  themePreset: ThemePreset
  themeAccentColor: string | null
  location: UserLocation | null
  ttsVoice: TtsVoice
  thinking: boolean
  thinkingEffort: ThinkingEffort
  showModelPicker: boolean
  /** DeepSeek 文档附件的解析方式：仅文字，或图文混排 */
  documentParseMode: 'text' | 'rich'
  search: boolean
  /** 运行期派生状态：是否已配置 DeepSeek 官方 Key；不写入 localStorage。 */
  deepSeekKeyReady: boolean
  deepSeekSafetyCheck: boolean
  searchProviderMode: SearchProviderMode
  searchApiKeys: Record<SearchProviderWithKey, string>
  searchMaxResults: number
  globalSystemPrompt: string
  contextCompressionThresholdPercent: number
  recentContextWindowPercent: number
  siderCollapsed: boolean
  sessionListView: 'time' | 'group'
  collapsedSessionGroups: string[]
}

const KEYS = {
  locale: 'chat-demo:locale',
  location: 'chat-demo:location',
  themePreference: 'chat-demo:theme-preference',
  themePreset: 'chat-demo:theme-preset',
  themeAccentColor: 'chat-demo:theme-accent-color',
  ttsVoice: 'chat-demo:tts-voice',
  thinking: 'chat-demo:thinking',
  thinkingEffort: 'chat-demo:thinking-effort',
  showModelPicker: 'chat-demo:show-model-picker',
  documentParseMode: 'chat-demo:document-parse-mode',
  search: 'chat-demo:search',
  searchUserSet: 'chat-demo:search-user-set',
  deepSeekSafetyCheck: 'chat-demo:deepseek-safety-check',
  searchProviderMode: 'chat-demo:search-provider-mode',
  anysearchApiKey: 'chat-demo:search-api-key:anysearch',
  firecrawlApiKey: 'chat-demo:search-api-key:firecrawl',
  searchMaxResults: 'chat-demo:search-max-results',
  globalSystemPrompt: 'chat-demo:global-system-prompt',
  contextCompressionThresholdPercent: 'chat-demo:context-compression-threshold-percent',
  recentContextWindowPercent: 'chat-demo:recent-context-window-percent',
  siderCollapsed: 'chat-demo:sider-collapsed',
  sessionListView: 'chat-demo:session-list-view',
  collapsedSessionGroups: 'chat-demo:collapsed-session-groups',
} as const

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const write = (key: string, value: string | null) => {
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, value)
    }
  } catch {
    // 存储不可用时只在内存中生效
  }
}

/** 位置选择模式跟随浏览器语言，与应用内选择的界面语言无关。 */
export const isChineseBrowser = (): boolean =>
  (typeof navigator === 'undefined' ? 'zh' : navigator.language).toLowerCase().startsWith('zh')

const initialLocale = (): Locale => {
  const saved = read(KEYS.locale)
  if (saved === 'zh-CN' || saved === 'en-US') {
    return saved
  }
  return isChineseBrowser() ? 'zh-CN' : 'en-US'
}

const initialLocation = (): UserLocation | null => {
  try {
    const location = normalizeLocation(JSON.parse(read(KEYS.location) ?? 'null'))
    if (!location) {
      return null
    }
    return isChineseBrowser()
      ? location.region === 'CN' && location.province
        ? location
        : null
      : { region: location.region }
  } catch {
    return null
  }
}

/** 未保存过时跟随系统 */
const initialThemePreference = (): ThemePreference => {
  const saved = read(KEYS.themePreference)
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

/** 未保存过时使用服务端默认音色 stella（海星） */
const initialTtsVoice = (): TtsVoice => (read(KEYS.ttsVoice) === 'tide' ? 'tide' : 'stella')

const initialCollapsedSessionGroups = (): string[] => {
  try {
    const value: unknown = JSON.parse(read(KEYS.collapsedSessionGroups) ?? '[]')
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

const initialSearchApiKeys = (): Settings['searchApiKeys'] => {
  const legacyKey = read('chat-demo:search-api-key')
  const mode = read(KEYS.searchProviderMode)
  const legacyEndpoint = read('chat-demo:search-endpoint')?.trim() ?? SEARCH_ENDPOINTS.anysearch
  const anysearch = read(KEYS.anysearchApiKey)
  const firecrawl = read(KEYS.firecrawlApiKey)
  const keys = {
    anysearch:
      anysearch ??
      (mode === 'anysearch' && legacyEndpoint === SEARCH_ENDPOINTS.anysearch
        ? (legacyKey ?? '')
        : ''),
    firecrawl: firecrawl ?? (mode === 'firecrawl' ? (legacyKey ?? '') : ''),
  }
  if (legacyKey !== null) {
    if (anysearch === null && keys.anysearch) {
      write(KEYS.anysearchApiKey, keys.anysearch)
    }
    if (firecrawl === null && keys.firecrawl) {
      write(KEYS.firecrawlApiKey, keys.firecrawl)
    }
    write('chat-demo:search-api-key', null)
  }
  return keys
}

const initialSearchMaxResults = () => {
  const saved = read(KEYS.searchMaxResults)
  const value = saved === null ? Number.NaN : Number(saved)
  return Number.isFinite(value) ? Math.min(10, Math.max(5, Math.round(value))) : 8
}

const initialContextCompressionThresholdPercent = () => {
  const saved = read(KEYS.contextCompressionThresholdPercent)
  const value = saved === null ? Number.NaN : Number(saved)
  return normalizeContextCompressionThresholdPercent(Number.isFinite(value) ? value : undefined)
}

const initialRecentContextWindowPercent = () => {
  const saved = read(KEYS.recentContextWindowPercent)
  const value = saved === null ? Number.NaN : Number(saved)
  return normalizeRecentContextWindowPercent(Number.isFinite(value) ? value : undefined)
}

const initialThinkingEffort = (): ThinkingEffort => {
  const saved = read(KEYS.thinkingEffort)
  if (saved === 'xhigh') {
    write(KEYS.thinkingEffort, 'max')
    return 'max'
  }
  return THINKING_EFFORTS.some((effort) => effort === saved) ? (saved as ThinkingEffort) : 'medium'
}

const initialSettings = (): Settings => ({
  locale: initialLocale(),
  location: initialLocation(),
  themePreference: initialThemePreference(),
  themePreset: initialThemePreset(),
  themeAccentColor: initialThemeAccentColor(),
  ttsVoice: initialTtsVoice(),
  thinking: read(KEYS.thinking) === 'true',
  thinkingEffort: initialThinkingEffort(),
  showModelPicker: read(KEYS.showModelPicker) === 'true',
  documentParseMode: read(KEYS.documentParseMode) === 'text' ? 'text' : 'rich',
  search: read(KEYS.search) === 'true',
  deepSeekKeyReady: false,
  deepSeekSafetyCheck: read(KEYS.deepSeekSafetyCheck) === 'true',
  searchProviderMode: parseSearchProviderMode(read(KEYS.searchProviderMode)) ?? 'deepseek',
  searchApiKeys: initialSearchApiKeys(),
  searchMaxResults: initialSearchMaxResults(),
  globalSystemPrompt: read(KEYS.globalSystemPrompt) ?? DEFAULT_SYSTEM_PROMPT,
  contextCompressionThresholdPercent: initialContextCompressionThresholdPercent(),
  recentContextWindowPercent: initialRecentContextWindowPercent(),
  siderCollapsed: read(KEYS.siderCollapsed) === 'true',
  sessionListView: read(KEYS.sessionListView) === 'group' ? 'group' : 'time',
  collapsedSessionGroups: initialCollapsedSessionGroups(),
})

export const useSettings = create<Settings>(initialSettings)

export const reloadSettings = () => useSettings.setState(initialSettings())

export const backupPreferenceKeys: readonly string[] = [
  ...Object.values(KEYS),
  'chat-demo:memory-enabled',
  'chat-demo:selected-model',
  'chat-demo:builtin-model-catalog-version',
  'chat-demo:api-key',
]

const credentialPreferenceKeys = [
  KEYS.anysearchApiKey,
  KEYS.firecrawlApiKey,
  'chat-demo:api-key',
] as const

export const exportBackupPreferences = (includeCredentials: boolean) => {
  const keys = backupPreferenceKeys.filter(
    (key) => includeCredentials || !credentialPreferenceKeys.includes(key as (typeof credentialPreferenceKeys)[number])
  )
  return Object.fromEntries(
    [...keys, ...providerPreferenceKeys()].flatMap((key) => {
      const value = read(key)
      return value === null ? [] : [[key, value]]
    })
  )
}

const providerPreferenceKeys = () => {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith('chat-demo:provider-enabled:'))
  } catch {
    return []
  }
}

export const replaceBackupPreferences = (preferences: Record<string, string>) => {
  const keys = new Set([...backupPreferenceKeys, ...providerPreferenceKeys()])
  try {
    for (const key of keys) {
      localStorage.removeItem(key)
    }
    for (const [key, value] of Object.entries(preferences)) {
      if ((keys.has(key) || key.startsWith('chat-demo:provider-enabled:')) && typeof value === 'string') {
        localStorage.setItem(key, value)
      }
    }
  } catch (error) {
    throw new Error('Unable to replace local settings', { cause: error })
  }
  reloadSettings()
}

export const setLocale = (locale: Locale) => {
  write(KEYS.locale, locale)
  useSettings.setState({ locale })
}

export const setLocation = (value: UserLocation | null) => {
  const location = normalizeLocation(value)
  write(KEYS.location, location ? JSON.stringify(location) : null)
  useSettings.setState({ location })
}

export const setThemePreference = (themePreference: ThemePreference) => {
  write(KEYS.themePreference, themePreference)
  useSettings.setState({ themePreference })
}

export const setThemePreset = (themePreset: ThemePreset) => {
  write(KEYS.themePreset, themePreset)
  write(KEYS.themeAccentColor, null)
  useSettings.setState({ themePreset, themeAccentColor: null })
}

export const setThemeAccentColor = (themeAccentColor: string | null) => {
  const normalized = isHexColor(themeAccentColor) ? themeAccentColor.toLowerCase() : null
  write(KEYS.themeAccentColor, normalized)
  useSettings.setState({ themeAccentColor: normalized })
}

export const setTtsVoice = (ttsVoice: TtsVoice) => {
  write(KEYS.ttsVoice, ttsVoice)
  useSettings.setState({ ttsVoice })
}

export const readApiKey = () => read('chat-demo:api-key')

export const setThinking = (thinking: boolean) => {
  write(KEYS.thinking, String(thinking))
  useSettings.setState({ thinking })
}

export const setShowModelPicker = (showModelPicker: boolean) => {
  write(KEYS.showModelPicker, String(showModelPicker))
  useSettings.setState({ showModelPicker })
}

export const setDocumentParseMode = (documentParseMode: Settings['documentParseMode']) => {
  write(KEYS.documentParseMode, documentParseMode)
  useSettings.setState({ documentParseMode })
}

export const setThinkingEffort = (thinkingEffort: Settings['thinkingEffort']) => {
  write(KEYS.thinkingEffort, thinkingEffort)
  useSettings.setState({ thinkingEffort })
}

export const setSearch = (search: boolean) => {
  write(KEYS.search, String(search))
  write(KEYS.searchUserSet, 'true')
  useSettings.setState({ search })
}

export const setDeepSeekKeyReady = (deepSeekKeyReady: boolean) => {
  if (useSettings.getState().deepSeekKeyReady === deepSeekKeyReady) {
    return
  }
  useSettings.setState({ deepSeekKeyReady })
}

/**
 * 已有安装升级兼容：以前写过 search 键就视为用户明确选择过；
 * 只有从未出现过该键时才允许按 DeepSeek Key 状态套用默认值。
 */
const hasSearchUserSet = () => {
  const saved = read(KEYS.searchUserSet)
  if (saved === 'true') {
    return true
  }
  if (saved === 'false') {
    return false
  }
  if (read(KEYS.search) !== null) {
    write(KEYS.searchUserSet, 'true')
    return true
  }
  return false
}

/** 按当前搜索服务与 DeepSeek Key 状态同步默认开关；用户手动切换过时保持用户选择。 */
export const applySearchDefaults = (deepSeekKeyReady: boolean) => {
  setDeepSeekKeyReady(deepSeekKeyReady)
  applyDefaultSearch(
    isSearchModeUsable(useSettings.getState().searchProviderMode, deepSeekKeyReady)
  )
}

/** 写入默认搜索开关；仅当用户从未手动选择过联网搜索时生效。 */
export const applyDefaultSearch = (search: boolean) => {
  if (hasSearchUserSet() || useSettings.getState().search === search) {
    return
  }
  write(KEYS.search, String(search))
  write(KEYS.searchUserSet, 'false')
  useSettings.setState({ search })
}

export const setDeepSeekSafetyCheck = (deepSeekSafetyCheck: boolean) => {
  write(KEYS.deepSeekSafetyCheck, String(deepSeekSafetyCheck))
  useSettings.setState({ deepSeekSafetyCheck })
}

export const setSearchProviderMode = (searchProviderMode: SearchProviderMode) => {
  write(KEYS.searchProviderMode, searchProviderMode)
  useSettings.setState({ searchProviderMode })
  applyDefaultSearch(
    isSearchModeUsable(searchProviderMode, useSettings.getState().deepSeekKeyReady)
  )
}

export const setSearchApiKey = (provider: SearchProviderWithKey, apiKey: string) => {
  write(KEYS[`${provider}ApiKey`], apiKey)
  useSettings.setState(({ searchApiKeys }) => ({
    searchApiKeys: { ...searchApiKeys, [provider]: apiKey },
  }))
}

export const setSearchMaxResults = (searchMaxResults: number) => {
  const value = Math.min(10, Math.max(5, Math.round(searchMaxResults)))
  write(KEYS.searchMaxResults, String(value))
  useSettings.setState({ searchMaxResults: value })
}

export const setGlobalSystemPrompt = (globalSystemPrompt: string) => {
  write(KEYS.globalSystemPrompt, globalSystemPrompt)
  useSettings.setState({ globalSystemPrompt })
}

export const setContextCompressionThresholdPercent = (
  contextCompressionThresholdPercent: number
) => {
  const value = normalizeContextCompressionThresholdPercent(contextCompressionThresholdPercent)
  write(KEYS.contextCompressionThresholdPercent, String(value))
  useSettings.setState({ contextCompressionThresholdPercent: value })
}

export const setRecentContextWindowPercent = (recentContextWindowPercent: number) => {
  const value = normalizeRecentContextWindowPercent(recentContextWindowPercent)
  write(KEYS.recentContextWindowPercent, String(value))
  useSettings.setState({ recentContextWindowPercent: value })
}

export const setSiderCollapsed = (siderCollapsed: boolean) => {
  write(KEYS.siderCollapsed, String(siderCollapsed))
  useSettings.setState({ siderCollapsed })
}

export const setSessionListView = (sessionListView: Settings['sessionListView']) => {
  write(KEYS.sessionListView, sessionListView)
  useSettings.setState({ sessionListView })
}

export const setSessionGroupCollapsed = (id: string, collapsed: boolean) => {
  const current = useSettings.getState().collapsedSessionGroups
  const next = collapsed ? [...new Set([...current, id])] : current.filter((item) => item !== id)
  write(KEYS.collapsedSessionGroups, JSON.stringify(next))
  useSettings.setState({ collapsedSessionGroups: next })
}
