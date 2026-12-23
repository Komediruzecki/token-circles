/**
 * A calendar date is the person's own date, never one read off UTC.
 *
 * Today, a due date, a month, a day boundary, a reminder, a missed payment: each is the date on the
 * person's calendar. `new Date().toISOString().slice(0, 10)` reads like today and is the UTC date:
 * at 00:30 in Zagreb it is still yesterday, and every evening in Pago Pago it is already tomorrow.
 * `new Date('2026-11-04')` is midnight UTC, which west of Greenwich is the 3rd. The Worker's clock
 * is UTC, so there a local getter is a UTC one too, and SQLite's date('now') is UTC's date.
 *
 * This reads the source of the app, the Worker and the shared code for those shapes and fails on
 * any line that is not on the lists below. It reads the TypeScript syntax tree, not the text, so a
 * chain split over lines, optional chaining (`?.slice`), a template literal or a comment before the
 * code changes nothing. ESLint covers only frontend/ (the Worker and shared/ have no config), which
 * is why the tree is read here. SQL is read in string literals and in migrations after 0062. The
 * rules, and the helpers to use instead, are in .claude/skills/calendar-dates/SKILL.md.
 *
 * Every exemption names one line and why:
 * - INSTANTS: the value is a moment (a created_at, an expiry, a log stamp, a run of the cron),
 *   which is UTC by design.
 * - UTC_CARRIERS: a date carried in UTC on purpose, the wall clock of shared/calendarDate.ts, the
 *   Excel serial of shared/importDate.ts and the charge days of chargePatterns.ts. There a UTC
 *   field or a UTC midnight only carries the y/m/d. Day and month arithmetic itself is
 *   shared/calendarMonths.ts, in integers, and needs no exception.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from the repo's
   own source folders, not supplied by anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const REPO = join(import.meta.dirname, '..', '..', '..')

/** Where calendar dates are made. shared/contract is test scenarios, run on UTC in both runtimes. */
const ROOTS = ['frontend/src', 'worker/src', 'worker/migrations', 'shared']
const SKIPPED = ['shared/contract/']

/**
 * Migrations up to this one ran on dev and prod before the guard, and a merged migration is never
 * edited (AGENTS.md), so the guard reads the ones after it. 0058 compares date(created_at), the UTC
 * day of an instant, in a one-off repair that has already run.
 */
const LAST_MIGRATION_BEFORE_GUARD = 62
const migrationNumber = (file: string): number | null => {
  const match = /^worker\/migrations\/(\d{4})_/.exec(file)
  return match ? Number(match[1]) : null
}

type RuleId =
  | 'iso-cut'
  | 'local-midnight-iso'
  | 'utc-fields'
  | 'utc-build'
  | 'date-parse'
  | 'sql-today'
  | 'instant-cut'
  | 'day-ms'
  | 'month-setter'
  | 'worker-clock'

const WHAT: Record<RuleId, string> = {
  'iso-cut': 'toISOString() cut to a date or month is the UTC one: use localToday() or isoDate()',
  'local-midnight-iso':
    'local midnight written as an instant lands on the day before east of UTC: keep YYYY-MM-DD',
  'utc-fields': 'a calendar field read or set in UTC: keep the date a YYYY-MM-DD string',
  'utc-build': "Date.UTC makes a UTC moment, not the person's day: use shared/calendarMonths.ts",
  'date-parse':
    'a date-only string parsed by Date is midnight UTC: split y/m/d (calendarDay, parseLocalDate)',
  'sql-today': "SQLite's clock is UTC: bind the person's date from JS instead",
  'instant-cut':
    "an instant cut to its UTC day: read it in the person's zone (dayOfMoment, dayOfInstant)",
  'day-ms':
    'days counted in milliseconds slip an hour across a DST change: use addDays or daysBetween',
  'month-setter':
    'a month or year moved with a setter overflows (31 Jan + 1 is 3 Mar): use addCalendarMonths',
  'worker-clock':
    "the Worker's local clock is UTC: read the person's date with localToday(c) or calendarDateIn",
}

/** A line of the source that breaks a rule. */
interface Hit {
  file: string
  rule: RuleId
  /** The source line the shape starts on, trimmed. */
  line: string
  /** The shape itself, its whitespace collapsed: a chain over several lines reads as one. */
  text: string
  at: string
}

/** One line that may break one rule, and why. `line` is part of the line's text or the shape's. */
interface Exemption {
  file: string
  rule: RuleId
  line: string
  why: string
}

