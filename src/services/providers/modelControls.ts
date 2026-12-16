import { getPresetEfforts, isAlwaysThinking, resolveThinkingPreset } from './thinkingPolicy.js'
import { getOfficialKimiModel } from './kimiModels.js'
import { type ModelProfile, type ModelProvider, type ThinkingEffort } from './types.js'

/** Keep the shared composer choices within DeepSeek's existing wire protocol. */
export const getDeepSeekThinkingEffort = (
  effort: ThinkingEffort | undefined
): 'low' | 'high' | 'max' | undefined =>
  effort === 'auto'
    ? undefined
    : effort === 'low'
      ? 'low'
      : effort === 'xhigh' || effort === 'max'
        ? 'max'
        : 'high'

export const getModelControls = (
  model: ModelProfile | undefined,
  provider: ModelProvider | undefined
) => {
  const capabilities = new Set(model?.capabilities ?? [])
  if (model && provider?.protocol === 'openai-chat') {
    for (const capability of getOfficialKimiModel(provider.baseUrl, model.model)?.capabilities ??
      []) {
      capabilities.add(capability)
    }
  }
  const thinkingPreset =
    provider?.protocol === 'openai-chat' ? resolveThinkingPreset(provider, model) : undefined
  const thinkingSupported = capabilities.has('thinking')
  const thinkingAlwaysOn = thinkingSupported && isAlwaysThinking(thinkingPreset)
  const effortOptions: ThinkingEffort[] = thinkingSupported
    ? [...getPresetEfforts(thinkingPreset)]
    : []
  const nativeSearchSupported = Boolean(model) && provider?.protocol === 'deepseek-anthropic'
  const toolCallingSupported =
    Boolean(model) &&
    (provider?.protocol === 'openai-chat' || provider?.protocol === 'deepseek-anthropic')
  /**
   * 文档附件走 DeepSeek 官方 Files API：只有内置 DeepSeek 服务商（Anthropic 兼容协议）
   * 且已填写 API Key 时才开放，其他服务商只保留图片理解。
   */
  const documentSupported =
    Boolean(model) &&
    provider?.protocol === 'deepseek-anthropic' &&
    Boolean(provider?.apiKey.trim())
  const visionSupported =
    Boolean(model) &&
    capabilities.has('vision') &&
    (provider?.protocol === 'deepseek-anthropic' || provider?.protocol === 'openai-chat')
  const attachmentSupported = documentSupported || visionSupported
  return {
    capabilities: [...capabilities],
    thinkingSupported,
    thinkingPreset,
    thinkingAlwaysOn,
    thinkingCanToggle: thinkingSupported && !thinkingAlwaysOn && thinkingPreset !== 'uncontrolled',
    effortOptions,
    nativeSearchSupported,
    toolCallingSupported,
    searchSupported: nativeSearchSupported || toolCallingSupported,
    attachmentSupported,
    documentSupported,
    visionSupported,
  }
}

export const getActiveThinkingEffort = (
  options: readonly ThinkingEffort[],
  preferred: ThinkingEffort,
  defaultEffort?: ThinkingEffort
): ThinkingEffort | undefined =>
  options.includes(preferred)
    ? preferred
    : (preferred === 'xhigh' || (preferred === 'auto' && defaultEffort === 'max')) &&
        options.includes('max')
      ? 'max'
      : options.includes('high')
        ? 'high'
        : options[0]

export const getModelThinking = (
  controls: ReturnType<typeof getModelControls>,
  preference: { thinking: boolean; thinkingEffort: ThinkingEffort },
  override?: boolean
) => {
  const thinking =
    override ?? (controls.thinkingSupported && (!controls.thinkingCanToggle || preference.thinking))
  return {
    thinking,
    thinkingEffort: thinking
      ? getActiveThinkingEffort(
          controls.effortOptions,
          preference.thinkingEffort,
          controls.thinkingPreset === 'kimi-preserved' ? 'max' : undefined
        )
      : undefined,
  }
}
