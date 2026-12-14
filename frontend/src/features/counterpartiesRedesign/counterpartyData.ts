/**
 * Pure aggregation, grouping, filtering, and settings-override helpers for the
 * Wave-3d redesigned Counterparties page.
 *
 * Aggregates strictly from real transaction counterparty fields (`beneficiary`
 * on expenses, `payor` on income), avoiding the legacy local-first
 * `|| tx.description` explosion, respecting `exclude_from_totals`, and
 * classifying entities into People & Two-way, Income & Organizations, or
 * Shops & Merchants with per-profile `/api/settings` overrides.
 */
import { categoryLookup, effectiveKind } from '../../../../shared/guidance/kinds'
import { formatCurrency, formatWholeCurrency, getLocalCurrency } from '../../core/api'
import { txBaseValue } from '../../core/currency'
import type { Kind } from '../../../../shared/guidance/kinds'
import type { Category, Transaction } from '../../types/models'

export type CounterpartyGroup = 'people' | 'orgs' | 'shops'
export type CounterpartyOverride = CounterpartyGroup | 'hidden'
export type CounterpartyOverridesMap = Record<string, CounterpartyOverride>
export type CounterpartyPeriod = '30d' | '90d' | 'ytd' | 'all'
export type CounterpartyView = 'overview' | 'key' | 'shops'
export type CounterpartySort = 'net' | 'recent' | 'count' | 'name'

export const SMALL_SHOP_THRESHOLD = 25

export const PERIOD_OPTIONS: readonly {
  id: CounterpartyPeriod
  label: string
}[] = [
  { id: '30d', label: '30 days' },
  { id: '90d', label: '90 days' },
  { id: 'ytd', label: 'YTD' },
  { id: 'all', label: 'All time' },
]

export const GROUP_OVERRIDE_OPTIONS: readonly {
  id: CounterpartyOverride
  label: string
}[] = [
  { id: 'people', label: 'People' },
  { id: 'orgs', label: 'Org' },
  { id: 'shops', label: 'Shop' },
  { id: 'hidden', label: 'Hide' },
]

const VALID_OVERRIDES = new Set<string>(['people', 'orgs', 'shops', 'hidden'])

const STRUCTURAL_ORG_KINDS: ReadonlySet<Kind> = new Set<Kind>([
  'housing',
  'utilities',
  'insurance',
  'taxes',
  'childcare',
  'health',
])

export interface CounterpartyTx {
  id: number
  date: string
  type: Transaction['type']
  amount: number
  amount_local?: number | null
  currency?: string
  baseAmount: number
  description: string
  categoryName: string
  accountId?: number | null
  transferRole?: string | null
  profileId?: number
}

export interface CounterpartyEntity {
  name: string
  incoming: number
  outgoing: number
  net: number
  count: number
  lastDate: string
  primaryCategory: string
  primaryKind: Kind | null
  hasDebtTransfer: boolean
  autoGroup: CounterpartyGroup
  autoReason: string
  group: CounterpartyOverride
  overridden: boolean
  transactions: CounterpartyTx[]
}

export interface CounterpartyDateRange {
  startDate: string
  endDate: string
}

/** Local calendar date formatted as YYYY-MM-DD without UTC drift. */
export function toIsoDay(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Date range for a period pill, or null for All time. */
export function periodDateRange(
  period: CounterpartyPeriod,
  now: Date = new Date()
): CounterpartyDateRange | null {
  if (period === 'all') return null
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const endDate = toIsoDay(end)
  if (period === 'ytd') {
    return { startDate: `${end.getFullYear()}-01-01`, endDate }
  }
  const days = period === '30d' ? 30 : 90
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - days)
  return { startDate: toIsoDay(start), endDate }
}

export function periodLabel(period: CounterpartyPeriod): string {
  return PERIOD_OPTIONS.find((opt) => opt.id === period)?.label ?? '90 days'
}

/** Trim and collapse internal whitespace on a beneficiary or payor value. */
export function normalizeCounterpartyName(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.trim().replace(/\s+/g, ' ')
}

/** Per-profile key under `/api/settings` for manual counterparty group overrides. */
export function counterpartyOverridesKey(profileId: number): string {
  return `counterparty_overrides_${String(profileId)}`
}

