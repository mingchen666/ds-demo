import clsx from 'clsx'
import { useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useAnchoredPosition, useDismiss } from './anchored.js'
import { IconCheckOutline16, IconChevronDownOutline14, IconChevronRightOutline14 } from './icons.js'
import styles from './Menu.module.css'

export type MenuOption = {
  key: string
  label: ReactNode
  icon: ReactNode
  tag?: string
  description?: string
  danger?: boolean
  checked?: boolean
  disabled?: boolean
  submenu?: MenuOption[]
  separatorBefore?: boolean
  onSelect?: () => void
}

/** 点击触发展开；带 submenu 的选项从侧边飞出；点外部或 Esc 关闭 */
export const Menu = ({
  options,
  children,
  arrow = false,
}: {
  options: MenuOption[]
  children: (props: { open: boolean; toggle: () => void }) => ReactNode
  arrow?: boolean
}) => {
  const [open, setOpen] = useState(false)
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  const [submenuSide, setSubmenuSide] = useState<'left' | 'right'>('right')
  const [submenuTop, setSubmenuTop] = useState(0)
  const [submenuLeft, setSubmenuLeft] = useState(0)
  const [arrowPosition, setArrowPosition] = useState<{
    top: number
    left: number
    side: 'top' | 'bottom'
  } | null>(null)
  // 左侧对齐并再左移 5px，让菜单文字与触发元素图标对齐
  const { anchorRef, floatingRef, position } = useAnchoredPosition<HTMLSpanElement, HTMLDivElement>(
    open,
    {
      align: 'start',
      alignOffset: -5,
      offset: arrow ? 10 : 4,
      maxHeight: 440,
      minSpace: 440,
    }
  )
  useLayoutEffect(() => {
    if (!arrow || !open || !position) {
      setArrowPosition(null)
      return
    }
    const updateArrow = () => {
      const anchor = anchorRef.current?.getBoundingClientRect()
      const menu = floatingRef.current?.getBoundingClientRect()
      if (!anchor || !menu) {
        return
      }
      const side = menu.top < anchor.top ? 'top' : 'bottom'
      const next = {
        side,
        top: side === 'top' ? menu.bottom - 0.5 : menu.top - 5.5,
        left:
          Math.max(menu.left + 14, Math.min(menu.right - 14, anchor.left + anchor.width / 2)) - 6,
      } as const
      setArrowPosition((previous) =>
        previous?.top === next.top && previous.left === next.left && previous.side === next.side
          ? previous
          : next
      )
    }
    updateArrow()
    window.addEventListener('resize', updateArrow)
    window.addEventListener('scroll', updateArrow, true)
    return () => {
      window.removeEventListener('resize', updateArrow)
      window.removeEventListener('scroll', updateArrow, true)
    }
  }, [anchorRef, arrow, floatingRef, open, position])
  const close = () => {
    if (floatingRef.current?.contains(document.activeElement)) {
      anchorRef.current?.querySelector('button')?.focus({ preventScroll: true })
    }
    setOpen(false)
  }
  useDismiss(open, [anchorRef, floatingRef], close)
  const positioned = position !== null
  useEffect(() => {
    if (open && positioned) {
      floatingRef.current?.querySelector('button')?.focus({ preventScroll: true })
    }
  }, [open, positioned, floatingRef])
  useEffect(() => {
    if (!open) {
      setExpandedKey(null)
      setSubmenuTop(0)
      setSubmenuLeft(0)
    }
  }, [open])

  const updateSubmenuSide = useCallback(() => {
    if (!expandedKey || !floatingRef.current) {
      return
    }
    const submenu = floatingRef.current.querySelector<HTMLElement>('[data-menu-submenu]')
    const parentButton = Array.from(
      floatingRef.current.querySelectorAll<HTMLButtonElement>('[data-menu-option-key]')
    ).find((button) => button.dataset.menuOptionKey === expandedKey)
    if (!submenu || !parentButton) {
      return
    }
    const parentRect = parentButton.getBoundingClientRect()
    const submenuWidth = submenu.getBoundingClientRect().width
    const gap = 8
    const rightSpace = window.innerWidth - parentRect.right - gap - 8
    const leftSpace = parentRect.left - gap - 8
    const rightFits = rightSpace >= submenuWidth
    const leftFits = leftSpace >= submenuWidth
    const side = rightFits || !leftFits ? 'right' : 'left'
    setSubmenuSide(side)
    const submenuHeight = submenu.getBoundingClientRect().height
    const maxTop = window.innerHeight - submenuHeight - 8
    setSubmenuTop(Math.max(8, Math.min(parentRect.top, maxTop)))
    const preferredLeft =
      side === 'right' ? parentRect.right + gap : parentRect.left - gap - submenuWidth
    setSubmenuLeft(Math.max(8, Math.min(preferredLeft, window.innerWidth - submenuWidth - 8)))
  }, [expandedKey, floatingRef])

  useLayoutEffect(() => {
    updateSubmenuSide()
  }, [expandedKey, position, updateSubmenuSide])

  useEffect(() => {
    if (!expandedKey) {
      return
    }
    window.addEventListener('resize', updateSubmenuSide)
    window.addEventListener('scroll', updateSubmenuSide, true)
    return () => {
      window.removeEventListener('resize', updateSubmenuSide)
      window.removeEventListener('scroll', updateSubmenuSide, true)
    }
  }, [expandedKey, updateSubmenuSide])

  useEffect(() => {
    if (expandedKey) {
      floatingRef.current
        ?.querySelector<HTMLButtonElement>('[data-menu-submenu] button:not(:disabled)')
        ?.focus({ preventScroll: true })
    }
  }, [expandedKey, floatingRef])

  const renderOptions = (items: MenuOption[], parentKey = '') =>
    items.map((option) => {
      const optionKey = parentKey ? `${parentKey}/${option.key}` : option.key
      const hasSubmenu = Boolean(option.submenu?.length)
      const expanded = expandedKey === optionKey
      return (
        <div
          key={optionKey}
          className={clsx(styles.optionWrap, option.separatorBefore && styles.separatorBefore)}
        >
          <button
            type="button"
            role="menuitem"
            className={clsx(
              styles.option,
              option.description && styles.optionWithDescription,
              option.danger && styles.danger
            )}
            disabled={option.disabled}
            data-checked={option.checked || undefined}
            aria-haspopup={hasSubmenu ? 'menu' : undefined}
            aria-expanded={hasSubmenu ? expanded : undefined}
            data-menu-option-key={optionKey}
            onClick={() => {
              if (hasSubmenu) {
                setExpandedKey(expanded ? null : optionKey)
              } else if (option.onSelect) {
                close()
                option.onSelect()
              }
            }}
          >
            <span className={styles.icon}>{option.icon}</span>
            <span className={styles.optionText}>
              <span className={styles.optionHeading}>
                <span className={styles.optionLabel}>{option.label}</span>
                {option.tag ? <span className={styles.optionTag}>{option.tag}</span> : null}
              </span>
              {option.description ? (
                <span className={styles.optionDescription}>{option.description}</span>
              ) : null}
            </span>
            {hasSubmenu || option.checked !== undefined ? (
              <span className={styles.trailing}>
                {hasSubmenu ? (
                  expanded ? (
                    <IconChevronDownOutline14 />
                  ) : (
                    <IconChevronRightOutline14 />
                  )
                ) : option.checked ? (
                  <IconCheckOutline16 />
                ) : null}
              </span>
            ) : null}
          </button>
          {hasSubmenu && expanded ? (
            <div
              className={styles.submenu}
              role="menu"
              data-menu-submenu
              data-menu-parent={optionKey}
              data-menu-side={submenuSide}
              style={{ top: submenuTop, left: submenuLeft }}
            >
              {renderOptions(option.submenu ?? [], optionKey)}
            </div>
          ) : null}
        </div>
      )
    })

  return (
    <>
      <span ref={anchorRef} className={styles.anchor}>
        {children({ open, toggle: () => setOpen((value) => !value) })}
      </span>
      {open
        ? createPortal(
            <>
              <div
                ref={floatingRef}
                className={styles.menu}
                style={position ?? { visibility: 'hidden' }}
                role="menu"
                onKeyDown={(event) => {
                  const target = event.target as HTMLElement
                  const parentSubmenu = target.closest<HTMLElement>('[data-menu-submenu]')
                  if (
                    event.key === 'ArrowRight' &&
                    target.getAttribute('aria-haspopup') === 'menu'
                  ) {
                    event.preventDefault()
                    target.click()
                    return
                  }
                  if (event.key === 'ArrowLeft' && parentSubmenu) {
                    event.preventDefault()
                    event.stopPropagation()
                    const parentKey = parentSubmenu.dataset.menuParent
                    setExpandedKey(null)
                    const parentButton = Array.from(
                      floatingRef.current?.querySelectorAll<HTMLButtonElement>(
                        '[data-menu-option-key]'
                      ) ?? []
                    ).find((button) => button.dataset.menuOptionKey === parentKey)
                    parentButton?.focus({ preventScroll: true })
                    return
                  }
                  if (event.key === 'Escape' && parentSubmenu) {
                    event.preventDefault()
                    event.stopPropagation()
                    const parentKey = parentSubmenu.dataset.menuParent
                    setExpandedKey(null)
                    const parentButton = Array.from(
                      floatingRef.current?.querySelectorAll<HTMLButtonElement>(
                        '[data-menu-option-key]'
                      ) ?? []
                    ).find((button) => button.dataset.menuOptionKey === parentKey)
                    parentButton?.focus({ preventScroll: true })
                    return
                  }
                  const items = Array.from(event.currentTarget.querySelectorAll('button')).filter(
                    (item) => !item.disabled
                  )
                  const index = items.indexOf(document.activeElement as HTMLButtonElement)
                  const next =
                    event.key === 'ArrowDown'
                      ? (index + 1) % items.length
                      : event.key === 'ArrowUp'
                        ? (index - 1 + items.length) % items.length
                        : event.key === 'Home'
                          ? 0
                          : event.key === 'End'
                            ? items.length - 1
                            : null
                  if (next !== null) {
                    event.preventDefault()
                    items[next]?.focus({ preventScroll: true })
                    items[next]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                  } else if (event.key === 'Tab') {
                    close()
                  }
                }}
              >
                {renderOptions(options)}
              </div>
              {arrowPosition ? (
                <span
                  aria-hidden="true"
                  data-menu-arrow={arrowPosition.side}
                  className={styles.menuArrow}
                  style={{ top: arrowPosition.top, left: arrowPosition.left }}
                />
              ) : null}
            </>,
            document.body
          )
        : null}
    </>
  )
}
