import { create } from 'zustand'
import {
  getSelectedModel,
  getModelProvider,
  getSpeechProvider,
} from '../../services/providers/store.js'

/** 设置弹窗的分组：通用设置 / 数据管理 */
export type SettingsSection =
  | 'general'
  | 'personalization'
  | 'data'
  | 'providers'
  | 'context'
  | 'memory'
  | 'search'
  | 'about'

/** 设置弹窗：侧边栏底部、没有 API Key 时的操作与 401 提示都可以打开；section 为打开时选中的分组 */
export const useSettingsDialog = create(() => ({
  open: false,
  section: 'general' as SettingsSection,
  providerId: undefined as string | undefined,
  modelId: undefined as string | undefined,
}))

export const openSettings = (section: SettingsSection, providerId?: string, modelId?: string) =>
  useSettingsDialog.setState({ open: true, section, providerId, modelId })

export const closeSettings = () => useSettingsDialog.setState({ open: false })

/** 没有 API Key 时打开对应服务商的设置，返回是否已有 Key。 */
export const ensureApiKey = () => {
  const model = getSelectedModel()
  const provider = model ? getModelProvider(model) : undefined
  if (provider?.apiKey) {
    return true
  }
  openSettings('providers', provider?.id)
  return false
}

export const ensureSpeechApiKey = () => {
  const provider = getSpeechProvider()
  if (provider.apiKey) {
    return true
  }
  openSettings('providers', provider.id)
  return false
}
