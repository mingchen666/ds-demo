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

const { getModelControls, getActiveThinkingEffort, getDeepSeekThinkingEffort } =
  await import('../src/services/providers/modelControls.ts')
const { toRequestMessages } = await import('../src/services/chat/reply.ts')
const { normalizeModelCapabilities, normalizeStoredModelCapabilities } =
  await import('../src/services/providers/types.ts')
const { isDeepSeekImageExtension, isImageExtension } = await import('../src/services/uploadExts.ts')

const provider = (protocol) => ({
  id: 'test-provider',
  name: 'Test provider',
  protocol,
  enabled: true,
  apiKey: 'test-key',
  baseUrl: 'https://example.invalid',
})
const model = (capabilities, options) => ({
  id: 'test-model',
  providerId: 'test-provider',
  name: 'Test model',
  model: 'test-model',
  enabled: true,
  capabilities,
  thinkingEffortOptions: options,
})

test('missing and basic models do not expose thinking', () => {
  for (const current of [undefined, model([])]) {
    const controls = getModelControls(current, provider('openai-chat'))
    assert.equal(controls.thinkingSupported, false)
    assert.deepEqual(controls.effortOptions, [])
    assert.equal(controls.searchSupported, current !== undefined)
  }
})

test('thinking models share effort values without per-model configuration', () => {
  for (const protocol of ['openai-chat', 'deepseek-anthropic']) {
    for (const options of [undefined, [], ['high', 'low', 'high']]) {
      const controls = getModelControls(model(['thinking'], options), provider(protocol))
      assert.equal(controls.thinkingSupported, true)
      assert.deepEqual(controls.effortOptions, ['auto', 'low', 'medium', 'high', 'max'])
      assert.equal(getActiveThinkingEffort(controls.effortOptions, 'auto'), 'auto')
      assert.equal(getActiveThinkingEffort(controls.effortOptions, 'medium'), 'medium')
      assert.equal(getActiveThinkingEffort(controls.effortOptions, 'xhigh'), 'max')
    }
  }
  assert.deepEqual(getModelControls(model([], ['high']), provider('openai-chat')).effortOptions, [])
})

test('DeepSeek supports native search without a per-model declaration', () => {
  const controls = getModelControls(model(['thinking', 'vision']), provider('deepseek-anthropic'))
  assert.equal(controls.thinkingSupported, true)
  assert.equal(controls.searchSupported, true)
  assert.equal(controls.attachmentSupported, true)
  assert.equal(controls.visionSupported, true)
  assert.deepEqual(controls.effortOptions, ['auto', 'low', 'medium', 'high', 'max'])
  assert.equal(controls.nativeSearchSupported, true)
  assert.equal(getActiveThinkingEffort(controls.effortOptions, 'medium'), 'medium')
  assert.equal(getActiveThinkingEffort(controls.effortOptions, 'max'), 'max')

  const fileOnly = getModelControls(model([]), provider('deepseek-anthropic'))
  assert.equal(fileOnly.attachmentSupported, true)
  assert.equal(fileOnly.visionSupported, false)
})

test('model exceptions are optional and fall back to the provider request format', () => {
  const thinkingModel = model(['thinking'])
  const dashscope = { ...provider('openai-chat'), id: 'dashscope' }
  const inherited = getModelControls(thinkingModel, dashscope)
  assert.equal(inherited.thinkingPreset, 'enable-thinking')
  assert.equal(inherited.thinkingCanToggle, true)
  assert.deepEqual(inherited.effortOptions, [])

  const glm = getModelControls(
    { ...thinkingModel, model: 'glm-5.3' },
    { ...dashscope, id: 'zhipu' }
  )
  assert.equal(glm.thinkingPreset, 'thinking-type')
  assert.equal(glm.thinkingCanToggle, true)

  const alwaysOnOverride = getModelControls(
    { ...thinkingModel, thinkingPresetOverride: 'thinking-type-always' },
    { ...dashscope, id: 'zhipu' }
  )
  assert.equal(alwaysOnOverride.thinkingAlwaysOn, true)
  assert.equal(alwaysOnOverride.thinkingCanToggle, false)
  assert.deepEqual(alwaysOnOverride.effortOptions, ['auto', 'low', 'high', 'max'])

  const override = getModelControls(
    { ...thinkingModel, thinkingPresetOverride: 'effort-none' },
    dashscope
  )
  assert.equal(override.thinkingCanToggle, true)
  assert.equal(override.thinkingPreset, 'effort-none')

  const generic = getModelControls(thinkingModel, provider('openai-chat'))
  assert.equal(generic.thinkingPreset, 'effort')
  assert.equal(generic.thinkingCanToggle, true)

  const noControlOverride = getModelControls(
    { ...thinkingModel, thinkingPresetOverride: 'uncontrolled' },
    dashscope
  )
  assert.equal(noControlOverride.thinkingCanToggle, false)
})

test('legacy attachments capability migrates to vision without duplicates', () => {
  assert.deepEqual(normalizeModelCapabilities(['thinking', 'attachments']), ['thinking', 'vision'])
  assert.deepEqual(normalizeModelCapabilities(['vision', 'attachments', 'vision']), ['vision'])
})

