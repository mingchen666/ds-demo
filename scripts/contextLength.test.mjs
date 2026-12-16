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

const { CONTEXT_LENGTH_PRESETS, formatContextLength, parseContextLength } =
  await import('../src/components/settings/contextLength.ts')

test('context presets use consistent binary K and M units', () => {
  assert.deepEqual(CONTEXT_LENGTH_PRESETS, ['200K', '256K', '400K', '512K', '1M'])
  for (const [input, expected] of [
    ['200K', 204800],
    ['256K', 262144],
    ['512K', 524288],
    ['400K', 409600],
    ['1M', 1048576],
  ]) {
    assert.equal(parseContextLength(input), expected)
    assert.equal(formatContextLength(expected), input)
  }
})

test('context input accepts exact tokens, case, spaces and decimal units', () => {
  for (const [input, expected] of [
    ['262144', 262144],
    ['200000', 200000],
    [' 256k ', 262144],
    ['400 K', 409600],
    ['1m', 1048576],
    ['1.5M', 1572864],
    ['0.5K', 512],
    ['1', 1],
    ['', 262144],
    ['   ', 262144],
  ]) {
    assert.equal(parseContextLength(input), expected, input)
  }
})

test('invalid, nonintegral and unsafe token counts are rejected', () => {
  for (const input of [
    '0',
    '-256K',
    '0K',
    'K',
    '1e6',
    '256KB',
    '12abc',
    '1.2.3K',
    '1.5',
    '0.1K',
    'Infinity',
    '9007199254740992',
    '999999999999999999999M',
  ]) {
    assert.equal(parseContextLength(input), null, input)
  }
})

test('formatting handles sub-K values and M values using the same units', () => {
  assert.equal(formatContextLength(512), '512')
  assert.equal(formatContextLength(1572864), '1.5M')
  assert.equal(formatContextLength(200000), '195.3K')
})
