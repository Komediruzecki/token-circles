/**
 * What the import's flow says when something goes wrong on the way, and what it did beside its rows:
 * each sentence in English, and another one in the test language. Its sentences on the page that an
 * import opens with, and on the way to its card, are in importPageTexts.test.tsx. Invented names.
 */
import { createRoot } from 'solid-js'
import { describe, expect, it, vi } from 'vitest'
import { sentTo, serverNowSays, serverSays } from '../../../__tests__/fakeServer'
import { draw, setTheStage, settle, words } from '../../../__tests__/scenes'
import { openProfile } from '../../../core/apiProfileScope'
import { setProfiles } from '../../../core/appStore'
import { openLanguage } from '../../../core/language'
import { toasts } from '../../../core/toastStore'
import { BankImportSummary } from '../BankImportSummary'
import { bankSummary } from '../bankSummary'
import { createImportFlow } from '../importFlow'
import { createPasteForm } from '../pasteForm'
import { createSheetLinkForm } from '../sheetLinkForm'
import { createUploadForm } from '../uploadForm'
import type { Answer } from '../../../__tests__/fakeServer'
import type { ApiError } from '../../../core/apiError'
import type { ImportFlow, ImportFlowOptions, ImportSummary } from '../importFlow'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

setTheStage({ now: new Date(2026, 11, 22, 12) })

const DRY = 'POST /api/import/execute?dry_run=1'
const REAL = 'POST /api/import/execute'
const LINK = 'https://docs.google.com/spreadsheets/d/example-sheet/edit#gid=0'
const ACCOUNT = { id: 5, name: 'BANK-A', type: 'giro', currency: 'EUR', profile_id: 1, balance: 0 }
const HOME: Record<string, Answer> = {
  'GET /api/accounts': [ACCOUNT],
  'GET /api/categories': [],
  'GET /api/import-logs': [],
}
const IMPORTED = {
  ...{ imported: 1, duplicates: 0, skipped: 0, imported_indices: [0], issues: [] },
  ...{ created_accounts: [], created_categories: [] },
}
const PASTED = 'Date,Description,Amount\n2026-12-01,SHOP-A,-12.50'

const STATEMENT_HEAD =
  '"Booking Date","Value Date","Partner Name","Partner Iban",Type,"Payment Reference","Account Name","Amount (EUR)","Original Amount","Original Currency","Exchange Rate"'
const STATEMENT = `${STATEMENT_HEAD}\n2026-12-01,2026-12-01,"SHOP-A",,Presentment,,"BANK-B",-12.50,,,`
/** An answer that ends in what is no error, so that nothing says why. */
const SILENT = {
  toJSON() {
    // eslint-disable-next-line no-throw-literal
    throw 'gone'
  },
}
const file = (name: string, text: string) => new File([text], name)
const unreadable = (name: string) =>
  Object.assign(file(name, ''), { arrayBuffer: () => Promise.reject(new Error('gone')) })

/** The flow the case under way has opened last. */
let opened: ImportFlow
const open = async (answers: Record<string, Answer>, options: Partial<ImportFlowOptions> = {}) => {
  serverSays({ ...HOME, ...answers })
  setProfiles([
    { id: 1, name: 'PROFILE-A' },
    { id: 2, name: 'PROFILE-B' },
  ] as never)
  openProfile(1)
  const flow = createRoot(() => createImportFlow({ initialTab: 'paste-csv', ...options }))
  opened = flow
  await flow.loadBankAccounts()
  return flow
}
const banner = (flow: ImportFlow) => [flow.failure()?.() ?? '']
/** What a reading that a form asked for throws. */
const failedBy = (reading: Promise<unknown>): Promise<ApiError> =>
  reading.then(
    () => Promise.reject(new Error('it was read')),
    (thrown: unknown) => thrown as ApiError
  )
const toasted = () => toasts().map(({ message }) => message)
/** A flow that has read a statement of a bank it knows, into the account it was given. */
const statement = async (answers: Record<string, Answer> = {}, text = STATEMENT) => {
  const flow = await open(answers, { initialTab: 'bank-imports' })
  await flow.addBankFiles([file('FILE-A.csv', text)])
  flow.updateBankFile(0, { targetAccount: 'BANK-A' })
  return flow
}
const previewed = async (
  answers: Record<string, Answer>,
  onImported?: ImportFlowOptions['onImported']
) => {
  const flow = await open({ [DRY]: IMPORTED, ...answers }, { onImported })
  flow.parsePastedData(PASTED)
  flow.goToMapping()
  await flow.goToPreview()
  return flow
}

const SHEET =
  "Couldn't read that sheet. Check it is shared so anyone with the link can view it, and try again."
