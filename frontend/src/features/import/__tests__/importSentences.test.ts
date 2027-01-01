/**
 * What an import says of itself in a line: the button that starts it, a bank statement's summary, its
 * result, and a move it found twice. Each sentence in English, with one and with several, and none
 * kept in the language it was first read in. Invented names and amounts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { unmovedTexts } from '../../../__tests__/unmovedTexts'
import { openLanguage } from '../../../core/language'
import { bankSummary, joinsText } from '../bankSummary'
import { BANK_SUMMARY } from '../bankSummary.messages'
import { changeText } from '../changeText'
import { importAction } from '../importAction'
import { joinsText as joinsCell, mirroredAfterImport, unnamedLoansOf } from '../importFlow'
import { importResultText } from '../importResult'
import { importSourceName, KEPT_SOURCE } from '../importSourceName'
import type { BankSummaryInput } from '../bankSummary'
import type { BankFileRow, RowEditView } from '../importFlow'
import type { ImportCounts } from '../importResult'

const READY = { newRows: 0, otherChanges: false, counting: false, importing: false }
const buttons = () =>
  [
    { countFailed: true },
    { newRows: null },
    { newRows: 1 },
    { newRows: 1204 },
    { newRows: 1, changedRows: 1204 },
    { newRows: 3, changedRows: 2 },
    { changedRows: 1 },
    { changedRows: 1204 },
    { otherChanges: true },
    {},
  ].map((input) => importAction({ ...READY, ...input }).label)

const NOTHING: ImportCounts = {
  ...{ imported: 0, edited: 0, joined: 0, existed: 0, invalid: 0 },
  ...{ linked: 0, toCheck: 0, waiting: 0, alreadyWaiting: 0, outsideDates: 0 },
}
const REST = { invalid: 3, linked: 4, toCheck: 5, waiting: 6, alreadyWaiting: 7, outsideDates: 8 }
const results = () =>
  [
    {},
    { imported: 1 },
    { imported: 12 },
    { existed: 1 },
    { existed: 12 },
    { imported: 1, linked: 1, toCheck: 1 },
    { imported: 12, existed: 2, ...REST },
    { joined: 1 },
    { edited: 1, linked: 1, toCheck: 1 },
    { imported: 1, edited: 2, joined: 3, existed: 9, ...REST },
  ].map((counts) => importResultText({ ...NOTHING, ...counts }))

const sources = () =>
  [
    KEPT_SOURCE.upload,
    KEPT_SOURCE.statements,
    KEPT_SOURCE.statementCount(3),
    KEPT_SOURCE.pasted,
    KEPT_SOURCE.sheet(''),
    KEPT_SOURCE.sheet('TAB-A (2)'),
    'Google Sheet (daily sync)',
    'Email import (ONE.csv)',
    'API import (TWO.csv)',
  ].map(importSourceName)

const statement = (name: string, targetAccount: string): BankFileRow => ({
  file: new File(['x'], name),
  bytes: new Uint8Array(),
  bankId: 'revolut',
  confidence: 1,
  meta: {},
  targetAccount,
})
const FILES = [statement('ONE.csv', 'ACCOUNT-A'), statement('TWO.csv', 'ACCOUNT-B')]
const CATEGORIES = ['CAT-A', 'CAT-B', 'CAT-C', 'CAT-D', 'CAT-E']
const WAITS = { checks: [{ rows: 2, as_of_date: '2026-06-30', account: 'ACCOUNT-A' }], already: 1 }
const rows = ['2026-04-14', '2026-07-01'].map((day) => [day])
const summary = (input: Partial<BankSummaryInput>) => {
  const all = { files: FILES.slice(0, 1), rows, dateColumn: 0, selected: new Set([0, 1]) }
  const { line, otherAccount, notes, joins } = bankSummary(
    { ...all, alreadyHere: [], invalid: 0, newCategories: [], ...input },
    2026
  )
  return [line, otherAccount, ...notes, joins].filter((text) => text !== null)
}
const other = (count: number, files: BankFileRow[]) => ({
  ...{ name: 'ACCOUNT-C', rows: count },
  files: files.map(({ file }) => file),
})
const joined = (joining: string[], asking: number) => joinsText({ joining, asking })!
const summaries = () => [
  summary({}),
  summary({ files: FILES, newRows: [0], newCategories: CATEGORIES.slice(0, 2), invalid: 1 }),
  summary({ dateColumn: undefined, newCategories: CATEGORIES, invalid: 1204 }),
  summary({ dateColumn: undefined, newRows: [0], alreadyHere: [1] }),
  summary({ newRows: [], rowsThatWait: WAITS, alreadyHere: [0, 1] }),
  summary({ newRows: [], rowsThatWait: { checks: [], already: 2 } }),
  summary({ newRows: [], joins: { joining: ['SHOP-A'], asking: 1 } }),
  summary({ newRows: [], alreadyHere: [0, 1] }),
  summary({ newRows: [], alreadyHere: [0] }),
  summary({ selected: new Set(), newRows: null }),
  summary({ selected: new Set(), newRows: null, joins: { joining: ['SHOP-A'], asking: 0 } }),
  summary({ otherAccount: other(1204, []) }),
  summary({ files: FILES, otherAccount: other(2, FILES.slice(0, 1)) }),
  summary({ files: FILES, otherAccount: other(2, FILES) }),
]
const joins = () => [
  joined([], 1),
  joined([], 1204),
  joined(['SHOP-A', 'SHOP-A'], 0),
  joined(['SHOP-A', 'SHOP-B', 'SHOP-C', 'SHOP-D', 'SHOP-E'], 2),
]

const mirrored = () =>
  [1, 2].flatMap((n) => {
    const issues = [
      { kind: 'mirrored_move', names: ['ACCOUNT-A', 'ACCOUNT-B'], pairs: Array(n).fill({}) },
    ]
    return [
      mirroredAfterImport(issues, n, 0),
      mirroredAfterImport(issues, 0, 0),
      mirroredAfterImport([], 0, n),
      mirroredAfterImport(issues, n, n).split('. ').slice(2).join('. '),
    ]
  })

const PAIR = { transaction: { description: 'SHOP-A', date: '2026-04-14' } }
const LINE = { date: '2026-04-14', amount: 5, currency: 'EUR', description: '', account: '' }
const cells = () => [
  joinsCell(PAIR as never),
  ...(['description', 'account'] as const).map(
    (changed) => changeText({ changed, was: LINE, line: LINE } as unknown as RowEditView).was
  ),
  ...[1, 2].map((count) => unnamedLoansOf([], count)!.message),
]

beforeEach(() => {
  // In the rows' own year: a date of any other names its year.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 6, 2, 12) })
})
afterEach(() => {
  vi.useRealTimers()
  return openLanguage('en')
})

/** With each space that holds a line together as "_". */
const seen = <T>(texts: T): T => JSON.parse(JSON.stringify(texts).replaceAll('\u00a0', '_')) as T

