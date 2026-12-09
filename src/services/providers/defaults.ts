import type { ModelProfile, ModelProvider } from './types.js'
import { BUILTIN_MODEL_CATALOG, toModelProfile } from './builtinCatalog.js'

export const DEFAULT_PROVIDERS: ModelProvider[] = [
  {
    id: 'deepseek-official',
    name: 'DeepSeek',
    protocol: 'deepseek-anthropic',
    baseUrl: __API_ORIGIN__,
    apiKey: '',
    enabled: true,
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    protocol: 'openai-chat',
    baseUrl: 'https://api.siliconflow.cn/v1',
    apiKey: '',
    enabled: false,
  },
  {
    id: 'dashscope',
    name: '阿里云百炼',
    protocol: 'openai-chat',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiKey: '',
    enabled: false,
  },
  {
    id: 'zhipu',
    name: '智谱 AI',
    protocol: 'openai-chat',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    apiKey: '',
    enabled: false,
  },
  {
    id: 'moonshot',
    name: '月之暗面',
    protocol: 'openai-chat',
    baseUrl: 'https://api.moonshot.cn/v1',
    apiKey: '',
    enabled: false,
  },

  {
    id: 'custom-provider',
    name: '自定义服务商',
    protocol: 'openai-chat',
    baseUrl: '',
    apiKey: '',
    enabled: false,
  },
]

/** 首次安装时按内置目录写入模型档案，避免用户先手动获取模型列表。 */
export const DEFAULT_MODELS: ModelProfile[] = BUILTIN_MODEL_CATALOG.map((preset) =>
  toModelProfile(preset)
)
