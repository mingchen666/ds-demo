import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { beforeEach, test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { savedSessions } from './helpers/session-title-db.mjs'

globalThis.__API_ORIGIN__ = 'https://deepseek.example.invalid'
globalThis.document = { visibilityState: 'hidden' }
globalThis.cancelAnimationFrame = () => {}

const sourceRoot = new URL('../src/', import.meta.url).href
const databaseUrl = new URL('services/chat/db.js', sourceRoot).href
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL) {
      const url = new URL(specifier, context.parentURL)
      if (url.href === databaseUrl) {
        return {
          url: new URL('./helpers/session-title-db.mjs', import.meta.url).href,
          shortCircuit: true,
        }
      }
      if (url.href.startsWith(sourceRoot) && url.pathname.endsWith('.js')) {
        url.pathname = url.pathname.slice(0, -3) + '.ts'
        if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true }
      }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url.startsWith(sourceRoot) && url.endsWith('.ts')) {
      return {
        format: 'module',
        source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'), {
          mode: 'transform',
        }),
        shortCircuit: true,
      }
    }
    return nextLoad(url, context)
  },
})

const { SearchToolLoop, compactSearchToolMessages } =
  await import('../src/services/chat/searchToolLoop.js')
const { WebSearchError } = await import('../src/services/search/webSearch.js')
const { withInlineAnthropicImages } = await import('../src/services/api/adapters/anthropic.js')
const { buildBudgetedContext } = await import('../src/services/chat/context.js')
const { useChatStore, sendMessage, setSessionSearch, stopReply } =
  await import('../src/services/chat/store.js')
const { setDraftText } = await import('../src/services/chat/drafts.js')
const { useProviders } = await import('../src/services/providers/store.js')
const { useMemoryStore } = await import('../src/services/memory/store.js')
const { useSettings } = await import('../src/services/settings.js')
const { buildReplyView, getAreaTitle } = await import('../src/services/chat/view.js')
const { applyEvent, canContinueReply, settleReply } = await import('../src/services/chat/reply.js')
const { readMessageEvent } = await import('../src/services/api/parseEvent.js')
const { closeSearchPanel, toggleSearchPanel, updateSearchPanel, useSearchPanel } =
  await import('../src/components/search/searchPanelState.js')
const initialState = useChatStore.getState()
const initialSettings = useSettings.getState()
const signal = () => new AbortController().signal
const result = { title: 'Example', url: 'https://example.org', snippet: 'Evidence' }
const call = (query, id = query) => ({ type: 'tool_use', id, name: 'web_search', input: { query } })
const toolCall = (query, id = query) => ({
  id,
  type: 'function',
  function: { name: 'web_search', arguments: JSON.stringify({ query }) },
})
const stream = (delta, finish_reason = 'stop') =>
  new Response(`data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\n`, {
    headers: { 'Content-Type': 'text/event-stream' },
  })

beforeEach(() => {
  savedSessions.clear()
  useChatStore.setState({ ...initialState, ready: true })
  useSettings.setState({
    ...initialSettings,
    thinking: false,
    search: true,
    searchProviderMode: 'anysearch',
  })
  useMemoryStore.setState({ ready: true, enabled: false })
  useProviders.setState({
    selectedModelId: 'profile',
    providers: [
      {
        id: 'provider',
        protocol: 'openai-chat',
        baseUrl: 'https://model.invalid/v1',
        apiKey: String(123),
        enabled: true,
      },
    ],
    models: [
      {
        id: 'profile',
        providerId: 'provider',
        model: 'test-model',
        capabilities: [],
        contextLength: 8192,
        maxTokens: 1024,
      },
    ],
  })
})

const startChat = async (searchRequested = true) => {
  setSessionSearch(null, searchRequested)
  setDraftText(null, '请查一下近期的咖啡店经营资料。')
  assert.equal(sendMessage(null), true)
  const id = useChatStore.getState().activeId
  for (let attempt = 0; attempt < 100; attempt += 1) {
    await setImmediate()
    if (!useChatStore.getState().streaming[id]) {
      return { id, reply: useChatStore.getState().sessionCache[id].messages.at(-1) }
    }
  }
  assert.fail('Search chat did not finish')
}

