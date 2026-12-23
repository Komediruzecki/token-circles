import { countedInTotals } from '../../../../../shared/dataScope'
import { flowsOf } from '../../../../../shared/guidance/flows'
import { categoryLookup, effectiveKind, holdsTransfers } from '../../../../../shared/guidance/kinds'
import { compareText } from '../../../../../shared/i18n/format'
import { isEstimatedBaseValue, txBaseValue } from '../../../core/currency'
import { formatYearRange } from '../copy'
import { GROUP_OF_KIND, GROUP_TEMPLATES } from '../groups'
import { createBlankGroups } from '../presets'
import type { Category, TransactionEssential } from '../../../types/models'
import type { GroupEntry, GroupKey, Money, Per, PeriodCounts, RealPeriod } from '../model'

export interface PeriodOptions {
  months: string[]
  years: number[]
  defaultMonth: string
  defaultYear: number
}

export interface AggregatedEntries {
  income: Money
  groups: GroupEntry[]
  categories: GroupEntry[]
  realPeriod: RealPeriod
}

function currentYearMonth(now: Date = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
}

function entryYearMonth(date: string): string | null {
  if (typeof date !== 'string' || date.length < 7) return null
  const ym = date.slice(0, 7)
  return /^\d{4}-\d{2}$/.test(ym) ? ym : null
}

function toCents(amount: number): number {
  return Math.round(amount * 100)
}

function rootCategory(
  id: number | null | undefined,
  byId: ReadonlyMap<number, Category>
): Category | null {
  if (id === null || id === undefined) return null
  let cur = byId.get(id)
  if (!cur) return null
  const seen = new Set<number>()
  while (cur.parent_id !== null && cur.parent_id !== undefined) {
    if (seen.has(cur.id)) break
    seen.add(cur.id)
    const parent = byId.get(cur.parent_id)
    if (!parent) break
    cur = parent
  }
  return cur
}

/**
 * List available months and years with transactions, preferring the last finished month before
 * `now` as the default.
 */
export function availablePeriods(
  entries: readonly TransactionEssential[],
  now: Date = new Date()
): PeriodOptions {
  const monthSet = new Set<string>()
  const yearSet = new Set<number>()
  for (const e of entries) {
    const ym = entryYearMonth(e.date)
    if (!ym) continue
    monthSet.add(ym)
    yearSet.add(Number.parseInt(ym.slice(0, 4), 10))
  }
  const months = [...monthSet].sort().reverse()
  const years = [...yearSet].sort((a, b) => b - a)
  const curYm = currentYearMonth(now)
  const finished = months.find((m) => m < curYm)
  const defaultMonth = finished ?? months[0] ?? curYm
  const defaultYear = Number.parseInt(defaultMonth.slice(0, 4), 10)
  return { months, years, defaultMonth, defaultYear }
}

/**
 * Pure aggregation for both cloud and local-first entries:
 * - Excludes categories flagged `exclude_from_totals` (`countedInTotals`)
 * - Drops transfer rows and transfer-holding categories on BOTH income and expense sides
 * - Uses `flowsOf` so deductions reduce income rather than counting as spending
 * - Maps expenses into both the 9 global groups and top-8 parent user categories
 */
