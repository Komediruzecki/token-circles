/**
 * The Import page: its four ways in, Map columns, the preview with what the import found, the card it
 * leaves, and the imports and deleted rows under them. Each sentence in English, and no plain word left
 * in the test language. What a press does is held by the parts' own tests. Invented names and amounts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CANONICAL_HEADERS } from '../../../../../shared/bankImport/canonical'
import { serverNowSays } from '../../../__tests__/fakeServer'
import {
  agree,
  byId,
  choose,
  click,
  draw,
  noPlainWordIsLeft,
  one,
  play,
  press,
  said,
  setTheStage,
  settle,
  type,
  words,
} from '../../../__tests__/scenes'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { listAdapters } from '../../../core/bankImport'
import { toasts } from '../../../core/toastStore'
import Import from '../../Import'
import { DELETED_ROWS_PAGE } from '../DeletedRows'
import { ImportAfter } from '../ImportAfter'
import { ImportBalances } from '../ImportBalances'
import { createImportFlow } from '../importFlow'
import { handFileToImport } from '../importHandoff'
import { ImportPreviewModal } from '../ImportPreviewModal'
import { ImportPreviewStep } from '../ImportPreviewStep'
import { SetupStrip } from '../SetupStrip'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'
import type * as OnboardingStore from '../../../core/onboardingStore'
import type { AfterImport } from '../ImportAfter'
import type { ImportFlow } from '../importFlow'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)
// The saved sheets and the rule editor have tests of their own words.
vi.mock('../ConnectedSources', () => ({ ConnectedSources: () => null }))
vi.mock('../BankRulesEditor', () => ({ BankRulesEditor: () => null }))

/** Setup as it waits: null while it doesn't, else how many rows came in while it did. */
const setup = vi.hoisted(() => ({
  waits: null as number | null,
  answers: 'opened' as 'opened' | 'finished' | 'unknown',
}))
vi.mock('../../../core/onboardingStore', async (importOriginal) => ({
  ...(await importOriginal<typeof OnboardingStore>()),
  setupWaiting: () => setup.waits !== null,
  importedWhileSetupWaits: () => setup.waits ?? 0,
  resumeOnboarding: () => Promise.resolve(setup.answers),
}))

const NOW = new Date(2026, 11, 22, 12)
const DRY = 'POST /api/import/execute?dry_run=1'
const REAL = 'POST /api/import/execute'
const DELETED = `GET /api/transaction-sources/deleted?limit=${DELETED_ROWS_PAGE}&offset=0`
const LINK = 'https://docs.google.com/spreadsheets/d/example-sheet/edit#gid=0'

/** Names of columns the import knows, and none a text of the page has. */
const HEADERS = ['DATUM-A', 'MEMO-A', 'SUMA-A', 'KATEGORIA-A', 'PAYMENT-A', 'TYP-A']
const FIELDS = ['date', 'description', 'amount', 'category', 'means_of_payment', 'type']
const row = (day: string, what: string, amount: string, group = 'GROUP-A') => [
  day,
  what,
  amount,
  group,
  'BANK-A',
  'TYPE-A',
]
const ROWS = [
  row('2026-12-01', 'SHOP-A', '-12.50'),
  row('2026-12-02', 'SHOP-B', '-7.25'),
  row('2026-12-02', 'SHOP-B', '-7.25'),
  row('2026-12-03', '', '20.00', 'GROUP-B'),
]
const csv = (rows: string[][]) => [HEADERS, ...rows].map((cells) => cells.join(',')).join('\n')

const ACCOUNT = {
  ...{ id: 5, name: 'BANK-A', type: 'giro', currency: 'EUR', profile_id: 1 },
  ...{ balance: 100, starting_balance: 100 },
}
const HOME: Record<string, Answer> = {
  'GET /api/accounts': [ACCOUNT],
  'GET /api/categories': [],
  'GET /api/import-logs': [],
  'GET /api/transfer-reviews': { items: [] },
}

/** Lets the page work until it shows this. */
const until = async (selector: string) => {
  for (let i = 0; i < 200 && one(selector) === null; i++) await settle()
  if (one(selector) === null) throw new Error(`never shown: ${selector}`)
}
const shows = (id: string) => until(`[data-test-id="${id}"]`)

/** The page, on one of its ways in. */
const page = async (tab?: string) => {
  setPage('import')
  setProfiles([{ id: 1, name: 'PROFILE-A' }] as never)
  setCurrentProfile({ id: 1, name: 'PROFILE-A' } as never)
  Element.prototype.scrollIntoView = () => {}
  await draw(() => <Import />)
  if (tab) await press(`import-tab-${tab}`)
}
/** The preview, once it has counted its new rows. */
const counted = async () => {
  await shows('import-preview-new')
  for (let i = 0; i < 200 && byId('import-preview-new').textContent === '…'; i++) await settle()
}
/** Rows pasted in, on to Map columns, and with `preview` on to the preview. */
const paste = async (rows = ROWS) => {
  await page('paste-csv')
  await type('[data-test-id="import-paste-textarea"]', csv(rows))
  await press('import-paste-parse')
  await shows('import-continue-mapping')
  await press('import-continue-mapping')
}
const preview = async (rows = ROWS) => {
  await paste(rows)
  await press('import-continue-preview')
  await counted()
}
const sheet = async () => {
  await page('google-sheets')
  await type('[data-test-id="import-sheet-url"]', LINK)
  await press('import-sheet-fetch')
  await settle()
}
const SHEET: Answer = { headers: HEADERS, rows: ROWS, sheetNames: [], selectedSheet: '' }
const CHOICES = {
  mapping: Object.fromEntries(FIELDS.map((field, i) => [field, HEADERS[i]])),
  category_types: { 'GROUP-A': 'expense' },
}
const chosen = (check_reason: string | null): Record<string, Answer> => ({
  ...HOME,
  'POST /api/import/googlesheet': SHEET,
  [`GET /api/import-choices?url=${encodeURIComponent(LINK)}`]: {
    choices: { ...CHOICES, check_reason },
  },
})

const file = (name: string, text = '') => new File([text], name)
const hand = async (selector: string, files: File[]) => {
  const field = one(selector) as HTMLInputElement
  Object.defineProperty(field, 'files', { configurable: true, value: files })
  field.dispatchEvent(new Event('change', { bubbles: true }))
  await settle()
}
const dragOver = async (id: string) => {
  const over = new Event('dragenter', { bubbles: true })
  Object.defineProperty(over, 'dataTransfer', { value: { types: ['Files'], files: [] } })
  byId(id).dispatchEvent(over)
  await settle()
}
/** One line of a statement in a form the app reads. */
const STATEMENT = [
  '"Booking Date","Value Date","Partner Name","Partner Iban",Type,"Payment Reference","Account Name","Amount (EUR)","Original Amount","Original Currency","Exchange Rate"',
  '2026-12-01,2026-12-01,"SHOP-A",,Presentment,,"BANK-B",-12.50,,,',
].join('\n')
/** Two accounts in one file, as YNAB saves them. */
const REGISTER = [
  '"Account","Flag","Date","Payee","Category Group/Category","Category Group","Category","Memo","Outflow","Inflow","Cleared"',
  '"BANK-B","","12/01/2026","SHOP-A","GROUP-A: GROUP-B","GROUP-A","GROUP-B","",12.50€,0.00€,"Cleared"',
  '"BANK-C","","12/02/2026","SHOP-B","GROUP-A: GROUP-B","GROUP-A","GROUP-B","",7.25€,0.00€,"Cleared"',
].join('\n')
const UPLOAD = {
  ...{ headers: HEADERS, rows: ROWS },
  ...{ selectedSheet: 'TAB-A', sheetNames: ['TAB-A', 'TAB-B', 'TAB-C'] },
}

const PAIR = {
  ...{ kept: 1, keptTransactionId: null, other: 0, keptInApp: false },
  ...{ from: 'BANK-A', to: 'BANK-B', amount: 50, currency: 'EUR' },
  ...{ keptDate: '2026-12-02', otherDate: '2026-12-01', transferDate: null },
}
const issue = (kind: string, group: string, rows: number[], message: string, more = {}) => ({
  ...{ kind, group, rows, names: [], message },
  ...more,
})
const many = <T,>(count: number, one: (n: number) => T) =>
  Array.from({ length: count }, (_, n) => one(n))
const line = (description: string, date = '2026-12-01', amount = -12.5) => ({
  ...{ date, description, amount, currency: 'EUR', account: 'BANK-A' },
})
const join = (n: number, more = {}) => ({
  ...{ row: n, transaction_id: 90 + n, sure: true, line: line(`LINE-${n}`) },
  transaction: {
    ...{ date: '2026-11-30', description: `PAYMENT-${n}` },
    ...{ category_id: null, category: null, filled: null },
    ...more,
  },
})
const edit = (n: number, changed: string, was: object) => ({
  ...{ row: n, source_id: 40 + n, changed, applies: true },
  line: line(`LINE-${n}`),
  was: { ...line(`LINE-${n}`), ...was },
})

/** One of each thing an import can find. */
const FOUND = {
  ...{ imported: 2, imported_indices: [0, 1], duplicates: 1, duplicate_indices: [1] },
  skipped_items: [{ index: 3, label: 'LABEL-A', reason: 'REASON-A' }],
  warnings: [{ reason: 'NOTE-A' }, { index: 0, label: 'LABEL-B', reason: 'REASON-B' }],
  ...{ new_categories: ['GROUP-A'], new_accounts: ['BANK-B'], linked_indices: [0] },
  issues: [
    issue('expense_in_income_category', 'read_differently', [0], 'MESSAGE-A'),
    issue('mirrored_move', 'mirrored', [0, 1], 'MESSAGE-B', { pairs: [PAIR] }),
    issue('unknown_account', 'notes', [2], 'MESSAGE-C'),
  ],
}
/** More of each than the page shows at once. */
const MORE = {
  ...FOUND,
  ...{ duplicates: 2, duplicate_indices: [1, 2] },
  skipped_items: [
    { index: 4, reason: 'REASON-A' },
    { field: 'FIELD-A', reason: 'REASON-C' },
    ...many(8, (n) => ({ index: 5 + n, reason: 'REASON-D' })),
  ],
  warnings: [
    ...many(10, () => ({ reason: 'NOTE-A' })),
    ...many(11, (n) => ({ index: n, reason: 'REASON-B' })),
  ],
  ...{ new_categories: ['GROUP-A', 'GROUP-B'], new_accounts: ['BANK-B', 'BANK-C'] },
  issues: [
    issue('expense_in_income_category', 'read_differently', many(9, Number), 'MESSAGE-A'),
    issue('mirrored_move', 'mirrored', [0, 1], 'MESSAGE-B', {
      pairs: [
        { ...PAIR, otherDate: '2026-12-02' },
        { ...PAIR, kept: null, other: 2, keptInApp: true },
        ...many(8, () => PAIR),
      ],
    }),
  ],
}
/** Rows that look like payments already here. */
const MATCHES = {
  ...{ imported: 2, imported_indices: [6], duplicates: 0, skipped: 0 },
  ...{ created_accounts: [], created_categories: [] },
  issues: [issue('look_alike', 'notes', [0], 'MESSAGE-A')],
  join_pairs: [
    join(0, { category: 'GROUP-A' }),
    join(1, { filled: { category_id: 3, category: 'GROUP-B', filed_by: null } }),
    ...many(5, (n) => join(2 + n)),
  ],
}
const LONG = many(45, (n) => row('2026-12-04', `SHOP-${n}`, '-1.00'))

