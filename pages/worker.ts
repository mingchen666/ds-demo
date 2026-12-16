import { proxySearch } from '../functions/api/search/[provider].js'

type PagesEnvironment = {
  ASSETS: { fetch: (request: Request) => Promise<Response> }
  CAPACITOR_ALLOWED_ORIGINS?: string
}

const SEARCH_ROUTE = /^\/api\/search\/(bing|anysearch|anysearch\/extract)$/

const worker = {
  fetch(request: Request, env: PagesEnvironment): Promise<Response> {
    const match = SEARCH_ROUTE.exec(new URL(request.url).pathname)?.[1]
    const provider = match === 'anysearch/extract' ? 'anysearch-extract' : match
    return provider
      ? proxySearch(
          request,
          provider,
          fetch,
          (env.CAPACITOR_ALLOWED_ORIGINS ?? '')
            .split(',')
            .map((origin) => origin.trim())
            .filter(Boolean)
        )
      : env.ASSETS.fetch(request)
  },
}

export default worker