const INSTANTS: Exemption[] = [
  {
    file: 'worker/src/once.ts',
    rule: 'day-ms',
    line: 'const KEPT_MS = 24 * 60 * 60 * 1000;',
    why: 'how long the answer to a create can be given again, measured on sent_at, an instant',
  },
  {
    file: 'frontend/src/core/keptInBrowser.ts',
    rule: 'day-ms',
    line: 'export const ASK_AGAIN_AFTER_MS = 24 * 60 * 60 * 1000',
    why: 'the least time between two asks to keep the data: 24 hours from one instant, not a calendar day',
  },
  {
    file: 'worker/src/weekOne.ts',
    rule: 'day-ms',
    line: 'const DAY_MS = 24 * 60 * 60 * 1000;',
    why: 'the length of the window after an import, measured on created_at, an instant',
  },
  {
    file: 'worker/src/weekOne.ts',
    rule: 'day-ms',
    line: 'sqliteInstant(new Date(now.getTime() - FIRST_IMPORT_NEWS_DAYS * DAY_MS))',
    why: 'two runs of the cron back from now, compared with created_at, an instant',
  },
  {
    file: 'frontend/src/core/logger.ts',
    rule: 'day-ms',
    line: 'const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000)',
    why: 'the log stats count the last 24 hours of log stamps, instants',
  },
  {
    file: 'frontend/src/core/logger.ts',
    rule: 'day-ms',
    line: 'const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)',
    why: 'the log stats count the last 7 times 24 hours of log stamps, instants',
  },
  {
    file: 'worker/migrations/0064_transaction_key_tombstones.sql',
    rule: 'sql-today',
    line: "VALUES (OLD.profile_id, OLD.client_key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));",
    why: 'when a keyed row was deleted, a full UTC instant to the millisecond; nothing reads a day from it',
  },
]

const UTC_CARRIERS: Exemption[] = [
  {
    file: 'shared/dateFormat.ts',
    rule: 'utc-fields',
    line: 'format.format(new Date(0).setUTCFullYear(day.year, day.month - 1, day.day))',
    why: 'a calendar day carried to Intl in UTC, for a format that writes in UTC: the same y/m/d in and out',
  },
  {
    file: 'shared/dateFormat.ts',
    rule: 'month-setter',
    line: 'format.format(new Date(0).setUTCFullYear(day.year, day.month - 1, day.day))',
    why: 'sets year, month and day of a day that exists (calendarDay) at once, so nothing overflows',
  },
  {
    file: 'shared/calendarDate.ts',
    rule: 'month-setter',
    line: 'wall.setUTCFullYear(parts.year!, parts.month! - 1, parts.day!);',
    why: "wallClockIn writes the wall clock of the person's zone into a Date's UTC fields",
  },
  {
    file: 'shared/calendarDate.ts',
    rule: 'utc-fields',
    line: 'wall.setUTCFullYear(parts.year!, parts.month! - 1, parts.day!);',
    why: "wallClockIn writes the wall clock of the person's zone into a Date's UTC fields",
  },
  {
    file: 'shared/calendarDate.ts',
    rule: 'iso-cut',
    line: 'return wallClockIn(timeZone, now).toISOString().slice(0, 10);',
    why: "the UTC date of wallClockIn's Date is the date in the person's zone",
  },
  {
    file: 'shared/importDate.ts',
    rule: 'day-ms',
    line: 'const date = new Date(Math.round((value - 25569) * 86400 * 1000));',
    why: 'an Excel serial is a count of days with no zone, read as y/m/d through UTC',
  },
  {
    file: 'shared/importDate.ts',
    rule: 'utc-fields',
    line: 'return format(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());',
    why: 'the y/m/d of the Excel serial just read through UTC',
  },
  {
    file: 'frontend/src/features/chargePatterns.ts',
    rule: 'day-ms',
    line: 'export const DAY_MS = 24 * 60 * 60 * 1000',
    why: "a charge's day is carried as the ms of its UTC midnight, a day count with no DST",
  },
  {
    file: 'frontend/src/features/chargePatterns.ts',
    rule: 'date-parse',
    line: 'return new Date(`${date.slice(0, 10)}T00:00:00Z`).getTime()',
    why: "parseDay turns a YYYY-MM-DD into the ms of its UTC midnight, the charge day's carrier",
  },
  {
    file: 'frontend/src/features/chargePatterns.ts',
    rule: 'iso-cut',
    line: 'return new Date(ms).toISOString().slice(0, 10)',
    why: 'toIsoDate prints the YYYY-MM-DD a UTC-midnight day number carries',
  },
  {
    file: 'frontend/src/features/chargePatterns.ts',
    rule: 'day-ms',
    line: 'return (toMs - fromMs) / DAY_MS',
    why: 'dayGap: whole days between two UTC-midnight day numbers',
  },
  {
    file: 'frontend/src/features/chargePatterns.ts',
    rule: 'day-ms',
    line: "if (frequency === 'weekly') return dateMs + 7 * periods * DAY_MS",
    why: 'addPeriod: a week on, on a UTC-midnight day number',
  },
  {
    file: 'frontend/src/features/chargePatterns.ts',
    rule: 'day-ms',
    line: "if (frequency === 'biweekly') return dateMs + 14 * periods * DAY_MS",
    why: 'addPeriod: two weeks on, on a UTC-midnight day number',
  },
  {
    file: 'frontend/src/features/chargePatterns.ts',
    rule: 'day-ms',
    line: 'return latestMs - lastMs <= RUNNING_PERIODS * PERIOD_DAYS[cadence] * DAY_MS',
    why: 'stillRunning: periods counted on UTC-midnight day numbers',
  },
  {
    file: 'frontend/src/features/chargePatterns.ts',
    rule: 'day-ms',
    line: 'const gap = (txns[i].dateMs - txns[i - 1].dateMs) / DAY_MS',
    why: 'gapDays: whole days between two UTC-midnight day numbers',
  },
]

const EXEMPT = [...INSTANTS, ...UTC_CARRIERS]

// ---- Reading the syntax tree ---------------------------------------------------------------------

