import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  buildMessageVersions,
  getVisibleMessages,
  type MessageVersions,
} from '../../services/chat/branches.js'
import { selectMessageVersion } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { useTranslate } from '../../i18n/index.js'
import { IconChevronDownOutline14 } from '../base/icons.js'
import { closeSearchPanel } from '../search/searchPanelState.js'
import { AssistantMessage } from './AssistantMessage.js'
import { MessageNavigation } from './MessageNavigation.js'
import { ScrollToBottomContext } from './scrollContext.js'
import { UserMessage } from './UserMessage.js'
import type { Message } from '../../services/chat/types.js'

/**
 * 会话共用可重试的附件上传失败入口，覆盖当前提问与历史消息中的附件。
 * 点击后按失败的回答重新补传附件并请求。
 */
const getUploadRetryId = (messages: Message[], streaming: boolean) => {
  const last = messages.at(-1)
  return !streaming &&
    last?.role === 'assistant' &&
    last.status === 'error' &&
    last.error?.kind === 'upload' &&
    last.error.retryable
    ? last.id
    : null
}
import styles from './MessageList.module.css'
import { clearPendingNavigation, useChatStore } from '../../services/chat/store.js'

/** 距底部小于该值时视为在底部，流式内容增长时跟随 */
const STICKY_THRESHOLD = 40
const EMPTY_VERSIONS: MessageVersions = { ids: [], index: -1 }

