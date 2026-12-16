import { getVisibleMessages } from './branches.js'
import type { Message, Session } from './types.js'

export const SEARCH_INDEX_MARKER_ID = '__search_index_v1__'

export type MessageSearchRecord = {
  id: string
  sessionId: string
  messageId: string
  role: 'user' | 'assistant'
  createdAt: number
  text: string
  searchText: string
  currentBranch: boolean
}

const searchableText = (message: Message) =>
  message.role === 'user'
    ? message.content.trim()
    : message.blocks
        .filter((block) => block.type === 'text' && !block.isTemplate)
        .map((block) => (block.type === 'text' ? block.text : ''))
        .join('\n')
        .trim()

export const buildMessageSearchRecords = (session: Session): MessageSearchRecord[] => {
  const current = new Set(getVisibleMessages(session).map((message) => message.id))
  const records = session.messages.flatMap((message) => {
    const text = searchableText(message)
    if (!text) {
      return []
    }
    return [
      {
        id: `${session.id}:${message.id}`,
        sessionId: session.id,
        messageId: message.id,
        role: message.role,
        createdAt: message.createdAt,
        text,
        searchText: text.toLowerCase(),
        currentBranch: current.has(message.id),
      },
    ]
  })
  return [
    ...records,
    {
      id: `${session.id}:${SEARCH_INDEX_MARKER_ID}`,
      sessionId: session.id,
      messageId: SEARCH_INDEX_MARKER_ID,
      role: 'user',
      createdAt: session.updatedAt,
      text: '',
      searchText: '',
      currentBranch: false,
    },
  ]
}

export const makeSearchExcerpt = (text: string, query: string, limit = 136) => {
  const normalized = text.toLowerCase()
  const index = normalized.indexOf(query.toLowerCase())
  if (text.length <= limit) {
    return text
  }
  const start = Math.max(0, Math.min(index - Math.floor(limit / 3), text.length - limit))
  const excerpt = text.slice(start, start + limit)
  return `${start > 0 ? '…' : ''}${excerpt}${start + limit < text.length ? '…' : ''}`
}
