import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { proxySearch } from '../functions/api/search/[provider].js'

export const searchProxyMiddleware = async (
  request: IncomingMessage,
  response: ServerResponse,
  next: (error?: unknown) => void
) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost:8090'}`)
  const match = /^\/api\/search\/(bing|anysearch|anysearch\/extract)$/.exec(url.pathname)?.[1]
  const provider = match === 'anysearch/extract' ? 'anysearch-extract' : match
  if (!provider) {
    next()
    return
  }
  const controller = new AbortController()
  const onClose = () => {
    if (!response.writableEnded) {
      controller.abort()
    }
  }
  response.once('close', onClose)
  try {
    const headers = new Headers()
    for (const [name, value] of Object.entries(request.headers)) {
      if (value !== undefined) {
        headers.set(name, Array.isArray(value) ? value.join(', ') : value)
      }
    }
    const init: RequestInit & { duplex?: 'half' } = {
      method: request.method,
      headers,
      signal: controller.signal,
      ...(request.method !== 'GET' && request.method !== 'HEAD'
        ? { body: Readable.toWeb(request) as ReadableStream<Uint8Array>, duplex: 'half' as const }
        : {}),
    }
    const result = await proxySearch(new Request(url, init), provider)
    response.writeHead(result.status, Object.fromEntries(result.headers))
    response.end(new Uint8Array(await result.arrayBuffer()))
  } catch (error) {
    next(error)
  } finally {
    response.removeListener('close', onClose)
  }
}
