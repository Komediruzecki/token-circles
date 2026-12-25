/**
 * The months of a print in money: what came in, what was spent, what was kept. Progress says these
 * beside a print and in its month table. Kept apart from shelf.ts, whose shares are all a drawing
 * or a shared image ever sees, so an amount cannot reach either.
 *
 * A "year" on Progress is a print's twelve months in a row, whichever month they start in, so the
 * figures always belong to the drawing beside them.
 *
 * Money is what the Dashboard's totals count (shared/dataScope.ts), in the base currency, added up
 * in cents. Entries are counted all of them, as a tracked month counts them.
 */
import { excludedCategoryIds } from '../../../../shared/dataScope'
import { formatDate } from '../../../../shared/dateFormat'
import { baseAmount } from '../achievements/evaluate'
import { addMonths, monthOf } from '../achievements/months'
import { PRINTS } from './prints.messages'
import type { TotalsCategory } from '../../../../shared/dataScope'
import type { Tx } from '../achievements/evaluate'

/** One month, in cents. */
interface Cents {
  cameIn: number
  spent: number
  entries: number
  perCategory: Map<number, number>
}

export interface MonthsMoney {
  months: ReadonlyMap<string, Cents>
  tracked: ReadonlySet<string>
}

export interface MonthLine {
  /** 'YYYY-MM' */
  month: string
  cameIn: number
  spent: number
  /** Income less spending; below zero for a month in the red. */
  kept: number
  entries: number
  /** It holds enough entries to count (shared/trackedMonths.ts). */
  tracked: boolean
}

export interface Span {
  /** 'YYYY-MM', its first month. */
  from: string
  months: MonthLine[]
  cameIn: number
  spent: number
  kept: number
  entries: number
  /** The category most was spent on. */
  top: { id: number; total: number } | null
}

export interface MoneyInput {
  transactions: ReadonlyArray<
    Pick<Tx, 'date' | 'type' | 'amount' | 'amount_local'> & Partial<Pick<Tx, 'category_id'>>
  >
  trackedMonths: Iterable<string>
  categories: readonly TotalsCategory[]
}

/** Every month's money, in one pass over the entries. */
export function moneyByMonth(input: MoneyInput): MonthsMoney {
  const left = excludedCategoryIds(input.categories)
  const months = new Map<string, Cents>()
  for (const t of input.transactions) {
    const month = monthOf(t.date)
    const at = months.get(month) ?? { cameIn: 0, spent: 0, entries: 0, perCategory: new Map() }
    months.set(month, at)
    at.entries++
    const category = t.category_id ?? null
    if (category !== null && left.has(category)) continue
    const cents = Math.round(Math.abs(baseAmount(t)) * 100)
    if (t.type === 'income') at.cameIn += cents
    else if (t.type === 'deduction') at.cameIn -= cents
    else if (t.type === 'expense') {
      at.spent += cents
      if (category !== null)
        at.perCategory.set(category, (at.perCategory.get(category) ?? 0) + cents)
    }
  }
  return { months, tracked: new Set(input.trackedMonths) }
}

/** `count` months from `from` on. */
export function spanOf(read: MonthsMoney, from: string, count = 12): Span {
  let [cameIn, spent, entries] = [0, 0, 0]
  const perCategory = new Map<number, number>()
  const months = Array.from({ length: count }, (_, i): MonthLine => {
    const month = addMonths(from, i)
    const at = read.months.get(month)
    cameIn += at?.cameIn ?? 0
    spent += at?.spent ?? 0
    entries += at?.entries ?? 0
    for (const [id, cents] of at?.perCategory ?? [])
      perCategory.set(id, (perCategory.get(id) ?? 0) + cents)
    return {
      month,
      cameIn: (at?.cameIn ?? 0) / 100,
      spent: (at?.spent ?? 0) / 100,
      kept: ((at?.cameIn ?? 0) - (at?.spent ?? 0)) / 100,
      entries: at?.entries ?? 0,
      tracked: read.tracked.has(month),
    }
  })
  let top: Span['top'] = null
  for (const [id, cents] of perCategory) {
    if (cents > 0 && (top === null || cents / 100 > top.total)) top = { id, total: cents / 100 }
  }
  return {
    from,
    months,
    cameIn: cameIn / 100,
    spent: spent / 100,
    kept: (cameIn - spent) / 100,
    entries,
    top,
  }
}

/** The month that kept the most, up to `last` when given; null while none kept anything. */
export function bestOf(span: Span, last?: string): { month: string; kept: number } | null {
  let best: { month: string; kept: number } | null = null
  for (const { month, kept } of span.months) {
    if (last !== undefined && month > last) break
    if (kept > 0 && (best === null || kept > best.kept)) best = { month, kept }
  }
  return best
}

const startsInJanuary = (from: string): boolean => from.endsWith('-01')

const twelveMonths = (from: string, shape: 'month' | 'monthLong'): string =>
  startsInJanuary(from)
    ? from.slice(0, 4)
    : PRINTS.span({ from: formatDate(from, shape), to: formatDate(addMonths(from, 11), shape) })

/** "2026", or "June 2025 to May 2026" for twelve months that start in another month. */
export const yearTitle = (from: string): string => twelveMonths(from, 'monthLong')

/** The same where a phone has no room for the months' whole names: "Dec 2025 to Nov 2026". */
export const yearTitleShort = (from: string): string => twelveMonths(from, 'month')

/** The same in a few characters, for an axis or a row: "2026", "2025/26". */
export const yearLabel = (from: string): string =>
  startsInJanuary(from)
    ? from.slice(0, 4)
    : `${from.slice(0, 4)}/${addMonths(from, 11).slice(2, 4)}`
