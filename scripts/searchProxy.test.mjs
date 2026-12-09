import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL) {
      const candidate = new URL(specifier.slice(0, -3) + '.ts', context.parentURL)
      if (existsSync(fileURLToPath(candidate))) {
        return { url: candidate.href, shortCircuit: true }
      }
    }
    return nextResolve(specifier, context)
  },
})

const { proxySearch } = await import('../functions/api/search/[provider].ts')
const { searchWeb } = await import('../src/services/search/webSearch.ts')
const { searchProxyMiddleware } = await import('./searchProxyMiddleware.ts')
const { default: pagesWorker } = await import('../pages/worker.ts')
const origin = 'https://chat.example'
const jsonRequest = (body, headers = {}) =>
  new Request(`${origin}/api/search/anysearch`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
const sampleResults = [{ title: 'Example', url: 'https://example.com/', snippet: 'Summary' }]

test('AnySearch extraction shares the fixed provider proxy and strips arbitrary fetch options', async () => {
  const response = await proxySearch(
    jsonRequest(
      { url: 'https://example.org/article#part' },
      { Authorization: 'Bearer extract-key' }
    ),
    'anysearch-extract',
    async (url, init) => {
      assert.equal(url, 'https://api.anysearch.com/v1/extract')
      assert.deepEqual(JSON.parse(init.body), { url: 'https://example.org/article' })
      assert.equal(init.headers.get('Authorization'), 'Bearer extract-key')
      assert.equal(init.headers.get('Cookie'), null)
      assert.equal(init.redirect, 'manual')
      return Response.json({
        code: 0,
        data: { title: 'Article', url: 'https://example.org/article', content: 'Body' },
      })
    }
  )
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('X-Search-Proxy'), '1')
  assert.equal((await response.json()).data.content, 'Body')
  for (const url of ['http://localhost:8080', 'http://169.254.169.254', 'javascript:alert(1)']) {
    const rejected = await proxySearch(jsonRequest({ url }), 'anysearch-extract', () =>
      assert.fail('Must not fetch')
    )
    assert.equal(rejected.status, 400)
  }
})

test('legacy action=extract on the search path still reaches the extract endpoint', async () => {
  const response = await proxySearch(
    jsonRequest({ action: 'extract', url: 'https://example.org/a' }),
    'anysearch',
    async (url) => {
      assert.equal(url, 'https://api.anysearch.com/v1/extract')
      return Response.json({ ok: true })
    }
  )
  assert.equal(response.status, 200)
})

test('AnySearch forwards only a validated query and its own key to the fixed upstream', async () => {
  const response = await proxySearch(
    jsonRequest(
      { query: ' 北京天气 ', max_results: 30, url: 'https://wrong.invalid', apiKey: 'ignored' },
      {
        Authorization: 'Bearer search-test-key',
        Cookie: 'session=test',
      }
    ),
    'anysearch',
    async (url, request) => {
      assert.equal(url, 'https://api.anysearch.com/v1/search')
      assert.deepEqual(JSON.parse(request.body), { query: '北京天气', max_results: 10 })
      assert.equal(request.headers.get('Authorization'), 'Bearer search-test-key')
      assert.equal(request.headers.get('Cookie'), null)
      assert.equal(request.headers.get('Origin'), null)
      assert.equal(request.redirect, 'manual')
      return Response.json(
        { results: sampleResults },
        { headers: { 'Set-Cookie': 'upstream=secret' } }
      )
    }
  )
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  assert.equal(response.headers.get('Set-Cookie'), null)
  assert.deepEqual(await response.json(), { results: sampleResults })
})

test('Bing forwards only RSS parameters and never forwards credentials', async () => {
  const request = new Request(
    `${origin}/api/search/bing?q=${encodeURIComponent('北京 & 天气')}&count=1&url=https://wrong.invalid`,
    {
      headers: { Authorization: 'Bearer unrelated-key', Cookie: 'session=test' },
    }
  )
  const response = await proxySearch(request, 'bing', async (url, upstream) => {
    const endpoint = new URL(url)
    assert.equal(endpoint.origin, 'https://cn.bing.com')
    assert.deepEqual(Object.fromEntries(endpoint.searchParams), {
      q: '北京 & 天气',
      format: 'rss',
      count: '5',
      mkt: 'zh-CN',
    })
    assert.equal(upstream.method, 'GET')
    assert.equal(upstream.headers.get('Authorization'), null)
    assert.equal(upstream.headers.get('Cookie'), null)
    return new Response('<rss><channel></channel></rss>', {
      headers: { 'Content-Type': 'text/xml' },
    })
  })
  assert.equal(response.headers.get('Content-Type'), 'text/xml')
  assert.match(await response.text(), /<rss>/)
})

