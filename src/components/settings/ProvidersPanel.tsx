import { useEffect, useId, useMemo, useState } from 'react'
import clsx from 'clsx'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { fetchProviderModels, type RemoteModel } from '../../services/providers/models.js'
import { findBuiltinModelPreset } from '../../services/providers/builtinCatalog.js'
import {
  KIMI_MODEL_SUGGESTIONS,
  getOfficialKimiModel,
  isOfficialKimiEndpoint,
} from '../../services/providers/kimiModels.js'
import { useProviders } from '../../services/providers/store.js'
import {
  DEFAULT_CONTEXT_LENGTH,
  DEFAULT_MODEL_MAX_OUTPUT_TOKENS,
  DEFAULT_PROVIDER_ID,
  THINKING_PRESETS,
  resolveProviderBaseUrl,
  type ThinkingPreset,
} from '../../services/providers/types.js'
import { resolveThinkingPreset } from '../../services/providers/thinkingPolicy.js'
import { setDeepSeekSafetyCheck, useSettings } from '../../services/settings.js'
import type {
  ModelCapability,
  ModelProfile,
  ModelProvider,
} from '../../services/providers/types.js'
import { Button } from '../base/Button.js'
import { SettingCell } from './SettingsDialog.js'
import { Select, type SelectOption } from '../base/Select.js'
import {
  IconCheckOutline16,
  IconCloseOutline16,
  IconEditOutline16,
  IconRefreshOutline16,
} from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { ModelTestDialog } from './ModelTestDialog.js'
import { ProviderIcon } from '../base/ProviderIcon.js'
import {
  CONTEXT_LENGTH_PRESETS,
  MAX_OUTPUT_PRESETS,
  formatContextLength,
  parseContextLength,
} from './contextLength.js'
import { closeSettings, useSettingsDialog } from './settingsDialogState.js'
import { openHelp } from '../help/helpCenterState.js'
import styles from './Settings.module.css'

const capabilityLabels = {
  thinking: 'providerCapability_thinking',
  vision: 'providerCapability_vision',
} satisfies Partial<Record<ModelCapability, TranslationKey>>

const SILICONFLOW_API_KEY_URL = 'https://cloud.siliconflow.cn/i/xn7bXYZc'

const createModelForm = () => ({
  name: '',
  model: '',
  contextLength: '',
  maxOutputTokens: '',
  capabilities: [] as ModelCapability[],
  thinkingPresetOverride: undefined as ThinkingPreset | undefined,
})

export const ProvidersPanel = () => {
  const t = useTranslate()
  const providers = useProviders((state) => state.providers)
  const models = useProviders((state) => state.models)
  const selectedModelId = useProviders((state) => state.selectedModelId)
  const selectModel = useProviders((state) => state.selectModel)
  const toggleProvider = useProviders((state) => state.toggleProvider)
  const [activeProviderId, setActiveProviderId] = useState(
    () =>
      useSettingsDialog.getState().providerId ??
      models.find((model) => model.id === selectedModelId)?.providerId ??
      providers[0]?.id ??
      ''
  )
  const activeProvider =
    providers.find((provider) => provider.id === activeProviderId) ?? providers[0]

  const modelsByProvider = useMemo(() => {
    const groups = new Map<string, ModelProfile[]>()
    for (const model of models) {
      const group = groups.get(model.providerId) ?? []
      group.push(model)
      groups.set(model.providerId, group)
    }
    return groups
  }, [models])

  if (!activeProvider) {
    return null
  }

  return (
    <div className={styles.providerTabs}>
      <div
        role="tablist"
        aria-label={t('settingDialogAsideProvidersOptionLabel')}
        className={styles.providerTabsList}
      >
        {providers.map((provider) => (
          <div
            key={provider.id}
            className={clsx(
              styles.providerTabRow,
              provider.id === activeProvider.id && styles.providerTabActive
            )}
          >
            <button
              type="button"
              role="tab"
              aria-selected={provider.id === activeProvider.id}
              className={styles.providerTab}
              onClick={() => setActiveProviderId(provider.id)}
            >
              <ProviderIcon providerId={provider.id} />
              <span title={provider.name}>{provider.name}</span>
            </button>
            <button
              type="button"
              className={clsx(styles.switchButton, provider.enabled && styles.switchButtonOn)}
              aria-pressed={provider.enabled}
              aria-label={`${provider.name} ${t('enabled')}`}
              onClick={() => toggleProvider(provider.id)}
            >
              <span className={styles.switchKnob} />
            </button>
          </div>
        ))}
      </div>
      <ProviderDetails
        key={activeProvider.id}
        provider={activeProvider}
        models={modelsByProvider.get(activeProvider.id) ?? []}
        selectedModelId={selectedModelId}
        onSelectModel={selectModel}
      />
    </div>
  )
}

