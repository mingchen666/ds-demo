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

const { filterSummariesForBranch, selectSummaryStatus } =
  await import('../src/services/chat/contextSummaryStatus.ts')

const record = (status, updatedAt) => ({ status, updatedAt })

test('does not show persisted in-progress states when no task is running', () => {
  assert.equal(selectSummaryStatus([record('pending', 3), record('running', 2)], false), undefined)
})

test('shows the last completed checkpoint instead of an abandoned in-progress record', () => {
  const complete = record('complete', 1)
  assert.equal(
    selectSummaryStatus([record('running', 3), record('pending', 2), complete], false),
    complete
  )
})

test('shows an in-progress state while the task is active', () => {
  const pending = record('pending', 2)
  assert.equal(selectSummaryStatus([record('complete', 1), pending], true), pending)
})

test('does not reorder the stored records', () => {
  const records = [record('pending', 2), record('complete', 1)]
  selectSummaryStatus(records, false)
  assert.equal(records[0].status, 'pending')
})

test('branch filter only keeps checkpoints that match the current prefix', () => {
  const summaries = [
    { sourceMessageIds: ['u1', 'a1'], status: 'complete', updatedAt: 1 },
    { sourceMessageIds: ['u1', 'a1', 'u2', 'a2'], status: 'complete', updatedAt: 2 },
    { sourceMessageIds: ['u9', 'a9'], status: 'complete', updatedAt: 3 },
  ]
  assert.deepEqual(
    filterSummariesForBranch(summaries, ['u1', 'a1', 'u2', 'a2']).map(
      (item) => item.sourceMessageIds
    ),
    [
      ['u1', 'a1'],
      ['u1', 'a1', 'u2', 'a2'],
    ]
  )
  assert.equal(filterSummariesForBranch(summaries, ['u1']).length, 0)
  assert.equal(filterSummariesForBranch(summaries, undefined).length, 3)
})