test('empty searches permit reformulation and duplicate failures do not hit the service again', async () => {
  const loop = new SearchToolLoop()
  let requests = 0
  const empty = await loop.execute(
    call('coffee shops'),
    async () => {
      requests += 1
      return []
    },
    signal()
  )
  assert.equal(loop.result(empty).status, 'no_results')
  assert.equal(loop.enabled, true)
  const failedSearch = async () => {
    requests += 1
    throw new WebSearchError('network', 'webSearchNetworkError')
  }
  const failed = await loop.execute(call('coffee prices'), failedSearch, signal())
  const cached = await loop.execute(call('  COFFEE   prices  '), failedSearch, signal())
  assert.equal(cached.cached, true)
  assert.equal(loop.result(cached).error, loop.result(failed).error)
  assert.equal(requests, 2)
  await loop.execute(call('coffee costs'), failedSearch, signal())
  assert.equal(loop.enabled, false)
  assert.equal(loop.stopReason, 'repeated_search_failure')
})

test('cancelling an in-flight search exits instead of becoming a recoverable search error', async () => {
  const loop = new SearchToolLoop()
  const controller = new AbortController()
  await assert.rejects(
    loop.execute(
      call('coffee'),
      async () => {
        controller.abort()
        throw new Error('interrupted')
      },
      controller.signal
    ),
    { name: 'AbortError' }
  )
})

test('compacting request results preserves source URLs, tool IDs and original evidence', () => {
  const messages = [
    { role: 'assistant', content: null, tool_calls: [toolCall('coffee', 'call-1')] },
    {
      role: 'tool',
      tool_call_id: 'call-1',
      name: 'web_search',
      content: JSON.stringify({ results: [result] }),
    },
  ]
  const compacted = compactSearchToolMessages(messages, 3)
  assert.deepEqual(compacted[0], messages[0])
  assert.equal(compacted[1].tool_call_id, 'call-1')
  assert.deepEqual(JSON.parse(compacted[1].content).results, [{ ...result, snippet: 'Evi' }])
  assert.equal(JSON.parse(messages[1].content).results[0].snippet, result.snippet)
  assert.equal(JSON.parse(compacted[1].content).results_truncated, true)
  assert.equal(JSON.parse(compacted[1].content).remaining_searches, 0)
})

test('additional tool input is included in context estimates and triggers the local limit', () => {
  const options = {
    history: [],
    question: { role: 'user', content: 'Question', files: [] },
    systemPrompt: 'System',
    contextLength: 8192,
    maxTokens: 1024,
    thinking: false,
    search: true,
    providerProtocol: 'openai-chat',
    sessionSummaryEnabled: false,
    recentMessagesEnabled: true,
  }
  const base = buildBudgetedContext(options)
  const expanded = buildBudgetedContext({ ...options, additionalInputTokens: 1234 })
  assert.equal(expanded.estimatedPromptTokens, base.estimatedPromptTokens + 1234)
  assert.equal(expanded.projectedContextTokens, base.projectedContextTokens + 1234)
  assert.equal(buildBudgetedContext({ ...options, additionalInputTokens: 8192 }).overLimit, true)
})

test('the chat reuses duplicate queries under their new tool IDs and then requests the final answer', async () => {
  const requests = []
  let searches = 0
  globalThis.fetch = async (url, init) => {
    if (url === 'https://api.anysearch.com/v1/search') {
      searches += 1
      return Response.json({ results: [result] })
    }
    const body = JSON.parse(init.body)
    if (!body.stream)
      return Response.json({ choices: [{ message: { content: '咖啡店经营资料' } }] })
    requests.push(body)
    return requests.length < 3
      ? stream(
          {
            tool_calls: [
              {
                index: 0,
                ...toolCall(
                  requests.length === 1 ? 'coffee prices' : ' COFFEE   prices ',
                  `call-${requests.length}`
                ),
              },
            ],
          },
          'tool_calls'
        )
      : stream({ content: '根据已查到的资料回答。' })
  }
  const { reply } = await startChat()
  assert.equal(reply.status, 'done', JSON.stringify(reply.error))
  assert.equal(searches, 1)
  assert.equal(requests.length, 3)
  assert.equal(requests[2].tools, undefined)
  const tools = requests[2].messages.filter((message) => message.role === 'tool')
  assert.deepEqual(
    tools.map((message) => message.tool_call_id),
    ['call-1', 'call-2']
  )
  assert.equal(JSON.parse(tools[1].content).cached, true)
  assert.equal(JSON.parse(tools[1].content).searches_disabled_reason, 'no_new_queries')
  assert.equal(reply.blocks.filter((block) => block.type === 'server_tool_use').length, 1)
  assert.ok(
    requests.every((request) => request.messages[0].content === requests[0].messages[0].content)
  )
})