const ProviderDetails = ({
  provider,
  models,
  selectedModelId,
  onSelectModel,
}: {
  provider: ModelProvider
  models: ModelProfile[]
  selectedModelId: string
  onSelectModel: (modelId: string) => void
}) => {
  const t = useTranslate()
  const updateProvider = useProviders((state) => state.updateProvider)
  const addModel = useProviders((state) => state.addModel)
  const updateModel = useProviders((state) => state.updateModel)
  const removeModel = useProviders((state) => state.removeModel)
  const importModels = useProviders((state) => state.importModels)
  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [modelDialogOpen, setModelDialogOpen] = useState(false)
  const [modelTestOpen, setModelTestOpen] = useState(false)
  const [savingModel, setSavingModel] = useState(false)
  const [modelError, setModelError] = useState<string | null>(null)
  const [editingModelId, setEditingModelId] = useState<string | null>(null)
  const [deletingModel, setDeletingModel] = useState<ModelProfile | null>(null)
  const [remoteModels, setRemoteModels] = useState<RemoteModel[] | null>(null)
  const [remoteModelQuery, setRemoteModelQuery] = useState('')
  const [selectedRemoteModels, setSelectedRemoteModels] = useState<Set<string>>(new Set())
  const [form, setForm] = useState({
    apiKey: provider.apiKey,
    baseUrl: resolveProviderBaseUrl(provider),
    thinkingPreset: provider.thinkingPreset,
  })
  const safetyCheck = useSettings((state) => state.deepSeekSafetyCheck)
  const setSafetyCheck = (value: boolean) => setDeepSeekSafetyCheck(value)
  const [modelForm, setModelForm] = useState(createModelForm)
  const contextLengthId = useId()
  const modelSuggestionsId = useId()
  const officialKimi = provider.protocol === 'openai-chat' && isOfficialKimiEndpoint(form.baseUrl)
  const kimiModel = officialKimi ? getOfficialKimiModel(form.baseUrl, modelForm.model) : undefined
  const builtinModel = findBuiltinModelPreset(provider.id, modelForm.model.trim())
  const defaultContextLength =
    builtinModel?.contextLength ?? kimiModel?.contextLength ?? DEFAULT_CONTEXT_LENGTH
  const contextLength = modelForm.contextLength.trim()
    ? parseContextLength(modelForm.contextLength)
    : defaultContextLength
  const contextLengthValid = contextLength !== null
  const maxOutputTokensId = useId()
  const maxOutputTokens = modelForm.maxOutputTokens.trim()
    ? parseContextLength(modelForm.maxOutputTokens)
    : (builtinModel?.maxOutputTokens ?? DEFAULT_MODEL_MAX_OUTPUT_TOKENS)
  const maxOutputTokensValid = maxOutputTokens !== null

  const updateForm = (patch: Partial<typeof form>) => {
    const next = { ...form, ...patch }
    setForm(next)
    void updateProvider({ ...provider, ...next })
  }

  const fetchModels = async () => {
    setImporting(true)
    setImportError(null)
    try {
      const remote = await fetchProviderModels(form.baseUrl, form.apiKey)
      const existing = new Set(models.map((model) => model.model))
      if (remote.length === 0 || remote.every((model) => existing.has(model.id))) {
        setImportError(t('providerModelsUpToDate'))
        return
      }
      setRemoteModels(
        officialKimi
          ? remote.map((model) => ({
              ...model,
              contextLength:
                getOfficialKimiModel(form.baseUrl, model.id)?.contextLength ?? model.contextLength,
            }))
          : remote
      )
      setRemoteModelQuery('')
      setSelectedRemoteModels(new Set())
    } catch (error) {
      setImportError(error instanceof Error ? error.message : String(error))
    } finally {
      setImporting(false)
    }
  }

  const importSelectedModels = async () => {
    if (!remoteModels || selectedRemoteModels.size === 0) {
      return
    }
    setImporting(true)
    try {
      await importModels(
        provider.id,
        remoteModels.filter((model) => selectedRemoteModels.has(model.id))
      )
      setRemoteModels(null)
      setRemoteModelQuery('')
      setSelectedRemoteModels(new Set())
      setImportError(null)
    } catch (error) {
      setImportError(error instanceof Error ? error.message : String(error))
    } finally {
      setImporting(false)
    }
  }

  const toggleRemoteModel = (modelId: string) => {
    setSelectedRemoteModels((current) => {
      const next = new Set(current)
      if (next.has(modelId)) {
        next.delete(modelId)
      } else {
        next.add(modelId)
      }
      return next
    })
  }

  const submitModel = async () => {
    const model = modelForm.model.trim()
    if (!model || contextLength === null || maxOutputTokens === null || savingModel) {
      return
    }
    setSavingModel(true)
    setModelError(null)
    try {
      if (editingModelId) {
        const existing = models.find((item) => item.id === editingModelId)
        if (!existing) {
          return
        }
        await updateModel({
          ...existing,
          name: modelForm.name.trim() || builtinModel?.name || kimiModel?.name || model,
          model,
          contextLength,
          maxOutputTokens,
          capabilities:
            modelForm.capabilities.length > 0
              ? modelForm.capabilities
              : (builtinModel?.capabilities ?? existing.capabilities),
          thinkingPresetOverride: modelForm.thinkingPresetOverride,
        })
      } else {
        await addModel({
          providerId: provider.id,
          name: modelForm.name.trim() || builtinModel?.name || kimiModel?.name || model,
          model,
          enabled: true,
          capabilities:
            modelForm.capabilities.length > 0
              ? modelForm.capabilities
              : (builtinModel?.capabilities ?? []),
          thinkingPresetOverride:
            modelForm.thinkingPresetOverride ?? builtinModel?.thinkingPresetOverride,
          contextLength,
          maxOutputTokens,
        })
      }
      setModelDialogOpen(false)
    } catch (error) {
      setModelError(error instanceof Error ? error.message : String(error))
    } finally {
      setSavingModel(false)
    }
  }

  const openAddModel = () => {
    setModelForm(createModelForm())
    setEditingModelId(null)
    setModelError(null)
    setModelDialogOpen(true)
  }

  const openEditModel = (model: ModelProfile) => {
    setEditingModelId(model.id)
    setModelError(null)
    setModelForm({
      name: model.name,
      model: model.model,
      contextLength: model.contextLength === undefined ? '' : String(model.contextLength),
      maxOutputTokens: model.maxOutputTokens === undefined ? '' : String(model.maxOutputTokens),
      thinkingPresetOverride: model.thinkingPresetOverride,
      capabilities: model.capabilities.filter(
        (capability) =>
          capability !== 'speech' && capability !== 'tool-calling' && capability !== 'web-search'
      ),
    })
    setModelDialogOpen(true)
  }

  // 从其他面板跳转过来时，直接打开指定模型的编辑弹窗。
  useEffect(() => {
    const modelId = useSettingsDialog.getState().modelId
    if (!modelId) {
      return
    }
    useSettingsDialog.setState({ modelId: undefined })
    const target = models.find((model) => model.id === modelId)
    if (target) {
      openEditModel(target)
    }
  }, [models])

  const toggleCapability = (capability: ModelCapability) => {
    setModelForm((current) => {
      const capabilities = current.capabilities.includes(capability)
        ? current.capabilities.filter((item) => item !== capability)
        : [...current.capabilities, capability]
      return {
        ...current,
        capabilities,
      }
    })
  }

  return (
    <section role="tabpanel" className={styles.providerPanel}>
      <header className={styles.providerHeader}>
        <ProviderIcon providerId={provider.id} className={styles.providerPanelIcon} />
        <div className={styles.providerText}>
          <div className={styles.providerName}>{provider.name}</div>
          <div className={styles.providerMeta}>{provider.protocol}</div>
        </div>
      </header>

      <div className={styles.providerFormTitle}>{t('providerConnectionTitle')}</div>
      {provider.protocol === 'deepseek-anthropic' ? (
        <SettingCell
          label={t('providerSafetyCheck')}
          description={t('providerSafetyCheckDescription')}
          status={null}
          className={styles.providerSafetyCell}
          action={
            <button
              type="button"
              role="switch"
              aria-checked={safetyCheck}
              aria-label={t('providerSafetyCheck')}
              className={clsx(styles.switchButton, safetyCheck && styles.switchButtonOn)}
              onClick={() => setSafetyCheck(!safetyCheck)}
            >
              <span className={styles.switchKnob} />
            </button>
          }
        />
      ) : null}
      <div className={styles.providerForm}>
        <label>
          <span className={styles.fieldLabel}>
            <span>{t('apiKey')}</span>
            {provider.id === DEFAULT_PROVIDER_ID ? (
              <button
                type="button"
                className={styles.inlineLink}
                onClick={() => {
                  closeSettings()
                  openHelp('api-key')
                }}
              >
                {t('providerGetApiKey')}
              </button>
            ) : provider.id === 'siliconflow' ? (
              <a
                className={styles.inlineLink}
                href={SILICONFLOW_API_KEY_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('providerGetApiKey')}
              </a>
            ) : null}
          </span>
          <input
            className={styles.providerInput}
            type="password"
            autoComplete="off"
            placeholder={t('apiKeyPlaceholder')}
            value={form.apiKey}
            onChange={(event) => updateForm({ apiKey: event.target.value })}
          />
        </label>
        {provider.id !== DEFAULT_PROVIDER_ID ? (
          <label>
            {t('providerBaseUrl')}
            <input
              className={styles.providerInput}
              value={form.baseUrl}
              placeholder={provider.id === 'custom-provider' ? 'https://example.com/v1' : undefined}
              onChange={(event) => updateForm({ baseUrl: event.target.value })}
            />
          </label>
        ) : null}
        {provider.protocol === 'openai-chat' ? (
          <details className={styles.webSearchAdvanced}>
            <summary>{t('providerAdvancedSettings')}</summary>
            <div className={styles.webSearchAdvancedFields}>
              <label>
                {t('providerThinkingPreset')}
                <Select<ThinkingPreset | ''>
                  className={styles.providerThinkingSelect}
                  ariaLabel={t('providerThinkingPreset')}
                  value={form.thinkingPreset ?? ''}
                  options={
                    [
                      {
                        value: '',
                        label: t('providerThinkingDefault', {
                          preset: t(
                            `thinkingPreset_${resolveThinkingPreset({ ...provider, thinkingPreset: undefined })}`
                          ),
                        }),
                      },
                      ...THINKING_PRESETS.map((preset) => ({
                        value: preset,
                        label: t(`thinkingPreset_${preset}`),
                      })),
                    ] as SelectOption<ThinkingPreset | ''>[]
                  }
                  onChange={(value) => updateForm({ thinkingPreset: value || undefined })}
                />
                {officialKimi ? (
                  <span className={styles.modelFormHint}>{t('providerKimiAutomaticHint')}</span>
                ) : null}
              </label>
            </div>
          </details>
        ) : null}
      </div>
      {importError ? <div className={styles.error}>{importError}</div> : null}

      <div className={styles.providerModelsHeader}>
        <span className={styles.providerModelsTitle}>{t('providerModelsTitle')}</span>
        <div className={styles.providerModelActions}>
          {models.length > 0 ? (
            <Button
              variant="outlined"
              size="s"
              className={styles.providerActionButton}
              onClick={() => setModelTestOpen(true)}
            >
              {t('providerTestModel')}
            </Button>
          ) : null}
          <Button
            variant="outlined"
            size="s"
            className={styles.providerActionButton}
            disabled={importing}
            onClick={() => void fetchModels()}
          >
            <IconRefreshOutline16 />
            {importing ? t('providerLoadingModels') : t('providerFetchModels')}
          </Button>
          <Button
            variant="outlined"
            size="s"
            className={styles.providerActionButton}
            onClick={openAddModel}
          >
            {t('providerAddModel')}
          </Button>
        </div>
      </div>
      <div className={styles.providerModels}>
        {models.map((model) => (
          <div
            key={model.id}
            className={clsx(
              styles.providerModel,
              model.id === selectedModelId && styles.providerModelSelected
            )}
          >
            <button
              type="button"
              className={styles.providerModelSelect}
              aria-pressed={model.id === selectedModelId}
              disabled={!provider.enabled}
              onClick={() => onSelectModel(model.id)}
            >
              <span className={styles.providerModelContent}>
                <span className={styles.providerModelName} title={model.name}>
                  {model.name}
                </span>
                <span className={styles.providerModelId} title={model.model}>
                  {model.model}
                </span>
              </span>
              <span className={styles.providerModelTag}>
                {formatContextLength(model.contextLength ?? DEFAULT_CONTEXT_LENGTH)}
              </span>
            </button>
            <IconButton
              className={styles.providerModelEdit}
              tone="primary"
              icon={<IconEditOutline16 />}
              tooltip={t('providerEditModel')}
              onClick={() => openEditModel(model)}
            />
            <IconButton
              className={styles.providerModelDelete}
              tone="primary"
              icon={<IconCloseOutline16 />}
              tooltip={t('delete')}
              onClick={() => setDeletingModel(model)}
            />
          </div>
        ))}
      </div>

      {modelTestOpen ? (
        <ModelTestDialog
          provider={{ ...provider, ...form }}
          models={models}
          selectedModelId={selectedModelId}
          onClose={() => setModelTestOpen(false)}
        />
      ) : null}

      {deletingModel ? (
        <Modal
          title={t('providerDeleteModelTitle')}
          className={styles.modelDeleteDialog}
          onClose={() => setDeletingModel(null)}
          footer={
            <div className={styles.modelDialogActions}>
              <Button variant="outlined" size="s" autoFocus onClick={() => setDeletingModel(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                size="s"
                onClick={() => {
                  const model = deletingModel
                  setDeletingModel(null)
                  void removeModel(model.id)
                }}
              >
                {t('delete')}
              </Button>
            </div>
          }
        >
          {t('providerDeleteModelDescription')}
        </Modal>
      ) : null}

      {remoteModels ? (
        <Modal
          title={t('providerSelectModelsTitle')}
          closable
          className={styles.remoteModelsDialog}
          onClose={() => {
            setRemoteModels(null)
            setRemoteModelQuery('')
          }}
          footer={
            <div className={styles.modelDialogActions}>
              <Button
                variant="outlined"
                size="s"
                onClick={() => {
                  setRemoteModels(null)
                  setRemoteModelQuery('')
                }}
              >
                {t('cancel')}
              </Button>
              <Button
                size="s"
                disabled={selectedRemoteModels.size === 0 || importing}
                onClick={() => void importSelectedModels()}
              >
                {t('providerAddSelectedModels', { count: selectedRemoteModels.size })}
              </Button>
            </div>
          }
        >
          <div className={styles.remoteModelsSearch}>
            <input
              className={styles.providerInput}
              type="search"
              autoFocus
              value={remoteModelQuery}
              placeholder={t('providerSearchModels')}
              onChange={(event) => setRemoteModelQuery(event.target.value)}
            />
          </div>
          <div className={styles.remoteModelsList}>
            {remoteModels
              .filter((model) =>
                model.id.toLowerCase().includes(remoteModelQuery.trim().toLowerCase())
              )
              .map((model) => {
                const added = models.some((item) => item.model === model.id)
                const selected = selectedRemoteModels.has(model.id)
                return (
                  <button
                    key={model.id}
                    type="button"
                    role="checkbox"
                    aria-checked={selected}
                    disabled={added}
                    className={clsx(
                      styles.remoteModelOption,
                      selected && styles.remoteModelOptionSelected
                    )}
                    onClick={() => toggleRemoteModel(model.id)}
                  >
                    <span className={styles.remoteModelCheck}>
                      {selected ? <IconCheckOutline16 /> : null}
                    </span>
                    <span className={styles.remoteModelInfo}>
                      <span className={styles.remoteModelId}>{model.id}</span>
                    </span>
                    {model.contextLength ? (
                      <span className={styles.providerModelTag}>
                        {formatContextLength(model.contextLength)}
                      </span>
                    ) : null}
                    {added ? (
                      <span className={styles.remoteModelAdded}>
                        {t('providerModelsAlreadyAdded')}
                      </span>
                    ) : null}
                  </button>
                )
              })}
            {remoteModels.every(
              (model) => !model.id.toLowerCase().includes(remoteModelQuery.trim().toLowerCase())
            ) ? (
              <div className={styles.remoteModelEmpty}>{t('providerNoSearchResults')}</div>
            ) : null}
          </div>
        </Modal>
      ) : null}

      {modelDialogOpen ? (
        <Modal
          title={editingModelId ? t('providerEditModel') : t('providerAddModel')}
          closable
          className={styles.modelDialog}
          mainClassName={styles.modelDialogMain}
          onClose={() => {
            if (!savingModel) {
              setModelDialogOpen(false)
            }
          }}
          footer={
            <div className={styles.modelDialogActions}>
              <Button
                variant="outlined"
                size="s"
                disabled={savingModel}
                onClick={() => setModelDialogOpen(false)}
              >
                {t('cancel')}
              </Button>
              <Button
                size="s"
                disabled={!modelForm.model.trim() || !contextLengthValid || savingModel}
                onClick={() => void submitModel()}
              >
                {t('confirm')}
              </Button>
            </div>
          }
        >
          <div className={styles.modelDialogForm} aria-busy={savingModel}>
            <label className={styles.modelFormField}>
              {t('providerModelId')}
              <input
                className={styles.providerInput}
                autoFocus
                autoComplete="off"
                list={officialKimi && !editingModelId ? modelSuggestionsId : undefined}
                value={modelForm.model}
                placeholder={t('providerAddModelPlaceholder')}
                onChange={(event) => setModelForm({ ...modelForm, model: event.target.value })}
              />
            </label>
            {officialKimi && !editingModelId ? (
              <datalist id={modelSuggestionsId}>
                {KIMI_MODEL_SUGGESTIONS.filter(
                  ({ id }) => !models.some((model) => model.model === id)
                ).map(({ id, name }) => (
                  <option key={id} value={id} label={name} />
                ))}
              </datalist>
            ) : null}
            <label className={styles.modelFormField}>
              {t('providerDisplayName')}
              <input
                className={styles.providerInput}
                value={modelForm.name}
                placeholder={kimiModel?.name || modelForm.model.trim() || undefined}
                onChange={(event) => setModelForm({ ...modelForm, name: event.target.value })}
              />
            </label>
            <div className={styles.modelFormField}>
              <div className={styles.contextLengthHeader}>
                <label htmlFor={contextLengthId}>{t('providerContextLength')}</label>
                <div
                  className={styles.contextLengthPresets}
                  role="group"
                  aria-label={t('providerContextLengthPresets')}
                >
                  {CONTEXT_LENGTH_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={styles.contextLengthPreset}
                      aria-pressed={contextLength === parseContextLength(preset)}
                      disabled={savingModel}
                      onClick={() => setModelForm({ ...modelForm, contextLength: preset })}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id={contextLengthId}
                className={styles.providerInput}
                value={modelForm.contextLength}
                inputMode="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder={formatContextLength(defaultContextLength)}
                aria-invalid={!contextLengthValid || undefined}
                aria-describedby={`${contextLengthId}-hint${contextLengthValid ? '' : ` ${contextLengthId}-error`}`}
                onChange={(event) =>
                  setModelForm({ ...modelForm, contextLength: event.target.value })
                }
              />
              <span id={`${contextLengthId}-hint`} className={styles.modelFormHint}>
                {contextLength !== null ? `${contextLength.toLocaleString()} tokens · ` : ''}
                {kimiModel
                  ? t('providerKimiContextHint', {
                      length: formatContextLength(kimiModel.contextLength),
                    })
                  : t('providerContextLengthHint')}
              </span>
              {!contextLengthValid ? (
                <span id={`${contextLengthId}-error`} role="alert" className={styles.error}>
                  {t('providerContextLengthError')}
                </span>
              ) : null}
            </div>
            <div className={styles.modelFormField}>
              <div className={styles.contextLengthHeader}>
                <label htmlFor={maxOutputTokensId}>{t('providerMaxOutputTokens')}</label>
                <div
                  className={styles.contextLengthPresets}
                  role="group"
                  aria-label={t('providerMaxOutputTokensPresets')}
                >
                  {MAX_OUTPUT_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={styles.contextLengthPreset}
                      aria-pressed={maxOutputTokens === parseContextLength(preset)}
                      disabled={savingModel}
                      onClick={() => setModelForm({ ...modelForm, maxOutputTokens: preset })}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id={maxOutputTokensId}
                className={styles.providerInput}
                value={modelForm.maxOutputTokens}
                inputMode="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder={formatContextLength(
                  builtinModel?.maxOutputTokens ?? DEFAULT_MODEL_MAX_OUTPUT_TOKENS
                )}
                aria-invalid={!maxOutputTokensValid || undefined}
                aria-describedby={`${maxOutputTokensId}-hint${maxOutputTokensValid ? '' : ` ${maxOutputTokensId}-error`}`}
                onChange={(event) =>
                  setModelForm({ ...modelForm, maxOutputTokens: event.target.value })
                }
              />
              <span id={`${maxOutputTokensId}-hint`} className={styles.modelFormHint}>
                {maxOutputTokens !== null ? `${maxOutputTokens.toLocaleString()} tokens · ` : ''}
                {t('providerMaxOutputTokensHint')}
              </span>
              {!maxOutputTokensValid ? (
                <span id={`${maxOutputTokensId}-error`} role="alert" className={styles.error}>
                  {t('providerContextLengthError')}
                </span>
              ) : null}
            </div>
            <div className={styles.modelCapabilityList}>
              <div className={styles.providerFormTitle}>{t('providerModelCapabilities')}</div>
              {(['thinking', 'vision'] as const).map((capability) =>
                capability === 'vision' &&
                provider.protocol !== 'deepseek-anthropic' &&
                provider.protocol !== 'openai-chat' ? null : (
                  <label key={capability} className={styles.modelCapabilityOption}>
                    <input
                      className={styles.settingsCheckbox}
                      type="checkbox"
                      checked={
                        Boolean(kimiModel?.capabilities.includes(capability)) ||
                        modelForm.capabilities.includes(capability)
                      }
                      disabled={kimiModel?.capabilities.includes(capability)}
                      onChange={() => toggleCapability(capability)}
                    />
                    <span>{t(capabilityLabels[capability])}</span>
                  </label>
                )
              )}
            </div>
            {kimiModel ? (
              <div className={styles.modelFormField}>
                <span className={styles.providerFormTitle}>{t('providerThinkingPreset')}</span>
                <span className={styles.modelFormHint}>
                  {t('providerKimiAutomaticPreset', {
                    preset: t(`thinkingPreset_${kimiModel.thinkingPreset}`),
                  })}
                </span>
              </div>
            ) : provider.protocol === 'openai-chat' &&
              modelForm.capabilities.includes('thinking') ? (
              <details className={styles.webSearchAdvanced}>
                <summary>{t('providerAdvancedSettings')}</summary>
                <label className={clsx(styles.webSearchAdvancedFields, styles.modelFormField)}>
                  {t('providerModelThinkingOverride')}
                  <Select<ThinkingPreset | ''>
                    className={styles.providerThinkingSelect}
                    ariaLabel={t('providerModelThinkingOverride')}
                    value={modelForm.thinkingPresetOverride ?? ''}
                    options={
                      [
                        {
                          value: '',
                          label: t('providerThinkingInherit', {
                            preset: t(`thinkingPreset_${resolveThinkingPreset(provider)}`),
                          }),
                        },
                        ...THINKING_PRESETS.map((preset) => ({
                          value: preset,
                          label: t(`thinkingPreset_${preset}`),
                        })),
                      ] as SelectOption<ThinkingPreset | ''>[]
                    }
                    onChange={(value) =>
                      setModelForm({
                        ...modelForm,
                        thinkingPresetOverride: value || undefined,
                      })
                    }
                  />
                  <span className={styles.modelFormHint}>
                    {t('providerModelThinkingOverrideHint')}
                  </span>
                </label>
              </details>
            ) : null}
            {modelError ? (
              <div role="alert" className={styles.error}>
                {modelError}
              </div>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </section>
  )
}