describe('in English', () => {
  it('what the button says', () => {
    expect(buttons()).toMatchInlineSnapshot(`
      [
        "Import selected rows",
        "Counting new rows",
        "Import 1 new row",
        "Import 1,204 new rows",
        "Import 1 new row, update 1,204",
        "Import 3 new rows, update 2",
        "Update 1 transaction",
        "Update 1,204 transactions",
        "Import (no new rows)",
        "Nothing new to import",
      ]
    `)
  })
  it('the result in a line', () => {
    expect(results()).toMatchInlineSnapshot(`
      [
        "Imported 0 transactions",
        "Imported 1 transaction",
        "Imported 12 transactions",
        "No new transactions. Its one row was imported before, so it was skipped.",
        "No new transactions. All 12 rows were imported before, so they were skipped.",
        "Imported 1 transaction (1 linked into a transfer, 1 pair to check)",
        "Imported 12 transactions (2 already imported, skipped, 3 invalid, 4 linked into transfers, 5 pairs to check, 6 waiting at a balance check, 7 already waiting at a balance check, 8 outside date range)",
        "0 added, 1 joined.",
        "1 updated, 1 linked into a transfer, 1 pair to check.",
        "1 added, 2 updated, 3 joined, 9 already here, 3 invalid, 4 linked into transfers, 5 pairs to check, 6 waiting at a balance check, 7 already waiting at a balance check, 8 outside date range.",
      ]
    `)
  })
  it('where an import came from', () => {
    expect(sources()).toMatchInlineSnapshot(`
      [
        "File upload",
        "Bank statements",
        "3 statements",
        "Pasted CSV",
        "Google Sheet",
        "Google Sheet (TAB-A (2))",
        "Google Sheet (daily sync)",
        "Email import (ONE.csv)",
        "API import (TWO.csv)",
      ]
    `)
  })
  it("a statement's summary", () => {
    expect(seen(summaries())).toMatchInlineSnapshot(`
      [
        [
          "Revolut file recognised: 2 entries, 14_Apr to 1_Jul.",
          "Goes into ACCOUNT-A.",
        ],
        [
          "Revolut files recognised: 1 entry, 14_Apr.",
          "Goes into ACCOUNT-A and ACCOUNT-B.",
          "New categories: CAT-A and CAT-B.",
          "1 row can't be imported as it is. Check the columns to see why.",
        ],
        [
          "Revolut file recognised: 2 entries.",
          "Goes into ACCOUNT-A.",
          "New categories: CAT-A, CAT-B, CAT-C and 2 more.",
          "1,204 rows can't be imported as they are. Check the columns to see why.",
        ],
        [
          "Revolut file recognised: 1 entry.",
          "Goes into ACCOUNT-A.",
          "1 entry in it is here already and stays as it is.",
        ],
        [
          "Revolut file recognised: nothing goes in right away.",
          "2 entries will wait at your 30 Jun 2026 check on ACCOUNT-A, for you to import or skip.",
          "1 entry waits at a balance check already.",
          "2 entries in it are here already and stay as they are.",
        ],
        [
          "Revolut file recognised: nothing new to import.",
          "2 entries wait at a balance check already.",
        ],
        [
          "Revolut file recognised: nothing new to import.",
          "1 entry joins a payment you added (SHOP-A). 1 more may be one too.",
        ],
        [
          "Revolut file recognised: all 2 entries in it are here already.",
        ],
        [
          "Revolut file recognised: every entry in it is here already.",
        ],
        [
          "Revolut file recognised, but none of its rows can be imported as they are.",
          "Check the columns to see why.",
        ],
        [
          "Revolut file recognised: nothing new to import.",
          "1 entry joins a payment you added (SHOP-A).",
        ],
        [
          "Revolut file recognised: 2 entries, 14_Apr to 1_Jul.",
          "1,204 entries are in ACCOUNT-C already, with the same dates and amounts. Does this statement belong there?",
          "Goes into ACCOUNT-A.",
        ],
        [
          "Revolut files recognised: 2 entries, 14_Apr to 1_Jul.",
          "2 entries are in ACCOUNT-C already, with the same dates and amounts. Does ONE.csv belong there?",
          "Goes into ACCOUNT-A and ACCOUNT-B.",
        ],
        [
          "Revolut files recognised: 2 entries, 14_Apr to 1_Jul.",
          "2 entries are in ACCOUNT-C already, with the same dates and amounts. Do ONE.csv and TWO.csv belong there?",
          "Goes into ACCOUNT-A and ACCOUNT-B.",
        ],
      ]
    `)
  })
  it('entries that look like a payment added by hand', () => {
    expect(joins()).toMatchInlineSnapshot(`
      [
        "1 entry may be a payment you added.",
        "1,204 entries may be payments you added.",
        "2 entries join payments you added (SHOP-A).",
        "5 entries join payments you added (SHOP-A, SHOP-B, SHOP-C and 2 more). 2 more may be too.",
      ]
    `)
  })
  it('a move that came in twice', () => {
    expect(mirrored()).toMatchInlineSnapshot(`
      [
        "1 move between your accounts came in twice, once from each account (ACCOUNT-A and ACCOUNT-B). The two rows were linked into one transfer, so it counts once.",
        "1 move between your accounts looks like it came in twice, once from each account (ACCOUNT-A and ACCOUNT-B). If so, it counts twice in your balances. To fix it, delete this import under Recent imports, import again and choose Link each pair into one transfer in the preview, or list the move once in the sheet.",
        "1 pair of rows may be one move recorded twice, but not surely enough to link on its own. Both rows came in as they are, and the pair waits in the transfers to check.",
        "1 more pair of rows may be one move recorded twice, but not surely enough to link on its own. Both rows came in as they are, and the pair waits in the transfers to check.",
        "2 moves between your accounts came in twice, once from each account (ACCOUNT-A and ACCOUNT-B). Each pair was linked into one transfer, so each move counts once.",
        "2 moves between your accounts look like they came in twice, once from each account (ACCOUNT-A and ACCOUNT-B). If so, they count twice in your balances. To fix it, delete this import under Recent imports, import again and choose Link each pair into one transfer in the preview, or list each move once in the sheet.",
        "2 pairs of rows may each be one move recorded twice, but not surely enough to link on their own. The rows came in as they are, and the pairs wait in the transfers to check.",
        "2 more pairs of rows may each be one move recorded twice, but not surely enough to link on their own. The rows came in as they are, and the pairs wait in the transfers to check.",
      ]
    `)
  })
  it('cells of the preview, and loan rows with no name', () => {
    expect(seen(cells())).toMatchInlineSnapshot(`
      [
        "Joins SHOP-A, 14_Apr",
        "No description",
        "No account",
        "1 loan row has no name yet. Name it in Who owes whom.",
        "2 loan rows have no name yet. Name them in Who owes whom.",
      ]
    `)
  })
})

