/**
 * period.ts — the single source of truth for the app's "current period".
 *
 * Every page used to reinvent month/year (or from→to) as local signals with its
 * own month-name arrays and start/end-of-month math. This module replaces all of
 * that: one canonical `Period` object with three modes, plus pure helpers to
 * resolve it to a fetch range, format it, step it, and (de)serialize it to the
 * URL hash. No SolidJS in here — see `core/periodStore.ts` for the reactive glue.
 */

export type PeriodMode = 'month' | 'range' | 'year'

export type PeriodPreset =
  'thisMonth' | 'lastMonth' | 'ytd' | 'last30' | 'last90' | 'all' | 'custom'

export interface Period {
  mode: PeriodMode
  year: number
  /** 0–11, present for `month` mode. */
  month?: number
  /** ISO `YYYY-MM-DD`, present for `range` mode. */
  from?: string
  to?: string
  /** Which quick-pill produced this period (drives pill highlight); `custom` = hand-picked. */
  preset?: PeriodPreset
}

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

export const MONTH_NAMES_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

/** The trimmed pill set (decision: essentials only; custom range lives in the orbit). */
export interface PeriodPill {
  id: Exclude<PeriodPreset, 'custom'>
  label: string
  short: string
  /** What the pill *means*, for the tooltip, when the label is a month name rather than a phrase. */
  title: string
}

/**
 * The quick-period pills, named for the months they land on.
 *
 * The first two used to read "This month" and "Last month", abbreviated to "This mo." and
 * "Last mo." on a phone — which is four syllables of grammar to say a thing the month's own name
 * says in one, and still wide enough to overflow its pill on a narrow screen. "August" and "July"
 * are shorter, and they answer the question the phrase leaves open: someone looking at March who
 * taps "This month" has to already know what month it is now.
 *
 * The wording each one replaces survives as the `title`, so hovering still explains a pill whose
 * label is only a month.
 *
 * A function, not a constant: a constant would capture the month at import and a tab left open
 * across midnight on the 1st would name the wrong one for as long as it stayed open. Call it
 * where it is rendered.
 */
export function periodPills(now: Date = new Date()): PeriodPill[] {
  const previous = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const thisName = MONTH_NAMES[now.getMonth()]!
  const lastName = MONTH_NAMES[previous.getMonth()]!

  return [
    {
      id: 'thisMonth',
      label: thisName,
      short: MONTH_NAMES_SHORT[now.getMonth()]!,
      title: `This month (${thisName})`,
    },
    {
      id: 'lastMonth',
      label: lastName,
      short: MONTH_NAMES_SHORT[previous.getMonth()]!,
      title: `Last month (${lastName})`,
    },
    { id: 'ytd', label: 'Year to date', short: 'YTD', title: 'Year to date' },
    { id: 'last30', label: 'Last 30 days', short: '30D', title: 'Last 30 days' },
    { id: 'last90', label: 'Last 90 days', short: '90D', title: 'Last 90 days' },
    { id: 'all', label: 'All time', short: 'All', title: 'All time' },
  ]
}

const pad2 = (n: number): string => (n < 10 ? `0${n}` : `${n}`)

/** Local-timezone ISO date (`YYYY-MM-DD`) — avoids the UTC off-by-one from toISOString(). */
export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/**
 * Today on the person's calendar, `YYYY-MM-DD`.
 *
 * The browser's local zone is the person's, so this is their date. `toISOString().slice(0, 10)` is
 * the UTC one: east of UTC it is still yesterday for the first hours of every day (00:00-02:00 in
 * CEST), west of UTC it is already tomorrow every evening. The Worker answers with the same date
 * from the zone the app sends it (worker/src/local-date.ts), so the two storage modes agree.
 */
export function localToday(now: Date = new Date()): string {
  return isoDate(now)
}

/** This month on the person's calendar, `YYYY-MM`. */
export function localMonth(now: Date = new Date()): string {
  return localToday(now).slice(0, 7)
}

