import { estimateTextTokens } from './context.js'
import { contextSourceText } from './contextFingerprint.js'
import type { Message } from './types.js'

export const getConversationStats = (messages: Message[]) => {
  const text = messages.map(contextSourceText).join('\n')
  return {
    messageCount: messages.length,
    characterCount: Array.from(text).length,
    estimatedTokens: estimateTextTokens(text),
  }
}
