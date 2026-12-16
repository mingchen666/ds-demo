import type { TranslationMessage } from '../../i18n/index.js'
import type { ApiErrorKind } from '../api/client.js'
import type {
  ChatModel,
  MessageUsage,
  ServerToolBlock,
  StopDetails,
  StopReason,
  TextCitation,
} from '../api/types.js'
import type {
  ModelCapability,
  ProviderProtocol,
  ThinkingEffort,
  ThinkingPreset,
} from '../providers/types.js'
import type { SearchExecution, SearchProviderMode } from '../search/config.js'

export type ContextPolicySnapshot = {
  /** @deprecated 会话摘要始终启用；字段仅用于读取旧快照。 */
  sessionSummaryEnabled?: boolean
  /** @deprecated 最近原文窗口始终启用；字段仅用于读取旧快照。 */
  recentMessagesEnabled?: boolean
  contextCompressionThresholdPercent?: number
  recentContextWindowPercent?: number
}

export type ContextSummaryStatus = 'pending' | 'running' | 'failed' | 'complete'

/** A resumable summary task, stored separately from the original message tree. */
export type ContextSummaryRecord = {
  id: string
  sessionId: string
  branchKey: string
  sourceMessageIds: string[]
  sourceHash: string
  taskConfigHash: string
  baseSummary: string
  /** Frozen raw input chunks make a resumed task deterministic after reload. */
  inputChunks?: string[]
  chunkSummaries: string[]
  mergeInput: string[]
  mergeResults: string[]
  content: string
  providerId: string
  modelId: string
  status: ContextSummaryStatus
  error?: string
  updatedAt: number
}

export type StoredDraftAttachment = {
  id: string
  name: string
  size: number
  type: string
  isImage: boolean
  lastModified: number
  blob: Blob
}

export type StoredDraft = {
  id: string
  sessionId: string | null
  text: string
  searchRequested: boolean
  updatedAt: number
  attachments: StoredDraftAttachment[]
}

export const draftStorageId = (sessionId: string | null) =>
  sessionId === null ? 'new' : `session:${sessionId}`

/** Per-reply request settings; excludes credentials and other provider secrets. */
export type AssistantRequestSnapshot = {
  providerId: string
  providerBaseUrlSnapshot?: string
  modelId: string
  providerProtocol: ProviderProtocol
  modelName: string
  model: ChatModel
  modelCapabilities: readonly ModelCapability[]
  contextLength?: number
  /** 模型单次最大输出 tokens 快照。 */
  maxOutputTokens?: number
  maxTokens?: number
  temperature?: number
  topP?: number
  stopSequences?: string[]
  thinkingEffortOptions?: readonly ThinkingEffort[]
  thinkingPreset?: ThinkingPreset
  baseSystemPromptSnapshot: string
  systemPromptSnapshot?: string
  contextPolicy: ContextPolicySnapshot
  searchProviderMode?: SearchProviderMode
  searchExecution?: SearchExecution
  searchMaxResults?: number
  searchRequested?: boolean
  /** DeepSeek 官方基础风控开关；其他协议不发送 safety_check。 */
  deepSeekSafetyCheck?: boolean
}

/**
 * 消息附件。id 是本地标识（IndexedDB files 表的主键，原件按它存储，所有引用同一 id 的消息共用一份），
 * 导入的附件沿用导出产物里的文件 ID；本地没有原件的附件只展示文件名，不进入请求。
 * serverId 是 Files API 返回的 file_id，导入的数据或尚未上传成功的文件为 null，发送前补传。
 */
export type FileAttachment = {
  id: string
  serverId: string | null
  /** 图片对应的 Files API ID 已通过长边限制检查；旧会话缺省。 */
  imageSizeChecked?: boolean
  name: string
  size: number
  /** 附件类别；导入时沿用归档的 is_image，不由 MIME 识别结果决定。 */
  isImage: boolean
  /** 具体 MIME；导入时没有原件或无法识别的为空字符串，不影响图片身份。 */
  mimeType: string
}

/** 本地消息的分支关系；字段缺省时按线性消息列表处理。 */
type MessageBranch = {
  parentId?: string | null
  /** 当前选中的下一条消息；切换版本时保留每条分支原有的选择。 */
  selectedChildId?: string
}

export type UserMessage = MessageBranch & {
  id: string
  role: 'user'
  content: string
  files: FileAttachment[]
  createdAt: number
}

