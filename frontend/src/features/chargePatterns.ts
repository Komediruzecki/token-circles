/**
 * What both scans of a person's charges read them by: merchant text normalised, days, cadences,
 * and the amount a run of charges keeps to. The subscription scan (subscriptionDetection.ts) names
 * what it finds from the catalogue and the brand registry; the recurring-payment finder
 * (recurringPayments.ts) finds what has no name there. Pure, no signals and no fetching.
 */

import { addCalendarMonths } from '../../../shared/calendarMonths'

export type DetectedFrequency = 'weekly' | 'biweekly' | 'monthly' | 'yearly'

// A charge's day is carried as the milliseconds of its UTC midnight (parseDay): a count of days in
// disguise, with no zone and no DST, so a week later is seven DAY_MS on, and toIsoDate reads the
// same YYYY-MM-DD back. Never mix one with Date.now() or a local Date.
export const DAY_MS = 24 * 60 * 60 * 1000

// The bill payments matcher reads payees the same way, in both runtimes (shared/payeeText.ts).
export { normalizeMerchantText } from '../../../shared/payeeText'

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

/** Bucket a median day-gap into a bill frequency; null = no clear cadence. */
export function cadenceFromGapDays(gap: number): DetectedFrequency | null {
  if (gap >= 5 && gap <= 9) return 'weekly'
  if (gap >= 11 && gap <= 17) return 'biweekly'
  if (gap >= 24 && gap <= 38) return 'monthly'
  if (gap >= 330 && gap <= 400) return 'yearly'
  return null
}

export function parseDay(date: string): number {
  return new Date(`${date.slice(0, 10)}T00:00:00Z`).getTime()
}

export function toIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

/** Whole days from one charge's day to another's, as parseDay carries them. */
export function dayGap(fromMs: number, toMs: number): number {
  return (toMs - fromMs) / DAY_MS
}

/**
 * The day `periods` periods of `frequency` after `dateMs`. A month or a year lands on the last day
 * of a shorter month: 31 January plus a month is 28 February, where setUTCMonth() overflowed to
 * 3 March, and 29 February plus a year is 28 February.
 */
export function addPeriod(dateMs: number, frequency: DetectedFrequency, periods = 1): number {
  if (frequency === 'weekly') return dateMs + 7 * periods * DAY_MS
  if (frequency === 'biweekly') return dateMs + 14 * periods * DAY_MS
  if (!Number.isFinite(dateMs)) return NaN
  const months = (frequency === 'monthly' ? 1 : 12) * periods
  return parseDay(addCalendarMonths(toIsoDate(dateMs), months))
}

export interface GroupTxn {
  amount: number
  dateMs: number
  date: string
  currency: string | null
  raw: string
  /** The transaction's id, when the row has one: the evidence links to it. */
  id?: number
  /** The account it was paid from, when the row says. */
  accountId?: number
}

export const sameAmount = (a: number, ref: number): boolean =>
  Math.abs(a - ref) <= Math.max(0.5, ref * 0.05)

/** The share of the gaps between the charges that must have the run's cadence to call it steady. */
export const STEADY_SHARE = 3 / 4

/**
 * The recurring-amount evidence within a group: cluster charges by amount and
 * pick the cluster that looks like the plan — the one holding the most recent
 * charge when it repeats, else the largest repeating cluster. Returns null when
 * no amount repeats (one-off shopping, or a single charge). This keeps a real
 * "AMAZON PRIME 8.99" cadence detectable amid unrelated "AMAZON.DE" orders that
 * share the group, and follows price changes once the new price has recurred.
 *
 * A cluster keeps to one currency: 75 in kuna and 75 in euros are the same number, not the same
 * price, so charges in two currencies never make one run.
 */