for (const status of [401, 402, 403, 429]) {
  test(`HTTP ${status} stops remaining searches in a batch and allows the final answer`, async () => {
    const requests = []
    let searches = 0
    globalThis.fetch = async (url, init) => {
      if (url === 'https://api.anysearch.com/v1/search') {
        searches += 1
        return Response.json({ detail: 'private upstream error' }, { status })
      }
      const body = JSON.parse(init.body)
      if (!body.stream)
        return Response.json({ choices: [{ message: { content: '咖啡店经营资料' } }] })
      requests.push(body)
      return requests.length === 1
        ? stream(
            {
              tool_calls: ['coffee prices', 'coffee costs'].map((query, index) => ({
                index,
                ...toolCall(query),
              })),
            },
            'tool_calls'
          )
        : stream({ content: '联网暂不可用。' })
    }
    const { reply } = await startChat()
    assert.equal(reply.status, 'done', JSON.stringify(reply.error))
    assert.equal(searches, 1)
    assert.equal(requests[1].tools, undefined)
    const tools = requests[1].messages.filter((message) => message.role === 'tool')
    assert.equal(tools.length, 2)
    assert.ok(tools.every((message) => JSON.parse(message.content).remaining_searches === 0))
    assert.ok(tools.every((message) => !message.content.includes('private upstream error')))
  })
}

test('five unique searches disable further search while still permitting page reading', async () => {
  const requests = []
  let searches = 0
  globalThis.fetch = async (url, init) => {
    if (url === 'https://api.anysearch.com/v1/search') {
      searches += 1
      return Response.json({ results: [result] })
    }
    const body = JSON.parse(init.body)
    if (!body.stream)
      return Response.json({ choices: [{ message: { content: '咖啡店经营资料' } }] })
    requests.push(body)
    return body.tools?.some((tool) => tool.function.name === 'web_search')
      ? stream(
          { tool_calls: [{ index: 0, ...toolCall(`coffee query ${requests.length}`) }] },
          'tool_calls'
        )
      : stream({ content: '综合五次搜索结果回答。' })
  }
  const { reply } = await startChat()
  assert.equal(reply.status, 'done', JSON.stringify(reply.error))
  assert.equal(searches, 5)
  assert.equal(requests.length, 6)
  assert.deepEqual(
    requests[5].tools.map((tool) => tool.function.name),
    ['read_url']
  )
  assert.equal(JSON.parse(requests[5].messages.at(-1).content).remaining_searches, 0)
  assert.equal(JSON.parse(requests[5].messages.at(-1).content).remaining_reads, 5)
})

test('large search excerpts are compacted before the next request without losing display evidence', async () => {
  const requests = []
  const results = Array.from({ length: 8 }, (_, index) => ({
    title: `Source ${index}`,
    url: `https://example.org/${index}`,
    snippet: 'Evidence '.repeat(3000),
  }))
  globalThis.fetch = async (url, init) => {
    if (url === 'https://api.anysearch.com/v1/search') return Response.json({ results })
    const body = JSON.parse(init.body)
    if (!body.stream)
      return Response.json({ choices: [{ message: { content: '咖啡店经营资料' } }] })
    requests.push(body)
    return requests.length === 1
      ? stream({ tool_calls: [{ index: 0, ...toolCall('coffee facts') }] }, 'tool_calls')
      : stream({ content: '根据来源回答。' })
  }
  const { id, reply } = await startChat()
  assert.equal(reply.status, 'done', JSON.stringify(reply.error))
  assert.equal(requests.length, 2)
  assert.equal(requests[1].tools, undefined)
  const sent = JSON.parse(requests[1].messages.at(-1).content).results
  assert.ok(sent.every((item) => item.snippet.length <= 900))
  assert.deepEqual(
    sent.map((item) => item.url),
    results.map((item) => item.url)
  )
  const display = reply.blocks.find((block) => block.type === 'web_search_tool_result')
  assert.equal(display.content[0].snippet.length, 1800)
  const usage = useChatStore.getState().contextUsage[id]
  assert.ok(usage.usedTokens <= usage.inputBudget)
})

const nativeStream = (events) =>
  new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), {
    headers: { 'Content-Type': 'text/event-stream' },
  })
const nativeAnswer = () =>
  nativeStream([
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '直接回答。' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null } },
    { type: 'message_stop' },
  ])

