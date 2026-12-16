import { translate, type TranslationMessage } from '../../i18n/index.js'
import { resizeUploadImage } from '../../utils/resizeUploadImage.js'
import { normalizeOpenAIApiKey, openAIApiUrl } from './openaiConnection.js'
import { readMessageEvent, readMessageUsage } from './parseEvent.js'
import { readServerSentEvents } from './sse.js'
import {
  buildOpenAIChatRequest,
  OpenAIChatStreamError,
  readOpenAIChatEvents,
  type OpenAIChatAdapterOptions,
  type OpenAIConversationMessage,
} from './adapters/openaiChat.js'
import { withInlineAnthropicImages } from './adapters/anthropic.js'
import type {
  ApiErrorBody,
  CreateMessageRequest,
  FileObject,
  FilePurpose,
  MessageStreamEvent,
  MessageUsage,
} from './types.js'

/** 构建期 API 地址，默认 https://api.deepseek.com；本地开发支持开发服务器代理 */
export const API_ORIGIN = __API_ORIGIN__
/** Anthropic 兼容接口的前缀 */
const ANTHROPIC_BASE_URL = `${API_ORIGIN}/anthropic/v1`
export const deepSeekMessagesUrl = (baseUrl = API_ORIGIN) => {
  const url = new URL(baseUrl.trim(), globalThis.location?.href)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new TypeError('Invalid API base URL')
  }
  const basePath = url.pathname.replace(/\/+$/, '').replace(/\/anthropic\/v1(?:\/messages)?$/, '')
  url.pathname = `${basePath}/anthropic/v1/messages`
  url.hash = ''
  return url.href
}
/** 引用 Files API 上传的图片、调用 Anthropic 兼容 Files API 时必须携带 */
const FILES_BETA = 'files-api-2025-04-14'

export type ApiErrorKind =
  /** 非 2xx 响应 */
  | 'http'
  /** 流中返回的错误帧（如等待生成超时），随后连接关闭 */
  | 'stream'
  /** 请求没有到达服务端（断网、跨域被拦截等） */
  | 'network'
  /** 流在 message_stop 之前结束 */
  | 'interrupted'
  /** 响应不符合协议（如非 SSE 响应） */
  | 'protocol'

export class ApiError extends Error {
  readonly localMessage?: TranslationMessage

  constructor(
    readonly kind: ApiErrorKind,
    message: string | TranslationMessage,
    readonly status?: number,
    readonly usage?: MessageUsage
  ) {
    super(typeof message === 'string' ? message : translate(message.key, message.params))
    this.name = 'ApiError'
    this.localMessage = typeof message === 'string' ? undefined : message
  }
}

const isErrorBody = (value: unknown): value is ApiErrorBody =>
  typeof value === 'object' &&
  value !== null &&
  'error' in value &&
  typeof (value as ApiErrorBody).error?.message === 'string'

const readErrorResponse = async (
  response: Response,
  kind: 'http' | 'protocol' = 'http',
  fallback = response.statusText
): Promise<ApiError> => {
  const text = await response.text().catch(() => '')
  let message = text || fallback
  try {
    const body: unknown = JSON.parse(text)
    if (isErrorBody(body)) {
      message = body.error.message
    }
  } catch {
    // 非 JSON 响应体直接展示原文
  }
  return new ApiError(kind, message, response.status)
}

const responseText = (value: unknown): string => {
  if (typeof value === 'string') {
    return value
  }
  if (!Array.isArray(value)) {
    return ''
  }
  return value
    .map((part) => {
      if (typeof part === 'string') {
        return part
      }
      if (typeof part === 'object' && part !== null && 'text' in part) {
        const text = (part as { text?: unknown }).text
        return typeof text === 'string' ? text : ''
      }
      return ''
    })
    .join('')
}

const readJsonBody = async (response: Response): Promise<unknown> => {
  const text = await response.text().catch(() => '')
  if (!text) {
    return undefined
  }
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new ApiError('protocol', '服务商返回的内容不是有效 JSON', response.status)
  }
}

const extractOpenAIText = (body: unknown) => {
  if (typeof body !== 'object' || body === null) {
    return ''
  }
  const value = body as {
    choices?: { message?: { content?: unknown }; text?: unknown }[]
    output_text?: unknown
  }
  const choice = value.choices?.[0]
  return responseText(choice?.message?.content ?? choice?.text ?? value.output_text)
}

const extractAnthropicText = (body: unknown) => {
  if (typeof body !== 'object' || body === null) {
    return ''
  }
  const value = body as { content?: unknown }
  return responseText(value.content)
}

export const request = async (url: string, init: RequestInit): Promise<Response> => {
  let response: Response
  try {
    response = await fetch(url, init)
  } catch (error) {
    if (init.signal?.aborted) {
      throw error
    }
    throw new ApiError('network', error instanceof Error ? error.message : String(error))
  }
  if (!response.ok) {
    throw await readErrorResponse(response)
  }
  return response
}

const anthropicHeaders = (apiKey: string, beta: boolean): Record<string, string> => ({
  // DeepSeek 兼容接口的鉴权方式，也可使用 Authorization: Bearer。
  'x-api-key': normalizeOpenAIApiKey(apiKey),
  // Files API 和通过 file_id 引用图片时必传；纯文本聊天无需携带。
  ...(beta ? { 'anthropic-beta': FILES_BETA } : {}),
})

