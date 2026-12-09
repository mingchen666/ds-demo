import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { beforeEach, test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { failNextRead, resetMemoryDatabase, savedEntries } from './helpers/memory-db.mjs'
import { savedSessions } from './helpers/session-title-db.mjs'

globalThis.__API_ORIGIN__ = 'https://deepseek.example.invalid'
globalThis.document = { visibilityState: 'hidden' }
globalThis.cancelAnimationFrame = () => {}

const sourceRoot = new URL('../src/', import.meta.url).href
const databases = new Map([
  ['services/chat/db.js', './helpers/session-title-db.mjs'],
  ['services/memory/db.js', './helpers/memory-db.mjs'],
])
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL) {
      const url = new URL(specifier, context.parentURL)
      const database = databases.get(url.href.slice(sourceRoot.length))
      if (url.href.startsWith(sourceRoot) && database) {
        return { url: new URL(database, import.meta.url).href, shortCircuit: true }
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

const { useChatStore, sendMessage, regenerateReply, continueReply, setSessionSearch } =
  await import('../src/services/chat/store.js')
const { setDraftText } = await import('../src/services/chat/drafts.js')
const { useProviders } = await import('../src/services/providers/store.js')
const { useMemoryStore } = await import('../src/services/memory/store.js')
const { renderMemoryPrompt } = await import('../src/services/memory/prompt.js')
const { useSettings } = await import('../src/services/settings.js')
const { DEFAULT_SYSTEM_PROMPT } = await import('../src/services/chat/systemPrompt.js')
const { testModelRequest } = await import('../src/services/providers/modelTest.js')
const initialState = useChatStore.getState()
const initialSettings = useSettings.getState()
const memory = {
  id: 'memory-1',
  name: '回答偏好',
  content: '回答中给出具体例子。',
  enabled: true,
  createdAt: 1,
  updatedAt: 1,
}
const memoryPrompt = renderMemoryPrompt([memory], true)
const currentReply = (id) => useChatStore.getState().sessionCache[id].messages.at(-1)

const waitForReply = async (id) => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await setImmediate()
    if (!useChatStore.getState().streaming[id]) {
      assert.equal(currentReply(id).status, 'done', JSON.stringify(currentReply(id).error))
      return
    }
  }
  assert.fail('Chat request did not finish')
}

const mockChat = (protocol, modelId = 'profile', providerId = 'provider', model = 'test-model') => {
  const requests = []
  useProviders.setState({
    selectedModelId: modelId,
    providers: [
      {
        id: providerId,
        protocol,
        apiKey: 'test-api-key',
        baseUrl: 'https://test.invalid/v1',
        enabled: true,
      },
    ],
    models: [
      {
        id: modelId,
        providerId,
        name: 'Test model',
        model,
        capabilities: [],
      },
    ],
  })
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body)
    if (!body.stream) {
      return Response.json({
        choices: [{ message: { content: '上下文原理' } }],
        content: [{ type: 'text', text: '上下文原理' }],
      })
    }
    requests.push(body)
    const events =
      protocol === 'openai-chat'
        ? [{ choices: [{ delta: { content: '上下文包含对话背景。' }, finish_reason: 'stop' }] }]
        : [
            {
              type: 'content_block_start',
              index: 0,
              content_block: { type: 'text', text: '上下文包含对话背景。' },
            },
            { type: 'content_block_stop', index: 0 },
            { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null } },
            { type: 'message_stop' },
          ]
    return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), {
      headers: { 'Content-Type': 'text/event-stream' },
    })
  }
  return requests
}

const startChat = async () => {
  setDraftText(null, '请解释上下文。')
  assert.equal(sendMessage(null), true)
  const id = useChatStore.getState().activeId
  await waitForReply(id)
  return id
}

const systemText = (body) =>
  body.system ?? body.messages.find((message) => message.role === 'system')?.content

beforeEach(() => {
  resetMemoryDatabase()
  savedEntries.set(memory.id, memory)
  savedSessions.clear()
  useChatStore.setState({ ...initialState, ready: true })
  useSettings.setState({ ...initialSettings })
  useMemoryStore.setState({ ready: true, enabled: true, entries: [memory] })
})

test('the global system prompt has a visible nonempty default before any settings are saved', () => {
  assert.ok(initialSettings.globalSystemPrompt.trim())
})