/** The expression under parentheses, `!`, `as` and `satisfies`. */
function bare(node: ts.Expression): ts.Expression {
  let e = node
  while (
    ts.isParenthesizedExpression(e) ||
    ts.isNonNullExpression(e) ||
    ts.isAsExpression(e) ||
    ts.isTypeAssertionExpression(e) ||
    ts.isSatisfiesExpression(e)
  ) {
    e = e.expression
  }
  return e
}

/** `slice` for `x.slice(...)` and `x?.slice(...)`, `f` for `f(...)`. */
function calleeName(call: ts.CallExpression): string | undefined {
  const callee = bare(call.expression)
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text
  if (ts.isIdentifier(callee)) return callee.text
  return undefined
}

/** `x` for `x.slice(...)`. */
function receiverOf(call: ts.CallExpression): ts.Expression | undefined {
  const callee = bare(call.expression)
  return ts.isPropertyAccessExpression(callee) ? bare(callee.expression) : undefined
}

const isNamed = (node: ts.Expression, name: string): boolean =>
  ts.isIdentifier(bare(node)) && (bare(node) as ts.Identifier).text === name

const isDateNew = (node: ts.Expression): node is ts.NewExpression =>
  ts.isNewExpression(node) && isNamed(node.expression, 'Date')

/** `Date.now()`. */
const isDateNow = (node: ts.Expression): boolean => {
  const e = bare(node)
  return ts.isCallExpression(e) && calleeName(e) === 'now' && isNamed(receiverOf(e)!, 'Date')
}

/** `new Date()` or `new Date(Date.now())`: this runtime's clock. */
const isClockNow = (node: ts.Expression): boolean => {
  const e = bare(node)
  if (!isDateNew(e)) return false
  const args = e.arguments ?? ts.factory.createNodeArray()
  return args.length === 0 || (args.length === 1 && isDateNow(args[0]!))
}

function numberOf(node: ts.Expression | undefined): number | undefined {
  if (!node) return undefined
  const e = bare(node)
  if (ts.isNumericLiteral(e)) return Number(e.text.replace(/_/g, ''))
  if (
    ts.isPrefixUnaryExpression(e) &&
    e.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(e.operand)
  ) {
    return -Number(e.operand.text.replace(/_/g, ''))
  }
  return undefined
}

function stringOf(node: ts.Expression | undefined): string | undefined {
  if (!node) return undefined
  const e = bare(node)
  return ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e) ? e.text : undefined
}

