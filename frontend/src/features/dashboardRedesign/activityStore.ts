/**
 * activityStore — profile-scoped notification / activity state for the redesigned Dashboard.
 *
 * Rules from the approved design & user spec:
 * - Earned badges NEVER auto-remove themselves; a badge stays until the user explicitly removes it,
 *   or clears them all (dismissed IDs persist per profile in localStorage, with a quiet restore
 *   option).
 * - "Mark all read" clears unread indicators (and the header bell dot) without removing any
 *   badge.
 * - Live feed items are derived solely from real records: earned badges (achievementsStore), bills
 *   due within 7 days, budget alerts >= 80%, and recent import logs. Respects activeIsTotalsOnly().
 */
import { createSignal } from 'solid-js'
import { missedQuestion, standingOrderAdvice } from '../../../../shared/billMissedCopy'
import { daysBetween } from '../../../../shared/calendarMonths'
import { dayOfMoment, formatMoment } from '../../../../shared/dateFormat'
import { formatNumber, formatPercent } from '../../../../shared/i18n/format'
import { achievementById } from '../../core/achievements/definitions'
import { badgesRead, unlocks } from '../../core/achievementsStore'
import { api, apiHouseholdGet, formatCurrency, formatDate, getLocalCurrency } from '../../core/api'
import { apiFetch } from '../../core/apiFetch'
import { activeProfileId, profileReadScope } from '../../core/apiProfileScope'
import { bumpProfileVersion, openScope } from '../../core/appStore'
import { activeIsTotalsOnly } from '../../core/profileAccess'
import { sheetHash } from '../../core/progressRoute'
import { getStorageMode } from '../../core/storage/storageFactory'
import { localToday } from '../../utils/period'
import { daysToDue, dueInWords, nextDue } from '../billDue'
import { ACTIVITY } from './activity.messages'
import type { ReadState } from '../../components/Figure'
import type { AchievementId } from '../../core/achievements/definitions'
import type * as Models from '../../types/models'

export type ActivityCategory = 'badges' | 'bills' | 'system'

export interface ActivityItem {
  id: string
  category: ActivityCategory
  /** A badge: it stays until it is removed. */
  kept: boolean
  title: string
  detail: string
  dateIso: string
  dateLabel: string
  /** What a bill costs, at the end of its row. */
  amount?: string
  targetHref: string
  targetFocus?: 'subscriptions'
  /** Set only on the single soonest urgent bill (<= 3 days). */
  warm?: boolean
  /** Badge metadata when category === 'badges'. */
  badgeId?: AchievementId
  /** Service / category name for icon rendering on non-badge items. */
  iconName?: string
  /** Household invite metadata when kind === 'household_invite'. */
  inviteId?: number
  householdName?: string
  kind:
    | 'badge'
    | 'bill'
    | 'budget'
    | 'import'
    | 'household_invite'
    | 'household_join'
    | 'missed'
    | 'standing_order'
  unread: boolean
  /** The bill a due date, a missed payment or the standing-order advice is about: its row opens it. */
  bill?: Models.Bill
}

/** Someone accepted an invite the signed-in person sent (GET /api/households/joins). */
export interface HouseholdJoin {
  invite_id: number
  household_id: number
  household_name: string
  user_id: number
  username: string | null
  email: string
  role: string
  joined_at: string
}

export interface IncomingHouseholdInvite {
  id: number
  household_id: number
  household_name: string
  role: string
  invited_by_label: string
  expires_at: string
  created_at: string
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
const GLOBAL_READ_STORAGE_KEY = 'dashboard_activity_read_global_v1'
const DISMISSED_STORAGE_PREFIX = 'dashboard_activity_dismissed_v1:'

let refreshSeq = 0

const [version, setVersion] = createSignal(0)

interface LiveFeeds {
  /** The profiles the bills, alerts and imports are of (core/apiProfileScope.ts). */
  scope: string
  /** Whether those three were read. A later refresh that fails keeps what an earlier one read. */
  read: ReadState
  bills: Models.Bill[]
  alerts: BudgetAlertApiRow[]
  imports: ImportLogApiRow[]
  /** The account's, whichever profile is open. */
  householdInvites: IncomingHouseholdInvite[]
  householdJoins: HouseholdJoin[]
}

const NOTHING_READ: LiveFeeds = {
  scope: '',
  read: 'waiting',
  bills: [],
  alerts: [],
  imports: [],
  householdInvites: [],
  householdJoins: [],
}

const [liveFeeds, setLiveFeeds] = createSignal<LiveFeeds>(NOTHING_READ)

/**
 * The feeds of the profiles shown now. After a switch the bills, alerts and imports read last are
 * another profile's until the refresh is in: none of them is listed, or counted on the bell.
 */
function feedsShown(): LiveFeeds {
  const feeds = liveFeeds()
  if (feeds.scope === openScope()) return feeds
  const { householdInvites, householdJoins } = feeds
  return { ...NOTHING_READ, householdInvites, householdJoins }
}

/** Whether what Activity lists was read for the open profile: its feeds, and its badges. */
export function activityRead(): ReadState {
  const reads = [feedsShown().read, badgesRead()]
  if (reads.includes('failed')) return 'failed'
  return reads.includes('waiting') ? 'waiting' : 'ready'
}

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

function readGlobalIdSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key)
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

