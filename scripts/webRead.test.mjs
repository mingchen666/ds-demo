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

const { readWebPage, MAX_READ_CHARACTERS } = await import('../src/services/search/webRead.ts')
const { normalizeWebUrl } = await import('../src/services/search/webUrl.ts')
const { SearchToolLoop, compactSearchToolMessages } =
  await import('../src/services/chat/searchToolLoop.ts')
const { WebSearchError } = await import('../src/services/search/webSearch.ts')
const { getClientWebTools } = await import('../src/services/search/webTools.ts')
const signal = () => new AbortController().signal
const page = {
  url: 'https://example.org/article',
  title: 'Article',
  content: 'Full article body.',
  truncated: false,
}
const readCall = (url = page.url) => ({
  type: 'tool_use',
  id: 'read-1',
  name: 'read_url',
  input: { url },
})

test('reading only accepts public HTTP URLs without credentials and strips fragment identifiers', () => {
  assert.equal(normalizeWebUrl(`${page.url}#section`), page.url)
  for (const url of [
    'javascript:alert(1)',
    'file:///etc/passwd',
    'https://user:secret@example.org',
    'http://localhost:3000',
    'http://sub.localhost',
    'http://10.0.0.1',
    'http://127.1',
    'http://0x7f000001',
    'http://169.254.169.254/latest',
    'http://172.16.0.1',
    'http://192.168.1.1',
    'http://100.64.0.1',
    'http://[::1]',
    'http://[::ffff:127.0.0.1]',
  ])
    assert.equal(normalizeWebUrl(url), undefined, url)
})

test('AnySearch extracts only the requested URL with its own optional key', async () => {
  const result = await readWebPage(
    page.url,
    { provider: 'anysearch', apiKey: 'extract-key' },
    signal(),
    async (url, init) => {
      assert.equal(url, 'https://api.anysearch.com/v1/extract')
      assert.deepEqual(JSON.parse(init.body), { url: page.url })
      assert.equal(init.headers.Authorization, 'Bearer extract-key')
      return Response.json({ code: 0, data: page })
    }
  )
  assert.deepEqual(result, page)
})

test('Firecrawl requests main-content Markdown and checks the target page status', async () => {
  const result = await readWebPage(
    page.url,
    { provider: 'firecrawl' },
    signal(),
    async (url, init) => {
      assert.equal(url, 'https://api.firecrawl.dev/v2/scrape')
      assert.deepEqual(JSON.parse(init.body), {
        url: page.url,
        formats: ['markdown'],
        onlyMainContent: true,
        timeout: 30000,
      })
      assert.equal(init.headers.Authorization, undefined)
      return Response.json({
        success: true,
        data: { markdown: page.content, metadata: { title: page.title, statusCode: 200 } },
      })
    }
  )
  assert.deepEqual(result, page)
  await assert.rejects(
    readWebPage(page.url, { provider: 'firecrawl' }, signal(), async () =>
      Response.json({
        success: true,
        data: { markdown: 'Forbidden', metadata: { statusCode: 403 } },
      })
    ),
    (error) => error.status === 422
  )
})

for (const streaming of [false, true]) {
  test(`Exa keyless fetch parses ${streaming ? 'SSE' : 'JSON'} and uses the documented URL list`, async () => {
    const result = await readWebPage(
      page.url,
      { provider: 'exa', apiKey: 'ignored-key' },
      signal(),
      async (url, init) => {
        assert.equal(url, 'https://mcp.exa.ai/mcp?tools=web_fetch_exa')
        assert.equal(init.headers.Authorization, undefined)
        assert.deepEqual(JSON.parse(init.body), {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'web_fetch_exa',
            arguments: { urls: [page.url], maxCharacters: MAX_READ_CHARACTERS },
          },
        })
        const payload = {
          jsonrpc: '2.0',
          id: 1,
          result: {
            content: [{ type: 'text', text: `# Article\nURL: ${page.url}\n\n${page.content}` }],
          },
        }
        return streaming
          ? new Response(`data: ${JSON.stringify(payload)}\n\n`, {
              headers: { 'Content-Type': 'text/event-stream' },
            })
          : Response.json(payload)
      }
    )
    assert.equal(result.title, 'Article')
    assert.ok(result.content.includes(page.content))
  })
}

test('Bing and private URLs fail before any network request', async () => {
  for (const [url, provider] of [
    [page.url, 'bing'],
    ['http://127.0.0.1', 'anysearch'],
  ]) {
    await assert.rejects(
      readWebPage(url, { provider }, signal(), () => assert.fail('Must not fetch'))
    )
  }
  assert.deepEqual(getClientWebTools(false, false), [])
  assert.deepEqual(
    getClientWebTools(false, true).map((tool) => tool.name),
    ['read_url']
  )
})