const IMPORTED = {
  ...{ imported: 2, duplicates: 0, skipped: 0, issues: [] },
  ...{ created_accounts: [], created_categories: [] },
}

/** The card an import leaves, with all there can be on it. */
const AFTER: AfterImport = {
  ...{ text: 'RESULT-A', imported: 2, scan: true, sheet: null, importId: 'import-a', leftOut: 0 },
  ...{ mirrored: 'MESSAGE-A', lookAlike: 'MESSAGE-B', keptEdits: ['MESSAGE-C', 'MESSAGE-D'] },
  ...{ toCheck: 1, withoutCategory: 1, unnamedLoanRows: 1, unnamedLoanMessage: 'MESSAGE-E' },
}
const NOTHING: AfterImport = {
  ...{ text: 'RESULT-A', imported: 0, scan: false, sheet: null, importId: 'import-a', leftOut: 0 },
}
const card = (after: AfterImport, touched: (typeof ACCOUNT)[] = []) =>
  draw(() => <ImportAfter after={after} touched={touched} onScan={() => {}} onDismiss={() => {}} />)
const TO_KEEP = { url: LINK, sheetName: '', mapping: { amount: 'Amount' }, categoryTypes: {} }
const saved = (label: string) => ({
  'GET /api/import-sources': [{ id: 1, kind: 'google_sheet', label, config: { url: LINK } }],
})
const entry = (match: string, text: string) => ({
  ...{ match, pattern: text, direction: 'out', action: 'file', category_id: 3, text },
})
const taught = (entries: object[], rows: number, from: string[]) =>
  ({
    entries: entries.map((one, id) => ({ ...one, id, before: null })),
    moved: rows > 0 ? { filed_at: 'x', rows: many(rows, (id) => ({ id, from: 1 })), from } : null,
  }) as unknown as NonNullable<AfterImport['taught']>
const failed = (entries: object[], words: string[] = []) =>
  ({
    entries,
    moves: words.map((word) => ({ word, to: 1, rows: [] })),
  }) as unknown as NonNullable<AfterImport['teachFailed']>
const excluded = (kind: string) =>
  issue(kind, 'notes', [0], 'MESSAGE-A', {
    category: { id: 3, name: 'GROUP-A' },
    action: {
      ...{ label: 'ACTION-A', method: 'PUT', path: '/api/categories/3' },
      body: { exclude_from_totals: true },
    },
  }) as unknown as NonNullable<AfterImport['excluded']>[number]

/** In the clock of wherever the test runs. */
const SOME_DAY = new Date(2026, 11, 20, 9, 30).toISOString()
const log = (id: number, more: object, details: object | null = null) => ({
  ...{ id, import_id: `import-${id}`, source: 'FILE-A', created_at: SOME_DAY },
  ...{ imported: 1, duplicates_skipped: 0, accounts_created: 0, categories_created: 0 },
  details: details && JSON.stringify(details),
  ...more,
})
const FULL_LOG = log(
  1,
  { imported: 12, duplicates_skipped: 3, accounts_created: 2, categories_created: 1 },
  {
    ...{ created_accounts: ['BANK-A', 'BANK-B'], created_categories: ['GROUP-A'] },
    ...{ rows_edited: 2, rows_joined: 4, rows_skipped_invalid: 5, rows_left_out_mirrored: 6 },
    ...{ rows_linked: 7, transfers_to_check: 8, rows_without_category: 9, rows_with_warnings: 10 },
    skipped_rows: [
      { row: 14, label: 'LABEL-A', reason: 'REASON-A' },
      { row: 15, reason: 'REASON-B' },
    ],
    issues: ['MESSAGE-A'],
  }
)
const history = (...logs: object[]): Record<string, Answer> => ({
  ...HOME,
  'GET /api/import-logs': logs,
})
const deleting = async (at = 0) => {
  await page()
  await click('[data-test-id="import-log"] button', at)
}

const deletedRow = (id: number, more = {}) => ({
  ...{ id, raw_description: `SHOP-${id}`, posted_date: '2026-12-01', raw_account: 'BANK-A' },
  ...{ raw_amount: -12.5, raw_currency: 'EUR' },
  ...more,
})
const gone = (total: number, ...sources: object[]): Record<string, Answer> => ({
  ...HOME,
  [DELETED]: { sources, total },
})
const RESTORE = 'POST /api/transaction-sources/restore'

/** A flow with rows pasted and previewed, in the dialog Connected sources opens. */
const dialog = async (step: 'mapping' | 'preview') => {
  let flow!: ImportFlow
  await draw(() => {
    flow = createImportFlow({ initialTab: 'paste-csv' })
    return (
      <ImportPreviewModal
        flow={flow}
        isOpen={() => true}
        title="TITLE-A"
        subtitle="SHEET-A"
        onClose={() => {}}
      />
    )
  })
  flow.parsePastedData(csv(ROWS))
  flow.goToMapping()
  if (step === 'preview') await flow.goToPreview()
  await settle()
  return flow
}
/** The preview with an import running from it, which holds its button. */
const step = async (rows = ROWS) => {
  let flow!: ImportFlow
  await draw(() => {
    flow = createImportFlow({ initialTab: 'paste-csv' })
    return <ImportPreviewStep flow={flow} />
  })
  if (rows.length === 0) return flow
  flow.parsePastedData(csv(ROWS))
  flow.goToMapping()
  await flow.goToPreview()
  await settle()
  return flow
}

const strip = async (waits: number, answers: typeof setup.answers = 'opened') => {
  Object.assign(setup, { waits, answers })
  await draw(() => <SetupStrip />)
}
afterEach(() => {
  setup.waits = null
})
const balances = () => draw(() => <ImportBalances accounts={[ACCOUNT]} />)

