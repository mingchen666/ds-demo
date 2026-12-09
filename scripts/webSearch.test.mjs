import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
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

const { formatSearchContext, searchWeb } = await import('../src/services/search/webSearch.ts')
const { getAvailableSearchExecution, getSavedSearchProviderMode, resolveSearchExecution } =
  await import('../src/services/search/config.ts')

const options = { provider: 'anysearch', maxResults: 5 }
const response = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

test('AnySearch uses its fixed endpoint and parses results for safe context', async () => {
  const results = await searchWeb('latest news', options, new AbortController().signal, async (url) => {
    assert.equal(url, 'https://api.anysearch.com/v1/search')
    return response({
      data: {
        results: [
          { title: 'Example', url: 'https://example.com/a', snippet: 'Summary' },
          { title: 'Bad', url: 'javascript:alert(1)', snippet: 'Ignored' },
        ],
      },
    })
  })
  assert.deepEqual(results, [
    { title: 'Example', url: 'https://example.com/a', snippet: 'Summary' },
  ])
  assert.match(formatSearchContext('latest news', results), /https:\/\/example\.com\/a/)
})

test('Firecrawl search uses the keyless endpoint and maps web results', async () => {
  let requestedUrl
  let requestedHeaders
  let requestedBody
  const results = await searchWeb(
    'latest news',
    { ...options, provider: 'firecrawl' },
    new AbortController().signal,
    async (url, request) => {
      requestedUrl = url
      requestedHeaders = request.headers
      requestedBody = JSON.parse(request.body)
      return response({
        success: true,
        data: {
          web: [
            {
              title: 'Example',
              url: 'https://example.com/a',
              description: 'Summary',
            },
          ],
        },
      })
    }
  )

  assert.equal(requestedUrl, 'https://api.firecrawl.dev/v2/search')
  assert.equal(requestedHeaders.Authorization, undefined)
  assert.deepEqual(requestedBody, { query: 'latest news', limit: 5 })
  assert.deepEqual(results, [
    { title: 'Example', url: 'https://example.com/a', snippet: 'Summary' },
  ])
})

const exaOptions = { provider: 'exa', maxResults: 8 }
const exaResult = {
  jsonrpc: '2.0',
  id: 1,
  result: {
    content: [{ type: 'text', text: [
      'Title: 北京市气象局',
      'URL: https://bj.cma.gov.cn/',
      'Published: N/A',
      'Author: N/A',
      'Highlights:',
      '北京天气预报。',
      '',
      'Title: 国家气象中心',
      'URL: https://www.nmc.cn/',
      'Published: N/A',
      'Text: 全国天气预报。',
      '',
      'Title: Invalid source',
      'URL: javascript:alert(1)',
      'Highlights: Ignore this.',
    ].join('\n') }],
  },
}
const expectedExaResults = [
  { title: '北京市气象局', url: 'https://bj.cma.gov.cn/', snippet: '北京天气预报。' },
  { title: '国家气象中心', url: 'https://www.nmc.cn/', snippet: '全国天气预报。' },
]

test('Exa calls the hosted MCP without credentials and normalizes JSON results', async () => {
  const controller = new AbortController()
  const results = await searchWeb('北京天气', { ...exaOptions, apiKey: 'unrelated-key' }, controller.signal,
    async (url, request) => {
      assert.equal(url, 'https://mcp.exa.ai/mcp?tools=web_search_exa')
      assert.equal(request.signal, controller.signal)
      assert.equal(request.headers.Authorization, undefined)
      assert.equal(request.headers['x-api-key'], undefined)
      assert.equal(request.headers.Accept, 'application/json, text/event-stream')
      assert.deepEqual(JSON.parse(request.body), {
        jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'web_search_exa', arguments: { query: '北京天气', objective: '北京天气', numResults: 8 } },
      })
      return response(exaResult)
    })
  assert.deepEqual(results, expectedExaResults)
})