/** Parse a stored override JSON value safely, dropping malformed entries. */
export function parseCounterpartyOverrides(raw: unknown): CounterpartyOverridesMap {
  let parsed: unknown = raw
  if (typeof raw === 'string') {
    if (!raw.trim()) return {}
    try {
      parsed = JSON.parse(raw)
    } catch {
      return {}
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
  const out: CounterpartyOverridesMap = {}
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    const cleanKey = normalizeCounterpartyName(key)
    if (cleanKey && typeof value === 'string' && VALID_OVERRIDES.has(value)) {
      out[cleanKey] = value as CounterpartyOverride
    }
  }
  return out
}

export function classifyCounterpartyAuto(input: {
  incoming: number
  outgoing: number
  hasDebtTransfer: boolean
  primaryKind: Kind | null
}): { group: CounterpartyGroup; reason: string } {
  if (input.incoming > 0 && input.outgoing > 0) {
    return { group: 'people', reason: 'Auto: two-way cash flow' }
  }
  if (input.hasDebtTransfer) {
    return { group: 'people', reason: 'Auto: borrowed or reimbursement entry' }
  }
  if (input.primaryKind === 'gifts' || input.primaryKind === 'debt') {
    return { group: 'people', reason: 'Auto: personal or debt category' }
  }
  if (input.incoming > 0 && input.outgoing === 0) {
    return { group: 'orgs', reason: 'Auto: income payor' }
  }
  if (input.primaryKind !== null && STRUCTURAL_ORG_KINDS.has(input.primaryKind)) {
    return { group: 'orgs', reason: 'Auto: recurring institution or bill' }
  }
  return { group: 'shops', reason: 'Auto: one-way retail spending' }
}

function roundCents(n: number): number {
  return Math.round(n * 100) / 100
}

/**
 * Aggregate transactions into classified CounterpartyEntity rows.
 *
 * Only uses explicit `beneficiary` on expense rows and `payor` on income rows.
 * Transactions whose category has `exclude_from_totals` set are omitted.
 */
export function aggregateCounterparties(
  transactions: readonly Transaction[],
  categories: readonly Category[],
  overrides: CounterpartyOverridesMap = {},
  range: CounterpartyDateRange | null = null
): CounterpartyEntity[] {
  const catById = new Map<number, Category>()
  for (const cat of categories) {
    catById.set(cat.id, cat)
  }
  const lookup = categoryLookup(categories)

  // Case-insensitive lookup for overrides so casing tweaks never orphan an override.
  const overrideByLower = new Map<string, CounterpartyOverride>()
  for (const [name, value] of Object.entries(overrides)) {
    overrideByLower.set(name.toLowerCase(), value)
  }

  interface Accumulator {
    name: string
    nameDate: string
    incoming: number
    outgoing: number
    count: number
    lastDate: string
    hasDebtTransfer: boolean
    catVolume: Map<string, { name: string; kind: Kind | null; volume: number }>
    transactions: CounterpartyTx[]
  }

  const byKey = new Map<string, Accumulator>()

  for (const tx of transactions) {
    if (tx.type !== 'expense' && tx.type !== 'income') continue
    if (range) {
      if (tx.date < range.startDate || tx.date > range.endDate) continue
    }

    const cat =
      tx.category_id !== null && tx.category_id !== undefined
        ? catById.get(tx.category_id)
        : undefined
    if (cat?.exclude_from_totals) continue

    const rawName = tx.type === 'expense' ? tx.beneficiary : tx.payor
    const cleanName = normalizeCounterpartyName(rawName)
    if (!cleanName) continue

    const amount = Math.abs(txBaseValue(tx))
    const key = cleanName.toLowerCase()
    const categoryName = cat?.name ?? tx.category_name?.trim() ?? 'Uncategorized'
    const kind = cat ? effectiveKind(cat, lookup) : null
    const debtTransfer = tx.transfer_role === 'borrowed' || tx.transfer_role === 'reimbursement'

    let acc = byKey.get(key)
    if (!acc) {
      acc = {
        name: cleanName,
        nameDate: tx.date,
        incoming: 0,
        outgoing: 0,
        count: 0,
        lastDate: tx.date,
        hasDebtTransfer: false,
        catVolume: new Map(),
        transactions: [],
      }
      byKey.set(key, acc)
    }

    if (tx.date >= acc.nameDate) {
      acc.name = cleanName
      acc.nameDate = tx.date
    }
    if (tx.type === 'income') acc.incoming += amount
    else acc.outgoing += amount
    acc.count += 1
    if (tx.date > acc.lastDate) acc.lastDate = tx.date
    if (debtTransfer) acc.hasDebtTransfer = true

    const catKey = `${categoryName}||${kind ?? ''}`
    const existingCat = acc.catVolume.get(catKey)
    if (existingCat) {
      existingCat.volume += amount
    } else {
      acc.catVolume.set(catKey, { name: categoryName, kind, volume: amount })
    }

    acc.transactions.push({
      id: tx.id,
      date: tx.date,
      type: tx.type,
      amount: tx.amount,
      amount_local: tx.amount_local,
      currency: tx.currency,
      baseAmount: roundCents(amount),
      description: tx.description?.trim() || cleanName,
      categoryName,
      accountId: tx.account_id,
      transferRole: tx.transfer_role,
      profileId: tx.profile_id,
    })
  }

  const entities: CounterpartyEntity[] = []
  for (const [key, acc] of byKey.entries()) {
    let primaryCategory = 'Uncategorized'
    let primaryKind: Kind | null = null
    let topVolume = -1
    for (const entry of acc.catVolume.values()) {
      if (entry.volume > topVolume) {
        topVolume = entry.volume
        primaryCategory = entry.name
        primaryKind = entry.kind
      }
    }

    const incoming = roundCents(acc.incoming)
    const outgoing = roundCents(acc.outgoing)
    const net = roundCents(incoming - outgoing)

    acc.transactions.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)

    const auto = classifyCounterpartyAuto({
      incoming,
      outgoing,
      hasDebtTransfer: acc.hasDebtTransfer,
      primaryKind,
    })

    const override = overrideByLower.get(key)
    entities.push({
      name: acc.name,
      incoming,
      outgoing,
      net,
      count: acc.count,
      lastDate: acc.lastDate,
      primaryCategory,
      primaryKind,
      hasDebtTransfer: acc.hasDebtTransfer,
      autoGroup: auto.group,
      autoReason: auto.reason,
      group: override ?? auto.group,
      overridden: override !== undefined,
      transactions: acc.transactions,
    })
  }

  return entities
}