function writeGlobalIdSet(key: string, ids: Set<string>): void {
  try {
    localStorage.setItem(key, JSON.stringify([...ids]))
  } catch {
    /* ignore storage quota */
  }
  setVersion((v) => v + 1)
}

function isAccountScopedId(id: string): boolean {
  return id.startsWith('household-invite:') || id.startsWith('household-join:')
}

/** Whole days from one date to another; 999, long ago, when either cannot be read. */
function daysBetweenIso(fromIso: string, toIso: string): number {
  const days = daysBetween(fromIso.slice(0, 10), toIso.slice(0, 10))
  return Number.isNaN(days) ? 999 : days
}

const roleOf = (role: string) => (role === 'admin' ? 'admin' : 'member')

const money = (amount: number) => formatCurrency(amount, getLocalCurrency())

async function fetchIncomingHouseholdInvites(): Promise<IncomingHouseholdInvite[] | null> {
  if (getStorageMode() !== 'self-hosted') return []
  try {
    const res = await apiFetch('/api/households/invites/incoming', { credentials: 'include' })
    if (res.status === 401 || res.status === 403) return []
    if (!res.ok) return null
    const rows = (await res.json()) as unknown
    return Array.isArray(rows) ? (rows as IncomingHouseholdInvite[]) : null
  } catch {
    return null
  }
}

/**
 * Invites the signed-in person sent that were accepted in the last two weeks, so the inviter
 * hears about every join. Null when the list could not be read (keep the last one).
 */
async function fetchHouseholdJoins(): Promise<HouseholdJoin[] | null> {
  if (getStorageMode() !== 'self-hosted') return []
  try {
    const res = await apiFetch('/api/households/joins', { credentials: 'include' })
    if (res.status === 401 || res.status === 403) return []
    if (!res.ok) return null
    const rows = (await res.json()) as unknown
    return Array.isArray(rows) ? (rows as HouseholdJoin[]) : null
  } catch {
    return null
  }
}

/**
 * Fetch fresh bills, budget alerts, recent import logs, and pending household invites. `bills`
 * reads the bill list instead of asking for it: the Dashboard passes the read its Subscriptions
 * focus shares (dashboardBills.ts), so the two ask once.
 */
export async function refreshActivityFeeds(
  options: { bills?: () => Promise<Models.Bill[]> } = {}
): Promise<void> {
  const seq = ++refreshSeq
  const scope = profileReadScope()
  const invitesPromise = fetchIncomingHouseholdInvites()
  const joinsPromise = fetchHouseholdJoins()

  if (activeIsTotalsOnly()) {
    const [fetchedInvites, fetchedJoins] = await Promise.all([invitesPromise, joinsPromise])
    if (seq !== refreshSeq) return
    setLiveFeeds((prev) => ({
      ...NOTHING_READ,
      scope,
      read: 'ready',
      householdInvites: fetchedInvites ?? prev.householdInvites,
      householdJoins: fetchedJoins ?? prev.householdJoins,
    }))
    return
  }

  const readBills = options.bills ?? (() => api.getBills())
  const [bills, alerts, imports, fetchedInvites, fetchedJoins] = await Promise.all([
    listOrNull<Models.Bill>(readBills()),
    listOrNull<BudgetAlertApiRow>(
      apiHouseholdGet<{ alerts?: BudgetAlertApiRow[] }>('/api/budgets/alerts?threshold=80').then(
        (answer) => answer?.alerts
      )
    ),
    listOrNull<ImportLogApiRow>(api.getImportLogs()),
    invitesPromise,
    joinsPromise,
  ])

  if (seq !== refreshSeq) return

  const allRead = bills !== null && alerts !== null && imports !== null
  setLiveFeeds((prev) => {
    const last = prev.scope === scope ? prev : NOTHING_READ
    return {
      scope,
      read: allRead || last.read === 'ready' ? 'ready' : 'failed',
      bills: bills ?? last.bills,
      alerts: alerts ?? last.alerts,
      imports: imports ?? last.imports,
      householdInvites: fetchedInvites ?? prev.householdInvites,
      householdJoins: fetchedJoins ?? prev.householdJoins,
    }
  })
}

