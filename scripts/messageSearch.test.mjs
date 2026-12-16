import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const sourceRoot = new URL('../src/', import.meta.url).href
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL) {
      const url = new URL(specifier, context.parentURL)
      if (url.href.startsWith(sourceRoot) && url.pathname.endsWith('.js')) {
        url.pathname = `${url.pathname.slice(0, -3)}.ts`
        if (existsSync(fileURLToPath(url))) {
          return { url: url.href, shortCircuit: true }
        }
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
          sourceUrl: url,
        }),
        shortCircuit: true,
      }
    }
    return nextLoad(url, context)
  },
})

const { buildMessageSearchRecords, makeSearchExcerpt } =
  await import('../src/services/chat/messageSearch.js')

const session = {
  id: 'chat-1',
  title: 'Search branches',
  createdAt: 1,
  updatedAt: 2,
  rootMessageId: 'question-1',
  messages: [
    {
      id: 'question-1',
      role: 'user',
      content: 'Current question',
      files: [],
      createdAt: 1,
      parentId: null,
      selectedChildId: 'answer-1',
    },
    {
      id: 'answer-1',
      role: 'assistant',
      createdAt: 2,
      blocks: [
        { type: 'thinking', thinking: 'hidden internal reasoning' },
        { type: 'text', text: 'Visible assistant answer.' },
        { type: 'text', text: 'Template notification.', isTemplate: true },
      ],
      parentId: 'question-1',
      selectedChildId: 'question-2',
    },
    {
      id: 'question-2',
      role: 'user',
      content: 'Second current question',
      files: [],
      createdAt: 3,
      parentId: 'answer-1',
      selectedChildId: 'answer-2',
    },
    {
      id: 'answer-2',
      role: 'assistant',
      createdAt: 4,
      blocks: [{ type: 'text', text: 'Current branch final response' }],
      parentId: 'question-2',
    },
    {
      id: 'answer-alternate',
      role: 'assistant',
      createdAt: 5,
      blocks: [{ type: 'text', text: 'Old branch alternative response' }],
      parentId: 'question-1',
      selectedChildId: 'question-alternate',
    },
    {
      id: 'question-alternate',
      role: 'user',
      content: 'Alternate branch question',
      files: [],
      createdAt: 6,
      parentId: 'answer-alternate',
    },
  ],
}

test('indexes user messages and visible assistant text across all branches', () => {
  const records = buildMessageSearchRecords(session)
  assert.equal(records.filter((record) => record.messageId !== '__search_index_v1__').length, 6)
  assert.equal(records.find((record) => record.messageId === 'answer-1').text, 'Visible assistant answer.')
  assert.equal(records.find((record) => record.messageId === 'answer-1').currentBranch, true)
  assert.equal(records.find((record) => record.messageId === 'answer-alternate').currentBranch, false)
  assert.equal(records.some((record) => record.text.includes('internal reasoning')), false)
  assert.equal(records.some((record) => record.text.includes('Template notification')), false)
})

test('creates a centered excerpt around the match', () => {
  const text = `opening ${'x'.repeat(80)} important phrase ${'y'.repeat(80)} ending`
  const excerpt = makeSearchExcerpt(text, 'IMPORTANT PHRASE', 40)
  assert.match(excerpt, /important phrase/i)
  assert.ok(excerpt.startsWith('…'))
  assert.ok(excerpt.endsWith('…'))
})

test('keeps a version marker for sessions with no searchable messages', () => {
  const records = buildMessageSearchRecords({
    id: 'chat-empty-search',
    title: 'Empty search session',
    createdAt: 1,
    updatedAt: 2,
    messages: [],
  })

  assert.equal(records.length, 1)
  assert.equal(records[0].messageId, '__search_index_v1__')
  assert.equal(records[0].searchText, '')
})
