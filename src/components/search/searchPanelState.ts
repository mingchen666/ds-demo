import { create } from 'zustand'
import type { Source } from '../../services/chat/view.js'

/** 右侧「搜索结果」面板：同一入口再次点击收起，换入口时替换内容 */
type SearchPanelState = {
  /** 打开面板的入口，用于判断再次点击是否收起 */
  entry: string | null
  sources: Source[]
}

export const useSearchPanel = create<SearchPanelState>(() => ({ entry: null, sources: [] }))

export const toggleSearchPanel = (entry: string, sources: Source[]) =>
  useSearchPanel.setState((state) =>
    state.entry === entry ? { entry: null, sources: [] } : { entry, sources }
  )

export const closeSearchPanel = () => useSearchPanel.setState({ entry: null, sources: [] })

export const updateSearchPanel = (entry: string, sources: Source[]) =>
  useSearchPanel.setState((state) => {
    if (state.entry !== entry) {
      return state
    }
    const unchanged =
      state.sources.length === sources.length &&
      state.sources.every((source, index) => {
        const next = sources[index]
        return (
          source.url === next.url &&
          source.title === next.title &&
          source.siteName === next.siteName &&
          source.publishedAt === next.publishedAt &&
          source.snippet === next.snippet &&
          source.siteIcon === next.siteIcon &&
          source.index === next.index
        )
      })
    return unchanged ? state : { ...state, sources }
  })
