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

const {
  DEFAULT_CONTEXT_COMPRESSION_THRESHOLD_PERCENT,
  DEFAULT_RECENT_CONTEXT_WINDOW_PERCENT,
  canCompressManually,
  getManualSummaryOutputTokens,
  getRecentContextWindowRoundCount,
  isContextCompressionThresholdReached,
  normalizeContextCompressionThresholdPercent,
  normalizeRecentContextWindowPercent,
  resolveContextLength,
} = await import('../src/services/chat/contextPolicy.ts')

test('context policy percentages use stable defaults and bounds', () => {
  assert.equal(DEFAULT_CONTEXT_COMPRESSION_THRESHOLD_PERCENT, 80)
  assert.equal(DEFAULT_RECENT_CONTEXT_WINDOW_PERCENT, 20)
  assert.equal(normalizeContextCompressionThresholdPercent(undefined), 80)
  assert.equal(normalizeContextCompressionThresholdPercent(10), 50)
  assert.equal(normalizeContextCompressionThresholdPercent(99), 95)
  assert.equal(normalizeRecentContextWindowPercent(undefined), 20)
  assert.equal(normalizeRecentContextWindowPercent(1), 5)
  assert.equal(normalizeRecentContextWindowPercent(80), 50)
})

test('compression threshold follows the configured percentage', () => {
  assert.equal(isContextCompressionThresholdReached(799, 1000, 80), false)
  assert.equal(isContextCompressionThresholdReached(800, 1000, 80), true)
  assert.equal(isContextCompressionThresholdReached(949, 1000, 95), false)
  assert.equal(isContextCompressionThresholdReached(950, 1000, 95), true)
})

test('recent raw window is token-based and keeps at least two rounds', () => {
  assert.equal(getRecentContextWindowRoundCount([100, 100, 100, 100], 1000, 20), 2)
  assert.equal(getRecentContextWindowRoundCount([100, 100, 100, 100, 100], 1000, 20), 2)
  assert.equal(getRecentContextWindowRoundCount([100, 50, 100, 100, 100], 1000, 20), 2)
  assert.equal(getRecentContextWindowRoundCount([100, 100, 100, 100], 1000, 50), 4)
  assert.equal(getRecentContextWindowRoundCount([1000, 1000, 1000], 1000, 20), 2)
})

test('manual compression requires enough source content', () => {
  assert.equal(canCompressManually(0), false)
  assert.equal(canCompressManually(1_999), false)
  assert.equal(canCompressManually(2_000), true)
})

test('manual compression targets 15% of the source and stays bounded', () => {
  assert.equal(getManualSummaryOutputTokens(2_000, 65_536), 512)
  assert.equal(getManualSummaryOutputTokens(8_000, 65_536), 1_200)
  assert.equal(getManualSummaryOutputTokens(100_000, 65_536), 15_000)
  // 小窗口模型仍受其摘要输出上限约束。
  assert.equal(getManualSummaryOutputTokens(100_000, 2_048), 2_048)
})

test('session budget only lowers the model window', () => {
  assert.equal(resolveContextLength(262_144, undefined), 262_144)
  assert.equal(resolveContextLength(262_144, 131_072), 131_072)
  assert.equal(resolveContextLength(131_072, 262_144), 131_072)
  assert.equal(resolveContextLength(undefined, 131_072), 131_072)
  assert.equal(resolveContextLength(undefined, undefined), 262_144)
})
