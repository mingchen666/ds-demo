import { useEffect, useId, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useMemoryStore } from '../../services/memory/store.js'
import type { MemoryEntry } from '../../services/memory/types.js'
import {
  MEMORY_CONTENT_LIMIT,
  MEMORY_NAME_LIMIT,
  MemoryValidationError,
} from '../../services/memory/validation.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { memoryErrorLabel } from './memoryPanelLabels.js'
import styles from './MemoryPanel.module.css'

export const MemoryEntryEditor = ({
  entry,
  onCancel,
  onSaved,
  onBusyChange,
}: {
  entry?: MemoryEntry
  onCancel: () => void
  onSaved: () => void
  onBusyChange: (busy: boolean) => void
}) => {
  const t = useTranslate()
  const contentId = useId()
  const nameId = useId()
  const errorId = useId()
  const hintId = useId()
  const formId = useId()
  const savingRef = useRef(false)
  const nameInputRef = useRef<HTMLInputElement>(null)
  const [content, setContent] = useState(entry?.content ?? '')
  const [name, setName] = useState(entry?.name ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [errorField, setErrorField] = useState<'name' | 'content' | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const isDirty = name !== (entry?.name ?? '') || content !== (entry?.content ?? '')

  useEffect(() => {
    nameInputRef.current?.focus()
  }, [])

  const requestClose = () => {
    if (savingRef.current) {
      return
    }
    if (isDirty) {
      setConfirmDiscard(true)
      return
    }
    onCancel()
  }

  const save = async () => {
    if (savingRef.current) {
      return
    }
    savingRef.current = true
    setSaving(true)
    onBusyChange(true)
    setError('')
    setErrorField(null)
    try {
      if (entry) {
        await useMemoryStore.getState().updateEntry(entry.id, { name, content })
      } else {
        await useMemoryStore.getState().addEntry({ name, content })
      }
      onSaved()
    } catch (failure) {
      setError(t(memoryErrorLabel(failure)))
      if (failure instanceof MemoryValidationError) {
        setErrorField(failure.code.startsWith('name-') ? 'name' : 'content')
      }
    } finally {
      savingRef.current = false
      setSaving(false)
      onBusyChange(false)
    }
  }

  return (
    <>
      <Modal
        title={t(entry ? 'memoryEditEntry' : 'memoryAddEntry')}
        closable
        bottomSheetOnMobile
        className={styles.memoryEditorModal}
        mainClassName={styles.memoryEditorMain}
        onClose={requestClose}
      >
        <form
          id={formId}
          className={styles.editor}
          aria-label={t(entry ? 'memoryEditEntry' : 'memoryAddEntry')}
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) {
              return
            }
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault()
              void save()
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              requestClose()
            }
          }}
        >
          <label htmlFor={nameId} className={styles.editorLabel}>
            {t('memoryName')}
          </label>
          <input
            ref={nameInputRef}
            id={nameId}
            type="text"
            autoFocus
            className={styles.nameInput}
            value={name}
            maxLength={MEMORY_NAME_LIMIT}
            disabled={saving}
            placeholder={t('memoryNamePlaceholder')}
            aria-invalid={errorField === 'name'}
            aria-describedby={errorField === 'name' ? errorId : undefined}
            onChange={(event) => {
              setName(event.target.value)
              setError('')
              setErrorField(null)
            }}
          />
          <label htmlFor={contentId} className={styles.editorLabel}>
            {t('memoryEntryContent')}
          </label>
          <textarea
            id={contentId}
            className={styles.textarea}
            value={content}
            disabled={saving}
            maxLength={Math.max(MEMORY_CONTENT_LIMIT, entry?.content.length ?? 0)}
            placeholder={t('memoryEntryPlaceholder')}
            aria-invalid={errorField === 'content'}
            aria-describedby={`${hintId}${error ? ` ${errorId}` : ''}`}
            onChange={(event) => {
              setContent(event.target.value)
              setError('')
              setErrorField(null)
            }}
          />
          {error ? (
            <p id={errorId} className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          <div className={styles.editorFooter}>
            <span className={styles.characterCount} id={hintId}>
              {content.length} / {MEMORY_CONTENT_LIMIT}
            </span>
            <Button size="m" variant="outlined" disabled={saving} onClick={requestClose}>
              {t('cancel')}
            </Button>
            <Button
              size="m"
              type="submit"
              disabled={
                saving ||
                !isDirty ||
                !name.trim() ||
                !content.trim() ||
                content.trim().length > MEMORY_CONTENT_LIMIT
              }
            >
              {t(saving ? 'saving' : 'memorySave')}
            </Button>
          </div>
          {entry ? (
            <div className={styles.entryId}>
              <span>{t('memoryId')}</span>
              <code>{entry.id}</code>
            </div>
          ) : null}
        </form>
      </Modal>
      {confirmDiscard ? (
        <Modal
          title={t('memoryDiscardTitle')}
          onClose={() => setConfirmDiscard(false)}
          footer={
            <>
              <Button
                autoFocus
                size="m"
                variant="outlined"
                onClick={() => setConfirmDiscard(false)}
              >
                {t('cancel')}
              </Button>
              <Button
                size="m"
                variant="danger"
                onClick={() => {
                  setConfirmDiscard(false)
                  onCancel()
                }}
              >
                {t('memoryDiscardChanges')}
              </Button>
            </>
          }
        >
          {t('memoryDiscardDescription')}
        </Modal>
      ) : null}
    </>
  )
}
