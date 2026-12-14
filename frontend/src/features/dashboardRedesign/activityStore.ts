/**
 * activityStore — profile-scoped notification / activity state for the redesigned Dashboard.
 *
 * Rules from the approved design & user spec:
 * - Earned badges live under "Kept" and NEVER auto-remove themselves; a badge stays until the user
 *   explicitly removes it (dismissed IDs persist per profile in localStorage, with a quiet restore
 *   option).
 * - "Mark all read" clears unread indicators (and the header bell dot) without removing any Kept
 *   badges.
 * - Live feed items are derived solely from real records: earned badges (achievementsStore), bills
 *   due within 7 days, budget alerts >= 80%, and recent import logs. Respects activeIsTotalsOnly().
 */
import { createSignal } from 'solid-js'
import { achievementById } from '../../core/achievements/definitions'
import { unlocks } from '../../core/achievementsStore'
import { api, apiHouseholdGet, formatCurrency, formatDate, getLocalCurrency } from '../../core/api'
import { activeProfileId } from '../../core/apiProfileScope'
import { activeIsTotalsOnly } from '../../core/profileAccess'
import { localToday } from '../../utils/period'
import { daysToDue, dueInWords, nextDue } from '../billDue'
import type { AchievementId, Band } from '../../core/achievements/definitions'
import type * as Models from '../../types/models'

export type ActivityCategory = 'badges' | 'bills' | 'system'

export interface ActivityItem {
  id: string
  category: ActivityCategory
  /** Kept badges stay permanently until explicitly removed by the user. */
  kept: boolean
  title: string
  detail: string
  dateIso: string
  dateLabel: string
  actionLabel: string
  targetHref: string
  targetFocus?: 'progress' | 'subscriptions' | 'spending'
  /** Set only on the single soonest urgent bill (<= 3 days). */
  warm?: boolean
  /** Badge metadata when category === 'badges'. */
  badgeId?: AchievementId
  badgeBand?: Band
  /** Service / category name for icon rendering on non-badge items. */
  iconName?: string
  kind: 'badge' | 'bill' | 'budget' | 'import'
  unread: boolean
}

interface BudgetAlertApiRow {
  categoryId?: number
  categoryName: string
  budgetAmount: number
  spent: number
  remaining: number
  percentage: number
  status: 'over' | 'warning' | 'ok'
}

interface ImportLogApiRow {
  id: number
  source?: string
  imported?: number
  created_at: string
}

const READ_STORAGE_PREFIX = 'dashboard_activity_read_v1:'
const DISMISSED_STORAGE_PREFIX = 'dashboard_activity_dismissed_v1:'

const [version, setVersion] = createSignal(0)
const [liveFeeds, setLiveFeeds] = createSignal<{
  profileKey: string
  bills: Models.Bill[]
  alerts: BudgetAlertApiRow[]
  imports: ImportLogApiRow[]
}>({
  profileKey: '',
  bills: [],
  alerts: [],
  imports: [],
})

function profileStorageKey(): string {
  return String(activeProfileId() || 0)
}

function readIdSet(prefix: string): Set<string> {
  try {
    const raw = localStorage.getItem(`${prefix}${profileStorageKey()}`)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((item): item is string => typeof item === 'string'))
    }
  } catch {
    /* ignore storage errors */
  }
  return new Set()
}

function writeIdSet(prefix: string, ids: Set<string>): void {
  try {
    localStorage.setItem(`${prefix}${profileStorageKey()}`, JSON.stringify([...ids]))
  } catch {
    /* ignore storage quota */
  }
  setVersion((v) => v + 1)
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.slice(0, 10).split('-').map(Number)
  const [y2, m2, d2] = toIso.slice(0, 10).split('-').map(Number)
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return 999
  const a = new Date(y1, m1 - 1, d1).getTime()
  const b = new Date(y2, m2 - 1, d2).getTime()
  return Math.round((b - a) / 86_400_000)
}

const money = (amount: number) => formatCurrency(amount, getLocalCurrency())

