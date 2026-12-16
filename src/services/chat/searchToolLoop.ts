import type { OpenAIConversationMessage } from '../api/adapters/openaiChat.js'
import type { AssistantBlockParam, MessageParam, ToolUseBlock } from '../api/types.js'
import { WebSearchError, type ExternalSearchResult } from '../search/webSearch.js'
import type { WebReadResult } from '../search/webRead.js'
import { normalizeWebUrl } from '../search/webUrl.js'

export const MAX_SEARCH_TOOL_CALLS = 5
export const MAX_READ_TOOL_CALLS = 5
export const MAX_WEB_TOOL_CALLS = MAX_SEARCH_TOOL_CALLS + MAX_READ_TOOL_CALLS

type SearchStopReason =
  | 'search_limit_reached'
  | 'search_unauthorized'
  | 'search_quota_exceeded'
  | 'search_rate_limited'
  | 'search_unavailable'
  | 'repeated_search_failure'
  | 'no_new_queries'
  | 'context_budget'

export type SearchToolResult = {
  results?: { title: string; url: string; snippet: string }[]
  page?: WebReadResult
  error?: string
  status?: 'no_results'
  cached?: true
  results_truncated?: true
  remaining_searches: number
  remaining_reads?: number
  searches_disabled_reason?: SearchStopReason
}

type SearchOutcome = {
  query: string
  results: ExternalSearchResult[]
  error?: string
  cached: boolean
  searched: boolean
  fetched?: boolean
  url?: string
  page?: WebReadResult
}

export class SearchToolLoop {
  calls = 0
  reads = 0
  stopReason?: SearchStopReason
  private failures = 0
  private readonly cache = new Map<string, SearchOutcome>()
  private readonly readingSupported: boolean

  constructor(readingSupported = false) {
    this.readingSupported = readingSupported
  }

  stop(reason: SearchStopReason) {
    this.stopReason ??= reason
  }

  get enabled() {
    return this.searchEnabled || this.readEnabled
  }

  get searchEnabled() {
    return !this.stopReason && this.calls < MAX_SEARCH_TOOL_CALLS
  }

  get readEnabled() {
    return !this.stopReason && this.readingSupported && this.reads < MAX_READ_TOOL_CALLS
  }

  get totalCalls() {
    return this.calls + this.reads
  }

  private recordFailure(error: unknown): string {
    this.failures += 1
    const status = error instanceof WebSearchError ? error.status : undefined
    const reason =
      status === 401 || status === 403
        ? 'search_unauthorized'
        : status === 402
          ? 'search_quota_exceeded'
          : status === 429
            ? 'search_rate_limited'
            : (status !== undefined && status >= 400 && status < 500 && status !== 408) ||
                (error instanceof WebSearchError && error.kind === 'protocol')
              ? 'search_unavailable'
              : undefined
    if (reason) {
      this.stop(reason)
    } else if (this.failures >= 2) {
      this.stop('repeated_search_failure')
    }
    return reason ?? 'search_unavailable'
  }

  async execute(
    call: ToolUseBlock,
    search: (query: string) => Promise<ExternalSearchResult[]>,
    signal: AbortSignal
  ): Promise<SearchOutcome> {
    signal.throwIfAborted()
    const input = call.input as { query?: unknown } | null
    const query = typeof input?.query === 'string' ? input.query.trim().slice(0, 500) : ''
    const rejected = (error: string): SearchOutcome => ({
      query,
      results: [],
      error,
      cached: false,
      searched: false,
    })
    if (call.name !== 'web_search' || !query) {
      return rejected('invalid_tool_arguments')
    }
    const key = `search:${query.replace(/\s+/g, ' ').toLowerCase()}`
    const cached = this.cache.get(key)
    if (cached) {
      return { ...cached, cached: true, searched: false }
    }
    if (!this.searchEnabled) {
      return rejected(this.stopReason ?? 'search_limit_reached')
    }
    this.calls += 1
    let outcome: SearchOutcome
    try {
      const results = await search(query)
      signal.throwIfAborted()
      this.failures = 0
      outcome = { query, results, cached: false, searched: true }
    } catch (error) {
      signal.throwIfAborted()
      outcome = {
        query,
        results: [],
        error: this.recordFailure(error),
        cached: false,
        searched: true,
      }
    }
    if (!this.searchEnabled && !this.readEnabled) {
      this.stop('search_limit_reached')
    }
    this.cache.set(key, outcome)
    return outcome
  }

