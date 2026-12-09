import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import { normalizeOpenAIApiKey } from '../../services/api/openaiConnection.js'
import {
  MODEL_TEST_TIMEOUT_MS,
  testModelRequest,
  type ModelTestResult,
} from '../../services/providers/modelTest.js'
import type { ModelProfile, ModelProvider } from '../../services/providers/types.js'
import { useSettings } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { useAnchoredPosition, useDismiss } from '../base/anchored.js'
import { IconCheckOutline16, IconChevronDownOutline14 } from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { ProviderIcon } from '../base/ProviderIcon.js'
import styles from './ModelTestDialog.module.css'

const ModelTestPicker = ({
  models,
  model,
  providerId,
  disabled,
  onChange,
}: {
  models: ModelProfile[]
  model: ModelProfile | undefined
  providerId: string
  disabled: boolean
  onChange: (id: string) => void
}) => {
  const t = useTranslate()
  const listId = useId()
  const [expanded, setExpanded] = useState(false)
  const [query, setQuery] = useState('')
  const open = expanded && !disabled
  const filter = query.trim().toLowerCase()
  const visibleModels = models.filter((item) =>
    `${item.name} ${item.model}`.toLowerCase().includes(filter)
  )
  const { anchorRef, floatingRef, position } = useAnchoredPosition<
    HTMLButtonElement,
    HTMLDivElement
  >(open, {
    align: 'start',
    offset: 6,
    maxHeight: 280,
    minSpace: 172,
    measureKey: visibleModels.length,
  })
  const close = (restoreFocus = false) => {
    setExpanded(false)
    if (restoreFocus) {
      anchorRef.current?.focus({ preventScroll: true })
    }
  }
  useDismiss(
    open,
    [anchorRef, floatingRef],
    () => {
      close(Boolean(floatingRef.current?.contains(document.activeElement)))
    },
    { captureEscape: true }
  )

  const positioned = position !== null
  useEffect(() => {
    if (open && positioned) {
      const target = floatingRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'nearest' })
    }
  }, [open, positioned, floatingRef])

  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') {
      if (event.shiftKey && event.target instanceof HTMLButtonElement) {
        const search = floatingRef.current?.querySelector('input')
        if (search) {
          event.preventDefault()
          search.focus()
          return
        }
      }
      close(true)
      return
    }
    const { key } = event
    if (key !== 'ArrowDown' && key !== 'ArrowUp') {
      return
    }
    const items = Array.from(
      floatingRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []
    )
    if (!items.length) {
      return
    }
    event.preventDefault()
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement)
    const nextIndex =
      key === 'ArrowDown'
        ? (currentIndex + 1) % items.length
        : currentIndex <= 0
          ? items.length - 1
          : currentIndex - 1
    items[nextIndex]?.focus()
  }

  const name = model?.name || model?.model || t('modelTestModel')
  const dialog = open ? anchorRef.current?.closest('[role="dialog"]') : null

  return (
    <div className={styles.field}>
      <span className={styles.legend}>{t('modelTestModel')}</span>
      <button
        ref={anchorRef}
        type="button"
        className={styles.trigger}
        aria-label={`${t('modelTestModel')} · ${name}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={disabled || !model}
        onClick={() => {
          setQuery('')
          setExpanded(!open)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setQuery('')
            setExpanded(true)
          }
        }}
      >
        <ProviderIcon providerId={providerId} className={styles.providerIcon} />
        <span className={styles.modelName} title={name}>
          {name}
        </span>
        <IconChevronDownOutline14 />
      </button>
      {dialog
        ? createPortal(
            <div
              ref={floatingRef}
              className={styles.popup}
              style={{
                ...(position ?? { visibility: 'hidden' }),
                width: anchorRef.current?.offsetWidth,
              }}
              onKeyDown={navigate}
            >
              {models.length > 6 ? (
                <div className={styles.searchBar}>
                  <input
                    className={styles.search}
                    type="search"
                    value={query}
                    aria-label={t('composerModelsSearch')}
                    placeholder={t('composerModelsSearch')}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </div>
              ) : null}
              <div
                id={listId}
                className={styles.modelList}
                role="listbox"
                aria-label={t('modelTestModel')}
              >
                {visibleModels.map((item) => {
                  const label = item.name || item.model
                  const selected = item.id === model?.id
                  return (
                    <button
                      key={item.id}
                      className={styles.modelRow}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      tabIndex={-1}
                      onClick={() => {
                        onChange(item.id)
                        close(true)
                      }}
                    >
                      <span className={styles.modelText}>
                        <span className={styles.modelName}>{label}</span>
                        {label !== item.model ? (
                          <span className={styles.modelId}>{item.model}</span>
                        ) : null}
                      </span>
                      {selected ? (
                        <span className={styles.check} aria-hidden="true">
                          <IconCheckOutline16 />
                        </span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
              {visibleModels.length === 0 ? (
                <p className={styles.empty} role="status">
                  {t('providerNoSearchResults')}
                </p>
              ) : null}
            </div>,
            dialog
          )
        : null}
    </div>
  )
}

export const ModelTestDialog = ({
  provider,
  models,
  selectedModelId,
  onClose,
}: {
  provider: ModelProvider
  models: ModelProfile[]
  selectedModelId: string
  onClose: () => void
}) => {
  const t = useTranslate()
  const [modelId, setModelId] = useState(selectedModelId)
  const model = models.find((item) => item.id === modelId) ?? models[0]
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ModelTestResult>()
  const [stopped, setStopped] = useState(false)
  const requestRef = useRef<AbortController | null>(null)
  const connectionReady = Boolean(provider.baseUrl.trim() && normalizeOpenAIApiKey(provider.apiKey))

  useEffect(
    () => () => {
      const request = requestRef.current
      requestRef.current = null
      request?.abort()
    },
    []
  )

  const start = async () => {
    if (!model || requestRef.current || !connectionReady) {
      return
    }
    const request = new AbortController()
    requestRef.current = request
    setBusy(true)
    setStopped(false)
    setResult(undefined)
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      request.abort()
    }, MODEL_TEST_TIMEOUT_MS)

    try {
      const next = await testModelRequest(provider, model, useSettings.getState(), request.signal)
      if (requestRef.current === request && !request.signal.aborted) {
        setResult(next)
      }
    } catch {
      if (requestRef.current === request && !request.signal.aborted) {
        setResult({ kind: 'failed', message: 'modelTestFailed' })
      }
    } finally {
      clearTimeout(timer)
      if (requestRef.current === request) {
        requestRef.current = null
        setBusy(false)
        if (timedOut) {
          setResult({ kind: 'failed', message: 'modelTestTimeout' })
        }
      }
    }
  }

  const stop = () => {
    const request = requestRef.current
    requestRef.current = null
    request?.abort()
    setBusy(false)
    setStopped(true)
  }

  return (
    <Modal
      title={t('providerTestModel')}
      onClose={onClose}
      className={styles.dialog}
      mainClassName={styles.main}
      bottomSheetOnMobile
      footer={
        <div className={styles.actions}>
          <Button variant="outlined" size="m" onClick={busy ? stop : onClose}>
            {t(busy ? 'modelTestStop' : 'close')}
          </Button>
          <Button
            size="m"
            disabled={!model || !connectionReady || busy}
            onClick={() => void start()}
          >
            {t(result || stopped ? 'modelTestAgain' : 'modelTestStart')}
          </Button>
        </div>
      }
    >
      <ModelTestPicker
        models={models}
        model={model}
        providerId={provider.id}
        disabled={busy}
        onChange={(id) => {
          if (id !== model?.id) {
            setModelId(id)
            setResult(undefined)
            setStopped(false)
          }
        }}
      />
      <p className={styles.hint}>
        {t(connectionReady ? 'modelTestHint' : 'providerConnectionRequired')}
      </p>
      <div role="status" aria-live="polite">
        {busy ? <p className={styles.status}>{t('modelTestRunning')}</p> : null}
        {stopped ? <p className={styles.status}>{t('modelTestStopped')}</p> : null}
        {result?.kind === 'passed' ? (
          <div className={styles.result}>
            <p className={styles.status}>
              <IconCheckOutline16 />
              <strong>{t('modelTestPassed')}</strong>
              <span className={styles.hint}>
                {t('modelTestElapsed', { seconds: (result.elapsedMs / 1000).toFixed(1) })}
              </span>
            </p>
            <p className={styles.preview}>{result.preview}</p>
          </div>
        ) : null}
        {result?.kind === 'failed' ? (
          <div className={styles.result}>
            <p className={styles.failure}>{t(result.message)}</p>
            {result.detail || result.status !== undefined ? (
              <details className={styles.details}>
                <summary tabIndex={0}>{t('modelTestDetails')}</summary>
                {result.status !== undefined ? <div>HTTP {result.status}</div> : null}
                {result.detail ? <pre>{result.detail}</pre> : null}
              </details>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  )
}