for (const [protocol, providerId, modelId, baseUrl] of [
  ['deepseek-anthropic', 'deepseek-official', 'deepseek-flash', 'https://old-proxy.example.invalid'],
  ['openai-chat', 'moonshot', 'kimi-k3.1-pro', 'https://api.moonshot.cn/v1'],
  ['openai-chat', 'siliconflow', 'test-model', 'https://gateway.example.invalid/v1/models'],
]) {
  test(`${modelId}: the model test sends the same parameters as chat`, async () => {
    mockChat(protocol, modelId, providerId, modelId)
    const state = useProviders.getState()
    const provider = { ...state.providers[0], baseUrl, apiKey: ' Bearer mock-key ' }
    const model = {
      ...state.models[0],
      capabilities: ['thinking'],
      contextLength: 32768,
      maxTokens: 8192,
      temperature: 0.4,
      topP: 0.8,
      stopSequences: ['TEST-END'],
    }
    useProviders.setState({ providers: [provider], models: [model] })
    useSettings.setState({ thinking: true, thinkingEffort: 'max', search: false })
    const respond = globalThis.fetch
    const actual = []
    globalThis.fetch = async (url, init) => {
      const { messages, system, ...parameters } = JSON.parse(init.body)
      if (parameters.stream) {
        actual.push({ url, headers: Object.fromEntries(new Headers(init.headers)), parameters })
      }
      return respond(url, init)
    }

    await startChat()
    const result = await testModelRequest(provider, model, useSettings.getState(), new AbortController().signal)
    assert.equal(result.kind, 'passed')
    assert.equal(actual.length, 2)
    assert.deepEqual(actual[1], actual[0])
    if (protocol === 'deepseek-anthropic') {
      assert.equal(actual[0].url, `${globalThis.__API_ORIGIN__}/anthropic/v1/messages`)
      assert.deepEqual(actual[0].parameters.tools.map((tool) => tool.name), ['deepseek_read_url'])
    } else if (providerId === 'moonshot') {
      assert.equal(actual[0].parameters.reasoning_effort, 'max')
      assert.equal(actual[0].parameters.max_completion_tokens, 8192)
    } else {
      assert.equal(actual[0].parameters.temperature, 0.4)
      assert.ok(actual[0].parameters.thinking_budget > 0)
    }
  })
}

test('DeepSeek native search uses the fixed URL even when retrying a legacy snapshot', async () => {
  const requests = mockChat('deepseek-anthropic', 'profile', 'deepseek-official')
  const respond = globalThis.fetch
  const urls = []
  globalThis.fetch = (url, init) => {
    urls.push(url)
    return respond(url, init)
  }
  useSettings.setState({ search: true, searchProviderMode: 'deepseek' })
  setSessionSearch(null, true)
  const id = await startChat()
  const session = useChatStore.getState().sessionCache[id]
  const previous = currentReply(id)
  const legacy = {
    ...previous,
    requestSnapshot: {
      ...previous.requestSnapshot,
      providerBaseUrlSnapshot: 'https://old-proxy.example.invalid',
      searchProviderMode: 'auto',
    },
  }
  useChatStore.setState({
    sessionCache: { [id]: { ...session, messages: [...session.messages.slice(0, -1), legacy] } },
  })
  regenerateReply(id, legacy.id)
  await waitForReply(id)

  assert.equal(requests.length, 2)
  for (const request of requests) {
    assert.ok(request.tools.some((tool) => tool.name === 'deepseek_web_search'))
  }
  assert.ok(urls.every((url) => url === `${globalThis.__API_ORIGIN__}/anthropic/v1/messages`))
})

for (const [label, protocol, modelId, providerId] of [
  ['DeepSeek Flash', 'deepseek-anthropic', 'deepseek-flash', 'deepseek-official'],
  ['DeepSeek V4 Pro', 'deepseek-anthropic', 'deepseek-v4-pro', 'deepseek-official'],
  ['Qwen Plus', 'openai-chat', 'qwen-plus', 'dashscope'],
  ['a custom OpenAI-compatible model', 'openai-chat', 'custom-model', 'custom-provider'],
]) {
  test(`${label} requests share the same unified system prompt`, async () => {
    const requests = mockChat(protocol, modelId, providerId)
    const id = await startChat()
    const actual = systemText(requests[0])
    assert.match(actual, /^今天是\d+年\d+月\d+日星期[一二三四五六日]。/)
    const base = currentReply(id).requestSnapshot.baseSystemPromptSnapshot
    assert.equal(currentReply(id).requestSnapshot.baseSystemPromptSnapshot, base)
    assert.equal(actual, `${base}\n\n${memoryPrompt}`)
    assert.ok(base.endsWith(`\n\n${DEFAULT_SYSTEM_PROMPT}`))
    assert.equal(currentReply(id).requestSnapshot.systemPromptSnapshot, actual)
  })
}

