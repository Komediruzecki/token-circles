/**
 * Why a sheet, a file or an import's saved choices are refused, what Map columns calls each column, and
 * what the reader of a bank's statement says of a file: each sentence in English, and none kept in the
 * language it was first read in. Both runtimes run these rules; when each refuses is held by
 * importSourceSchema.test.ts, importUploadReader.test.ts, the import choices' contract and the tests of
 * the statements. Invented names and amounts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as XLSX from 'xlsx'
import { processFiles } from '../../../../shared/bankImport/process'
import { checkImportChoices, IMPORT_CHOICE_NAMES_MAX } from '../../../../shared/importChoices'
import { FIELD_NAMES } from '../../../../shared/importMapping'
import { IMPORT_FIELDS } from '../../../../shared/importMapping.messages'
import { IMPORT_PLAN } from '../../../../shared/importPlan.messages'
import {
  checkImportSourceCreate,
  foreignSourceAccount,
  IMPORT_SOURCE_LABEL_MAX,
} from '../../../../shared/importSourceSchema'
import { IMPORT_SOURCE_MESSAGES } from '../../../../shared/importSourceSchema.messages'
import { readUploadedSheet, uploadRefusal } from '../../../../shared/importUpload'
import { IMPORT_UPLOAD_MESSAGES } from '../../../../shared/importUpload.messages'
import { ROW_GUARD_MESSAGES } from '../../../../shared/rowGuard'
import { unmovedTexts } from '../../__tests__/unmovedTexts'
import { openLanguage } from '../language'
import { readUploadWithin, uploadReader } from '../storage/handlers/uploadRead'
import type { Checked } from '../../../../shared/refusal'

const SHEET = 'https://docs.google.com/spreadsheets/d/invented-sheet/edit'
const bytes = (text: string) => new TextEncoder().encode(text)
const why = (checked: Checked<unknown>) => (checked.ok ? {} : checked.fields)

const source = (body: object) => why(checkImportSourceCreate({ config: { url: SHEET }, ...body }))
const sheets = () => [
  source({ config: { url: 'invented' } }),
  source({ config: { url: 'https://docs.google.com/spreadsheets/d/e/2PACX-invented/pub' } }),
  source({ label: 5, kind: 'x', schedule: 'x', config: 'x' }),
  source({ label: 'x'.repeat(IMPORT_SOURCE_LABEL_MAX + 1) }),
  foreignSourceAccount(),
  // The answers of the routes themselves.
  IMPORT_SOURCE_MESSAGES.sheetUnreadable,
  IMPORT_SOURCE_MESSAGES.sheetEmpty,
  IMPORT_SOURCE_MESSAGES.notFound,
]

const upload = (name: string, content: Uint8Array, sheet?: string) =>
  why(
    readUploadedSheet(
      XLSX as never,
      { name, type: '', size: content.length, bytes: content },
      sheet
    )
  )
const workbook = () => {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Date'], ['2026-01-02']]), 'Full')
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([]), 'Empty')
  return new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)
}
/** What SheetJS never does with a file of its own: give up on one, or find no sheet in it. */
const readBy = (read: () => unknown) =>
  why(
    readUploadedSheet({ ...XLSX, read } as never, {
      ...{ name: 'invented.xlsx', type: '' },
      ...{ size: 5, bytes: workbook() },
    })
  )
const files = () => [
  uploadRefusal(null)?.fields,
  uploadRefusal({ size: 11 * 1024 * 1024 })?.fields,
  upload('invented.csv', bytes('')),
  upload('invented.xlsx', workbook().slice(0, 200)),
  upload('invented.xlsx', workbook(), 'Empty'),
  readBy(() => {
    throw new Error('Unsupported file')
  }),
  readBy(() => ({ SheetNames: [] })),
  // A slow one is stopped in the browser.
  IMPORT_UPLOAD_MESSAGES.tooSlow,
]