export function aggregateProfileEntries(
  entries: readonly TransactionEssential[],
  categories: readonly Category[],
  baseCurrency: string,
  selection: { month: string; year: number; lead?: Per; now?: Date }
): AggregatedEntries {
  const now = selection.now ?? new Date()
  const curYm = currentYearMonth(now)
  const curYear = now.getFullYear()
  const curMonthNum = now.getMonth() + 1

  const counted = countedInTotals(entries, categories)
  const lookup = categoryLookup(categories)
  const catById = new Map<number, Category>(categories.map((c) => [c.id, c]))

  // For the selected year: if it is the current year and we have finished months, span Jan..(curMonth-1),
  // unless the selected month IS the current month (or January).
  let yearMonths = 12
  if (selection.year === curYear) {
    const selMonthYear = Number.parseInt(selection.month.slice(0, 4), 10)
    const selMonthNum = Number.parseInt(selection.month.slice(5, 7), 10)
    if (curMonthNum > 1 && !(selMonthYear === curYear && selMonthNum === curMonthNum)) {
      yearMonths = curMonthNum - 1
    } else {
      yearMonths = curMonthNum
    }
  }
  const yearEndYm = `${selection.year}-${String(yearMonths).padStart(2, '0')}`
  const yearStartYm = `${selection.year}-01`

  const monthRows: TransactionEssential[] = []
  const yearRows: TransactionEssential[] = []
  const monthCounts: PeriodCounts = { entries: 0, transfersLeftOut: 0, estimated: 0 }
  const yearCounts: PeriodCounts = { entries: 0, transfersLeftOut: 0, estimated: 0 }
  const bothCounts: PeriodCounts = { entries: 0, transfersLeftOut: 0, estimated: 0 }

  for (const row of counted) {
    const ym = entryYearMonth(row.date)
    if (!ym) continue
    const inMonth = ym === selection.month
    const inYear = ym >= yearStartYm && ym <= yearEndYm
    if (!inMonth && !inYear) continue

    const cat =
      row.category_id !== null && row.category_id !== undefined
        ? lookup(row.category_id)
        : undefined
    const isTransfer = row.type === 'transfer' || (cat !== undefined && holdsTransfers(cat, lookup))
    if (isTransfer) {
      bothCounts.transfersLeftOut += 1
      if (inMonth) monthCounts.transfersLeftOut += 1
      if (inYear) yearCounts.transfersLeftOut += 1
      continue
    }

    const est = isEstimatedBaseValue(row, baseCurrency)
    bothCounts.entries += 1
    if (est) bothCounts.estimated += 1
    if (inMonth) {
      monthRows.push(row)
      monthCounts.entries += 1
      if (est) monthCounts.estimated += 1
    }
    if (inYear) {
      yearRows.push(row)
      yearCounts.entries += 1
      if (est) yearCounts.estimated += 1
    }
  }

  const amountOf = (e: TransactionEssential) => txBaseValue(e, baseCurrency)
  const monthFlows = flowsOf(monthRows, amountOf)
  const yearFlows = flowsOf(yearRows, amountOf)

  const income: Money = {
    month: Math.max(0, toCents(monthFlows.income)),
    year: Math.max(0, toCents(yearFlows.income)),
  }

  // Global groups aggregation
  const groupSums = new Map<GroupKey, Money>()
  for (const tpl of GROUP_TEMPLATES) {
    groupSums.set(tpl.key, { month: 0, year: 0 })
  }

  const accumulateGroup = (rows: readonly TransactionEssential[], field: 'month' | 'year') => {
    for (const row of rows) {
      if (row.type !== 'expense') continue
      const cat =
        row.category_id !== null && row.category_id !== undefined
          ? lookup(row.category_id)
          : undefined
      const kind = cat ? (effectiveKind(cat, lookup) ?? 'other') : 'other'
      const gKey = GROUP_OF_KIND[kind]
      const prev = groupSums.get(gKey)!
      prev[field] += toCents(Math.abs(amountOf(row)))
    }
  }
  accumulateGroup(monthRows, 'month')
  accumulateGroup(yearRows, 'year')

  const groups: GroupEntry[] = createBlankGroups().map((g) => {
    const real = groupSums.get(g.key as GroupKey)!
    return {
      ...g,
      real: real.month > 0 || real.year > 0 ? { ...real } : null,
    }
  })

  // User's own categories aggregation (rolled up to top-level parent, top 8 + Other)
  const catSums = new Map<number, { cat: Category; money: Money }>()
  const uncatMoney: Money = { month: 0, year: 0 }

  const accumulateCategory = (rows: readonly TransactionEssential[], field: 'month' | 'year') => {
    for (const row of rows) {
      if (row.type !== 'expense') continue
      const val = toCents(Math.abs(amountOf(row)))
      const top = rootCategory(row.category_id, catById)
      if (!top) {
        uncatMoney[field] += val
        continue
      }
      const existing = catSums.get(top.id)
      if (existing) {
        existing.money[field] += val
      } else {
        catSums.set(top.id, {
          cat: top,
          money: { month: field === 'month' ? val : 0, year: field === 'year' ? val : 0 },
        })
      }
    }
  }
  accumulateCategory(monthRows, 'month')
  accumulateCategory(yearRows, 'year')

  const yearRankByCatId = new Map<number, number>()
  ;[...catSums.values()]
    .sort((a, b) => b.money.year - a.money.year || a.cat.id - b.cat.id)
    .forEach(({ cat }, idx) => {
      yearRankByCatId.set(cat.id, idx)
    })

  const lead: Per = selection.lead ?? 'month'
  const sortedCats = [...catSums.values()].sort(
    (a, b) => b.money[lead] - a.money[lead] || compareText(a.cat.name, b.cat.name)
  )
  const topCats = sortedCats.slice(0, 8)
  const tailMoney: Money = { ...uncatMoney }
  for (const extra of sortedCats.slice(8)) {
    tailMoney.month += extra.money.month
    tailMoney.year += extra.money.year
  }

  const categoryGroups: GroupEntry[] = topCats.map(({ cat, money }) => ({
    key: `cat:${cat.id}`,
    label: cat.name,
    icon: cat.icon ?? cat.name,
    toneRank: yearRankByCatId.get(cat.id),
    typed: null,
    items: [],
    real: money,
  }))
  if (tailMoney.month > 0 || tailMoney.year > 0 || categoryGroups.length === 0) {
    categoryGroups.push({
      key: 'other',
      label: 'Other',
      icon: 'more-horizontal',
      typed: null,
      items: [],
      real: tailMoney.month > 0 || tailMoney.year > 0 ? tailMoney : null,
    })
  }

  const realPeriod: RealPeriod = {
    month: selection.month,
    year: selection.year,
    months: yearMonths,
    rangeLabel:
      selection.year === curYear && curYm.startsWith(`${selection.year}-`)
        ? formatYearRange(selection.year, yearMonths)
        : String(selection.year),
    monthCounts,
    yearCounts,
    bothCounts,
  }

  return {
    income,
    groups,
    categories: categoryGroups,
    realPeriod,
  }
}