for (const protocol of ['openai-chat', 'deepseek-anthropic']) {
  for (const enabled of [true, false]) {
    test(`${protocol}: search ${enabled ? 'on permits answering without a search' : 'off declares no search tool'}`, async () => {
      const requests = []
      useProviders.setState({ providers: [{ ...useProviders.getState().providers[0], protocol }] })
      globalThis.fetch = async (url, init) => {
        assert.ok(!url.includes('anysearch.com'), 'Search must only follow a model tool call')
        const body = JSON.parse(init.body)
        if (!body.stream)
          return Response.json({
            choices: [{ message: { content: '直接回答' } }],
            content: [{ type: 'text', text: '直接回答' }],
          })
        requests.push(body)
        return protocol === 'openai-chat' ? stream({ content: '直接回答。' }) : nativeAnswer()
      }
      const { reply } = await startChat(enabled)
      assert.equal(reply.status, 'done', JSON.stringify(reply.error))
      assert.equal(requests.length, 1)
      const toolNames = requests[0].tools?.map((tool) => tool.name ?? tool.function?.name) ?? []
      assert.equal(toolNames.includes('web_search'), enabled)
      assert.equal(
        reply.blocks.some((block) => block.type === 'server_tool_use'),
        false
      )
    })
  }
}

test('DeepSeek external search assembles streamed query JSON and replays signed thinking with native tool results', async () => {
  useProviders.setState({
    providers: [{ ...useProviders.getState().providers[0], protocol: 'deepseek-anthropic' }],
    models: [{ ...useProviders.getState().models[0], capabilities: ['thinking'] }],
  })
  useSettings.setState({ thinking: true })
  const requests = []
  const queries = []
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    if (url === 'https://api.anysearch.com/v1/search') {
      queries.push(body.query)
      return Response.json({ results: [result] })
    }
    if (!body.stream) return Response.json({ content: [{ type: 'text', text: '咖啡店经营资料' }] })
    requests.push(body)
    if (requests.length > 1) return nativeAnswer()
    return nativeStream([
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
      {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'thinking_delta', thinking: '需要查询价格。' },
      },
      {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'signature_delta', signature: 'signed-thinking' },
      },
      { type: 'content_block_stop', index: 0 },
      {
        type: 'content_block_start',
        index: 1,
        content_block: { type: 'tool_use', id: 'native-call', name: 'web_search', input: {} },
      },
      {
        type: 'content_block_delta',
        index: 1,
        delta: { type: 'input_json_delta', partial_json: '{"query":"coffee ' },
      },
      {
        type: 'content_block_delta',
        index: 1,
        delta: { type: 'input_json_delta', partial_json: 'prices"}' },
      },
      { type: 'content_block_stop', index: 1 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null } },
      { type: 'message_stop' },
    ])
  }
  const { reply } = await startChat()
  assert.equal(reply.status, 'done', JSON.stringify(reply.error))
  assert.deepEqual(queries, ['coffee prices'])
  assert.equal(requests.length, 2)
  assert.equal(requests[0].tool_choice.type, 'auto')
  assert.equal(requests[0].safety_check, undefined)
  assert.deepEqual(
    requests[0].tools.map((tool) => tool.name),
    ['web_search', 'read_url']
  )
  assert.deepEqual(requests[1].messages.at(-2).content, [
    { type: 'thinking', thinking: '需要查询价格。', signature: 'signed-thinking' },
    { type: 'tool_use', id: 'native-call', name: 'web_search', input: { query: 'coffee prices' } },
  ])
  const toolResult = requests[1].messages.at(-1).content[0]
  assert.equal(toolResult.type, 'tool_result')
  assert.equal(toolResult.tool_use_id, 'native-call')
  assert.deepEqual(JSON.parse(toolResult.content).results, [result])
  assert.equal(requests[0].system, reply.requestSnapshot.systemPromptSnapshot)
  assert.equal(requests[0].system, requests[1].system)
})

test('native client search keeps documents, inline images and tool results in request order', () => {
  const document = { type: 'document', source: { type: 'file', file_id: 'document-1' } }
  const toolResult = { type: 'tool_result', tool_use_id: 'call-1', content: '{"results":[]}' }
  const body = {
    messages: [
      {
        role: 'user',
        content: [
          document,
          { type: 'image', source: { type: 'file', file_id: 'image-1' } },
          toolResult,
        ],
      },
    ],
  }
  const inlined = withInlineAnthropicImages(
    body,
    new Map([['image-1', 'data:image/png;base64,abc']])
  )
  assert.deepEqual(inlined.messages[0].content, [
    document,
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'abc' } },
    toolResult,
  ])
})

