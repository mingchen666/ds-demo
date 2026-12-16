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

globalThis.__API_ORIGIN__ ??= 'https://api.example.invalid'

const { getConversationStats } = await import('../src/services/chat/conversationStats.ts')
const { estimateTextTokens } = await import('../src/services/chat/context.ts')

test('counts visible messages and estimates readable conversation text', () => {
  const stats = getConversationStats([
    { id: 'user-1', role: 'user', content: '你好', files: [], createdAt: 0 },
    {
      id: 'assistant-1',
      role: 'assistant',
      blocks: [
        { type: 'thinking', thinking: 'hidden reasoning' },
        { type: 'text', text: '好的' },
        { type: 'text', text: '模板提示', isTemplate: true },
      ],
      createdAt: 1,
    },
  ])

  assert.equal(stats.messageCount, 2)
  assert.equal(stats.characterCount, Array.from('用户：你好\n助手：好的').length)
  assert.equal(stats.estimatedTokens, estimateTextTokens('用户：你好\n助手：好的'))
})

test('returns zero stats for an empty current branch', () => {
  assert.deepEqual(getConversationStats([]), {
    messageCount: 0,
    characterCount: 0,
    estimatedTokens: 0,
  })
})