/** `created_at` for `row.created_at`, `row?.created_at`, `String(row.created_at)`, `x ?? ''`. */
function lastName(node: ts.Expression | undefined): string | undefined {
  if (!node) return undefined
  const e = bare(node)
  if (ts.isIdentifier(e)) return e.text
  if (ts.isPropertyAccessExpression(e)) return e.name.text
  if (ts.isElementAccessExpression(e)) return stringOf(e.argumentExpression)
  if (ts.isCallExpression(e) && calleeName(e) === 'String' && e.arguments.length === 1) {
    return lastName(e.arguments[0])
  }
  if (
    ts.isBinaryExpression(e) &&
    (e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
      e.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  ) {
    return lastName(e.left)
  }
  return undefined
}

/** A name that holds an instant: created_at, updatedAt, timestamp, stamp. */
const INSTANT_NAME = /(?:_at|At|[tT]imestamp|[sS]tamp|_ts)$/
/** A name that holds a date-only string: date, due_date, from, start, resumed_on, month. */
const DATE_NAMES = new Set(['date', 'day', 'due', 'today', 'from', 'to', 'start', 'end', 'month'])
const DATE_SUFFIX = /(?:_date|_day|_on|_due|_month|Date|Day|Due|From|Start|End|Month)$/

const isInstantName = (name: string | undefined): boolean => !!name && INSTANT_NAME.test(name)
const isDateName = (name: string | undefined): boolean =>
  !!name && (DATE_NAMES.has(name) || DATE_SUFFIX.test(name)) && !INSTANT_NAME.test(name)

/**
 * Where the date starts in the string `node` makes, when it is an instant written as ISO text:
 * `x.toISOString()` (0), `JSON.stringify(new Date())` (1, after its quote), the same through
 * `String()`, `${...}` or a `replace` that keeps the time, and a name assigned one of those.
 */
function isoStart(node: ts.Expression, isoNames: ReadonlyMap<string, number>): number | undefined {
  const e = bare(node)
  if (ts.isIdentifier(e)) return isoNames.get(e.text)
  if (ts.isTemplateExpression(e)) {
    const [span] = e.templateSpans
    return e.head.text === '' && e.templateSpans.length === 1 && span!.literal.text === ''
      ? isoStart(span!.expression, isoNames)
      : undefined
  }
  if (!ts.isCallExpression(e)) return undefined
  const name = calleeName(e)
  const receiver = receiverOf(e)
  if ((name === 'toISOString' || name === 'toJSON') && receiver && e.arguments.length === 0)
    return 0
  if (name === 'stringify' && receiver && isNamed(receiver, 'JSON')) {
    return e.arguments[0] && isDateNew(bare(e.arguments[0])) ? 1 : undefined
  }
  if (name === 'String' && !receiver && e.arguments.length === 1) {
    return isoStart(e.arguments[0]!, isoNames)
  }
  if ((name === 'replace' || name === 'replaceAll') && receiver && stringOf(e.arguments[1])) {
    return isoStart(receiver, isoNames)
  }
  return undefined
}

/** The [start, end) a slice, substring or substr call takes, end Infinity for the rest. */
function cutOf(call: ts.CallExpression, length: number): [number, number] | undefined {
  const name = calleeName(call)
  const [first, second] = call.arguments
  const start = first === undefined ? 0 : numberOf(first)
  if (start === undefined) return undefined
  const rest = second === undefined ? Infinity : numberOf(second)
  if (rest === undefined) return undefined
  if (name === 'substr') return [start, start + rest]
  if (name === 'slice') return [start, rest < 0 ? length + rest : rest]
  if (name === 'substring') return [start, Math.max(0, rest)]
  return undefined
}

const CUTS = new Set(['slice', 'substring', 'substr'])

/** Whether `call` cuts a date, a month or a year out of ISO text whose date starts at `start`. */
function cutsDate(call: ts.CallExpression, start: number): boolean {
  const name = calleeName(call)
  if (name === 'split') {
    const by = call.arguments[0] && bare(call.arguments[0])
    return (
      (by !== undefined && stringOf(by) === 'T') ||
      (by !== undefined && ts.isRegularExpressionLiteral(by) && by.text.includes('T'))
    )
  }
  if (name === 'replace' || name === 'replaceAll') {
    const by = call.arguments[0] && bare(call.arguments[0])
    const with_ = stringOf(call.arguments[1])
    return (
      with_ === '' &&
      by !== undefined &&
      (stringOf(by)?.startsWith('T') ||
        (ts.isRegularExpressionLiteral(by) && by.text.includes('T')))
    )
  }
  if (!name || !CUTS.has(name)) return false
  const cut = cutOf(call, 24 + 2 * start)
  return cut !== undefined && cut[0] - start <= 9 && cut[1] - start <= 10 && cut[1] > cut[0]
}

/** Whether `call` cuts `x` to its first 10, 7 or 4 characters, or splits it at its T or space. */
function cutsFront(call: ts.CallExpression): boolean {
  const name = calleeName(call)
  if (name === 'split') {
    const by = stringOf(call.arguments[0])
    return by === 'T' || by === ' '
  }
  if (!name || !CUTS.has(name)) return false
  const cut = cutOf(call, Infinity)
  return cut !== undefined && cut[0] === 0 && (cut[1] === 10 || cut[1] === 7 || cut[1] === 4)
}

/** The product of a `*` chain's number literals, when it has one, and whether it has any. */
function literalProduct(node: ts.BinaryExpression): number | undefined {
  const factors: ts.Expression[] = []
  const walk = (e: ts.Expression) => {
    const b = bare(e)
    if (ts.isBinaryExpression(b) && b.operatorToken.kind === ts.SyntaxKind.AsteriskToken) {
      walk(b.left)
      walk(b.right)
    } else {
      factors.push(b)
    }
  }
  walk(node)
  const numbers = factors.map(numberOf).filter((n): n is number => n !== undefined)
  return numbers.length >= 1 ? numbers.reduce((a, b) => a * b, 1) : undefined
}

const DAY = 86_400_000
const isDayMultiple = (n: number | undefined): boolean => n !== undefined && n > 0 && n % DAY === 0
const DAY_NAMES = new Set([
  'DAY_MS',
  'MS_PER_DAY',
  'ONE_DAY',
  'ONE_DAY_MS',
  'MS_IN_DAY',
  'DAY_IN_MS',
])
const UTC_FIELDS = new Set([
  'getUTCFullYear',
  'getUTCMonth',
  'getUTCDate',
  'getUTCDay',
  'setUTCFullYear',
  'setUTCMonth',
  'setUTCDate',
])
const MONTH_SETTERS = new Set(['setMonth', 'setFullYear', 'setUTCMonth', 'setUTCFullYear'])
const LOCAL_FIELDS = new Set(['getFullYear', 'getMonth', 'getDate', 'getDay'])

const DATE_ONLY = /^\d\d\d\d-\d\d(?:-\d\d)?$/
const UTC_TIME = /T\d\d:\d\d(?::\d\d)?(?:\.\d\d\d)?Z$/
const DATE_PART = /^\d\d?$/

/** Whether a template's text, its `${}` parts written §, is a date: `§-01`, `§-§-§`, `2026-§`. */
function isDateShape(shape: string): boolean {
  const [year, ...rest] = shape.split('-')
  return (
    (rest.length === 1 || rest.length === 2) &&
    (year === '§' || /^\d\d\d\d$/.test(year ?? '')) &&
    rest.every((part) => part === '§' || DATE_PART.test(part))
  )
}

/** Whether `arg`, handed to `new Date()` or `Date.parse()`, is a date-only string or a UTC midnight. */
function parsesDate(arg: ts.Expression): boolean {
  const e = bare(arg)
  const text = stringOf(e)
  if (text !== undefined) return DATE_ONLY.test(text)
  if (ts.isTemplateExpression(e)) {
    const shape = e.head.text + e.templateSpans.map((s) => `§${s.literal.text}`).join('')
    return UTC_TIME.test(shape) || isDateShape(shape)
  }
  if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const parts: ts.Expression[] = []
    const walk = (x: ts.Expression) => {
      const b = bare(x)
      if (ts.isBinaryExpression(b) && b.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        walk(b.left)
        walk(b.right)
      } else parts.push(b)
    }
    walk(e)
    return parts
      .map(stringOf)
      .some((s) => s !== undefined && (isDateShape(`§${s}`) || UTC_TIME.test(s)))
  }
  return isDateName(lastName(e))
}

