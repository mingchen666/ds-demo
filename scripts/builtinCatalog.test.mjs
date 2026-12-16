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

globalThis.__API_ORIGIN__ = 'https://api.deepseek.com'

const {
  BUILTIN_CATALOG_VERSION,
  BUILTIN_MODEL_CATALOG,
  mergeBuiltinCatalog,
} = await import('../src/services/providers/builtinCatalog.ts')
const { DEFAULT_MODELS, DEFAULT_PROVIDERS } = await import('../src/services/providers/defaults.ts')

const providers = DEFAULT_PROVIDERS.map((provider) => ({ id: provider.id }))

test('every built-in provider has presets with unique provider/model keys', () => {
  assert.equal(BUILTIN_CATALOG_VERSION, 1)

  const builtinProviderIds = new Set(
    DEFAULT_PROVIDERS.filter((provider) => provider.id !== 'custom-provider').map(
      (provider) => provider.id
    )
  )
  const catalogProviderIds = new Set(BUILTIN_MODEL_CATALOG.map((preset) => preset.providerId))
  assert.deepEqual(catalogProviderIds, builtinProviderIds)

  const keys = BUILTIN_MODEL_CATALOG.map((preset) => `${preset.providerId}:${preset.model}`)
  assert.equal(new Set(keys).size, keys.length)
  assert.equal(new Set(BUILTIN_MODEL_CATALOG.map((preset) => preset.id)).size, keys.length)
})

test('presets use the documented context windows and output limits', () => {
  const expected = {
    'deepseek-official:deepseek-flash': [1_048_576, 393_216, 'thinking,vision'],
    'deepseek-official:deepseek-v4-pro': [1_048_576, 393_216, 'thinking'],
    'dashscope:qwen4-max': [1_048_576, 262_144, 'thinking,vision'],
    'dashscope:qwen3.7-plus': [1_048_576, 131_072, 'thinking,vision'],
    'dashscope:qwen3.8-flash': [1_048_576, 131_072, 'thinking,vision'],
    'zhipu:glm-5.3': [1_048_576, 131_072, 'thinking'],
    'zhipu:glm-5.3-flash': [1_048_576, 131_072, 'thinking,vision'],
    'moonshot:kimi-k3.1-pro': [1_048_576, 131_072, 'thinking,vision'],
    'moonshot:kimi-k3.1-pro-highspeed': [1_048_576, 131_072, 'thinking,vision'],
    'moonshot:kimi-k3': [1_048_576, 131_072, 'thinking,vision'],
    'siliconflow:deepseek-ai/DeepSeek-V4.1-Flash': [1_048_576, 393_216, 'thinking,vision'],
    'siliconflow:deepseek-ai/DeepSeek-V3.2': [167_936, 167_936, 'thinking'],
    'siliconflow:Qwen/Qwen3.8-27B': [262_144, 262_144, 'thinking,vision'],
  }

  for (const preset of BUILTIN_MODEL_CATALOG) {
    const [contextLength, maxOutputTokens, capabilities] =
      expected[`${preset.providerId}:${preset.model}`]
    assert.equal(preset.contextLength, contextLength, preset.model)
    assert.equal(preset.maxOutputTokens, maxOutputTokens, preset.model)
    assert.equal(preset.capabilities.join(','), capabilities, preset.model)
    assert.ok(preset.maxOutputTokens <= preset.contextLength, preset.model)
  }
})

test('default profiles are built from the catalog with stable ids', () => {
  assert.equal(DEFAULT_MODELS.length, BUILTIN_MODEL_CATALOG.length)
  for (const preset of BUILTIN_MODEL_CATALOG) {
    const profile = DEFAULT_MODELS.find(
      (model) => model.providerId === preset.providerId && model.model === preset.model
    )
    assert.ok(profile, preset.model)
    assert.equal(profile.id, preset.id)
    assert.equal(profile.enabled, true)
    assert.equal(profile.contextLength, preset.contextLength)
    assert.equal(profile.maxOutputTokens, preset.maxOutputTokens)
  }
})

test('merge adds missing presets, corrects legacy windows and stays idempotent', () => {
  const legacy = [
    {
      id: 'deepseek-flash',
      providerId: 'deepseek-official',
      name: 'DeepSeek Flash',
      model: 'deepseek-flash',
      enabled: true,
      capabilities: ['thinking', 'vision'],
      contextLength: 262_144,
    },
    {
      id: 'custom-1',
      providerId: 'deepseek-official',
      name: 'My Tuned Model',
      model: 'my-model',
      enabled: true,
      capabilities: [],
      contextLength: 131_072,
      temperature: 0.3,
    },
  ]
  let nextId = 0
  const createId = () => `generated-${nextId++}`

  const first = mergeBuiltinCatalog(legacy, providers, createId)
  const deepseek = first.models.find((model) => model.id === 'deepseek-flash')
  assert.equal(deepseek.name, 'DeepSeek V4.1 Flash')
  assert.equal(deepseek.contextLength, 1_048_576)
  assert.equal(deepseek.maxOutputTokens, 393_216)
  assert.equal(deepseek.capabilities.join(','), 'thinking,vision')

  const custom = first.models.find((model) => model.id === 'custom-1')
  assert.equal(custom.name, 'My Tuned Model')
  assert.equal(custom.contextLength, 131_072)
  assert.equal(custom.temperature, 0.3)

  assert.equal(first.added.length, BUILTIN_MODEL_CATALOG.length - 1)
  assert.ok(first.models.some((model) => model.model === 'qwen4-max'))
  assert.ok(first.models.some((model) => model.model === 'kimi-k3.1-pro'))

  const second = mergeBuiltinCatalog(first.models, providers, createId)
  assert.equal(second.added.length, 0)
  assert.equal(second.updated.length, 0)
  assert.equal(second.models.length, first.models.length)

  const restoreOnly = mergeBuiltinCatalog(legacy, providers, createId, false)
  assert.equal(restoreOnly.updated.length, 0)
  assert.equal(
    restoreOnly.models.find((model) => model.id === 'deepseek-flash').contextLength,
    262_144
  )
  assert.equal(restoreOnly.added.length, BUILTIN_MODEL_CATALOG.length - 1)
})

test('merge keeps user-renamed presets and their thinking overrides', () => {
  const models = [
    {
      id: 'glm',
      providerId: 'zhipu',
      name: '团队专用 GLM',
      model: 'glm-5.3',
      enabled: true,
      capabilities: ['thinking'],
      contextLength: 262_144,
      thinkingPresetOverride: 'thinking-type-effort',
    },
  ]
  const merged = mergeBuiltinCatalog(models, providers, () => 'generated')
  const glm = merged.models.find((model) => model.model === 'glm-5.3')
  assert.equal(glm.name, '团队专用 GLM')
  assert.equal(glm.contextLength, 1_048_576)
  assert.equal(glm.thinkingPresetOverride, 'thinking-type-effort')
})
