/**
 * A title, a label, a button and a menu have one capital, like "Add transaction" (docs/languages.md).
 * About half of the dialogs gave every word its own ("Due Date", "Save Changes") until 25 Dec 2026.
 *
 * It reads the source as the English diff does (scripts/i18n-english-diff.mjs) and looks at what is
 * short and has no full stop: two words with a capital side by side are a title in the old style, or a
 * name, and a name is in NAMES. What stands after one of QUOTES is another label by its own name, with
 * the capital it has there: "Close Mark paid", "Open Transactions". A small word between the two makes no
 * difference ("Rent vs Buy"), unless the second is in PLACES: "Back to Dashboard".
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from the two folders
   below, not supplied by anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { englishOf, readsEnglish } from '../../scripts/i18n-english-diff.mjs'

const ROOT = join(import.meta.dirname, '..', '..', '..')

const NAMES = [
  'Token Circles',
  'Where It Went',
  'In the Jar Core Sample',
  'In the Jar',
  'Google Sheet',
  'Home Screen',
  'United Kingdom',
  'United States',
  'German',
  'Croatian',
  'Official Gazette',
  'Contributions Act',
  'Income Tax Act',
  'IBM Plex Sans',
  // The part of Retirement by that name.
  "Retirement's Advanced",
  // The first profile's name, saved under it by both runtimes.
  'Personal Profile',
]

const QUOTES = new Set(['Open', 'Close', 'About', 'Undo', 'From', 'Put', 'Start', 'Filter'])
/** What a small word leads to, by its first word: a page, a tour, a plan, a country, a month. */
const PLACES = new Set([
  'Croatia',
  'Dashboard',
  'December',
  'Home',
  'Import',
  'Money',
  'Premium',
  'Settings',
  'Transactions',
  'Who',
])

/** Files and folders that are not read, from the repository's root. */
const NOT_READ = [
  // Somebody's own words: example data, brands, towns, and what banks and sheets write.
  'frontend/src/components/badgeGlyphs.ts',
  'frontend/src/core/bankImport/',
  'frontend/src/core/demoMode.ts',
  'frontend/src/core/storage/exampleSeed.ts',
  'frontend/src/features/import/sampleTemplate.ts',
  'frontend/src/features/subscriptionBrands.tsx',
  'frontend/src/features/subscriptionCatalog.ts',
  'shared/bankImport/',
  'shared/importMapping',
  'shared/pay/',
  // The PDF reports and the API's answers. The Worker has the same words, and both change together.
  'frontend/src/core/storage/clientPdfReports.ts',
  'frontend/src/core/storage/handlers/',
  'frontend/src/core/storage/reportCharts.ts',
  // Thrown for the console.
  'frontend/src/core/api.ts',
  // Rewritten on branches of their own. Take one out once its branch is merged.
  'frontend/src/features/billsRedesign/BillEditorDialog.tsx',
  'frontend/src/features/categoriesRedesign/CategoriesRedesign.tsx',
  'frontend/src/features/Import.tsx',
  'frontend/src/features/import/',
]

/** The forms of an account, a holding and a housing cost, until they are rewritten as well. */
const FORMS: Record<string, readonly string[]> = {
  'frontend/src/features/accountsRedesign/AccountsRedesign.tsx': [
    'Edit Account',
    'Add Account',
    'Account Name',
    'Account Type',
    'Credit Limit',
    'Overdraft Limit',
    'Interest Rate (%)',
    'Bank / Institution',
    'Starting Balance ({})',
    'Starting Date',
    'Current Balance ({})',
    'Balance Currency',
    'Save Changes',
  ],
  'frontend/src/features/Housing.tsx': [
    'Add Housing Expense',
    'Expense Type',
    'Property Tax',
    'Property / Description',
    'Monthly Amount',
    'Due Month',
    'Due Day',
    'Add Expense',
  ],
  'frontend/src/features/portfolioRedesign/PortfolioRedesign.tsx': [
    'Edit Holding',
    'Add Holding',
    'Ticker Symbol',
    'Purchase Price ({})',
    'Purchase Date',
  ],
}

