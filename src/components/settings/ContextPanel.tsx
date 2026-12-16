import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { estimateTextTokens } from '../../services/chat/context.js'
import {
  contextSourceText,
  contextSourceTextForSummary,
} from '../../services/chat/contextFingerprint.js'
import { resolveContextLength } from '../../services/chat/contextPolicy.js'
import { getConversationStats } from '../../services/chat/conversationStats.js'
import { getContextRounds } from '../../services/chat/reply.js'
import {
  setSessionContextLengthBudget,
  summarizeSession,
  useChatStore,
} from '../../services/chat/store.js'
import type { ContextSummaryRecord } from '../../services/chat/types.js'
import { getSummaryStatus, isContextSummaryActive } from '../../services/chat/contextSummaries.js'
import { canCompressManually, getManualRetainedRounds } from '../../services/chat/contextPolicy.js'
import { DEFAULT_CONTEXT_LENGTH } from '../../services/providers/types.js'
import { useProviders } from '../../services/providers/store.js'
import { openSettings } from './settingsDialogState.js'
import {
  setContextCompressionThresholdPercent,
  setRecentContextWindowPercent,
  setGlobalSystemPrompt,
  useSettings,
} from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import {
  SESSION_CONTEXT_BUDGET_PRESETS,
  formatContextLength,
  parseContextLength,
} from './contextLength.js'
import styles from './ContextPanel.module.css'