const NO_CATEGORIES =
  "Couldn't read your categories, which the rules need to file each row. Try again."

type Case = readonly [name: string, act: () => Promise<string[]>, says: string[]]
const CASES: Case[] = [
  [
    'rows pasted with a header alone',
    async () => {
      const flow = await open({})
      flow.parsePastedData('Date,Description')
      return banner(flow)
    },
    ['Need at least a header row and one data row'],
  ],
  [
    'rows pasted that break the reader',
    async () => {
      const flow = await open({})
      flow.parsePastedData({ trim: () => 1 } as never)
      return banner(flow)
    },
    ['Failed to parse pasted data'],
  ],
  [
    'a file that is not read',
    async () => {
      const flow = await open({ 'POST /api/import/upload': 'breaks' })
      await flow.readFile(file('FILE-A.csv', ''))
      return banner(flow)
    },
    ["That file couldn't be read. Upload a CSV or Excel file."],
  ],
  [
    'a statement that is not read',
    async () => {
      const flow = await open({})
      await flow.addBankFiles([unreadable('FILE-A.csv')])
      return banner(flow)
    },
    ['Could not read FILE-A.csv. Try dropping the file again.'],
  ],
  [
    'two statements that are not read',
    async () => {
      const flow = await open({})
      await flow.addBankFiles([unreadable('FILE-A.csv'), unreadable('FILE-B.csv')])
      return banner(flow)
    },
    ['Could not read FILE-A.csv, FILE-B.csv. Try dropping the files again.'],
  ],
  [
    'what was dropped and has no name',
    async () => {
      const flow = await open({})
      const nameless = unreadable('')
      Object.defineProperty(nameless, 'name', {
        get: () => {
          // eslint-disable-next-line no-throw-literal
          throw 'gone'
        },
      })
      await flow.addBankFiles([nameless])
      return banner(flow)
    },
    ['Could not read the dropped files'],
  ],
  [
    'a statement of no bank the app knows',
    async () => {
      const flow = await statement({}, 'one,two\n1,2')
      await flow.processBankFiles()
      return banner(flow)
    },
    ['None of the files were recognized as a supported bank statement'],
  ],
  [
    'a statement with no account chosen',
    async () => {
      const flow = await statement()
      flow.updateBankFile(0, { targetAccount: '' })
      await flow.processBankFiles()
      return banner(flow)
    },
    ['Choose a target account for every recognized file'],
  ],
  [
    'a statement without a row',
    async () => {
      const flow = await statement({}, STATEMENT_HEAD)
      await flow.processBankFiles()
      return banner(flow)
    },
    ['No transactions were found in the selected files'],
  ],
  [
    'a statement whose reading breaks',
    async () => {
      const flow = await statement({ 'GET /api/categories': SILENT })
      await flow.processBankFiles()
      return banner(flow)
    },
    ['Failed to process bank files'],
  ],
  [
    'a statement while the categories are not read',
    async () => {
      const flow = await statement({ 'GET /api/categories': 500 })
      await flow.processBankFiles()
      return banner(flow)
    },
    [NO_CATEGORIES],
  ],
  [
    'a preview worked out again',
    async () => {
      const flow = await statement({ [DRY]: IMPORTED })
      await flow.processBankFiles()
      await flow.recalculateBankPreview()
      return [flow.resultMessage()?.text ?? '']
    },
    ['Preview recalculated from your rules.'],
  ],
  [
    'a preview worked out again without a row',
    async () => {
      const flow = await statement({}, STATEMENT_HEAD)
      await flow.recalculateBankPreview()
      return banner(flow)
    },
    ['No transactions after recalculation. Check your rules.'],
  ],
  [
    'a preview that breaks as it is worked out again',
    async () => {
      const flow = await statement({ 'GET /api/categories': SILENT })
      await flow.recalculateBankPreview()
      return banner(flow)
    },
    ['Failed to recalculate the preview'],
  ],
  [
    'a sheet that is not read, on the page and in a form',
    async () => {
      const flow = await open({ 'POST /api/import/googlesheet': 'breaks' })
      flow.setSheetUrl(LINK)
      await flow.fetchGoogleSheet()
      const said = banner(flow)
      const error = await failedBy(flow.fetchGoogleSheet({ rethrow: true }))
      return [...said, error.says()]
    },
    [SHEET, SHEET],
  ],
  [
    'a sheet with nothing in it',
    async () => {
      const flow = await open({ 'POST /api/import/googlesheet': { headers: [], rows: [] } })
      flow.setSheetUrl(LINK)
      const error = await failedBy(flow.fetchGoogleSheet({ rethrow: true }))
      return [error.says(), error.fields.url]
    },
    Array<string>(2).fill(
      'That sheet has no header row to read. Check the link points at the tab with your transactions.'
    ),
  ],
  [
    'a category that is not changed',
    async () => {
      const flow = await previewed({ 'PUT /api/categories/3': 'breaks' })
      await flow.runPreviewAction({
        action: {
          ...{ label: 'ACTION-A', method: 'PUT', path: '/api/categories/3' },
          body: { exclude_from_totals: true },
        },
      } as never)
      return toasted()
    },
    ['The category was not changed. Try again.'],
  ],
  [
    'an import whose answer broke on the way',
    async () => {
      const flow = await previewed({ [REAL]: 'unread' })
      await flow.handleImport('selected')
      return toasted()
    },
    [
      "Imported, but Token Circles didn't send the summary back, so this import isn't in History to undo. Your transactions list shows what came in.",
    ],
  ],
  ...([1, 3] as const).map((months): Case => [
    `an import that set the budgets of ${months}`,
    async () => {
      const flow = await previewed({
        [REAL]: IMPORTED,
        'POST /api/budgets/backfill-from-spending': { ok: true, months },
      })
      flow.setSetBudgetsFromSpending(true)
      await flow.handleImport('selected')
      return toasted()
    },
    [
      months === 1
        ? 'Set budgets for 1 month from spending'
        : 'Set budgets for 3 months from spending',
    ],
  ]),
  [
    'an import that fails',
    async () => {
      const flow = await previewed({ [REAL]: SILENT })
      await flow.handleImport('selected')
      return [...banner(flow), ...toasted()]
    },
    ['Import failed'],
  ],
  [
    'an import that fails once another profile is open, and its own is gone',
    async () => {
      const flow = await previewed({ [REAL]: 'breaks' })
      const running = flow.handleImport('selected')
      openProfile(2)
      setProfiles([{ id: 2, name: 'PROFILE-B' }] as never)
      await running
      return toasted()
    },
    ['Another profile: The import failed. Try again.'],
  ],
]

