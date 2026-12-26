/**
 * Pure clustering, monthly normalization, and single-warm-item selection for the
 * redesigned Bills & subscriptions Recurring Orbit.
 *
 * Groups all active recurring items (both regular bills and subscriptions) by category,
 * sorts by monthly equivalent descending, collapses > 5 categories into top 4 + "Other",
 * and finds the one bill that is due next, whose category the wheel opens on.
 */
import { compareText } from '../../../../shared/i18n/format'
import { monthlyEquivalent } from '../../core/subscriptionMath'
import { localToday } from '../../utils/period'
import { daysToDue, dueDateLabel, nextDue } from '../billDue'
import { SUBSCRIPTIONS } from '../dashboardRedesign/subscriptions.messages'
import { matchBrand } from '../subscriptionBrands'
import { BILLS } from './bills.messages'
import type { MissedPayment } from '../../../../shared/billMissed'

export interface RecurringRecord {
  id: number
  name: string
  amount: number
  due_date: string
  next_due_date?: string | null
  category_id?: number | null
  category_name?: string | null
  category_color?: string | null
  account_id?: number | null
  frequency: string
  paid: boolean
  autopay: boolean | number
  profile_id: number
  created_at?: string
  type?: string | null
  is_active?: number | boolean | null
  /** The loan a loan payment pays (bills.loan_id), or null for any other bill. */
  loan_id?: number | null
  last_paid_date?: string | null
  /** A missed or waiting date (shared/billMissed.ts), as GET /api/bills answers it. */
  missed_payment?: MissedPayment | null
  /** The payee words the bill keeps, and whether they are off (shared/payeeWords.ts). */
  payee_pattern?: string | null
  payee_words_inert?: boolean | number | null
  /** The range of a bill whose amount varies. */
  amount_min?: number | null
  amount_max?: number | null
}

export interface RecurringCluster {
  id: string
  name: string
  shortName: string
  /** The colour stored for its category (core/categoryColour.ts says how it is drawn). */
  color: string | null
  /** Several small categories in one. */
  folded: boolean
  monthlyTotal: number
  sharePct: number
  hasWarm: boolean
  items: RecurringRecord[]
}

export interface RecurringOrbitModel {
  clusters: RecurringCluster[]
  activeItems: RecurringRecord[]
  totalMonthly: number
  totalYearly: number
  maxClusterMonthly: number
  soonestItem: RecurringRecord | null
  soonestClusterId: string | null
}

export function isRecurringActive(item: Pick<RecurringRecord, 'is_active'>): boolean {
  return item.is_active !== 0 && item.is_active !== false
}

export function recurringKind(item: Pick<RecurringRecord, 'type'>): 'bill' | 'subscription' {
  return (item.type || 'bill') === 'subscription' ? 'subscription' : 'bill'
}

/** What an item is filed under: its category, else what its name or its kind says it is. */
export function recurringCategoryLabel(item: RecurringRecord): string {
  const explicit = item.category_name?.trim()
  if (explicit) return explicit
  const brand = matchBrand(item.name)
  if (brand.displayName) return SUBSCRIPTIONS.filedUnder(brand.defaultCategory)
  return recurringKind(item) === 'bill' ? BILLS.regularBills : BILLS.other
}

/** The same in no language, for the id a circle keeps when the app's language changes. */
function recurringCategoryKey(item: RecurringRecord): string {
  const explicit = item.category_name?.trim()
  if (explicit) return explicit
  const brand = matchBrand(item.name)
  if (brand.displayName) return brand.defaultCategory
  return recurringKind(item) === 'bill' ? 'regular-bills' : OTHER
}

const OTHER = 'other'

export function shortenClusterName(name: string): string {
  const trimmed = name.trim()
  if (trimmed.length <= 14) return trimmed
  const firstPart = trimmed.split(/\s*[&/]\s*/)[0]?.trim()
  if (firstPart && firstPart.length >= 3 && firstPart.length <= 13) return firstPart
  return `${trimmed.slice(0, 11).trimEnd()}.`
}

function slugifyCluster(label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || OTHER
}

export function itemMonthlyEquiv(item: Pick<RecurringRecord, 'amount' | 'frequency'>): number {
  return monthlyEquivalent(Math.abs(item.amount), item.frequency || 'monthly')
}

/**
 * Find the single highest-priority unpaid active item (lowest daysToDue, including overdue).
 * Tie-break: higher monthly equivalent, then lower id.
 */
export function findSoonestUnpaid(
  items: readonly RecurringRecord[],
  today: string = localToday()
): RecurringRecord | null {
  const unpaid = items.filter((item) => isRecurringActive(item) && !item.paid)
  if (unpaid.length === 0) return null
  return [...unpaid].sort((a, b) => {
    const dayDiff = daysToDue(a, today) - daysToDue(b, today)
    if (dayDiff !== 0) return dayDiff
    const amtDiff = itemMonthlyEquiv(b) - itemMonthlyEquiv(a)
    if (Math.abs(amtDiff) > 0.005) return amtDiff
    return a.id - b.id
  })[0]!
}

