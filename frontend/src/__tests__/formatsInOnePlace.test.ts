/**
 * Every number, amount, date and list the app shows is written in one place, in the language of the
 * moment: shared/i18n/format.ts, and shared/dateFormat.ts for dates. Names are sorted there too.
 *
 * Each page had its own date formatter: `toLocaleDateString('en-US')` put the month first, a bare
 * `toLocaleDateString()` wrote the browser's own numeric form, `'default'` and `undefined` followed
 * the browser's language, and most of them read a stored 'YYYY-MM-DD' as midnight UTC, a day early
 * west of Greenwich (first-week test run, B6). Numbers had the same: on a Croatian phone
 * "1.234,56 €" stood in some dialogs, and "€1,234.56" in all the rest. A formatter written into a
 * page again would bring one of those back, and would stay English in every other language, so this
 * reads the source for them.
 *
 * Allowed: reading a time zone or its wall clock, the time of day in the log viewer and the console
 * log, and the mails, which are English until they are translated (docs/plans/languages.md).
 *
 * What it does not look for: `toFixed`, and a "%" or a currency's sign put beside a number. They move
 * with the texts they stand in (docs/languages.md).
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from the repo's
   own source folders, not supplied by anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const REPO = join(import.meta.dirname, '..', '..', '..')

function sources(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      if (name === '__tests__' || name === 'node_modules') continue
      out.push(...sources(path))
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(path)
    }
  }
  return out
}

/** The months' and the days' own names, which monthNames() and weekdayName() have. */
const NAMES =
  '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|' +
  'Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?|(?:Sun|Mon|Tues?|Wed(?:nes)?|Thu(?:rs)?|Fri|Sat(?:ur)?)(?:day)?)'

