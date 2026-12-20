/**
 * A calendar date is the person's own date, never one read off UTC.
 *
 * Today, a due date, a month, a day boundary, a reminder, a missed payment: each is the date on the
 * person's calendar. `new Date().toISOString().slice(0, 10)` reads like today and is the UTC date:
 * at 00:30 in Zagreb it is still yesterday, and every evening in Pago Pago it is already tomorrow.
 * `new Date('2026-11-04')` is midnight UTC, which west of Greenwich is the 3rd. The Worker's clock
 * is UTC, so there a local getter is a UTC one too, and SQLite's date('now') is UTC's date.
 *
 * This reads the source of the app, the Worker and the shared code for those shapes, and fails on
 * any that is not on the lists below. The rules, and the helpers to use instead, are in
 * .claude/skills/calendar-dates/SKILL.md.
 *
 * Two lists, both short on purpose:
 * - INSTANTS: lines where the value is a moment (a created_at, an expiry, a log stamp, a run of the
 *   cron), which is UTC by design. Each says why.
 * - HELPERS: the three modules that carry a date in UTC on purpose: the wall clock of
 *   shared/calendarDate.ts, the Excel serial of shared/importDate.ts and the charge days of
 *   chargePatterns.ts. There a UTC field or a UTC midnight only carries the y/m/d. Day and month
 *   arithmetic itself is shared/calendarMonths.ts, in integers, and needs no exception.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from the repo's
   own source folders, not supplied by anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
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

interface Rule {
  id: RuleId
  /** What is wrong with the shape, for the failure message. */
  what: string
  shapes: RegExp[]
  /** The folders the rule reads. Every root when left out. */
  in?: string[]
}