function sortClusterItems(items: RecurringRecord[], today: string): RecurringRecord[] {
  return [...items].sort((a, b) => {
    if (a.paid !== b.paid) return a.paid ? 1 : -1
    const dayDiff = daysToDue(a, today) - daysToDue(b, today)
    if (dayDiff !== 0) return dayDiff
    const dueA = nextDue(a)
    const dueB = nextDue(b)
    if (dueA !== dueB) return dueA < dueB ? -1 : 1
    return compareText(a.name, b.name)
  })
}

/** The items filed under one name, or several small ones together. */
interface Group {
  name: string
  /** Where its id comes from (recurringCategoryKey). */
  key: string
  items: RecurringRecord[]
  monthlyTotal: number
  folded?: boolean
}

export function clusterRecurringItems(
  items: readonly RecurringRecord[],
  today: string = localToday()
): RecurringOrbitModel {
  const activeItems = items.filter(isRecurringActive)
  const totalMonthly = activeItems.reduce((sum, item) => sum + itemMonthlyEquiv(item), 0)
  const totalYearly = totalMonthly * 12

  if (activeItems.length === 0) {
    return {
      clusters: [],
      activeItems: [],
      totalMonthly: 0,
      totalYearly: 0,
      maxClusterMonthly: 1,
      soonestItem: null,
      soonestClusterId: null,
    }
  }

  const grouped = new Map<string, RecurringRecord[]>()
  for (const item of activeItems) {
    const label = recurringCategoryLabel(item)
    const bucket = grouped.get(label) ?? []
    bucket.push(item)
    grouped.set(label, bucket)
  }

  const rawGroups: Group[] = [...grouped.entries()]
    .map(([name, groupItems]) => ({
      name,
      key: recurringCategoryKey(groupItems[0]!),
      items: groupItems,
      monthlyTotal: groupItems.reduce((sum, item) => sum + itemMonthlyEquiv(item), 0),
    }))
    .sort((a, b) => {
      const diff = b.monthlyTotal - a.monthlyTotal
      if (Math.abs(diff) > 0.005) return diff
      return compareText(a.name, b.name)
    })

  // Cap at 5 clusters: keep top 4 by monthly spend and fold 5..N into "Other".
  // Several categories folded into one group have no colour in common.
  let capped: Group[]
  if (rawGroups.length <= 5) {
    capped = rawGroups
  } else {
    const top4 = rawGroups.slice(0, 4)
    const tail = rawGroups.slice(4)
    const tailItems = tail.flatMap((g) => g.items)
    const tailMonthly = tail.reduce((sum, g) => sum + g.monthlyTotal, 0)
    const other = BILLS.other
    const existingOther = top4.find((g) => g.name.toLowerCase() === other.toLowerCase())
    if (existingOther) {
      existingOther.items = [...existingOther.items, ...tailItems]
      existingOther.monthlyTotal += tailMonthly
      capped = top4
    } else {
      capped = [
        ...top4,
        { name: other, key: OTHER, items: tailItems, monthlyTotal: tailMonthly, folded: true },
      ]
    }
  }

  const soonestItem = findSoonestUnpaid(activeItems, today)
  const maxClusterMonthly = Math.max(1, ...capped.map((g) => g.monthlyTotal))
  const seenIds = new Set<string>()

  let soonestClusterId: string | null = null
  const clusters: RecurringCluster[] = capped.map((group) => {
    const baseId = slugifyCluster(group.key)
    let id = baseId
    let suffix = 2
    while (seenIds.has(id)) {
      id = `${baseId}-${suffix}`
      suffix += 1
    }
    seenIds.add(id)

    const sortedItems = sortClusterItems(group.items, today)
    const hasWarm = soonestItem !== null && sortedItems.some((item) => item.id === soonestItem.id)
    if (hasWarm) soonestClusterId = id

    const sharePct = totalMonthly > 0 ? Math.round((group.monthlyTotal / totalMonthly) * 100) : 0

    return {
      id,
      name: group.name,
      shortName: shortenClusterName(group.name),
      color: group.folded
        ? null
        : (group.items.find((i) => i.category_color)?.category_color ?? null),
      folded: group.folded === true,
      monthlyTotal: group.monthlyTotal,
      sharePct,
      hasWarm,
      items: sortedItems,
    }
  })

  return {
    clusters,
    activeItems,
    totalMonthly,
    totalYearly,
    maxClusterMonthly,
    soonestItem,
    soonestClusterId,
  }
}

/**
 * How far off a paid item's next date is before its label says until when it is paid: a yearly
 * renewal paid on the day reads "Paid until 20 Sep 2027", a bill due again within the month "Paid".
 */
export const PAID_UNTIL_DAYS = 31

/** Compact due countdown label for orbit satellites and mobile rows. */
export function compactDueWords(item: RecurringRecord, today: string = localToday()): string {
  if (!isRecurringActive(item)) return BILLS.paused
  const diff = daysToDue(item, today)
  if (item.paid) {
    return diff > PAID_UNTIL_DAYS
      ? BILLS.paidUntil({ day: dueDateLabel(nextDue(item)) })
      : BILLS.paid
  }
  if (diff < 0) return BILLS.overdue(-diff)
  if (diff === 0) return BILLS.dueToday
  if (diff === 1) return BILLS.dueTomorrow
  return BILLS.dueIn(diff)
}