/** The list a read answers with, none when the answer holds none. Null when the read failed. */
function listOrNull<T>(read: Promise<unknown>): Promise<T[] | null> {
  return read.then(
    (answer) => (Array.isArray(answer) ? (answer as T[]) : []),
    () => null
  )
}

const notDecided = (decision: 'accept' | 'decline') =>
  decision === 'accept' ? ACTIVITY.notAccepted : ACTIVITY.notDeclined

/** Accept or decline an incoming household invite from the Activity panel. */
export async function respondToHouseholdInvite(
  inviteId: number,
  decision: 'accept' | 'decline'
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await apiFetch(`/api/households/invites/${inviteId}/${decision}`, {
      method: 'POST',
      credentials: 'include',
    })
    const data = (await res.json().catch(() => ({}))) as { error?: string }
    if (!res.ok) {
      return {
        ok: false,
        error: data.error || notDecided(decision),
      }
    }
    // Invalidate any older in-flight refresh so a stale pre-decision list cannot resurrect this row.
    refreshSeq += 1
    setLiveFeeds((prev) => ({
      ...prev,
      householdInvites: prev.householdInvites.filter((inv) => inv.id !== inviteId),
    }))
    if (decision === 'accept') {
      bumpProfileVersion()
    }
    void refreshActivityFeeds()
    return { ok: true }
  } catch {
    return { ok: false, error: notDecided(decision) }
  }
}

/** Seed Activity feeds from already-fetched Dashboard upcoming bills without waiting on network. */
export function primeActivityBills(bills: readonly Models.Bill[]): void {
  const scope = profileReadScope()
  setLiveFeeds((prev) => {
    if (prev.scope === scope && prev.bills.length > 0) return prev
    const { householdInvites, householdJoins } = prev
    const last = prev.scope === scope ? prev : NOTHING_READ
    return { ...last, scope, bills: [...bills], householdInvites, householdJoins }
  })
}

export function markActivityRead(id: string): void {
  if (isAccountScopedId(id)) {
    const globalRead = readGlobalIdSet(GLOBAL_READ_STORAGE_KEY)
    if (globalRead.has(id)) return
    globalRead.add(id)
    writeGlobalIdSet(GLOBAL_READ_STORAGE_KEY, globalRead)
    return
  }
  const read = readIdSet(READ_STORAGE_PREFIX)
  if (read.has(id)) return
  read.add(id)
  writeIdSet(READ_STORAGE_PREFIX, read)
}

export function markAllActivityRead(ids: readonly string[]): void {
  const read = readIdSet(READ_STORAGE_PREFIX)
  const globalRead = readGlobalIdSet(GLOBAL_READ_STORAGE_KEY)
  let profileChanged = false
  let globalChanged = false
  for (const id of ids) {
    if (isAccountScopedId(id)) {
      if (!globalRead.has(id)) {
        globalRead.add(id)
        globalChanged = true
      }
    } else if (!read.has(id)) {
      read.add(id)
      profileChanged = true
    }
  }
  if (profileChanged) writeIdSet(READ_STORAGE_PREFIX, read)
  if (globalChanged) writeGlobalIdSet(GLOBAL_READ_STORAGE_KEY, globalRead)
}

/** Take an entry off the list. */
export function dismissActivityItem(id: string): void {
  dismissActivityItems([id])
}

/** Take entries off the list together: every badge at once (restoreDismissedBadges brings those back). */
export function dismissActivityItems(ids: readonly string[]): void {
  const dismissed = readIdSet(DISMISSED_STORAGE_PREFIX)
  if (ids.every((id) => dismissed.has(id))) return
  writeIdSet(DISMISSED_STORAGE_PREFIX, new Set([...dismissed, ...ids]))
}

/** Whether `id` was dismissed in this profile: reactive, as Activity's own dismissals are. */
export function isActivityDismissed(id: string): boolean {
  version()
  return readIdSet(DISMISSED_STORAGE_PREFIX).has(id)
}