const SCENES: Scene[] = [
  ['a sheet by its link', HOME, () => page('google-sheets')],
  ['a sheet that is read', { ...HOME, 'POST /api/import/googlesheet': 'waits' }, () => sheet()],
  ['a file to choose', HOME, () => page('file-upload')],
  [
    'a file that is read',
    { ...HOME, 'POST /api/import/upload': 'waits' },
    async () => {
      await page('file-upload')
      await hand('[data-test-id="import-file-input"]', [file('FILE-A.csv')])
    },
  ],
  [
    'a file dragged over',
    HOME,
    async () => {
      await page('file-upload')
      await dragOver('import-file-input')
    },
  ],
  ['rows to paste', HOME, () => page('paste-csv')],
  ['statements to add', HOME, () => page('bank-imports')],
  [
    'statements dragged over',
    HOME,
    async () => {
      await page('bank-imports')
      await dragOver('bank-file-input')
    },
  ],
  [
    'statements that are read',
    HOME,
    async () => {
      await page('bank-imports')
      await hand('[data-test-id="bank-file-input"]', [file('FILE-A.csv', 'one,two\n1,2')])
    },
  ],
  [
    'a statement of a bank known, with no account chosen',
    { ...HOME, 'GET /api/accounts': [ACCOUNT, { ...ACCOUNT, id: 6, name: 'BANK-C' }] },
    async () => {
      await page('bank-imports')
      await hand('[data-test-id="bank-file-input"]', [file('FILE-B.csv', STATEMENT)])
      await shows('bank-file-row')
      await press('bank-process-btn')
      await shows('account-select-invalid')
    },
  ],
  [
    'a file that names its own accounts',
    HOME,
    async () => {
      await page('bank-imports')
      await hand('[data-test-id="bank-file-input"]', [file('FILE-C.csv', REGISTER)])
      await shows('bank-file-accounts')
    },
  ],
  [
    'a statement of a bank unknown, and no accounts',
    { ...HOME, 'GET /api/accounts': [] },
    async () => {
      await page('bank-imports')
      await hand('[data-test-id="bank-file-input"]', [file('FILE-A.csv', 'one,two\n1,2')])
      await shows('bank-file-row')
    },
  ],
  [
    'rows that are read',
    HOME,
    async () => {
      await page('paste-csv')
      await type('[data-test-id="import-paste-textarea"]', csv(ROWS))
      await press('import-paste-parse')
    },
  ],
  ['Map columns', HOME, () => paste()],
  [
    'Map columns, with an account and nothing for the rest',
    HOME,
    async () => {
      await paste([ROWS[0]])
      await click('[data-test-id="import-map-values"] tbody tr:first-child button', 2)
    },
  ],
  [
    'Map columns, with no category mapped',
    HOME,
    async () => {
      await paste()
      await choose('[data-test-id="import-map-category"]', '')
      await choose('[data-test-id="import-map-means_of_payment"]', '')
    },
  ],
  [
    'Map columns, of a workbook',
    { ...HOME, 'POST /api/import/upload': UPLOAD },
    async () => {
      await page('file-upload')
      await hand('[data-test-id="import-file-input"]', [file('FILE-A.xlsx')])
      await shows('import-map-sheets')
    },
  ],
  ['Map columns, of a sheet read before', chosen(null), () => sheet()],
  ['Map columns, of a sheet with rows deleted', chosen('deleted'), () => sheet()],
  ['Map columns, of a sheet no longer saved', chosen('removed'), () => sheet()],
  ['the preview', { ...HOME, [DRY]: FOUND }, () => preview()],
  [
    'the preview, with both rows of a move',
    { ...HOME, [DRY]: { ...FOUND, linked_indices: [], handling: { mirroredMoves: 'keep-both' } } },
    () => preview(),
  ],
  [
    'the preview, with a move of which one row is here',
    {
      ...HOME,
      [DRY]: {
        ...{ ...FOUND, linked_indices: [], handling: { mirroredMoves: 'keep-both' } },
        issues: [
          issue('mirrored_move', 'mirrored', [2], 'MESSAGE-B', {
            pairs: [{ ...PAIR, kept: null, other: 2, keptInApp: true }],
          }),
        ],
      },
    },
    () => preview(),
  ],
  ['the preview, with more than fits', { ...HOME, [DRY]: MORE }, () => preview(LONG)],
  [
    'the preview, on two pages',
    { ...HOME, [DRY]: { ...IMPORTED, imported_indices: [0] } },
    () => preview([...LONG, ...many(10, (n) => row('2026-12-05', `SHOP-${n}`, '-2.00'))]),
  ],
  [
    'the preview, with rows that say nothing',
    { ...HOME, [DRY]: { ...IMPORTED, imported_indices: [0] } },
    () => preview([row('', '', ''), row('', '', ''), ROWS[0], ROWS[0]]),
  ],
  [
    'the preview of a statement that was added twice',
    { ...HOME, [DRY]: { ...IMPORTED, imported_indices: [0], duplicates: 1 } },
    async () => {
      const flow = await step([])
      await flow.addBankFiles(['B', 'C'].map((name) => file(`FILE-${name}.csv`, STATEMENT)))
      for (const at of [0, 1]) flow.updateBankFile(at, { targetAccount: 'BANK-A' })
      await flow.processBankFiles()
      await flow.goToPreview()
      await settle()
    },
  ],
  [
    'the preview, with every move shown',
    { ...HOME, [DRY]: MORE },
    async () => {
      await preview(LONG)
      await click('[data-test-id="import-mirrored"] button')
    },
  ],
  [
    'the preview, with all of it here',
    {
      ...HOME,
      [DRY]: { ...IMPORTED, imported_indices: [], duplicates: 4, duplicate_indices: [0, 1, 2, 3] },
    },
    () => preview(),
  ],
  [
    'the preview, with a date range',
    { ...HOME, [DRY]: { ...IMPORTED, imported_indices: [0] } },
    async () => {
      await preview()
      await type('[data-test-id="import-date-from"]', '2026-12-02')
      one('[data-test-id="import-date-from"]').dispatchEvent(new Event('change', { bubbles: true }))
      await settle()
    },
  ],
  ['the preview, with payments that match', { ...HOME, [DRY]: MATCHES }, () => preview(LONG)],
  [
    'the preview, with rows changed in the sheet',
    {
      ...HOME,
      [DRY]: {
        ...{ ...IMPORTED, imported_indices: [6] },
        issues: [issue('row_edited', 'notes', [0], 'MESSAGE-A')],
        edits: [
          edit(0, 'amount', { amount: -10 }),
          edit(1, 'date', { date: '2026-11-30' }),
          edit(2, 'description', { description: 'LINE-B' }),
          ...many(4, (n) => edit(3 + n, 'amount', { amount: -10 })),
        ],
      },
    },
    () => preview(LONG),
  ],
  [
    'the preview, with a payment that is not the same',
    { ...HOME, [DRY]: MATCHES },
    async () => {
      await preview(LONG)
      await press('import-join-all')
    },
  ],
  ['the preview in its dialog', { ...HOME, [DRY]: FOUND }, () => dialog('preview')],
  ['Map columns in its dialog', { ...HOME, [DRY]: FOUND }, () => dialog('mapping')],
  [
    'an import from the page',
    { ...HOME, [DRY]: { ...IMPORTED, imported_indices: [0, 1] }, [REAL]: IMPORTED },
    async () => {
      await preview()
      await press('import-execute')
      await shows('import-after')
    },
  ],
  [
    'an import from the page, with a move found twice and loans without a name',
    {
      ...{ ...HOME, [DRY]: { ...IMPORTED, imported_indices: [0, 1] } },
      [REAL]: {
        ...{ ...IMPORTED, linked_indices: [0], unnamed_loan_rows: 2 },
        issues: [
          { kind: 'mirrored_move', rows: [0], names: ['BANK-A', 'BANK-B'], pairs: [[0, 1]] },
        ],
      },
    },
    async () => {
      await preview()
      await press('import-execute')
      await shows('import-after')
    },
  ],
  [
    'an import that runs, from the page',
    { ...HOME, [DRY]: { ...IMPORTED, imported_indices: [0, 1] }, [REAL]: 'waits' },
    async () => {
      await preview()
      await press('import-execute')
    },
  ],
  [
    'a balance from setup that is not set',
    {
      ...{ ...HOME, 'POST /api/import/upload': UPLOAD, [REAL]: IMPORTED },
      [DRY]: { ...IMPORTED, imported_indices: [0, 1] },
    },
    async () => {
      await page()
      const typed = [{ id: 5, figure: 120, asOf: '2026-12-20' }]
      handFileToImport(file('FILE-A.csv', csv(ROWS)), 'file-upload', typed)
      await shows('import-continue-preview')
      await press('import-continue-preview')
      await counted()
      serverNowSays({ 'GET /api/accounts': 'breaks' })
      await press('import-execute')
      await shows('import-after')
    },
  ],
  [
    'an import that runs',
    { ...HOME, [DRY]: { ...IMPORTED, imported_indices: [0, 1] }, [REAL]: 'waits' },
    async () => {
      const flow = await step()
      void flow.handleImport('selected')
      await settle()
    },
  ],
  ['the card, with all of it', {}, () => card(AFTER, [ACCOUNT])],
  [
    'the card, with more of it',
    {},
    () =>
      card(
        { ...AFTER, toCheck: 3, withoutCategory: 1204, unnamedLoanRows: 2, unnamedLoanMessage: '' },
        [ACCOUNT, { ...ACCOUNT, id: 6, name: 'BANK-B' }, { ...ACCOUNT, id: 7, name: 'BANK-C' }]
      ),
  ],
  [
    'the card, with its category set apart',
    { 'PUT /api/categories/3': {} },
    async () => {
      const kinds = ['excluded_counted', 'loan_not_marked'].map(excluded)
      await card({ ...NOTHING, excluded: [...kinds, ...kinds] })
      await press('import-after-turn-on')
      await press('import-after-turn-on')
    },
  ],
  [
    'the card, with its category not changed',
    { 'PUT /api/categories/3': 'breaks' },
    async () => {
      await card({ ...NOTHING, excluded: [excluded('excluded_counted')] })
      await press('import-after-turn-on')
    },
  ],
  [
    'the card, with a sheet to keep',
    { 'GET /api/import-sources': [] },
    () => card({ ...NOTHING, sheet: TO_KEEP, leftOut: 1 }),
  ],
  [
    'the card, with a sheet kept',
    saved('SHEET-A'),
    () => card({ ...NOTHING, sheet: TO_KEEP, leftOut: 1204 }),
  ],
  [
    'the card, with a sheet kept under no name',
    saved(''),
    () => card({ ...NOTHING, sheet: TO_KEEP }),
  ],
  [
    'the card, with a sheet being kept',
    { 'GET /api/import-sources': [], 'POST /api/import-sources': 'waits' },
    async () => {
      await card({ ...NOTHING, sheet: TO_KEEP })
      await press('import-after-save-sheet')
    },
  ],
  ...(['breaks', 'unread'] as const).map((answer): Scene => [
    `the card, with a sheet to keep that ${answer}`,
    { 'GET /api/import-sources': [], 'POST /api/import-sources': answer },
    async () => {
      await card({ ...NOTHING, sheet: TO_KEEP })
      await press('import-after-save-sheet')
    },
  ]),
  [
    'the card, with rows that waited',
    { 'GET /api/checked-period-items': { total: 0, items: [], checks: [], accounts: [] } },
    () => card({ ...NOTHING, waiting: { total: 1, items: [], checks: [], accounts: [] } as never }),
  ],
  [
    'the card, with what was taught',
    {},
    () => card({ ...NOTHING, taught: taught([entry('word', 'WORD-A')], 1, ['GROUP-A']) }),
  ],
  [
    'the card, with more taught',
    {},
    () =>
      card({
        ...NOTHING,
        taught: taught(
          [entry('word', 'WORD-A'), ...many(1205, (n) => entry('payee', `SHOP-${n}`))],
          1204,
          ['GROUP-A', 'GROUP-B', 'GROUP-C']
        ),
      }),
  ],
  [
    'the card, with what was taught undone',
    {},
    async () => {
      await card({
        ...NOTHING,
        taught: taught([entry('payee', 'SHOP-A'), entry('payee', 'SHOP-B')], 2, []),
      })
      await press('import-after-moved-undo')
      await press('import-after-remembered-undo')
    },
  ],
  [
    'the card, with nothing taught',
    { 'POST /api/remembered/teach': 'breaks' },
    async () => {
      await card({ ...NOTHING, teachFailed: failed([entry('word', 'WORD-A')]) })
      await press('import-after-teach-again')
    },
  ],
  [
    'the card, with two not taught',
    {},
    () => card({ ...NOTHING, teachFailed: failed([], ['WORD-A', 'WORD-B']) }),
  ],
  ['the balances', {}, balances],
  [
    'a balance typed that is no number',
    {},
    async () => {
      await balances()
      await press('import-balance-set')
      await type('[data-test-id="import-balance-input"]', 'x')
      await press('import-balance-save')
    },
  ],
  [
    'a balance that is not set',
    { 'GET /api/accounts': 'breaks' },
    async () => {
      await balances()
      await press('import-balance-set')
      await type('[data-test-id="import-balance-input"]', '120')
      await press('import-balance-save')
    },
  ],
  [
    'a balance that is set',
    { 'GET /api/accounts': [ACCOUNT] },
    async () => {
      await balances()
      await press('import-balance-set')
      await type('[data-test-id="import-balance-input"]', '120')
      await press('import-balance-save')
    },
  ],
  ['setup that waits', {}, () => strip(0)],
  ['setup that waits, with a row in', {}, () => strip(1)],
  [
    'setup that was finished',
    {},
    async () => {
      await strip(4, 'finished')
      await press('import-setup-back')
    },
  ],
  [
    'setup that is not reached',
    {},
    async () => {
      await strip(4, 'unknown')
      await press('import-setup-back')
    },
  ],
  ['a transfer to check', { ...HOME, 'GET /api/transfer-reviews': { items: [{}] } }, () => page()],
  [
    'transfers to check',
    { ...HOME, 'GET /api/transfer-reviews': { items: [{}, {}] } },
    () => page(),
  ],
  [
    'the imports so far',
    history(
      FULL_LOG,
      log(2, { source: 'Pasted CSV' }),
      log(3, { source: 'Google Sheet (TAB-A)' }, { rows_edited: 1 }),
      log(4, { source: '' })
    ),
    () => page(),
  ],
  ['an import to delete', history(FULL_LOG), () => deleting()],
  ['an import of one to delete', history(log(3, {}, { rows_edited: 1 })), () => deleting()],
  ...(
    [
      ['deleted with its rows', { deleted: 12 }],
      ['deleted with its one row', { deleted: 1 }],
      ['of old, deleted', { deleted: 0 }],
      ['deleted, with its answer broken', 'unread'],
      ['not deleted', 500],
    ] as const
  ).map(([name, answer]): Scene => [
    `an import ${name}`,
    { ...history(FULL_LOG), 'DELETE /api/import-logs/1': answer },
    async () => {
      await deleting()
      await agree()
    },
  ]),
  ['rows deleted', gone(60, deletedRow(1), deletedRow(2, { raw_description: '' })), () => page()],
  [
    'a row on its way back',
    { ...gone(1, deletedRow(1)), [RESTORE]: 'waits' },
    async () => {
      await page()
      await press('deleted-row-import-again')
    },
  ],
  ...(
    [
      ['a row let back in', 1, { restored: 1 }],
      ['a row without a name let back in', 2, { restored: 1 }],
      ['a row not let back in', 1, 'breaks'],
      ['a row the server lets not back in', 1, 500],
    ] as const
  ).map(([name, id, answer]): Scene => [
    name,
    { ...gone(1, deletedRow(id, id === 2 ? { raw_description: '' } : {})), [RESTORE]: answer },
    async () => {
      await page()
      await press('deleted-row-import-again')
    },
  ]),
  [
    'one row to let back in',
    gone(1, deletedRow(1)),
    async () => {
      await page()
      await press('deleted-rows-import-all')
    },
  ],
  [
    'all rows let back in',
    { ...gone(3, deletedRow(1)), [RESTORE]: { restored: 3 } },
    async () => {
      await page()
      await press('deleted-rows-import-all')
      await agree()
    },
  ],
]