test('legacy DeepSeek V4 Pro attachments migrate to its supported capabilities', () => {
  assert.deepEqual(
    normalizeStoredModelCapabilities('deepseek-v4-pro', 'deepseek-official', 'deepseek-v4-pro', [
      'thinking',
      'read-url',
      'attachments',
    ]),
    ['thinking', 'read-url']
  )
  assert.deepEqual(
    normalizeStoredModelCapabilities('deepseek-v4-pro', 'deepseek-official', 'deepseek-v4-pro', [
      'thinking',
      'web-search',
      'vision',
      'speech',
    ]),
    ['thinking', 'web-search', 'speech']
  )
  assert.deepEqual(
    normalizeStoredModelCapabilities('custom-profile', 'deepseek-official', 'deepseek-v4-pro', [
      'vision',
    ]),
    ['vision']
  )
})

test('image files are recognized by extension when MIME metadata is missing', () => {
  assert.equal(isImageExtension('photo.png'), true)
  assert.equal(isImageExtension('scan.tiff'), true)
  assert.equal(isImageExtension('notes.txt'), false)
})

test('DeepSeek image understanding only accepts its documented formats', () => {
  for (const name of ['a.jpg', 'b.JPEG', 'c.png', 'd.gif', 'e.webp']) {
    assert.equal(isDeepSeekImageExtension(name), true, name)
  }
  for (const name of ['a.svg', 'b.bmp', 'c.tiff', 'd.ico', 'e.avif', 'f.apng', 'text.txt']) {
    assert.equal(isDeepSeekImageExtension(name), false, name)
  }
})

test('unsupported preferred effort falls back only to a declared value', () => {
  assert.equal(getActiveThinkingEffort(['low', 'medium'], 'max'), 'low')
  assert.equal(getActiveThinkingEffort([], 'high'), undefined)
})

test('OpenAI tool calling is available by default without a model capability flag', () => {
  const controls = getModelControls(model([]), provider('openai-chat'))
  assert.equal(controls.searchSupported, true)
  assert.equal(controls.nativeSearchSupported, false)
  assert.equal(controls.toolCallingSupported, true)
  assert.equal(controls.attachmentSupported, false)
  assert.equal(controls.visionSupported, false)

  const toolControls = getModelControls(
    model(['web-search', 'tool-calling']),
    provider('openai-chat')
  )
  assert.equal(toolControls.toolCallingSupported, true)
  assert.equal(getModelControls(model([]), provider('openai-chat')).toolCallingSupported, true)
  assert.equal(getModelControls(undefined, provider('openai-chat')).toolCallingSupported, false)
  assert.equal(
    getModelControls(model([]), provider('deepseek-anthropic')).toolCallingSupported,
    true
  )
})

test('OpenAI vision models support image attachments without document uploads', () => {
  const controls = getModelControls(model(['vision']), provider('openai-chat'))
  assert.equal(controls.attachmentSupported, true)
  assert.equal(controls.documentSupported, false)
  assert.equal(controls.visionSupported, true)
})

test('DeepSeek document uploads require a filled official API key', () => {
  const visionModel = model(['vision'])
  const withoutKey = getModelControls(visionModel, {
    ...provider('deepseek-anthropic'),
    apiKey: '',
  })
  assert.equal(withoutKey.documentSupported, false)
  assert.equal(withoutKey.visionSupported, true)
  assert.equal(withoutKey.attachmentSupported, true)

  const textOnly = getModelControls(model([]), { ...provider('deepseek-anthropic'), apiKey: ' ' })
  assert.equal(textOnly.documentSupported, false)
  assert.equal(textOnly.attachmentSupported, false)

  const withKey = getModelControls(model([]), provider('deepseek-anthropic'))
  assert.equal(withKey.documentSupported, true)
  assert.equal(withKey.attachmentSupported, true)
})

test('multiple images are preserved as ordered file blocks', () => {
  const messages = toRequestMessages([], {
    id: 'question',
    role: 'user',
    content: 'Compare these images',
    createdAt: 0,
    files: [
      {
        id: 'one',
        serverId: 'file_one',
        name: 'one.png',
        size: 1,
        isImage: true,
        mimeType: 'image/png',
      },
      {
        id: 'two',
        serverId: 'file_two',
        name: 'two.png',
        size: 1,
        isImage: true,
        mimeType: 'image/png',
      },
      {
        id: 'three',
        serverId: 'file_three',
        name: 'three.png',
        size: 1,
        isImage: true,
        mimeType: 'image/png',
      },
    ],
  })
  assert.deepEqual(messages[0].content, [
    { type: 'image', source: { type: 'file', file_id: 'file_one' } },
    { type: 'image', source: { type: 'file', file_id: 'file_two' } },
    { type: 'image', source: { type: 'file', file_id: 'file_three' } },
    { type: 'text', text: 'Compare these images' },
  ])
})

test('shared effort choices map to DeepSeek protocol values at request time', () => {
  assert.equal(getDeepSeekThinkingEffort('low'), 'low')
  assert.equal(getDeepSeekThinkingEffort('medium'), 'high')
  assert.equal(getDeepSeekThinkingEffort('high'), 'high')
  assert.equal(getDeepSeekThinkingEffort('xhigh'), 'max')
  assert.equal(getDeepSeekThinkingEffort('max'), 'max')
  assert.equal(getDeepSeekThinkingEffort('auto'), undefined)
  assert.equal(getDeepSeekThinkingEffort(undefined), 'high')
})
