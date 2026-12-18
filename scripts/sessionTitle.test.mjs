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
globalThis.Image = class {
  naturalWidth = 640
  naturalHeight = 480

  set src(_value) {}

  decode() {
    return Promise.resolve()
  }
}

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

const { useChatStore, sendMessage, renameSession, selectSession, setSessionSearch } =
  await import('../src/services/chat/store.js')
const { addDraftFiles, setDraftText } = await import('../src/services/chat/drafts.js')
const { useProviders } = await import('../src/services/providers/store.js')
const { useMemoryStore } = await import('../src/services/memory/store.js')
const { useSettings } = await import('../src/services/settings.js')
const { buildReplyView } = await import('../src/services/chat/view.js')
const { toSessionFile } = await import('../src/services/chat/history/toArchive.js')
const { toLocalSession } = await import('../src/services/chat/history/toLocal.js')
const { clearSessionTitleMotion, showSessionTitleMotion, useSessionTitleMotion } =
  await import('../src/services/chat/sessionTitleMotion.js')
const {
  generateSessionTitle,
  sessionTitleAssistantText,
  titleLanguage,
  titleMatchesLanguage,
  titlePromptFor,
} = await import('../src/services/chat/sessionTitle.js')

const initialState = useChatStore.getState()
const initialSettings = useSettings.getState()
const question = '怎么为一家咖啡店制定开业计划？'
const title = '咖啡店开业计划'
const openAI = 'openai-chat'
const deepSeek = 'deepseek-anthropic'

const sse = (events) =>
  new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), {
    headers: { 'Content-Type': 'text/event-stream' },
  })

const openAIStream = (content) =>
  sse([{ choices: [{ delta: { content }, finish_reason: 'stop' }] }])

const openAITitleResponse = (content) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    headers: { 'Content-Type': 'application/json' },
  })

const deepSeekStream = (text, title) =>
  sse([
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null, title } },
    { type: 'message_stop' },
  ])

const deepSeekTitleResponse = (text) =>
  new Response(JSON.stringify({ content: [{ type: 'text', text }] }), {
    headers: { 'Content-Type': 'application/json' },
  })

