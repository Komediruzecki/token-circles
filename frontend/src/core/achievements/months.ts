/** Month arithmetic on 'YYYY-MM' strings. Pure; the input is sliced, never parsed as a Date. */

/** 'YYYY-MM' of an ISO date or datetime string. */
export const monthOf = (date: string): string => date.slice(0, 7)

/**
 * The month `n` months after `month`, on the month's own numbers (shared/calendarMonths.ts
 * shiftMonth reads the same). Kept free of imports: it is on the first screen.
 */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number)
  const index = y * 12 + m - 1 + n
  const year = Math.floor(index / 12)
  return `${year}-${String(index - year * 12 + 1).padStart(2, '0')}`
}

/** Consecutive runs of months, in order. Input may be unsorted and repeat months. */
export function runs(months: Iterable<string>): Array<{ start: string; length: number }> {
  const sorted = [...new Set(months)].sort()
  const out: Array<{ start: string; length: number }> = []
  for (const m of sorted) {
    const last = out[out.length - 1]
    if (last && addMonths(last.start, last.length) === m) last.length++
    else out.push({ start: m, length: 1 })
  }
  return out
}

/** The month in which a run of consecutive months first reached `n`; null if none did. */
export function monthReaching(months: Iterable<string>, n: number): string | null {
  for (const run of runs(months)) if (run.length >= n) return addMonths(run.start, n - 1)
  return null
}

/**
 * Consecutive months ending in `nowMonth`, or in the month before it when the current one is
 * not (yet) in the set: the current month is allowed to be in progress.
 */
export function currentStreak(months: Set<string>, nowMonth: string): number {
  let m = months.has(nowMonth) ? nowMonth : addMonths(nowMonth, -1)
  let n = 0
  while (months.has(m)) {
    n++
    m = addMonths(m, -1)
  }
  return n
}

/**
 * The twelve months Progress's record strip draws, oldest first. It ends where `currentStreak`
 * counts from: this month once it is tracked, else last month, so the run the count names is
 * lit (twelve full months and nothing yet this month read "12 months tracked" over 12 lit
 * tiles, not 11). A run longer than the strip lights every tile.
 */
export function streakStrip(months: Set<string>, nowMonth: string): string[] {
  const end = months.has(nowMonth) ? nowMonth : addMonths(nowMonth, -1)
  return Array.from({ length: 12 }, (_, i) => addMonths(end, i - 11))
}
