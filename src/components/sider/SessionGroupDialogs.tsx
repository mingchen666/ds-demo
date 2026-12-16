import { useId, useRef, useState, type FormEvent } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { validateSessionGroupName } from '../../services/chat/groupNames.js'
import {
  createSessionGroup,
  moveSessionToGroup,
  removeSessionGroup,
  renameSessionGroup,
  useChatStore,
} from '../../services/chat/store.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import styles from './Sider.module.css'

export type SessionGroupDialog =
  | { type: 'create'; sessionId?: string }
  | { type: 'rename'; groupId: string }
  | { type: 'delete'; groupId: string }

export const SessionGroupDialogs = ({
  dialog,
  onChange,
}: {
  dialog: SessionGroupDialog
  onChange: (dialog: SessionGroupDialog | null) => void
}) => {
  const t = useTranslate()
  const groups = useChatStore((state) => state.sessionGroups)
  const importing = useChatStore((state) => state.importingHistory)
  const [pending, setPending] = useState(false)
  const group = 'groupId' in dialog ? groups.find((item) => item.id === dialog.groupId) : undefined

  if (dialog.type === 'create' || dialog.type === 'rename') {
    if (dialog.type === 'rename' && !group) {
      return null
    }
    return (
      <GroupNameModal
        key={dialog.type === 'rename' ? dialog.groupId : 'create'}
        title={t(dialog.type === 'create' ? 'newSessionGroup' : 'renameSessionGroup')}
        value={group?.name ?? ''}
        description={group?.description ?? ''}
        disabled={importing}
        onCancel={() => onChange(null)}
        validate={(name) => {
          if (dialog.type === 'rename' && name.trim() === group?.name) {
            return null
          }
          return validateSessionGroupName(name, groups, group?.id)
        }}
        onSubmit={async (name, description) => {
          if (dialog.type === 'rename') {
            if (await renameSessionGroup(dialog.groupId, name, description)) {
              onChange(null)
              return null
            }
          } else {
            const created = await createSessionGroup(name, description)
            if (created) {
              if (dialog.sessionId && !(await moveSessionToGroup(dialog.sessionId, created.id))) {
                showToast({ key: 'sessionUpdateFailed', type: 'error' })
              } else {
                onChange(null)
              }
              return null
            }
          }
          return 'sessionGroupSaveFailed'
        }}
      />
    )
  }

  const close = () => {
    if (!pending) {
      onChange(null)
    }
  }
  if (dialog.type === 'delete') {
    return (
      <Modal
        title={t('deleteSessionGroupTitle')}
        onClose={close}
        footer={
          <>
            <Button variant="outlined" disabled={pending} onClick={close}>
              {t('cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={pending || importing}
              onClick={async () => {
                setPending(true)
                try {
                  if (await removeSessionGroup(dialog.groupId)) {
                    onChange(null)
                  } else {
                    showToast({ key: 'sessionGroupDeleteFailed', type: 'error' })
                  }
                } finally {
                  setPending(false)
                }
              }}
            >
              {t('delete')}
            </Button>
          </>
        }
      >
        <p className={styles.dialogSubject}>{group?.name}</p>
        {t('deleteSessionGroupDescription')}
      </Modal>
    )
  }

  return null
}

const GroupNameModal = ({
  title,
  value,
  description: initialDescription,
  disabled,
  onCancel,
  validate,
  onSubmit,
}: {
  title: string
  value: string
  description: string
  disabled: boolean
  onCancel: () => void
  validate: (name: string) => TranslationKey | null
  onSubmit: (name: string, description: string) => Promise<TranslationKey | null>
}) => {
  const t = useTranslate()
  const formId = useId()
  const errorId = useId()
  const [name, setName] = useState(value)
  const [description, setDescription] = useState(initialDescription)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<TranslationKey | null>(null)
  const submitting = useRef(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting.current || disabled) {
      return
    }
    const validationError = validate(name)
    if (validationError) {
      setError(validationError)
      return
    }
    if (description.trim().length > 160) {
      setError('sessionGroupDescriptionTooLong')
      return
    }
    submitting.current = true
    setPending(true)
    try {
      setError(await onSubmit(name.trim(), description.trim()))
    } finally {
      submitting.current = false
      setPending(false)
    }
  }
  return (
    <Modal
      title={title}
      onClose={() => {
        if (!submitting.current) {
          onCancel()
        }
      }}
      className={styles.groupModal}
      footer={
        <>
          <Button variant="outlined" disabled={pending} onClick={onCancel}>
            {t('cancel')}
          </Button>
          <Button type="submit" form={formId} disabled={pending || disabled || !name.trim()}>
            {pending ? t('saving') : t('confirm')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit}>
        <input
          className={styles.groupInput}
          value={name}
          autoFocus
          disabled={pending || disabled}
          aria-label={t('sessionGroupNamePlaceholder')}
          aria-invalid={!!error}
          aria-describedby={error ? errorId : undefined}
          placeholder={t('sessionGroupNamePlaceholder')}
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            setName(event.target.value)
            setError(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && event.nativeEvent.isComposing) {
              event.preventDefault()
            }
          }}
        />
        <textarea
          className={styles.groupDescriptionInput}
          value={description}
          disabled={pending || disabled}
          maxLength={160}
          aria-label={t('sessionGroupDescriptionPlaceholder')}
          aria-invalid={!!error}
          aria-describedby={error ? errorId : undefined}
          placeholder={t('sessionGroupDescriptionPlaceholder')}
          onChange={(event) => {
            setDescription(event.target.value)
            setError(null)
          }}
        />
        <div className={styles.descriptionMeta}>{description.length}/160</div>
        {error ? (
          <p id={errorId} role="alert" className={styles.formError}>
            {t(error)}
          </p>
        ) : null}
      </form>
    </Modal>
  )
}