test('Exa handles split SSE frames, ignores notifications, and closes the stream', async () => {
  const encoder = new TextEncoder()
  const data = encoder.encode([
    ': keep-alive', '',
    `data: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress' })}`, '',
    `data: ${JSON.stringify(exaResult)}`, '', '',
  ].join('\r\n'))
  let cancelled = false
  const stream = new ReadableStream({
    start(controller) {
      for (let offset = 0; offset < data.length; offset += 7) {
        controller.enqueue(data.slice(offset, offset + 7))
      }
    },
    cancel() { cancelled = true },
  })
  const results = await searchWeb('北京天气', exaOptions, new AbortController().signal, async () =>
    new Response(stream, { headers: { 'content-type': 'text/event-stream' } }))
  assert.deepEqual(results, expectedExaResults)
  assert.equal(cancelled, true)
})

test('Exa maps MCP rate limits and rejects malformed results', async () => {
  await assert.rejects(
    searchWeb('query', exaOptions, new AbortController().signal, async () => response({
      jsonrpc: '2.0', id: 1, result: { isError: true, content: [{ type: 'text', text: '429 rate limit exceeded' }] },
    })),
    (error) => error.message === 'webSearchRateLimited'
  )
  for (const payload of [null, {}, { jsonrpc: '2.0', id: 1, result: {} }]) {
    await assert.rejects(
      searchWeb('query', exaOptions, new AbortController().signal, async () => response(payload)),
      (error) => error.message === 'webSearchInvalidResponse'
    )
  }
  const results = await searchWeb('query', exaOptions, new AbortController().signal, async () =>
    response({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'No results found' }] } }))
  assert.deepEqual(results, [])
})

test('Exa preserves cancellation while reading the MCP stream', async () => {
  const controller = new AbortController()
  const stream = new ReadableStream()
  await assert.rejects(
    searchWeb('query', exaOptions, controller.signal, async () => {
      queueMicrotask(() => controller.abort())
      return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
    }),
    (error) => error.name === 'AbortError'
  )
})

test('Bing uses the public Chinese RSS search and decodes sources without credentials', async () => {
  const results = await searchWeb('北京 天气 & 预报', { provider: 'bing', maxResults: 5, apiKey: 'unrelated-key' },
    new AbortController().signal, async (url, request) => {
      const endpoint = new URL(url)
      assert.equal(endpoint.origin, 'https://cn.bing.com')
      assert.equal(endpoint.pathname, '/search')
      assert.equal(endpoint.searchParams.get('q'), '北京 天气 & 预报')
      assert.equal(endpoint.searchParams.get('format'), 'rss')
      assert.equal(endpoint.searchParams.get('mkt'), 'zh-CN')
      assert.equal(request.method, 'GET')
      assert.equal(request.headers, undefined)
      assert.equal(request.body, undefined)
      return new Response(`<?xml version="1.0" encoding="utf-8"?>
        <rss version="2.0"><channel><title>Bing</title>
          <item><title>&#x5317;&#20140; &amp; Weather</title>
            <link>https://example.com/?q=weather&amp;lang=zh</link>
            <description>Today &lt; 20°C &quot;Cloudy&quot;</description></item>
          <item><title><![CDATA[气象预报]]></title><link>https://example.org/</link>
            <description><![CDATA[天气晴，微风。]]></description></item>
          <item><title>Unsafe</title><link>javascript:alert(1)</link><description>Ignore</description></item>
        </channel></rss>`, { headers: { 'content-type': 'text/xml' } })
    })
  assert.deepEqual(results, [
    { title: '北京 & Weather', url: 'https://example.com/?q=weather&lang=zh', snippet: 'Today < 20°C "Cloudy"' },
    { title: '气象预报', url: 'https://example.org/', snippet: '天气晴，微风。' },
  ])
})

test('Bing explains browser fetch failures and rejects HTML challenge pages', async () => {
  const bingOptions = { provider: 'bing', maxResults: 8 }
  await assert.rejects(
    searchWeb('query', bingOptions, new AbortController().signal, async () => { throw new TypeError('Failed to fetch') }),
    (error) => error.message === 'webSearchBingNetworkError'
  )
  await assert.rejects(
    searchWeb('query', bingOptions, new AbortController().signal, async () => new Response('<html>Verify you are human</html>')),
    (error) => error.message === 'webSearchInvalidResponse'
  )
  await assert.rejects(
    searchWeb('query', bingOptions, new AbortController().signal, async () => new Response('Too many requests', { status: 429 })),
    (error) => error.message === 'webSearchRateLimited'
  )
})

