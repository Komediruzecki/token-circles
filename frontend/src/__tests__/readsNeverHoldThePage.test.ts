/**
 * A read never takes the page off the screen.
 *
 * Reading `resource()`, or `resource.latest` before its first answer, hands the wait to the nearest
 * Suspense, and on a page that is the page host's: "Loading..." takes the place of everything until
 * the read answers. Mark paid, a bill's editor, an account's drawer and its balance checks, a tag's
 * details and a loan's page all did that for a moment on every opening, which dropped the scroll
 * position and the focus, and for good when the read never answered. Bills, Budgets, Analytics and
 * Tags opened that way: no header, no tabs, up to two seconds of "Loading..." on a slow phone.
 * `answered(resource)` (core/answered.ts) reads without waiting: undefined until the first answer,
 * and after a failure.
 *
 * Read from the source: every resource is read through `answered`.
 */
/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-regexp --
   every path is walked from the repo's own source folder, and every name comes from those files. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '..')

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sources(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

/** Read with `.latest` only behind a check of their own state, which suspends nothing. */
const CHECKED_FIRST: Record<string, readonly string[]> = {
  'components/ExampleDataBanner.tsx': ['staleRead'],
  'features/billsRedesign/RecurringCalendar.tsx': ['calendarResource'],
  'features/budgetsRedesign/BudgetsRedesign.tsx': ['billsResource'],
  'features/dashboardRedesign/DashboardRedesign.tsx': [
    'tagsResource',
    'heatmapResource',
    'upcomingRes',
  ],
}

const COMMENTS = /\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*/gm

/** `file resource` for each resource its file reads directly. */
function direct(): string[] {
  const found: string[] = []
  for (const path of sources(SRC)) {
    const text = readFileSync(path, 'utf8').replace(COMMENTS, '')
    for (const [, name] of text.matchAll(/const \[\s*(\w+)[^\]]*\]\s*=\s*createResource\b/g)) {
      if (new RegExp(`(?<![.\\w])${name}(?:\\(\\)|\\.latest\\b)`).test(text)) {
        found.push(`${relative(SRC, path)} ${name}`)
      }
    }
  }
  return found.sort()
}

const allowed = Object.entries(CHECKED_FIRST).flatMap(([file, names]) =>
  names.map((name) => `${file} ${name}`)
)

describe('a read', () => {
  it('goes through answered(), so the page stays while it waits', () => {
    expect(direct().filter((read) => !allowed.includes(read))).toEqual([])
  })

  it('has no exception left over from code that is gone', () => {
    const found = direct()
    expect(allowed.filter((read) => !found.includes(read))).toEqual([])
  })
})
