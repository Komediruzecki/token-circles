/**
 * The day a week starts on, one rule for every grid of days: the Bills calendar, the Dashboard's
 * spending grid and the period picker. It is the person's region's (shared/guidance/region.ts,
 * worked out with the circles): Sunday in the United States, Monday everywhere else, and Monday
 * while the region is not known yet. Bills started on Sunday and the other two on Monday.
 *
 * The region is kept here, not read from core/guidance.ts: the period picker is in every page's
 * header, and the circles' module is far larger than this. guidance.ts tells this module the
 * region each time it works the circles out, and the last one known is kept for the next visit.
 */
import { createSignal } from 'solid-js'

/** 0 for Sunday, 1 for Monday, as Date#getDay and weekdayOf count. */
export type WeekStart = 0 | 1

/** The regions whose weeks start on Sunday. */
const SUNDAY_FIRST = new Set(['US'])

const KEY = 'week_start_region'

function storedRegion(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY)
  } catch {
    return null
  }
}

const [region, setRegion] = createSignal<string | null>(storedRegion())

/** The week start of `region` (a Region id): Monday for one not known. */
export function weekStartOf(regionId: string | null | undefined): WeekStart {
  return regionId && SUNDAY_FIRST.has(regionId) ? 0 : 1
}

/** The person's week start, as last worked out. Reactive. */
export function weekStart(): WeekStart {
  return weekStartOf(region())
}

/** Called with the region each time the circles are worked out. */
export function rememberWeekRegion(regionId: string | null): void {
  if (regionId === region()) return
  setRegion(regionId)
  try {
    if (regionId === null) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, regionId)
  } catch {
    // Kept for this visit only.
  }
}

/** The column, 0 to 6, of a day falling on `weekday` (0 for Sunday) in a week starting `start`. */
export function weekdayColumn(weekday: number, start: WeekStart = weekStart()): number {
  return (((weekday - start) % 7) + 7) % 7
}

/**
 * How many empty cells a month needs after its last day, 0 to 6, so its grid ends on a whole week:
 * for a month of `days` days with the 1st in `column` (weekdayColumn).
 */
export function cellsAfterMonth(column: number, days: number): number {
  return (7 - ((column + days) % 7)) % 7
}

const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

/** The seven weekday names in the order a week starting `start` shows them. */
export function weekdayNames(start: WeekStart = weekStart()): string[] {
  return Array.from({ length: 7 }, (_, i) => SHORT[(start + i) % 7]!)
}