/** The Activity item of a bill's missed payment: dismissed per date, as bill items are. */
export const missedItemId = (billId: number, occurrence: string) => `missed:${billId}:${occurrence}`

/** "Still paying" answered the missed date: no surface asks about it again. */
export const stillPayingId = (billId: number, occurrence: string) =>
  `still-paying:${billId}:${occurrence}`

/** The standing-order advice for a bill, shown once by itself after its second miss. */
export const standingOrderId = (billId: number) => `standing-order:${billId}`

/** "Still paying": the subscription's missed date is answered everywhere, with no payment. */
export function answerStillPaying(billId: number, occurrence: string): void {
  const dismissed = readIdSet(DISMISSED_STORAGE_PREFIX)
  dismissed.add(stillPayingId(billId, occurrence))
  dismissed.add(missedItemId(billId, occurrence))
  writeIdSet(DISMISSED_STORAGE_PREFIX, dismissed)
}

/** Whether a bill's missed payment still asks: missed, active, and not answered "Still paying". */
export function missedStillAsks(bill: {
  id: number
  is_active?: number | boolean | null
  missed_payment?: Models.Bill['missed_payment']
}): boolean {
  const missed = bill.missed_payment
  if (!missed || missed.state !== 'missed') return false
  if (bill.is_active === 0 || bill.is_active === false) return false
  return !isActivityDismissed(stillPayingId(bill.id, missed.occurrence))
}

/**
 * The bills whose payment hasn't shown up, the oldest date first: the Dashboard's "Needs you"
 * rows, from the bills Activity last read. None on a Totals only profile.
 */