/**
 * The inverse of `isoDate`: read a stored `YYYY-MM-DD` back as LOCAL midnight.
 *
 * `new Date('2026-09-01')` is specified to parse a bare date as *UTC* midnight, so west of UTC its
 * `.getDate()`/`.getMonth()` report the day before — which is how a date written with `isoDate`
 * comes back as a different month than it went in. Anything comparing a stored wall-clock date
 * against `new Date()` must parse it through here, or the two sides are on different calendars.
 *
 * A longer ISO timestamp is accepted and truncated to its date part, so legacy rows that stored a
 * full `toISOString()` still land on a sane day.
 *
 * Anything that is not a full `YYYY-MM-DD` yields an Invalid Date, matching what `new Date(str)`
 * did for junk so existing `isNaN(getTime())` guards keep working.
 *
 * `unknown` rather than `string` because the callers are reading untyped IndexedDB rows, where a
 * `as string` cast is a claim about the data and not a fact about it. A number or Date reaching
 * `.substring` would throw, and the nearest `catch` returns an empty list — one unparseable row
 * would hide every bill instead of just itself.
 */
export function parseLocalDate(value: unknown): Date {
  const [y, m, d] = String(value).substring(0, 10).split('-').map(Number)
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return new Date(NaN)
  return new Date(y!, m! - 1, d!)
}

function startOfMonth(year: number, month: number): Date {
  return new Date(year, month, 1)
}

function endOfMonth(year: number, month: number): Date {
  return new Date(year, month + 1, 0)
}

function addDays(d: Date, days: number): Date {
  const n = new Date(d)
  n.setDate(n.getDate() + days)
  return n
}

/**
 * Whole-day inclusive span between two ISO dates, counted a calendar day at a time. Dividing the
 * milliseconds between two local midnights by a day's is a fraction across a DST change. This
 * module stays free of imports: it is on the first screen (the entry chunk).
 */
function daySpan(from: string, to: string): number {
  let span = 1
  for (let day = parseLocalDate(from); isoDate(day) < to; day = addDays(day, 1)) span++
  return span
}

// ── Construction ─────────────────────────────────────────────────────────────

/** The default focus period: the current calendar month. */
export function defaultPeriod(now: Date = new Date()): Period {
  return { mode: 'month', year: now.getFullYear(), month: now.getMonth() }
}

export function monthPeriod(year: number, month: number): Period {
  // Normalize overflow/underflow (month -1 → Dec of prior year, etc.).
  const d = new Date(year, month, 1)
  return { mode: 'month', year: d.getFullYear(), month: d.getMonth() }
}

export function yearPeriod(year: number): Period {
  return { mode: 'year', year }
}

/**
 * A whole calendar year, the way the year pill and the year arrows pick it.
 *
 * The current year is Year to date: the rest of it has not happened, and the pill row already has
 * a pill for it. So stepping into this year lands on Year to date rather than on a second period
 * that means the same thing under another name.
 */
export function wholeYear(year: number, now: Date = new Date()): Period {
  return year === now.getFullYear() ? fromPill('ytd', now) : yearPeriod(year)
}

/**
 * The picker's pill for the year on its ring, placed before All time. None for the current year,
 * where Year to date already is that pill.
 */
export function yearPill(
  year: number,
  now: Date = new Date()
): { label: string; title: string } | null {
  if (year === now.getFullYear()) return null
  return { label: `${year}`, title: `All of ${year}, January to December` }
}

/** Build a period from a quick-pill. `custom` is not a pill and returns the default. */
export function fromPill(pill: PeriodPreset, now: Date = new Date()): Period {
  const year = now.getFullYear()
  switch (pill) {
    case 'thisMonth':
      return { mode: 'month', year, month: now.getMonth(), preset: 'thisMonth' }
    case 'lastMonth': {
      const d = new Date(year, now.getMonth() - 1, 1)
      return { mode: 'month', year: d.getFullYear(), month: d.getMonth(), preset: 'lastMonth' }
    }
    case 'ytd':
      return { mode: 'range', year, from: `${year}-01-01`, to: isoDate(now), preset: 'ytd' }
    case 'last30':
      return {
        mode: 'range',
        year,
        from: isoDate(addDays(now, -29)),
        to: isoDate(now),
        preset: 'last30',
      }
    case 'last90':
      return {
        mode: 'range',
        year,
        from: isoDate(addDays(now, -89)),
        to: isoDate(now),
        preset: 'last90',
      }
    case 'all':
      return { mode: 'range', year, from: '1970-01-01', to: isoDate(now), preset: 'all' }
    default:
      return defaultPeriod(now)
  }
}

