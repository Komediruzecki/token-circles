/**
 * The app's words are English until translations exist (docs/plans/languages.md). A loan's
 * bank-match section said "(otplatni plan)", a guidance question "(treći stup)", and Gross to Net
 * put a payslip's word beside each of its own: "bruto", "porez na dohodak", "MIO I".
 *
 * What reads Croatian statements keeps its Croatian: import categorisation, bank formats, region
 * detection and the matchers that read a statement's text (a cash withdrawal, a transfer). Those
 * live in the files skipped below, and none of them is shown as UI copy.
 *
 * A name is no word to translate: a town, a person, a bank, a newspaper.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is under the source tree */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { shownText } from './shownText'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const DIRS = [
  join(ROOT, 'frontend', 'src'),
  join(ROOT, 'shared'),
  // The mails, and the answers of the API a page shows as they are.
  join(ROOT, 'worker', 'src'),
]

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
  /shared\/filing\//,
  /shared\/joinedLines\.ts$/,
  /shared\/payeeText\.ts$/,
  // The category names that mean pay, in either language.
  /shared\/salary\.ts$/,
  // The cases both runtimes are tested with.
  /shared\/contract\//,
]

/** Proper names: every Croatian town and its county, for the gross to net calculator. */
const NAMES_PLACES = [/shared\/pay\/hrTown(Row)?s\.ts$/]

/** The app's other languages: their texts, and the test language's letters (docs/languages.md). */
const OTHER_LANGUAGES = [/\.messages\.hr\.ts$/, /shared\/i18n\/testLanguage\.ts$/]

const NOT_ENGLISH = [...READS_STATEMENTS, ...NAMES_PLACES, ...OTHER_LANGUAGES]

/** What a data file holds that nobody reads: ids, addresses, and names to match. */
const NOT_WORDS = new Set([
  'id',
  'sourceId',
  'sourceIds',
  'url',
  'sourceUrl',
  'link',
  'names',
  'exactNames',
])
/** An address, or the end of one: `${TAX_OFFICE}` and then `oporezivanje-rada/4747`. */
const ADDRESS = /^(?:https?:\S*|[\w-]+\/\d+)$/

/** Letters English has no use for here: Croatian's own, and German's. */
const FOREIGN_LETTERS = /[čćšžđČĆŠŽĐäöüßÄÖÜ]/
/** Offices and gazettes by their Croatian initials. */
const CROATIAN_INITIALS = /\b(?:DZS|HZMO|HZZO|JOPPD|MIO|NN|OIB)\b/
/**
 * Croatian words by their stems, as they look without their accents: a repayment plan's, a
 * payslip's, a statistic's, and those of a German source.
 */
const FOREIGN_STEMS = [
  'otplatn',
  'anuitet',
  'ostatk',
  'vrijednost',
  'obroc',
  'isplat',
  'kamatn',
  'proporcionaln',
  'konformn',
  // A payslip and the tax office.
  'bruto',
  'porez',
  'dohod',
  'mirovin',
  'doprinos',
  'odbit',
  'primitk',
  'neoporez',
  'obracun',
  'godisnj',
  'nagrad',
  'prigodn',
  'prehran',
  'poslodav',
  'osiguranj',
  'zdravstv',
  'osobn',
  'uplat',
  'racun',
  // A place, a paper, a table of figures.
  'zupanij',
  'narodn',
  'novin',
  'konob',
  'mjesec',
  'kucanst',
  'potrosn',
  'siromas',
  'pokazatelj',
  'karakteristik',
  // German sources.
  'haushalt',
  'ausgab',
  'konsumausgab',
  'entgelt',
  'mietbelast',
  'mikrozensus',
  'wirtschaftsrechn',
  'unerwartet',
]
/** Whole words only: each is the start of an English word too. */
const FOREIGN_WORDS = ['stup', 'neto', 'placa', 'odmor', 'dar', 'vrsta', 'kuce', 'kein', 'fuer']

/** The first Croatian or German letter or word in `text`, or null. */
function foreignIn(text: string): string | null {
  if (ADDRESS.test(text)) return null
  const hit = FOREIGN_LETTERS.exec(text) ?? CROATIAN_INITIALS.exec(text)
  if (hit) return hit[0]
  const words = text.toLowerCase().match(/[a-z]+/g) ?? []
  return (
    words.find(
      (word) => FOREIGN_WORDS.includes(word) || FOREIGN_STEMS.some((stem) => word.startsWith(stem))
    ) ?? null
  )
}

function files(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry === '__tests__' || entry === 'node_modules') continue
      files(full, out)
    } else if (/\.(tsx?|json)$/.test(entry) && !entry.endsWith('.d.ts')) {
      out.push(full)
    }
  }
  return out
}

/** Every text in a data file, but its addresses and the names it matches by. */
function textIn(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([key, part]) => (NOT_WORDS.has(key) ? [] : textIn(part)))
}

describe('the words the app shows', () => {
  it('are English outside the files that read Croatian statements', () => {
    const found: string[] = []
    for (const file of DIRS.flatMap((dir) => files(dir))) {
      const rel = relative(ROOT, file)
      if (NOT_ENGLISH.some((pattern) => pattern.test(rel))) continue
      const source = readFileSync(file, 'utf8')
      for (const text of rel.endsWith('.json')
        ? textIn(JSON.parse(source))
        : shownText(file, source)) {
        const hit = foreignIn(text)
        if (hit !== null) found.push(`${rel}: "${hit}" in "${text.trim().slice(0, 80)}"`)
      }
    }
    expect(found).toEqual([])
  }, 30_000)

  it('stand beside English numbers, whatever language the device is in', () => {
    // On a Croatian phone "1.234,56 €" stood in some dialogs, and "€1,234.56" in all the rest.
    const deviceOwn =
      /NumberFormat\(\s*(?:undefined|\[\]|\))|\.toLocaleString\(\s*(?:undefined|\))/g
    const found = DIRS.flatMap((dir) => files(dir))
      .filter((file) => !file.endsWith('.json'))
      .flatMap((file) =>
        [...readFileSync(file, 'utf8').matchAll(deviceOwn)].map(
          (match) => `${relative(ROOT, file)}: ${match[0]}`
        )
      )
    expect(found).toEqual([])
  })

  it('are read beside a value too, and never in a comment', () => {
    const page = '/* bruto */ export const Head = () => <h2>{name()} (neto)</h2> // porez'
    expect(shownText('Head.tsx', page).map((text) => text.trim())).toEqual(['(neto)'])
    const sum = 'const first = <T>(list: T[]) => list[0]\nexport const said = `${first([1])} neto`'
    expect(shownText('sum.ts', sum)).toEqual([' neto'])
  })

  it('are English in the changelog, which the app shows as it is', () => {
    const lines = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8').split('\n')
    expect(lines.filter((line) => foreignIn(line) !== null)).toEqual([])
  })

  it.each([
    ['Gross a month (bruto)', 'bruto'],
    ['porez na dohodak', 'porez'],
    ['MIO II', 'MIO'],
    ['Town decision, NN 157/23', 'NN'],
    ['Zagrebačka county', 'č'],
    ['Pokazatelji siromastva', 'pokazatelji'],
    ['Kein Geld fuer unerwartete Ausgaben', 'kein'],
    ['https://narodne-novine.nn.hr/clanci/sluzbeni/2024_12_152_2505.html', null],
    ['oporezivanje-rada/4747', null],
    ['neto/bruto', 'neto'],
    ['Primitive placards, a novel and a darn good net', null],
  ])('reads "%s" as it should', (text, hit) => {
    expect(foreignIn(text)).toBe(hit)
  })
})
