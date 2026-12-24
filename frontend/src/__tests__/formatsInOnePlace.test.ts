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
 * What it does not look for: `toFixed`, and a "%" or a currency's sign put beside a number, which move
 * with the texts they stand in (docs/languages.md). Nor a bare `sort()`, which is for keys and dates,
 * and what is called `key` counts as one even where it holds a name.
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
const NO_NAME = new Set(
  'at bought code created currency date day due end ends from id key month next occurrence on period start time week year'.split(
    ' '
  )
)

/** What a name is called. `<` compares numbers too, so what stands beside it has to be one of these. */
const A_NAME = /(?:beneficiary|description|label|name|payee|payor|title)$/i

/** What stands around a value that is compared: `(a.date ?? '')`, `a.paidOn.slice(0, 7)`, `rows[0]!`. */
const AROUND = [
  /\.(?:slice|toISOString|to(?:Locale)?(?:Low|Upp)erCase|trim)\([^()]*\)$/,
  /\)$/,
  /[!?]$/,
  /\[\d+\]$/,
  / (?:\?\?|\|\|) '[^']*'$/,
  / as string$/,
]

function unwrapped(code: string): string {
  const around = AROUND.find((re) => re.test(code))
  return around ? unwrapped(code.replace(around, '')) : code
}

/**
 * What stands before a comparison, by the last word of its name: "date" for `(a.due_date ?? '')`,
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

/** What a call is given, read from after its bracket: "b.date" of `b.date) || a.id - b.id`. */
function givenIn(after: string): string {
  let open = 0
  for (let i = 0; i < after.length; i++) {
    if (after[i] === '(') open++
    if (after[i] === ')' && open-- === 0) return after.slice(0, i)
  }
  return after
}

/** Whether a line sorts names by itself. They go in the order of their letters: compareText. */
function sortsNames(code: string): boolean {
  const parts = code.split('.localeCompare(')
  // One of the two often says it alone: `other.localeCompare(month)`, or a call on a line of its own.
  const byCall = parts
    .slice(0, -1)
    .some((before, i) =>
      [before, givenIn(parts[i + 1]!)].every(
        (value) => !NO_NAME.has(comparedBy(value).toLowerCase())
      )
    )
  // By the letters' codes, where Č comes after Z: `a.name < b.name`.
  const before = code.split(/ [<>]=? (?=[\w(])/).slice(0, -1)
  return byCall || before.some((value) => A_NAME.test(comparedBy(value)))
}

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
  // By the letters' codes, as the database sorts, until the API's lists change too
  // (docs/plans/languages.md, "In the way"). These repeat a query's order, so that both runtimes
  // answer alike. cashFlow.ts and the alerts in householdOrder.ts follow no query: there it only
  // decides between two that are equal.
  'shared/autoCategorize.ts': [/^return a\.name < b\.name \? -1/],
  'shared/billSchedule.ts': [/^\(name\(a\) < name\(b\) \? -1/],
  'shared/cashFlow.ts': [/b\.cents - a\.cents \|\| \(a\.name < b\.name \? -1/],
  'shared/householdOrder.ts': [/^\(name\(a\) < name\(b\) \? -1/],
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
    '.sort(([a], [b]) => a.localeCompare(b))',
    '.localeCompare(b.name)',
    ".localeCompare(b.name ?? '', 'en') || a.id - b.id",
    'rows.sort((a, b) => (a.name < b.name ? -1 : 1))',
    '.sort((a, b) => b.cents - a.cents || (a.payee > b.payee ? 1 : -1))',
    '(name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0) ||',
    "rows.sort((a, b) => ((a.name ?? '') < (b.name ?? '') ? -1 : 1))",
    'rows.sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1))',
    'rows.sort((a, b) => (String(a.name) < String(b.name) ? -1 : 1))',
    'rows.sort((a, b) => (a.name! < b.name! ? -1 : 1))',
    'rows.sort((a, b) => (a.name <= b.name ? -1 : 1))',
    'rows.sort((a, b) => (a.beneficiary < b.beneficiary ? -1 : 1))',
    'rows.sort((a, b) => (a.payor > b.payor ? 1 : -1))',
    '.sort(([name], [other]) => (name < other ? -1 : 1))',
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
    "rows.sort((a, b) => a.date?.localeCompare(b.date ?? '') ?? 0)",
    'rows.sort((a, b) => a.id.localeCompare(b.id))',
    'rows.sort((a, b) => a.period.localeCompare(b.period))',
    'groups.sort(([year], [other]) => year.localeCompare(other))',
    'groups.sort(([month], [other]) => other.localeCompare(month))',
    'rows.sort((a, b) => a.due.localeCompare(b.due) || a.start.localeCompare(b.start))',
    'rows.sort((a, b) => a.week.localeCompare(b.week) || a.time.localeCompare(b.time))',
    "rows.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))",
    'rows.sort((a, b) => a.date.toISOString().localeCompare(b.date.toISOString()))',
    '.localeCompare(b.date) || a.id - b.id',
    ".localeCompare(String(b.due_date ?? ''))",
    'rows.sort((a, b) => (a.date < b.date ? -1 : 1))',
    'if (name.length < NAME_MAX) return name',
    'if (named.size > 0) return label',
    '<label>Name</label>',
    'const byName: Map<string, Named> = new Map()',
    "const note = 'Paid until 2 Jan'",
    'const options: Intl.NumberFormatOptions = {}',
    'const key = name.trim().toLocaleLowerCase()',
  ])('leaves %s alone', (code) => {
    expect(offends(code)).toBe(false)
  })
})