for (const searchProvider of ['anysearch', 'exa', 'bing']) {
test(`${searchProvider}: Kimi K3 replays reasoning and tool messages after reopening, even with search off`, async () => {
  const endpoint = searchProvider === 'exa'
    ? 'https://mcp.exa.ai/mcp?tools=web_search_exa'
    : searchProvider === 'bing'
      ? 'https://cn.bing.com/search'
      : 'https://api.anysearch.com/v1/search'
  const requests = []
  const args = '{ "query": "coffee shop" }'
  const toolCall = { id: 'search:0', type: 'function', function: { name: 'web_search', arguments: args } }
  globalThis.fetch = async (url, init) => {
    if (url === endpoint || (searchProvider === 'bing' && url.startsWith(`${endpoint}?`))) {
      if (searchProvider === 'bing') {
        return new Response('<rss version="2.0"><channel><item><title>Example</title><link>https://example.org</link><description>Coffee</description></item></channel></rss>')
      }
      if (searchProvider === 'exa') {
        const body = JSON.parse(init.body)
        assert.equal(body.method, 'tools/call')
        assert.equal(body.params.arguments.query, 'coffee shop')
        return sse([{
          jsonrpc: '2.0', id: body.id,
          result: { content: [{ type: 'text', text: 'Title: Example\nURL: https://example.org\nHighlights:\nCoffee' }] },
        }])
      }
      return Response.json({ results: [{ title: 'Example', url: 'https://example.org', snippet: 'Coffee' }] })
    }
    const body = JSON.parse(init.body)
    requests.push(body)
    if (!body.stream) return openAITitleResponse(title)
    if (requests.length === 1) {
      return sse([
        { choices: [{ delta: { reasoning_content: '先搜索。', tool_calls: [{ ...toolCall, index: 0 }] } }] },
        { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
      ])
    }
    return sse([{ choices: [{ delta: { reasoning_content: '根据结果回答。', content: '咖啡店计划。' }, finish_reason: 'stop' }] }])
  }
  useSettings.setState({ thinking: false, thinkingEffort: 'auto', search: true, searchProviderMode: searchProvider })
  useProviders.setState({
    selectedModelId: 'profile',
    providers: [{ id: 'moonshot', protocol: openAI, baseUrl: 'https://api.moonshot.cn/v1', apiKey: String(123), enabled: true }],
    models: [{ id: 'profile', providerId: 'moonshot', model: 'kimi-k3.1-pro', capabilities: [], thinkingPresetOverride: 'thinking-type' }],
  })

  setSessionSearch(null, true)
  setDraftText(null, question)
  assert.equal(sendMessage(null), true)
  const id = useChatStore.getState().activeId
  await setImmediate()
  const [initial, afterTool, titleRequest] = requests
  assert.equal(initial.thinking, undefined)
  assert.equal(initial.reasoning_effort, 'max')
  assert.ok(initial.max_completion_tokens >= 16_000)
  const toolExchange = afterTool.messages.slice(-2)
  assert.deepEqual(toolExchange[0], { role: 'assistant', content: '', reasoning_content: '先搜索。', tool_calls: [toolCall] })
  assert.equal(toolExchange[1].tool_call_id, toolCall.id)
  assert.deepEqual(JSON.parse(toolExchange[1].content).results, [
    { title: 'Example', url: 'https://example.org', snippet: 'Coffee' },
  ])
  assert.equal(titleRequest.reasoning_effort, 'low')
  assert.ok(titleRequest.max_completion_tokens > 512)

  useChatStore.setState({ activeId: null, sessionCache: {} })
  selectSession(id)
  await setImmediate()
  setSessionSearch(id, false)
  setDraftText(id, '接着说。')
  assert.equal(sendMessage(id), true)
  await setImmediate()
  const followUp = requests.at(-1)
  assert.equal(followUp.tools, undefined)
  assert.deepEqual(followUp.messages.slice(-4, -2), toolExchange)
  assert.deepEqual(followUp.messages.at(-2), { role: 'assistant', content: '咖啡店计划。', reasoning_content: '根据结果回答。' })
})
}

beforeEach(() => {
  useChatStore.setState({ ...initialState, ready: true })
  useSettings.setState(initialSettings)
  useMemoryStore.setState({ ready: true, enabled: false })
  clearSessionTitleMotion()
  savedSessions.clear()
})

test('chat displays reasoning before the answer and preserves it on reopen and archive import', async () => {
  const frames = new TextEncoder()
  let controller
  const response = new Response(
    new ReadableStream({
      start(stream) {
        controller = stream
      },
    }),
    {
      headers: { 'Content-Type': 'text/event-stream' },
    }
  )
  const body = []
  globalThis.fetch = async (_url, init) => {
    body.push(JSON.parse(init.body))
    return body.length === 1 ? response : openAITitleResponse(title)
  }
  useSettings.setState({ thinking: true, thinkingEffort: 'high' })
  useProviders.setState({
    selectedModelId: 'profile',
    providers: [
      {
        id: 'dashscope',
        protocol: openAI,
        baseUrl: 'https://test.invalid/v1',
        apiKey: 'fixture-key',
        enabled: true,
      },
    ],
    models: [
      { id: 'profile', providerId: 'dashscope', model: 'qwen-plus', capabilities: ['thinking'] },
    ],
  })
  setDraftText(null, question)
  assert.equal(sendMessage(null), true)
  const id = useChatStore.getState().activeId
  const cached = () => useChatStore.getState().sessionCache[id]?.messages.at(-1)
  const enqueue = (delta, finish_reason) =>
    controller.enqueue(
      frames.encode(`data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\n`)
    )
  enqueue({ reasoning_content: '先梳理问题。' })
  await setImmediate()
  const streaming = buildReplyView(cached(), true)
  assert.equal(streaming.steps[0].blocks[0].thinking, '先梳理问题。')
  assert.equal(streaming.answer, null)
  assert.equal(body[0].enable_thinking, true)
  assert.equal(body[0].reasoning_effort, undefined)
  assert.equal(cached().requestSnapshot.thinkingPreset, 'enable-thinking')
  assert.equal(Object.hasOwn(cached().requestSnapshot, 'apiKey'), false)

  enqueue({ content: '这是正文。' }, 'stop')
  controller.close()
  await setImmediate()
  const saved = savedSessions.get(id)
  assert.equal(saved.messages.at(-1).status, 'done')
  useChatStore.setState({ activeId: null, sessionCache: {} })
  selectSession(id)
  await setImmediate()
  const verify = (reply) => {
    const view = buildReplyView(reply, false)
    assert.equal(view.steps[0].blocks[0].thinking, '先梳理问题。')
    assert.equal(view.answer.text, '这是正文。')
  }
  verify(cached())
  const archived = toSessionFile(saved, () => null)
  verify(toLocalSession(archived).session.messages.at(-1))
})

const startChat = (protocol, fetcher) => {
  globalThis.fetch = fetcher
  useProviders.setState({
    selectedModelId: 'profile',
    providers: [
      {
        id: 'provider',
        protocol,
        apiKey: 'test-key',
        baseUrl: 'https://test.invalid/v1',
        enabled: true,
      },
    ],
    models: [{ id: 'profile', providerId: 'provider', model: 'test-model', capabilities: [] }],
  })
  setDraftText(null, question)
  assert.equal(sendMessage(null), true)
  const { activeId, sessions } = useChatStore.getState()
  assert.equal(sessions[0].title, question)
  return activeId
}

const startChatWithQuestion = (protocol, content, fetcher) => {
  globalThis.fetch = fetcher
  useProviders.setState({
    selectedModelId: 'profile',
    providers: [
      {
        id: 'provider',
        protocol,
        apiKey: 'test-key',
        baseUrl: 'https://test.invalid/v1',
        enabled: true,
      },
    ],
    models: [{ id: 'profile', providerId: 'provider', model: 'test-model', capabilities: [] }],
  })
  setDraftText(null, content)
  assert.equal(sendMessage(null), true)
  return useChatStore.getState().activeId
}

const assertSavedTitle = (id, expected) => {
  assert.equal(
    useChatStore.getState().sessions.find((session) => session.id === id).title,
    expected
  )
  assert.equal(useChatStore.getState().sessionCache[id].title, expected)
  assert.equal(savedSessions.get(id).title, expected)
}

test('OpenAI chats replace the immediate title after the reply and persist the generated title', async () => {
  const requests = []
  const id = startChat(openAI, async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) })
    if (requests.length === 1) {
      useProviders.setState({
        ...useProviders.getState(),
        selectedModelId: 'new-selection',
        providers: [
          ...useProviders.getState().providers,
          {
            id: 'new-provider',
            protocol: deepSeek,
            apiKey: 'other-key',
            baseUrl: 'https://other.invalid',
            enabled: true,
          },
        ],
        models: [
          ...useProviders.getState().models,
          {
            id: 'new-selection',
            providerId: 'new-provider',
            model: 'other-model',
            capabilities: [],
          },
        ],
      })
    }
    return requests.length === 1
      ? openAIStream('先确定门店定位。')
      : openAITitleResponse(`标题：「${title}」`)
  })
  await setImmediate()
  assert.equal(requests.length, 2)
  assert.equal(requests[1].url, requests[0].url)
  assert.equal(requests[1].body.model, 'test-model')
  assert.equal(requests[1].body.stream, false)
  assert.ok(requests[1].body.messages.some((message) => message.content.includes(question)))
  assertSavedTitle(id, title)
})