const FORMATTERS = [
  /\.toLocale(?:Date|Time)?String\(/,
  /\bIntl\.(?:NumberFormat|DateTimeFormat|ListFormat|RelativeTimeFormat|PluralRules|Collator|DisplayNames)\(/,
  /timeFormat\('%b %d/,
  // One alone in its quotes, or several in a row in one text.
  new RegExp(`(['"\`])${NAMES}\\1`),
  new RegExp(`\\b${NAMES}[\\s,|]+${NAMES}\\b`),
]

/** What a date, a code or a key is called, whose order is no language's: `paidOn`, `due_date`. */
const NO_NAME =
  /^(?:at|bought|code|created|currency|date|day|ends|from|key|month|next|occurrence|on)$/i

/** What stands around a value that is compared: `(a.date ?? '')`, `a.paidOn.slice(0, 7)`, `rows[0]!`. */
const AROUND = [/\.slice\([^()]*\)$/, /\)$/, /!$/, /\[\d+\]$/, / (?:\?\?|\|\|) ''$/, / as string$/]

function unwrapped(code: string): string {
  const around = AROUND.find((re) => re.test(code))
  return around ? unwrapped(code.replace(around, '')) : code
}

/**
 * What `.localeCompare(` is asked of, by the last word of its name: "date" for `(a.due_date ?? '')`,
 * "name" for `nameOf(a)`, "a" for a bare `a`.
 */
function comparedBy(before: string): string {
  const said = unwrapped(before)
  const asked = /(\w+)\(\w*$/.exec(said)?.[1]
  const name = asked && !/^(?:String|sort)$/.test(asked) ? asked : /\w*$/.exec(said)![0]
  return name
    .replace(/Of$/, '')
    .split(/_|(?<=[a-z\d])(?=[A-Z])/)
    .at(-1)!
}

/** Whether a line sorts names by itself. They go in the order of their letters: compareText. */
const sortsNames = (code: string): boolean =>
  code
    .split('.localeCompare(')
    .slice(0, -1)
    .some((before) => !NO_NAME.test(comparedBy(before)))

/** Where they are written. */
const THE_PLACE = /^shared\/(?:i18n\/|dateFormat\.ts$)/

/** The cases both runtimes are tested with. */
const TEST_DATA = /^shared\/contract\//

const ALLOWED: Record<string, RegExp[]> = {
  // The browser's zone, sent as X-Time-Zone; nothing is shown.
  'frontend/src/core/apiFetch.ts': [/Intl\.DateTimeFormat\(\)\.resolvedOptions\(\)\.timeZone/],
  // The wall clock in the person's zone, for "today" on the Worker; nothing is shown.
  'shared/calendarDate.ts': [/new Intl\.DateTimeFormat\('en-US', \{/],
  // A time of day, beside the date the shared formatter writes.
  'frontend/src/components/LogViewer.tsx': [/new Date\(log\.timestamp\)\.toLocaleTimeString\(\)/],
  'frontend/src/core/logger.ts': [/new Date\(timestamp\)\.toLocaleTimeString\(\)/],
  // The mails keep their own formats.
  'worker/src/emailTemplates.ts': [
    /new Intl\.NumberFormat\('en-US', \{/,
    /opts\.nextAttempt\.toLocaleDateString\('en-GB'/,
    /const count = \(n: number\) => n\.toLocaleString\('en-US'\)/,
  ],
  // A sentence of its own, translated whole when the bills' texts move.
  'shared/billMissedCopy.ts': [/^const WEEKDAYS = \[/],
  // Groups by their month, day or year, which is all a pair's first part says.
  'shared/guidance/facts.ts': [/\[\.\.\.sums\.byMonth\]\.sort\(/],
  'worker/src/routes/tags.ts': [/^\.sort\(\(\[a\], \[b\]\) => a\.localeCompare\(b\)\)$/],
  'frontend/src/core/storage/handlers/tagRules.ts': [
    /^\.sort\(\(\[a\], \[b\]\) => a\.localeCompare\(b\)\)$/,
  ],
  'frontend/src/features/dashboardRedesign/subscriptionLineLayout.ts': [
    /a\[0\]\.localeCompare\(b\[0\]\)/,
  ],
  'frontend/src/features/loans/loanReview.ts': [/groups\.entries\(\)\]\.sort\(/],
}

const offends = (code: string): boolean =>
  FORMATTERS.some((re) => re.test(code)) || sortsNames(code)

function offenders(dir: string): string[] {
  const found: string[] = []
  for (const file of sources(join(REPO, dir))) {
    const rel = relative(REPO, file)
    if (THE_PLACE.test(rel) || TEST_DATA.test(rel)) continue
    const lines = readFileSync(file, 'utf8').split('\n')
    lines.forEach((line, i) => {
      const code = line.trim()
      if (code.startsWith('*') || code.startsWith('//') || code.startsWith('/*')) return
      if (!offends(code)) return
      if ((ALLOWED[rel] ?? []).some((re) => re.test(code))) return
      found.push(`${rel}:${i + 1}: ${code}`)
    })
  }
  return found
}

describe('numbers, dates, lists and names go through the one formatter', () => {
  it('in the app', () => {
    expect(offenders('frontend/src')).toEqual([])
  })

  it('on the Worker and in shared code', () => {
    expect([...offenders('worker/src'), ...offenders('shared')]).toEqual([])
  })

  it.each([
    "const total = amount.toLocaleString('en-US', { minimumFractionDigits: 2 })",
    'const day = new Date(row.date).toLocaleDateString()',
    "const money = new Intl.NumberFormat('en-US', { style: 'currency', currency })",
    "const and = new Intl.ListFormat('en', { type: 'conjunction' })",
    'rows.sort((a, b) => a.name.localeCompare(b.name))',
    "rows.sort((a, b) => (a.category_name || '').localeCompare(b.category_name || ''))",
    'rows.sort((a, b) => a.payee.localeCompare(b.payee))',
    'rows.sort((a, b) => a.description.localeCompare(b.description))',
    'rows.sort((a, b) => a.date.localeCompare(b.date) || a.payee.localeCompare(b.payee))',
    'rows.sort((a, b) => a.days_until - b.days_until || nameOf(a).localeCompare(nameOf(b)))',
    'names.sort((a, b) => a.localeCompare(b))',
    '.localeCompare(b.name)',
    "const MONTHS = ['Jan', 'Feb', 'Mar']",
    'const MONTHS = ["Jan", "Feb"]',
    "const MONTHS = { 1: 'January', 2: 'February' }",
    "const MONTHS = 'Jan Feb Mar'.split(' ')",
    "return `${day} ${SHORT_MONTHS[month] ?? 'Jan'}`",
    "'January',",
    "'Thu',",
  ])('would catch %s', (code) => {
    expect(offends(code)).toBe(true)
  })

  it.each([
    'rows.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)',
    "rows.sort((a, b) => (b.target_date ?? '').localeCompare(a.target_date ?? ''))",
    'rows.sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)))',
    'rows.sort((a, b) => (b.start_date as string).localeCompare(a.start_date as string))',
    'rows.sort((a, b) => b.paidOn.slice(0, 7).localeCompare(a.paidOn.slice(0, 7)))',
    'rows.sort((a, b) => a.missed!.occurrence.localeCompare(b.missed!.occurrence))',
    'rows.sort((a, b) => createdAt(b).localeCompare(createdAt(a)))',
    'rows.sort((a, b) => currencyOf(a).localeCompare(currencyOf(b)) || a.amount - b.amount)',
    "const note = 'Paid until 2 Jan'",
    'const options: Intl.NumberFormatOptions = {}',
    'const key = name.trim().toLocaleLowerCase()',
  ])('leaves %s alone', (code) => {
    expect(offends(code)).toBe(false)
  })
})