export function pickAmountCluster<T extends GroupTxn>(
  txns: T[],
  opts: { preferSteady?: boolean } = {}
): T[] | null {
  if (txns.length < 2) return null
  const currencyOf = (t: T) => t.currency ?? ''
  const byAmount = [...txns].sort(
    (a, b) => currencyOf(a).localeCompare(currencyOf(b)) || a.amount - b.amount
  )
  const clusters: T[][] = []
  for (const txn of byAmount) {
    const last = clusters[clusters.length - 1]
    if (
      last &&
      currencyOf(last[0]) === currencyOf(txn) &&
      sameAmount(txn.amount, median(last.map((t) => t.amount)))
    ) {
      last.push(txn)
    } else {
      clusters.push([txn])
    }
  }
  const repeating = clusters.filter((c) => c.length >= 2)
  if (repeating.length === 0) return null
  const lastMs = (c: readonly T[]) => Math.max(...c.map((t) => t.dateMs))
  const latestMs = Math.max(...txns.map((t) => t.dateMs))
  const withLatest = repeating.find((c) => c.some((t) => t.dateMs === latestMs))
  // With `preferSteady`, a run of three or more charges on a steady cadence wins over the cluster
  // holding the latest charge, unless that cluster carries the run on at a new price: it starts
  // after the run ends, and every gap from the run's last charge on has the run's cadence. A run
  // that stopped while the name kept charging (more than RUNNING_PERIODS before the latest charge)
  // is an old price and does not win. A small
  // monthly store charge used to lose to two card purchases at a similar price paid through the
  // same wallet. Only the named scan asks for it: the name is evidence already, while the
  // recurring-payment finder would find a steady run by chance in a year of supermarket receipts.
  if (opts.preferSteady) {
    const steady = repeating
      .filter((c) => c.length >= 3 && runIsSteady(c) && stillRunning(c, latestMs))
      .sort((a, b) => lastMs(b) - lastMs(a) || b.length - a.length)[0]
    if (steady && steady !== withLatest && !(withLatest && carriesOn(steady, withLatest))) {
      return [...steady].sort((a, b) => a.dateMs - b.dateMs)
    }
  }
  const best =
    withLatest ?? repeating.sort((a, b) => b.length - a.length || lastMs(b) - lastMs(a))[0]
  return [...best].sort((a, b) => a.dateMs - b.dateMs)
}

/** Each cadence's period, in days. */
export const PERIOD_DAYS: Record<DetectedFrequency, number> = {
  weekly: 7,
  biweekly: 14,
  monthly: 30,
  yearly: 365,
}

/** A run still runs while its last charge is at most this many periods before the latest one. */
export const RUNNING_PERIODS = 1.5

/** Whether a steady run's last charge is at most RUNNING_PERIODS periods before `latestMs`. */
export function stillRunning(run: readonly GroupTxn[], latestMs: number): boolean {
  const gaps = gapDays([...run].sort((a, b) => a.dateMs - b.dateMs))
  const cadence = gaps.length > 0 ? cadenceFromGapDays(median(gaps)) : null
  if (cadence === null) return false
  const lastMs = Math.max(...run.map((t) => t.dateMs))
  return latestMs - lastMs <= RUNNING_PERIODS * PERIOD_DAYS[cadence] * DAY_MS
}

/** Whether `next` carries `run` on: it starts after `run` ends, at `run`'s cadence throughout. */
export function carriesOn(run: readonly GroupTxn[], next: readonly GroupTxn[]): boolean {
  const before = [...run].sort((a, b) => a.dateMs - b.dateMs)
  const after = [...next].sort((a, b) => a.dateMs - b.dateMs)
  if (after[0].dateMs <= before[before.length - 1].dateMs) return false
  const runGaps = gapDays(before)
  const cadence = runGaps.length > 0 ? cadenceFromGapDays(median(runGaps)) : null
  const gaps = gapDays([before[before.length - 1], ...after])
  return cadence !== null && gaps.length > 0 && gaps.every((g) => cadenceFromGapDays(g) === cadence)
}

/** Whether a run of charges keeps to a cadence: the median gap has one, and most gaps share it. */
export function runIsSteady(run: readonly GroupTxn[]): boolean {
  const gaps = gapDays([...run].sort((a, b) => a.dateMs - b.dateMs))
  const cadence = gaps.length > 0 ? cadenceFromGapDays(median(gaps)) : null
  return isSteady(gaps, cadence)
}

