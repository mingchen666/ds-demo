import * as db from './db.js'
import { useChatStore } from './store.js'
import { makeSearchExcerpt, type MessageSearchRecord } from './messageSearch.js'

export type ChatSearchResult = MessageSearchRecord & {
  title: string
  excerpt: string
  sessionUpdatedAt: number
}

export const searchChatMessages = async (
  query: string,
  onIndexProgress?: (completed: number, total: number) => void
): Promise<ChatSearchResult[]> => {
  const normalized = query.trim()
  if (!normalized) {
    return []
  }
  const state = useChatStore.getState()
  const indexed = new Set(await db.getSearchIndexedSessionIds())
  const missing = state.sessions.filter((session) => !indexed.has(session.id))
  for (const [index, summary] of missing.entries()) {
    const cached = useChatStore.getState().sessionCache
    const session = Object.hasOwn(cached, summary.id) ? cached[summary.id] : await db.loadSession(summary.id)
    if (session) {
      await db.indexSessionSearch(session)
    }
    onIndexProgress?.(index + 1, missing.length)
  }
  const [records, summaries] = await Promise.all([db.searchMessages(normalized), db.loadSessionSummaries()])
  const summaryById = new Map(summaries.map((summary) => [summary.id, summary]))
  return records
    .flatMap((record) => {
      const summary = summaryById.get(record.sessionId)
      return summary
        ? [{
            ...record,
            title: summary.title,
            excerpt: makeSearchExcerpt(record.text, normalized),
            sessionUpdatedAt: summary.updatedAt,
          }]
        : []
    })
    .sort((left, right) => right.sessionUpdatedAt - left.sessionUpdatedAt || right.createdAt - left.createdAt)
    .slice(0, 100)
}
