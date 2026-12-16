import type { ContextSummaryRecord } from './types.js'

/** Ignore persisted in-progress states when no task is running in this page lifetime. */
export const selectSummaryStatus = (
  summaries: ContextSummaryRecord[],
  active: boolean
): ContextSummaryRecord | undefined => {
  const sorted = [...summaries].sort((left, right) => right.updatedAt - left.updatedAt)
  return sorted.find(
    (summary) => active || (summary.status !== 'pending' && summary.status !== 'running')
  )
}

/** Keep only checkpoints whose source messages are still a prefix of the current branch. */
export const filterSummariesForBranch = (
  summaries: ContextSummaryRecord[],
  sourceMessageIds?: string[]
) =>
  sourceMessageIds === undefined
    ? summaries
    : summaries.filter(
        (summary) =>
          summary.sourceMessageIds.length > 0 &&
          summary.sourceMessageIds.length <= sourceMessageIds.length &&
          summary.sourceMessageIds.every((id, index) => id === sourceMessageIds[index])
      )
