import clsx from 'clsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import GuideIcon from '../../assets/icons/guide.svg'
import { useTranslate } from '../../i18n/index.js'
import {
  IconCloseOutline16,
  IconChevronDownOutline14,
  IconEditOutline16,
  IconEllipsisOutline16,
  IconListSelectOutline16,
  IconPanelLeftOutline16,
  IconPinOutline16,
  IconSearchOutline16,
  IconSettingsOutline16,
  IconTrashOutline16,
  NewChatIcon,
} from '../base/icons.js'
import {
  setSessionGroupCollapsed,
  setSiderCollapsed,
  setSessionListView,
  useSettings,
} from '../../services/settings.js'
import { buildSessionSections } from '../../services/chat/sessionGroups.js'
import { searchChatMessages, type ChatSearchResult } from '../../services/chat/search.js'
import {
  newChat,
  navigateToMessage,
  moveSessionToGroup,
  removeSession,
  setSessionPinned,
  useChatStore,
} from '../../services/chat/store.js'
import { DEFAULT_SESSION_GROUP_ID } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openSettingsHome } from '../settings/settingsDialogState.js'
import { openHelp } from '../help/helpCenterState.js'
import { closeMobileSider, useMobileSider } from './mobileSiderState.js'
import { SessionGroupDialogs, type SessionGroupDialog } from './SessionGroupDialogs.js'
import { SessionItem } from './SessionItem.js'
import styles from './Sider.module.css'

