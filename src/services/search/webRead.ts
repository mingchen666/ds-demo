import {
  READ_PROXY_PATHS,
  READ_ENDPOINTS,
  supportsWebRead,
  type ExternalSearchProvider,
} from './config.js'
import { readExaMessage, readExaTexts, WebSearchError } from './webSearch.js'
import { normalizeWebUrl } from './webUrl.js'
import { getStorageBackend } from '../storage/platform.js'

export const MAX_READ_CHARACTERS = 12_000
export type WebReadResult = { title: string; url: string; content: string; truncated: boolean }

export const readWebPage = async (
  inputUrl: string,
  options: { provider: ExternalSearchProvider; apiKey?: string },
  signal: AbortSignal,
  fetcher: typeof fetch = fetch
): Promise<WebReadResult> => {
  const url = normalizeWebUrl(inputUrl)
  if (!url || !supportsWebRead(options.provider)) {
    throw new WebSearchError('protocol', 'webReadUnavailable')
  }
  const provider = options.provider
  const nativeProxyOrigin =
    getStorageBackend() === 'sqlite' && typeof __SEARCH_PROXY_ORIGIN__ === 'string'
      ? __SEARCH_PROXY_ORIGIN__.trim().replace(/\/+$/, '')
      : ''
  const proxied =
    provider === 'anysearch' &&
    ['http:', 'https:'].includes(globalThis.location?.protocol) &&
    (getStorageBackend() !== 'sqlite' || nativeProxyOrigin.length > 0)
  const requestUrl = proxied
    ? `${nativeProxyOrigin}${READ_PROXY_PATHS.anysearch}`
    : READ_ENDPOINTS[provider]
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(35_000)])
  requestSignal.throwIfAborted()
  let response: Response
  try {
    response = await fetcher(requestUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(provider === 'exa'
          ? { Accept: 'application/json, text/event-stream' }
          : options.apiKey?.trim()
            ? { Authorization: `Bearer ${options.apiKey.trim()}` }
            : {}),
      },
      body: JSON.stringify(
        provider === 'exa'
          ? {
              jsonrpc: '2.0',
              id: 1,
              method: 'tools/call',
              params: {
                name: 'web_fetch_exa',
                arguments: { urls: [url], maxCharacters: MAX_READ_CHARACTERS },
              },
            }
          : provider === 'firecrawl'
            ? { url, formats: ['markdown'], onlyMainContent: true, timeout: 30_000 }
            : { url }
      ),
      signal: requestSignal,
    })
  } catch {
    signal.throwIfAborted()
    throw new WebSearchError('network', 'webReadRequestFailed')
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw new WebSearchError(
      'http',
      response.status === 402
        ? 'webSearchQuotaExceeded'
        : response.status === 429
          ? 'webSearchRateLimited'
          : 'webReadRequestFailed',
      response.status
    )
  }
  if (
    proxied &&
    response.headers.get('X-Search-Proxy') !== '1' &&
    response.headers.get('Content-Type')?.includes('text/html')
  ) {
    await response.body?.cancel()
    throw new WebSearchError('protocol', 'webSearchProxyUnavailable')
  }
  if (response.body) {
    let bytes = 0
    response = new Response(
      response.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            bytes += chunk.byteLength
            if (bytes > 2_097_152) {
              throw new RangeError('Page response too large')
            }
            controller.enqueue(chunk)
          },
        }),
        { signal: requestSignal }
      ),
      { headers: response.headers }
    )
  }
  let title = ''
  let content = ''
  try {
    if (provider === 'exa') {
      content = readExaTexts(await readExaMessage(response, requestSignal)).join('\n\n')
      title = /^#\s+([^\r\n]+)/.exec(content)?.[1] ?? ''
      if (/^(?:Error|Failed to (?:fetch|read))\b/i.test(content.trim())) {
        throw new WebSearchError('http', 'webReadRequestFailed', 422)
      }
    } else {
      const payload = await response.json()
      const data = payload?.data
      const status = data?.metadata?.statusCode
      if (
        payload?.success === false ||
        (typeof payload?.code === 'number' && payload.code !== 0) ||
        (typeof status === 'number' && !(status >= 200 && status < 300) && status !== 304)
      ) {
        throw new WebSearchError('http', 'webReadRequestFailed', status === 404 ? 404 : 422)
      }
      title = typeof data?.title === 'string' ? data.title : (data?.metadata?.title ?? '')
      content = provider === 'firecrawl' ? data?.markdown : data?.content
    }
    if (typeof content !== 'string' || !content.trim()) {
      throw new WebSearchError('http', 'webReadRequestFailed', 422)
    }
    requestSignal.throwIfAborted()
  } catch (error) {
    signal.throwIfAborted()
    if (error instanceof WebSearchError) {
      throw error
    }
    throw new WebSearchError(requestSignal.aborted ? 'network' : 'protocol', 'webReadRequestFailed')
  }
  return {
    url,
    title: typeof title === 'string' && title.trim() ? title.trim() : url,
    content: content.trim().slice(0, MAX_READ_CHARACTERS),
    truncated: content.length >= MAX_READ_CHARACTERS || /\(content truncated\)/i.test(content),
  }
}
