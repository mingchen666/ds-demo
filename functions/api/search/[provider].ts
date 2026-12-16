import { READ_ENDPOINTS, SEARCH_ENDPOINTS } from '../../../src/services/search/config.js'
import { normalizeWebUrl } from '../../../src/services/search/webUrl.js'

type SearchContext = {
  request: Request
  params: Record<string, string | string[]>
  env?: { CAPACITOR_ALLOWED_ORIGINS?: string }
}

const MAX_BODY_BYTES = 16_384
const MAX_RESPONSE_BYTES = 2_097_152
const MAX_QUERY_LENGTH = 2000

const corsHeaders = (origin: string | null) => {
  const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Search-Proxy': '1' })
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin)
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    headers.set('Access-Control-Expose-Headers', 'X-Search-Proxy')
    headers.set('Access-Control-Max-Age', '86400')
    headers.set('Vary', 'Origin, Access-Control-Request-Headers, Access-Control-Request-Method')
  }
  return headers
}

const errorResponse = (status: number, message: string, origin: string | null = null) =>
  Response.json({ error: { message } }, { status, headers: corsHeaders(origin) })

const parseAllowedOrigins = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

const readLimitedBody = async (body: ReadableStream<Uint8Array> | null, limit: number) => {
  if (!body) {
    return new Uint8Array()
  }
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) {
        break
      }
      size += value.byteLength
      if (size > limit) {
        await reader.cancel()
        throw new RangeError('Body too large')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

type SearchProxyProvider = 'bing' | 'anysearch' | 'anysearch-extract'

const isSearchProxyProvider = (value: unknown): value is SearchProxyProvider =>
  value === 'bing' || value === 'anysearch' || value === 'anysearch-extract'

export const proxySearch = async (
  request: Request,
  provider: unknown,
  fetcher: typeof fetch = fetch,
  additionalAllowedOrigins: readonly string[] = []
): Promise<Response> => {
  if (!isSearchProxyProvider(provider)) {
    return errorResponse(404, 'Unsupported search provider')
  }
  const url = new URL(request.url)
  const origin = request.headers.get('Origin')
  const allowedOrigins = new Set([url.origin, ...additionalAllowedOrigins])
  const allowedOrigin = origin !== null && allowedOrigins.has(origin)
  const configuredCrossOrigin = origin !== null && additionalAllowedOrigins.includes(origin)
  if (
    (origin !== null && !allowedOrigin) ||
    (request.headers.get('Sec-Fetch-Site') === 'cross-site' && !configuredCrossOrigin)
  ) {
    return errorResponse(403, 'Origin not allowed')
  }
  const bing = provider === 'bing'
  if (request.method === 'OPTIONS') {
    const requestedMethod = request.headers.get('Access-Control-Request-Method')
    const allowedMethod = bing ? 'GET' : 'POST'
    const requestedHeaders = (request.headers.get('Access-Control-Request-Headers') ?? '')
      .split(',')
      .map((header) => header.trim().toLowerCase())
      .filter(Boolean)
    if (
      !allowedOrigin ||
      requestedMethod !== allowedMethod ||
      requestedHeaders.some((header) => header !== 'authorization' && header !== 'content-type')
    ) {
      return errorResponse(403, 'Preflight request not allowed')
    }
    return new Response(null, { status: 204, headers: corsHeaders(origin) })
  }
  if (request.method !== (bing ? 'GET' : 'POST')) {
    return errorResponse(405, 'Method not allowed', allowedOrigin ? origin : null)
  }
  let input: { query?: unknown; max_results?: unknown; action?: unknown; url?: unknown }
  if (bing) {
    input = {
      query: url.searchParams.get('q'),
      max_results: Number(url.searchParams.get('count') ?? 8),
    }
  } else {
    if (!request.headers.get('Content-Type')?.toLowerCase().includes('application/json')) {
      return errorResponse(415, 'Expected JSON', allowedOrigin ? origin : null)
    }
    try {
      const value: unknown = JSON.parse(
        new TextDecoder().decode(await readLimitedBody(request.body, MAX_BODY_BYTES))
      )
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return errorResponse(400, 'Invalid search request', allowedOrigin ? origin : null)
      }
      input = value
    } catch (error) {
        return errorResponse(
          error instanceof RangeError ? 413 : 400,
          'Invalid search request',
          allowedOrigin ? origin : null
        )
    }
  }
  // 抓取已拆到 /api/search/anysearch/extract；仍然兼容旧客户端在搜索路径上带 action 的写法。
  const extracting = provider === 'anysearch-extract' || (!bing && input.action === 'extract')
  if (
    provider !== 'anysearch-extract' &&
    input.action !== undefined &&
    input.action !== 'extract'
  ) {
    return errorResponse(400, 'Invalid action', allowedOrigin ? origin : null)
  }
  const pageUrl = extracting ? normalizeWebUrl(input.url) : undefined
  const query = typeof input.query === 'string' ? input.query.trim() : ''
  const count = input.max_results ?? 8
  if (
    (extracting ? !pageUrl : !query) ||
    query.length > MAX_QUERY_LENGTH ||
    typeof count !== 'number' ||
    !Number.isFinite(count)
  ) {
    return errorResponse(400, 'Invalid query or result count', allowedOrigin ? origin : null)
  }
  const maxResults = Math.min(10, Math.max(5, Math.round(count)))
  const upstream = new URL(
    extracting
      ? READ_ENDPOINTS.anysearch
      : bing
        ? SEARCH_ENDPOINTS.bing
        : SEARCH_ENDPOINTS.anysearch
  )
  const headers = new Headers()
  if (bing) {
    upstream.searchParams.set('q', query)
    upstream.searchParams.set('format', 'rss')
    upstream.searchParams.set('count', String(maxResults))
    upstream.searchParams.set('mkt', 'zh-CN')
    headers.set('Accept', 'application/rss+xml, application/xml, text/xml')
  } else {
    headers.set('Content-Type', 'application/json')
    headers.set('Accept', 'application/json')
    const authorization = request.headers.get('Authorization')?.trim()
    if (authorization) {
      if (!/^Bearer\s+\S+$/i.test(authorization) || authorization.length > 2048) {
        return errorResponse(400, 'Invalid authorization', allowedOrigin ? origin : null)
      }
      headers.set('Authorization', authorization)
    }
  }
  try {
    const response = await fetcher(upstream.href, {
      method: bing ? 'GET' : 'POST',
      headers,
      body: bing
        ? undefined
        : JSON.stringify(extracting ? { url: pageUrl } : { query, max_results: maxResults }),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(extracting ? 35_000 : 20_000)]),
      redirect: 'manual',
    })
    if (!response.ok) {
      await response.body?.cancel()
      return errorResponse(
        response.status >= 400 ? response.status : 502,
        'Search service request failed',
        allowedOrigin ? origin : null
      )
    }
    const body = await readLimitedBody(response.body, MAX_RESPONSE_BYTES)
    return new Response(body, {
      headers: {
        'Content-Type':
          response.headers.get('Content-Type') ?? (bing ? 'text/xml' : 'application/json'),
        'X-Content-Type-Options': 'nosniff',
        ...Object.fromEntries(corsHeaders(allowedOrigin ? origin : null)),
      },
    })
  } catch {
    return errorResponse(502, 'Search service unavailable', allowedOrigin ? origin : null)
  }
}

export const onRequest = ({ request, params, env }: SearchContext) =>
  proxySearch(request, params.provider, fetch, parseAllowedOrigins(env?.CAPACITOR_ALLOWED_ORIGINS))
