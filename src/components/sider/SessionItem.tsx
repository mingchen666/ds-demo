import clsx from 'clsx'
import { memo, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  IconEditOutline16,
  IconEllipsisOutline16,
  IconFolderOutline16,
  IconPinOutline16,
  IconTrashOutline16,
} from '../base/icons.js'
import { renameSession, selectSession, setSessionPinned } from '../../services/chat/store.js'
import {
  DEFAULT_SESSION_GROUP_ID,
  type SessionGroup,
  type SessionSummary,
} from '../../services/chat/types.js'
import { IconButton } from '../base/IconButton.js'
import { Menu, type MenuOption } from '../base/Menu.js'
import { showToast } from '../base/toastState.js'
import { SessionTitleText } from '../session/SessionTitleText.js'
import { closeMobileSider } from './mobileSiderState.js'
import styles from './SessionItem.module.css'

export const SessionItem = memo(function SessionItem({
  session,
  active,
  selecting,
  selected,
  disabled,
  groups,
  onCreateGroup,
  onToggle,
  onDelete,
  onMove,
}: {
  session: SessionSummary
  active: boolean
  selecting: boolean
  selected: boolean
  disabled: boolean
  groups: SessionGroup[]
  onCreateGroup: () => void
  onToggle: () => void
  onDelete: () => void
  onMove: (groupId: string) => void
}) {
  const t = useTranslate()
  const [editing, setEditing] = useState(false)
  const [pending, setPending] = useState(false)
  const renameFinished = useRef(false)
  const displayTitle = session.title || t('untitledChat')
  const moveGroups: Array<Pick<SessionGroup, 'id' | 'name' | 'description'>> = [
    { id: DEFAULT_SESSION_GROUP_ID, name: t('defaultSessionGroup') },
    ...groups,
  ]
  const moveOptions: MenuOption[] = moveGroups.map((group) => ({
    key: `move-${group.id}`,
    label: group.name,
    description: group.id === DEFAULT_SESSION_GROUP_ID ? undefined : group.description,
    icon: <IconFolderOutline16 />,
    checked: (session.groupId ?? DEFAULT_SESSION_GROUP_ID) === group.id,
    disabled: disabled || pending,
    onSelect: () => onMove(group.id),
  }))
  moveOptions.push({
    key: 'create-group',
    label: t('newSessionGroup'),
    icon: <span aria-hidden="true">+</span>,
    separatorBefore: true,
    onSelect: onCreateGroup,
  })

  if (selecting) {
    return (
      <label className={clsx(styles.item, styles.selectable, disabled && styles.disabled)}>
        <input
          type="checkbox"
          className={styles.checkbox}
          checked={selected}
          disabled={disabled}
          onChange={onToggle}
        />
        <span className={styles.title} title={displayTitle}>
          {displayTitle}
        </span>
        {session.pinned ? (
          <span className={styles.pin} title={t('sessionPin')}>
            <IconPinOutline16 />
          </span>
        ) : null}
      </label>
    )
  }

  if (editing && !disabled) {
    const finish = (title: string) => {
      if (renameFinished.current) {
        return
      }
      renameFinished.current = true
      setEditing(false)
      if (title.trim() && title.trim() !== displayTitle) {
        renameSession(session.id, title.trim())
      }
    }
    return (
      <input
        className={styles.renameInput}
        defaultValue={displayTitle}
        aria-label={t('sessionItemMenuRenameOption')}
        autoFocus
        onFocus={(event) => event.target.select()}
        onBlur={(event) => finish(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            finish(event.currentTarget.value)
          } else if (event.key === 'Escape') {
            renameFinished.current = true
            setEditing(false)
          }
        }}
      />
    )
  }

  return (
    <div className={clsx(styles.item, active && styles.active, disabled && styles.disabled)}>
      <button
        type="button"
        className={styles.open}
        disabled={disabled}
        aria-current={active ? 'page' : undefined}
        onClick={() => {
          selectSession(session.id)
          closeMobileSider()
        }}
      >
        <span className={styles.title} title={displayTitle}>
          <SessionTitleText id={session.id} title={displayTitle} />
        </span>
        {session.pinned ? (
          <span className={styles.pin} title={t('sessionPin')}>
            <IconPinOutline16 />
          </span>
        ) : null}
      </button>
      <div className={styles.action}>
        <Menu
          options={[
            {
              key: 'rename',
              label: t('sessionItemMenuRenameOption'),
              icon: <IconEditOutline16 />,
              onSelect: () => {
                renameFinished.current = false
                setEditing(true)
              },
            },
            {
              key: 'pin',
              label: session.pinned ? t('sessionUnpin') : t('sessionPin'),
              icon: <IconPinOutline16 />,
              onSelect: async () => {
                setPending(true)
                try {
                  if (!(await setSessionPinned(session.id, session.pinned !== true))) {
                    showToast({ key: 'sessionUpdateFailed', type: 'error' })
                  }
                } finally {
                  setPending(false)
                }
              },
            },
            {
              key: 'move',
              label: t('sessionMoveToGroup'),
              icon: <IconFolderOutline16 />,
              submenu: moveOptions,
            },
            {
              key: 'delete',
              label: t('delete'),
              icon: <IconTrashOutline16 />,
              danger: true,
              onSelect: onDelete,
            },
          ]}
        >
          {({ open, toggle }) => (
            <IconButton
              className={open ? styles.menuOpen : undefined}
              icon={<IconEllipsisOutline16 />}
              aria-label={`${displayTitle} · ${t('more')}`}
              aria-haspopup="menu"
              aria-expanded={open}
              disabled={disabled || pending}
              onClick={toggle}
            />
          )}
        </Menu>
      </div>
    </div>
  )
})