/** Fetch fresh bills, budget alerts, and recent import logs for the Activity panel. */
export async function refreshActivityFeeds(): Promise<void> {
  const key = profileStorageKey()
  if (activeIsTotalsOnly()) {
    setLiveFeeds({ profileKey: key, bills: [], alerts: [], imports: [] })
    return
  }

  const [billsRes, alertsRes, importsRes] = await Promise.allSettled([
    api.getBills(),
    apiHouseholdGet<{ alerts?: BudgetAlertApiRow[] }>('/api/budgets/alerts?threshold=80'),
    api.getImportLogs(),
  ])

  const bills =
    billsRes.status === 'fulfilled' && Array.isArray(billsRes.value) ? billsRes.value : []
  const alerts =
    alertsRes.status === 'fulfilled' && Array.isArray(alertsRes.value?.alerts)
      ? alertsRes.value.alerts
      : []
  const imports =
    importsRes.status === 'fulfilled' && Array.isArray(importsRes.value)
      ? (importsRes.value as ImportLogApiRow[])
      : []

  setLiveFeeds({ profileKey: key, bills, alerts, imports })
}

/** Seed Activity feeds from already-fetched Dashboard upcoming bills without waiting on network. */
export function primeActivityBills(bills: readonly Models.Bill[]): void {
  const key = profileStorageKey()
  setLiveFeeds((prev) => {
    if (prev.profileKey === key && prev.bills.length > 0) return prev
    return {
      profileKey: key,
      bills: [...bills],
      alerts: prev.profileKey === key ? prev.alerts : [],
      imports: prev.profileKey === key ? prev.imports : [],
    }
  })
}

export function markActivityRead(id: string): void {
  const read = readIdSet(READ_STORAGE_PREFIX)
  if (read.has(id)) return
  read.add(id)
  writeIdSet(READ_STORAGE_PREFIX, read)
}

export function markAllActivityRead(ids: readonly string[]): void {
  const read = readIdSet(READ_STORAGE_PREFIX)
  let changed = false
  for (const id of ids) {
    if (!read.has(id)) {
      read.add(id)
      changed = true
    }
  }
  if (changed) writeIdSet(READ_STORAGE_PREFIX, read)
}

export function dismissActivityItem(id: string): void {
  const dismissed = readIdSet(DISMISSED_STORAGE_PREFIX)
  if (dismissed.has(id)) return
  dismissed.add(id)
  writeIdSet(DISMISSED_STORAGE_PREFIX, dismissed)
}

export function restoreDismissedBadges(): void {
  const dismissed = readIdSet(DISMISSED_STORAGE_PREFIX)
  let changed = false
  for (const id of [...dismissed]) {
    if (id.startsWith('badge:')) {
      dismissed.delete(id)
      changed = true
    }
  }
  if (changed) writeIdSet(DISMISSED_STORAGE_PREFIX, dismissed)
}

export function dismissedBadgeCount(): number {
  version()
  const dismissed = readIdSet(DISMISSED_STORAGE_PREFIX)
  let count = 0
  for (const id of dismissed) {
    if (id.startsWith('badge:')) count++
  }
  return count
}

/** Reset module cache (for tests). */
export function resetActivityStore(): void {
  setLiveFeeds({ profileKey: '', bills: [], alerts: [], imports: [] })
  setVersion((v) => v + 1)
}