const RULES: Rule[] = [
  {
    id: 'iso-cut',
    what: 'toISOString() cut to a date or month is the UTC one: use localToday() or isoDate()',
    shapes: [
      /\b(?:toISOString|toJSON)\(\)\s*\.\s*(?:slice|substring|substr)\(\s*0\s*,\s*(?:4|7|10)\s*\)/,
      /\b(?:toISOString|toJSON)\(\)\s*\.\s*(?:slice|substring|substr)\(\s*[58]\s*,/,
      /\b(?:toISOString|toJSON)\(\)\s*\.\s*split\(\s*(['"`])T\1\s*\)/,
    ],
  },
  {
    id: 'local-midnight-iso',
    what: 'local midnight written as an instant lands on the day before east of UTC: keep YYYY-MM-DD',
    shapes: [/new Date\(\s*[^(),]+,\s*[^(),]+(?:,\s*[^(),]+)?\)\s*\.\s*toISOString\(\)/],
  },
  {
    id: 'utc-fields',
    what: 'a calendar field read or set in UTC: keep the date a YYYY-MM-DD string',
    shapes: [/\.(?:get|set)UTC(?:FullYear|Month|Date|Day)\(/],
  },
  {
    id: 'utc-build',
    what: "Date.UTC makes a UTC moment, not the person's day: use shared/calendarMonths.ts",
    shapes: [/\bDate\.UTC\(/],
  },
  {
    id: 'date-parse',
    what: 'a date-only string parsed by Date is midnight UTC: split y/m/d (calendarDay, parseLocalDate)',
    shapes: [
      /new Date\(\s*(['"`])\d{4}-\d{2}(?:-\d{2})?\1\s*\)/,
      /\b(?:new Date|Date\.parse)\([^()]*\+\s*(['"`])-\d{2}\1/,
      /\b(?:new Date|Date\.parse)\(\s*`[^`]*T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?Z`/,
      /\b(?:new Date|Date\.parse)\(\s*[\w$.?!]*(?:[dD]ate|_on|[dD]ay|[dD]ue)\s*\)/,
    ],
  },
  {
    id: 'sql-today',
    what: "SQLite's clock is UTC: bind the person's date from JS instead",
    shapes: [
      /\bdate\(\s*'now'/i,
      /\bCURRENT_DATE\b/,
      /\bstrftime\([^)]*'now'/i,
      /\bjulianday\(\s*'now'/i,
      /\b(?:date|\w+_date|\w+_on)\s*(?:<=|>=|<>|!=|<|>|=)\s*datetime\(\s*'now'/i,
      /datetime\(\s*'now'[^)]*\)\s*(?:<=|>=|<>|!=|<|>|=)\s*(?:date|\w+_date|\w+_on)\b/i,
    ],
  },
  {
    id: 'instant-cut',
    what: "an instant cut to its UTC day: read it in the person's zone (localDayOf, calendarDateIn)",
    shapes: [
      /\b\w*(?:_at|At)\b\s*\)?\s*\??\.\s*(?:slice|substring|substr)\(\s*0\s*,\s*(?:7|10)\s*\)/,
      /\b(?:substr|substring)\(\s*[\w.]*_at\s*,\s*1\s*,\s*(?:7|10)\s*\)/i,
      /\b(?:date|DATE)\(\s*[\w.]*_at\s*[,)]/,
      /\bstrftime\(\s*'[^']*'\s*,\s*[\w.]*_at\b/i,
    ],
  },
  {
    id: 'day-ms',
    what: 'days counted in milliseconds slip an hour across a DST change: use addDays or daysBetween',
    shapes: [
      /\b86_?400_?000\b/,
      /\b864e5\b/,
      /\b8\.64e7\b/,
      /\b24\s*\*\s*60\s*\*\s*60\s*\*\s*1000\b/,
      /\b1000\s*\*\s*60\s*\*\s*60\s*\*\s*24\b/,
      /\b(?:24\s*\*\s*3600|3600\s*\*\s*24)\s*\*\s*1000\b/,
      /\b86_?400\s*\*\s*1000\b/,
      /\b1000\s*\*\s*86_?400\b/,
      /\b(?:DAY_MS|MS_PER_DAY|ONE_DAY_MS|ONE_DAY|MS_IN_DAY|DAY_IN_MS)\b/,
    ],
  },
  {
    id: 'month-setter',
    what: 'a month or year moved with a setter overflows (31 Jan + 1 is 3 Mar): use addCalendarMonths',
    shapes: [/\.set(?:UTC)?(?:Month|FullYear)\(/],
  },
  {
    id: 'worker-clock',
    what: "the Worker's local clock is UTC: read the person's date with localToday(c) or calendarDateIn",
    shapes: [/new Date\(\)\s*\.\s*get(?:FullYear|Month|Date|Day)\(/],
    in: ['worker/src', 'shared'],
  },
]

/** A line where the value is a moment, which is UTC by design. `line` is part of the line's text. */
interface Instant {
  file: string
  rule: RuleId
  line: string
  why: string
}

const INSTANTS: Instant[] = [
  {
    file: 'worker/src/reminders.ts',
    rule: 'iso-cut',
    line: 'const runDay = (at: Date): string => at.toISOString().slice(0, 10);',
    why: "the UTC day a cron run fires on, keying the run so a re-fire sends nothing twice; no one's date",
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
]

/** A module that does y/m/d arithmetic, where a UTC-midnight Date only carries the y/m/d. */
interface Helper {
  file: string
  rules: RuleId[]
  why: string
}

const HELPERS: Helper[] = [
  {
    file: 'shared/calendarDate.ts',
    rules: ['utc-fields', 'iso-cut', 'month-setter'],
    why: "wallClockIn puts the wall clock of the person's zone in a Date's UTC fields, so its UTC date is theirs",
  },
  {
    file: 'shared/importDate.ts',
    rules: ['day-ms', 'utc-fields'],
    why: 'an Excel serial is a count of days with no zone, read as y/m/d through UTC',
  },
  {
    file: 'frontend/src/features/chargePatterns.ts',
    rules: ['day-ms', 'date-parse', 'iso-cut'],
    why: "a charge's day is carried as the ms of its UTC midnight, a day count with no DST, parsed from and printed back to YYYY-MM-DD",
  },
]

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

/**
 * The file's lines as the rules read them: comments left out, and a method chain carried on the
 * next line (`.toISOString()` then `.split('T')[0]`) joined to the line it continues.
 */
function codeLines(text: string): Array<{ at: number; code: string }> {
  const lines: Array<{ at: number; code: string }> = []
  let inBlock = false
  text.split('\n').forEach((raw, i) => {
    let code = raw.trim()
    if (inBlock) {
      if (!code.includes('*/')) return
      code = code.slice(code.indexOf('*/') + 2).trim()
      inBlock = false
    }
    if (code.startsWith('/*') && !code.includes('*/')) {
      inBlock = true
      return
    }
    if (code.startsWith('//') || code.startsWith('*') || code.startsWith('/*') || code === '') {
      return
    }
    if (code.startsWith('--')) return
    // A comment after the code, set off by a space: a URL's // has none before it.
    code = code.replace(/\s\/\/\s.*$/, '').replace(/\s--\s.*$/, '')
    const last = lines[lines.length - 1]
    if (last && code.startsWith('.')) last.code += code
    else lines.push({ at: i + 1, code })
  })
  return lines
}

/** The rule each shape in `code` breaks. */
function brokenRules(code: string, file: string): RuleId[] {
  return RULES.filter(
    (rule) =>
      (!rule.in || rule.in.some((root) => file.startsWith(`${root}/`))) &&
      rule.shapes.some((shape) => shape.test(code))
  ).map((rule) => rule.id)
}

interface Hit {
  file: string
  rule: RuleId
  code: string
  at: string
}

function hits(): Hit[] {
  const found: Hit[] = []
  for (const root of ROOTS) {
    for (const path of sources(join(REPO, root))) {
      const file = relative(REPO, path).split('\\').join('/')
      if (SKIPPED.some((skipped) => file.startsWith(skipped))) continue
      const migration = migrationNumber(file)
      if (migration !== null && migration <= LAST_MIGRATION_BEFORE_GUARD) continue
      for (const { at, code } of codeLines(readFileSync(path, 'utf8'))) {
        for (const rule of brokenRules(code, file)) {
          found.push({ file, rule, code, at: `${file}:${at}` })
        }
      }
    }
  }
  return found
}

const allowed = (hit: Hit): boolean =>
  HELPERS.some((h) => h.file === hit.file && h.rules.includes(hit.rule)) ||
  INSTANTS.some((i) => i.file === hit.file && i.rule === hit.rule && hit.code.includes(i.line))

describe('calendar dates are the person’s, never UTC’s', () => {
  const found = hits()

  it('makes no calendar date from UTC outside the lists', () => {
    const offending = found
      .filter((hit) => !allowed(hit))
      .map((hit) => {
        const rule = RULES.find((r) => r.id === hit.rule)!
        return `${hit.at}  [${hit.rule}] ${rule.what}\n    ${hit.code}`
      })
    expect(offending).toEqual([])
  })

  it('lists no instant or helper that is gone', () => {
    const staleInstants = INSTANTS.filter(
      (i) =>
        !found.some(
          (hit) => hit.file === i.file && hit.rule === i.rule && hit.code.includes(i.line)
        )
    )
    const staleHelpers = HELPERS.flatMap((h) =>
      h.rules
        .filter((rule) => !found.some((hit) => hit.file === h.file && hit.rule === rule))
        .map((rule) => `${h.file} [${rule}]`)
    )
    expect(staleInstants).toEqual([])
    expect(staleHelpers).toEqual([])
  })
})

// The guard is only as good as its shapes: each is checked here against the code it must catch
// and the code it must leave alone, so loosening one fails a test.
describe('the shapes the guard looks for', () => {
  const caught: Array<[RuleId, string, string?]> = [
    ['iso-cut', 'const today = new Date().toISOString().slice(0, 10)'],
    ['iso-cut', 'const month = now.toISOString().slice(0,7)'],
    ['iso-cut', "const d = new Date().toISOString().split('T')[0]"],
    ['iso-cut', 'd.toISOString().substring(0, 10)'],
    ['iso-cut', 'd.toJSON().slice(0, 10)'],
    ['iso-cut', 'const day = d.toISOString().slice(8, 10)'],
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
    ['sql-today', "WHERE due_date < date('now')"],
    ['sql-today', 'WHERE date <= CURRENT_DATE'],
    ['sql-today', "strftime('%Y-%m', 'now')"],
    ['sql-today', "WHERE next_date <= datetime('now')"],
    ['sql-today', "WHERE datetime('now') > due_date"],
    ['instant-cut', 'const day = inv.created_at.slice(0, 10)'],
    ['instant-cut', 'const on = String(g.created_at).slice(0, 10)'],
    ['instant-cut', 'const day = row.updatedAt?.slice(0, 10)'],
    ['instant-cut', 'SELECT substr(created_at, 1, 10) AS created_day'],
    ['instant-cut', 'WHERE date(paid_at) = ?'],
    ['instant-cut', "GROUP BY strftime('%Y-%m', created_at)"],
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
  ]

  it('catches each shape of a calendar date made from UTC', () => {
    const missed = caught
      .filter(
        ([rule, code, file]) => !brokenRules(code, file ?? 'frontend/src/x.ts').includes(rule)
      )
      .map(([rule, code]) => `${rule}: ${code}`)
    expect(missed).toEqual([])
  })

  const instants = [
    'const now = new Date().toISOString()',
    "const stamp = date.toISOString().slice(0, 19).replace('T', ' ')",
    "UPDATE users SET updated_at = datetime('now') WHERE id = ?",
    "WHERE expires_at > datetime('now')",
    "DELETE FROM auth_sessions WHERE created_at <= datetime('now', ?)",
    'const expiresAt = new Date(Date.now() + TTL_HOURS * 3_600_000).toISOString()',
    'const made = p.created_at ? new Date(p.created_at) : null',
    'const at = new Date(log.timestamp)',
    'const year = new Date().getFullYear()',
    'const local = new Date(`${from}T00:00:00`)',
    'const day = charge.date.slice(0, 10)',
  ]

  it('leaves instants and local dates alone', () => {
    const flagged = instants
      .map((code) => [code, brokenRules(code, 'frontend/src/x.ts')] as const)
      .filter(([, rules]) => rules.length > 0)
      .map(([code, rules]) => `${rules.join(',')}: ${code}`)
    expect(flagged).toEqual([])
  })

  it('reads code, not comments, and follows a chain onto its next line', () => {
    const lines = codeLines(
      [
        '// new Date().toISOString().slice(0, 10) in a comment',
        "/* and new Date('2026-12-20') in a block",
        '   that spans lines */',
        'const day = new Date()',
        '  .toISOString()',
        "  .split('T')[0]",
        "const url = 'https://example.com' // new Date().toISOString().slice(0, 10)",
      ].join('\n')
    )
    expect(lines.map((l) => l.code)).toEqual([
      "const day = new Date().toISOString().split('T')[0]",
      "const url = 'https://example.com'",
    ])
    expect(brokenRules(lines[0]!.code, 'frontend/src/x.ts')).toEqual(['iso-cut'])
  })
})