/** 普通列表与多选管理共用滚动区；移动端复用同一组件。 */
export const Sider = ({ mobile = false }: { mobile?: boolean }) => {
  const t = useTranslate()
  const sessions = useChatStore((state) => state.sessions)
  const ready = useChatStore((state) => state.ready)
  const initError = useChatStore((state) => state.initError)
  const importing = useChatStore((state) => state.importingHistory)
  const activeId = useChatStore((state) => state.activeId)
  const sessionGroups = useChatStore((state) => state.sessionGroups)
  const listView = useSettings((state) => state.sessionListView)
  const collapsedSessionGroups = useSettings((state) => state.collapsedSessionGroups)
  const [searchOpen, setSearchOpen] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [messageResults, setMessageResults] = useState<ChatSearchResult[]>([])
  const [messageSearchBusy, setMessageSearchBusy] = useState(false)
  const [messageSearchError, setMessageSearchError] = useState(false)
  const [searchAttempt, setSearchAttempt] = useState(0)
  const [indexProgress, setIndexProgress] = useState<{ completed: number; total: number } | null>(null)
  const [branchConfirmation, setBranchConfirmation] = useState<ChatSearchResult | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [groupDialog, setGroupDialog] = useState<SessionGroupDialog | null>(null)
  const [selection, setSelection] = useState<Set<string> | null>(null)
  const [batchPending, setBatchPending] = useState(false)
  const [deleting, setDeleting] = useState<{ ids: string[]; bulk: boolean } | null>(null)
  const [deletePending, setDeletePending] = useState(false)
  const [now, setNow] = useState(Date.now)
  const sections = useMemo(
    () =>
      buildSessionSections({ sessions, groups: sessionGroups, view: listView, now, keyword, t }),
    [sessions, sessionGroups, listView, now, keyword, t]
  )
  const visibleIds = sections.flatMap((section) => section.sessions.map((session) => session.id))
  const selectedSessions = sessions.filter((session) => selection?.has(session.id))
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selection?.has(id))
  const allPinned =
    selectedSessions.length > 0 && selectedSessions.every((session) => session.pinned)
  const selectionBusy = batchPending || deletePending || importing

  const toggleSearch = () => {
    setSearchOpen(!searchOpen)
    if (searchOpen) {
      setKeyword('')
    }
  }
  const exitSelection = () => {
    if (!selectionBusy) {
      setSelection(null)
    }
  }

  useEffect(() => {
    if (searchOpen && !selection) {
      searchRef.current?.focus()
    }
  }, [searchOpen, selection])

  useEffect(() => {
    const query = keyword.trim()
    if (!searchOpen || !query || !ready) {
      setMessageResults([])
      setMessageSearchError(false)
      setMessageSearchBusy(false)
      setIndexProgress(null)
      return
    }
    let current = true
    const timer = window.setTimeout(() => {
      setMessageSearchBusy(true)
      setMessageSearchError(false)
      setIndexProgress(null)
      void searchChatMessages(query, (completed, total) => {
        if (current) {
          setIndexProgress({ completed, total })
        }
      })
        .then((results) => {
          if (current) {
            setMessageResults(results)
          }
        })
        .catch(() => {
          if (current) {
            setMessageSearchError(true)
          }
        })
        .finally(() => {
          if (current) {
            setMessageSearchBusy(false)
          }
        })
    }, 260)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [keyword, ready, searchAttempt, searchOpen])

  const openSearchResult = (result: ChatSearchResult) => {
    if (!result.currentBranch) {
      setBranchConfirmation(result)
      return
    }
    void navigateToMessage(result.sessionId, result.messageId).then((opened) => {
      if (opened) {
        closeMobileSider()
      }
    })
  }

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      timer = setTimeout(refresh, new Date(time).setHours(24, 0, 0, 0) - time)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refresh()
      }
    }
    refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  return (
    <div
      className={clsx(styles.sider, mobile && styles.mobile)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && selection && !deleting && !groupDialog) {
          exitSelection()
        }
      }}
    >
      <div className={styles.top}>
        <div className={styles.appName}>{t('appName')}</div>
        <div className={styles.topActions}>
          {!selection ? (
            <IconButton
              size="m"
              icon={<IconSearchOutline16 />}
              tooltip={t('searchSessions')}
              tooltipPlacement="bottom"
              aria-expanded={searchOpen}
              onClick={toggleSearch}
            />
          ) : null}
          <IconButton
            size="m"
            icon={<IconPanelLeftOutline16 />}
            tooltip={t('collapseSiderbarButton')}
            tooltipPlacement="bottom"
            disabled={batchPending || deletePending}
            onClick={() => (mobile ? closeMobileSider() : setSiderCollapsed(true))}
          />
        </div>
      </div>
      {selection ? (
        <div className={styles.selectionHeader}>
          <span role="status">{t('sessionSelectedCount', { count: selectedSessions.length })}</span>
          <IconButton
            icon={<IconCloseOutline16 />}
            className={styles.exitSelection}
            aria-label={t('sessionExitSelection')}
            disabled={selectionBusy}
            onClick={exitSelection}
          />
        </div>
      ) : (
        <>
          {searchOpen ? (
            <div className={styles.searchBar}>
              <IconSearchOutline16 />
              <input
                ref={searchRef}
                value={keyword}
                aria-label={t('searchSessionsPlaceholder')}
                placeholder={t('searchSessionsPlaceholder')}
                onChange={(event) => setKeyword(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                    toggleSearch()
                  }
                }}
              />
              <IconButton
                icon={<IconCloseOutline16 />}
                aria-label={t('close')}
                onClick={toggleSearch}
              />
            </div>
          ) : null}
          <button
            type="button"
            className={styles.newChat}
            disabled={importing}
            onClick={() => {
              newChat()
              closeMobileSider()
            }}
          >
            <span className={styles.newChatIcon}>
              <NewChatIcon />
            </span>
            {t('newChat')}
          </button>
        </>
      )}
      <div className={styles.listWrap}>
        <div className={styles.listToolbar}>
          {selection ? (
            <>
              <button
                type="button"
                className={styles.selectAll}
                disabled={selectionBusy || visibleIds.length === 0}
                onClick={() => setSelection(allSelected ? new Set() : new Set(visibleIds))}
              >
                {t(allSelected ? 'sessionDeselectAll' : 'sessionSelectAll')}
              </button>
              {keyword.trim() ? (
                <span className={styles.selectionQuery} title={keyword}>
                  {keyword}
                </span>
              ) : null}
            </>
          ) : (
            <>
              <div className={styles.viewSwitch} role="group" aria-label={t('sessionManage')}>
                {(['time', 'group'] as const).map((view) => (
                  <button
                    key={view}
                    type="button"
                    className={clsx(
                      styles.viewButton,
                      listView === view && styles.viewButtonActive
                    )}
                    aria-pressed={listView === view}
                    onClick={() => setSessionListView(view)}
                  >
                    {t(view === 'time' ? 'sessionViewTime' : 'sessionViewGroup')}
                  </button>
                ))}
              </div>
              <div className={styles.toolbarActions}>
                {listView === 'group' ? (
                  <IconButton
                    icon={
                      <span className={styles.plus} aria-hidden="true">
                        +
                      </span>
                    }
                    tooltip={t('newSessionGroup')}
                    disabled={importing}
                    onClick={() => setGroupDialog({ type: 'create' })}
                  />
                ) : null}
                <IconButton
                  icon={<IconListSelectOutline16 />}
                  tooltip={t('sessionManage')}
                  disabled={visibleIds.length === 0 || importing}
                  onClick={() => setSelection(new Set())}
                />
              </div>
            </>
          )}
        </div>
        <div className={styles.list} aria-label={t('sessionManage')}>
          {searchOpen && keyword.trim() ? (
            <section className={styles.messageSearchResults} aria-label={t('searchSessions')}>
              <p className={styles.messageSearchHint}>{t('messageSearchLocalOnly')}</p>
              {messageSearchBusy ? (
                <p role="status">
                  {indexProgress
                    ? t('messageSearchIndexing', indexProgress)
                    : t('messageSearchLoading')}
                </p>
              ) : null}
              {messageSearchError ? (
                <p role="alert">
                  {t('messageSearchFailed')}{' '}
                  <button type="button" onClick={() => setSearchAttempt((attempt) => attempt + 1)}>
                    {t('messageSearchRetry')}
                  </button>
                </p>
              ) : null}
              {!messageSearchBusy && !messageSearchError && messageResults.length === 0 ? (
                <p role="status">{t('messageSearchNoResults')}</p>
              ) : null}
              {messageResults.map((result) => (
                <button
                  key={result.id}
                  type="button"
                  className={styles.messageSearchResult}
                  onClick={() => openSearchResult(result)}
                >
                  <span className={styles.messageSearchTitle}>
                    {result.title || t('untitledChat')}
                    {!result.currentBranch ? (
                      <span className={styles.messageSearchBranch}>{t('messageSearchOtherBranch')}</span>
                    ) : null}
                  </span>
                  <span className={styles.messageSearchMeta}>
                    {t(result.role === 'user' ? 'messageSearchUser' : 'messageSearchAssistant')}
                    {' · '}
                    {new Date(result.createdAt).toLocaleString()}
                  </span>
                  <span className={styles.messageSearchExcerpt}>
                    {highlightSearchText(result.excerpt, keyword.trim())}
                  </span>
                </button>
              ))}
            </section>
          ) : null}
          {!ready ||
          (sections.length === 0 && !(searchOpen && messageResults.length > 0) && !messageSearchBusy) ? (
            <div className={styles.emptyState} role="status">
              <span>
                {t(
                  initError
                    ? 'sessionListLoadFailed'
                    : !ready
                      ? 'sessionLoading'
                      : keyword.trim()
                        ? 'sessionNoSearchResults'
                        : 'sessionNoHistory'
                )}
              </span>
              {ready && keyword.trim() ? <small>{t('sessionSearchHint')}</small> : null}
            </div>
          ) : null}
          {ready
            ? sections.map((section) => (
                <div
                  key={section.key}
                  className={clsx(styles.section, listView === 'group' && styles.groupSection)}
                >
                  <div className={styles.sectionHeader}>
                    {listView === 'group' ? (
                      <button
                        type="button"
                        className={styles.groupHeading}
                        aria-expanded={!collapsedSessionGroups.includes(section.key)}
                        aria-controls={`session-section-${encodeURIComponent(section.key)}`}
                        aria-label={`${collapsedSessionGroups.includes(section.key) ? t('sessionGroupExpand') : t('sessionGroupCollapse')}: ${section.label}`}
                        onClick={() =>
                          setSessionGroupCollapsed(
                            section.key,
                            !collapsedSessionGroups.includes(section.key)
                          )
                        }
                      >
                        <span
                          className={clsx(
                            styles.groupChevron,
                            collapsedSessionGroups.includes(section.key) &&
                              styles.groupChevronCollapsed
                          )}
                        >
                          <IconChevronDownOutline14 />
                        </span>
                        <span className={styles.groupHeadingText}>
                          <span className={styles.sectionTitle} title={section.label}>
                            {section.label}
                          </span>
                          {section.key !== DEFAULT_SESSION_GROUP_ID &&
                          sessionGroups.find((group) => group.id === section.key)?.description ? (
                            <span className={styles.groupDescription}>
                              {sessionGroups.find((group) => group.id === section.key)?.description}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    ) : (
                      <span className={styles.sectionTitle} title={section.label}>
                        {section.label}
                      </span>
                    )}
                    {!selection &&
                    listView === 'group' &&
                    section.key !== DEFAULT_SESSION_GROUP_ID ? (
                      <Menu
                        options={[
                          {
                            key: 'rename',
                            label: t('rename'),
                            icon: <IconEditOutline16 />,
                            onSelect: () =>
                              setGroupDialog({ type: 'rename', groupId: section.key }),
                          },
                          {
                            key: 'delete',
                            label: t('delete'),
                            icon: <IconTrashOutline16 />,
                            danger: true,
                            onSelect: () =>
                              setGroupDialog({ type: 'delete', groupId: section.key }),
                          },
                        ]}
                      >
                        {({ open, toggle }) => (
                          <IconButton
                            icon={<IconEllipsisOutline16 />}
                            aria-label={`${section.label} · ${t('more')}`}
                            aria-haspopup="menu"
                            aria-expanded={open}
                            disabled={importing}
                            onClick={toggle}
                          />
                        )}
                      </Menu>
                    ) : null}
                  </div>
                  <div
                    id={`session-section-${encodeURIComponent(section.key)}`}
                    className={listView === 'group' ? styles.groupBody : undefined}
                    hidden={listView === 'group' && collapsedSessionGroups.includes(section.key)}
                  >
                    {section.sessions.length === 0 ? (
                      <div className={styles.emptyGroup}>{t('sessionEmptyGroup')}</div>
                    ) : null}
                    {section.sessions.map((session) => (
                      <SessionItem
                        key={session.id}
                        session={session}
                        active={session.id === activeId}
                        selecting={selection !== null}
                        selected={selection?.has(session.id) ?? false}
                        disabled={selectionBusy}
                        groups={sessionGroups}
                        onCreateGroup={() =>
                          setGroupDialog({ type: 'create', sessionId: session.id })
                        }
                        onToggle={() =>
                          setSelection((current) => {
                            if (!current) {
                              return current
                            }
                            const next = new Set(current)
                            if (next.has(session.id)) {
                              next.delete(session.id)
                            } else {
                              next.add(session.id)
                            }
                            return next
                          })
                        }
                        onMove={(groupId) => {
                          void moveSessionToGroup(session.id, groupId).then((moved) => {
                            if (!moved) {
                              showToast({ key: 'sessionUpdateFailed', type: 'error' })
                            }
                          })
                        }}
                        onDelete={() => setDeleting({ ids: [session.id], bulk: false })}
                      />
                    ))}
                  </div>
                </div>
              ))
            : null}
        </div>
      </div>
      {selection ? (
        <div className={styles.batchActions} aria-busy={batchPending}>
          <button
            type="button"
            disabled={selectionBusy || selectedSessions.length === 0}
            onClick={async () => {
              setBatchPending(true)
              try {
                const failed: string[] = []
                for (const session of selectedSessions) {
                  if (!(await setSessionPinned(session.id, !allPinned))) {
                    failed.push(session.id)
                  }
                }
                setSelection(failed.length ? new Set(failed) : null)
                if (failed.length) {
                  showToast({ key: 'sessionUpdateFailed', type: 'error' })
                }
              } finally {
                setBatchPending(false)
              }
            }}
          >
            <IconPinOutline16 />
            {t(allPinned ? 'sessionUnpin' : 'sessionPin')}
          </button>
          <button
            type="button"
            className={styles.batchDelete}
            disabled={selectionBusy || selectedSessions.length === 0}
            onClick={() =>
              setDeleting({ ids: selectedSessions.map((session) => session.id), bulk: true })
            }
          >
            <IconTrashOutline16 />
            {t('delete')}
          </button>
        </div>
      ) : (
        <div className={styles.bottom}>
          <button
            type="button"
            className={styles.settings}
            onClick={() => {
              openHelp('start')
              closeMobileSider()
            }}
          >
            <span className={styles.settingsIcon}>
              <GuideIcon />
            </span>
            <span className={styles.settingsLabel}>{t('guideEntry')}</span>
          </button>
          <button
            type="button"
            className={styles.settings}
            onClick={() => {
              openSettingsHome()
              closeMobileSider()
            }}
          >
            <span className={styles.settingsIcon}>
              <IconSettingsOutline16 />
            </span>
            <span className={styles.settingsLabel}>{t('settings')}</span>
          </button>
        </div>
      )}
      {deleting ? (
        <Modal
          title={t(
            deleting.bulk ? 'sessionDeleteSelectedTitle' : 'deleteSessionModalContentTitle',
            { count: deleting.ids.length }
          )}
          onClose={() => {
            if (!deletePending) {
              setDeleting(null)
            }
          }}
          footer={
            <>
              <Button variant="outlined" disabled={deletePending} onClick={() => setDeleting(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={deletePending || importing}
                onClick={async () => {
                  setDeletePending(true)
                  try {
                    const failed: string[] = []
                    // 逐个完成删除，确保共享附件的引用检查和当前对话切换有序执行。
                    for (const id of deleting.ids) {
                      if (!(await removeSession(id))) {
                        failed.push(id)
                      }
                    }
                    if (failed.length) {
                      setDeleting({ ...deleting, ids: failed })
                      if (deleting.bulk) {
                        setSelection(new Set(failed))
                      }
                      showToast({ key: 'sessionDeleteFailed', type: 'error' })
                    } else {
                      setDeleting(null)
                      if (deleting.bulk) {
                        setSelection(null)
                      }
                    }
                  } finally {
                    setDeletePending(false)
                  }
                }}
              >
                {t('delete')}
              </Button>
            </>
          }
        >
          {t(
            deleting.bulk
              ? 'sessionDeleteSelectedDescription'
              : 'deleteSessionWithFilesDescription',
            { count: deleting.ids.length }
          )}
        </Modal>
      ) : null}
      {groupDialog ? <SessionGroupDialogs dialog={groupDialog} onChange={setGroupDialog} /> : null}
      {branchConfirmation ? (
        <Modal
          title={t('messageSearchSwitchTitle')}
          onClose={() => setBranchConfirmation(null)}
          footer={
            <>
              <Button variant="outlined" onClick={() => setBranchConfirmation(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  const result = branchConfirmation
                  setBranchConfirmation(null)
                  void navigateToMessage(result.sessionId, result.messageId).then((opened) => {
                    if (opened) {
                      closeMobileSider()
                    }
                  })
                }}
              >
                {t('confirm')}
              </Button>
            </>
          }
        >
          {t('messageSearchSwitchDescription')}
        </Modal>
      ) : null}
    </div>
  )
}

/** 移动端抽屉：浮在页面上方，点空白区域关闭。 */
export const MobileSider = () => {
  const open = useMobileSider((state) => state.open)
  if (!open) {
    return null
  }
  return (
    <>
      <div className={styles.drawerMask} onClick={closeMobileSider} />
      <div className={styles.drawer}>
        <Sider mobile />
      </div>
    </>
  )
}

const highlightSearchText = (text: string, query: string) => {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return text.split(new RegExp(`(${escaped})`, 'giu')).map((part, index) =>
    part.toLowerCase() === query.toLowerCase() ? <mark key={index}>{part}</mark> : part
  )
}
