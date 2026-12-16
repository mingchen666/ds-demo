export const normalizeOpenAIApiKey = (apiKey: string) =>
  apiKey
    .trimStart()
    .replace(/^Bearer\s+/i, '')
    .trim()

export const openAIApiUrl = (baseUrl: string, endpoint: 'models' | 'chat/completions') => {
  const url = new URL(baseUrl.trim(), globalThis.location?.href)
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new TypeError('Invalid API base URL')
  }
  const basePath = url.pathname.replace(/\/+$/, '').replace(/\/(?:models|chat\/completions)$/, '')
  url.pathname = `${basePath}/${endpoint}`
  url.hash = ''
  return url.href
}