/** True when a shop is a single small one-off visit below the threshold. */
export function isSmallOneOffShop(
  entity: Pick<CounterpartyEntity, 'net' | 'count'>,
  threshold = SMALL_SHOP_THRESHOLD
): boolean {
  return Math.abs(entity.net) < threshold && entity.count < 2
}

export function sortCounterparties(
  rows: readonly CounterpartyEntity[],
  sort: CounterpartySort
): CounterpartyEntity[] {
  const copy = [...rows]
  if (sort === 'name') {
    copy.sort((a, b) => a.name.localeCompare(b.name))
  } else if (sort === 'recent') {
    copy.sort((a, b) => b.lastDate.localeCompare(a.lastDate) || Math.abs(b.net) - Math.abs(a.net))
  } else if (sort === 'count') {
    copy.sort((a, b) => b.count - a.count || Math.abs(b.net) - Math.abs(a.net))
  } else {
    copy.sort((a, b) => Math.abs(b.net) - Math.abs(a.net) || a.name.localeCompare(b.name))
  }
  return copy
}

export function fmtWhole(amount: number, currency = getLocalCurrency()): string {
  return formatWholeCurrency(Math.abs(amount), currency)
}

export function fmtSignedWhole(amount: number, currency = getLocalCurrency()): string {
  if (Math.abs(amount) < 0.5) return formatWholeCurrency(0, currency)
  const sign = amount > 0 ? '+' : '-'
  return `${sign}${formatWholeCurrency(Math.abs(amount), currency)}`
}

export function fmtExact(amount: number, currency = getLocalCurrency()): string {
  return formatCurrency(Math.abs(amount), currency)
}

export function fmtSignedExact(amount: number, currency = getLocalCurrency()): string {
  if (Math.abs(amount) < 0.005) return formatCurrency(0, currency)
  const sign = amount > 0 ? '+' : '-'
  return `${sign}${formatCurrency(Math.abs(amount), currency)}`
}

export function fmtCompactSigned(amount: number, currency = getLocalCurrency()): string {
  const abs = Math.abs(amount)
  if (abs < 0.5) return formatWholeCurrency(0, currency)
  const sign = amount > 0 ? '+' : '-'
  if (abs >= 1000) {
    const compact = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(abs)
    return `${sign}${compact}`
  }
  return `${sign}${formatWholeCurrency(abs, currency)}`
}