test('DeepSeek ignores native stream titles and generates a title with a non-stream request', async () => {
  const requests = []
  const id = startChat(deepSeek, async (_url, init) => {
    requests.push(JSON.parse(init.body))
    return requests.length === 1
      ? deepSeekStream('先确定门店定位。', '临时流标题')
      : deepSeekTitleResponse(title)
  })
  await setImmediate()
  assert.equal(requests.length, 2)
  assert.equal(requests[0].title, undefined)
  assert.equal(requests[1].model, 'test-model')
  assert.equal(requests[1].stream, false)
  assertSavedTitle(id, title)
})

test('DeepSeek also generates a title in a second request if its native title is absent', async () => {
  let calls = 0
  let titleRequest
  const id = startChat(deepSeek, async (_url, init) => {
    if (++calls === 1) return deepSeekStream('先确定门店定位。')
    titleRequest = JSON.parse(init.body)
    return deepSeekTitleResponse(title)
  })
  await setImmediate()
  assert.equal(calls, 2)
  assert.equal(titleRequest.stream, false)
  assertSavedTitle(id, title)
})

test('title language follows a clear English message and defaults to Simplified Chinese', async () => {
  assert.equal(
    titleLanguage({ content: 'How do I plan a coffee shop opening?', files: [] }),
    'the same language as the user message'
  )
  assert.equal(
    titleLanguage({ content: '帮我制定咖啡店开业计划', files: [] }),
    'Simplified Chinese'
  )
  assert.equal(
    titleLanguage({ content: '東京でおすすめの喫茶店を教えてください', files: [] }),
    'the same language as the user message'
  )
  assert.equal(titleLanguage({ content: 'OK?', files: [] }), 'Simplified Chinese')
  assert.match(
    titlePromptFor({ content: 'OK?', files: [] }),
    /If the language is ambiguous, use Simplified Chinese/
  )
  const requests = []
  const id = startChatWithQuestion(
    openAI,
    'How do I plan a coffee shop opening?',
    async (_url, init) => {
      requests.push(JSON.parse(init.body))
      return requests.length === 1
        ? openAIStream('Start with the audience.')
        : openAITitleResponse('Coffee Shop Opening Plan')
    }
  )
  await setImmediate()
  assert.ok(
    requests[1].messages.some(
      (message) => message.role === 'user' && message.content.includes('How do I plan')
    )
  )
  assert.match(
    requests[1].messages.find((message) => message.role === 'system').content,
    /same language as userText/
  )
  assertSavedTitle(id, 'Coffee Shop Opening Plan')
})