/** Names, cells of a sheet, and what the server says. */
const THEIRS = [
  ...many(1205, (n) => `SHOP-${1204 - n}`),
  ...[
    'TAB',
    'FILE',
    'TYPE',
    'SHOP',
    'BANK',
    'GROUP',
    'PROFILE',
    'SHEET',
    'WORD',
    'TITLE',
    'ACTION',
  ].flatMap((name) => ['A', 'B', 'C'].map((letter) => `${name}-${letter}`)),
  ...['LABEL', 'REASON', 'MESSAGE', 'NOTE', 'RESULT', 'FIELD', 'LINE', 'PAYMENT'].flatMap((name) =>
    ['A', 'B', 'C', 'D', 'E', 0, 1, 2, 3, 4, 5, 6].map((letter) => `${name}-${letter}`)
  ),
  ...['.xlsx', '.csv', 'CSV', 'XLSX', 'XLS', 'EUR', 'expense / income / transfer'],
  ...listAdapters().map((bank) => bank.label),
  '/TSV',
  // The table the app makes of a statement, which Map columns reads by these names.
  ...CANONICAL_HEADERS,
  ...['Expense', 'Other'],
  ...['date,description,amount', '2024-01-15,Grocery Store,-45.99', '2024-01-16,Salary,3200.00'],
  ...HEADERS,
]

setTheStage({ now: NOW })

/** What Map columns says before the columns. */
const head = () => {
  const all = words(byId('import-map-intro').parentElement!)
  return all.slice(0, all.indexOf('Starred fields are required.') + 1)
}
/** What the way in on the page says, under the row that names them all. */
const methods = () => {
  const names = one('[data-tour="import-methods"]')
  return words(names.parentElement!.parentElement!).slice(words(names).length + 1)
}