/** 用 GET /models 校验 API Key（不产生费用） */
export const verifyApiKey = async (apiKey: string, signal?: AbortSignal): Promise<void> => {
  await request(`${API_ORIGIN}/models`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${apiKey}` },
    signal,
  })
}

/**
 * POST /anthropic/v1/files 上传附件（不设过期时间，会话里的历史附件一直可用）。
 * purpose 为 null 时不传该字段（图片）；purpose 必须排在 file 之前。
 */
export const uploadFile = async (
  apiKey: string,
  file: File,
  purpose: FilePurpose | null,
  signal?: AbortSignal
): Promise<FileObject> => {
  const form = new FormData()
  if (purpose) {
    form.append('purpose', purpose)
  }
  form.append('file', purpose === null ? await resizeUploadImage(file, signal) : file)
  const response = await request(`${ANTHROPIC_BASE_URL}/files`, {
    method: 'POST',
    headers: anthropicHeaders(apiKey, true),
    body: form,
    signal,
  })
  return (await response.json()) as FileObject
}

/** DELETE /anthropic/v1/files/{file_id} */
export const deleteFile = async (apiKey: string, fileId: string): Promise<void> => {
  await request(`${ANTHROPIC_BASE_URL}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: anthropicHeaders(apiKey, true),
  })
}

const hasRemoteFile = (body: CreateMessageRequest) =>
  body.messages.some(
    (message) =>
      typeof message.content !== 'string' &&
      message.content.some(
        (block) =>
          block.type === 'document' || (block.type === 'image' && block.source.type === 'file')
      )
  )

/**
 * POST /anthropic/v1/messages（stream: true），逐个产出流式事件，收到 message_stop 时结束。
 * ping、保活注释与无法解析的内容不产出；中止请求时抛出 signal 的 AbortError。
 */
export async function* streamMessage(
  apiKey: string,
  body: CreateMessageRequest,
  signal: AbortSignal,
  options: { inlineImages?: ReadonlyMap<string, string>; baseUrl?: string } = {}
): AsyncGenerator<MessageStreamEvent> {
  const requestBody = options.inlineImages
    ? withInlineAnthropicImages(body, options.inlineImages)
    : body
  const response = await request(deepSeekMessagesUrl(options.baseUrl), {
    method: 'POST',
    headers: {
      ...anthropicHeaders(apiKey, hasRemoteFile(requestBody)),
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({ ...requestBody, stream: true }),
    signal,
  })
  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.body || !contentType.includes('text/event-stream')) {
    throw await readErrorResponse(response, 'protocol', '')
  }
  for await (const { event: eventName, data } of readServerSentEvents(response.body, signal)) {
    let payload: unknown
    try {
      payload = JSON.parse(data)
    } catch {
      if (eventName !== 'error') {
        continue
      }
    }
    if (isErrorBody(payload)) {
      throw new ApiError(
        'stream',
        payload.error.message,
        undefined,
        readMessageUsage('usage' in payload ? payload.usage : undefined)
      )
    }
    if (eventName === 'error') {
      throw new ApiError('stream', data)
    }
    const event = readMessageEvent(payload)
    if (!event) {
      continue
    }
    yield event
    if (event.type === 'message_stop') {
      return
    }
  }
  // 服务端没有提供错误内容时保持为空，不推测断流原因。
  throw new ApiError('interrupted', '')
}

export async function* streamOpenAIChatMessage(
  apiKey: string,
  baseUrl: string,
  body: Pick<CreateMessageRequest, 'messages'>,
  options: Omit<OpenAIChatAdapterOptions, 'apiKey' | 'baseUrl'> & {
    additionalMessages?: OpenAIConversationMessage[]
  },
  signal: AbortSignal
): AsyncGenerator<MessageStreamEvent> {
  const response = await request(openAIApiUrl(baseUrl, 'chat/completions'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${normalizeOpenAIApiKey(apiKey)}`,
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(
      buildOpenAIChatRequest(
        { ...body, additionalMessages: options.additionalMessages },
        { ...options, baseUrl, apiKey }
      )
    ),
    signal,
  })
  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.body || !contentType.includes('text/event-stream')) {
    throw await readErrorResponse(response, 'protocol', '')
  }
  try {
    for await (const event of readOpenAIChatEvents(response, signal, options.onReasoning, options.onText)) {
      yield event
      if (event.type === 'message_stop') {
        return
      }
    }
  } catch (error) {
    if (error instanceof OpenAIChatStreamError) {
      throw new ApiError('stream', error.message)
    }
    throw error
  }
  throw new ApiError('interrupted', '')
}

/** Non-streaming OpenAI-compatible request used for short background tasks such as titles. */
export const requestOpenAIChatMessage = async (
  apiKey: string,
  baseUrl: string,
  body: Pick<CreateMessageRequest, 'messages'>,
  options: Parameters<typeof streamOpenAIChatMessage>[3],
  signal: AbortSignal
): Promise<string> => {
  const response = await request(openAIApiUrl(baseUrl, 'chat/completions'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${normalizeOpenAIApiKey(apiKey)}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(
      buildOpenAIChatRequest(
        { ...body, additionalMessages: options.additionalMessages },
        { ...options, baseUrl, apiKey, stream: false }
      )
    ),
    signal,
  })
  const text = extractOpenAIText(await readJsonBody(response))
  if (!text.trim()) {
    throw new ApiError('protocol', '服务商没有返回标题文本', response.status)
  }
  return text
}

/** Non-streaming Anthropic-compatible request used for short background tasks such as titles. */
export const requestMessage = async (
  apiKey: string,
  body: CreateMessageRequest,
  signal: AbortSignal,
  baseUrl?: string
): Promise<string> => {
  const response = await request(deepSeekMessagesUrl(baseUrl), {
    method: 'POST',
    headers: {
      ...anthropicHeaders(apiKey, hasRemoteFile(body)),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ ...body, stream: false }),
    signal,
  })
  const text = extractAnthropicText(await readJsonBody(response))
  if (!text.trim()) {
    throw new ApiError('protocol', '服务商没有返回标题文本', response.status)
  }
  return text
}
