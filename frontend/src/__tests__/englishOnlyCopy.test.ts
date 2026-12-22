/**
 * The app's words are English until translations exist. A loan's bank-match section said
 * "(otplatni plan)", and its fields named the Croatian terms of a bank's repayment plan; a guidance
 * question said "(treći stup)".
 *
 * What reads Croatian statements keeps its Croatian: import categorisation, bank formats, region
 * detection and the matchers that read a statement's text (a cash withdrawal, a transfer). Those
 * live in the files skipped below, and none of them is shown as UI copy.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is under the source tree */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const DIRS = [join(ROOT, 'frontend', 'src'), join(ROOT, 'shared')]

/** Files that read statements, not UI: their Croatian is data. */
const READS_STATEMENTS = [
  /bankImport\//,
  /categoryClassifier\.ts$/,
  /categoryRules\.ts$/,
  /importMapping\.ts$/,
  /region\w*\.ts$/,
  /recurringPayments\.ts$/,
  /transferLinks\.ts$/,
  /fuzzySearch\.ts$/,
  /transactionPage\.ts$/,
  /loanSchedule\.ts$/,
  /contract\/scenarios\//,
  /shared\/filing\//,
]

/** Proper names: every Croatian town and its county, for the gross to net calculator. */
const NAMES_PLACES = [/shared\/pay\/hrTown(Row)?s\.ts$/]

/** A payslip's own terms, small beside their English on the gross to net page. */
const PAYSLIP_TERMS = [/grossNet\/payTerms\.ts$/]

/** Letters only Croatian uses here. */
const CROATIAN_LETTERS = /[čćšžđČĆŠŽĐ]/
/** Words of a Croatian repayment plan or pension, by their stems. */
const CROATIAN_STEMS = [
  'otplatn',
  'anuitet',
  'ostatk',
  'vrijednost',
  'obroc',
  'isplat',
  'kamatn',
  'proporcionaln',
  'konformn',
]
/** Whole words only: "stup" (a pension pillar) is the start of English words too. */
const CROATIAN_WORDS = ['stup']

/** The first Croatian letter or word in `text`, or null. */
function croatianIn(text: string): string | null {
  const letter = CROATIAN_LETTERS.exec(text)
  if (letter) return letter[0]
  const words = text.toLowerCase().match(/[a-z]+/g) ?? []
  return (
    words.find(
      (word) =>
        CROATIAN_WORDS.includes(word) || CROATIAN_STEMS.some((stem) => word.startsWith(stem))
    ) ?? null
  )
}

function files(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry === '__tests__' || entry === 'node_modules') continue
      files(full, out)
    } else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith('.d.ts')) {
      out.push(full)
    }
  }
  return out
}

/** The text of every string literal and JSX text on a line, comments taken out. */
function shownText(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
  const strings = [...code.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`|>([^<>{}]+)</g)]
  return strings.map((m) => m[1] ?? m[2] ?? m[3] ?? m[4] ?? '')
}

describe('the words the app shows', () => {
  it('are English outside the files that read Croatian statements', () => {
    const found: string[] = []
    for (const file of DIRS.flatMap((dir) => files(dir))) {
      const rel = relative(ROOT, file)
      if (
        [...READS_STATEMENTS, ...NAMES_PLACES, ...PAYSLIP_TERMS].some((pattern) =>
          pattern.test(rel)
        )
      )
        continue
      for (const text of shownText(readFileSync(file, 'utf8'))) {
        const hit = croatianIn(text)
        if (hit !== null) found.push(`${rel}: "${hit}" in "${text.trim().slice(0, 80)}"`)
      }
    }
    expect(found).toEqual([])
  })
})
