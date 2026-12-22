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
const STATEMENT = [
  N26_HEADER,
  ...BOOKINGS.map(
    ([day, partner, amount]) =>
      `${day},${day},"${partner}",,Presentment,,"Main Account",-${amount},,,`
  ),
].join('\n')

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([import('../Import'), import('../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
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
  for (const [date, description, amount] of BOOKINGS.slice(0, 3)) {
    await db.add('transactions', {
      profile_id: 1,
      account_id: 5,
      type: 'expense',
      description,
      amount,
      amount_local: amount,
      exchange_rate: 1,
      currency: 'EUR',
      date,
      category_id: null,
      means_of_payment: 'Everyday',
      import_id: null,
    } as never)
  }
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
})

const byTestId = (id: string): HTMLElement | null =>
  host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const picker = () => byTestId('bank-target-account') as HTMLSelectElement | null
const textOf = (id: string) =>
  [...host.querySelectorAll<HTMLElement>(`[data-test-id="${id}"]`)].map((el) =>
    el.textContent?.replace(/\u00a0/g, ' ').trim()
  )

/** The page with the statement read into the Holiday pot, once the import has counted its rows. */
async function openInTheWrongAccount(): Promise<void> {
  handFileToImport(new File([STATEMENT], 'june.csv', { type: 'text/csv' }), 'bank-imports')
  setPage('import')
  const { default: Import } = await import('../Import')
  dispose = render(() => <Import />, host)
  await vi.waitFor(() => {
    expect([...(picker()?.options ?? [])].map((o) => o.value)).toContain('Holiday pot')
  })
  picker()!.value = 'Holiday pot'
  picker()!.dispatchEvent(new Event('change', { bubbles: true }))
  byTestId('bank-process-btn')!.click()
  await counted('Import 1 new row')
}

const counted = (label: string) =>
  vi.waitFor(() => {
    expect(textOf('import-summary-import')).toEqual([label])
    expect((byTestId('import-summary-import') as HTMLButtonElement).disabled).toBe(false)
  })

it('names the account that has its rows, and one press reads it into that account', async () => {
  await openInTheWrongAccount()
  expect(textOf('import-summary-line')).toEqual(['N26 file recognised: 1 entry, 20 Jun.'])
  expect(byTestId('import-summary-other-account')!.querySelector('p')!.textContent).toBe(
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
  expect(byTestId('import-summary-other-account')).toBeNull()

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
    '3 of the 4 rows for Holiday pot are in Everyday already, with the same dates and amounts. If the statement belongs to Everyday, import it there instead.'
  )
}, 20_000)
