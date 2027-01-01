/**
 * A bank statement put into the wrong account, on the Import page: the summary names the account
 * that has its rows already and reads the statement again into it with one press
 * (shared/otherAccount.ts). It also says, before the import, how many rows will wait at a balance
 * check, which the count of new rows leaves out. Run against the real local-first router on
 * fake-indexeddb. Every line, name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { getDB } from '../../core/storage/idb'
import { handFileToImport, takeHandedImportFile } from '../import/importHandoff'

const N26_HEADER =
  '"Booking Date","Value Date","Partner Name","Partner Iban",Type,"Payment Reference","Account Name","Amount (EUR)","Original Amount","Original Currency","Exchange Rate"'
const BOOKINGS = [
  ['2026-06-03', 'Quimby Bakery', 4.85],
  ['2026-06-05', 'Zorblatt Trams', 1.5],
  ['2026-06-08', 'Fennwick Books', 21.4],
  ['2026-06-20', 'Quimby Bakery', 5.1],
] as const
type Booking = readonly [day: string, partner: string, amount: number]
const statementOf = (bookings: readonly Booking[]) =>
  [
    N26_HEADER,
    ...bookings.map(
      ([day, partner, amount]) =>
        `${day},${day},"${partner}",,Presentment,,"Main Account",-${amount},,,`
    ),
  ].join('\n')
const STATEMENT = statementOf(BOOKINGS)
/** The Holiday pot's own June: longer than Everyday's, and after its check. */
const HOLIDAY_BOOKINGS: readonly Booking[] = Array.from({ length: 10 }, (_, i) => [
  `2026-06-${15 + i}`,
  `Quimby Hostel ${i + 1}`,
  30 + i,
])

/** Puts these bookings into the account, as transactions the app has already. */
async function has(id: number, account: string, bookings: readonly Booking[]): Promise<void> {
  const db = await getDB()
  for (const [date, description, amount] of bookings) {
    await db.add('transactions', {
      profile_id: 1,
      account_id: id,
      type: 'expense',
      description,
      amount,
      amount_local: amount,
      exchange_rate: 1,
      currency: 'EUR',
      date,
      category_id: null,
      means_of_payment: account,
      import_id: null,
    } as never)
  }
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([import('../Import'), import('../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  // In the statement's own year: a date of any other names its year.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 5, 25, 12) })
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Personal', created_at: '2026-01-01T00:00:00.000Z' })
  setProfiles([{ id: 1, name: 'Personal' }] as never)
  setCurrentProfile({ id: 1, name: 'Personal' } as never)
  for (const [id, name] of [
    [5, 'Everyday'],
    [6, 'Holiday pot'],
  ] as const) {
    await db.add('accounts', {
      id,
      name,
      type: 'giro',
      balance: 100,
      starting_balance: 100,
      starting_date: '2026-01-01',
      currency: 'EUR',
      drift_check: 1,
      drift_tolerance: null,
      profile_id: 1,
    } as never)
  }
  // The Holiday pot was checked on 12 June: rows dated up to it wait for the person.
  for (const [as_of_date, source] of [
    ['2026-01-01', 'migrated'],
    ['2026-06-12', 'you'],
  ] as const) {
    await db.add('account_anchors', {
      account_id: 6,
      profile_id: 1,
      as_of_date,
      balance: 100,
      currency: 'EUR',
      source,
      holds: null,
      note: '',
      drift_at_save: source === 'you' ? 0 : null,
      accepted_at: null,
      created_at: '2026-06-12T08:00:00.000Z',
      updated_at: '2026-06-12T08:00:00.000Z',
    } as never)
  }
  // Everyday has the statement's first three bookings.
  await has(5, 'Everyday', BOOKINGS.slice(0, 3))
  takeHandedImportFile()
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  takeHandedImportFile()
  setCurrentProfile(null)
  setPage('dashboard')
  vi.useRealTimers()
})

const byTestId = (id: string): HTMLElement | null =>
  host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const pickers = () => [
  ...host.querySelectorAll<HTMLSelectElement>('[data-test-id="bank-target-account"]'),
]
const textOf = (id: string) =>
  [...host.querySelectorAll<HTMLElement>(`[data-test-id="${id}"]`)].map((el) =>
    el.textContent?.replace(/\u00a0/g, ' ').trim()
  )