/** What SQL says in a string: the rules its text breaks. */
function sqlRules(text: string): RuleId[] {
  const rules: RuleId[] = []
  const today = [
    /\bdate\(\s*'now'/i,
    /\bCURRENT_DATE\b/,
    /\bstrftime\([^)]*'now'/i,
    /\bjulianday\(\s*'now'/i,
    /\b(?:date|\w+_date|\w+_on)\s*(?:<=|>=|<>|!=|<|>|=)\s*datetime\(\s*'now'/i,
    /datetime\(\s*'now'[^)]*\)\s*(?:<=|>=|<>|!=|<|>|=)\s*(?:date|\w+_date|\w+_on)\b/i,
  ]
  const instant = [
    /\b(?:substr|substring)\(\s*[\w.]*_at\s*,\s*1\s*,\s*(?:7|10)\s*\)/i,
    /\b(?:date|DATE)\(\s*[\w.]*_at\s*[,)]/,
    /\bstrftime\(\s*'[^']*'\s*,\s*[\w.]*_at\b/i,
  ]
  if (today.some((re) => re.test(text))) rules.push('sql-today')
  if (instant.some((re) => re.test(text))) rules.push('instant-cut')
  return rules
}

/** The text of a string or template literal, its `${}` parts as `?`. */
function literalText(node: ts.Node): string | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  if (ts.isTemplateExpression(node)) {
    return node.head.text + node.templateSpans.map((s) => `?${s.literal.text}`).join('')
  }
  return undefined
}

/**
 * The names of functions that cut their first parameter to a date or a month, such as
 * `const dayOf = (value) => value.slice(0, 10)`. Handed an instant, they cut it to UTC's day.
 */
function cutterNames(sf: ts.SourceFile): string[] {
  const names: string[] = []
  const consider = (name: string | undefined, fn: ts.SignatureDeclaration | undefined) => {
    if (!name || !fn || !('body' in fn) || !fn.body) return
    const [param] = fn.parameters
    if (!param || !ts.isIdentifier(param.name)) return
    const p = param.name.text
    let cuts = false
    const visit = (node: ts.Node) => {
      const receiver = ts.isCallExpression(node) ? receiverOf(node) : undefined
      if (receiver && cutsFront(node as ts.CallExpression) && lastName(receiver) === p) cuts = true
      if (!cuts) ts.forEachChild(node, visit)
    }
    visit(fn.body as ts.Node)
    if (cuts) names.push(name)
  }
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node)) consider(node.name?.text, node)
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      consider(node.name.text, node.initializer)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return names
}

const parse = (file: string, text: string): ts.SourceFile =>
  ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  )

/** Every shape in a TypeScript source that breaks a rule. `cutters` are cutterNames of the tree. */
function scanSource(
  file: string,
  text: string,
  cutters: ReadonlySet<string>,
  sf: ts.SourceFile = parse(file, text)
): Hit[] {
  const lines = text.split('\n')
  const hits: Hit[] = []
  const onWorker = file.startsWith('worker/') || file.startsWith('shared/')
  const add = (rule: RuleId, node: ts.Node) => {
    const start = node.getStart(sf)
    const { line } = sf.getLineAndCharacterOfPosition(start)
    hits.push({
      file,
      rule,
      line: (lines[line] ?? '').trim(),
      text: node.getText(sf).replace(/\s+/g, ' '),
      at: `${file}:${line + 1}`,
    })
  }

  // Names bound to ISO text, and on the Worker to this runtime's clock.
  const isoNames = new Map<string, number>()
  const clockNames = new Set<string>()
  const bind = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const iso = isoStart(node.initializer, isoNames)
      if (iso !== undefined) isoNames.set(node.name.text, iso)
      if (isClockNow(node.initializer)) clockNames.add(node.name.text)
    }
    if (ts.isParameter(node) && ts.isIdentifier(node.name) && node.initializer) {
      if (isClockNow(node.initializer)) clockNames.add(node.name.text)
    }
    ts.forEachChild(node, bind)
  }
  bind(sf)

  const visit = (node: ts.Node) => {
    const sql = literalText(node)
    if (sql !== undefined) for (const rule of sqlRules(sql)) add(rule, node)

    if (ts.isCallExpression(node)) {
      const name = calleeName(node)
      const receiver = receiverOf(node)
      if (receiver) {
        const iso = isoStart(receiver, isoNames)
        if (iso !== undefined && cutsDate(node, iso)) add('iso-cut', node)
        else if (cutsFront(node) && isInstantName(lastName(receiver))) add('instant-cut', node)
      }
      if (name && !receiver && cutters.has(name) && isInstantName(lastName(node.arguments[0]))) {
        add('instant-cut', node)
      }
      if (name && UTC_FIELDS.has(name) && receiver) add('utc-fields', node)
      if (name && MONTH_SETTERS.has(name) && receiver) add('month-setter', node)
      if (name === 'UTC' && receiver && isNamed(receiver, 'Date')) add('utc-build', node)
      if (name === 'parse' && receiver && isNamed(receiver, 'Date') && node.arguments[0]) {
        if (parsesDate(node.arguments[0])) add('date-parse', node)
      }
      if (name === 'toISOString' && receiver && isDateNew(receiver)) {
        if ((receiver.arguments?.length ?? 0) >= 2) add('local-midnight-iso', node)
      }
      if (onWorker && name && LOCAL_FIELDS.has(name) && receiver) {
        if (isClockNow(receiver) || (ts.isIdentifier(receiver) && clockNames.has(receiver.text))) {
          add('worker-clock', node)
        }
      }
    }
    if (isDateNew(node as ts.Expression)) {
      const args = (node as ts.NewExpression).arguments ?? ts.factory.createNodeArray()
      if (args.length === 1 && parsesDate(args[0]!)) add('date-parse', node)
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AsteriskToken) {
      const parent =
        node.parent && ts.isParenthesizedExpression(node.parent) ? node.parent.parent : node.parent
      const top = !(
        parent &&
        ts.isBinaryExpression(parent) &&
        parent.operatorToken.kind === ts.SyntaxKind.AsteriskToken
      )
      if (top && isDayMultiple(literalProduct(node))) add('day-ms', node)
    }
    if (ts.isNumericLiteral(node) && isDayMultiple(numberOf(node))) {
      const parent = node.parent
      const inProduct =
        parent &&
        ts.isBinaryExpression(parent) &&
        parent.operatorToken.kind === ts.SyntaxKind.AsteriskToken
      if (!inProduct) add('day-ms', node)
    }
    if (ts.isIdentifier(node) && DAY_NAMES.has(node.text)) {
      // The declaration and every use: a day-count constant is the shape, whatever it is called.
      if (
        !(node.parent && ts.isImportSpecifier(node.parent)) &&
        !(node.parent && ts.isExportSpecifier(node.parent))
      ) {
        add('day-ms', node)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return hits
}

/** Every shape in a SQL migration that breaks a rule. */
function scanSql(file: string, text: string): Hit[] {
  const hits: Hit[] = []
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/--.*$/, '').trim()
    if (line === '') return
    for (const rule of sqlRules(line)) {
      hits.push({ file, rule, line, text: line, at: `${file}:${i + 1}` })
    }
  })
  // A comparison may run over two lines.
  for (const rule of sqlRules(text.replace(/--.*$/gm, ''))) {
    if (!hits.some((h) => h.rule === rule)) {
      hits.push({ file, rule, line: '(over several lines)', text: '', at: file })
    }
  }
  return hits
}