// ── Resolution ───────────────────────────────────────────────────────────────

/** Every mode resolves to an inclusive ISO date range — the one shape fetches need. */
export function toRange(p: Period, now: Date = new Date()): { from: string; to: string } {
  if (p.mode === 'range') {
    return { from: p.from ?? isoDate(now), to: p.to ?? isoDate(now) }
  }
  if (p.mode === 'year') {
    return { from: `${p.year}-01-01`, to: `${p.year}-12-31` }
  }
  const month = p.month ?? now.getMonth()
  return { from: isoDate(startOfMonth(p.year, month)), to: isoDate(endOfMonth(p.year, month)) }
}

/**
 * `YYYY-MM` for the focus month: the month itself, or the month a year or a range starts in. All
 * time is the exception. Its 1970-01-01 start stands in for "everything" and is no month anyone
 * means, so it resolves to the month it reaches, this month.
 */
export function toYYYYMM(p: Period, now: Date = new Date()): string {
  if (p.mode === 'month') return `${p.year}-${pad2((p.month ?? now.getMonth()) + 1)}`
  const { from, to } = toRange(p, now)
  return (p.preset === 'all' ? to : from).slice(0, 7)
}

/**
 * The one month a monthly page (Budgets, the Dashboard's Spending view) shows for a period. A
 * month is itself. A year or a range carried over from another page is the month in it that is
 * today, when it has today, and otherwise its last month: "2025" opens on December 2025, Year to
 * date on this month. Budgets used to take the month the period starts in, and showed January
 * under a "2025" label.
 */
export function monthIn(p: Period, now: Date = new Date()): Period {
  if (p.mode === 'month') return monthPeriod(p.year, p.month ?? now.getMonth())
  const { from, to } = toRange(p, now)
  const today = isoDate(now)
  const day = from <= today && today <= to ? today : to
  return monthPeriod(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1)
}

/** At most this many monthly bars in a chart of a period. */
export const CHART_MONTHS = 12

/**
 * The dates a chart of monthly bars covers for a period, inclusive. A year is its twelve months; a
 * range is itself, or its last twelve months when it is longer; a month is the twelve months up to
 * it, so the month picked is the last bar; All time is the last twelve months. Nothing past today
 * is asked for in the month that has today. The Dashboard's bars used to be the last twelve months
 * whatever the period, so with 2025 picked a bar opened the month of this year.
 */
export function chartWindow(p: Period, now: Date = new Date()): { from: string; to: string } {
  const today = isoDate(now)
  const range = toRange(p, now)
  let to = p.preset === 'all' ? today : range.to
  const endMonthStart = `${to.slice(0, 7)}-01`
  if (to > today && endMonthStart <= today) to = today
  const end = new Date(`${endMonthStart}T00:00:00`)
  const earliest = isoDate(startOfMonth(end.getFullYear(), end.getMonth() - (CHART_MONTHS - 1)))
  if (p.mode === 'year') return { from: range.from, to }
  if (p.mode === 'range' && p.preset !== 'all' && range.from > earliest) {
    return { from: range.from, to }
  }
  return { from: earliest, to }
}

function formatRange(from: string, to: string): string {
  const a = new Date(`${from}T00:00:00`)
  const b = new Date(`${to}T00:00:00`)
  const sameYear = a.getFullYear() === b.getFullYear()
  const left = `${a.getDate()} ${MONTH_NAMES_SHORT[a.getMonth()]}${sameYear ? '' : ` ${a.getFullYear()}`}`
  const right = `${b.getDate()} ${MONTH_NAMES_SHORT[b.getMonth()]} ${b.getFullYear()}`
  return `${left} – ${right}`
}

/** The months a window of days spans, by name: "March 2025", or "January 2025 to December 2025". */
export function monthSpanLabel(window: { from: string; to: string }): string {
  const name = (iso: string) => `${MONTH_NAMES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`
  const first = name(window.from)
  const last = name(window.to)
  return first === last ? first : `${first} to ${last}`
}

