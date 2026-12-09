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

const { buildOpenAIChatRequest, readOpenAIChatEvents } =
  await import('../src/services/api/adapters/openaiChat.ts')
const { withInlineAnthropicImages } = await import('../src/services/api/adapters/anthropic.ts')

const options = {
  model: 'example-model',
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'secret',
  systemPrompt: 'Be helpful.',
}

test('official Kimi model IDs use different wire contracts from each other and from gateways', () => {
  const messages = [{ role: 'user', content: 'Hello' }]
  const build = (model, baseUrl = 'https://api.moonshot.cn/v1') => buildOpenAIChatRequest(
    { messages },
    { ...options, baseUrl, model, temperature: 0.2, topP: 0.5, maxTokens: 4096, thinking: false, thinkingEffort: 'medium', thinkingPreset: 'thinking-type' }
  )
  for (const id of ['kimi-k3.1-pro', 'kimi-k3.1-pro-highspeed', 'kimi-k3']) {
    const body = build(id)
    assert.equal(body.reasoning_effort, 'high')
    assert.equal(body.max_completion_tokens, 4096)
    for (const field of ['thinking', 'temperature', 'top_p', 'max_tokens']) assert.equal(body[field], undefined)
  }
  assert.deepEqual(build('kimi-k2.6').thinking, { type: 'disabled' })
  for (const id of ['kimi-k2.7-code', 'kimi-k2.7-code-highspeed']) {
    const body = build(id)
    assert.equal(body.thinking, undefined)
    assert.equal(body.reasoning_effort, undefined)
  }
  const gateway = build('kimi-k3', 'https://gateway.example/v1')
  assert.deepEqual(gateway.thinking, { type: 'disabled' })
  assert.equal(gateway.max_tokens, 4096)
})

test('OpenAI custom endpoints map the thinking switch to effort values and none', () => {
  const request = { messages: [{ role: 'user', content: 'Explain this.' }] }
  assert.equal(buildOpenAIChatRequest(request, options).reasoning_effort, undefined)
  assert.equal(
    buildOpenAIChatRequest(request, { ...options, thinking: true, thinkingEffort: 'auto' })
      .reasoning_effort,
    undefined
  )
  for (const thinkingEffort of ['low', 'medium', 'high', 'xhigh', 'max']) {
    const body = buildOpenAIChatRequest(request, { ...options, thinking: true, thinkingEffort })
    assert.equal(body.reasoning_effort, thinkingEffort)
  }
  const disabled = buildOpenAIChatRequest(request, {
    ...options,
    thinking: false,
    thinkingEffort: 'xhigh',
  })
  assert.equal(disabled.reasoning_effort, 'none')
  assert.equal(
    buildOpenAIChatRequest(request, { ...options, thinking: false, thinkingPreset: 'effort-none' })
      .reasoning_effort,
    'none'
  )
  assert.equal(
    buildOpenAIChatRequest(request, { ...options, thinking: false, thinkingPreset: 'effort' })
      .reasoning_effort,
    'none'
  )
})

test('thinking request presets send only fields supported by the selected endpoint', () => {
  const request = { messages: [{ role: 'user', content: 'Explain this.' }] }
  const build = (thinkingPreset, thinking, thinkingEffort = 'auto') =>
    buildOpenAIChatRequest(request, {
      ...options,
      thinkingPreset,
      thinking,
      thinkingEffort,
      thinkingTokenBudget: 2048,
    })
  assert.equal(build('enable-thinking', true).enable_thinking, true)
  assert.equal(build('enable-thinking', false, 'high').enable_thinking, false)
  assert.equal(build('enable-thinking', false, 'high').reasoning_effort, undefined)
  assert.equal(build('siliconflow', true, 'low').thinking_budget, 2048)
  assert.equal(build('siliconflow', true).thinking_budget, undefined)
  assert.deepEqual(build('thinking-type', false, 'high').thinking, { type: 'disabled' })
  assert.equal(build('thinking-type', true, 'high').reasoning_effort, undefined)
  assert.deepEqual(build('thinking-type-always', false).thinking, { type: 'enabled' })
  assert.equal(build('thinking-type-always', true, 'medium').reasoning_effort, 'high')
  assert.equal(build('kimi-preserved', false, 'max').reasoning_effort, 'max')
  assert.equal(build('kimi-preserved', true).thinking, undefined)
  assert.deepEqual(build('kimi-k2-preserved', true).thinking, {
    type: 'enabled',
    keep: 'all',
  })
  assert.equal(build('uncontrolled', true, 'high').reasoning_effort, undefined)
  assert.equal(build('uncontrolled', false).enable_thinking, undefined)
  assert.equal(build('uncontrolled', false).thinking, undefined)
})