function sources(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      if (name === '__tests__' || name === 'node_modules') continue
      out.push(...sources(path))
    } else if (/\.(ts|tsx|sql)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name)) {
      out.push(path)
    }
  }
  return out
}

/** The tree's files, as repo paths with their text. */
function tree(): Array<{ file: string; text: string }> {
  const files: Array<{ file: string; text: string }> = []
  for (const root of ROOTS) {
    for (const path of sources(join(REPO, root))) {
      const file = relative(REPO, path).split('\\').join('/')
      if (SKIPPED.some((skipped) => file.startsWith(skipped))) continue
      const migration = migrationNumber(file)
      if (migration !== null && migration <= LAST_MIGRATION_BEFORE_GUARD) continue
      files.push({ file, text: readFileSync(path, 'utf8') })
    }
  }
  return files
}

/** The names of the cutters in `files`. */
function cuttersOf(files: ReadonlyArray<{ file: string; sf: ts.SourceFile | null }>): Set<string> {
  const cutters = new Set<string>()
  for (const { sf } of files) if (sf) for (const name of cutterNames(sf)) cutters.add(name)
  return cutters
}

/** Every shape in `files` that breaks a rule, the cutters read across them and `known`. */
function scan(
  files: ReadonlyArray<{ file: string; text: string }>,
  known: ReadonlySet<string> = new Set()
): Hit[] {
  const parsed = files.map(({ file, text }) => ({
    file,
    text,
    sf: file.endsWith('.sql') ? null : parse(file, text),
  }))
  const cutters = new Set([...known, ...cuttersOf(parsed)])
  return parsed.flatMap(({ file, text, sf }) =>
    sf ? scanSource(file, text, cutters, sf) : scanSql(file, text)
  )
}

const exemptionOf = (hit: Hit): Exemption | undefined =>
  EXEMPT.find(
    (e) =>
      e.file === hit.file &&
      e.rule === hit.rule &&
      (hit.line.includes(e.line) || hit.text.includes(e.line))
  )

let treeCutters: Set<string> | undefined

/** What the guard reports for `text` as the source of `file`, with the tree's cutters. */
function reported(file: string, text: string): string[] {
  treeCutters ??= cuttersOf(
    tree().map(({ file: f, text: t }) => ({ file: f, sf: f.endsWith('.sql') ? null : parse(f, t) }))
  )
  return scan([{ file, text }], treeCutters)
    .filter((hit) => !exemptionOf(hit))
    .map((hit) => `[${hit.rule}] ${hit.text}`)
}

describe('calendar dates are the person’s, never UTC’s', () => {
  const found = scan(tree())

  it('makes no calendar date from UTC outside the lists', () => {
    const offending = found
      .filter((hit) => !exemptionOf(hit))
      .map((hit) => `${hit.at}  [${hit.rule}] ${WHAT[hit.rule]}\n    ${hit.line}`)
    expect(offending).toEqual([])
  })

  it('lists no exemption whose line is gone', () => {
    const stale = EXEMPT.filter((e) => !found.some((hit) => exemptionOf(hit) === e)).map(
      (e) => `${e.file} [${e.rule}] ${e.line}`
    )
    expect(stale).toEqual([])
  })
})