/** 思考块：thinking_delta 累积，签名随 signature_delta 到达；历史轮次的思考服务端会丢弃，不回传 */
export type ThinkingPart = {
  type: 'thinking'
  thinking: string
  signature?: string
  /** content_block_start 的时间；没有事件时间的历史块缺省 */
  startedAt?: number
  /** content_block_stop（或回复结束）的时间 */
  endedAt?: number
  /** 仅有耗时、没有事件时间时保存秒数。 */
  elapsedSeconds?: number
}

/** 文本块：text_delta 累积，citations_delta 追加引用 */
export type TextPart = {
  type: 'text'
  text: string
  citations?: TextCitation[]
  /** 服务端提示文案，仅用于展示，不作为模型回答参与上下文或续写。 */
  isTemplate?: boolean
}

/** 服务端工具调用与结果块按协议原样保存；历史请求只回传 read_link 调用与结果 */
export type ReplyBlock = ThinkingPart | TextPart | ServerToolBlock

/**
 * pending：已发出请求，还没收到事件；streaming：正在接收；
 * done：收到 message_stop；stopped：用户停止或页面关闭；error：请求或流出错
 */
export type ReplyStatus = 'pending' | 'streaming' | 'done' | 'stopped' | 'error'

export type AssistantMessage = MessageBranch & {
  id: string
  role: 'assistant'
  createdAt: number
  /** 未记录模型时为 null，续写使用当前默认模型。 */
  model: ChatModel | null
  /** 请求时是否开启深度思考 */
  thinking?: boolean
  /** 用户选择的思考强度，发送时由协议适配。 */
  thinkingEffort?: ThinkingEffort
  /** 请求时是否声明 deepseek_web_search；关闭时仍声明 deepseek_read_url */
  search?: boolean
  /** 本轮模型、服务商、提示词和上下文策略快照。 */
  requestSnapshot?: AssistantRequestSnapshot
  /** 本轮请求的系统信息快照；各回答版本独立保存，续写沿用。历史消息中缺省的快照保持为空。 */
  latestReminder?: string
  /** 是否允许作为续写前缀；仍需满足回复状态与内容限制。 */
  prefix: boolean
  status: ReplyStatus
  /** 可识别的内容块按接收顺序排列；续写产生的块追加在已有块之后 */
  blocks: ReplyBlock[]
  /** Original tool exchange and final assistant message for preserved thinking. */
  openAIHistory?: import('../api/adapters/openaiChat.js').OpenAIConversationMessage[]
  stopReason?: StopReason
  stopDetails?: StopDetails
  /** 最近一次请求的用量，续写后更新 */
  usage?: MessageUsage
  error?: {
    /** upload：发送前补传附件失败，请求没有发出 */
    kind: ApiErrorKind | 'upload'
    message: string
    status?: number
    localMessage?: TranslationMessage
    /** 仅 upload：重新上传是否可能成功（网络、限流、服务端繁忙）；过大、格式不支持为 false */
    retryable?: boolean
  }
}

export type Message = UserMessage | AssistantMessage

export type Session = {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  /** 内置默认分组使用 default；null 或缺省按默认分组处理。 */
  pinned?: boolean
  groupId?: string | null
  /** 会话的联网搜索偏好，独立于发送后清空的草稿和每条回复快照。 */
  searchRequested?: boolean
  /**
   * 本会话的上下文预算上限；只可调低模型窗口，undefined 表示跟随模型。
   * 不进入 DeepSeek ZIP 导出，导入后回到跟随模型。
   */
  contextLengthBudget?: number
  /** 包含所有分支的消息，按创建顺序存储。 */
  messages: Message[]
  /** undefined 表示线性消息列表；null 表示空会话。 */
  rootMessageId?: string | null
}

/** 会话列表元数据；消息只在打开会话时加载。 */
export type SessionSummary = Pick<
  Session,
  'id' | 'title' | 'createdAt' | 'updatedAt' | 'pinned' | 'groupId'
>

export const DEFAULT_SESSION_GROUP_ID = 'default'

export type SessionGroup = {
  id: string
  name: string
  description?: string
  createdAt: number
}

/** 显式提取字段，避免将完整会话的消息带进列表。 */
export const toSessionSummary = (session: SessionSummary): SessionSummary => ({
  id: session.id,
  title: session.title,
  createdAt: session.createdAt,
  updatedAt: session.updatedAt,
  pinned: session.pinned === true,
  groupId: session.groupId ?? DEFAULT_SESSION_GROUP_ID,
})