test('historical reasoning is sent only to models with documented preserved thinking', () => {
  const messages = [
    { role: 'user', content: 'Question' },
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'private reasoning', signature: '' },
        { type: 'text', text: 'Answer', citations: [] },
      ],
    },
  ]
  const ordinary = buildOpenAIChatRequest({ messages }, options)
  assert.deepEqual(ordinary.messages.at(-1), { role: 'assistant', content: 'Answer' })

  const thinkingOff = buildOpenAIChatRequest(
    { messages },
    { ...options, thinking: false, thinkingPreset: 'enable-thinking' }
  )
  assert.equal(thinkingOff.enable_thinking, false)
  assert.deepEqual(thinkingOff.messages.at(-1), { role: 'assistant', content: 'Answer' })

  const preserved = buildOpenAIChatRequest({ messages }, {
    ...options,
    thinkingPreset: 'kimi-preserved',
  })
  assert.deepEqual(preserved.messages.at(-1), {
    role: 'assistant',
    content: 'Answer',
    reasoning_content: 'private reasoning',
  })

  const toolHistory = [
    {
      role: 'assistant',
      content: null,
      reasoning_content: 'tool reasoning',
      reasoning: 'alternate reasoning',
      tool_calls: [
        {
          id: 'call_1',
          type: 'function',
          function: { name: 'web_search', arguments: '{"query":"news"}' },
        },
      ],
    },
  ]
  const ordinaryTool = buildOpenAIChatRequest(
    { messages: [{ role: 'user', content: 'search' }], additionalMessages: toolHistory },
    options
  )
  assert.equal(ordinaryTool.messages.at(-1).reasoning_content, undefined)
  assert.equal(ordinaryTool.messages.at(-1).reasoning, undefined)
  assert.deepEqual(ordinaryTool.messages.at(-1).tool_calls, toolHistory[0].tool_calls)

  const preservedTool = buildOpenAIChatRequest(
    { messages: [{ role: 'user', content: 'search' }], additionalMessages: toolHistory },
    { ...options, thinkingPreset: 'kimi-preserved' }
  )
  assert.equal(preservedTool.messages.at(-1).reasoning_content, 'tool reasoning')
  assert.equal(preservedTool.messages.at(-1).reasoning, 'alternate reasoning')
})