test('image-only messages use text fields and assistant text without sending attachment names', async () => {
  let request
  globalThis.fetch = async (_url, init) => {
    request = JSON.parse(init.body)
    return openAITitleResponse('季度销售增长')
  }
  const questionWithImage = {
    content: '',
    files: [{ name: 'english-report.png' }],
  }
  const reply = {
    requestSnapshot: {
      providerProtocol: openAI,
      providerBaseUrlSnapshot: 'https://test.invalid/v1',
      model: 'test-model',
    },
    blocks: [{ type: 'text', text: '图表显示季度销售额持续增长。' }],
  }
  const assistantText = sessionTitleAssistantText(reply)
  assert.equal(titleLanguage(questionWithImage, assistantText), 'Simplified Chinese')
  assert.match(titlePromptFor(questionWithImage, assistantText), /assistantText/)
  const englishReply = 'This image shows a red bicycle.'
  assert.equal(
    titleLanguage(questionWithImage, englishReply),
    'the same language as the user message'
  )
  assert.match(titlePromptFor(questionWithImage, englishReply), /same language as assistantText/)
  assert.equal(titleMatchesLanguage('Red Bicycle', questionWithImage, englishReply), true)
  const generated = await generateSessionTitle(
    questionWithImage,
    reply,
    { apiKey: 'test-key', baseUrl: 'https://test.invalid/v1' },
    new AbortController().signal
  )
  const userPayload = request.messages.find((message) => message.role === 'user').content
  assert.match(userPayload, /assistantText/)
  assert.doesNotMatch(userPayload, /english-report\.png/)
  assert.equal(generated, '季度销售增长')
})

test('OpenAI vision chats generate a text-only title after an image and text reply', async () => {
  const requests = []
  const apiKey = 'test-key'
  useProviders.setState({
    selectedModelId: 'vision-profile',
    providers: [
      {
        id: 'provider',
        protocol: openAI,
        apiKey,
        baseUrl: 'https://test.invalid/v1',
        enabled: true,
      },
    ],
    models: [
      {
        id: 'vision-profile',
        providerId: 'provider',
        model: 'vision-model',
        capabilities: ['vision'],
      },
    ],
  })
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body)
    requests.push(body)
    if (requests.length === 3) {
      return openAITitleResponse('红色自行车')
    }
    return requests.length === 1
      ? openAIStream('图中是一辆红色自行车。')
      : openAITitleResponse('帮我看看这张图片里是什么。')
  }
  setDraftText(null, '帮我看看这张图片里是什么。')
  addDraftFiles(
    null,
    [new File([new Uint8Array([137, 80, 78, 71])], 'bicycle-reference.png', { type: 'image/png' })],
    apiKey,
    'local-image'
  )

  assert.equal(sendMessage(null), true)
  const id = useChatStore.getState().activeId
  await new Promise((resolve) => setTimeout(resolve, 200))

  assert.equal(
    requests.length,
    3,
    JSON.stringify(useChatStore.getState().sessionCache[id]?.messages.at(-1))
  )
  assert.equal(requests[2].model, 'vision-model')
  assert.equal(requests[2].stream, false)
  const conversationUser = requests[0].messages.find((message) => message.role === 'user')
  assert.ok(Array.isArray(conversationUser.content))
  assert.ok(conversationUser.content.some((part) => part.type === 'image_url'))
  const titlePayload = JSON.parse(
    requests[2].messages.find((message) => message.role === 'user').content
  )
  assert.match(
    requests[2].messages.find((message) => message.role === 'system').content,
    /previous title repeated userText/
  )
  assert.equal(titlePayload.userText, '帮我看看这张图片里是什么。')
  assert.equal(titlePayload.assistantText, '图中是一辆红色自行车。')
  assert.equal('attachments' in titlePayload, false)
  assertSavedTitle(id, '红色自行车')
})