const many = Array.from({ length: IMPORT_CHOICE_NAMES_MAX + 1 }, (_, i) => `NAME-${String(i)}`)
const WRONG = {
  mapping: 5,
  category_types: 5,
  picked_types: 5,
  account_types: 5,
  account_balances: 5,
  account_balance_dates: 5,
  start_date: 'soon',
  handling: 5,
  check_reason: 'x',
}
const choices = () => [
  why(checkImportChoices({ url: SHEET, ...WRONG })),
  why(checkImportChoices({ url: SHEET, picked_types: many })),
]

const HEAD =
  'Account,Flag,Date,Payee,Category Group/Category,Category Group,Category,Memo,Outflow,Inflow,Cleared'
const line = (account: string, date: string, category: string, out = '5.00') =>
  `${account},,${date},SHOP,Fun: ${category},Fun,${category},,${out},0.00,Cleared`
const register = (...rows: string[]) => bytes([HEAD, ...rows, ''].join('\n'))
const REVOLUT = bytes(
  [
    'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance',
    'TRANSFER,Current,2026-01-02 10:00:00,2026-01-02 10:00:00,Transfer to IBKR,-5.00,0.00,EUR,COMPLETED,10',
    '',
  ].join('\n')
)
const DAY = '2026-01-02'
const STATEMENTS = [
  ['ONE.csv', register(line('Flat', 'x', 'Food'), line('Flat', DAY, 'Food', '5,00,1'))],
  [
    'TWO.csv',
    register(
      ...[line('Flat', 'x', 'Food'), line('Flat', 'y', 'Food')],
      ...[line('Flat', DAY, 'Food', '5,00,1'), line('Flat', DAY, 'Food', '6,00,1')]
    ),
  ],
  ['CLASH.csv', register(line('Flat', DAY, 'Flat'))],
  ['CLASHES.csv', register(...['Flat', 'Trip', 'Car'].map((name) => line(name, DAY, name)))],
  ['OTHER.csv', bytes('a,b\n1,2\n')],
  ['REVOLUT.csv', REVOLUT],
] as const
const statements = async () => {
  const said: string[] = []
  for (const [filename, content] of STATEMENTS) {
    const read = await processFiles([{ filename, bytes: content, targetAccount: '' }], {
      knownAccounts: ['Everyday'],
      transferRules: {
        ownAccounts: [],
        keywords: ['transfer to'],
        counterparts: { ibkr: 'Broker' },
      },
    })
    said.push(...read.perFile.flatMap((file) => file.error ?? []), ...read.warnings)
  }
  // A workbook, where nothing can open one.
  const sheet = { filename: 'SHEET.xls', bytes: bytes('PK'), targetAccount: '', bankId: 'pbz' }
  const read = await processFiles([sheet as never])
  return [...said, ...read.warnings]
}
/** The answers of the import itself, around the reasons of importPlan.ts. */
const answers = () => [
  IMPORT_PLAN.balanceOf({ name: 'NAME-A' }),
  IMPORT_PLAN.balances,
  IMPORT_PLAN.notWaiting,
  // A change planned from stored rows, which another device changed meanwhile.
  ROW_GUARD_MESSAGES.changed,
]

afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  await openLanguage('en')
})