test('an irreducible tool payload stops locally before an oversized continuation request', async () => {
  let requests = 0
  globalThis.fetch = async (url, init) => {
    if (url === 'https://api.anysearch.com/v1/search') {
      return Response.json({
        results: [{ ...result, url: `https://example.org/${'path'.repeat(10000)}` }],
      })
    }
    const body = JSON.parse(init.body)
    if (!body.stream)
      return Response.json({ choices: [{ message: { content: '咖啡店经营资料' } }] })
    requests += 1
    return stream({ tool_calls: [{ index: 0, ...toolCall('coffee') }] }, 'tool_calls')
  }
  const { reply } = await startChat()
  assert.equal(reply.status, 'error')
  assert.equal(requests, 1)
  assert.deepEqual(reply.error.localMessage, { key: 'contextTooLarge' })
})

const nativeUsage = (input, output = 0) => ({
  input_tokens: input,
  output_tokens: output,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 64,
})
const nativeReply = (blocks = []) => ({
  id: 'reply',
  role: 'assistant',
  createdAt: 0,
  model: 'deepseek-flash',
  prefix: true,
  status: 'streaming',
  thinking: true,
  search: true,
  blocks,
})
const nativeCall = (id, kind = 'deep_search') => ({
  type: 'server_tool_use',
  id,
  name: 'deepseek_web_search',
  input: { action: 'search', queries: [id] },
  caller: { type: 'direct' },
  kind,
})
const nativeResult = (id, urls = [`https://example.org/${id}`], kind = 'deep_search') => ({
  type: 'web_search_tool_result',
  tool_use_id: id,
  kind,
  content: urls.map((url) => ({
    type: 'web_search_result',
    url,
    title: `Source ${id}`,
    snippet: 'Source evidence',
    site_name: 'Example',
    site_icon: null,
    page_age: null,
    encrypted_content: 'source-data',
  })),
})
const nativeStart = (block, index = 0) => ({
  type: 'content_block_start',
  index,
  content_block: block,
})
const nativeDone = (usage) => [
  { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage },
  { type: 'message_stop' },
]
const configureNativeSearch = () => {
  useSettings.setState({ locale: 'zh-CN', searchProviderMode: 'deepseek', thinking: true })
  useProviders.setState({
    providers: [{ ...useProviders.getState().providers[0], protocol: 'deepseek-anthropic' }],
    models: [
      { ...useProviders.getState().models[0], model: 'deepseek-flash', capabilities: ['thinking'] },
    ],
  })
}

test('native deep search preserves more than five server searches, citations and final cumulative usage in one request', async () => {
  configureNativeSearch()
  const requests = []
  const total = {
    ...nativeUsage(9000, 800),
    server_tool_use: { web_search_requests: 6, tool_search: 8 },
  }
  const events = [
    {
      type: 'message_start',
      message: { id: 'native-response', model: 'deepseek-flash', usage: nativeUsage(40) },
    },
    ...Array.from({ length: 6 }, (_, index) => nativeStart(nativeCall(`search-${index}`), index)),
    ...Array.from({ length: 6 }, (_, index) =>
      nativeStart(nativeResult(`search-${5 - index}`), index + 6)
    ),
    nativeStart(
      {
        type: 'text',
        text: '有依据的回答。',
        citations: [
          {
            type: 'web_search_result_location',
            url: 'https://example.org/search-0',
            title: 'Source',
            cited_text: '有依据的回答。',
            encrypted_index: '',
          },
        ],
      },
      12
    ),
    ...nativeDone(total),
  ]
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    if (!body.stream) return Response.json({ content: [{ type: 'text', text: '查询结果' }] })
    requests.push(body)
    assert.equal(url, 'https://model.invalid/v1/anthropic/v1/messages')
    assert.equal(new Headers(init.headers).get('x-api-key'), String(123))
    return nativeStream(events)
  }
  const { reply } = await startChat()
  assert.equal(reply.status, 'done', JSON.stringify(reply.error))
  assert.equal(requests.length, 1)
  assert.ok(requests[0].tools.some((tool) => tool.name === 'deepseek_web_search'))
  assert.equal(requests[0].system, reply.requestSnapshot.systemPromptSnapshot)
  assert.deepEqual(reply.usage, total)
  const view = buildReplyView(reply, false)
  assert.equal(view.searchResults.length, 6)
  assert.equal(view.steps[0].status, 'done')
  assert.match(view.answer.markdown, /\[citation:1\]/)
  assert.equal(view.sources[0].url, 'https://example.org/search-0')
  assert.equal(canContinueReply({ ...reply, status: 'stopped' }), false)
})