/** The day-gaps between consecutive charges (sorted by day), skipping same-day and next-day pairs. */
export function gapDays(txns: readonly GroupTxn[]): number[] {
  const gaps: number[] = []
  for (let i = 1; i < txns.length; i++) {
    const gap = (txns[i].dateMs - txns[i - 1].dateMs) / DAY_MS
    if (gap >= 2) gaps.push(gap)
  }
  return gaps
}

/** How many of `gaps` have `cadence`: none when there is no cadence. */
export function steadyGaps(gaps: readonly number[], cadence: DetectedFrequency | null): number {
  if (cadence === null) return 0
  return gaps.filter((gap) => cadenceFromGapDays(gap) === cadence).length
}

/** Whether a run's gaps keep to its cadence: at least STEADY_SHARE of them have it. */
export function isSteady(gaps: readonly number[], cadence: DetectedFrequency | null): boolean {
  return (
    cadence !== null && gaps.length > 0 && steadyGaps(gaps, cadence) >= gaps.length * STEADY_SHARE
  )
}

/** One charge a find was built from, as the scan shows it. */
export interface EvidenceCharge {
  id?: number
  date: string
  amount: number
  currency: string | null
  accountId?: number
  description: string
}

/**
 * What a find was built from, so a person can judge it: the charges behind its price and cadence,
 * oldest first, the days between them, the range of their amounts, and how many charges to the
 * same name were left out at other amounts (one-off orders beside a plan, say).
 */
export interface ChargeEvidence {
  charges: EvidenceCharge[]
  /** The days between the charges, and how many of those gaps have the cadence. Null for one charge. */
  gaps: { fewest: number; median: number; most: number; steady: number; count: number } | null
  amounts: { lowest: number; highest: number }
  leftOut: number
}

/** A row's id and account, as the evidence keeps them: only those the row has. */
export function idsOf(txn: { id?: number | null; account_id?: number | null }): {
  id?: number
  accountId?: number
} {
  return {
    ...(Number.isInteger(txn.id) ? { id: Number(txn.id) } : {}),
    ...(Number.isInteger(txn.account_id) ? { accountId: Number(txn.account_id) } : {}),
  }
}

const cents = (n: number) => Math.round(n * 100) / 100

/** The evidence for a run picked out of `all` the charges to one name, read at `cadence`. */
export function chargeEvidence(
  run: readonly GroupTxn[],
  all: readonly GroupTxn[],
  cadence: DetectedFrequency | null
): ChargeEvidence {
  const gaps = gapDays(run)
  const amounts = run.map((t) => t.amount)
  return {
    charges: run.map((t) => ({
      ...(t.id === undefined ? {} : { id: t.id }),
      date: t.date,
      amount: cents(t.amount),
      currency: t.currency,
      ...(t.accountId === undefined ? {} : { accountId: t.accountId }),
      description: t.raw,
    })),
    gaps:
      gaps.length === 0
        ? null
        : {
            fewest: Math.min(...gaps),
            median: median(gaps),
            most: Math.max(...gaps),
            steady: steadyGaps(gaps, cadence),
            count: gaps.length,
          },
    amounts: { lowest: cents(Math.min(...amounts)), highest: cents(Math.max(...amounts)) },
    leftOut: all.length - run.length,
  }
}

/** The next charge after `lastMs` at `frequency`, rolled forward so it is never before today. */
export function nextDueDate(lastMs: number, frequency: DetectedFrequency, todayMs: number): string {
  // Each period counted from the last charge, so a charge on the 31st that a short month moved to
  // the 28th is back on the 31st the month after.
  let periods = 1
  let dueMs = addPeriod(lastMs, frequency)
  while (dueMs < todayMs) dueMs = addPeriod(lastMs, frequency, ++periods)
  return toIsoDate(dueMs)
}

/** The currency most of the charges are in, or null when none says. */
export function commonCurrency(txns: readonly GroupTxn[]): string | null {
  const counts = new Map<string, number>()
  for (const t of txns) {
    if (t.currency) counts.set(t.currency, (counts.get(t.currency) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}