test('search result count is clamped to 5-10 per request', async () => {
  const results = Array.from({ length: 12 }, (_, index) => ({
    title: `Result ${index + 1}`,
    url: `https://example.com/${index + 1}`,
    snippet: `Summary ${index + 1}`,
  }))
  let requestedCount
  const responseResults = await searchWeb(
    'query',
    { ...options, maxResults: 1 },
    new AbortController().signal,
    async (_url, request) => {
      requestedCount = JSON.parse(request.body).max_results
      return response({ results })
    }
  )

  assert.equal(requestedCount, 5)
  assert.equal(responseResults.length, 5)

  let upperRequestedCount
  const upperResults = await searchWeb(
    'query',
    { ...options, maxResults: 20 },
    new AbortController().signal,
    async (_url, request) => {
      upperRequestedCount = JSON.parse(request.body).max_results
      return response({ results })
    }
  )
  assert.equal(upperRequestedCount, 10)
  assert.equal(upperResults.length, 10)
})

test('search maps quota and rate-limit responses to stable errors', async () => {
  await assert.rejects(
    searchWeb('x', options, new AbortController().signal, async () => response({}, 402)),
    /quota/i
  )
  await assert.rejects(
    searchWeb('x', options, new AbortController().signal, async () => response({}, 429)),
    (error) => error?.message === 'webSearchRateLimited'
  )
})

test('search execution chooses native or on-demand tool loops without forced pre-search', () => {
  assert.equal(resolveSearchExecution('deepseek', true), 'native')
  assert.equal(resolveSearchExecution('anysearch', true), 'tool-loop')
  assert.equal(resolveSearchExecution('anysearch', false, true), 'tool-loop')
  assert.equal(resolveSearchExecution('exa', true), 'tool-loop')
  assert.equal(resolveSearchExecution('exa', false, true), 'tool-loop')
  assert.equal(resolveSearchExecution('bing', true), 'tool-loop')
  assert.equal(resolveSearchExecution('bing', false, true), 'tool-loop')
  assert.equal(resolveSearchExecution('deepseek', false), 'none')
  assert.equal(resolveSearchExecution('off', true), 'none')
  assert.equal(resolveSearchExecution('anysearch', false, false), 'none')
})

test('search availability honors the global switch and explicit search provider', () => {
  const settings = { search: true, searchProviderMode: 'deepseek' }
  assert.equal(getAvailableSearchExecution(settings, true, false), 'native')
  assert.equal(getAvailableSearchExecution(settings, false, true), 'none')
  assert.equal(getAvailableSearchExecution({ ...settings, search: false }, true, true), 'none')
  assert.equal(
    getAvailableSearchExecution({ ...settings, searchProviderMode: 'off' }, true, true),
    'none'
  )
  assert.equal(
    getAvailableSearchExecution({ ...settings, searchProviderMode: 'anysearch' }, true, true),
    'tool-loop'
  )
  assert.equal(
    getAvailableSearchExecution(
      { ...settings, searchProviderMode: 'firecrawl' },
      false,
      true
    ),
    'tool-loop'
  )
})

test('old automatic requests keep native search but cannot fall back to external search', () => {
  assert.equal(getSavedSearchProviderMode('auto', true), 'deepseek')
  assert.equal(getSavedSearchProviderMode('auto', false), 'off')
  assert.equal(getSavedSearchProviderMode('custom', true), 'off')
  assert.equal(getSavedSearchProviderMode('custom', false), 'off')
  assert.equal(getSavedSearchProviderMode('anysearch', false), 'anysearch')
  assert.equal(getSavedSearchProviderMode('exa', false), 'exa')
  assert.equal(getSavedSearchProviderMode('bing', false), 'bing')
})