test('native progress still shows an earlier pending search after a later parallel tool finishes', () => {
  const reply = nativeReply([
    nativeCall('pending'),
    { ...nativeCall('page'), input: { action: 'open_page', url: 'https://example.org/page' } },
    {
      type: 'web_fetch_tool_result',
      tool_use_id: 'page',
      kind: 'deep_search',
      content: {
        type: 'web_fetch_result',
        url: 'https://example.org/page',
        published_at: null,
        content: {
          title: 'Page',
          type: 'document',
          source: { type: 'text', media_type: 'text/plain', data: '' },
        },
      },
    },
  ])
  useSettings.setState({ locale: 'zh-CN' })
  const view = buildReplyView(reply, true)
  assert.equal(view.steps[0].status, 'wip')
  assert.equal(getAreaTitle(view, true, Date.now()), '正在搜索')
  reply.blocks.push(nativeResult('pending'))
  assert.equal(getAreaTitle(buildReplyView(reply, true), true, Date.now()), '正在思考')
})

test('native source counts deduplicate repeated URLs and retain usable partial results', () => {
  const result = nativeResult(
    'partial',
    ['https://example.org/a', 'https://example.org/a'],
    'search'
  )
  result.content.push({ type: 'web_search_tool_result_error', error_code: 'unavailable' })
  const reply = nativeReply([nativeCall('partial', 'search'), result])
  const view = buildReplyView(reply, false)
  assert.equal(view.steps[0].status, 'done')
  assert.equal(view.steps[0].results.length, 1)
  assert.equal(view.searchResults.length, 1)
  assert.equal(reply.blocks[1].content.length, 3)
})

test('streamed citation deltas keep a stable source number and preserve surrounding whitespace', () => {
  let reply = nativeReply([nativeCall('citation'), nativeResult('citation')])
  const indexes = new Map()
  for (const event of [
    nativeStart({ type: 'text', text: '结论。\n\n' }, 2),
    {
      type: 'content_block_delta',
      index: 2,
      delta: {
        type: 'citations_delta',
        citation: {
          type: 'web_search_result_location',
          url: 'https://example.org/citation',
          title: null,
          cited_text: '结论。',
          encrypted_index: '',
        },
      },
    },
  ])
    reply = applyEvent(reply, readMessageEvent(event), Date.now(), indexes)
  assert.equal(buildReplyView(reply, true).answer.markdown, '结论。[citation:1]\n\n')
})

for (const errorUsage of [nativeUsage(3200, 300), { input_tokens: 'invalid' }]) {
  test(`native generation errors ${typeof errorUsage.input_tokens === 'number' ? 'retain billed cumulative usage' : 'ignore malformed usage'}`, async () => {
    configureNativeSearch()
    globalThis.fetch = async () =>
      nativeStream([
        {
          type: 'message_start',
          message: { id: 'native-response', model: 'deepseek-flash', usage: nativeUsage(40) },
        },
        nativeStart(nativeCall('pending')),
        {
          type: 'error',
          error: { type: 'api_error', message: 'Generation interrupted' },
          usage: errorUsage,
        },
      ])
    const { id, reply } = await startChat()
    assert.equal(reply.status, 'error')
    assert.deepEqual(
      reply.usage,
      typeof errorUsage.input_tokens === 'number' ? errorUsage : nativeUsage(40)
    )
    assert.deepEqual(savedSessions.get(id).messages.at(-1).usage, reply.usage)
    assert.equal(buildReplyView(reply, false).steps[0].status, 'failed')
    assert.equal(canContinueReply(reply), false)
  })
}

test('native interrupted searches stop showing progress and keep completed evidence', () => {
  const reply = settleReply(
    nativeReply([
      nativeCall('done'),
      nativeResult('done'),
      { type: 'thinking', thinking: '继续检索。', signature: '', startedAt: 10 },
      nativeCall('unfinished'),
    ]),
    'stopped',
    Date.now()
  )
  const view = buildReplyView(reply, false)
  assert.equal(view.steps[0].status, 'done')
  assert.equal(view.steps[2].status, 'failed')
  assert.equal(view.searchResults.length, 1)
  assert.equal(canContinueReply(reply), false)
})