const CAPITAL = /^\p{Lu}[\p{Ll}'’]+$/u
const SMALL = /^\p{Ll}{1,3}$/u

/** The first two words of `text` that each have a capital and are no name, or null. */
function titleCase(text: string): string | null {
  // A sentence, and an example of what to type ("e.g. Main checking").
  if (/[.?!]$/u.test(text) || text.split(' ').length > 8 || /\be\.g\./u.test(text)) return null
  const read = NAMES.reduce((left, name) => left.replaceAll(name, 'name'), text)
  const words = [...read.matchAll(/[\p{L}\p{N}'’]+/gu)]
  const wordAt = (at: number) => words[at]?.[0] ?? ''
  const endOf = (at: number) => words[at]!.index + wordAt(at).length
  /** Only a space, a stroke, a hyphen or an "&" stands between two words: no comma, no value. */
  const together = (at: number) =>
    at + 1 < words.length && /^[ /&-]+$/u.test(read.slice(endOf(at), words[at + 1]!.index))
  for (let at = 0; at < words.length; at++) {
    if (!CAPITAL.test(wordAt(at)) || !together(at)) continue
    const small = SMALL.test(wordAt(at + 1)) && together(at + 1)
    const last = small ? at + 2 : at + 1
    if (!CAPITAL.test(wordAt(last))) continue
    if (small ? PLACES.has(wordAt(last)) : QUOTES.has(wordAt(at))) continue
    return read.slice(words[at]!.index, endOf(last))
  }
  return null
}

function sources(path: string): string[] {
  if (statSync(path).isDirectory()) {
    return readdirSync(path).flatMap((name) => sources(join(path, name)))
  }
  const file = relative(ROOT, path)
  return readsEnglish(file) && !NOT_READ.some((part) => file.startsWith(part)) ? [file] : []
}

const texts = ['frontend/src', 'shared']
  .flatMap((folder) => sources(join(ROOT, folder)))
  .flatMap((file) =>
    englishOf(file, readFileSync(join(ROOT, file), 'utf8')).strings.map(({ text }) => ({
      file,
      text,
    }))
  )

describe('titles, labels, buttons and menus', () => {
  it('have one capital', () => {
    // A look that finds no text passes everything: these two are read.
    expect(texts.map(({ text }) => text)).toEqual(
      expect.arrayContaining(['Savings goals', 'Delete all transactions'])
    )
    const old = texts
      .filter(({ file, text }) => titleCase(text) !== null && !FORMS[file]?.includes(text))
      .map(({ file, text }) => `${file}: ${text}`)
    expect(old, 'one capital, like "Add transaction"; a name goes into NAMES').toEqual([])
  })

  it.each([
    ['Due Date', 'Due Date'],
    ['Flow & Heatmap', 'Flow & Heatmap'],
    ['Giro / Checking', 'Giro / Checking'],
    ['Year-end Tax Summary', 'Year-end Tax'],
    ['Yes, Delete Profile', 'Delete Profile'],
    ['Switch to Local Mode', 'Switch to Local'],
    ['Rent vs Buy', 'Rent vs Buy'],
    ['Gross to Net (Croatia)', 'Gross to Net'],
    ['Open Spending Categories', 'Spending Categories'],
    ['Token Circles setup, Next Step', 'Next Step'],
  ])('are in the old style in "%s"', (text, both) => {
    expect(titleCase(text)).toBe(both)
  })

  it.each([
    'Add transaction',
    'Year-end tax summary',
    'Open Transactions',
    'Close Mark paid',
    'Settings, Data',
    'Back to Dashboard',
    'Filter Dashboard by tag',
    'Registration in Croatia, a year',
    'Welcome to Token Circles',
    'Clear IndexedDB & reload',
    'Generate PDF report',
    'e.g. Example Shop',
    'The Danger Zone deletes for good.',
  ])('may say "%s"', (text) => {
    expect(titleCase(text)).toBeNull()
  })
})
