import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL) {
      const candidate = new URL(specifier.slice(0, -3) + '.ts', context.parentURL)
      if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})

const { createThinkingTagParser } = await import('../src/services/api/adapters/thinkingTags.ts')
const { readOpenAIChatEvents, buildOpenAIChatRequest } =
  await import('../src/services/api/adapters/openaiChat.ts')
const { buildBudgetedContext } = await import('../src/services/chat/context.ts')
globalThis.__API_ORIGIN__ ??= 'https://api.example.invalid'
const { isUnsupportedThinkingParameterMessage } = await import(
  '../src/services/providers/thinkingPolicy.ts'
)

test('all documented thinking delimiters stream correctly at every split point', () => {
  for (const tag of ['think', 'thinking', 'mm:think']) {
    const source = `前文<${tag}>过程</${tag}>答案`
    for (let split = 0; split <= source.length; split++) {
      const parse = createThinkingTagParser()
      const parts = [...parse(source.slice(0, split)), ...parse(source.slice(split), true)]
      assert.equal(
        parts
          .filter((part) => part.type === 'thinking')
          .map((part) => part.text)
          .join(''),
        '过程'
      )
      assert.equal(
        parts
          .filter((part) => part.type === 'text')
          .map((part) => part.text)
          .join(''),
        '前文答案'
      )
    }
  }
  const parse = createThinkingTagParser()
  assert.deepEqual(parse('<think>即刻可见'), [{ type: 'thinking', text: '即刻可见' }])
  assert.deepEqual(parse('</th', true), [{ type: 'thinking', text: '</th' }])
})

test('tool round trips replay the field returned by the upstream reasoning API', async () => {
  for (const field of ['reasoning_content', 'reasoning']) {
    const received = {}
    const source = `data: ${JSON.stringify({ choices: [{ delta: { [field]: '先查询' }, finish_reason: 'stop' }] })}\n\n`
    for await (const _event of readOpenAIChatEvents(
      new Response(source),
      new AbortController().signal,
      (text, key) => {
        received[key] = (received[key] ?? '') + text
      }
    )) {
      /* consume */
    }
    const body = buildOpenAIChatRequest(
      {
        messages: [{ role: 'user', content: '问题' }],
        additionalMessages: [{ role: 'assistant', content: null, ...received }],
      },
      {
        model: 'example',
        baseUrl: 'https://invalid.example',
        apiKey: '',
        systemPrompt: '',
        thinkingPreset: 'kimi-preserved',
      }
    )
    assert.deepEqual(body.messages.at(-1), { role: 'assistant', content: null, [field]: '先查询' })
  }
})

test('unsupported thinking controls are recognized without masking unrelated request errors', () => {
  assert.equal(
    isUnsupportedThinkingParameterMessage(
      'current model does not support parameter `enable_thinking`'
    ),
    true
  )
  assert.equal(
    isUnsupportedThinkingParameterMessage('unsupported parameter reasoning_effort'),
    true
  )
  assert.equal(
    isUnsupportedThinkingParameterMessage('parameter `enable_thinking` is not supported'),
    true
  )
  assert.equal(
    isUnsupportedThinkingParameterMessage('invalid API key'),
    false
  )
  assert.equal(
    isUnsupportedThinkingParameterMessage('unsupported parameter temperature'),
    false
  )
})

test('stream errors and unfinished streams cannot report successful completion', async () => {
  const errorStream = new Response('data: {"error":{"message":"upstream failed"}}\n\n')
  await assert.rejects(async () => {
    for await (const _event of readOpenAIChatEvents(errorStream, new AbortController().signal)) {
      /* consume */
    }
  }, /upstream failed/)
  const unfinished = new Response(
    'data: {"choices":[{"delta":{"reasoning_content":"部分思考"}}]}\n\n'
  )
  const events = []
  for await (const event of readOpenAIChatEvents(unfinished, new AbortController().signal))
    events.push(event)
  assert.equal(
    events.some((event) => event.type === 'message_stop'),
    false
  )
  assert.ok(
    events.some(
      (event) => event.type === 'content_block_delta' && event.delta.thinking === '部分思考'
    )
  )
})

test('aborting while waiting for reasoning releases the pending stream read', async () => {
  const abort = new AbortController()
  let cancelled = false
  const stream = new ReadableStream({
    cancel() {
      cancelled = true
    },
  })
  const events = readOpenAIChatEvents(new Response(stream), abort.signal)
  const pending = events.next()
  abort.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(cancelled, true)
})

test('preserved reasoning is budgeted and returned only to the same provider, address and model', () => {
  const snapshot = {
    providerId: 'moonshot',
    providerBaseUrlSnapshot: 'https://test.invalid',
    providerProtocol: 'openai-chat',
    model: 'kimi-k3',
    thinkingPreset: 'kimi-preserved',
  }
  const question = { role: 'user', id: 'u2', content: '继续', files: [] }
  const history = [
    { role: 'user', id: 'u1', content: '问题', files: [] },
    {
      role: 'assistant',
      id: 'a1',
      status: 'done',
      requestSnapshot: snapshot,
      blocks: [
        { type: 'thinking', thinking: '思考'.repeat(100), signature: '' },
        { type: 'text', text: '回答' },
      ],
    },
  ]
  const options = {
    history,
    question,
    systemPrompt: '',
    thinking: true,
    thinkingIncludedInOutput: true,
    thinkingEffort: 'high',
    search: false,
    providerProtocol: 'openai-chat',
    preserveThinkingFrom: snapshot,
  }
  const result = buildBudgetedContext(options)
  assert.equal(result.thinkingTokenBudget, 0)
  assert.equal(result.outputTokenBudget, 8_192 + 8192)
  assert.equal(result.messages[1].content[0].type, 'thinking')
  assert.equal(
    buildBudgetedContext({ ...options, thinkingIncludedInOutput: false }).outputTokenBudget,
    8_192
  )
  assert.equal(buildBudgetedContext({ ...options, maxTokens: 6000 }).outputTokenBudget, 6000)
  assert.equal(
    buildBudgetedContext({ ...options, maxTokens: 6000, maxOutputTokens: 2048 }).outputTokenBudget,
    2048
  )
  const other = buildBudgetedContext({
    ...options,
    preserveThinkingFrom: { ...snapshot, model: 'other' },
  })
  assert.equal(
    other.messages[1].content.some((block) => block.type === 'thinking'),
    false
  )
  assert.ok(result.estimatedPromptTokens > other.estimatedPromptTokens)
})