describe('in English', () => {
  it('why a sheet is refused', () => {
    expect(sheets()).toMatchInlineSnapshot(`
      [
        {
          "config.url": "Paste the link to a Google Sheet. It starts with https://docs.google.com/spreadsheets/d/.",
        },
        {
          "config.url": "A "Publish to web" link can't be read. In Google Sheets, choose Share, set General access to "Anyone with the link", and paste that link instead.",
        },
        {
          "config": "Send the settings as an object, like {"url": "https://docs.google.com/spreadsheets/d/..."}.",
          "kind": "Choose google_sheet, google_drive_folder or bank_aggregator.",
          "label": "Give the source a name as text, or leave it blank.",
          "schedule": "Choose manual, on_open or daily.",
        },
        {
          "label": "Keep the name to 200 characters or fewer.",
        },
        {
          "default_account_id": "Choose an account from the list, or leave it blank.",
        },
        "Couldn't read that sheet. In Google Sheets, choose Share, set General access to "Anyone with the link", and paste that link instead. Or download the sheet as CSV and use the File upload tab.",
        "That sheet has no header row to read. Check the link points at the tab with your transactions.",
        "Source not found",
      ]
    `)
  })
  it('why a file is refused', () => {
    expect(files()).toMatchInlineSnapshot(`
      [
        {
          "file": "Choose a CSV or Excel file to upload.",
        },
        {
          "file": "That file is over 10 MB. Split it into smaller files and upload each one.",
        },
        {
          "file": "That file has no rows to import. Choose a file with its column names in the first row.",
        },
        {
          "file": "That file couldn't be read. Upload a CSV or Excel file.",
        },
        {
          "file": "That sheet has no rows to import. Choose another sheet.",
        },
        {
          "file": "That file couldn't be read. Upload a CSV or Excel file.",
        },
        {
          "file": "That spreadsheet has no sheets. Choose another file.",
        },
        "That file took too long to read. Upload it as a CSV file, or split it into smaller files.",
      ]
    `)
  })
  it('why the choices of an import are refused', () => {
    expect(choices()).toMatchInlineSnapshot(`
      [
        {
          "account_balance_dates": "Send the starting dates as an object of names and dates, like {"Savings": "2026-01-31"}.",
          "account_balances": "Send the starting balances as an object of names and amounts, like {"Savings": "250.00"}.",
          "account_types": "Send the account types as an object of names and types, like {"Savings": "savings"}.",
          "category_types": "Send the Category types as an object of names and types, like {"Groceries": "expense"}.",
          "check_reason": "Send the check reason as null, which clears it, or leave it out.",
          "handling": "Send the handling as an object, like {"mirroredMoves": "keep-both"}.",
          "mapping": "Send the columns as an object of fields and header names, like {"date": "Date"}.",
          "picked_types": "Send the names picked by hand as a list, like ["Savings"].",
          "start_date": "Enter the tracking start date written like 2026-01-31, or leave it blank.",
        },
        {
          "picked_types": "Keep it to 1000 names or fewer.",
        },
      ]
    `)
  })
  it('what each column is called', () => {
    expect(FIELD_NAMES.map(({ key }) => [key, IMPORT_FIELDS[key]])).toMatchInlineSnapshot(`
      [
        [
          "date",
          "Date",
        ],
        [
          "description",
          "Description",
        ],
        [
          "amount",
          "Amount",
        ],
        [
          "category",
          "Category",
        ],
        [
          "currency",
          "Currency",
        ],
        [
          "beneficiary",
          "Beneficiary",
        ],
        [
          "payor",
          "Payor",
        ],
        [
          "means_of_payment",
          "Means of Payment",
        ],
        [
          "exchange_rate",
          "Exchange Rate",
        ],
        [
          "notes",
          "Notes",
        ],
        [
          "type",
          "Type",
        ],
        [
          "amount_local",
          "Amount Local",
        ],
      ]
    `)
  })
  it('what the reader says of a statement', async () => {
    expect(await statements()).toMatchInlineSnapshot(`
      [
        "ONE.csv: no target account chosen, using "YNAB"",
        "ONE.csv: 1 row was skipped because it has more cells than the header: an amount with a comma that is not in quotes is the usual cause.",
        "ONE.csv: 1 row was skipped because its date could not be read.",
        "TWO.csv: no target account chosen, using "YNAB"",
        "TWO.csv: 2 rows were skipped because they have more cells than the header: an amount with a comma that is not in quotes is the usual cause.",
        "TWO.csv: 2 rows were skipped because their date could not be read.",
        "CLASH.csv: The category Flat has the name of an account, so its rows were categorized by your rules instead.",
        "CLASHES.csv: The categories Flat, Trip and Car have the names of accounts, so their rows were categorized by your rules instead.",
        "Could not detect the bank for this file",
        "OTHER.csv: unknown bank, skipped",
        "REVOLUT.csv: no target account chosen, using "Revolut"",
        "REVOLUT.csv: transfers name accounts you do not have yet: Revolut, Broker. The import creates them as new accounts.",
        "SHEET.xls: This statement is a spreadsheet, which this importer cannot read here",
      ]
    `)
  })
  it('why an import is refused', () => {
    expect(answers()).toMatchInlineSnapshot(`
      [
        "Invalid or ambiguous starting balance for account "NAME-A"",
        "One or more account starting balances are invalid or ambiguous.",
        "These rows no longer wait.",
        "These rows were changed on another device. Reload and try again.",
      ]
    `)
  })
})

