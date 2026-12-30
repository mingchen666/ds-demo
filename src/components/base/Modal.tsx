import clsx from 'clsx'
import { createContext, useContext, useLayoutEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Capacitor } from '@capacitor/core'
import { useIsPhoneViewport } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { IconCloseOutline16 } from './icons.js'
import { IconButton } from './IconButton.js'
import styles from './Modal.module.css'

type OpenModal = {
  close: () => void
  browserBack: boolean
}

/** 当前打开的弹窗，后打开的在末尾；返回操作只作用于最上层。 */
const openModals: OpenModal[] = []
export const ModalBrowserBack = createContext(false)

export const closeTopModal = () => {
  const modal = openModals.at(-1)
  modal?.close()
  return modal !== undefined
}

// 同一个设置地址只保留一个弹窗历史项，多个弹窗一起关闭时只回退一次。
let modalEntry: { id: number; href: string; closing: boolean } | undefined
let nextHistoryId = 0

const hasModalHistory = () => openModals.some((modal) => modal.browserBack)

const onModalPopState = (event: PopStateEvent) => {
  const entry = modalEntry
  if (!entry || event.state?.chatDemoModal === entry.id) {
    return
  }
  modalEntry = undefined
  window.removeEventListener('popstate', onModalPopState, true)
  if (window.location.href !== entry.href) {
    return
  }
  if (!entry.closing) {
    closeTopModal()
  }
  // 等待关闭结果。上层确认弹窗或正在保存的表单可能仍需要处理下一次返回。
  requestAnimationFrame(() => {
    if (window.location.href === entry.href) {
      syncModalHistory()
    }
  })
}

const syncModalHistory = () => {
  const entry = modalEntry
  if (hasModalHistory()) {
    if (!entry) {
      const id = ++nextHistoryId
      modalEntry = { id, href: window.location.href, closing: false }
      window.history.pushState({ ...window.history.state, chatDemoModal: id }, '')
      window.addEventListener('popstate', onModalPopState, true)
    }
  } else if (entry && !entry.closing && window.history.state?.chatDemoModal === entry.id) {
    entry.closing = true
    window.history.back()
  }
}

/** 遮罩 + 居中卡片，Esc / 点遮罩关闭 */
export const Modal = ({
  title,
  children,
  footer,
  closable = false,
  className,
  mainClassName,
  bottomSheetOnMobile = false,
  routeManaged = false,
  onClose,
}: {
  title: ReactNode
  children?: ReactNode
  footer?: ReactNode
  /** 标题栏右侧显示关闭按钮 */
  closable?: boolean
  className?: string
  /** 内容区的 class */
  mainClassName?: string
  /** 在窄屏上贴底显示为可滚动底部弹层 */
  bottomSheetOnMobile?: boolean
  /** 浏览器返回由所属路由处理，弹窗只处理关闭按钮、Escape 和原生返回。 */
  routeManaged?: boolean
  onClose: () => void
}) => {
  const t = useTranslate()
  const titleId = useId()
  const contentRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  const browserBack = useContext(ModalBrowserBack) && !routeManaged && !Capacitor.isNativePlatform()
  const phone = useIsPhoneViewport()
  onCloseRef.current = onClose
  useLayoutEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const modal: OpenModal = { close: () => onCloseRef.current(), browserBack }
    openModals.push(modal)
    if (browserBack) {
      syncModalHistory()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || openModals.at(-1) !== modal) {
        return
      }
      if (event.key === 'Escape') {
        modal.close()
      }
      if (event.key === 'Tab') {
        const dialog = contentRef.current
        if (!dialog) {
          return
        }
        const focusable = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter(
          (element) =>
            element.getAttribute('aria-hidden') !== 'true' && element.getClientRects().length > 0
        )
        const first = focusable[0]
        const last = focusable.at(-1)
        if (!first || !last) {
          event.preventDefault()
          dialog.focus()
        } else if (
          event.shiftKey &&
          (document.activeElement === first || !dialog.contains(document.activeElement))
        ) {
          event.preventDefault()
          last.focus()
        } else if (
          !event.shiftKey &&
          (document.activeElement === last || !dialog.contains(document.activeElement))
        ) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKeyDown)
    const dialog = contentRef.current
    const initialFocus = routeManaged
      ? dialog
      : dialog?.querySelector<HTMLElement>(
          '[autofocus], input:not([disabled]):not([hidden]), textarea:not([disabled]), select:not([disabled]), button:not([disabled])'
        )
    ;(initialFocus ?? dialog)?.focus({ preventScroll: true })
    return () => {
      openModals.splice(openModals.indexOf(modal), 1)
      document.removeEventListener('keydown', onKeyDown)
      if (browserBack) {
        syncModalHistory()
      }
      if (previousFocus?.isConnected) {
        previousFocus.focus({ preventScroll: true })
      }
    }
  }, [browserBack, routeManaged])

  const surface = (
    <div
      ref={contentRef}
      className={clsx(styles.content, className)}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
    >
      <div className={styles.header}>
        <div id={titleId} className={styles.title}>
          {title}
        </div>
        {closable ? (
          <IconButton
            className={styles.close}
            size={phone ? 'xl' : 'xs'}
            tone="primary"
            icon={<IconCloseOutline16 />}
            aria-label={t('close')}
            onClick={onClose}
          />
        ) : null}
      </div>
      {children ? <div className={clsx(styles.main, mainClassName)}>{children}</div> : null}
      {footer ? <div className={styles.footer}>{footer}</div> : null}
    </div>
  )

  return createPortal(
    <div
      className={clsx(styles.overlay, phone && bottomSheetOnMobile && styles.overlayBottomSheet)}
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      {surface}
    </div>,
    document.body
  )
}