/** Human label: "July 2026", "2026", "Year to date", "12 Jun – 5 Jul 2026". */
export function label(p: Period, now: Date = new Date()): string {
  if (p.mode === 'month') return `${MONTH_NAMES[p.month ?? now.getMonth()]} ${p.year}`
  if (p.mode === 'year') return `${p.year}`
  // range
  switch (p.preset) {
    case 'ytd':
      return 'Year to date'
    case 'last30':
      return 'Last 30 days'
    case 'last90':
      return 'Last 90 days'
    case 'all':
      return 'All time'
    default:
      return p.from && p.to ? formatRange(p.from, p.to) : 'Custom range'
  }
}

// ── Stepping ─────────────────────────────────────────────────────────────────

/** True when the arrows step this period a calendar year at a time. */
function stepsByYear(p: Period): boolean {
  return p.mode === 'year' || p.preset === 'ytd'
}

/**
 * Step forward/back: month by a month, a year (and Year to date) by a year, any other range by its
 * own length.
 */
export function shift(p: Period, dir: -1 | 1, now: Date = new Date()): Period {
  if (stepsByYear(p)) return wholeYear(p.year + dir, now)
  if (p.mode === 'month') {
    // Stepping a month drops any pill highlight (it's no longer "this/last month").
    return { ...monthPeriod(p.year, (p.month ?? 0) + dir), preset: undefined }
  }
  // range
  if (p.preset === 'all' || !p.from || !p.to) return p // "all" doesn't step
  const len = daySpan(p.from, p.to)
  const from = new Date(`${p.from}T00:00:00`)
  const to = new Date(`${p.to}T00:00:00`)
  return {
    mode: 'range',
    year: addDays(from, len * dir).getFullYear(),
    from: isoDate(addDays(from, len * dir)),
    to: isoDate(addDays(to, len * dir)),
    preset: 'custom',
  }
}

/** What the header arrows say they do: "Previous month", "Next year", "Previous period". */
export function stepLabel(p: Period, dir: -1 | 1): string {
  const unit = p.mode === 'month' ? 'month' : stepsByYear(p) ? 'year' : 'period'
  return `${dir === -1 ? 'Previous' : 'Next'} ${unit}`
}

// ── Comparison ───────────────────────────────────────────────────────────────

export function periodsEqual(a: Period, b: Period): boolean {
  if (a.mode !== b.mode) return false
  if (a.mode === 'month') return a.year === b.year && a.month === b.month
  if (a.mode === 'year') return a.year === b.year
  return a.from === b.from && a.to === b.to
}

// ── Hash (de)serialization ───────────────────────────────────────────────────

const PRESET_NAMES: PeriodPreset[] = ['thisMonth', 'lastMonth', 'ytd', 'last30', 'last90', 'all']

/**
 * Serialize into flat query params for the URL hash:
 *   month  → { period: "2026-07" }
 *   year   → { period: "2025" }        (the current year is Year to date, below)
 *   preset → { period: "ytd" }        (any range/month pill)
 *   custom → { from, to }
 */
export function serializePeriod(p: Period): Record<string, string> {
  if (p.preset && p.preset !== 'custom') return { period: p.preset }
  if (p.mode === 'month') return { period: toYYYYMM(p) }
  if (p.mode === 'year') return { period: `${p.year}` }
  if (p.from && p.to) return { from: p.from, to: p.to }
  return {}
}

/** Inverse of serializePeriod; returns null when the params carry no period. */
export function parsePeriod(params: Record<string, string>, now: Date = new Date()): Period | null {
  const raw = params.period
  if (raw) {
    if ((PRESET_NAMES as string[]).includes(raw)) return fromPill(raw as PeriodPreset, now)
    const m = /^(\d{4})-(\d{2})$/.exec(raw)
    if (m) return monthPeriod(Number(m[1]), Number(m[2]) - 1)
    if (/^\d{4}$/.test(raw)) return wholeYear(Number(raw), now)
  }
  if (params.from && params.to) {
    return {
      mode: 'range',
      year: Number(params.from.slice(0, 4)),
      from: params.from,
      to: params.to,
      preset: 'custom',
    }
  }
  return null
}
