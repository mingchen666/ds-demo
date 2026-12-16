import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { useIsMobile } from '../../app/viewport.js'
import { useProviders } from '../../services/providers/store.js'
import { useAnchoredPosition, useDismiss } from '../base/anchored.js'
import {
  IconCheckOutline16,
  IconChevronDownOutline14,
  IconSettingsOutline16,
} from '../base/icons.js'
import { ProviderIcon } from '../base/ProviderIcon.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { formatContextLength } from '../settings/contextLength.js'
import { DEFAULT_CONTEXT_LENGTH } from '../../services/providers/types.js'
import styles from './ModelPicker.module.css'

export const ModelPicker = ({
  className,
  popupClassName,
  side = 'top',
  align = 'start',
  maxHeight = 480,
}: {
  className?: string
  popupClassName?: string
  side?: 'top' | 'bottom'
  align?: 'start' | 'center' | 'end'
  maxHeight?: number
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const providers = useProviders((state) => state.providers)
  const models = useProviders((state) => state.models)
  const ready = useProviders((state) => state.ready)
  const error = useProviders((state) => state.initError)
  const selectedModelId = useProviders((state) => state.selectedModelId)
  const selectModel = useProviders((state) => state.selectModel)
  const initialize = useProviders((state) => state.initialize)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [retrying, setRetrying] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const listId = useId()
  const groups = useMemo(
    () =>
      providers
        .filter((provider) => provider.enabled)
        .map((provider) => ({
          provider,
          models: models.filter((model) => model.providerId === provider.id),
        })),
    [providers, models]
  )
  const current = groups
    .flatMap((group) => group.models)
    .find((model) => model.id === selectedModelId)
  const currentProvider = providers.find((provider) => provider.id === current?.providerId)
  const normalizedQuery = query.trim().toLowerCase()
  const filteredGroups = groups
    .map((group) => ({
      ...group,
      models: group.models.filter((model) =>
        `${group.provider.name} ${model.name} ${model.model}`
          .toLowerCase()
          .includes(normalizedQuery)
      ),
    }))
    .filter((group) => group.models.length)
  const hasModels = groups.some((group) => group.models.length)
  const status: TranslationKey =
    !ready || retrying
      ? 'composerModelsLoading'
      : error
        ? 'composerModelsError'
        : groups.length === 0
          ? 'composerProvidersDisabled'
          : !hasModels
            ? 'composerModelsEmpty'
            : 'composerModelsNoResults'
  const { anchorRef, floatingRef, position } = useAnchoredPosition<
    HTMLButtonElement,
    HTMLDivElement
  >(open, {
    side,
    align,
    maxHeight,
    minSpace: 180,
    measureKey: `${query}:${status}:${models.length}`,
  })
  const close = (restoreFocus = false) => {
    setOpen(false)
    if (restoreFocus) {
      anchorRef.current?.focus({ preventScroll: true })
    }
  }
  useDismiss(open, [anchorRef, floatingRef], () => close(true), { captureEscape: true })
  const positioned = position !== null
  useEffect(() => {
    if (open && positioned && !isMobile) {
      searchRef.current?.focus({ preventScroll: true })
    }
  }, [open, positioned, isMobile])

  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close(true)
      return
    }
    const items = Array.from(
      floatingRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []
    )
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!items.length) {
        return
      }
      const next =
        event.key === 'ArrowDown'
          ? (currentIndex + 1) % items.length
          : currentIndex < 0
            ? items.length - 1
            : (currentIndex - 1 + items.length) % items.length
      items[next]?.focus({ preventScroll: true })
      items[next]?.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Enter' && event.target === searchRef.current && items.length) {
      event.preventDefault()
      items[0]?.click()
    } else if (
      (event.key === 'Home' || event.key === 'End') &&
      event.target !== searchRef.current
    ) {
      event.preventDefault()
      const next = event.key === 'Home' ? items[0] : items.at(-1)
      next?.focus({ preventScroll: true })
      next?.scrollIntoView({ block: 'nearest' })
    }
  }

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className={clsx(styles.trigger, open && styles.triggerOpen, className)}
        aria-label={t('modelSelect')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? `${listId}-popup` : undefined}
        title={current ? `${currentProvider?.name ?? ''} / ${current.name}` : t(status)}
        onClick={() => {
          setQuery('')
          setOpen(!open)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        {currentProvider ? (
          <ProviderIcon providerId={currentProvider.id} />
        ) : (
          <IconSettingsOutline16 />
        )}
        <span>
          {!ready ? t('composerModelsLoading') : (current?.name ?? t('composerModelsChoose'))}
        </span>
        <IconChevronDownOutline14 />
      </button>
      {open
        ? createPortal(
            <div
              id={`${listId}-popup`}
              ref={floatingRef}
              role="dialog"
              aria-label={t('modelSelect')}
              className={clsx(styles.popup, popupClassName)}
              style={position ?? { visibility: 'hidden' }}
              onKeyDown={navigate}
              onBlur={(event) => {
                if (
                  event.relatedTarget &&
                  !event.currentTarget.contains(event.relatedTarget) &&
                  event.relatedTarget !== anchorRef.current
                ) {
                  close()
                }
              }}
            >
              <div className={styles.search}>
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  aria-label={t('composerModelsSearch')}
                  placeholder={t('composerModelsSearch')}
                  aria-controls={listId}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              <div
                id={listId}
                className={styles.list}
                role="listbox"
                aria-label={t('modelSelect')}
                aria-busy={!ready || retrying}
              >
                {ready && !error && !retrying && filteredGroups.length ? (
                  filteredGroups.map(({ provider, models: groupModels }) => (
                    <div key={provider.id} role="group" aria-label={provider.name}>
                      <div className={styles.groupTitle}>
                        <ProviderIcon providerId={provider.id} />
                        {provider.name}
                      </div>
                      {groupModels.map((model) => (
                        <button
                          key={model.id}
                          type="button"
                          role="option"
                          aria-selected={model.id === selectedModelId}
                          className={clsx(
                            styles.option,
                            model.id === selectedModelId && styles.optionSelected
                          )}
                          onClick={() => {
                            selectModel(model.id)
                            close(true)
                          }}
                        >
                          <span className={styles.modelText}>
                            <span className={styles.modelName}>{model.name}</span>
                            <span className={styles.modelId}>{model.model}</span>
                          </span>
                          {!provider.apiKey.trim() || !provider.baseUrl.trim() ? (
                            <span className={styles.pending}>{t('composerModelsNeedsKey')}</span>
                          ) : null}
                          <span className={styles.context}>
                            {formatContextLength(model.contextLength ?? DEFAULT_CONTEXT_LENGTH)}
                          </span>
                          <span className={styles.check}>
                            {model.id === selectedModelId ? <IconCheckOutline16 /> : null}
                          </span>
                        </button>
                      ))}
                    </div>
                  ))
                ) : (
                  <div className={styles.empty} role="status">
                    <span className={styles.emptyTitle}>{t(status)}</span>
                    <span>
                      {t(
                        !ready || retrying
                          ? 'composerModelsLoadingHint'
                          : error
                            ? 'composerModelsErrorHint'
                            : hasModels && normalizedQuery
                              ? 'composerModelsNoResultsHint'
                              : 'composerModelsSetupHint'
                      )}
                    </span>
                    {error && !retrying ? (
                      <button
                        type="button"
                        className={styles.retry}
                        onClick={() => {
                          setRetrying(true)
                          void initialize().finally(() => setRetrying(false))
                        }}
                      >
                        {t('composerModelsRetry')}
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
              <button
                type="button"
                className={styles.manage}
                onClick={() => {
                  close()
                  openSettings('providers')
                }}
              >
                <IconSettingsOutline16 />
                {t('composerConfigureModel')}
              </button>
            </div>,
            document.body
          )
        : null}
    </>
  )
}