test('read errors never expose generated credentials or treat an error page as article content', async () => {
  for (const status of [401, 402, 429]) {
    await assert.rejects(
      readWebPage(
        page.url,
        { provider: 'anysearch' },
        signal(),
        async () => new Response('secret credentials in upstream body', { status })
      ),
      (error) => {
        assert.equal(error.status, status)
        assert.ok(!error.message.includes('secret'))
        return true
      }
    )
  }
  await assert.rejects(
    readWebPage(page.url, { provider: 'anysearch' }, signal(), async () =>
      Response.json({ code: 0, data: { title: 'Empty', content: '' } })
    ),
    (error) => error.status === 422
  )
  await assert.rejects(
    readWebPage(page.url, { provider: 'exa' }, signal(), async () =>
      Response.json({
        jsonrpc: '2.0',
        id: 1,
        result: { isError: true, content: [{ type: 'text', text: '429 rate limit' }] },
      })
    ),
    (error) => error.status === 429
  )
})

test('long articles are bounded and explicitly marked as truncated', async () => {
  const result = await readWebPage(page.url, { provider: 'anysearch' }, signal(), async () =>
    Response.json({ data: { ...page, content: '正文'.repeat(10000) } })
  )
  assert.equal(result.content.length, MAX_READ_CHARACTERS)
  assert.equal(result.truncated, true)
  await assert.rejects(
    readWebPage(page.url, { provider: 'anysearch' }, signal(), async () =>
      Response.json({ data: { ...page, content: 'x'.repeat(2_100_000) } })
    )
  )
})

test('cancelling reading preserves AbortError while waiting for a response body', async () => {
  const controller = new AbortController()
  await assert.rejects(
    readWebPage(page.url, { provider: 'anysearch' }, controller.signal, async () => {
      queueMicrotask(() => controller.abort())
      return new Response(new ReadableStream(), { headers: { 'Content-Type': 'application/json' } })
    }),
    { name: 'AbortError' }
  )
})

test('reads deduplicate canonical URLs, have their own five-call budget and preserve searches', async () => {
  const loop = new SearchToolLoop(true)
  let reads = 0
  const read = async (url) => {
    reads += 1
    return { ...page, url }
  }
  const first = await loop.executeRead(readCall(), read, signal())
  const duplicate = await loop.executeRead(readCall(`${page.url}#section`), read, signal())
  assert.equal(loop.result(duplicate).cached, true)
  assert.equal(reads, 1)
  for (let index = 1; index < 5; index += 1)
    await loop.executeRead(readCall(`${page.url}/${index}`), read, signal())
  assert.equal(loop.readEnabled, false)
  assert.equal(loop.searchEnabled, true)
  assert.equal(loop.result(first).remaining_reads, 0)
  const extra = await loop.executeRead(readCall(`${page.url}/extra`), read, signal())
  assert.equal(loop.result(extra).error, 'read_limit_reached')
  assert.equal(reads, 5)
})

test('one unavailable page does not disable reading another page or searching', async () => {
  const loop = new SearchToolLoop(true)
  const failed = await loop.executeRead(
    readCall(),
    async () => {
      throw new WebSearchError('http', 'webReadRequestFailed', 404)
    },
    signal()
  )
  assert.equal(loop.result(failed).error, 'page_unavailable')
  assert.equal(loop.enabled, true)
  const next = await loop.executeRead(
    readCall(`${page.url}/next`),
    async (url) => ({ ...page, url }),
    signal()
  )
  assert.ok(loop.result(next).page)
})

test('context compaction bounds article bodies without losing URL or tool-call identity', () => {
  const original = {
    role: 'tool',
    name: 'read_url',
    tool_call_id: 'read-1',
    content: JSON.stringify({ page: { ...page, content: 'text'.repeat(4000) } }),
  }
  const [compacted] = compactSearchToolMessages([original], 300)
  const result = JSON.parse(compacted.content)
  assert.equal(result.page.url, page.url)
  assert.equal(result.page.content.length, 1200)
  assert.equal(result.page.truncated, true)
  assert.equal(compacted.tool_call_id, 'read-1')
  assert.equal(JSON.parse(original.content).page.content.length, 16000)
})

test('combined search and reading stop at ten actual calls and reuse failed-page outcomes', async () => {
  const loop = new SearchToolLoop(true)
  let requests = 0
  const failedUrl = `${page.url}/missing`
  const failure = await loop.executeRead(
    readCall(failedUrl),
    async () => {
      requests += 1
      throw new WebSearchError('http', 'webReadRequestFailed', 422)
    },
    signal()
  )
  const repeated = await loop.executeRead(
    readCall(failedUrl),
    () => assert.fail('Failed pages must be cached'),
    signal()
  )
  assert.equal(loop.result(failure).error, 'page_unavailable')
  assert.equal(loop.result(repeated).cached, true)
  for (let index = 1; index < 5; index += 1)
    await loop.executeRead(
      readCall(`${page.url}/${index}`),
      async (url) => {
        requests += 1
        return { ...page, url }
      },
      signal()
    )
  for (let index = 0; index < 5; index += 1)
    await loop.execute(
      {
        type: 'tool_use',
        id: `search-${index}`,
        name: 'web_search',
        input: { query: `query ${index}` },
      },
      async () => {
        requests += 1
        return []
      },
      signal()
    )
  assert.equal(requests, 10)
  assert.equal(loop.totalCalls, 10)
  assert.equal(loop.enabled, false)
})
