import { proxySearch } from '../functions/api/search/[provider].js'
import { settingsSectionFromPath } from '../src/app/settingsPaths.js'

type PagesEnvironment = {
  ASSETS: { fetch: (request: Request) => Promise<Response> }
  CAPACITOR_ALLOWED_ORIGINS?: string
}

const SEARCH_ROUTE = /^\/api\/search\/(bing|anysearch|anysearch\/extract)$/

const worker = {
  fetch(request: Request, env: PagesEnvironment): Promise<Response> {
    const url = new URL(request.url)
    const match = SEARCH_ROUTE.exec(url.pathname)?.[1]
    const provider = match === 'anysearch/extract' ? 'anysearch-extract' : match
    if (provider) {
      return proxySearch(
        request,
        provider,
        fetch,
        (env.CAPACITOR_ALLOWED_ORIGINS ?? '')
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean)
      )
    }
    if (
      (request.method === 'GET' || request.method === 'HEAD') &&
      settingsSectionFromPath(url.pathname) !== undefined
    ) {
      return env.ASSETS.fetch(new Request(new URL('/', url), request))
    }
    return env.ASSETS.fetch(request)
  },
}

export default worker