test('proxy rejects unsupported providers, cross-site requests, wrong methods, and invalid input', async () => {
  const unexpectedFetch = () => assert.fail('Invalid request must not reach an upstream')
  const cases = [
    [jsonRequest({ query: 'ok' }), 'exa', 404],
    [jsonRequest({ query: 'ok' }), 'https://wrong.invalid', 404],
    [jsonRequest({ query: 'ok' }, { Origin: 'https://other.invalid' }), 'anysearch', 403],
    [jsonRequest({ query: 'ok' }, { 'Sec-Fetch-Site': 'cross-site' }), 'anysearch', 403],
    [new Request(`${origin}/api/search/anysearch`), 'anysearch', 405],
    [jsonRequest({ query: '' }), 'anysearch', 400],
    [jsonRequest({ query: 'ok', max_results: 'invalid' }), 'anysearch', 400],
    [jsonRequest({ query: 'ok' }, { 'Content-Type': 'text/plain' }), 'anysearch', 415],
    [jsonRequest({ query: 'ok' }, { Authorization: 'Basic secret' }), 'anysearch', 400],
    [jsonRequest({ query: 'x'.repeat(17000) }), 'anysearch', 413],
    [new Request(`${origin}/api/search/bing?q=ok&count=bad`), 'bing', 400],
  ]
  for (const [request, provider, status] of cases) {
    assert.equal((await proxySearch(request, provider, unexpectedFetch)).status, status)
  }
})

test('Pages proxy allows a configured Capacitor origin and answers only supported preflights', async () => {
  const capacitorOrigin = 'https://localhost'
  const preflight = new Request(`${origin}/api/search/anysearch`, {
    method: 'OPTIONS',
    headers: {
      Origin: capacitorOrigin,
      'Sec-Fetch-Site': 'cross-site',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  })
  const result = await proxySearch(preflight, 'anysearch', undefined, [capacitorOrigin])
  assert.equal(result.status, 204)
  assert.equal(result.headers.get('Access-Control-Allow-Origin'), capacitorOrigin)
  assert.equal(result.headers.get('Access-Control-Allow-Methods'), 'GET, POST, OPTIONS')
  assert.equal(result.headers.get('Access-Control-Allow-Headers'), 'Authorization, Content-Type')

  const rejectedPreflight = await proxySearch(
    new Request(`${origin}/api/search/anysearch`, {
      method: 'OPTIONS',
      headers: {
        Origin: capacitorOrigin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'x-unexpected-header',
      },
    }),
    'anysearch',
    undefined,
    [capacitorOrigin]
  )
  assert.equal(rejectedPreflight.status, 403)

  const appRequest = jsonRequest({ query: 'ok' }, {
    Origin: capacitorOrigin,
    'Sec-Fetch-Site': 'cross-site',
  })
  const response = await proxySearch(
    appRequest,
    'anysearch',
    async () => Response.json({ results: sampleResults }),
    [capacitorOrigin]
  )
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), capacitorOrigin)
})

test('proxy preserves quota errors without exposing upstream bodies or following redirects', async () => {
  for (const status of [401, 402, 429, 500]) {
    const response = await proxySearch(
      jsonRequest({ query: 'ok' }),
      'anysearch',
      async () => new Response('secret upstream error detail', { status })
    )
    assert.equal(response.status, status)
    assert.doesNotMatch(await response.text(), /secret/)
  }
  const redirected = await proxySearch(
    jsonRequest({ query: 'ok' }),
    'anysearch',
    async () => new Response(null, { status: 302, headers: { Location: 'https://wrong.invalid' } })
  )
  assert.equal(redirected.status, 502)
  const failed = await proxySearch(jsonRequest({ query: 'ok' }), 'anysearch', async () => {
    throw new Error('private network detail')
  })
  assert.equal(failed.status, 502)
  assert.doesNotMatch(await failed.text(), /private/)
})