/** The page with each statement read into the account named beside it. */
async function readInto(...statements: [name: string, text: string, account: string][]) {
  const files = statements.map(([name, text]) => new File([text], name, { type: 'text/csv' }))
  handFileToImport(files[0], 'bank-imports')
  setPage('import')
  const { default: Import } = await import('../Import')
  dispose = render(() => <Import />, host)
  await vi.waitFor(() => {
    expect(pickers()).toHaveLength(1)
  })
  if (files.length > 1) {
    const input = byTestId('bank-file-input') as HTMLInputElement
    Object.defineProperty(input, 'files', { value: files.slice(1), configurable: true })
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }
  await vi.waitFor(() => {
    expect(pickers()).toHaveLength(files.length)
    for (const picker of pickers()) {
      expect([...picker.options].map((o) => o.value)).toContain('Holiday pot')
    }
  })
  for (const [index, [, , account]] of statements.entries()) {
    pickers()[index].value = account
    pickers()[index].dispatchEvent(new Event('change', { bubbles: true }))
  }
  byTestId('bank-process-btn')!.click()
}

/** The statement read into the Holiday pot, once the import has counted its rows. */
async function openInTheWrongAccount(): Promise<void> {
  await readInto(['june.csv', STATEMENT, 'Holiday pot'])
  await counted('Import 1 new row')
}

const question = () =>
  byTestId('import-summary-other-account')?.querySelector('p')?.textContent ?? null

const counted = (label: string) =>
  vi.waitFor(() => {
    expect(textOf('import-summary-import')).toEqual([label])
    expect((byTestId('import-summary-import') as HTMLButtonElement).disabled).toBe(false)
  })

it('names the account that has its rows, and one press reads it into that account', async () => {
  await openInTheWrongAccount()
  expect(textOf('import-summary-line')).toEqual(['N26 file recognised: 1 entry, 20 Jun.'])
  expect(question()).toBe(
    '3 entries are in Everyday already, with the same dates and amounts. Does this statement belong there?'
  )
  expect(textOf('import-summary-switch-account')).toEqual(['Switch to Everyday'])
  expect(textOf('import-summary-note')).toEqual([
    'Goes into Holiday pot.',
    '3 entries will wait at your 12 Jun 2026 check on Holiday pot, for you to import or skip.',
  ])

  byTestId('import-summary-switch-account')!.click()
  await vi.waitFor(() => {
    expect(textOf('import-summary-note')).toEqual([
      'Goes into Everyday.',
      '3 entries in it are here already and stay as they are.',
    ])
  })
  await counted('Import 1 new row')
  expect(question()).toBeNull()

  byTestId('import-summary-import')!.click()
  await vi.waitFor(() => {
    expect(textOf('import-result')[0]).toContain('Imported 1 transaction')
  })
  const rows = await (await getDB()).getAll('transactions')
  expect(rows).toHaveLength(4)
  expect(rows.every((row) => row.account_id === 5)).toBe(true)
}, 20_000)

it('says both in the preview behind the columns too', async () => {
  await openInTheWrongAccount()
  byTestId('import-summary-columns')!.click()
  await vi.waitFor(() => {
    expect(byTestId('import-continue-preview')).not.toBeNull()
  })
  byTestId('import-continue-preview')!.click()
  await vi.waitFor(() => {
    expect(textOf('import-will-wait')).toEqual([
      '3 rows will wait at your 12 Jun 2026 check on Holiday pot, for you to import or skip.',
    ])
  })
  expect(textOf('import-issue-notes')[0]).toContain(
    '3 of the 4 rows in a statement for Holiday pot are in Everyday already, with the same dates and amounts. If it belongs to Everyday, import it there instead.'
  )
}, 20_000)

it('asks about each of two statements that were swapped, the short one beside the long one too', async () => {
  await has(6, 'Holiday pot', HOLIDAY_BOOKINGS.slice(0, 9))
  await readInto(
    ['holiday.csv', statementOf(HOLIDAY_BOOKINGS), 'Everyday'],
    ['everyday.csv', STATEMENT, 'Holiday pot']
  )
  await vi.waitFor(() => {
    expect(question()).toBe(
      '9 entries are in Holiday pot already, with the same dates and amounts. Does holiday.csv belong there?'
    )
  })
  byTestId('import-summary-switch-account')!.click()
  // Both are read into the Holiday pot now, and Everyday has 3 of their 14 rows.
  await vi.waitFor(() => {
    expect(question()).toBe(
      '3 entries are in Everyday already, with the same dates and amounts. Does everyday.csv belong there?'
    )
  })
  byTestId('import-summary-switch-account')!.click()
  await vi.waitFor(() => {
    expect(question()).toBeNull()
  })
  await counted('Import 2 new rows')
  byTestId('import-summary-import')!.click()
  await vi.waitFor(() => {
    expect(textOf('import-result')[0]).toContain('Imported 2 transactions')
  })
  const rows = await (await getDB()).getAll('transactions')
  const perAccount = (id: number) => rows.filter((row) => row.account_id === id).length
  expect([perAccount(5), perAccount(6)]).toEqual([4, 10])
}, 30_000)

