import { translate } from '../../i18n/index.js'
import { monthKey } from '../../utils/format.js'
import { DEFAULT_SESSION_GROUP_ID, type SessionGroup, type SessionSummary } from './types.js'

const DAY = 86_400_000

// 用本地日历日期计算天数，避免夏令时的 23 / 25 小时导致昨天被分到今天。
const calendarDay = (time: number) => {
  const date = new Date(time)
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY
}

export type SessionSection = { key: string; label: string; sessions: SessionSummary[] }

const timeSections = (
  sessions: SessionSummary[],
  now: number,
  t: typeof translate
): SessionSection[] => {
  const sections: SessionSection[] = []
  for (const session of sessions) {
    const diff = calendarDay(now) - calendarDay(session.updatedAt)
    const item =
      diff <= 0
        ? { key: 'today', label: t('sessionHistoryTimelineLabelToday') }
        : diff <= 1
          ? { key: 'yesterday', label: t('sessionHistoryTimelineLabelYesterday') }
          : diff < 7
            ? { key: '7days', label: t('sessionHistoryTimelineLabel7days') }
            : diff < 30
              ? { key: '30days', label: t('sessionHistoryTimelineLabel30days') }
              : { key: monthKey(session.updatedAt) ?? '', label: monthKey(session.updatedAt) ?? '' }
    const last = sections.at(-1)
    if (last?.key === item.key) {
      last.sessions.push(session)
    } else {
      sections.push({ ...item, sessions: [session] })
    }
  }
  return sections
}

export const buildSessionSections = ({
  sessions,
  groups,
  view,
  now,
  keyword,
  t = translate,
}: {
  sessions: SessionSummary[]
  groups: SessionGroup[]
  view: 'time' | 'group'
  now: number
  keyword: string
  t?: typeof translate
}): SessionSection[] => {
  const query = keyword.trim().toLowerCase()
  const matched = (
    query
      ? sessions.filter((session) =>
          (session.title || t('untitledChat')).toLowerCase().includes(query)
        )
      : [...sessions]
  ).sort(
    (a, b) => Number(b.pinned === true) - Number(a.pinned === true) || b.updatedAt - a.updatedAt
  )
  if (view === 'time') {
    const pinned = matched.filter((session) => session.pinned === true)
    const normal = matched.filter((session) => session.pinned !== true)
    return [
      ...(pinned.length
        ? [{ key: 'pinned', label: t('sessionPinnedSection'), sessions: pinned }]
        : []),
      ...timeSections(normal, now, t),
    ].filter((section) => section.sessions.length > 0)
  }

  const byGroup = new Map<string, SessionSummary[]>([[DEFAULT_SESSION_GROUP_ID, []]])
  for (const group of groups) {
    byGroup.set(group.id, [])
  }
  for (const session of matched) {
    const groupId = session.groupId ?? DEFAULT_SESSION_GROUP_ID
    const list = byGroup.get(groupId) ?? byGroup.get(DEFAULT_SESSION_GROUP_ID) ?? []
    list.push(session)
  }
  const sections: SessionSection[] = []
  const appendGroup = (key: string, label: string, sessions: SessionSummary[]) => {
    if (sessions.length > 0 || !query) {
      sections.push({ key, label, sessions })
    }
  }
  appendGroup(
    DEFAULT_SESSION_GROUP_ID,
    t('defaultSessionGroup'),
    byGroup.get(DEFAULT_SESSION_GROUP_ID) ?? []
  )
  for (const group of groups) {
    appendGroup(group.id, group.name, byGroup.get(group.id) ?? [])
  }
  return sections
}