test('only Bing and AnySearch use same-origin endpoints on an HTTPS deployment', async () => {
  const previousLocation = globalThis.location
  globalThis.location = new URL(origin)
  try {
    const anysearch = await searchWeb(
      'query',
      { provider: 'anysearch', maxResults: 8 },
      new AbortController().signal,
      (url, init) => {
        assert.equal(url, '/api/search/anysearch')
        return proxySearch(new Request(new URL(url, origin), init), 'anysearch', async () =>
          Response.json({ results: sampleResults })
        )
      }
    )
    assert.deepEqual(anysearch, sampleResults)

    const bing = await searchWeb(
      '北京天气',
      { provider: 'bing', maxResults: 8 },
      new AbortController().signal,
      (url, init) => {
        assert.ok(url.startsWith('/api/search/bing?'))
        return proxySearch(
          new Request(new URL(url, origin), init),
          'bing',
          async () =>
            new Response(
              '<rss><channel><item><title>Example</title><link>https://example.com/</link><description>Summary</description></item></channel></rss>'
            )
        )
      }
    )
    assert.deepEqual(bing, sampleResults)

    for (const [provider, endpoint, payload] of [
      [
        'exa',
        'https://mcp.exa.ai/mcp?tools=web_search_exa',
        { jsonrpc: '2.0', id: 1, result: { content: [] } },
      ],
      ['firecrawl', 'https://api.firecrawl.dev/v2/search', { data: { web: [] } }],
    ]) {
      await searchWeb(
        'query',
        { provider, maxResults: 8 },
        new AbortController().signal,
        async (url) => {
          assert.equal(url, endpoint)
          return Response.json(payload)
        }
      )
    }
    await assert.rejects(
      searchWeb(
        'query',
        { provider: 'anysearch', maxResults: 8 },
        new AbortController().signal,
        async () =>
          new Response('<html>Static fallback</html>', { headers: { 'Content-Type': 'text/html' } })
      ),
      (error) => error.message === 'webSearchProxyUnavailable'
    )
  } finally {
    if (previousLocation === undefined) delete globalThis.location
    else globalThis.location = previousLocation
  }
})

test('the uploadable Pages Worker serves static assets and handles only the search routes', async () => {
  const originalFetch = globalThis.fetch
  let assetRequests = 0
  const env = {
    ASSETS: {
      fetch: async () => {
        assetRequests += 1
        return new Response('Static asset')
      },
    },
  }
  globalThis.fetch = async (url) => {
    assert.equal(url, 'https://api.anysearch.com/v1/search')
    return Response.json({ results: sampleResults })
  }
  try {
    const result = await pagesWorker.fetch(jsonRequest({ query: 'weather' }), env)
    assert.deepEqual(await result.json(), { results: sampleResults })
    assert.equal(assetRequests, 0)
    const appRequest = jsonRequest(
      { query: 'weather' },
      { Origin: 'https://localhost', 'Sec-Fetch-Site': 'cross-site' }
    )
    const appResponse = await pagesWorker.fetch(appRequest, {
      ...env,
      CAPACITOR_ALLOWED_ORIGINS: 'https://localhost',
    })
    assert.equal(appResponse.headers.get('Access-Control-Allow-Origin'), 'https://localhost')
    for (const pathname of ['/', '/static/app.js', '/api/search/exa', '/api/search/bing-extra']) {
      const response = await pagesWorker.fetch(new Request(`${origin}${pathname}`), env)
      assert.equal(await response.text(), 'Static asset')
    }
    assert.equal(assetRequests, 4)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('the Pages Worker routes the extract path to the extract upstream', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    assert.equal(url, 'https://api.anysearch.com/v1/extract')
    return Response.json({ ok: true })
  }
  try {
    const request = new Request(`${origin}/api/search/anysearch/extract`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com' }),
    })
    const response = await pagesWorker.fetch(request, {
      ASSETS: { fetch: async () => new Response('Static asset') },
    })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('X-Search-Proxy'), '1')
    assert.deepEqual(await response.json(), { ok: true })
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('the development HTTP server runs the same handler and leaves static paths alone', async () => {
  const originalFetch = globalThis.fetch
  const server = createServer((request, response) => {
    void searchProxyMiddleware(request, response, (error) => {
      response.statusCode = error ? 500 : 200
      response.end(error ? 'Middleware error' : 'Static page')
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  const localOrigin = `http://127.0.0.1:${address.port}`
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://api.anysearch.com/v1/search')
    assert.equal(init.headers.get('Authorization'), 'Bearer local-test-key')
    assert.deepEqual(JSON.parse(init.body), { query: 'weather', max_results: 8 })
    return Response.json({ results: sampleResults })
  }
  try {
    const result = await originalFetch(`${localOrigin}/api/search/anysearch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: localOrigin,
        Authorization: 'Bearer local-test-key',
      },
      body: JSON.stringify({ query: 'weather' }),
    })
    assert.equal(result.status, 200)
    assert.equal(result.headers.get('X-Search-Proxy'), '1')
    assert.deepEqual(await result.json(), { results: sampleResults })
    assert.equal(await (await originalFetch(`${localOrigin}/static/app.js`)).text(), 'Static page')
  } finally {
    globalThis.fetch = originalFetch
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})
