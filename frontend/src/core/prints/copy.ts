/**
 * Which of the prints' words (prints.messages.ts) a print or the plate under way gets, kept apart
 * from the component so each line is tested as written.
 */
import { formatDate } from '../../../../shared/dateFormat'
import { addMonths } from '../achievements/months'
import { PRINTS } from './prints.messages'
import type { PrintView, ShelfView } from './shelf'

/** "October 2026". */
const monthName = (month: string): string => formatDate(month, 'monthLong')

/** "6 of 12 months", and where a run that stopped got to. */
export function plateTitle(plate: PrintView, view: ShelfView): string {
  if (view.live) return PRINTS.months({ n: plate.months })
  const last = addMonths(plate.from, plate.months - 1)
  return PRINTS.monthsUpTo({ n: plate.months, month: monthName(last) })
}

/** "September 2026 has 2 entries; a month counts once it holds three." */
export function gapLine(gap: NonNullable<ShelfView['gap']>): string {
  const month = monthName(gap.month)
  return gap.entries === 0 ? PRINTS.noEntries({ month }) : PRINTS.tooFew(gap.entries, { month })
}

type Left = Parameters<typeof PRINTS.finish>[0]

/**
 * The line under the plate's count: how many more months finish it while its run is going, or
 * which month stopped the run.
 */
export function plateLine(plate: PrintView, view: ShelfView): string | null {
  if (!view.live) return view.gap ? gapLine(view.gap) : null
  return PRINTS.finish((12 - plate.months) as Left)
}

/** The next plate before any month is on it. */
export function nextStart(plate: PrintView, view: ShelfView): string {
  return view.live ? PRINTS.startsWith({ month: monthName(plate.from) }) : PRINTS.startsNext
}

export const runningLine = (month: string): string => PRINTS.running({ month: monthName(month) })

/** Whether `month` is one of the months on a print or plate. */
export const holdsMonth = (print: PrintView, month: string | null): boolean =>
  month !== null && month >= print.from && month <= addMonths(print.from, print.months - 1)
