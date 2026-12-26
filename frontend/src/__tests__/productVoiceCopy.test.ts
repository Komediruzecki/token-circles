/**
 * The copy on redesigned pages keeps to the owner's product voice (plan 05 of the brand redesign):
 * none of the banned mood and sales words, and no em dash, in anything a person can read.
 *
 * It reads each file through `shownText`, so a sentence built in a helper such as `loanCopy.ts` is
 * read just as a heading in a component is. A literal use, such as unlocking a device, goes in
 * ALLOWED with the file and the exact text, not by loosening a pattern.
 *
 * It covers the pages redesigned so far and widens as more are: add a page's files to SCOPE when
 * its copy has been through the pass. And it covers every messages file, wherever that is: a page's
 * words stay under this check when they move out of its folder.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from SCOPE,
   not supplied by anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { shownText } from './shownText'

const SRC = resolve(__dirname, '..')

/** The redesigned surfaces, as files or folders under src/. Tests inside them are skipped. */
const SCOPE = [
  'features/Loans.tsx',
  'features/loans',
  'features/dashboardRedesign',
  'features/redesignShell',
  'features/analyticsRedesign',
  'features/budgetsRedesign',
  'features/retirementRedesign',
  'features/goalsRedesign',
  'features/accountsRedesign',
  'features/billsRedesign',
  'features/freeAlternatives',
  'features/categoriesRedesign',
  'features/portfolioRedesign',
  'features/transactionsRedesign',
  'features/counterpartiesRedesign',
  'features/calculatorsRedesign',
  'features/grossNet',
  'features/carCosts',
  'features/TransferReviews.tsx',
  'features/people',
  'features/whereItWent',
  'features/publicCards',
  'features/inTheJar',
  'components/charts',
]

/** A literal use of a listed word, by file (relative to src/) and the exact text it appears in. */
const ALLOWED: { file: string; text: string }[] = [
  // A badge is earned, and what was locked opens: the word in its own sense, and in the texts since 5.14.
  ...['', ' Your first print is on Progress.', ' A new print is on Progress.'].map((rest) => ({
    file: 'core/badgeNews.messages.ts',
    text: `Badge unlocked: {badge}.${rest}`,
  })),
  // What a plan opens that is locked without it: what the Worker has answered all along.
  {
    file: '../../shared/planAnswers.messages.ts',
    text: 'Advanced reporting (tax & P&L) is a paid feature. Upgrade to Basic or higher to unlock it.',
  },
]

const BANNED: [string, RegExp][] = [
  ['calm', /\bcalm(?:er|est|ing|ly)?\b/i],
  ['seamless', /\bseamless(?:ly)?\b/i],
  ['effortless', /\beffortless(?:ly)?\b/i],
  ['intuitive', /\bintuitive(?:ly)?\b/i],
  ['delightful', /\bdelightful(?:ly)?\b/i],
  ['elevate', /\belevat(?:e|es|ed|ing)\b/i],
  ['empower', /\bempower(?:s|ed|ing|ment)?\b/i],
  ['unlock', /\bunlock(?:s|ed|ing)?\b/i],
  ['journey', /\bjourneys?\b/i],
  ['reimagine', /\breimagin(?:e|es|ed|ing)\b/i],
  ['curated', /\bcurated\b/i],
  ['em dash', /—/],
]

/** What in `text` breaks the voice: the names of the rules it trips, none when it is fine. */
function voiceProblems(text: string): string[] {
  return BANNED.filter(([, pattern]) => pattern.test(text)).map(([name]) => name)
}

function sourceFiles(path: string, found: string[] = []): string[] {
  const full = join(SRC, path)
  if (statSync(full).isDirectory()) {
    for (const entry of readdirSync(full)) {
      if (entry === '__tests__') continue
      sourceFiles(join(path, entry), found)
    }
  } else if (/\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path)) {
    found.push(full)
  }
  return found
}

const messages = ['.', '../../shared']
  .flatMap((path) => sourceFiles(path))
  .filter((file) => file.endsWith('.messages.ts'))
const files = [...new Set([...SCOPE.flatMap((path) => sourceFiles(path)), ...messages])]
const copy = files.flatMap((full) =>
  shownText(full, readFileSync(full, 'utf8')).map((text) => ({ file: relative(SRC, full), text }))
)

describe('product voice on redesigned pages', () => {
  it('reads the copy it is meant to guard', () => {
    // A scan that finds nothing passes everything: prove it reaches components and helpers.
    expect(files.length).toBeGreaterThan(5)
    const texts = copy.map((c) => c.text)
    expect(texts).toContain('Compare both modes')
    expect(texts).toContain('What if')
    // A template literal's text, from the sentences loanCopy.ts builds.
    expect(texts.some((t) => t.includes('would never be repaid'))).toBe(true)
    // A messages file beside its page's folder, and one in shared/.
    expect(texts).toContain('Manage account')
    expect(texts).toContain('Deleted rows your imports skip')
  })

  it('catches each banned word, its inflections and an em dash', () => {
    for (const sample of [
      'A calmer view',
      'Seamlessly synced',
      'Effortless saving',
      'An intuitive form',
      'Delightful charts',
      'Elevate your budget',
      'Empowering you',
      'Unlock insights',
      'Your money journey',
      'Loans, reimagined',
      'A curated list',
      'Done — sooner',
    ]) {
      expect(voiceProblems(sample), sample).not.toEqual([])
    }
    expect(voiceProblems('Finish sooner, or pay less each month.')).toEqual([])
  })

  it('finds no banned word and no em dash in the copy', () => {
    const problems = copy
      .filter((c) => !ALLOWED.some((a) => a.file === c.file && a.text === c.text))
      .map((c) => ({ ...c, problems: voiceProblems(c.text) }))
      .filter((c) => c.problems.length > 0)
    expect(problems).toEqual([])
  })
})