describe('the ways in, in English', () => {
  it('a sheet by its link', async () => {
    await play(SCENES, 'a sheet by its link')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "Import",
        "Import methods",
        "Google Sheets",
        "Bank imports",
        "File upload",
        "Paste CSV",
        "Google Sheets link",
        "Paste Google Sheets URL",
        "Fetch",
        "About the sheet link",
        "Expected columns",
        "Column",
        "Required",
        "Sample (default when missing)",
        "Date",
        "Yes",
        "2024-01-15 (a blank cell imports as today, and the row is flagged)",
        "Description",
        "No",
        "Grocery Store Purchase (empty)",
        "Amount",
        "Yes",
        "-45.99",
        "Type",
        "No",
        "expense / income / transfer (from the amount's sign)",
        "Category",
        "No",
        "Groceries (uncategorized; a transfer's destination account)",
        "Currency",
        "No",
        "EUR (your base currency from Settings)",
        "Means of Payment",
        "No",
        "Main Card (the account the money left)",
        "Amount Local",
        "No",
        "-45.99 (same as Amount)",
        "Exchange Rate",
        "No",
        "1.0",
        "Beneficiary",
        "No",
        "Supermarket Inc.",
        "Payor",
        "No",
        "John Doe",
        "Notes",
        "No",
        "Weekly shopping",
        "Download sample template",
        "Detected subscriptions",
        "Detected subscriptions",
        "Close",
        "Share the sheet so anyone with the link can view it. It reads the tab your link opens on: for another tab, open that tab and copy its link.",
        "Share the sheet so anyone with the link can view it. It reads the tab your link opens on: for another tab, open that tab and copy its link.",
      ]
    `)
  })

  it('a sheet that is read', async () => {
    await play(SCENES, 'a sheet that is read')
    expect(words(one('[data-test-id="import-sheet-form"]'))).toMatchInlineSnapshot(`
      [
        "Google Sheets link",
        "Paste Google Sheets URL",
        "Fetching…",
        "About the sheet link",
      ]
    `)
  })

  it('a file to choose', async () => {
    await play(SCENES, 'a file to choose')
    expect(methods()).toMatchInlineSnapshot(`
      [
        "File to import",
        "Click or drag and drop your file here",
        "CSV",
        "XLSX",
        "XLS",
        "Download sample template",
      ]
    `)
  })

  it('a file that is read', async () => {
    await play(SCENES, 'a file that is read')
    expect(methods()).toMatchInlineSnapshot(`
      [
        "File to import",
        "Reading your file…",
        "Reading your file…",
        "Download sample template",
      ]
    `)
  })

  it('a file dragged over', async () => {
    await play(SCENES, 'a file dragged over')
    expect(methods()).toMatchInlineSnapshot(`
      [
        "File to import",
        "Drop to upload",
        "CSV",
        "XLSX",
        "XLS",
        "Download sample template",
      ]
    `)
  })

  it('rows to paste', async () => {
    await play(SCENES, 'rows to paste')
    expect(methods()).toMatchInlineSnapshot(`
      [
        "Columns separated by",
        "Auto-detect",
        "Comma (,)",
        "Tab",
        "Parse pasted data",
        "Pasted rows",
        "Paste CSV or TSV data here (include header row)
      Example:
      date,description,amount
      2024-01-15,Grocery Store,-45.99
      2024-01-16,Salary,3200.00",
      ]
    `)
  })

  it('statements to add', async () => {
    await play(SCENES, 'statements to add')
    expect(methods()).toMatchInlineSnapshot(`
      [
        "Click or drag bank statements here",
        "Revolut (CSV)",
        "Erste (CSV)",
        "PBZ (XLS/XLSX)",
        "N26 (CSV)",
        "Wise (CSV)",
        "ING NL (CSV)",
        "Sparkasse (CSV)",
        "DKB (CSV)",
        "YNAB (CSV/TSV)",
      ]
    `)
  })

  it('statements dragged over', async () => {
    await play(SCENES, 'statements dragged over')
    expect(methods()).toMatchInlineSnapshot(`
      [
        "Drop to add your statements",
        "Revolut (CSV)",
        "Erste (CSV)",
        "PBZ (XLS/XLSX)",
        "N26 (CSV)",
        "Wise (CSV)",
        "ING NL (CSV)",
        "Sparkasse (CSV)",
        "DKB (CSV)",
        "YNAB (CSV/TSV)",
      ]
    `)
  })

  it('statements that are read', async () => {
    await play(SCENES, 'statements that are read')
    expect(methods()).toMatchInlineSnapshot(`
      [
        "Reading statements…",
        "Reading statements…",
      ]
    `)
  })

  it('a statement of a bank unknown, and no accounts', async () => {
    await play(SCENES, 'a statement of a bank unknown, and no accounts')
    expect(methods()).toMatchInlineSnapshot(`
      [
        "Click or drag bank statements here",
        "Revolut (CSV)",
        "Erste (CSV)",
        "PBZ (XLS/XLSX)",
        "N26 (CSV)",
        "Wise (CSV)",
        "ING NL (CSV)",
        "Sparkasse (CSV)",
        "DKB (CSV)",
        "YNAB (CSV/TSV)",
        "You have no accounts yet. Pick "New account…" in a statement's account dropdown to create one right here.",
        "FILE-A.csv",
        "FILE-A.csv",
        "Unknown",
        "Revolut",
        "Erste",
        "PBZ",
        "N26",
        "Wise",
        "ING NL",
        "Sparkasse",
        "DKB",
        "YNAB",
        "Choose account…",
        "New account…",
        "Remove",
        "Process & continue",
      ]
    `)
  })

  it('a statement of a bank known, with no account chosen', async () => {
    await play(SCENES, 'a statement of a bank known, with no account chosen')
    expect(methods()).toMatchInlineSnapshot(`
      [
        "Click or drag bank statements here",
        "Revolut (CSV)",
        "Erste (CSV)",
        "PBZ (XLS/XLSX)",
        "N26 (CSV)",
        "Wise (CSV)",
        "ING NL (CSV)",
        "Sparkasse (CSV)",
        "DKB (CSV)",
        "YNAB (CSV/TSV)",
        "FILE-B.csv",
        "FILE-B.csv",
        "Unknown",
        "Revolut",
        "Erste",
        "PBZ",
        "N26",
        "Wise",
        "ING NL",
        "Sparkasse",
        "DKB",
        "YNAB",
        "Choose account…",
        "BANK-A",
        "BANK-C",
        "New account…",
        "Choose an account for this statement",
        "Remove",
        "Process & continue",
        "Choose a target account for every recognized file",
      ]
    `)
  })
})

const plain = (part: Element) => (part.textContent ?? '').replaceAll('\u00a0', ' ')
const textOf = (id: string) => plain(byId(id))
/** What stands behind an (i). */
const tip = async (id: string) => {
  await press(id)
  return one('[role="tooltip"]').textContent
}

describe('what else is on the page, in English', () => {
  it.each<readonly [scene: string, says: () => unknown, words: unknown]>([
    [
      'a sheet by its link',
      () => [
        one('[data-tour="import-methods"]').getAttribute('aria-label'),
        ...words(one('[data-tour="import-methods"]')),
      ],
      ['Import methods', 'Google Sheets', 'Bank imports', 'File upload', 'Paste CSV'],
    ],
    [
      'a sheet by its link',
      () => tip('import-sheet-help'),
      'Share the sheet so anyone with the link can view it. It reads the tab your link opens on: for another tab, open that tab and copy its link.',
    ],
    ['rows that are read', () => textOf('import-continue-mapping'), 'Continue to mapping'],
    [
      'a statement of a bank known, with no account chosen',
      () => textOf('account-select-invalid'),
      'Choose an account for this statement',
    ],
    [
      'a file that names its own accounts',
      () => textOf('bank-file-accounts'),
      'Accounts from the file: BANK-B, BANK-C',
    ],
    [
      'an import that runs, from the page',
      () => words(byId('import-loading')),
      ['Processing your data…', 'Processing your data…'],
    ],
    [
      'the imports so far',
      () => words(byId('import-log').parentElement!.parentElement!)[0],
      'Recent imports',
    ],
    [
      'a balance from setup that is not set',
      () => toasts().map(({ message }) => message),
      ["Couldn't set your account's balance today. Accounts can set it."],
    ],
    [
      'the preview, on two pages',
      () => words(one('[class*="pagination"]')),
      ['Previous', 'Page 1 of 2', 'Next', '20', '50', '100'],
    ],
    [
      'the preview, with rows changed in the sheet',
      () => [
        ...words(byId('import-preview-filter')),
        ...words(byId('import-preview-changed').parentElement!),
      ],
      ['All (45)', 'New (1)', 'Changed (7)', 'Changed', '7'],
    ],
    [
      'the preview, with rows changed in the sheet',
      () => [...document.querySelectorAll('[class*="cellWas"]')].slice(0, 3).map(plain),
      ['was -10.00 EUR', 'was 30 Nov', 'was LINE-B'],
    ],
    [
      'the preview, with rows that say nothing',
      () =>
        [...document.querySelectorAll('tbody input')].map((box) => box.getAttribute('aria-label')),
      [
        ...['Import row 2', 'Import row 3'],
        ...['4', '5'].map((n) => `Import row ${n}: 2026-12-01 · SHOP-A · -12.50`),
      ],
    ],
    [
      'the preview, with rows that say nothing',
      () =>
        [...document.querySelectorAll('tbody tr[title]')].map((line) => line.getAttribute('title')),
      [
        'Potential duplicate of row 2. Imported by default; deselect if it is actually a duplicate.',
        'Potential duplicate of row 4: 2026-12-01 · SHOP-A · -12.50. Imported by default; deselect if it is actually a duplicate.',
      ],
    ],
    [
      'the preview',
      () => one('tbody span[title]').getAttribute('title'),
      "Linked: the same move as another row, recorded from the other account. It joins that row's transfer instead of coming in on its own.",
    ],
    [
      'the preview, with a move of which one row is here',
      () => words(byId('import-mirrored')),
      [
        ...['Moves recorded twice', 'once from each account', 'MESSAGE-B'],
        'Row 4: 1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B. The same move is already in the app.',
        'Link each pair into one transfer',
      ],
    ],
    [
      'the preview of a statement that was added twice',
      () => words(byId('import-repeats')),
      [
        '1 row repeats an earlier row of this import exactly. They are unticked, since overlapping statements repeat rows.',
      ],
    ],
    ['the preview, with payments that match', () => textOf('import-join-all'), 'Join none'],
    [
      'the preview, with a payment that is not the same',
      () => textOf('import-join-all'),
      'Join all',
    ],
  ])('%s', async (scene, says, said) => {
    await play(SCENES, scene)
    expect(await says()).toEqual(said)
  })
})

describe('Map columns, in English', () => {
  it('Map columns', async () => {
    await play(SCENES, 'Map columns')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "Import",
        "Map columns",
        "Starred fields are required.",
        "Date",
        "*",
        "-- Select column --",
        "DATUM-A",
        "MEMO-A",
        "SUMA-A",
        "KATEGORIA-A",
        "PAYMENT-A",
        "TYP-A",
        "Description",
        "-- Select column --",
        "DATUM-A",
        "MEMO-A",
        "SUMA-A",
        "KATEGORIA-A",
        "PAYMENT-A",
        "TYP-A",
        "Amount",
        "*",
        "-- Select column --",
        "DATUM-A",
        "MEMO-A",
        "SUMA-A",
        "KATEGORIA-A",
        "PAYMENT-A",
        "TYP-A",
        "Category",
        "-- Select column --",
        "DATUM-A",
        "MEMO-A",
        "SUMA-A",
        "KATEGORIA-A",
        "PAYMENT-A",
        "TYP-A",
        "Currency",
        "-- Select column --",
        "DATUM-A",
        "MEMO-A",
        "SUMA-A",
        "KATEGORIA-A",
        "PAYMENT-A",
        "TYP-A",
        "Beneficiary",
        "-- Select column --",
        "DATUM-A",
        "MEMO-A",
        "SUMA-A",
        "KATEGORIA-A",
        "PAYMENT-A",
        "TYP-A",
        "Payor",
        "-- Select column --",
        "DATUM-A",
        "MEMO-A",
        "SUMA-A",
        "KATEGORIA-A",
        "PAYMENT-A",
        "TYP-A",
        "Means of Payment",
        "-- Select column --",
        "DATUM-A",
        "MEMO-A",
        "SUMA-A",
        "KATEGORIA-A",
        "PAYMENT-A",
        "TYP-A",
        "Exchange Rate",
        "-- Select column --",
        "DATUM-A",
        "MEMO-A",
        "SUMA-A",
        "KATEGORIA-A",
        "PAYMENT-A",
        "TYP-A",
        "Notes",
        "-- Select column --",
        "DATUM-A",
        "MEMO-A",
        "SUMA-A",
        "KATEGORIA-A",
        "PAYMENT-A",
        "TYP-A",
        "Type",
        "-- Select column --",
        "DATUM-A",
        "MEMO-A",
        "SUMA-A",
        "KATEGORIA-A",
        "PAYMENT-A",
        "TYP-A",
        "Amount Local",
        "-- Select column --",
        "DATUM-A",
        "MEMO-A",
        "SUMA-A",
        "KATEGORIA-A",
        "PAYMENT-A",
        "TYP-A",
        "Category types",
        "Tracking start date",
        "About the tracking start date",
        "Category",
        "Type",
        "Account setup",
        "GROUP-A",
        "Expense",
        "Income",
        "Account",
        "Excluded from totals",
        "Money lent or borrowed",
        "Not an account",
        "GROUP-B",
        "Expense",
        "Income",
        "Account",
        "Excluded from totals",
        "Money lent or borrowed",
        "Not an account",
        "BANK-A",
        "Expense",
        "Income",
        "Account",
        "Excluded from totals",
        "Money lent or borrowed",
        "BANK-A",
        "Account type",
        "Giro",
        "Savings",
        "Investment",
        "Cash",
        "Credit card",
        "Start date",
        "Starting balance (EUR)",
        "Overdrawn",
        "4 rows · 6 of 12 columns mapped",
        "Cancel",
        "Continue to preview",
        "Detected subscriptions",
        "Detected subscriptions",
        "Close",
        "The day your accounts were opened, or when tracking began. It fills the start date of every account below. An account with none starts the day before its first row in this import.",
        "The day your accounts were opened, or when tracking began. It fills the start date of every account below. An account with none starts the day before its first row in this import.",
      ]
    `)
  })

  it('Map columns, with an account and nothing for the rest', async () => {
    await play(SCENES, 'Map columns, with an account and nothing for the rest')
    expect(words(one('[data-test-id="import-map-values"]'))).toMatchInlineSnapshot(`
      [
        "Category types",
        "Tracking start date",
        "About the tracking start date",
        "Category",
        "Type",
        "Account setup",
        "GROUP-A",
        "Expense",
        "Income",
        "Account",
        "Excluded from totals",
        "Money lent or borrowed",
        "GROUP-A",
        "Account type",
        "Giro",
        "Savings",
        "Investment",
        "Cash",
        "Credit card",
        "Start date",
        "Starting balance (EUR)",
        "Overdrawn",
        "BANK-A",
        "Expense",
        "Income",
        "Account",
        "Excluded from totals",
        "Money lent or borrowed",
        "BANK-A",
        "Account type",
        "Giro",
        "Savings",
        "Investment",
        "Cash",
        "Credit card",
        "Start date",
        "Starting balance (EUR)",
        "Overdrawn",
      ]
    `)
  })

  it('Map columns, with no category mapped', async () => {
    await play(SCENES, 'Map columns, with no category mapped')
    expect(words(one('[data-test-id="import-map-values"]'))).toMatchInlineSnapshot(`
      [
        "Category types",
        "Map a Category or Means of Payment column to choose, for each of its values, whether it's an expense, income, an account, excluded from totals, or money lent or borrowed.",
      ]
    `)
  })

  it('Map columns, of a workbook', async () => {
    await play(SCENES, 'Map columns, of a workbook')
    expect(head()).toMatchInlineSnapshot(`
      [
        "Map columns",
        "From",
        "FILE-A.xlsx, sheet TAB-A",
        "Sheet",
        "TAB-A",
        "TAB-B",
        "TAB-C",
        "This workbook has 3 sheets.",
        "Starred fields are required.",
      ]
    `)
  })

  it('Map columns, of a sheet read before', async () => {
    await play(SCENES, 'Map columns, of a sheet read before')
    expect(head()).toMatchInlineSnapshot(`
      [
        "Map columns",
        "Filled in from your last import of this sheet.",
        "Starred fields are required.",
      ]
    `)
  })

  it('Map columns, of a sheet with rows deleted', async () => {
    await play(SCENES, 'Map columns, of a sheet with rows deleted')
    expect(head()).toMatchInlineSnapshot(`
      [
        "Map columns",
        "Rows from this sheet were deleted. Check these choices before you import it again.",
        "Filled in from your last import of this sheet.",
        "Starred fields are required.",
      ]
    `)
  })

  it('Map columns, of a sheet no longer saved', async () => {
    await play(SCENES, 'Map columns, of a sheet no longer saved')
    expect(head()).toMatchInlineSnapshot(`
      [
        "Map columns",
        "This sheet was removed from your saved sheets. Check these choices before you import it again.",
        "Filled in from your last import of this sheet.",
        "Starred fields are required.",
      ]
    `)
  })
})

