import type { Message } from './types.js'

const SUMMARY_TOOL_TEXT_LIMIT = 2_000

const clip = (text: string) =>
  text.length <= SUMMARY_TOOL_TEXT_LIMIT
    ? text
    : `${text.slice(0, SUMMARY_TOOL_TEXT_LIMIT)}…（已截断 ${text.length - SUMMARY_TOOL_TEXT_LIMIT} 字）`

const renderSourceText = (message: Message, compactTools: boolean) => {
  if (message.role === 'user') {
    const files = message.files.length
      ? `\n附件：${message.files.map((file) => file.name).join('、')}`
      : ''
    return `用户：${message.content}${files}`
  }
  const toolText = (text: string) => (compactTools ? clip(text) : text)
  const parts = message.blocks.flatMap((block) => {
    if (block.type === 'thinking') {
      return []
    }
    if (block.type === 'text') {
      return block.isTemplate || !block.text.trim() ? [] : [block.text]
    }
    if (block.type === 'server_tool_use') {
      return [`工具调用 (${block.kind})：${toolText(JSON.stringify(block.input))}`]
    }
    if (block.type === 'web_search_tool_result') {
      return block.content.map((result) =>
        result.type === 'web_search_result'
          ? `搜索结果：${result.title}\n${result.url}\n${toolText(result.snippet)}`
          : `搜索失败：${result.error_code}`
      )
    }
    if (block.content.type === 'web_fetch_result') {
      return [
        `网页读取 (${block.kind})：${block.content.content.title ?? ''}\n${block.content.url}\n${toolText(block.content.content.source.data)}`,
      ]
    }
    return [`网页读取失败：${block.content.error_code}`]
  })
  return `助手：${parts.join('\n')}`
}

export const contextSourceText = (message: Message) => renderSourceText(message, false)

/** 生成摘要用：旧工具结果只保留片段，避免单次网页读取撑爆摘要输入。 */
export const contextSourceTextForSummary = (message: Message) => renderSourceText(message, true)

export const contextSourceHash = (messages: Message[]) => {
  let hash = 2166136261
  for (const message of messages) {
    const value = `${message.id}\u0000${contextSourceText(message)}\n`
    for (const character of value) {
      hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
    }
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}