// Finding 10: a home (property) is not offered in the statement picker, so creating a new account
// with its name must still be refused before anything is stored (otherwise the import routes rows
// into the home and alters its worth).
it('refuses a new account on a statement row with the name of a home before storing anything', async () => {
  const db = await getDB()
  await db.add('accounts', {
    id: 7,
    name: 'Example Flat',
    type: 'property',
    balance: 230000,
    starting_balance: 230000,
    starting_date: '2026-01-01',
    currency: 'EUR',
    in_net_worth: 1,
    profile_id: 1,
  } as never)

  const file = new File([STATEMENT], 'june.csv', { type: 'text/csv' })
  handFileToImport(file, 'bank-imports')
  setPage('import')
  const { default: Import } = await import('../Import')
  dispose = render(() => <Import />, host)
  await vi.waitFor(() => {
    expect(pickers()).toHaveLength(1)
    expect([...pickers()[0].options].map((o) => o.value)).toContain('Holiday pot')
  })
  // The home is not offered as a statement destination.
  expect([...pickers()[0].options].map((o) => o.value)).not.toContain('Example Flat')

  // Open "New account…" and try to create one with the home's name (case-insensitive, with spaces).
  pickers()[0].value = '__create-account__'
  pickers()[0].dispatchEvent(new Event('change', { bubbles: true }))
  const nameInput = byTestId('account-select-name') as HTMLInputElement
  nameInput.focus()
  nameInput.value = ' example flat '
  nameInput.dispatchEvent(new Event('input', { bubbles: true }))
  byTestId('account-select-submit')!.click()
  await new Promise((resolve) => setTimeout(resolve, 50))

  expect(nameInput.getAttribute('aria-invalid')).toBe('true')
  const err = byTestId('account-select-name-error')
  expect(err?.textContent).toBe('An account with this name already exists. Choose another name.')
  expect(nameInput.getAttribute('aria-describedby')).toBe(err?.id)
  expect(document.activeElement).toBe(nameInput)

  const stored = (await db.getAll('accounts')) as Array<{
    id: number
    name: string
    balance: number
  }>
  expect(stored).toHaveLength(3)
  expect(stored.find((a) => a.id === 7)?.balance).toBe(230000)
}, 20_000)

// Enter on a statement's Remove takes that statement away, and the keyboard stays in the list:
// on the next statement, where a second Enter takes nothing away and no bank list opens under a
// finger, and on the file picker once the last one is gone. It fell to the page's body.
it('keeps the keyboard in the list after Remove, never on another Remove', async () => {
  const first = new File([STATEMENT], 'first.csv', { type: 'text/csv' })
  const second = new File([statementOf(HOLIDAY_BOOKINGS)], 'second.csv', { type: 'text/csv' })
  handFileToImport(first, 'bank-imports')
  setPage('import')
  const { default: Import } = await import('../Import')
  dispose = render(() => <Import />, host)
  await vi.waitFor(() => {
    expect(pickers()).toHaveLength(1)
  })
  const input = byTestId('bank-file-input') as HTMLInputElement
  Object.defineProperty(input, 'files', { value: [second], configurable: true })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  const rows = () => [...host.querySelectorAll<HTMLElement>('[data-test-id="bank-file-row"]')]
  await vi.waitFor(() => {
    expect(rows()).toHaveLength(2)
  })
  const removeOf = (row: HTMLElement) =>
    [...row.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Remove')!

  const firstRemove = removeOf(rows()[0])
  firstRemove.focus()
  firstRemove.click()
  expect(rows().map((row) => row.textContent?.includes('second.csv'))).toEqual([true])
  expect(document.activeElement).toBe(rows()[0])
  expect(rows()[0].getAttribute('aria-label')).toBe('second.csv')

  const lastRemove = removeOf(rows()[0])
  lastRemove.focus()
  lastRemove.click()
  expect(rows()).toHaveLength(0)
  expect(document.activeElement).toBe(byTestId('bank-file-input'))
}, 20_000)