// The guard is only as good as its shapes: each is checked here against the code it must catch and
// the code it must leave alone, so loosening one fails a test.
describe('the shapes the guard looks for', () => {
  const caught: Array<[RuleId, string, string?]> = [
    ['iso-cut', 'const today = new Date().toISOString().slice(0, 10)'],
    ['iso-cut', 'const month = now.toISOString().slice(0,7)'],
    ['iso-cut', "const d = new Date().toISOString().split('T')[0]"],
    ['iso-cut', 'd.toISOString().substring(0, 10)'],
    ['iso-cut', 'd.toJSON().slice(0, 10)'],
    ['iso-cut', 'const day = d.toISOString().slice(8, 10)'],
    ['iso-cut', 'const d = new Date()\n  .toISOString()\n  .slice(0, 10)'],
    ['local-midnight-iso', 'start_date: new Date(year, month, 1).toISOString()'],
    ['utc-fields', 'const year = new Date().getUTCFullYear()'],
    ['utc-fields', 'd.setUTCMonth(d.getUTCMonth() + 1)'],
    ['utc-build', 'const d = new Date(Date.UTC(y, m - 1, 1))'],
    ['date-parse', "const due = new Date('2026-12-20')"],
    ['date-parse', "const first = new Date(month + '-01')"],
    ['date-parse', 'const ms = new Date(`${date}T00:00:00Z`).getTime()'],
    ['date-parse', 'const d = new Date(bill.due_date)'],
    ['date-parse', 'const d = new Date(today)'],
    ['date-parse', 'const ms = Date.parse(row.date)'],
    ['sql-today', "const sql = `WHERE due_date < date('now')`"],
    ['sql-today', "const sql = 'WHERE date <= CURRENT_DATE'"],
    ['sql-today', "const sql = \"strftime('%Y-%m', 'now')\""],
    ['sql-today', 'const sql = "WHERE next_date <= datetime(\'now\')"'],
    ['sql-today', 'const sql = "WHERE datetime(\'now\') > due_date"'],
    ['instant-cut', 'const day = inv.created_at.slice(0, 10)'],
    ['instant-cut', 'const on = String(g.created_at).slice(0, 10)'],
    ['instant-cut', 'const day = row.updatedAt?.slice(0, 10)'],
    ['instant-cut', "const sql = 'SELECT substr(created_at, 1, 10) AS created_day'"],
    ['instant-cut', "const sql = 'WHERE date(paid_at) = ?'"],
    ['instant-cut', 'const sql = "GROUP BY strftime(\'%Y-%m\', created_at)"'],
    ['day-ms', 'const tomorrow = new Date(now.getTime() + 86400000)'],
    ['day-ms', 'return Math.round((b - a) / 86_400_000)'],
    ['day-ms', 'const DAY = 24 * 60 * 60 * 1000'],
    ['day-ms', 'const days = ms / (1000 * 60 * 60 * 24)'],
    ['day-ms', 'value * 86400 * 1000'],
    ['day-ms', 'return dateMs + 7 * DAY_MS'],
    ['month-setter', 'since.setMonth(since.getMonth() - 12)'],
    ['month-setter', 'd.setFullYear(d.getFullYear() + 1)'],
    ['worker-clock', 'const year = new Date().getFullYear()', 'worker/src/routes/x.ts'],
    ['worker-clock', 'const month = new Date().getMonth() + 1', 'shared/x.ts'],
    ['sql-today', "UPDATE bills SET due_date = date('now')", 'worker/migrations/0063_x.sql'],
    ['sql-today', "  WHERE next_date\n    <= datetime('now')", 'worker/migrations/0063_x.sql'],
  ]

  it('catches each shape of a calendar date made from UTC', () => {
    const missed = caught
      .filter(
        ([rule, code, file]) =>
          !reported(file ?? 'frontend/src/x.ts', code).some((r) => r.startsWith(`[${rule}]`))
      )
      .map(([rule, code]) => `${rule}: ${code}`)
    expect(missed).toEqual([])
    // The first `reported` parses every source file for its cutters: 3 s alone, 6 s on a busy machine.
  }, 30_000)

  // Twenty ways of writing the same shapes that the first, line-by-line guard let through (review
  // of #896): optional chaining, a name holding the ISO text, a negative end, a split with a limit,
  // a replace, a template, JSON, String(), substr, a date in a template or a sum, `!`, a range's
  // edge, the day in other orders of factors, a log stamp, a comment before the code, the clock in
  // a name or behind Date.now() on the Worker, and SQL over two lines.
  const restyled: Array<[file: string, text: string]> = [
    ['frontend/src/x.ts', 'const today = new Date().toISOString()?.slice(0, 10)'],
    ['frontend/src/x.ts', 'const iso = new Date().toISOString()\nconst today = iso.slice(0, 10)'],
    ['frontend/src/x.ts', 'const today = new Date().toISOString().slice(0, -14)'],
    ['frontend/src/x.ts', "const [today] = new Date().toISOString().split('T', 1)"],
    ['frontend/src/x.ts', "const today = new Date().toISOString().replace(/T.*/, '')"],
    ['frontend/src/x.ts', 'const today = `${new Date().toISOString()}`.slice(0, 10)'],
    ['frontend/src/x.ts', 'const today = JSON.stringify(new Date()).slice(1, 11)'],
    ['frontend/src/x.ts', "const today = String(new Date().toISOString()).split('T')[0]"],
    ['frontend/src/x.ts', 'const today = new Date().toISOString().substr(0, 10).toString()'],
    ['frontend/src/x.ts', 'const first = new Date(`${month}-01`)'],
    ['frontend/src/x.ts', "const due = new Date(bill.due_date + 'T00:00:00Z')"],
    ['frontend/src/x.ts', 'const due = new Date(bill.due_date!)'],
    ['frontend/src/x.ts', 'const start = new Date(range.from)'],
    ['frontend/src/x.ts', 'const tomorrow = new Date(now.getTime() + 60 * 60 * 24 * 1000)'],
    ['frontend/src/x.ts', 'const tomorrow = new Date(Date.now() + 24 * 3_600_000)'],
    ['frontend/src/x.ts', 'const day = log.timestamp.slice(0, 10)'],
    ['frontend/src/x.ts', '/* today */ const today = new Date().toISOString().slice(0, 10)'],
    ['worker/src/x.ts', 'const now = new Date()\nconst year = now.getFullYear()'],
    ['worker/src/x.ts', 'const month = new Date(Date.now()).getMonth() + 1'],
    ['worker/src/x.ts', "const sql = `\n  WHERE next_date\n    <= datetime('now')`"],
  ]

  it('catches the twenty restyled shapes too', () => {
    const missed = restyled
      .filter(([file, text]) => reported(file, text).length === 0)
      .map(([file, text]) => `${file}: ${text.replace(/\n/g, ' \\n ')}`)
    expect(missed).toEqual([])
  })

  it('catches an instant handed to a function that cuts it to a day or a month', () => {
    const dayOf =
      "const dayOf = (value: unknown) => (typeof value === 'string' ? value.slice(0, 10) : null)\n"
    expect(reported('shared/x.ts', `${dayOf}const made = dayOf(row.created_at)`)).toHaveLength(1)
    const monthOf = 'export const monthOf = (date: string): string => date.slice(0, 7)\n'
    expect(
      reported('frontend/src/x.ts', `${monthOf}const began = monthOf(g.created_at)`)
    ).toHaveLength(1)
    expect(reported('frontend/src/x.ts', `${monthOf}const due = monthOf(bill.due_date)`)).toEqual(
      []
    )
  })

  // The three lines the review of #896 found cutting an instant in the tree, each through a helper
  // defined in another file (shared/billMissed.ts dayOf, achievements/months.ts monthOf).
  it('catches the instants the review found handed to the tree’s own cutters', () => {
    const found: Array<[file: string, code: string]> = [
      ['shared/billMissed.ts', 'const made = dayOf(row.created_at)'],
      ['shared/billMissed.ts', 'const added = dayOf(input.bill.created_at)'],
      [
        'frontend/src/core/achievements/advice.ts',
        'const sinceStart = Math.max(1, monthsBetween(monthOf(g.created_at), monthOf(input.today)))',
      ],
    ]
    const passed = found.filter(([file, code]) => reported(file, code).length === 0)
    expect(passed).toEqual([])
  })

  it('exempts a line, not a file: a new UTC today in a carrier module is still reported', () => {
    const planted: Array<[file: string, code: string]> = [
      [
        'frontend/src/features/chargePatterns.ts',
        'const today = new Date().toISOString().slice(0, 10)',
      ],
      ['frontend/src/features/chargePatterns.ts', 'const due = new Date(bill.due_date)'],
      ['shared/importDate.ts', 'const day = new Date().getUTCDate()'],
      ['shared/calendarDate.ts', 'since.setMonth(since.getMonth() - 12)'],
      ['worker/src/reminders.ts', 'const key = `bills:${new Date().toISOString().slice(0, 10)}`'],
    ]
    const passed = planted.filter(([file, code]) => reported(file, code).length === 0)
    expect(passed).toEqual([])
  })

  const instants = [
    'const now = new Date().toISOString()',
    "const stamp = date.toISOString().slice(0, 19).replace('T', ' ')",
    'const sql = "UPDATE users SET updated_at = datetime(\'now\') WHERE id = ?"',
    'const sql = "WHERE expires_at > datetime(\'now\')"',
    'const sql = "DELETE FROM auth_sessions WHERE created_at <= datetime(\'now\', ?)"',
    'const expiresAt = new Date(Date.now() + TTL_HOURS * 3_600_000).toISOString()',
    'const made = p.created_at ? new Date(p.created_at) : null',
    'const at = new Date(log.timestamp)',
    'const year = new Date().getFullYear()',
    'const local = new Date(`${from}T00:00:00`)',
    'const day = charge.date.slice(0, 10)',
    '// new Date().toISOString().slice(0, 10) in a comment',
    "const help = 'never write toISOString().slice(0, 10) for a date'",
    'const time = new Date().toISOString().slice(11, 16)',
  ]

  it('leaves instants, local dates, comments and strings alone', () => {
    const flagged = instants
      .map((code) => [code, reported('frontend/src/x.ts', code)] as const)
      .filter(([, rules]) => rules.length > 0)
      .map(([code, rules]) => `${rules.join(',')}: ${code}`)
    expect(flagged).toEqual([])
  })
})