/** Compute the live, sorted Activity items and unread count reactively. */
export function getActivityItems(todayOverride?: string): ActivityItem[] {
  version()
  const today = todayOverride ?? localToday()
  const read = readIdSet(READ_STORAGE_PREFIX)
  const dismissed = readIdSet(DISMISSED_STORAGE_PREFIX)
  const feeds = liveFeeds()
  const items: ActivityItem[] = []

  // 1. Earned badges — permanent under Kept until explicitly removed.
  const earnedSorted = [...unlocks()].sort(
    (a, b) => b.earnedOn.localeCompare(a.earnedOn) || b.unlockedAt.localeCompare(a.unlockedAt)
  )
  for (const rec of earnedSorted) {
    const id = `badge:${rec.id}`
    if (dismissed.has(id)) continue
    const def = achievementById(rec.id)
    const earnedDate = rec.earnedOn.slice(0, 10)
    const ageDays = daysBetweenIso(earnedDate, today)
    // Only recently earned badges (last 30 days) count as unread so historical imports do not
    // flood the bell dot; all earned badges still stay permanently in Kept until removed.
    const isRecent = ageDays >= -1 && ageDays <= 30
    items.push({
      id,
      category: 'badges',
      kept: true,
      title: `Badge earned: ${def.name}`,
      detail: def.rule,
      dateIso: earnedDate,
      dateLabel: formatDate(earnedDate),
      actionLabel: 'View badge',
      targetHref: '#dashboard?focus=progress',
      targetFocus: 'progress',
      badgeId: def.id,
      badgeBand: def.band,
      kind: 'badge',
      unread: isRecent && !read.has(id),
    })
  }

  // 2. Upcoming & due bills (next 7 days, respecting totals-only scope).
  if (!activeIsTotalsOnly()) {
    const dueBills = feeds.bills
      .filter((b) => b.is_active !== 0 && b.is_active !== false)
      .map((bill) => {
        const dueIso = nextDue(bill).slice(0, 10)
        const ahead = daysToDue(bill)
        return { bill, dueIso, ahead }
      })
      .filter((entry) => entry.ahead >= -3 && entry.ahead <= 7)
      .sort((a, b) => a.ahead - b.ahead)

    let warmUsed = false
    for (const { bill, dueIso, ahead } of dueBills) {
      const id = `bill:${bill.id}:${dueIso}`
      if (dismissed.has(id)) continue
      const warm = !warmUsed && ahead <= 3
      if (warm) warmUsed = true
      const cue = dueInWords(ahead)
      items.push({
        id,
        category: 'bills',
        kept: false,
        title: `${bill.name} (${money(Math.abs(bill.amount))})`,
        detail: cue,
        dateIso: dueIso,
        dateLabel: formatDate(dueIso),
        actionLabel: 'Open bill',
        targetHref: '#dashboard?focus=subscriptions',
        targetFocus: 'subscriptions',
        warm,
        iconName: bill.name,
        kind: 'bill',
        unread: ahead <= 3 && !read.has(id),
      })
    }

    // 3. Budget threshold alerts (>= 80% spent).
    for (const alert of feeds.alerts) {
      if (alert.status !== 'over' && alert.status !== 'warning') continue
      const monthKey = today.slice(0, 7)
      const id = `budget:${alert.categoryId ?? alert.categoryName}:${monthKey}`
      if (dismissed.has(id)) continue
      const pct = Math.round(alert.percentage)
      const detail =
        alert.status === 'over'
          ? `${money(alert.spent)} of ${money(alert.budgetAmount)} (${money(Math.abs(alert.remaining))} over)`
          : `${money(alert.spent)} of ${money(alert.budgetAmount)} (${pct}% used)`
      items.push({
        id,
        category: 'system',
        kept: false,
        title:
          alert.status === 'over'
            ? `${alert.categoryName} is over budget`
            : `${alert.categoryName} is at ${pct}% of budget`,
        detail,
        dateIso: today,
        dateLabel: formatDate(today),
        actionLabel: 'View budget',
        targetHref: '#budgets',
        iconName: alert.categoryName,
        kind: 'budget',
        unread: !read.has(id),
      })
    }

    // 4. Recent finished imports (up to 5).
    for (const log of feeds.imports.slice(0, 5)) {
      const id = `import:${log.id}`
      if (dismissed.has(id)) continue
      const dateIso = log.created_at.slice(0, 10)
      const count = typeof log.imported === 'number' ? log.imported : 0
      const src = typeof log.source === 'string' && log.source.trim() ? ` from ${log.source}` : ''
      const ageDays = daysBetweenIso(dateIso, today)
      items.push({
        id,
        category: 'system',
        kept: false,
        title:
          count > 0
            ? `Import finished: ${count} ${count === 1 ? 'entry' : 'entries'} added`
            : 'Import finished',
        detail: src ? `Imported${src}` : 'Transactions updated from import',
        dateIso,
        dateLabel: formatDate(dateIso),
        actionLabel: 'View entries',
        targetHref: '#transactions',
        iconName: 'import',
        kind: 'import',
        unread: ageDays >= -1 && ageDays <= 7 && !read.has(id),
      })
    }
  }

  return items
}

export function getUnreadActivityCount(todayOverride?: string): number {
  return getActivityItems(todayOverride).filter((item) => item.unread).length
}
