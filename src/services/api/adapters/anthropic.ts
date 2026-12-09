import type {
  CreateMessageRequest,
  FileBlockParam,
  MessageParam,
  MessageStreamEvent,
  TextBlockParam,
  ToolResultBlockParam,
  ToolUseBlock,
} from '../types.js'

export const withInlineAnthropicImages = (
  body: CreateMessageRequest,
  inlineImages: ReadonlyMap<string, string>
): CreateMessageRequest => ({
  ...body,
  messages: body.messages.map((message): MessageParam => {
    if (message.role !== 'user' || typeof message.content === 'string') {
      return message
    }
    const content: (TextBlockParam | FileBlockParam | ToolResultBlockParam)[] =
      message.content.flatMap(
        (block): (TextBlockParam | FileBlockParam | ToolResultBlockParam)[] => {
          if (block.type !== 'image' || block.source.type !== 'file') {
            return [block]
          }
          const image = inlineImages.get(block.source.file_id)
          const separator = image?.indexOf(',') ?? -1
          const metadata = separator >= 0 ? image?.slice(5, separator).split(';') : undefined
          if (!image || metadata?.[1] !== 'base64' || !metadata[0]?.startsWith('image/')) {
            return [block]
          }
          return [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: metadata[0],
                data: image.slice(separator + 1),
              },
            },
          ]
        }
      )
    return { role: 'user', content }
  }),
})

export async function* readAnthropicToolEvents(
  events: AsyncIterable<MessageStreamEvent>
): AsyncGenerator<MessageStreamEvent> {
  const pending = new Map<number, { block: ToolUseBlock; arguments: string }>()
  for await (const event of events) {
    if (event.type === 'content_block_start' && event.content_block.type === 'tool_use') {
      pending.set(event.index, { block: event.content_block, arguments: '' })
      continue
    }
    if (event.type === 'content_block_delta' && event.delta.type === 'input_json_delta') {
      const tool = pending.get(event.index)
      if (tool) {
        tool.arguments += event.delta.partial_json
      }
      continue
    }
    if (event.type === 'content_block_stop') {
      const tool = pending.get(event.index)
      if (tool) {
        let input = tool.block.input
        if (tool.arguments) {
          try {
            input = JSON.parse(tool.arguments)
          } catch {
            input = null
          }
        }
        yield {
          type: 'content_block_start',
          index: event.index,
          content_block: {
            ...tool.block,
            input,
            ...(tool.arguments ? { rawArguments: tool.arguments } : {}),
          },
        }
        pending.delete(event.index)
      }
    }
    yield event
  }
  if (pending.size > 0) {
    throw new Error('Incomplete search tool call stream')
  }
}