test('an open results panel receives later streamed sources without reopening or toggling another entry', () => {
  closeSearchPanel()
  const first = buildReplyView(
    nativeReply([nativeCall('first'), nativeResult('first')]),
    true
  ).searchResults
  toggleSearchPanel('active-search', first)
  const expanded = buildReplyView(
    nativeReply([
      nativeCall('first'),
      nativeResult('first'),
      nativeCall('second'),
      nativeResult('second'),
    ]),
    true
  ).searchResults
  updateSearchPanel('other-search', expanded)
  assert.equal(useSearchPanel.getState().sources.length, 1)
  updateSearchPanel('active-search', expanded)
  assert.equal(useSearchPanel.getState().entry, 'active-search')
  assert.equal(useSearchPanel.getState().sources.length, 2)
  const snapshot = useSearchPanel.getState()
  updateSearchPanel(
    'active-search',
    expanded.map((source) => ({ ...source }))
  )
  assert.equal(useSearchPanel.getState(), snapshot)
  closeSearchPanel()
})

for (const enabled of [true, false]) {
  test(`DeepSeek native search ${enabled ? 'enabled can answer without searching' : 'disabled omits only the search declaration'}`, async () => {
    configureNativeSearch()
    const requests = []
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body)
      assert.ok(!url.includes('/api/search/') && !url.includes('/tools/search'))
      if (!body.stream) return Response.json({ content: [{ type: 'text', text: '直接回答' }] })
      requests.push(body)
      return nativeAnswer()
    }
    const { reply } = await startChat(enabled)
    assert.equal(reply.status, 'done', JSON.stringify(reply.error))
    assert.equal(requests.length, 1)
    assert.equal(
      requests[0].tools.some((tool) => tool.name === 'deepseek_web_search'),
      enabled
    )
    assert.ok(requests[0].tools.some((tool) => tool.name === 'deepseek_read_url'))
    assert.equal(
      reply.blocks.some((block) => block.type === 'server_tool_use'),
      false
    )
  })
}

const readToolCall = (url, id = 'read-1') => ({
  id,
  type: 'function',
  function: { name: 'read_url', arguments: JSON.stringify({ url }) },
})

for (const searchProvider of ['anysearch', 'exa', 'firecrawl']) {
  test(`${searchProvider}: the model searches, chooses one page to read, and answers from the article`, async () => {
    useSettings.setState({ searchProviderMode: searchProvider })
    const requests = []
    let reads = 0
    const article = 'Only the full article contains this specific fact.'
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body)
      if (url === 'https://api.anysearch.com/v1/search') return Response.json({ results: [result] })
      if (url === 'https://api.firecrawl.dev/v2/search')
        return Response.json({
          success: true,
          data: { web: [{ ...result, description: result.snippet }] },
        })
      if (url.startsWith('https://mcp.exa.ai/mcp')) {
        const reading = body.params.name === 'web_fetch_exa'
        if (reading) reads += 1
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: {
            content: [
              {
                type: 'text',
                text: reading
                  ? `# Article\nURL: ${result.url}\n\n${article}`
                  : `Title: Example\nURL: ${result.url}\nHighlights:\nCoffee`,
              },
            ],
          },
        })
      }
      if (
        url === 'https://api.anysearch.com/v1/extract' ||
        url === 'https://api.firecrawl.dev/v2/scrape'
      ) {
        reads += 1
        return Response.json({
          code: 0,
          success: true,
          data: { title: 'Article', content: article, markdown: article },
        })
      }
      if (!body.stream)
        return Response.json({ choices: [{ message: { content: '咖啡店经营资料' } }] })
      requests.push(body)
      if (requests.length === 1)
        return stream(
          { tool_calls: [{ index: 0, ...toolCall('coffee facts', 'search-1') }] },
          'tool_calls'
        )
      if (requests.length === 2)
        return stream({ tool_calls: [{ index: 0, ...readToolCall(result.url) }] }, 'tool_calls')
      assert.ok(body.messages.at(-1).content.includes(article))
      assert.equal(body.messages.at(-1).name, 'read_url')
      return stream({ content: '根据原文回答。' })
    }
    const { reply } = await startChat()
    assert.equal(reply.status, 'done', JSON.stringify(reply.error))
    assert.equal(requests.length, 3)
    assert.equal(reads, 1)
    const fetched = reply.blocks.find((block) => block.type === 'web_fetch_tool_result')
    assert.equal(fetched.tool_use_id, 'read-1')
    assert.equal(fetched.content.content.title, 'Article')
    assert.ok(fetched.content.content.source.data.includes(article))
    assert.equal(
      buildReplyView(reply, false).steps.some((step) => step.type === 'open'),
      true
    )
    assert.equal(requests[0].messages[0].content, requests[2].messages[0].content)
  })
}