it("keeps a file's own name, and the words an import was kept under", () => {
  expect(importSourceName('statements-2026.csv')).toBe('statements-2026.csv')
  expect(importSourceName('constructor')).toBe('constructor')
  expect(importSourceName('007 statements')).toBe('007 statements')
  expect([KEPT_SOURCE.upload, KEPT_SOURCE.sheet('TAB-A'), KEPT_SOURCE.statementCount(2)]).toEqual([
    'File upload',
    'Google Sheet (TAB-A)',
    '2 statements',
  ])
})

it('says all of it in the language of the moment', async () => {
  const all = () => [
    ...[...buttons(), ...results(), ...sources(), ...summaries().flat(), ...joins()],
    ...[...mirrored(), ...cells(), BANK_SUMMARY.about],
  ]
  all()
  await openLanguage('en-XA')
  const page = document.createElement('div')
  page.replaceChildren(
    ...all().map((textContent) => Object.assign(document.createElement('p'), { textContent }))
  )
  expect(
    unmovedTexts(page, [
      ...['A', 'B', 'C'].map((x) => `ACCOUNT-${x}`),
      ...['A', 'B', 'C', 'D', 'E'].map((x) => `SHOP-${x}`),
      ...[...CATEGORIES, 'TAB-A', 'ONE.csv', 'TWO.csv', 'Revolut'],
    ])
  ).toEqual([])
})
