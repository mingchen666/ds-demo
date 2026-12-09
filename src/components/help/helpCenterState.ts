import { create } from 'zustand'
import type { HelpArticleId } from './helpCopy.js'

/** 使用指南为全屏文档页，可从侧边栏、欢迎页和设置里的相关入口打开。 */
export const useHelpCenter = create(() => ({
  open: false,
  article: 'start' as HelpArticleId,
}))

export const openHelp = (article: HelpArticleId = 'start') =>
  useHelpCenter.setState({ open: true, article })

export const closeHelp = () => useHelpCenter.setState({ open: false })

export const setHelpArticle = (article: HelpArticleId) => useHelpCenter.setState({ article })