test('normalizes streamed reasoning fields and split tags into ordered reply blocks', async () => {
  const encoder = new TextEncoder()
  const frame = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`
  let stream
  const response = new Response(
    new ReadableStream({
      start(controller) {
        stream = controller
      },
    })
  )
  const events = readOpenAIChatEvents(response, new AbortController().signal)
  const { applyEvent } = await import('../src/services/chat/reply.ts')
  let reply = { role: 'assistant', status: 'pending', blocks: [] }
  const indexes = new Map()
  const apply = (event) => {
    reply = applyEvent(reply, event, Date.now(), indexes)
  }
  const first = encoder.encode(frame({ reasoning_content: '分析', reasoning: '分析' }))
  stream.enqueue(first.slice(0, first.length - 10))
  stream.enqueue(first.slice(first.length - 10))
  for (let index = 0; index < 3; index++) apply((await events.next()).value)
  assert.equal(reply.blocks[0].thinking, '分析')
  assert.equal(reply.blocks[0].endedAt, undefined)

  for (const delta of [
    { reasoning: '完成' },
    { content: '<thi' },
    { content: 'nk>标签内' },
    { content: '容</th' },
    { content: 'ink>正文' },
    { content: '字面 </think> <th' },
  ])
    stream.enqueue(encoder.encode(frame(delta)))
  stream.enqueue(encoder.encode('data: {"choices":[{"finish_reason":"stop"}]}\n\n'))
  stream.enqueue(
    encoder.encode(
      `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 20 } })}\n\n`
    )
  )
  stream.enqueue(encoder.encode('data: [DONE]'))
  stream.close()
  for await (const event of events) apply(event)
  assert.deepEqual(
    reply.blocks.map((block) => [block.type, block.thinking ?? block.text]),
    [
      ['thinking', '分析完成标签内容'],
      ['text', '正文字面 </think> <th'],
    ]
  )
  assert.equal(typeof reply.blocks[0].endedAt, 'number')
  assert.equal(reply.usage.output_tokens, 20)
})

test('OpenAI requests only declare web search when explicitly enabled', () => {
  const messages = [{ role: 'user', content: 'What changed today?' }]
  const disabled = buildOpenAIChatRequest({ messages }, options)
  assert.equal(disabled.tools, undefined)

  const enabled = buildOpenAIChatRequest({ messages }, { ...options, webSearch: true })
  assert.equal(enabled.tools?.[0]?.function.name, 'web_search')
  assert.equal(enabled.tool_choice, 'auto')

  const toolHistory = buildOpenAIChatRequest(
    {
      messages,
      additionalMessages: [
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'call_123',
              type: 'function',
              function: { name: 'web_search', arguments: '{"query":"news"}' },
            },
          ],
        },
        { role: 'tool', tool_call_id: 'call_123', name: 'web_search', content: '{"results":[]}' },
      ],
    },
    options
  )
  assert.deepEqual(toolHistory.messages.slice(-2), [
    {
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: 'call_123',
          type: 'function',
          function: { name: 'web_search', arguments: '{"query":"news"}' },
        },
      ],
    },
    { role: 'tool', tool_call_id: 'call_123', name: 'web_search', content: '{"results":[]}' },
  ])
})

test('OpenAI converts multiple image file blocks to ordered image_url parts', () => {
  const body = buildOpenAIChatRequest(
    {
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'file', file_id: 'local:one' } },
            { type: 'image', source: { type: 'file', file_id: 'local:two' } },
            { type: 'text', text: 'Describe this image.' },
          ],
        },
      ],
    },
    {
      ...options,
      inlineImages: new Map([
        ['local:one', 'data:image/png;base64,AAAA'],
        ['local:two', 'data:image/jpeg;base64,BBBB'],
      ]),
    }
  )
  assert.deepEqual(body.messages[1], {
    role: 'user',
    content: [
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA', detail: 'auto' } },
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,BBBB', detail: 'auto' } },
      { type: 'text', text: 'Describe this image.' },
    ],
  })
})

test('Anthropic-compatible requests inline local image files as base64 blocks', () => {
  const body = withInlineAnthropicImages(
    {
      model: 'deepseek-flash',
      system: '',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'file', file_id: 'local:one' } },
            { type: 'document', source: { type: 'file', file_id: 'file-doc' } },
            { type: 'text', text: 'Compare them.' },
          ],
        },
      ],
      thinking: { type: 'disabled' },
      tools: [],
      safety_check: { level: 'high' },
    },
    new Map([['local:one', 'data:image/png;base64,AAAA']])
  )
  assert.deepEqual(body.messages[0].content, [
    {
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: 'AAAA' },
    },
    { type: 'document', source: { type: 'file', file_id: 'file-doc' } },
    { type: 'text', text: 'Compare them.' },
  ])
})

test('OpenAI streaming tool calls become internal tool_use events', async () => {
  const chunks = [
    {
      choices: [
        {
          delta: {
            tool_calls: [
              {
                index: 0,
                id: 'call_123',
                type: 'function',
                function: { name: 'web_search', arguments: '{"query":"latest ' },
              },
            ],
          },
        },
      ],
    },
    {
      choices: [
        {
          delta: { tool_calls: [{ index: 0, function: { arguments: 'updates"}' } }] },
          finish_reason: 'tool_calls',
        },
      ],
    },
    '[DONE]',
  ]
  const body = chunks
    .map((chunk) => `data: ${typeof chunk === 'string' ? chunk : JSON.stringify(chunk)}\n\n`)
    .join('')
  const response = new Response(body, { headers: { 'content-type': 'text/event-stream' } })
  const events = []
  for await (const event of readOpenAIChatEvents(response, new AbortController().signal)) {
    events.push(event)
  }

  assert.ok(
    events.some((event) => event.type === 'message_delta' && event.delta.stop_reason === 'tool_use')
  )
  assert.ok(
    events.some(
      (event) =>
        event.type === 'content_block_start' &&
        event.content_block.type === 'tool_use' &&
        event.content_block.id === 'call_123' &&
        event.content_block.name === 'web_search' &&
        event.content_block.input.query === 'latest updates'
    )
  )
})