describe('what an import says on the way', () => {
  it.each(CASES)('%s', async (_, act, says) => {
    expect(await act()).toEqual(says)
  })

  it.each(CASES)('%s, in another language', async (_, act, says) => {
    await openLanguage('en-XA')
    const said = await act()
    expect(said).toHaveLength(says.length)
    for (const [at, text] of said.entries()) {
      expect(text).not.toBe('')
      expect(text).not.toBe(says[at])
    }
  })
})

describe('what is kept of an import', () => {
  const NOT_IN_THE_BANNER = [
    'a preview worked out again',
    'a sheet that is not read, on the page and in a form',
    'a sheet with nothing in it',
    'a category that is not changed',
    'an import whose answer broke on the way',
    'an import that set the budgets of 1',
    'an import that set the budgets of 3',
    // The browser's own words, which no language of the app has.
    'an import that fails once another profile is open, and its own is gone',
  ]
  const failures: (readonly [string, () => Promise<unknown>])[] = [
    ...CASES.filter(([name]) => !NOT_IN_THE_BANNER.includes(name)).map(
      ([name, act]) => [name, act] as const
    ),
    ...(
      [
        ['a sheet that is not read', 'breaks'],
        ['a sheet the server refuses without a word', 500],
      ] as const
    ).map(
      ([name, answer]) =>
        [
          name,
          async () => {
            const flow = await open({ 'POST /api/import/googlesheet': answer })
            flow.setSheetUrl(LINK)
            await flow.fetchGoogleSheet()
          },
        ] as const
    ),
  ]
  it.each(failures)('follows the language, when it is what went wrong: %s', async (_, act) => {
    await act()
    const before = opened.failure()!()
    await openLanguage('en-XA')
    expect(opened.failure()!()).not.toBe(before)
  })

  it('follows the language, when it is what went wrong with the rules', async () => {
    const flow = await open({ 'GET /api/import-rules': 'lost' })
    await flow.saveBankRules()
    const before = flow.rulesSyncError()
    expect(before).toBeTruthy()
    await openLanguage('en-XA')
    expect(flow.rulesSyncError()).not.toBe(before)
  })

  it('follows the language, when it is what its card says', async () => {
    let summary: ImportSummary | undefined
    const flow = await previewed({}, (made) => {
      summary = made
    })
    serverNowSays({
      [REAL]: {
        ...{ ...IMPORTED, unnamed_loan_rows: 2, to_check: 0, linked_indices: [0] },
        issues: [
          { kind: 'mirrored_move', rows: [0], names: ['BANK-A', 'BANK-B'], pairs: [[0, 1]] },
        ],
      },
    })
    await flow.handleImport('selected')
    const said = () => [summary!.text, summary!.mirrored, summary!.unnamedLoanMessage]
    const before = said()
    expect(before.every(Boolean)).toBe(true)
    await openLanguage('en-XA')
    for (const [at, text] of said().entries()) expect(text).not.toBe(before[at])
  })

  const KEPT: [name: string, start: () => Promise<ImportFlow>, source: string][] = [
    ['rows pasted', () => previewed({}), 'Pasted CSV'],
    [
      'a sheet',
      async () => {
        const [headers, ...rows] = PASTED.split('\n').map((line) => line.split(','))
        const sheet = { headers, rows, sheetNames: ['TAB-A'], selectedSheet: 'TAB-A' }
        const flow = await open(
          { [DRY]: IMPORTED, 'POST /api/import/googlesheet': sheet },
          { initialTab: 'google-sheets' }
        )
        flow.setSheetUrl(LINK)
        await flow.fetchGoogleSheet()
        return flow
      },
      'Google Sheet (TAB-A)',
    ],
    [
      'two statements',
      async () => {
        const flow = await statement({ [DRY]: IMPORTED })
        await flow.addBankFiles([file('FILE-B.csv', STATEMENT)])
        flow.updateBankFile(1, { targetAccount: 'BANK-A' })
        await flow.processBankFiles()
        return flow
      },
      '2 statements',
    ],
  ]
  it.each(KEPT)('is in English, when it is its name in the history: %s', async (_, start, name) => {
    await openLanguage('en-XA')
    const flow = await start()
    serverNowSays({ [REAL]: IMPORTED })
    await flow.handleImport('selected')
    expect(sentTo('POST /api/import-logs')).toMatchObject([{ source: name }])
  })
})