export function missedBills(): Models.Bill[] {
  version()
  if (activeIsTotalsOnly()) return []
  return feedsShown()
    .bills.filter(missedStillAsks)
    .sort((a, b) => a.missed_payment!.occurrence.localeCompare(b.missed_payment!.occurrence))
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

/** Reset module cache (for tests and sign-out). */
export function resetActivityStore(): void {
  refreshSeq += 1
  setLiveFeeds(NOTHING_READ)
  setVersion((v) => v + 1)
}

/** Compute the live, sorted Activity items and unread count reactively. */
export function getActivityItems(todayOverride?: string): ActivityItem[] {
  version()
  const today = todayOverride ?? localToday()
  const read = readIdSet(READ_STORAGE_PREFIX)
  const globalRead = readGlobalIdSet(GLOBAL_READ_STORAGE_KEY)
  const dismissed = readIdSet(DISMISSED_STORAGE_PREFIX)
  const feeds = feedsShown()
  const items: ActivityItem[] = []

  // 0. Incoming cloud household invites — account-level, always shown even on totals-only profiles.
  for (const inv of feeds.householdInvites) {
    const id = `household-invite:${inv.id}`
    const dateIso = dayOfMoment(inv.created_at)
    items.push({
      id,
      category: 'system',
      kept: false,
      title: inv.household_name,
      detail: ACTIVITY.invitedBy(roleOf(inv.role), { who: inv.invited_by_label }),
      dateIso,
      dateLabel: formatMoment(inv.created_at),
      targetHref: '#settings?tab=household',
      inviteId: inv.id,
      householdName: inv.household_name,
      kind: 'household_invite',
      unread: !globalRead.has(id) && !read.has(id),
    })
  }

  // 0b. Someone joined through an invite this person sent: account-level, like invites. The link
  // opens that household's members, where Remove sits next to the person (H-S1).
  for (const join of feeds.householdJoins) {
    const id = `household-join:${join.invite_id}`
    if (dismissed.has(id)) continue
    items.push({
      id,
      category: 'system',
      kept: false,
      title: ACTIVITY.joined({ who: join.email, household: join.household_name }),
      detail: ACTIVITY.joinedYourInvite(roleOf(join.role)),
      dateIso: dayOfMoment(join.joined_at),
      dateLabel: formatMoment(join.joined_at),
      targetHref: `#settings?tab=household&household=${join.household_id}`,
      householdName: join.household_name,
      kind: 'household_join',
      unread: !globalRead.has(id) && !read.has(id),
    })
  }

  // 1. Earned badges: on the list until they are removed.
  const earnedSorted = [...unlocks()].sort(
    (a, b) => b.earnedOn.localeCompare(a.earnedOn) || b.unlockedAt.localeCompare(a.unlockedAt)
  )
  for (const rec of earnedSorted) {
    const id = `badge:${rec.id}`
    if (dismissed.has(id)) continue
    const def = achievementById(rec.id)
    const earnedDate = dayOfMoment(rec.earnedOn)
    const ageDays = daysBetweenIso(earnedDate, today)
    // Only recently earned badges (last 30 days) count as unread so historical imports do not
    // flood the bell dot; all earned badges still stay on the list until removed.
    const isRecent = ageDays >= -1 && ageDays <= 30
    items.push({
      id,
      category: 'badges',
      kept: true,
      title: def.name,
      detail: def.rule,
      dateIso: earnedDate,
      dateLabel: formatDate(earnedDate),
      targetHref: sheetHash({ kind: 'badge', id: def.id }),
      badgeId: def.id,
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
      items.push({
        id,
        category: 'bills',
        kept: false,
        title: bill.name,
        amount: money(Math.abs(bill.amount)),
        detail: dueInWords(ahead),
        dateIso: dueIso,
        dateLabel: formatDate(dueIso, 'dayMonth'),
        targetHref: '#dashboard?focus=subscriptions',
        targetFocus: 'subscriptions',
        warm,
        iconName: bill.name,
        bill,
        kind: 'bill',
        unread: ahead <= 3 && !read.has(id),
      })
    }

    // 2b. Payments that haven't shown up (shared/billMissed.ts), dismissed per date. A bill's
    // second miss adds the standing-order advice once, by itself: dismissed, it never comes back.
    for (const bill of feeds.bills) {
      if (!missedStillAsks(bill)) continue
      const missed = bill.missed_payment!
      const id = missedItemId(bill.id, missed.occurrence)
      if (!dismissed.has(id)) {
        items.push({
          id,
          category: 'bills',
          kept: false,
          title: bill.name,
          amount: money(Math.abs(bill.amount)),
          detail: missedQuestion(bill, missed, today),
          dateIso: missed.occurrence,
          dateLabel: formatDate(missed.occurrence),
          targetHref: '#bills',
          iconName: bill.name,
          kind: 'missed',
          bill,
          unread: !read.has(id),
        })
      }
      const advice = standingOrderAdvice(bill, missed.occurrence, missed.imports)
      const adviceId = standingOrderId(bill.id)
      if (
        bill.type !== 'subscription' &&
        missed.misses >= 2 &&
        advice &&
        !dismissed.has(adviceId)
      ) {
        items.push({
          id: adviceId,
          category: 'bills',
          kept: false,
          title: ACTIVITY.standingOrder({ bill: bill.name }),
          detail: advice,
          dateIso: missed.occurrence,
          dateLabel: formatDate(missed.occurrence),
          targetHref: '#bills',
          iconName: bill.name,
          kind: 'standing_order',
          bill,
          unread: !read.has(adviceId),
        })
      }
    }

    // 3. Budget threshold alerts (>= 80% spent).
    for (const alert of feeds.alerts) {
      if (alert.status !== 'over' && alert.status !== 'warning') continue
      const monthKey = today.slice(0, 7)
      const id = `budget:${alert.categoryId ?? alert.categoryName}:${monthKey}`
      if (dismissed.has(id)) continue
      const spent = money(alert.spent)
      const budget = money(alert.budgetAmount)
      const over = alert.status === 'over'
      items.push({
        id,
        category: 'system',
        kept: false,
        title: over
          ? ACTIVITY.overBudget({ category: alert.categoryName })
          : ACTIVITY.nearBudget({
              category: alert.categoryName,
              percent: formatPercent(Math.round(alert.percentage)),
            }),
        detail: over
          ? ACTIVITY.spentOver({ spent, budget, over: money(Math.abs(alert.remaining)) })
          : ACTIVITY.spentOf({ spent, budget }),
        dateIso: today,
        dateLabel: formatDate(today),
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
      const dateIso = dayOfMoment(log.created_at)
      const count = typeof log.imported === 'number' ? log.imported : 0
      const file = typeof log.source === 'string' ? log.source.trim() : ''
      const ageDays = daysBetweenIso(dateIso, today)
      items.push({
        id,
        category: 'system',
        kept: false,
        title:
          count > 0
            ? ACTIVITY.importAdded(count, { n: formatNumber(count) })
            : ACTIVITY.importFinished,
        detail: file === '' ? ACTIVITY.imported : ACTIVITY.importedFrom({ file }),
        dateIso,
        dateLabel: formatDate(dateIso),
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
