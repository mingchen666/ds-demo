import clsx from 'clsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { createMemoryExport, parseMemoryExport } from '../../services/memory/export.js'
import { buildMemoryPrompt, compareMemoryEntries } from '../../services/memory/prompt.js'
import { useMemoryStore } from '../../services/memory/store.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import {
  IconDownloadOutline16,
  IconEditOutline16,
  IconPlusOutline14,
  IconSearchOutline16,
  IconTrashOutline16,
  IconUploadOutline14,
} from '../base/icons.js'
import { MemoryEntryEditor } from './MemoryEntryEditor.js'
import { memoryErrorLabel } from './memoryPanelLabels.js'
import styles from './MemoryPanel.module.css'
import settingStyles from './Settings.module.css'

export const MemoryPanel = () => {
  const t = useTranslate()
  const ready = useMemoryStore((state) => state.ready)
  const enabled = useMemoryStore((state) => state.enabled)
  const entries = useMemoryStore((state) => state.entries)
  const initialize = useMemoryStore((state) => state.initialize)
  const [query, setQuery] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<(typeof entries)[number] | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const busyRef = useRef(false)
  const usage = useMemo(() => buildMemoryPrompt(entries, enabled), [entries, enabled])
  const visibleEntries = useMemo(() => {
    const search = query.trim().toLowerCase()
    return entries
      .filter(
        (entry) =>
          entry.id === editingId ||
          `${entry.name}\n${entry.content}\n${entry.id}`.toLowerCase().includes(search)
      )
      .sort(compareMemoryEntries)
  }, [entries, query, editingId])
  const excludedCount = entries.filter(
    (entry) => entry.enabled && !usage.selectedIds.includes(entry.id)
  ).length
  const editing = adding || editingId !== null

  useEffect(() => {
    let current = true
    setLoadError(false)
    void initialize().catch(() => {
      if (current) {
        setLoadError(true)
      }
    })
    return () => {
      current = false
    }
  }, [initialize, attempt])

  const changeBusy = (value: boolean) => {
    busyRef.current = value
    setBusy(value)
  }

  const closeEditor = () => {
    const previousId = editingId
    setEditingId(null)
    setAdding(false)
    requestAnimationFrame(() => {
      const editButton = Array.from(
        panelRef.current?.querySelectorAll<HTMLButtonElement>('[data-memory-edit]') ?? []
      ).find((button) => button.dataset.memoryEdit === previousId)
      const focusTarget = previousId
        ? editButton
        : panelRef.current?.querySelector<HTMLButtonElement>('[data-memory-add]')
      focusTarget?.focus({ preventScroll: true })
    })
  }

  const closeDeleteConfirm = () => {
    const previousId = deleteTarget?.id
    setDeleteTarget(null)
    setDeleteError('')
    requestAnimationFrame(() => {
      const deleteButton = Array.from(
        panelRef.current?.querySelectorAll<HTMLButtonElement>('[data-memory-delete]') ?? []
      ).find((button) => button.dataset.memoryDelete === previousId)
      ;(
        deleteButton ?? panelRef.current?.querySelector<HTMLButtonElement>('[data-memory-add]')
      )?.focus({
        preventScroll: true,
      })
    })
  }

  const confirmDelete = async () => {
    if (!deleteTarget || busyRef.current) {
      return
    }
    const deletedId = deleteTarget.id
    busyRef.current = true
    changeBusy(true)
    setDeleteError('')
    try {
      await useMemoryStore.getState().deleteEntry(deletedId)
      setDeleteTarget(null)
      requestAnimationFrame(() => {
        const nextAction = panelRef.current?.querySelector<HTMLButtonElement>(
          '[data-memory-delete], [data-memory-add]'
        )
        nextAction?.focus({ preventScroll: true })
      })
    } catch (failure) {
      setDeleteError(t(memoryErrorLabel(failure)))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const act = async (operation: () => Promise<unknown>) => {
    if (busyRef.current) {
      return
    }
    changeBusy(true)
    setMessage(null)
    try {
      await operation()
    } catch (failure) {
      setMessage({ text: t(memoryErrorLabel(failure)), error: true })
    } finally {
      changeBusy(false)
    }
  }

  const exportData = () => {
    const data = createMemoryExport(entries)
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    )
    const link = document.createElement('a')
    link.href = url
    link.download = `chat-demo-memory-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  const importFile = async (file?: File) => {
    if (!file || busyRef.current || editing) {
      return
    }
    changeBusy(true)
    setMessage(null)
    let data: ReturnType<typeof parseMemoryExport>
    try {
      data = parseMemoryExport(await file.text())
    } catch {
      setMessage({ text: t('memoryImportFailed'), error: true })
      changeBusy(false)
      return
    }
    try {
      const result = await useMemoryStore.getState().importData(data.memoryEntries)
      setMessage({
        text: t('memoryImportReport', { ...result, invalid: result.invalid + data.invalidRecords }),
      })
    } catch {
      setMessage({ text: t('memorySaveFailed'), error: true })
    } finally {
      changeBusy(false)
    }
  }

  return (
    <div ref={panelRef} className={styles.panel}>
      <div className={styles.header}>
        <div>
          <h2 className={styles.heading}>{t('memoryHeading')}</h2>
          <p className={styles.description}>{t('memoryDescription')}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={t('memoryEnabled')}
          className={clsx(settingStyles.switchButton, enabled && settingStyles.switchButtonOn)}
          onClick={() => useMemoryStore.getState().setEnabled(!enabled)}
        >
          <span className={settingStyles.switchKnob} />
        </button>
      </div>
      {message ? (
        <p
          role={message.error ? 'alert' : 'status'}
          className={message.error ? styles.error : styles.feedback}
        >
          {message.text}
        </p>
      ) : null}
      {!ready ? (
        <div className={styles.empty}>
          <p role={loadError ? 'alert' : 'status'}>
            {t(loadError ? 'memoryLoadFailed' : 'memoryLoading')}
          </p>
          {loadError ? (
            <Button size="s" variant="outlined" onClick={() => setAttempt((value) => value + 1)}>
              {t('retry')}
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          <div className={styles.toolbar}>
            <label className={styles.search}>
              <IconSearchOutline16 />
              <input
                type="search"
                aria-label={t('memorySearch')}
                placeholder={t('memorySearch')}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <Button
              data-memory-add
              size="m"
              disabled={busy || editing}
              onClick={() => {
                setAdding(true)
                setQuery('')
                setMessage(null)
              }}
            >
              <IconPlusOutline14 />
              {t('memoryAddEntry')}
            </Button>
          </div>
          {!enabled ? <p className={styles.hint}>{t('memoryGlobalPaused')}</p> : null}
          {adding || editingId !== null ? (
            <MemoryEntryEditor
              entry={editingId ? entries.find((entry) => entry.id === editingId) : undefined}
              onBusyChange={changeBusy}
              onCancel={closeEditor}
              onSaved={closeEditor}
            />
          ) : null}
          <ul className={styles.entryList} aria-label={t('memoryHeading')} aria-busy={busy}>
            {visibleEntries.map((entry) => (
              <li key={entry.id} className={styles.entryRow} data-memory-id={entry.id}>
                <div className={styles.entryBody}>
                  <h3 className={styles.entryName}>
                    <button
                      type="button"
                      className={styles.nameButton}
                      disabled={busy || editing}
                      onClick={() => {
                        setEditingId(entry.id)
                        setMessage(null)
                      }}
                    >
                      {entry.name}
                    </button>
                  </h3>
                  <p className={clsx(styles.entryContent, !entry.enabled && styles.entryPaused)}>
                    {entry.content}
                  </p>
                  {!entry.enabled ? (
                    <span className={styles.entryNote}>{t('memoryPaused')}</span>
                  ) : enabled && usage.excluded.has(entry.id) ? (
                    <span className={styles.entryNote}>{t('memoryNotSelected')}</span>
                  ) : null}
                </div>
                <div className={styles.entryActions}>
                  <button
                    type="button"
                    className={styles.action}
                    data-memory-edit={entry.id}
                    title={t('memoryEditEntry')}
                    aria-label={`${t('memoryEditEntry')}: ${entry.name}`}
                    disabled={busy || editing}
                    onClick={() => {
                      setEditingId(entry.id)
                      setMessage(null)
                    }}
                  >
                    <IconEditOutline16 />
                  </button>
                  <button
                    type="button"
                    className={clsx(styles.action, styles.deleteAction)}
                    data-memory-delete={entry.id}
                    title={t('delete')}
                    aria-label={`${t('delete')}: ${entry.name}`}
                    disabled={busy || editing}
                    onClick={() => {
                      setDeleteTarget(entry)
                      setDeleteError('')
                    }}
                  >
                    <IconTrashOutline16 />
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={entry.enabled}
                    title={t(entry.enabled ? 'memoryPauseEntry' : 'memoryEnableEntry')}
                    aria-label={`${t(entry.enabled ? 'memoryPauseEntry' : 'memoryEnableEntry')}: ${entry.name}`}
                    disabled={busy || editing}
                    className={clsx(
                      settingStyles.switchButton,
                      entry.enabled && settingStyles.switchButtonOn,
                      entry.enabled && styles.entrySwitchOn,
                      styles.entrySwitch
                    )}
                    onClick={() =>
                      void act(() =>
                        useMemoryStore.getState().updateEntry(entry.id, { enabled: !entry.enabled })
                      )
                    }
                  >
                    <span className={settingStyles.switchKnob} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {!visibleEntries.length && !adding ? (
            <div className={styles.empty}>
              <p>{t(entries.length ? 'memoryNoResults' : 'memoryEmpty')}</p>
              <span>{t(entries.length ? 'memoryNoResultsHint' : 'memoryEmptyHint')}</span>
              {entries.length ? (
                <button type="button" className={styles.textButton} onClick={() => setQuery('')}>
                  {t('memoryClearFilters')}
                </button>
              ) : null}
            </div>
          ) : null}
          <div className={styles.footer}>
            <span className={styles.hint}>{t('memoryListCount', { count: entries.length })}</span>
            <button
              type="button"
              className={styles.textButton}
              disabled={busy || editing}
              onClick={() => fileInput.current?.click()}
            >
              <IconUploadOutline14 />
              {t('memoryImport')}
            </button>
            <button
              type="button"
              className={styles.textButton}
              disabled={busy || editing || !entries.length}
              onClick={exportData}
            >
              <IconDownloadOutline16 />
              {t('memoryExport')}
            </button>
          </div>
          {enabled && excludedCount > 0 ? (
            <p className={styles.hint}>
              {t('memorySelectionNotice', {
                selected: usage.selectedIds.length,
                excluded: excludedCount,
              })}
            </p>
          ) : null}
          <p className={styles.privacy}>{t('memoryPrivacyNotice')}</p>
        </>
      )}
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          void importFile(file)
        }}
      />
      {deleteTarget ? (
        <Modal
          title={t('memoryDeleteConfirmTitle')}
          onClose={() => {
            if (!busyRef.current) {
              closeDeleteConfirm()
            }
          }}
          footer={
            <>
              <Button size="m" variant="outlined" disabled={busy} onClick={closeDeleteConfirm}>
                {t('cancel')}
              </Button>
              <Button
                size="m"
                variant="danger"
                disabled={busy}
                onClick={() => void confirmDelete()}
              >
                {t(busy ? 'memoryDeleting' : 'delete')}
              </Button>
            </>
          }
        >
          <p className={styles.confirmDescription}>
            {t('memoryDeleteConfirmation', { name: deleteTarget.name })}
          </p>
          {deleteError ? (
            <p className={styles.error} role="alert">
              {deleteError}
            </p>
          ) : null}
        </Modal>
      ) : null}
    </div>
  )
}
