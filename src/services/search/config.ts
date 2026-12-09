export const SEARCH_ENDPOINTS = {
  anysearch: 'https://api.anysearch.com/v1/search',
  firecrawl: 'https://api.firecrawl.dev/v2/search',
  exa: 'https://mcp.exa.ai/mcp?tools=web_search_exa',
  bing: 'https://cn.bing.com/search',
} as const

export type ExternalSearchProvider = keyof typeof SEARCH_ENDPOINTS
export type SearchProviderWithKey = 'anysearch' | 'firecrawl'
export type SearchProviderMode = ExternalSearchProvider | 'deepseek' | 'off'
export type SearchExecution = 'native' | 'tool-loop' | 'external' | 'none'

export const READ_ENDPOINTS = {
  anysearch: 'https://api.anysearch.com/v1/extract',
  firecrawl: 'https://api.firecrawl.dev/v2/scrape',
  exa: 'https://mcp.exa.ai/mcp?tools=web_fetch_exa',
} as const

export type WebReadProvider = keyof typeof READ_ENDPOINTS
export const supportsWebRead = (provider: ExternalSearchProvider): provider is WebReadProvider =>
  provider !== 'bing'

export const SEARCH_PROXY_PATHS = {
  bing: '/api/search/bing',
  anysearch: '/api/search/anysearch',
} as const

/**
 * 网页抓取单独占一条代理路径：AnySearch 的搜索与抓取本来共用 /api/search/anysearch，
 * 靠请求体里的 action 分流。拆开后纯 Nginx 也能按路径分别代理到 /v1/search 与 /v1/extract。
 */
export const READ_PROXY_PATHS = {
  anysearch: '/api/search/anysearch/extract',
} as const

export const isExternalSearchProvider = (mode: unknown): mode is ExternalSearchProvider =>
  mode === 'anysearch' || mode === 'firecrawl' || mode === 'exa' || mode === 'bing'

export const isSearchProviderWithKey = (mode: unknown): mode is SearchProviderWithKey =>
  mode === 'anysearch' || mode === 'firecrawl'

export const parseSearchProviderMode = (mode: unknown): SearchProviderMode | undefined =>
  isExternalSearchProvider(mode) || mode === 'deepseek' || mode === 'off' ? mode : undefined

export const getSavedSearchProviderMode = (
  mode: unknown,
  nativeSupported: boolean
): SearchProviderMode =>
  parseSearchProviderMode(mode) ??
  (nativeSupported && (mode === 'auto' || mode === undefined) ? 'deepseek' : 'off')

export const resolveSearchExecution = (
  mode: SearchProviderMode,
  nativeSupported: boolean,
  toolCallingSupported = false
): SearchExecution => {
  switch (mode) {
    case 'off':
      return 'none'
    case 'deepseek':
      return nativeSupported ? 'native' : 'none'
    case 'anysearch':
    case 'firecrawl':
    case 'exa':
    case 'bing':
      return toolCallingSupported || nativeSupported ? 'tool-loop' : 'none'
  }
}

/** 外置搜索服务不依赖 DeepSeek Key；只有 DeepSeek 内置模式要求官方 Key。 */
export const isSearchModeUsable = (mode: SearchProviderMode, deepSeekKeyReady: boolean) =>
  mode === 'off' ? false : mode === 'deepseek' ? deepSeekKeyReady : true

/** UI availability and new requests must use the same search-service prerequisites. */
export const getAvailableSearchExecution = (
  settings: { search: boolean; searchProviderMode: SearchProviderMode },
  nativeSupported: boolean,
  toolCallingSupported: boolean
): SearchExecution => {
  return settings.search
    ? resolveSearchExecution(settings.searchProviderMode, nativeSupported, toolCallingSupported)
    : 'none'
}