describe('the preview, in English', () => {
  it('the preview', async () => {
    await play(SCENES, 'the preview')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "Import",
        "Total rows",
        "4",
        "New",
        "2",
        "Already in the app",
        "1",
        "Waiting for you",
        "1",
        "Import 2 new rows",
        "Cancel",
        "Backfill budgets from spending",
        "Sets each month's budget to what was spent that month, so the budget-vs-spent charts aren't empty for imported history. Overwrites any budgets you already set for those months.",
        "Date range",
        "Date range",
        "About the date range",
        "From",
        "To",
        "What the import found",
        "1 row waiting for you · 1 row read differently · 1 linked move · 1 new category · 1 new account · 5 notes",
        "Waiting for you",
        "About rows waiting for you",
        "Row 5 (LABEL-A): REASON-A",
        "Read differently from the Type column",
        "MESSAGE-A",
        "Row 2",
        "Linked moves",
        "once from each account",
        "MESSAGE-B",
        "Rows 2 and 3 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Import both rows of each pair",
        "Will be created",
        "New categories",
        "About new categories",
        "GROUP-A",
        "New accounts",
        "BANK-B",
        "Notes",
        "1 of 4 rows are already in the app, so they are skipped. Importing again never adds a second copy.",
        "1 row repeats an earlier row of this import exactly. They all import, because a sheet lists real repeats this way, like two card fees on one day.",
        "MESSAGE-C",
        "Row 4",
        "About this import",
        "NOTE-A",
        "Imported with changes: check these rows",
        "Row 2 (LABEL-B): REASON-B",
        "Rows shown",
        "All (4)",
        "New (2)",
        "Waiting for you (1)",
        "Read differently (1)",
        "Linked moves (2)",
        "Already in the app (1)",
        "Repeats (1)",
        "Select all rows",
        "DATUM-A",
        "MEMO-A",
        "SUMA-A",
        "KATEGORIA-A",
        "PAYMENT-A",
        "TYP-A",
        "Import row 2: 2026-12-01 · SHOP-A · -12.50",
        "link",
        "2026-12-01",
        "SHOP-A",
        "-12.50",
        "GROUP-A",
        "BANK-A",
        "TYPE-A",
        "Import row 3: 2026-12-02 · SHOP-B · -7.25",
        "2026-12-02",
        "SHOP-B",
        "-7.25",
        "GROUP-A",
        "BANK-A",
        "TYPE-A",
        "Import row 4: 2026-12-02 · SHOP-B · -7.25",
        "dup",
        "= row 3",
        "2026-12-02",
        "SHOP-B",
        "-7.25",
        "GROUP-A",
        "BANK-A",
        "TYPE-A",
        "Import row 5: 2026-12-03 · 20.00",
        "err",
        "2026-12-03",
        "20.00",
        "GROUP-B",
        "BANK-A",
        "TYPE-A",
        "Detected subscriptions",
        "Detected subscriptions",
        "Close",
        "Sets each month's budget to what was spent that month, so the budget-vs-spent charts aren't empty for imported history. Overwrites any budgets you already set for those months.",
        "Rows outside this period are skipped. Leave a side blank for no bound.",
        "These rows stay out until they are fixed in the sheet.",
        "A row whose category you untick imports without one.",
        "Sets each month's budget to what was spent that month, so the budget-vs-spent charts aren't empty for imported history. Overwrites any budgets you already set for those months.",
        "Rows outside this period are skipped. Leave a side blank for no bound.",
        "These rows stay out until they are fixed in the sheet.",
        "A row whose category you untick imports without one.",
      ]
    `)
  })

  it('the preview, with both rows of a move', async () => {
    await play(SCENES, 'the preview, with both rows of a move')
    expect(words(one('[data-test-id="import-findings"]'))).toMatchInlineSnapshot(`
      [
        "What the import found",
        "1 row waiting for you · 1 row read differently · 1 move recorded twice · 1 new category · 1 new account · 5 notes",
        "Waiting for you",
        "About rows waiting for you",
        "Row 5 (LABEL-A): REASON-A",
        "Read differently from the Type column",
        "MESSAGE-A",
        "Row 2",
        "Moves recorded twice",
        "once from each account",
        "MESSAGE-B",
        "Rows 2 and 3: 1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B.",
        "Link each pair into one transfer",
        "Will be created",
        "New categories",
        "About new categories",
        "GROUP-A",
        "New accounts",
        "BANK-B",
        "Notes",
        "1 of 4 rows are already in the app, so they are skipped. Importing again never adds a second copy.",
        "1 row repeats an earlier row of this import exactly. They all import, because a sheet lists real repeats this way, like two card fees on one day.",
        "MESSAGE-C",
        "Row 4",
        "About this import",
        "NOTE-A",
        "Imported with changes: check these rows",
        "Row 2 (LABEL-B): REASON-B",
      ]
    `)
  })

  it('the preview, with more than fits', async () => {
    await play(SCENES, 'the preview, with more than fits')
    expect(words(one('[data-test-id="import-findings"]'))).toMatchInlineSnapshot(`
      [
        "What the import found",
        "10 rows waiting for you · 9 rows read differently · 10 linked moves · 2 new categories · 2 new accounts · 22 notes",
        "Waiting for you",
        "About rows waiting for you",
        "Row 6: REASON-A",
        "FIELD-A: REASON-C",
        "Row 7: REASON-D",
        "Row 8: REASON-D",
        "Row 9: REASON-D",
        "Row 10: REASON-D",
        "Row 11: REASON-D",
        "Row 12: REASON-D",
        "And 2 more.",
        "Read differently from the Type column",
        "MESSAGE-A",
        "Row 2",
        "Row 3",
        "Row 4",
        "Row 5",
        "Row 6",
        "Row 7",
        "+3 more",
        "Linked moves",
        "once from each account",
        "MESSAGE-B",
        "Rows 2 and 3 (2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Row 4 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) joins the same move already in the app.",
        "Rows 2 and 3 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Rows 2 and 3 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Rows 2 and 3 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Rows 2 and 3 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Rows 2 and 3 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Rows 2 and 3 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Show all 10",
        "Import both rows of each pair",
        "Will be created",
        "New categories",
        "About new categories",
        "GROUP-A",
        "GROUP-B",
        "New accounts",
        "BANK-B",
        "BANK-C",
        "Notes",
        "2 of 45 rows are already in the app, so they are skipped. Importing again never adds a second copy.",
        "About this import",
        "NOTE-A",
        "NOTE-A",
        "NOTE-A",
        "NOTE-A",
        "NOTE-A",
        "NOTE-A",
        "NOTE-A",
        "NOTE-A",
        "And 2 more.",
        "Imported with changes: check these rows",
        "Row 2: REASON-B",
        "Row 3: REASON-B",
        "Row 4: REASON-B",
        "Row 5: REASON-B",
        "Row 6: REASON-B",
        "Row 7: REASON-B",
        "Row 8: REASON-B",
        "Row 9: REASON-B",
        "And 3 more.",
      ]
    `)
  })

  it('the preview, with every move shown', async () => {
    await play(SCENES, 'the preview, with every move shown')
    expect(words(one('[data-test-id="import-mirrored"]'))).toMatchInlineSnapshot(`
      [
        "Linked moves",
        "once from each account",
        "MESSAGE-B",
        "Rows 2 and 3 (2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Row 4 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) joins the same move already in the app.",
        "Rows 2 and 3 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Rows 2 and 3 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Rows 2 and 3 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Rows 2 and 3 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Rows 2 and 3 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Rows 2 and 3 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Rows 2 and 3 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Rows 2 and 3 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Show fewer",
        "Import both rows of each pair",
      ]
    `)
  })

  it('the preview, with all of it here', async () => {
    await play(SCENES, 'the preview, with all of it here')
    expect(words(one('[data-test-id="import-findings"]'))).toMatchInlineSnapshot(`
      [
        "What the import found",
        "2 notes",
        "Notes",
        "Everything here was already imported: all 4 rows match transactions in the app, so importing again adds nothing.",
        "1 row repeats an earlier row of this import exactly. They all import, because a sheet lists real repeats this way, like two card fees on one day.",
      ]
    `)
  })

  it('the preview, with a date range', async () => {
    await play(SCENES, 'the preview, with a date range')
    expect(words(one('[role="group"]'))).toMatchInlineSnapshot(`
      [
        "Date range",
        "About the date range",
        "Clear",
        "From",
        "To",
        "1 of 4 rows outside this range will be skipped",
      ]
    `)
  })

  it('the preview, with payments that match', async () => {
    await play(SCENES, 'the preview, with payments that match')
    expect(words(one('[data-test-id="import-join-pairs"]'))).toMatchInlineSnapshot(`
      [
        "File",
        "1 Dec",
        "LINE-0",
        "You added",
        "30 Nov",
        "PAYMENT-0",
        "GROUP-A",
        "LINE-0 and PAYMENT-0",
        "Same payment",
        "Two payments",
        "File",
        "1 Dec",
        "LINE-1",
        "You added",
        "30 Nov",
        "PAYMENT-1",
        "GROUP-B",
        "becomes",
        "LINE-1 and PAYMENT-1",
        "Same payment",
        "Two payments",
        "File",
        "1 Dec",
        "LINE-2",
        "You added",
        "30 Nov",
        "PAYMENT-2",
        "LINE-2 and PAYMENT-2",
        "Same payment",
        "Two payments",
        "File",
        "1 Dec",
        "LINE-3",
        "You added",
        "30 Nov",
        "PAYMENT-3",
        "LINE-3 and PAYMENT-3",
        "Same payment",
        "Two payments",
        "File",
        "1 Dec",
        "LINE-4",
        "You added",
        "30 Nov",
        "PAYMENT-4",
        "LINE-4 and PAYMENT-4",
        "Same payment",
        "Two payments",
        "Show all 7",
        "Join none",
      ]
    `)
  })

  it('the preview, with rows changed in the sheet', async () => {
    await play(SCENES, 'the preview, with rows changed in the sheet')
    expect(words(one('[data-test-id="import-findings"]'))).toMatchInlineSnapshot(`
      [
        "What the import found",
        "1 note",
        "Notes",
        "Changed in your sheet",
        "1 Dec",
        "LINE-0",
        "-10.00 EUR",
        "becomes",
        "-12.50 EUR",
        "LINE-1",
        "30 Nov",
        "becomes",
        "1 Dec",
        "1 Dec",
        "LINE-B",
        "becomes",
        "LINE-2",
        "1 Dec",
        "LINE-3",
        "-10.00 EUR",
        "becomes",
        "-12.50 EUR",
        "1 Dec",
        "LINE-4",
        "-10.00 EUR",
        "becomes",
        "-12.50 EUR",
        "Show all 7",
      ]
    `)
  })

  it('the preview in its dialog', async () => {
    await play(SCENES, 'the preview in its dialog')
    expect(words(one('[role="dialog"]'))).toMatchInlineSnapshot(`
      [
        "TITLE-A",
        "SHEET-A",
        "Close preview",
        "Total rows",
        "4",
        "New",
        "…",
        "Already in the app",
        "1",
        "Waiting for you",
        "1",
        "Backfill budgets from spending",
        "Sets each month's budget to what was spent that month, so the budget-vs-spent charts aren't empty for imported history. Overwrites any budgets you already set for those months.",
        "Date range",
        "Date range",
        "About the date range",
        "From",
        "To",
        "What the import found",
        "1 row waiting for you · 1 row read differently · 1 linked move · 1 new category · 1 new account · 5 notes",
        "Waiting for you",
        "About rows waiting for you",
        "Row 5 (LABEL-A): REASON-A",
        "Read differently from the Type column",
        "MESSAGE-A",
        "Row 2",
        "Linked moves",
        "once from each account",
        "MESSAGE-B",
        "Rows 2 and 3 (1 Dec 2026 and 2 Dec 2026, 50.00 EUR from BANK-A to BANK-B) import as one transfer.",
        "Import both rows of each pair",
        "Will be created",
        "New categories",
        "About new categories",
        "GROUP-A",
        "New accounts",
        "BANK-B",
        "Notes",
        "1 of 4 rows are already in the app, so they are skipped. Importing again never adds a second copy.",
        "1 row repeats an earlier row of this import exactly. They all import, because a sheet lists real repeats this way, like two card fees on one day.",
        "MESSAGE-C",
        "Row 4",
        "About this import",
        "NOTE-A",
        "Imported with changes: check these rows",
        "Row 2 (LABEL-B): REASON-B",
        "Rows shown",
        "All (4)",
        "Waiting for you (1)",
        "Read differently (1)",
        "Linked moves (2)",
        "Already in the app (1)",
        "Repeats (1)",
        "Select all rows",
        "DATUM-A",
        "MEMO-A",
        "SUMA-A",
        "KATEGORIA-A",
        "PAYMENT-A",
        "TYP-A",
        "Import row 2: 2026-12-01 · SHOP-A · -12.50",
        "link",
        "2026-12-01",
        "SHOP-A",
        "-12.50",
        "GROUP-A",
        "BANK-A",
        "TYPE-A",
        "Import row 3: 2026-12-02 · SHOP-B · -7.25",
        "2026-12-02",
        "SHOP-B",
        "-7.25",
        "GROUP-A",
        "BANK-A",
        "TYPE-A",
        "Import row 4: 2026-12-02 · SHOP-B · -7.25",
        "dup",
        "= row 3",
        "2026-12-02",
        "SHOP-B",
        "-7.25",
        "GROUP-A",
        "BANK-A",
        "TYPE-A",
        "Import row 5: 2026-12-03 · 20.00",
        "err",
        "2026-12-03",
        "20.00",
        "GROUP-B",
        "BANK-A",
        "TYPE-A",
        "Cancel",
        "Counting new rows",
      ]
    `)
  })

  it('an import from the page', async () => {
    await play(SCENES, 'an import from the page')
    expect(words(one('[data-test-id="import-after"]'))).toMatchInlineSnapshot(`
      [
        "Imported 2 transactions",
        "Dismiss",
        "Subscriptions",
        "Scan for subscriptions",
      ]
    `)
  })
})

describe('the card an import leaves, in English', () => {
  it('an import from the page, with a move found twice and loans without a name', async () => {
    await play(SCENES, 'an import from the page, with a move found twice and loans without a name')
    const row = (name: string) => words(byId(`import-after-${name}`))
    expect([...row('mirrored'), ...row('unnamed-loans')]).toMatchInlineSnapshot(`
      [
        "Moves between your accounts",
        "1 move between your accounts came in twice, once from each account (BANK-A and BANK-B). The two rows were linked into one transfer, so it counts once.",
        "Not named yet",
        "2 loan rows have no name yet. Name them in Who owes whom.",
        "Open Who owes whom",
      ]
    `)
  })

  it('the card, with all of it', async () => {
    await play(SCENES, 'the card, with all of it')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "RESULT-A",
        "Dismiss",
        "Moves between your accounts",
        "MESSAGE-A",
        "Review 1 transfer",
        "Changed in your sheet, not here",
        "MESSAGE-C",
        "MESSAGE-D",
        "Possible duplicates",
        "MESSAGE-B",
        "Needs a category",
        "1 row came in without one.",
        "Show in Transactions",
        "Not named yet",
        "MESSAGE-E",
        "Open Who owes whom",
        "Balances today",
        "1 account changed.",
        "Hide balances",
        "Balances today",
        "BANK-A",
        "€100.00",
        "Not what your bank shows? Set today's balance",
        "Subscriptions",
        "Scan for subscriptions",
      ]
    `)
  })

  it('the card, with more of it', async () => {
    await play(SCENES, 'the card, with more of it')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "RESULT-A",
        "Dismiss",
        "Moves between your accounts",
        "MESSAGE-A",
        "Review 3 transfers",
        "Changed in your sheet, not here",
        "MESSAGE-C",
        "MESSAGE-D",
        "Possible duplicates",
        "MESSAGE-B",
        "Needs a category",
        "1,204 rows came in without one.",
        "Show in Transactions",
        "Not named yet",
        "2 loan rows have no name yet. Name them in Who owes whom.",
        "Open Who owes whom",
        "Balances today",
        "3 accounts changed.",
        "Show balances",
        "Subscriptions",
        "Scan for subscriptions",
      ]
    `)
  })

  it('the card, with its category set apart', async () => {
    await play(SCENES, 'the card, with its category set apart')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "RESULT-A",
        "Dismiss",
        "Excluded from totals",
        "Exclude from totals & charts is on for GROUP-A. Its rows are out of your totals and charts.",
        "Money lent or borrowed",
        "Holds money lent or borrowed is on for GROUP-A. Its rows stay out of your totals and charts and appear in Who owes whom.",
        "Excluded from totals",
        "MESSAGE-A",
        "ACTION-A",
        "Money lent or borrowed",
        "MESSAGE-A",
        "ACTION-A",
      ]
    `)
  })

  it('the card, with its category not changed', async () => {
    await play(SCENES, 'the card, with its category not changed')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "RESULT-A",
        "Dismiss",
        "Excluded from totals",
        "MESSAGE-A",
        "ACTION-A",
        "The category was not changed. Try again.",
      ]
    `)
  })

  it('the card, with a sheet to keep', async () => {
    await play(SCENES, 'the card, with a sheet to keep')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "RESULT-A",
        "Dismiss",
        "Google Sheet",
        "About Sync",
        "Keep it in Connected sources. Its first Sync brings in the one row this import left out.",
        "Name for the sheet",
        "Name (optional)",
        "Save sheet",
        "Sync brings in every row of the sheet that isn't in Token Circles yet.",
        "Sync brings in every row of the sheet that isn't in Token Circles yet.",
      ]
    `)
  })

  it('the card, with a sheet kept', async () => {
    await play(SCENES, 'the card, with a sheet kept')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "RESULT-A",
        "Dismiss",
        "Google Sheet",
        "About Sync",
        ""SHEET-A" is in Connected sources below. Its first Sync brings in the 1,204 rows this import left out.",
        "Sync brings in every row of the sheet that isn't in Token Circles yet.",
        "Sync brings in every row of the sheet that isn't in Token Circles yet.",
      ]
    `)
  })

  it('the card, with a sheet kept under no name', async () => {
    await play(SCENES, 'the card, with a sheet kept under no name')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "RESULT-A",
        "Dismiss",
        "Google Sheet",
        "About Sync",
        ""Google Sheet" is in Connected sources below.",
        "Sync brings in every row of the sheet that isn't in Token Circles yet.",
        "Sync brings in every row of the sheet that isn't in Token Circles yet.",
      ]
    `)
  })

  it('the card, with a sheet being kept', async () => {
    await play(SCENES, 'the card, with a sheet being kept')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "RESULT-A",
        "Dismiss",
        "Google Sheet",
        "About Sync",
        "Keep it in Connected sources.",
        "Name for the sheet",
        "Name (optional)",
        "Saving…",
        "Sync brings in every row of the sheet that isn't in Token Circles yet.",
        "Sync brings in every row of the sheet that isn't in Token Circles yet.",
      ]
    `)
  })

  it('the card, with a sheet not kept', async () => {
    await play(SCENES, 'the card, with a sheet to keep that breaks')
    expect(words(await said())).toContain("Couldn't save the sheet. Try again.")
  })

  it('the card, with a sheet kept that cannot be shown', async () => {
    await play(SCENES, 'the card, with a sheet to keep that unread')
    expect(toasts().map(({ message }) => message)).toEqual([
      "The sheet was saved, but Token Circles didn't send it back, so this screen can't show it yet. Reload to see it.",
    ])
  })

  it('the card, with rows that waited', async () => {
    await play(SCENES, 'the card, with rows that waited')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "RESULT-A",
        "Dismiss",
        "Waiting at a balance check",
        "About rows waiting at a check",
        "Nothing from this import waits at a check now.",
        "Importing them would change the check, so they stay out until you choose. Pick what your bank shows now: one figure keeps the check, the other moves it with the rows. Same payment skips a row the app has already. Skip keeps a row out of later imports as well. They also wait in the account's Balance check on Accounts.",
        "Importing them would change the check, so they stay out until you choose. Pick what your bank shows now: one figure keeps the check, the other moves it with the rows. Same payment skips a row the app has already. Skip keeps a row out of later imports as well. They also wait in the account's Balance check on Accounts.",
      ]
    `)
  })

  it('the card, with what was taught', async () => {
    await play(SCENES, 'the card, with what was taught')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "RESULT-A",
        "Dismiss",
        "Moved 1 row from GROUP-A",
        "Undo moving 1 row",
        "Undo",
        "Remembered “WORD-A”",
        "Undo remembering “WORD-A”",
        "Undo",
      ]
    `)
  })

  it('the card, with more taught', async () => {
    await play(SCENES, 'the card, with more taught')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "RESULT-A",
        "Dismiss",
        "Moved 1,204 rows from GROUP-A, GROUP-B and GROUP-C",
        "Undo moving 1,204 rows",
        "Undo",
        "Remembered “WORD-A”, SHOP-0 and 1,204 more",
        "Undo remembering “WORD-A”, SHOP-0 and 1,204 more",
        "Undo",
      ]
    `)
  })

  it('the card, with what was taught undone', async () => {
    await play(SCENES, 'the card, with what was taught undone')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "RESULT-A",
        "Dismiss",
        "2 rows back under Other",
        "Forgot SHOP-A and SHOP-B",
      ]
    `)
  })

  it('the card, with nothing taught', async () => {
    await play(SCENES, 'the card, with nothing taught')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "RESULT-A",
        "Dismiss",
        "“WORD-A” wasn’t remembered",
        "Try again",
        "Couldn’t reach your data. Try again.",
      ]
    `)
  })

  it('the card, with two not taught', async () => {
    await play(SCENES, 'the card, with two not taught')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "RESULT-A",
        "Dismiss",
        "“WORD-A” and “WORD-B” weren’t remembered",
        "Try again",
      ]
    `)
  })

  it('a balance typed that is no number', async () => {
    await play(SCENES, 'a balance typed that is no number')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "Balances today",
        "BANK-A",
        "€100.00",
        "What BANK-A shows at your bank today",
        "0.00",
        "Overdrawn",
        "Type the balance as a number, like 1240.50.",
        "Save",
        "Cancel",
      ]
    `)
  })

  it('a balance that is not set', async () => {
    await play(SCENES, 'a balance that is not set')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "Balances today",
        "BANK-A",
        "€100.00",
        "What BANK-A shows at your bank today",
        "0.00",
        "Overdrawn",
        "Couldn't set the balance. Try again.",
        "Save",
        "Cancel",
      ]
    `)
  })

  it('a balance that is set', async () => {
    await play(SCENES, 'a balance that is set')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "Balances today",
        "BANK-A",
        "€100.00",
        "Not what your bank shows? Set today's balance",
        "BANK-A reads €120.00 today.",
      ]
    `)
  })
})

