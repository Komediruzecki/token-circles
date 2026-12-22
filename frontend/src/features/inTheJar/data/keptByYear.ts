import { countedInTotals } from '../../../../../shared/dataScope'
import { flowsOf, savedOf } from '../../../../../shared/guidance/flows'
import { categoryLookup, holdsTransfers } from '../../../../../shared/guidance/kinds'
import { txBaseValue } from '../../../core/currency'
import { formatMoneyWhole } from '../../whereItWent/copy'
import type { Category, TransactionEssential } from '../../../types/models'
import type { JarLayer } from '../model'

export interface KeptByYearResult {
  layers: JarLayer[]
  deficitNote: string | null
  deficitNoteHidden: string | null
  sinceYear: number | null
}

function toCents(amount: number): number {
  return Math.round(amount * 100)
}

function currentYearMonth(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

/**
 * Pure deficit-aware kept-by-year stacking:
 * - Uses `countedInTotals` (drops excluded/loan categories) and excludes transfers on both sides.
 * - Drops the current open month so half a month never drags the latest year down.
 * - Keeps at most the last 6 calendar years with entries.
 * - A deficit year (`saved < 0`) takes from the newest positive layers beneath it so the stack
 *   never overstates what was kept. If a deficit wipes out everything beneath it, the core starts
 *   again at the next positive year.
 */
export function keptByYear(
  entries: readonly TransactionEssential[],
  categories: readonly Category[],
  baseCurrency: string,
  now: Date = new Date()
): KeptByYearResult {
  const curYm = currentYearMonth(now)
  const counted = countedInTotals(entries, categories)
  const lookup = categoryLookup(categories)

  const byYear = new Map<number, TransactionEssential[]>()
  for (const row of counted) {
    if (typeof row.date !== 'string' || row.date.length < 7) continue
    const ym = row.date.slice(0, 7)
    if (!/^\d{4}-\d{2}$/.test(ym)) continue
    // Exclude the open current month (and future months)
    if (ym >= curYm) continue
    const cat =
      row.category_id !== null && row.category_id !== undefined
        ? lookup(row.category_id)
        : undefined
    if (row.type === 'transfer' || (cat !== undefined && holdsTransfers(cat, lookup))) continue
    const yr = Number.parseInt(ym.slice(0, 4), 10)
    const bucket = byYear.get(yr)
    if (bucket) bucket.push(row)
    else byYear.set(yr, [row])
  }

  const years = [...byYear.keys()].sort((a, b) => a - b).slice(-6)
  const amountOf = (e: TransactionEssential) => txBaseValue(e, baseCurrency)

  const rawYearly: Array<{ year: number; cents: number }> = years.map((year) => {
    const flows = flowsOf(byYear.get(year)!, amountOf)
    return { year, cents: toCents(savedOf(flows)) }
  })

  const stack: Array<{ year: number; cents: number }> = []
  const deficitNotes: string[] = []
  const deficitNotesHidden: string[] = []

  for (const item of rawYearly) {
    if (item.cents > 0) {
      stack.push({ year: item.year, cents: item.cents })
    } else if (item.cents < 0) {
      let owe = -item.cents
      const touchedYears: number[] = []
      while (owe > 0 && stack.length > 0) {
        const top = stack[stack.length - 1]!
        touchedYears.push(top.year)
        if (top.cents > owe) {
          top.cents -= owe
          owe = 0
        } else {
          owe -= top.cents
          stack.pop()
        }
      }
      if (touchedYears.length > 0) {
        const spentMore = formatMoneyWhole(-item.cents, baseCurrency)
        const target =
          touchedYears.length === 1
            ? String(touchedYears[0])
            : `${touchedYears[touchedYears.length - 1]} to ${touchedYears[0]}`
        deficitNotes.push(
          `${item.year} spent ${spentMore} more than it earned, so it came out of ${target}.`
        )
        deficitNotesHidden.push(
          `${item.year} spent more than it earned, so it came out of ${target}.`
        )
      }
    }
  }

  const layers: JarLayer[] = stack.map((s) => ({
    id: `year-${s.year}`,
    label: String(s.year),
    cents: s.cents,
  }))

  return {
    layers,
    deficitNote: deficitNotes.length > 0 ? deficitNotes[deficitNotes.length - 1]! : null,
    deficitNoteHidden:
      deficitNotesHidden.length > 0 ? deficitNotesHidden[deficitNotesHidden.length - 1]! : null,
    sinceYear: stack.length > 0 ? stack[0]!.year : null,
  }
}