it('says all of it in the language of the moment', async () => {
  const all = async () =>
    [
      ...[...sheets(), ...files(), ...choices(), ...answers(), ...(await statements())],
      ...FIELD_NAMES.map(({ key }) => IMPORT_FIELDS[key]),
    ].flatMap((said) => (typeof said === 'string' ? said : Object.values(said ?? {})))
  await all()
  await openLanguage('en-XA')
  const page = document.createElement('div')
  page.replaceChildren(
    ...(await all()).map((textContent) =>
      Object.assign(document.createElement('p'), { textContent })
    )
  )
  // The files, the names in them, and the banks'.
  const theirs = [...STATEMENTS.map(([name]) => name), 'SHEET.xls', 'Flat', 'Trip', 'Car', 'NAME-A']
  expect(unmovedTexts(page, [...theirs, 'Broker', 'YNAB', 'Revolut'])).toEqual([])
})

it('says why a file read on its own thread is refused in the language of the page', async () => {
  // A test has no threads: this one runs what the thread runs, and keeps what it sends back.
  const sent: unknown[] = []
  let answer: (data: unknown) => void = () => {}
  vi.spyOn(window, 'postMessage').mockImplementation((data: unknown) => {
    sent.push(data)
    answer(data)
  })
  class Thread {
    onmessage?: (event: { data: unknown }) => void
    postMessage(data: unknown) {
      answer = (back) => this.onmessage?.({ data: back })
      window.onmessage?.({ data } as MessageEvent)
    }
    terminate() {}
  }
  vi.stubGlobal('Worker', Thread)
  await import('../../workers/uploadReader')
  const read = async (name: string, content: Uint8Array, sheet?: string) =>
    why(
      await readUploadWithin(
        uploadReader(),
        { name, type: '', size: content.length, bytes: content },
        sheet
      )
    )
  const refusals = async () => [
    await read('invented.csv', bytes('')),
    await read('invented.xlsx', workbook().slice(0, 200)),
    await read('invented.xlsx', workbook(), 'Empty'),
  ]
  expect(await refusals()).toEqual([
    {
      file: 'That file has no rows to import. Choose a file with its column names in the first row.',
    },
    { file: "That file couldn't be read. Upload a CSV or Excel file." },
    { file: 'That sheet has no rows to import. Choose another sheet.' },
  ])
  // By name: the thread has a language of its own, which stays English.
  expect(sent).toEqual([
    { ok: false, why: 'empty' },
    { ok: false, why: 'unreadable' },
    { ok: false, why: 'emptySheet' },
  ])
  await openLanguage('en-XA')
  expect((await refusals()).map((fields) => fields.file)).toEqual([
    IMPORT_UPLOAD_MESSAGES.empty,
    IMPORT_UPLOAD_MESSAGES.unreadable,
    IMPORT_UPLOAD_MESSAGES.emptySheet,
  ])
  expect(IMPORT_UPLOAD_MESSAGES.empty).not.toMatch(/^That file/)
})
