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
    return nextResolve(specifier)
  },
})

const { MAX_MESSAGE_VERSIONS, canAddMessageVersion } = await import(
  '../src/services/chat/branches.ts'
)

const createSession = (questionVersionCount, replyVersionCount) => {
  const questions = Array.from({ length: questionVersionCount }, (_, index) => ({
    id: 'question-' + (index + 1),
    role: 'user',
    parentId: null,
  }))
  const replies = Array.from({ length: replyVersionCount }, (_, index) => ({
    id: 'reply-' + (index + 1),
    role: 'assistant',
    parentId: 'question-1',
  }))
  return { rootMessageId: 'question-1', messages: [...questions, ...replies] }
}

test('message groups allow versions until the initial version plus nine additions', () => {
  const session = createSession(MAX_MESSAGE_VERSIONS - 1, MAX_MESSAGE_VERSIONS - 1)

  assert.equal(canAddMessageVersion(session, 'question-1'), true)
  assert.equal(canAddMessageVersion(session, 'reply-1'), true)
})

test('question edits and reply regenerations stop at ten versions per group', () => {
  const session = createSession(MAX_MESSAGE_VERSIONS, MAX_MESSAGE_VERSIONS)

  assert.equal(canAddMessageVersion(session, 'question-1'), false)
  assert.equal(canAddMessageVersion(session, 'reply-1'), false)
  assert.equal(canAddMessageVersion(session, 'missing'), false)
})