for (const protocol of ['openai-chat', 'deepseek-anthropic']) {
  for (const [label, prompt, memoryEnabled, readFails] of [
    ['empty custom prompt with memory', '', true, false],
    ['whitespace custom prompt with memory', ' \n\t ', true, false],
    ['disabled memory', '', false, false],
    ['failed memory read', '', true, true],
  ]) {
    test(`${protocol}: ${label} retains a base system prompt in the actual request`, async () => {
      const requests = mockChat(protocol)
      useSettings.setState({ globalSystemPrompt: prompt })
      useMemoryStore.setState({ enabled: memoryEnabled })
      if (readFails) failNextRead()
      const id = await startChat()
      assert.equal(requests.length, 1)
      const snapshot = currentReply(id).requestSnapshot
      assert.ok(snapshot.baseSystemPromptSnapshot.trim())
      const expected = [snapshot.baseSystemPromptSnapshot]
      if (memoryEnabled && !readFails) expected.push(memoryPrompt)
      assert.equal(systemText(requests[0]), expected.join('\n\n'))
      assert.equal(snapshot.systemPromptSnapshot, systemText(requests[0]))
      assert.deepEqual(savedSessions.get(id).messages.at(-1).requestSnapshot, snapshot)
    })
  }

  test(`${protocol}: custom instructions precede memory and complete snapshots stay frozen`, async () => {
    const requests = mockChat(protocol)
    useSettings.setState({ globalSystemPrompt: '  请以教师的口吻解释。  ' })
    const id = await startChat()
    const original = structuredClone(currentReply(id))
    const expected = systemText(requests[0])
    assert.equal(systemText(requests[0]), expected)
    useSettings.setState({ globalSystemPrompt: '后来修改的全局指令' })
    savedEntries.clear()
    regenerateReply(id, original.id)
    await waitForReply(id)
    assert.equal(systemText(requests[1]), expected)
    const messages = useChatStore.getState().sessionCache[id].messages
    assert.deepEqual(
      messages.find((message) => message.id === original.id),
      original
    )
    assert.equal(currentReply(id).requestSnapshot.systemPromptSnapshot, expected)
  })

  for (const oldPrompt of ['', memoryPrompt]) {
    for (const action of ['regenerate', 'continue']) {
      test(`${protocol}: ${action} repairs ${oldPrompt ? 'memory-only' : 'empty'} legacy snapshots`, async () => {
        const requests = mockChat(protocol)
        const id = await startChat()
        const session = useChatStore.getState().sessionCache[id]
        const previous = currentReply(id)
        const broken = {
          ...previous,
          status: 'stopped',
          prefix: true,
          requestSnapshot: {
            ...previous.requestSnapshot,
            baseSystemPromptSnapshot: '',
            systemPromptSnapshot: oldPrompt,
          },
        }
        useChatStore.setState({
          sessionCache: {
            [id]: {
              ...session,
              messages: session.messages.map((message) =>
                message.id === broken.id ? broken : message
              ),
            },
          },
        })
        useSettings.setState({ globalSystemPrompt: '不应影响历史回复的新指令' })
        savedEntries.clear()
        if (action === 'regenerate') regenerateReply(id, broken.id)
        else continueReply(id, broken.id)
        await waitForReply(id)
        const snapshot = currentReply(id).requestSnapshot
        assert.ok(snapshot.baseSystemPromptSnapshot.trim())
        assert.equal(
          systemText(requests[1]),
          [snapshot.baseSystemPromptSnapshot, oldPrompt].filter(Boolean).join('\n\n')
        )
        assert.doesNotMatch(systemText(requests[1]), /不应影响历史回复的新指令/)
        assert.equal(snapshot.systemPromptSnapshot, systemText(requests[1]))
      })
    }
  }
}