export const MessageList = ({
  session,
  streaming,
  footer,
}: {
  session: Session
  streaming: boolean
  footer: React.ReactNode
}) => {
  const t = useTranslate()
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const footerRef = useRef<HTMLDivElement>(null)
  const userMessageAnchorsRef = useRef<HTMLElement[]>([])
  const stickyRef = useRef(true)
  const scrollTopRef = useRef(0)
  const navigationPositionRef = useRef<{ messageId: string; scrollTop: number } | null>(null)
  const restoreScrollRef = useRef<{ messageId: string; top: number } | null>(null)
  const [showScrollToBottom, setShowScrollToBottom] = useState(false)
  const [hasScrollableTurns, setHasScrollableTurns] = useState(false)
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null)
  const messages = getVisibleMessages(session)
  const pendingNavigation = useChatStore((state) => state.pendingNavigation)
  const userMessages = messages.filter((message) => message.role === 'user')
  const userMessageKey = userMessages.map((message) => message.id).join('\u0000')
  const [previousVersions, setPreviousVersions] = useState(() =>
    buildMessageVersions(session, new Map())
  )
  const versions = useMemo(
    () => buildMessageVersions(session, previousVersions),
    [session, previousVersions]
  )
  if (versions !== previousVersions) {
    setPreviousVersions(versions)
  }
  const lastMessageId = messages.at(-1)?.id
  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current
    if (el && stickyRef.current) {
      el.scrollTop = el.scrollHeight
      scrollTopRef.current = el.scrollTop
    }
  }, [])

  const updateScrollControls = useCallback(() => {
    const el = scrollRef.current
    if (!el) {
      setShowScrollToBottom(false)
      setHasScrollableTurns(false)
      setActiveMessageId(null)
      return
    }

    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    setShowScrollToBottom(distanceFromBottom > STICKY_THRESHOLD)

    const userMessages = userMessageAnchorsRef.current
    setHasScrollableTurns(userMessages.length > 1 && el.scrollHeight > el.clientHeight + 8)
    if (userMessages.length === 0) {
      setActiveMessageId(null)
      return
    }
    // A short final turn may prevent the selected question from reaching the reading line.
    const selected = navigationPositionRef.current
    if (selected && Math.abs(el.scrollTop - selected.scrollTop) < 1) {
      setActiveMessageId(selected.messageId)
      return
    }
    navigationPositionRef.current = null
    if (distanceFromBottom <= STICKY_THRESHOLD) {
      setActiveMessageId(userMessages.at(-1)?.dataset.messageId ?? null)
      return
    }

    const readingLine = el.getBoundingClientRect().top + Math.min(128, el.clientHeight * 0.22)
    let low = 0
    let high = userMessages.length
    while (low < high) {
      const middle = Math.floor((low + high) / 2)
      if (userMessages[middle].getBoundingClientRect().top <= readingLine) {
        low = middle + 1
      } else {
        high = middle
      }
    }
    const activeIndex = Math.max(0, low - 1)
    setActiveMessageId(userMessages[activeIndex].dataset.messageId ?? null)
  }, [])

  const scrollToLatest = useCallback(() => {
    const el = scrollRef.current
    if (!el) {
      return
    }
    navigationPositionRef.current = null
    stickyRef.current = true
    el.scrollTo({
      top: el.scrollHeight,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
    updateScrollControls()
  }, [updateScrollControls])

  const navigateToMessage = useCallback(
    (messageId: string) => {
      const el = scrollRef.current
      const escapedId = CSS.escape(messageId)
      const message = el?.querySelector<HTMLElement>(
        `[data-message-id="${escapedId}"], [data-assistant-message-id="${escapedId}"]`
      )
      if (!el || !message) {
        return
      }
      const readingOffset = Math.min(128, el.clientHeight * 0.22)
      el.scrollTop +=
        message.getBoundingClientRect().top - el.getBoundingClientRect().top - readingOffset
      stickyRef.current =
        message === userMessageAnchorsRef.current.at(-1) &&
        el.scrollHeight - el.scrollTop - el.clientHeight <= STICKY_THRESHOLD
      scrollTopRef.current = el.scrollTop
      navigationPositionRef.current = { messageId, scrollTop: el.scrollTop }
      updateScrollControls()
    },
    [updateScrollControls]
  )

  useLayoutEffect(() => {
    const el = scrollRef.current
    navigationPositionRef.current = null
    userMessageAnchorsRef.current = el
      ? Array.from(el.querySelectorAll<HTMLElement>('[data-message-id]'))
      : []
    updateScrollControls()
  }, [session.id, userMessageKey, updateScrollControls])

  // 内容、键盘和输入框高度变化时，继续遵循当前跟随状态。
  useLayoutEffect(() => {
    const content = contentRef.current
    const scroll = scrollRef.current
    if (!content || !scroll) {
      return
    }
    const onResize = () => {
      scrollToBottom()
      updateScrollControls()
    }
    const observer = new ResizeObserver(onResize)
    observer.observe(content)
    observer.observe(scroll)
    if (footerRef.current) {
      observer.observe(footerRef.current)
    }
    return () => observer.disconnect()
  }, [scrollToBottom, updateScrollControls])

  // 切换版本后将选择器留在原位置，避免回答长短变化导致操作区跳出视口。
  useLayoutEffect(() => {
    const anchor = restoreScrollRef.current
    const scroll = scrollRef.current
    navigationPositionRef.current = null
    if (anchor && scroll) {
      const switcher = scroll.querySelector<HTMLElement>(
        `[data-message-version="${CSS.escape(anchor.messageId)}"]`
      )
      if (switcher) {
        scroll.scrollTop += switcher.getBoundingClientRect().top - anchor.top
      }
      restoreScrollRef.current = null
      updateScrollControls()
      return
    }
    stickyRef.current = true
    scrollToBottom()
    updateScrollControls()
  }, [session.id, lastMessageId, scrollToBottom, updateScrollControls])

  useLayoutEffect(() => {
    if (pendingNavigation?.sessionId === session.id) {
      navigateToMessage(pendingNavigation.messageId)
      clearPendingNavigation(pendingNavigation.messageId)
    }
  }, [pendingNavigation, session.id, navigateToMessage])

  useEffect(closeSearchPanel, [session.id, lastMessageId])

  const selectVersion = useCallback(
    (messageId: string, anchorTop: number) => {
      if (streaming) {
        return
      }
      restoreScrollRef.current = { messageId, top: anchorTop }
      stickyRef.current = false
      closeSearchPanel()
      selectMessageVersion(session.id, messageId)
    },
    [session.id, streaming]
  )

  // 保持滚动跟随状态，并在滚动时更新底部按钮和当前导航轮次。
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) {
      return
    }
    if (stickyRef.current) {
      scrollToBottom()
    } else {
      el.scrollTop = scrollTopRef.current
    }
    const onScroll = () => {
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < STICKY_THRESHOLD
      const selected = navigationPositionRef.current
      const atSelectedPosition = selected && Math.abs(el.scrollTop - selected.scrollTop) < 1
      // 仅在用户向上滚动时停止跟随底部，布局或内容增高时保持跟随状态。
      if (nearBottom && !atSelectedPosition) {
        stickyRef.current = true
      } else if (el.scrollTop < scrollTopRef.current) {
        stickyRef.current = false
      }
      scrollTopRef.current = el.scrollTop
      updateScrollControls()
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    updateScrollControls()
    return () => el.removeEventListener('scroll', onScroll)
  }, [scrollToBottom, updateScrollControls])

  const lastIndex = messages.length - 1
  const uploadRetryId = getUploadRetryId(messages, streaming)
  return (
    <ScrollToBottomContext.Provider value={scrollToBottom}>
      <div className={styles.layout}>
        <div className={styles.container}>
          <div className={styles.readingArea}>
            {hasScrollableTurns ? (
              <MessageNavigation
                key={session.id}
                messages={userMessages}
                activeMessageId={activeMessageId}
                onNavigate={navigateToMessage}
              />
            ) : null}
            <div ref={scrollRef} className={styles.scroll}>
              <div ref={contentRef} className={styles.column}>
                {messages.map((message, index) =>
                  message.role === 'user' ? (
                    <UserMessage
                      key={message.id}
                      sessionId={session.id}
                      message={message}
                      retryUploadId={uploadRetryId}
                      isFirst={index === 0}
                      isLast={index === lastIndex || index === lastIndex - 1}
                      busy={streaming}
                      versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                      onSelectVersion={selectVersion}
                    />
                  ) : (
                    <AssistantMessage
                      key={message.id}
                      sessionId={session.id}
                      message={message}
                      isLast={index === lastIndex}
                      streaming={streaming && index === lastIndex}
                      busy={streaming}
                      versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                      onSelectVersion={selectVersion}
                    />
                  )
                )}
              </div>
            </div>
          </div>
          <div ref={footerRef} className={styles.footer}>
            <button
              type="button"
              className={styles.scrollToBottom}
              aria-label={t('conversationScrollToBottom')}
              tabIndex={showScrollToBottom ? 0 : -1}
              aria-hidden={!showScrollToBottom}
              onClick={scrollToLatest}
            >
              <IconChevronDownOutline14 />
              <span className={styles.scrollToBottomLabel}>{t('conversationScrollToBottom')}</span>
            </button>
            {footer}
          </div>
        </div>
      </div>
    </ScrollToBottomContext.Provider>
  )
}
