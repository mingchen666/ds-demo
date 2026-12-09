import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import type { UserMessage } from '../../services/chat/types.js'
import { useTranslate } from '../../i18n/index.js'
import styles from './MessageNavigation.module.css'

const PREVIEW_LENGTH = 120
const PREVIEW_DELAY = 320
const PREVIEW_EXIT_DELAY = 150

const getPreview = (message: UserMessage, fallback: string) => {
  const text = message.content.trim().replace(/\s+/gu, ' ') || fallback
  const characters = Array.from(text.slice(0, PREVIEW_LENGTH * 2 + 1))
  return characters.length > PREVIEW_LENGTH
    ? `${characters.slice(0, PREVIEW_LENGTH - 1).join('')}…`
    : text
}

export const MessageNavigation = ({
  messages,
  activeMessageId,
  onNavigate,
}: {
  messages: UserMessage[]
  activeMessageId: string | null
  onNavigate: (messageId: string) => void
}) => {
  const t = useTranslate()
  const previewId = useId()
  const hostRef = useRef<HTMLElement>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const bubbleRef = useRef<HTMLDivElement>(null)
  const touchRef = useRef(false)
  const previewTimer = useRef(0)
  const [mode, setMode] = useState<'closed' | 'hover' | 'keyboard' | 'touch'>('closed')
  const [focusedMessageId, setFocusedMessageId] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ id: string; anchor: HTMLButtonElement } | null>(null)
  const expanded = mode !== 'closed'
  const previewMessage = expanded ? messages.find((message) => message.id === preview?.id) : null
  const previewText = previewMessage
    ? [previewMessage.content.trim(), ...previewMessage.files.map((file) => file.name)]
        .filter(Boolean)
        .join('\n')
    : ''
  const preferredTabStop = focusedMessageId ?? activeMessageId
  const tabStop = messages.find((message) => message.id === preferredTabStop)?.id ?? messages[0]?.id

  const schedulePreview = (message: UserMessage, anchor: HTMLButtonElement) => {
    window.clearTimeout(previewTimer.current)
    if (preview?.id === message.id) {
      return
    }
    setPreview(null)
    if (message.content.trim() || message.files.length > 0) {
      previewTimer.current = window.setTimeout(() => {
        if (anchor.isConnected) {
          setPreview({ id: message.id, anchor })
        }
      }, PREVIEW_DELAY)
    }
  }

  const hidePreview = useCallback((delay = 0) => {
    window.clearTimeout(previewTimer.current)
    if (delay > 0) {
      previewTimer.current = window.setTimeout(() => setPreview(null), delay)
    } else {
      setPreview(null)
    }
  }, [])

  useEffect(() => () => window.clearTimeout(previewTimer.current), [])

  useLayoutEffect(() => {
    const host = hostRef.current
    const readingArea = host?.parentElement
    const list = listRef.current
    const bubble = bubbleRef.current
    if (!host || !readingArea || !list || !bubble || !preview || !previewText) {
      return
    }
    const positionBubble = () => {
      const area = readingArea.getBoundingClientRect()
      const rail = host.getBoundingClientRect()
      const row = preview.anchor.getBoundingClientRect()
      const railViewport = list.getBoundingClientRect()
      const width = Math.min(336, rail.left - area.left - 16)
      const height = Math.min(232, area.height - 16)
      const center = row.top + row.height / 2
      if (
        width < 110 ||
        height < 40 ||
        center < railViewport.top ||
        center > railViewport.bottom ||
        !preview.anchor.isConnected
      ) {
        bubble.style.visibility = 'hidden'
        return
      }
      bubble.style.maxWidth = `${width}px`
      bubble.style.setProperty('--preview-height', `${height}px`)
      const bubbleHeight = bubble.offsetHeight
      const top = Math.max(
        area.top + 8,
        Math.min(center - bubbleHeight / 2, area.bottom - 8 - bubbleHeight)
      )
      bubble.style.top = `${top - rail.top - host.clientTop}px`
      bubble.style.setProperty(
        '--preview-tail',
        `${Math.max(10, Math.min(center - top, bubbleHeight - 10))}px`
      )
      bubble.style.visibility = 'visible'
    }
    positionBubble()
    const observer = new ResizeObserver(positionBubble)
    observer.observe(readingArea)
    observer.observe(host)
    list.addEventListener('scroll', positionBubble, { passive: true })
    return () => {
      observer.disconnect()
      list.removeEventListener('scroll', positionBubble)
    }
  }, [preview, previewText])

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list || expanded || focusedMessageId || !activeMessageId) {
      return
    }
    const revealActive = () => {
      const active = list.querySelector('[aria-current="location"]')
      if (!active || list.clientHeight === 0) {
        return
      }
      // Only scroll the directory, never its enclosing conversation or page.
      const row = active.getBoundingClientRect()
      const viewport = list.getBoundingClientRect()
      if (row.top < viewport.top) {
        list.scrollTop += row.top - viewport.top
      } else if (row.bottom > viewport.bottom) {
        list.scrollTop += row.bottom - viewport.bottom
      }
    }
    revealActive()
    const observer = new ResizeObserver(revealActive)
    observer.observe(list)
    return () => observer.disconnect()
  }, [activeMessageId, expanded, focusedMessageId, messages.length])

  useEffect(() => {
    if (!expanded) {
      return
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !hostRef.current?.contains(event.target)) {
        hidePreview()
        setMode('closed')
      }
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== 'Escape') {
        return
      }
      if (hostRef.current?.contains(document.activeElement)) {
        event.preventDefault()
      }
      hidePreview()
      setMode('closed')
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [expanded, hidePreview])

  const focusRow = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number
    switch (event.key) {
      case 'ArrowUp':
        nextIndex = Math.max(0, index - 1)
        break
      case 'ArrowDown':
        nextIndex = Math.min(messages.length - 1, index + 1)
        break
      case 'Home':
        nextIndex = 0
        break
      case 'End':
        nextIndex = messages.length - 1
        break
      default:
        return
    }
    event.preventDefault()
    setMode('keyboard')
    listRef.current?.children[nextIndex]?.querySelector('button')?.focus()
  }

  return (
    <nav
      ref={hostRef}
      className={styles.host}
      aria-label={t('conversationNavigation')}
      data-expanded={expanded}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse' && mode === 'closed') {
          setMode('hover')
        }
      }}
      onPointerLeave={() => {
        hidePreview()
        if (mode === 'hover') {
          setMode('closed')
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setFocusedMessageId(null)
          if (mode === 'keyboard') {
            setMode('closed')
          }
        }
      }}
    >
      <ol
        ref={listRef}
        className={styles.items}
        role="list"
        onScroll={() => {
          if (mode === 'hover') {
            hidePreview()
          }
        }}
      >
        {messages.map((message, index) => {
          const text = getPreview(
            message,
            t(
              message.files.length > 0
                ? 'conversationAttachmentMessage'
                : 'conversationEmptyMessage'
            )
          )
          return (
            <li key={message.id}>
              <button
                type="button"
                className={styles.item}
                aria-label={`${t('conversationTurnLabel', { count: index + 1 })}: ${text}`}
                aria-describedby={previewText && preview?.id === message.id ? previewId : undefined}
                aria-current={activeMessageId === message.id ? 'location' : undefined}
                tabIndex={message.id === tabStop ? 0 : -1}
                onPointerEnter={(event) => {
                  if (event.pointerType === 'mouse') {
                    schedulePreview(message, event.currentTarget)
                  }
                }}
                onPointerLeave={() => hidePreview(PREVIEW_EXIT_DELAY)}
                onPointerDown={(event) => {
                  touchRef.current = event.pointerType === 'touch'
                }}
                onFocus={(event) => {
                  if (event.currentTarget.matches(':focus-visible')) {
                    setMode('keyboard')
                    setFocusedMessageId(message.id)
                    schedulePreview(message, event.currentTarget)
                  }
                }}
                onBlur={() => hidePreview()}
                onKeyDown={(event) => focusRow(event, index)}
                onClick={(event) => {
                  if (!expanded && event.detail > 0 && touchRef.current) {
                    setMode('touch')
                    return
                  }
                  hidePreview()
                  setMode('closed')
                  onNavigate(message.id)
                }}
              >
                <span className={styles.label} aria-hidden="true">
                  {text}
                </span>
                <span className={styles.markCell} aria-hidden="true">
                  <span className={styles.mark} />
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      {previewText ? (
        <div
          id={previewId}
          ref={bubbleRef}
          className={styles.bubble}
          role="tooltip"
          onPointerEnter={() => window.clearTimeout(previewTimer.current)}
          onPointerLeave={() => hidePreview(PREVIEW_EXIT_DELAY)}
        >
          <div className={styles.bubbleText}>{previewText}</div>
        </div>
      ) : null}
    </nav>
  )
}