describe('the page around its steps, in English', () => {
  it('setup that waits', async () => {
    await play(SCENES, 'setup that waits')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "Setup is waiting for this statement",
        "Import it here, then go back and finish setting up.",
        "Back to setup",
      ]
    `)
  })

  it('setup that waits, with a row in', async () => {
    await play(SCENES, 'setup that waits, with a row in')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "1 transaction is in",
        "Setup looks through them for subscriptions next.",
        "Back to setup",
      ]
    `)
  })

  it('setup that was finished', async () => {
    await play(SCENES, 'setup that was finished')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "4 transactions are in",
        "Setup looks through them for subscriptions next.",
        "Back to setup",
        "Setup is already finished, here or on another device.",
      ]
    `)
  })

  it('setup that is not reached', async () => {
    await play(SCENES, 'setup that is not reached')
    expect(words(await said())).toMatchInlineSnapshot(`
      [
        "4 transactions are in",
        "Setup looks through them for subscriptions next.",
        "Back to setup",
        "Couldn't reach your account to reopen setup. Try again in a moment.",
      ]
    `)
  })

  it('a transfer to check', async () => {
    await play(SCENES, 'a transfer to check')
    expect(words(one('[data-test-id="import-open-reviews-banner"]'))).toMatchInlineSnapshot(`
      [
        "Transfers to check",
        "1 transfer item is waiting for your review.",
        "Review transfers",
      ]
    `)
  })

  it('transfers to check', async () => {
    await play(SCENES, 'transfers to check')
    expect(words(one('[data-test-id="import-open-reviews-banner"]'))).toMatchInlineSnapshot(`
      [
        "Transfers to check",
        "2 transfer items are waiting for your review.",
        "Review transfers",
      ]
    `)
  })

  it('the imports so far', async () => {
    await play(SCENES, 'the imports so far')
    expect([...document.querySelectorAll('[data-test-id="import-log"]')].map(words))
      .toMatchInlineSnapshot(`
      [
        [
          "FILE-A",
          "(12 imported, 2 updated, 4 joined, 3 duplicates skipped)",
          "20 Dec 2026, 09:30",
          "Transactions imported: 12",
          "Transactions updated from your sheet: 2",
          "Joined payments you added: 4",
          "Duplicates skipped: 3",
          "Accounts created: 2 (BANK-A, BANK-B)",
          "Categories created: 1 (GROUP-A)",
          "Rows skipped as invalid: 5",
          "Row 14 (LABEL-A): REASON-A",
          "Row 15: REASON-B",
          "And 3 more.",
          "Rows left out as the second record of a move between your accounts: 6",
          "Rows linked into a transfer as the other account's record of the move: 7",
          "Pairs of rows left in the transfers to check: 8",
          "Review transfers",
          "Rows without a category: 9",
          "MESSAGE-A",
          "Rows imported with a warning: 10 (a missing date filled in as today, or an amount rounded to cents)",
          "Delete import",
        ],
        [
          "Pasted CSV",
          "(1 imported)",
          "20 Dec 2026, 09:30",
          "Transactions imported: 1",
          "Duplicates skipped: 0",
          "Accounts created: 0",
          "Categories created: 0",
          "Delete import",
        ],
        [
          "Google Sheet (TAB-A)",
          "(1 imported, 1 updated)",
          "20 Dec 2026, 09:30",
          "Transactions imported: 1",
          "Transactions updated from your sheet: 1",
          "Duplicates skipped: 0",
          "Accounts created: 0",
          "Categories created: 0",
          "Delete import",
        ],
        [
          "Import",
          "(1 imported)",
          "20 Dec 2026, 09:30",
          "Transactions imported: 1",
          "Duplicates skipped: 0",
          "Accounts created: 0",
          "Categories created: 0",
          "Delete import",
        ],
      ]
    `)
  })

  it('an import to delete', async () => {
    await play(SCENES, 'an import to delete')
    expect(words(one('[role="alertdialog"]'))).toMatchInlineSnapshot(`
      [
        "Delete this import: "FILE-A"?",
        "This removes the 12 transactions it created and recomputes balances.",
        "The 2 it updated from your sheet keep their changes.",
        "Importing the file again brings them back, rows you deleted from it included.",
        "Cancel",
        "Delete import",
      ]
    `)
  })

  it('an import of one to delete', async () => {
    await play(SCENES, 'an import of one to delete')
    expect(words(one('[role="alertdialog"]'))).toMatchInlineSnapshot(`
      [
        "Delete this import: "FILE-A"?",
        "This removes the 1 transaction it created and recomputes balances.",
        "The one it updated from your sheet keeps the change.",
        "Importing the file again brings them back, rows you deleted from it included.",
        "Cancel",
        "Delete import",
      ]
    `)
  })

  it('an import deleted with its rows', async () => {
    await play(SCENES, 'an import deleted with its rows')
    expect(toasts().map((toast) => toast.message)).toMatchInlineSnapshot(`
      [
        "Removed 12 transactions from this import",
      ]
    `)
  })

  it('an import deleted with its one row', async () => {
    await play(SCENES, 'an import deleted with its one row')
    expect(toasts().map((toast) => toast.message)).toMatchInlineSnapshot(`
      [
        "Removed 1 transaction from this import",
      ]
    `)
  })

  it('an import of old, deleted', async () => {
    await play(SCENES, 'an import of old, deleted')
    expect(toasts().map((toast) => toast.message)).toMatchInlineSnapshot(`
      [
        "No linked transactions to remove (older import); log entry cleared",
      ]
    `)
  })

  it('an import deleted, with its answer broken', async () => {
    await play(SCENES, 'an import deleted, with its answer broken')
    expect(toasts().map((toast) => toast.message)).toMatchInlineSnapshot(`
      [
        "Deleted this import and the transactions it brought in.",
      ]
    `)
  })

  it('an import not deleted', async () => {
    await play(SCENES, 'an import not deleted')
    expect(toasts().map((toast) => toast.message)).toMatchInlineSnapshot(`
      [
        "Could not delete import",
      ]
    `)
  })

  it('rows deleted', async () => {
    await play(SCENES, 'rows deleted')
    expect(words(one('[data-test-id="deleted-rows"]'))).toMatchInlineSnapshot(`
      [
        "Deleted rows your imports skip (60)",
        "About deleted rows",
        "Import all again",
        "SHOP-1",
        "1 Dec 2026",
        "·",
        "BANK-A",
        "-€12.50",
        "Import again: SHOP-1, 1 Dec 2026",
        "Import again",
        "No description",
        "1 Dec 2026",
        "·",
        "BANK-A",
        "-€12.50",
        "Import again: row, 1 Dec 2026",
        "Import again",
        "Show 50 more",
      ]
    `)
  })

  it('a row on its way back', async () => {
    await play(SCENES, 'a row on its way back')
    expect(words(one('[data-test-id="deleted-row"]'))).toMatchInlineSnapshot(`
      [
        "SHOP-1",
        "1 Dec 2026",
        "·",
        "BANK-A",
        "-€12.50",
        "Import again: SHOP-1, 1 Dec 2026",
        "Working…",
      ]
    `)
  })

  it('a row let back in', async () => {
    await play(SCENES, 'a row let back in')
    expect(toasts().map((toast) => toast.message)).toMatchInlineSnapshot(`
      [
        "SHOP-1 comes back with the next import of its file or sheet.",
      ]
    `)
  })

  it('a row without a name let back in', async () => {
    await play(SCENES, 'a row without a name let back in')
    expect(toasts().map((toast) => toast.message)).toMatchInlineSnapshot(`
      [
        "1 row comes back with the next import of their files or sheets.",
      ]
    `)
  })

  it('a row not let back in', async () => {
    await play(SCENES, 'a row not let back in')
    expect(toasts().map((toast) => toast.message)).toMatchInlineSnapshot(`
      [
        "Those rows could not be let back in. Try again.",
      ]
    `)
  })

  it('a row the server lets not back in', async () => {
    await play(SCENES, 'a row the server lets not back in')
    expect(toasts().map((toast) => toast.message)).toMatchInlineSnapshot(`
      [
        "Those rows could not be let back in. Try again.",
      ]
    `)
  })

  it('one row to let back in', async () => {
    await play(SCENES, 'one row to let back in')
    expect(words(one('[role="alertdialog"]'))).toMatchInlineSnapshot(`
      [
        "Let all 1 deleted row import again?",
        "The next import of their files or sheets brings them back as new transactions.",
        "Cancel",
        "Import all again",
      ]
    `)
  })

  it('all rows let back in', async () => {
    await play(SCENES, 'all rows let back in')
    expect(toasts().map((toast) => toast.message)).toMatchInlineSnapshot(`
      [
        "3 rows come back with the next import of their files or sheets.",
      ]
    `)
  })
})

noPlainWordIsLeft(SCENES, THEIRS)