  async executeRead(
    call: ToolUseBlock,
    read: (url: string) => Promise<WebReadResult>,
    signal: AbortSignal,
    onStart?: (url: string) => void
  ): Promise<SearchOutcome> {
    signal.throwIfAborted()
    const input = call.input as { url?: unknown } | null
    const url = normalizeWebUrl(input?.url)
    const rejected = (error: string): SearchOutcome => ({
      query: '',
      url,
      results: [],
      error,
      cached: false,
      searched: false,
    })
    if (call.name !== 'read_url' || !url) {
      return rejected('invalid_tool_arguments')
    }
    if (!this.readingSupported) {
      return rejected('reading_not_supported')
    }
    const key = `read:${url}`
    const cached = this.cache.get(key)
    if (cached) {
      return { ...cached, cached: true, fetched: false }
    }
    if (!this.readEnabled) {
      return rejected(this.stopReason ?? 'read_limit_reached')
    }
    this.reads += 1
    onStart?.(url)
    let outcome: SearchOutcome
    try {
      const page = await read(url)
      signal.throwIfAborted()
      this.failures = 0
      outcome = { query: '', url, page, results: [], cached: false, searched: false, fetched: true }
    } catch (error) {
      signal.throwIfAborted()
      const pageFailure =
        error instanceof WebSearchError && (error.status === 404 || error.status === 422)
      outcome = {
        query: '',
        url,
        results: [],
        cached: false,
        searched: false,
        fetched: true,
        error: pageFailure ? 'page_unavailable' : this.recordFailure(error),
      }
    }
    if (!this.searchEnabled && !this.readEnabled) {
      this.stop('search_limit_reached')
    }
    this.cache.set(key, outcome)
    return outcome
  }

  result(outcome: SearchOutcome): SearchToolResult {
    return {
      ...(outcome.error
        ? { error: outcome.error }
        : outcome.page
          ? { page: outcome.page }
          : {
              results: outcome.results.map(({ title, url, snippet }) => ({ title, url, snippet })),
              ...(outcome.results.length === 0 ? { status: 'no_results' as const } : {}),
            }),
      ...(outcome.cached ? { cached: true as const } : {}),
      remaining_searches: this.searchEnabled ? MAX_SEARCH_TOOL_CALLS - this.calls : 0,
      ...(this.readingSupported
        ? { remaining_reads: this.readEnabled ? MAX_READ_TOOL_CALLS - this.reads : 0 }
        : {}),
      ...(this.stopReason ? { searches_disabled_reason: this.stopReason } : {}),
    }
  }
}

export const compactSearchToolMessages = (
  messages: OpenAIConversationMessage[],
  snippetLength: number
): OpenAIConversationMessage[] =>
  messages.map((message) => {
    if (message.role !== 'tool') {
      return message
    }
    const result = JSON.parse(message.content) as SearchToolResult
    if (!result.results?.length && !result.page) {
      return message
    }
    return {
      ...message,
      content: JSON.stringify({
        ...result,
        results_truncated: true,
        remaining_searches: 0,
        remaining_reads: 0,
        searches_disabled_reason: 'context_budget',
        ...(result.page
          ? {
              page: {
                ...result.page,
                title: result.page.title.slice(0, 300),
                content: result.page.content.slice(0, snippetLength * 4),
                truncated: true,
              },
            }
          : {}),
        ...(result.results
          ? {
              results: result.results.map((item) => ({
                title: item.title.slice(0, 300),
                url: item.url,
                snippet: item.snippet.slice(0, snippetLength),
              })),
            }
          : {}),
      }),
    }
  })

export const toNativeSearchToolMessages = (
  messages: OpenAIConversationMessage[],
  assistantContents: AssistantBlockParam[][]
): MessageParam[] => {
  const native: MessageParam[] = []
  let assistantIndex = 0
  for (const message of messages) {
    if (message.role === 'assistant') {
      native.push({ role: 'assistant', content: assistantContents[assistantIndex++] ?? [] })
    } else {
      const block = {
        type: 'tool_result' as const,
        tool_use_id: message.tool_call_id,
        content: message.content,
      }
      const previous = native.at(-1)
      if (previous?.role === 'user' && Array.isArray(previous.content)) {
        previous.content.push(block)
      } else {
        native.push({ role: 'user', content: [block] })
      }
    }
  }
  return native
}