test('a DeepSeek model can directly read a supplied URL through the selected external provider', async () => {
  useProviders.setState({
    providers: [{ ...useProviders.getState().providers[0], protocol: 'deepseek-anthropic' }],
  })
  const requests = []
  let reads = 0
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    if (url === 'https://api.anysearch.com/v1/extract') {
      reads += 1
      return Response.json({
        code: 0,
        data: { title: 'Article', content: 'Full article evidence' },
      })
    }
    assert.ok(!url.includes('/search'), 'Direct page reading must not trigger a search')
    if (!body.stream) return Response.json({ content: [{ type: 'text', text: '网页内容' }] })
    requests.push(body)
    if (requests.length === 1)
      return nativeStream([
        nativeStart({
          type: 'tool_use',
          id: 'native-read',
          name: 'read_url',
          input: { url: result.url },
        }),
        { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null } },
        { type: 'message_stop' },
      ])
    assert.equal(body.messages.at(-1).content[0].tool_use_id, 'native-read')
    assert.equal(
      JSON.parse(body.messages.at(-1).content[0].content).page.content,
      'Full article evidence'
    )
    return nativeAnswer()
  }
  const { reply } = await startChat()
  assert.equal(reply.status, 'done', JSON.stringify(reply.error))
  assert.equal(reads, 1)
  assert.equal(requests.length, 2)
})

test('Bing advertises search without an unsupported page-reading tool', async () => {
  useSettings.setState({ searchProviderMode: 'bing' })
  let requests = 0
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body)
    if (!body.stream) return Response.json({ choices: [{ message: { content: '直接回答' } }] })
    requests += 1
    assert.deepEqual(
      body.tools.map((tool) => tool.function.name),
      ['web_search']
    )
    return stream({ content: '直接回答。' })
  }
  const { reply } = await startChat()
  assert.equal(reply.status, 'done', JSON.stringify(reply.error))
  assert.equal(requests, 1)
})

test('large page bodies are compacted before continuation while display evidence stays intact', async () => {
  const requests = []
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    if (url === 'https://api.anysearch.com/v1/extract')
      return Response.json({ data: { title: 'Long page', content: '证据'.repeat(8000) } })
    if (!body.stream) return Response.json({ choices: [{ message: { content: '网页资料' } }] })
    requests.push(body)
    return requests.length === 1
      ? stream({ tool_calls: [{ index: 0, ...readToolCall(result.url) }] }, 'tool_calls')
      : stream({ content: '基于原文作答。' })
  }
  const { id, reply } = await startChat()
  assert.equal(reply.status, 'done', JSON.stringify(reply.error))
  assert.equal(requests.length, 2)
  assert.equal(requests[1].tools, undefined)
  const page = JSON.parse(requests[1].messages.at(-1).content).page
  assert.ok(page.content.length <= 3600)
  assert.equal(page.truncated, true)
  assert.equal(
    reply.blocks.find((block) => block.type === 'web_fetch_tool_result').content.content.source.data
      .length,
    12000
  )
  const context = useChatStore.getState().contextUsage[id]
  assert.ok(context.usedTokens <= context.inputBudget)
})

test('stopping a chat while a page is loading cancels the extract request and settles the reading state', async () => {
  let extractionStarted = false
  let extractionAborted = false
  let modelRequests = 0
  globalThis.fetch = async (url, init) => {
    if (url === 'https://api.anysearch.com/v1/extract') {
      extractionStarted = true
      return new Promise((_resolve, reject) =>
        init.signal.addEventListener(
          'abort',
          () => {
            extractionAborted = true
            reject(init.signal.reason)
          },
          { once: true }
        )
      )
    }
    modelRequests += 1
    return stream({ tool_calls: [{ index: 0, ...readToolCall(result.url) }] }, 'tool_calls')
  }
  setSessionSearch(null, true)
  setDraftText(null, '请阅读这个网页。')
  assert.equal(sendMessage(null), true)
  const id = useChatStore.getState().activeId
  for (let attempt = 0; attempt < 20 && !extractionStarted; attempt += 1) await setImmediate()
  assert.equal(extractionStarted, true)
  const current = () => useChatStore.getState().sessionCache[id].messages.at(-1)
  assert.equal(buildReplyView(current(), true).steps.at(-1).pages[0].status, 'wip')
  stopReply(id)
  for (let attempt = 0; attempt < 20 && useChatStore.getState().streaming[id]; attempt += 1)
    await setImmediate()
  assert.equal(extractionAborted, true)
  assert.equal(current().status, 'stopped')
  assert.equal(buildReplyView(current(), false).steps.at(-1).pages[0].status, 'failed')
  assert.equal(modelRequests, 1)
})