test('vision title generation retries when the model repeats the clipped temporary title', async () => {
  const question =
    '请结合这张图片，分析其中的自行车适合城市通勤还是山地骑行，并说明判断依据。'.repeat(2)
  const temporaryTitle = [...question].slice(0, 47).join('') + '…'
  const requests = []
  const apiKey = 'test-key'
  useProviders.setState({
    selectedModelId: 'vision-profile',
    providers: [
      {
        id: 'provider',
        protocol: openAI,
        apiKey,
        baseUrl: 'https://test.invalid/v1',
        enabled: true,
      },
    ],
    models: [
      {
        id: 'vision-profile',
        providerId: 'provider',
        model: 'vision-model',
        capabilities: ['vision'],
      },
    ],
  })
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body)
    requests.push(body)
    return requests.length === 1
      ? openAIStream('图片展示了一辆轻量化公路自行车。')
      : openAITitleResponse(requests.length === 2 ? temporaryTitle : '公路自行车通勤分析')
  }
  setDraftText(null, question)
  addDraftFiles(
    null,
    [new File([new Uint8Array([137, 80, 78, 71])], 'bike.png', { type: 'image/png' })],
    apiKey,
    'local-image'
  )

  assert.equal(sendMessage(null), true)
  const id = useChatStore.getState().activeId
  await new Promise((resolve) => setTimeout(resolve, 200))

  assert.equal(requests.length, 3)
  assert.match(
    requests[2].messages.find((message) => message.role === 'system').content,
    /previous title repeated userText/
  )
  assertSavedTitle(id, '公路自行车通勤分析')
})

test('does not replace a Chinese chat title with a title in another language', async () => {
  let calls = 0
  const id = startChat(openAI, async () =>
    ++calls === 1
      ? openAIStream('先确定门店定位。')
      : openAITitleResponse('Coffee Shop Opening Plan')
  )
  await setImmediate()
  assert.equal(calls, 2)
  assertSavedTitle(id, question)
})

test('keeps the immediate title if the title request fails', async () => {
  let calls = 0
  const id = startChat(openAI, async () =>
    ++calls === 1 ? openAIStream('先确定门店定位。') : new Response(null, { status: 429 })
  )
  await setImmediate()
  assert.equal(calls, 2)
  assertSavedTitle(id, question)
})

test('a late generated title does not overwrite a manual rename', async () => {
  let resolveTitle
  let titleSignal
  const titleResponse = new Promise((resolve) => {
    resolveTitle = resolve
  })
  let calls = 0
  const id = startChat(openAI, async (_url, init) => {
    if (++calls === 1) return openAIStream('先确定门店定位。')
    titleSignal = init.signal
    return titleResponse
  })
  await setImmediate()
  assert.equal(calls, 2)
  renameSession(id, '手动命名')
  assert.equal(titleSignal.aborted, true)
  resolveTitle(openAITitleResponse(title))
  await setImmediate()
  assertSavedTitle(id, '手动命名')
})

test('opening a legacy untitled session repairs its saved list title locally', async () => {
  const summary = { id: 'legacy', title: '', createdAt: 1, updatedAt: 1 }
  savedSessions.set(summary.id, {
    ...summary,
    messages: [{ id: 'question', role: 'user', content: question, files: [], createdAt: 1 }],
  })
  useChatStore.setState({ sessions: [summary] })
  selectSession(summary.id)
  await setImmediate()
  assertSavedTitle(summary.id, question)
})

test('live title text is revealed by grapheme and finishes with a quiet cursor', async () => {
  globalThis.document.visibilityState = 'visible'
  globalThis.matchMedia = () => ({ matches: false })
  showSessionTitleMotion('animated', '汉🙂字', true)
  assert.equal(useSessionTitleMotion.getState().animated.text, '汉')
  await new Promise((resolve) => setTimeout(resolve, 120))
  assert.equal(useSessionTitleMotion.getState().animated.text, '汉🙂字')
  assert.equal(useSessionTitleMotion.getState().animated.finishing, true)
  clearSessionTitleMotion('animated')
  assert.equal(useSessionTitleMotion.getState().animated, undefined)
})

test('reduced motion and hidden tabs do not leave stale title previews', () => {
  globalThis.document.visibilityState = 'visible'
  globalThis.matchMedia = () => ({ matches: true })
  showSessionTitleMotion('reduced', 'Title')
  assert.equal(useSessionTitleMotion.getState().reduced, undefined)
  globalThis.matchMedia = () => ({ matches: false })
  globalThis.document.visibilityState = 'hidden'
  showSessionTitleMotion('hidden', 'Title')
  assert.equal(useSessionTitleMotion.getState().hidden, undefined)
})
