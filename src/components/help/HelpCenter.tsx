import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useSettings } from '../../services/settings.js'
import GuideIcon from '../../assets/icons/guide.svg'
import {
  IconChevronRightOutline14,
  IconCloseOutline16,
  IconCopyOutline16,
  IconDownloadOutline16,
  IconInfoOutline16,
  IconNewChatOutline20,
  IconUploadOutline14,
} from '../base/icons.js'
import { HelpArticle } from './HelpArticles.js'
import { closeHelp, setHelpArticle, useHelpCenter } from './helpCenterState.js'
import { helpCopy, type HelpArticleId } from './helpCopy.js'
import styles from './HelpCenter.module.css'

const navIcons: Record<HelpArticleId, ReactNode> = {
  start: <GuideIcon />,
  export: <IconDownloadOutline16 />,
  import: <IconUploadOutline14 />,
  'api-key': <IconCopyOutline16 />,
  'first-chat': <IconNewChatOutline20 />,
  faq: <IconInfoOutline16 />,
}

/** 全屏使用指南：左侧目录、右侧长文档，移动端目录变成横向导航。 */
export const HelpCenter = () => {
  const open = useHelpCenter((state) => state.open)
  return open ? <HelpCenterContent /> : null
}

const HelpCenterContent = () => {
  const article = useHelpCenter((state) => state.article)
  const copy = useSettings((state) => helpCopy[state.locale])
  const titleId = useId()
  const pageRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const order = copy.chrome.navGroups.flatMap((group) => group.ids)
  const currentIndex = order.indexOf(article)
  const previous = currentIndex > 0 ? order[currentIndex - 1] : undefined
  const next =
    currentIndex >= 0 && currentIndex < order.length - 1 ? order[currentIndex + 1] : undefined

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const page = pageRef.current
    page?.focus({ preventScroll: true })
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeHelp()
        return
      }
      if (event.key !== 'Tab' || !page) {
        return
      }
      const focusable = Array.from(
        page.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.getClientRects().length > 0)
      const first = focusable[0]
      const last = focusable.at(-1)
      if (!first || !last) {
        event.preventDefault()
        page.focus()
      } else if (
        event.shiftKey &&
        (document.activeElement === first || !page.contains(document.activeElement))
      ) {
        event.preventDefault()
        last.focus()
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !page.contains(document.activeElement))
      ) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      if (previousFocus?.isConnected) {
        previousFocus.focus({ preventScroll: true })
      }
    }
  }, [])

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 })
  }, [article])

  return createPortal(
    <div
      className={styles.overlay}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          closeHelp()
        }
      }}
    >
      <div
        ref={pageRef}
        className={styles.page}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className={styles.header}>
          <div className={styles.brand}>
            <div className={styles.brandText}>
              <span id={titleId} className={styles.brandTitle}>
                {copy.chrome.title}
              </span>
              <span className={styles.brandSub}>{copy.chrome.subtitle}</span>
            </div>
          </div>
          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.closeButton}
              aria-label={copy.chrome.close}
              onClick={closeHelp}
            >
              <IconCloseOutline16 />
            </button>
          </div>
        </header>

        <div className={styles.layout}>
          <nav className={styles.nav} aria-label={copy.chrome.title}>
            {copy.chrome.navGroups.map((group) => (
              <div key={group.label} className={styles.navGroup}>
                <div className={styles.navGroupTitle}>{group.label}</div>
                {group.ids.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={styles.navItem}
                    aria-current={article === id ? 'page' : undefined}
                    data-active={article === id || undefined}
                    onClick={() => setHelpArticle(id)}
                  >
                    <span className={styles.navIcon} aria-hidden="true">
                      {navIcons[id]}
                    </span>
                    <span className={styles.navLabel}>{copy[id].navLabel}</span>
                    <span className={styles.navChevron} aria-hidden="true">
                      <IconChevronRightOutline14 />
                    </span>
                  </button>
                ))}
              </div>
            ))}
            <p className={styles.navNote}>{copy.chrome.independentNote}</p>
          </nav>

          <main ref={mainRef} className={styles.main}>
            <div className={styles.article}>
              <HelpArticle id={article} copy={copy} />

              <footer className={styles.pager}>
                {previous ? (
                  <button
                    type="button"
                    className={styles.pagerButton}
                    onClick={() => setHelpArticle(previous)}
                  >
                    <span className={styles.pagerHint}>{copy.chrome.previous}</span>
                    <span className={styles.pagerLabel}>{copy[previous].navLabel}</span>
                  </button>
                ) : (
                  <span />
                )}
                {next ? (
                  <button
                    type="button"
                    className={styles.pagerButtonNext}
                    onClick={() => setHelpArticle(next)}
                  >
                    <span className={styles.pagerHint}>{copy.chrome.next}</span>
                    <span className={styles.pagerLabel}>{copy[next].navLabel}</span>
                  </button>
                ) : null}
              </footer>
              <p className={styles.versionNote}>{copy.chrome.versionNote}</p>
            </div>
          </main>
        </div>
      </div>
    </div>,
    document.body
  )
}