export const ContextPanel = () => {
  const t = useTranslate()
  const activeId = useChatStore((state) => state.activeId)
  const activeTitle = useChatStore(
    (state) => state.sessions.find((session) => session.id === state.activeId)?.title ?? ''
  )
  const activeSession = useChatStore((state) =>
    state.activeId ? state.sessionCache[state.activeId] : undefined
  )
  const importing = useChatStore((state) => state.importingHistory)
  const usage = useChatStore((state) =>
    state.activeId ? state.contextUsage[state.activeId] : undefined
  )
  const streaming = useChatStore((state) =>
    state.activeId ? Boolean(state.streaming[state.activeId]) : false
  )
  const globalSystemPrompt = useSettings((state) => state.globalSystemPrompt)
  const compressionThreshold = useSettings((state) => state.contextCompressionThresholdPercent)
  const recentWindow = useSettings((state) => state.recentContextWindowPercent)
  const modelProfile = useProviders((state) =>
    state.models.find((model) => model.id === state.selectedModelId)
  )
  const modelContextLength = modelProfile?.contextLength ?? DEFAULT_CONTEXT_LENGTH
  const sessionBudget = activeSession?.contextLengthBudget
  const effectiveContextLength = resolveContextLength(modelContextLength, sessionBudget)
  const budgetOptions = useMemo(() => {
    const options: { value: string; label: string; disabled?: boolean }[] = [
      {
        value: 'follow',
        label: t('contextSessionBudgetFollowOption', {
          value: formatContextLength(modelContextLength),
        }),
      },
    ]
    for (const preset of SESSION_CONTEXT_BUDGET_PRESETS) {
      const value = parseContextLength(preset)
      if (value !== null) {
        const exceeds = value > modelContextLength
        options.push({
          value: String(value),
          label: exceeds ? `${preset}（${t('contextSessionBudgetExceeds')}）` : preset,
          disabled: exceeds,
        })
      }
    }
    if (sessionBudget !== undefined) {
      const current = String(sessionBudget)
      if (!options.some((option) => option.value === current)) {
        options.push({
          value: current,
          label: `${formatContextLength(sessionBudget)}（${t('contextSessionBudgetExceeds')}）`,
        })
      }
    }
    return options
  }, [modelContextLength, sessionBudget, t])
  const budgetValue = sessionBudget === undefined ? 'follow' : String(sessionBudget)
  const atModelLimit = effectiveContextLength >= modelContextLength
  const [summary, setSummary] = useState<ContextSummaryRecord>()
  const [summaryActive, setSummaryActive] = useState(false)
  const [notice, setNotice] = useState<string>()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const conversationStats = useMemo(() => {
    const messages = activeSession ? getVisibleMessages(activeSession) : []
    return messages.length > 0 ? getConversationStats(messages) : undefined
  }, [activeSession])
  const branchMessageIds = useMemo(
    () =>
      activeSession
        ? getContextRounds(getVisibleMessages(activeSession))
            .flat()
            .map((message) => message.id)
        : [],
    [activeSession]
  )

  useEffect(() => {
    setNotice(undefined)
  }, [activeId, branchMessageIds.length])

  useEffect(() => {
    let current = true
    const refresh = async () => {
      if (!activeId) {
        setSummary(undefined)
        setSummaryActive(false)
        return
      }
      try {
        const status = await getSummaryStatus(
          activeId,
          branchMessageIds.length > 0 ? branchMessageIds : undefined
        )
        if (current) {
          setSummary(status)
          setSummaryActive(isContextSummaryActive(activeId))
        }
      } catch {
        if (current) {
          setSummary(undefined)
          setSummaryActive(false)
        }
      }
    }
    void refresh()
    const interval = window.setInterval(() => void refresh(), 1500)
    return () => {
      current = false
      window.clearInterval(interval)
    }
  }, [activeId, branchMessageIds])

  const requestSummary = () => {
    if (!activeId) {
      return
    }
    const result = summarizeSession(activeId, true)
    setSummaryActive(isContextSummaryActive(activeId))
    setNotice(
      result === 'started'
        ? t('contextSummaryStarted')
        : result === 'busy'
          ? t('contextSummaryBusyNotice')
          : result === 'no-provider'
            ? t('contextSummaryNoModel')
            : result === 'too-short'
              ? t('contextSummaryTooShort')
              : t('contextNoActiveSession')
    )
  }

  const chooseContextBudget = (budget: number | null) => {
    if (!activeId) {
      return
    }
    setSessionContextLengthBudget(activeId, budget)
  }
  const changeContextBudget = (value: string) => {
    if (value === 'follow') {
      chooseContextBudget(null)
      return
    }
    const budget = Number(value)
    if (Number.isSafeInteger(budget) && budget > 0) {
      chooseContextBudget(budget)
    }
  }
  const manualPreview = useMemo(() => {
    if (!activeSession) {
      return undefined
    }
    const rounds = getContextRounds(getVisibleMessages(activeSession))
    const roundTokens = rounds.map((round) =>
      estimateTextTokens(round.map(contextSourceTextForSummary).join('\n'))
    )
    const retained = getManualRetainedRounds(roundTokens, effectiveContextLength)
    const compressible = rounds.length > retained
    const sourceTokens = compressible
      ? estimateTextTokens(
          rounds.slice(0, -retained).flat().map(contextSourceTextForSummary).join('\n')
        )
      : 0
    return {
      compressible,
      compress: Math.max(0, rounds.length - retained),
      keep: retained,
      sourceTokens,
    }
  }, [activeSession, effectiveContextLength])
  const openCompressConfirm = () => {
    if (!manualPreview?.compressible || !canCompressManually(manualPreview.sourceTokens)) {
      setNotice(t('contextSummaryTooShort'))
      return
    }
    setConfirmOpen(true)
  }

  const summaryBusy =
    summaryActive || summary?.status === 'pending' || summary?.status === 'running'
  const savings = useMemo(() => {
    if (!summary?.content || !activeSession) {
      return undefined
    }
    const rounds = getContextRounds(getVisibleMessages(activeSession))
    const coveredRounds = summary.sourceMessageIds.length / 2
    if (!Number.isInteger(coveredRounds) || coveredRounds <= 0 || coveredRounds > rounds.length) {
      return undefined
    }
    const before = estimateTextTokens(
      rounds.slice(0, coveredRounds).flat().map(contextSourceText).join('\n')
    )
    const after = estimateTextTokens(summary.content)
    return before > after ? { before, after } : undefined
  }, [summary, activeSession])
  const summaryStatusText = summaryBusy
    ? t('contextSummaryRunning')
    : summary?.status === 'failed'
      ? t('contextSummaryFailed')
      : summary?.status === 'complete'
        ? [
            t('contextSummaryReady', { date: new Date(summary.updatedAt).toLocaleString() }),
            savings
              ? t('contextSummarySavings', {
                  before: formatTokens(savings.before),
                  after: formatTokens(savings.after),
                })
              : null,
          ]
            .filter(Boolean)
            .join(' · ')
        : null

  return (
    <div className={styles.panel}>
      <label className={styles.promptField}>
        <span className={styles.label}>{t('contextGlobalSystemPrompt')}</span>
        <textarea
          value={globalSystemPrompt}
          onChange={(event) => setGlobalSystemPrompt(event.target.value)}
          placeholder={t('contextGlobalSystemPromptPlaceholder')}
        />
      </label>

      <div className={styles.section}>
        <div className={styles.budgetRow}>
          <div className={styles.budgetInfo}>
            <strong>{t('contextSessionBudget')}</strong>
            <small>{t('contextSessionBudgetDescription')}</small>
            <span className={styles.budgetEffective}>
              {t('contextSessionBudgetEffective', {
                value: formatContextLength(effectiveContextLength),
                cap: formatContextLength(modelContextLength),
              })}
              {atModelLimit && modelProfile ? (
                <>
                  {' · '}
                  <button
                    type="button"
                    className={styles.budgetLink}
                    onClick={() =>
                      openSettings('providers', modelProfile.providerId, modelProfile.id)
                    }
                  >
                    {t('contextSessionBudgetModelLink')}
                  </button>
                </>
              ) : null}
            </span>
          </div>
          <Select
            className={styles.budgetSelect}
            ariaLabel={t('contextSessionBudget')}
            value={budgetValue}
            options={budgetOptions}
            disabled={!activeId}
            maxHeight={440}
            onChange={changeContextBudget}
          />
        </div>
        <div className={styles.rangeRow}>
          <div className={styles.rangeHeader}>
            <span>
              <strong>{t('contextCompressionThreshold')}</strong>
              <small>{t('contextCompressionThresholdDescription')}</small>
            </span>
            <output>{t('contextPercentValue', { value: compressionThreshold })}</output>
          </div>
          <input
            type="range"
            min="50"
            max="95"
            step="5"
            value={compressionThreshold}
            aria-label={t('contextCompressionThreshold')}
            onChange={(event) => setContextCompressionThresholdPercent(Number(event.target.value))}
          />
        </div>
        <div className={styles.rangeRow}>
          <div className={styles.rangeHeader}>
            <span>
              <strong>{t('contextRecentWindow')}</strong>
              <small>{t('contextRecentWindowDescription')}</small>
            </span>
            <output>{t('contextPercentValue', { value: recentWindow })}</output>
          </div>
          <input
            type="range"
            min="5"
            max="50"
            step="5"
            value={recentWindow}
            aria-label={t('contextRecentWindow')}
            onChange={(event) => setRecentContextWindowPercent(Number(event.target.value))}
          />
        </div>
      </div>

      <section className={styles.summarySection}>
        <div className={styles.summaryHeader}>
          <div>
            <strong>{t('contextActiveSession')}</strong>
            <span className={activeTitle ? styles.sessionTitle : styles.sessionTitlePlaceholder}>
              {activeTitle || t('contextNoActiveSession')}
            </span>
            {conversationStats ? (
              <small className={styles.conversationStats}>
                <span title={t('contextConversationStatsHint')}>
                  {t('contextConversationStats', {
                    count: conversationStats.messageCount,
                    characters: conversationStats.characterCount.toLocaleString(),
                    tokens: formatTokens(conversationStats.estimatedTokens),
                  })}
                </span>
              </small>
            ) : null}
          </div>
          <div className={styles.actions}>
            {summary?.status === 'failed' ? (
              <Button
                size="s"
                disabled={!activeId || importing || summaryBusy || streaming}
                onClick={requestSummary}
              >
                {t('contextSummaryRetry')}
              </Button>
            ) : null}
            <Button
              size="s"
              disabled={!activeId || importing || summaryBusy || streaming}
              onClick={openCompressConfirm}
            >
              {t('contextSummaryNow')}
            </Button>
          </div>
        </div>
        {summaryStatusText ? (
          <div className={styles.status} aria-live="polite">
            {summaryStatusText}
          </div>
        ) : notice ? (
          <div className={styles.status} aria-live="polite">
            {notice}
          </div>
        ) : null}
        {usage ? (
          <div className={styles.usage}>
            <span>
              {t('contextUsageLabel', {
                used: formatTokens(usage.usedTokens),
                budget: formatTokens(usage.inputBudget),
              })}
            </span>
            <progress
              max={usage.inputBudget}
              value={Math.min(usage.usedTokens, usage.inputBudget)}
              aria-label={t('contextUsageAccessibleLabel')}
            />
          </div>
        ) : null}
      </section>

      {confirmOpen ? (
        <Modal
          title={t('contextSummaryConfirmTitle')}
          className={styles.confirmDialog}
          mainClassName={styles.confirmMain}
          onClose={() => setConfirmOpen(false)}
          footer={
            <div className={styles.confirmActions}>
              <Button variant="outlined" size="s" onClick={() => setConfirmOpen(false)}>
                {t('cancel')}
              </Button>
              <Button
                size="s"
                onClick={() => {
                  setConfirmOpen(false)
                  requestSummary()
                }}
              >
                {t('contextSummaryConfirmAction')}
              </Button>
            </div>
          }
        >
          <p className={styles.confirmText}>
            {t('contextSummaryConfirmBody', {
              compress: manualPreview?.compress ?? 0,
              keep: manualPreview?.keep ?? 0,
            })}
          </p>
        </Modal>
      ) : null}
    </div>
  )
}

const formatTokens = (tokens: number) =>
  tokens >= 1000 ? `${(tokens / 1000).toFixed(tokens >= 10_000 ? 0 : 1)}K` : String(tokens)