describe('a field of the Import page, when an error nobody foresaw ends its reading', () => {
  const broken = () => Promise.reject(new TypeError('Unforeseen'))
  const breaks = () => {
    throw new TypeError('Unforeseen')
  }
  it.each([
    [
      'the file',
      async () => {
        const form = createUploadForm({ clearUpload: () => {}, uploadFile: broken } as never)
        form.pick(file('FILE-A.csv', 'one,two\n1,2'))
        await settle()
        return form.notice() ?? form.error('file')
      },
      "Couldn't read that file. Try again, or upload it as a CSV file.",
    ],
    [
      'the pasted rows',
      async () => {
        const form = createPasteForm({ pastedText: () => PASTED, parsePastedData: breaks } as never)
        await form.submit()
        return form.notice() ?? form.error('text')
      },
      "Couldn't read the pasted rows. Try again.",
    ],
    [
      'the link',
      async () => {
        const form = createSheetLinkForm({
          ...{ sheetUrl: () => LINK, fetchGoogleSheet: broken },
        } as never)
        await form.submit()
        return form.notice() ?? form.error('url')
      },
      SHEET,
    ],
  ] as const)('%s', async (_, act, says) => {
    expect(await createRoot(act)).toBe(says)
  })
})

describe('the summary of a statement', () => {
  it('says that nothing is new when each row joins a payment', () => {
    const { line } = bankSummary({
      ...{ files: [{ bankId: 'n26' }], rows: [[]], selected: new Set([0]), newRows: [] },
      ...{ alreadyHere: [], invalid: 0, newCategories: [], joins: { joining: ['A'], asking: 0 } },
    } as never)
    expect(line).toBe('N26 file recognised: nothing new to import.')
  })

  const summary = async (names: string[], more: Partial<ImportFlow> = {}) => {
    const flow = await statement({ [DRY]: { ...IMPORTED, imported_indices: [0] } })
    if (names.length > 1)
      await flow.addBankFiles(names.slice(1).map((name) => file(name, STATEMENT)))
    const shown = { ...flow, ...more }
    const nothing = () => {}
    await draw(() => (
      <BankImportSummary
        flow={shown}
        imported={() => false}
        onOtherAccount={nothing}
        onCheckColumns={nothing}
        onCancel={nothing}
      />
    ))
  }

  it('is headed with the file, and offers the account that has its rows', async () => {
    await summary(['FILE-A.csv'], {
      otherAccount: () => ({ name: 'BANK-C', rows: 3, files: ['FILE-A.csv'] }) as never,
    })
    expect(words()).toEqual([
      'What the import brings in',
      'FILE-A.csv',
      'N26 file recognised, but none of its rows can be imported as they are.',
      '3 entries are in BANK-C already, with the same dates and amounts. Does this statement belong there?',
      'Switch to BANK-C',
      'Check the columns to see why.',
      'Counting new rows',
      'Check the columns',
      'Cancel',
    ])
  })

  it('is headed with how many there are', async () => {
    await summary(['FILE-A.csv', 'FILE-B.csv'])
    expect(words()[1]).toBe('2 statements')
  })
})
