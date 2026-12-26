/**
 * The Transactions entry form (the shipped page's detail drawer, TransactionDetailDrawer), run
 * against the real local-first router on fake-indexeddb.
 *
 * The form people use most. These drive it as a person does, through the page, and read what the
 * router stored: the router runs the same rules as the Worker (shared/transactionSchema.ts), so
 * what it stores is what a save means in either mode.
 *
 * It answered a bad entry with a warning toast ("Please enter a positive amount") and a refused
 * save with an error toast in the server's words, with nothing in the form marked. Now each
 * problem is said under its question, focus goes to the first, and nothing is sent until they are
 * fixed. A refusal the form could not see coming (a category deleted in another tab) lands under
 * its question the same way. A Cash account that could not be created says so under the account,
 * where its button is.
 *
 * It is a form on a line (components/lineForm): what an entry can go without waits under the line, and
 * the choices of a question open under it.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FORGIVE_MESSAGES } from '../../../../shared/peopleForgive'
import { TAG_MESSAGES } from '../../../../shared/tagSchema'
import { TRANSACTION_MESSAGES as M } from '../../../../shared/transactionSchema'
import {
  choicesOf,
  give,
  openedOf,
  saidOf,
  shownOf,
  type,
  valueOf,
} from '../../components/lineForm/testing'
import { api } from '../../core/api'
import { ApiError, WriteUnconfirmedError } from '../../core/apiError'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import * as confirmStore from '../../core/confirmStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setOrbitAddFailed } from '../../core/orbitAdd'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import { TRANSACTION_FORM as F } from '../transactionForm.messages'

const EVERYDAY = 1
const SAVINGS = 2
const GROCERIES = 11
const SALARY = 12
const PLAIN = 41 // an expense with its notes, beneficiary and payor filled in
const FX = 42 // 100 USD, 92 in the base currency, at 0.92
const CENTS = 43 // an amount with three decimals, from an import
const TRIP = 61 // a tag

type Row = Record<string, unknown>

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  // Paid here, not inside the first test's waitFor: the page and the router `apiFetch` loads on the
  // first request are heavy imports, and a loaded machine made them outlast a timeout.
  await Promise.all([
    import('../transactionsRedesign/TransactionsRedesign'),
    import('../../core/storage/localApiRouter'),
  ])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  const account = (id: number, name: string, balance: number) =>
    db.add('accounts', {
      id,
      profile_id: 1,
      name,
      type: 'giro',
      bank_name: '',
      currency: 'EUR',
      balance,
      starting_balance: balance,
      starting_date: null,
      notes: '',
    } as never)
  await account(EVERYDAY, 'Everyday', 1000)
  await account(SAVINGS, 'Savings', 500)
  const category = (id: number, name: string, type: string) =>
    db.add('categories', {
      id,
      profile_id: 1,
      name,
      type,
      color: '#59d2a2',
      icon: 'tag',
      parent_id: null,
      tax_deductible: false,
      created_at: '2026-01-01T00:00:00.000Z',
    } as never)
  await category(GROCERIES, 'Groceries', 'expense')
  await category(SALARY, 'Salary', 'income')
  const row = (values: Row) =>
    db.add('transactions', {
      profile_id: 1,
      type: 'expense',
      amount: 10,
      amount_local: 10,
      currency: 'EUR',
      exchange_rate: 1,
      date: '2026-10-01',
      category_id: GROCERIES,
      account_id: EVERYDAY,
      transfer_account_id: null,
      notes: '',
      beneficiary: '',
      payor: '',
      means_of_payment: '',
      created_at: '2026-10-01T09:00:00.000Z',
      updated_at: '2026-10-01T09:00:00.000Z',
      ...values,
    } as never)
  await row({
    id: PLAIN,
    description: 'Weekly groceries',
    amount: 82.4,
    amount_local: 82.4,
    notes: 'From the market',
    beneficiary: 'Market',
    payor: 'Me',
  })
  await row({
    id: FX,
    description: 'Hotel',
    amount: 100,
    amount_local: 92,
    currency: 'USD',
    exchange_rate: 0.92,
  })
  await row({ id: CENTS, description: 'Imported fuel', amount: 12.345, amount_local: 12.345 })
  await db.add('tags', { id: TRIP, profile_id: 1, name: 'Trip', color: '#f97316' } as never)
  for (const toast of toasts()) removeToast(toast.id)

  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }))
  setOrbitAddFailed(true)
  setPage('transactions')
  setPeriod({ mode: 'range', year: 2026, preset: 'all' })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  setOrbitAddFailed(false)
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function mountPage(): Promise<void> {
  const { default: TransactionsRedesign } =
    await import('../transactionsRedesign/TransactionsRedesign')
  dispose = render(() => <TransactionsRedesign />, host)
  await vi.waitFor(() => {
    expect(host.querySelectorAll('[data-test-id="transactions-row"]').length).toBeGreaterThan(0)
  })
}

/** The element with this test id: the form's controls keep theirs, whatever labels them. */
function byTestId(id: string): HTMLInputElement {
  const el = host.querySelector<HTMLInputElement>(`[data-test-id="${id}"]`)
  if (!el) throw new Error(`no [data-test-id="${id}"] on the page`)
  return el
}

/** Opens the edit form of the row with this description: a press on its description opens it. */
async function editRow(description: string): Promise<void> {
  const row = Array.from(
    host.querySelectorAll<HTMLElement>('[data-test-id="transactions-row"]')
  ).find((r) => r.textContent?.includes(description))
  if (!row) throw new Error(`no row "${description}"`)
  row
    .querySelector<HTMLButtonElement>('[data-test-id="transactions-cell-description"] button')!
    .click()
  await vi.waitFor(() => {
    expect(byTestId('tx-description').value).toBe(description)
  })
}

function save(): void {
  byTestId('tx-save-btn').click()
}

async function stored(id: number): Promise<Row> {
  return (await (await getDB()).get('transactions', id)) as Row
}

describe('an edit', () => {
  it('opens with the row’s own exchange rate, so a new amount keeps the rate', async () => {
    await mountPage()
    await editRow('Hotel')

    expect(byTestId('tx-exchange-rate').value).toBe('0.92')

    type(byTestId('tx-amount'), '110')
    save()

    // The local amount moves with the amount at the row's rate: 110 x 0.92.
    await vi.waitFor(async () => {
      expect(await stored(FX)).toMatchObject({
        amount: 110,
        exchange_rate: 0.92,
        amount_local: 101.2,
      })
    })
  })

  it.each([
    ['Weekly groceries', 'EUR'],
    ['Hotel', 'USD'],
  ])("shows the entry's own currency: %s in %s", async (description, currency) => {
    await mountPage()
    await editRow(description)
    // In the person's own currency it is not worth a line: it waits under them.
    if (currency === 'EUR') byTestId('line-add-currency').click()
    expect(valueOf(byTestId('tx-currency'))).toBe(currency)
  })

  // The balance moves by the amount in one's own currency (amount_local).
  it('put into one’s own currency counts as its amount', async () => {
    await mountPage()
    await editRow('Hotel')
    give(byTestId('tx-currency'), 'EUR')
    save()
    await vi.waitFor(async () => {
      expect(await stored(FX)).toMatchObject({
        currency: 'EUR',
        amount: 100,
        exchange_rate: 1,
        amount_local: 100,
      })
    })
  })

  it('put into another currency counts as its amount at the rate, once there is one', async () => {
    await mountPage()
    await editRow('Weekly groceries')
    byTestId('line-add-currency').click()
    give(byTestId('tx-currency'), 'USD')
    expect(saidOf(byTestId('tx-amount-local'))).toBe('Counts as €82.40 until you enter it.')
    type(byTestId('tx-exchange-rate'), '0.92')
    expect(saidOf(byTestId('tx-amount-local'))).toBe('Comes to €75.81 at this rate.')
    save()
    await vi.waitFor(async () => {
      expect(await stored(PLAIN)).toMatchObject({
        currency: 'USD',
        amount: 82.4,
        exchange_rate: 0.92,
        amount_local: 75.81,
      })
    })
  })

  it('at another rate counts as its amount at that, and by what is typed before any rate', async () => {
    await mountPage()
    await editRow('Hotel')
    expect(saidOf(byTestId('tx-amount-local'))).toBe('Saved as €92.00.')
    type(byTestId('tx-exchange-rate'), '0.9')
    expect(saidOf(byTestId('tx-amount-local'))).toBe('Comes to €90.00 at this rate.')
    // Another currency has another rate, and the entry's own comes back with it.
    give(byTestId('tx-currency'), 'GBP')
    expect(byTestId('tx-exchange-rate').value).toBe('')
    give(byTestId('tx-currency'), 'USD')
    expect(byTestId('tx-exchange-rate').value).toBe('0.92')
    type(byTestId('tx-exchange-rate'), '0.9')
    type(byTestId('tx-amount-local'), '91.15')
    save()
    await vi.waitFor(async () => {
      expect(await stored(FX)).toMatchObject({ exchange_rate: 0.9, amount_local: 91.15 })
    })
  })

  /** Waits until the hotel is saved so, and says what its balance moves by. */
  const hotel = async (saved: Row): Promise<void> => {
    save()
    await vi.waitFor(async () => {
      expect(await stored(FX)).toMatchObject(saved)
    })
  }

  // The rate it has is the old currency's: kept, the pounds counted as so many dollars.
  it.each([
    ['100', '€100.00', 100],
    ['200', '€200.00', 200],
  ])(
    'put into a third currency with no rate counts as its amount, as it says: %s',
    async (amount, says, counts) => {
      await mountPage()
      await editRow('Hotel')
      give(byTestId('tx-currency'), 'GBP')
      if (amount !== '100') type(byTestId('tx-amount'), amount)
      expect(saidOf(byTestId('tx-amount-local'))).toBe(`Counts as ${says} until you enter it.`)
      await hotel({ currency: 'GBP', amount: counts, exchange_rate: 1, amount_local: counts })
    }
  )

  it('whose rate is cleared keeps the sum it was saved with', async () => {
    await mountPage()
    await editRow('Hotel')
    type(byTestId('tx-exchange-rate'), '')
    expect(saidOf(byTestId('tx-amount-local'))).toBe('Saved as €92.00.')
    type(byTestId('tx-description'), 'Hotel, two nights')
    await hotel({ description: 'Hotel, two nights', exchange_rate: 0.92, amount_local: 92 })
  })

  // The sum it has already is no change to it, and both runtimes worked it out anew for the amount.
  it('of another amount keeps the sum it had, when that is what is typed', async () => {
    await mountPage()
    await editRow('Hotel')
    type(byTestId('tx-amount'), '105')
    type(byTestId('tx-amount-local'), '92')
    expect(saidOf(byTestId('tx-amount-local'))).toBe('')
    await hotel({ amount: 105, exchange_rate: 0.92, amount_local: 92 })
  })

  it.each([
    [
      'what it came to',
      async () => {
        type(byTestId('tx-amount-local'), '82.40')
      },
    ],
    [
      'the rate that makes it so',
      async () => {
        type(byTestId('tx-exchange-rate'), '0.824')
        expect(saidOf(byTestId('tx-amount-local'))).toBe('Comes to €82.40 at this rate.')
      },
    ],
  ])('in euros put into dollars keeps the euros, by %s', async (_by, answer) => {
    await mountPage()
    await editRow('Weekly groceries')
    byTestId('line-add-currency').click()
    give(byTestId('tx-currency'), 'USD')
    type(byTestId('tx-amount'), '100')
    await answer()
    save()
    await vi.waitFor(async () => {
      expect(await stored(PLAIN)).toMatchObject({
        currency: 'USD',
        amount: 100,
        exchange_rate: 0.824,
        amount_local: 82.4,
      })
    })
  })

  it('in one’s own currency says no second sum, also where its rate is not 1', async () => {
    await (
      await getDB()
    ).put('transactions', { ...(await stored(FX)), currency: 'EUR', amount_local: 100 } as never)
    await mountPage()
    await editRow('Hotel')
    expect(byTestId('tx-exchange-rate').value).toBe('0.92')
    expect(saidOf(byTestId('tx-amount-local'))).toBe('')
  })

  it('of a row that names no currency leaves what it counts as', async () => {
    await (
      await getDB()
    ).put('transactions', { ...(await stored(FX)), currency: null, exchange_rate: 1 } as never)
    await mountPage()
    await editRow('Hotel')
    type(byTestId('tx-description'), 'Hotel, two nights')
    await hotel({ description: 'Hotel, two nights', amount: 100, amount_local: 92 })
  })

  it('put into a third currency with what it came to has the rate that makes it so', async () => {
    await mountPage()
    await editRow('Hotel')
    give(byTestId('tx-currency'), 'GBP')
    type(byTestId('tx-amount-local'), '117.50')
    await hotel({ currency: 'GBP', amount: 100, exchange_rate: 1.175, amount_local: 117.5 })
  })

  it('of another amount says what that comes to, before it is saved so', async () => {
    await mountPage()
    await editRow('Hotel')
    expect(saidOf(byTestId('tx-amount-local'))).toBe('Saved as €92.00.')
    type(byTestId('tx-amount'), '200')
    expect(saidOf(byTestId('tx-amount-local'))).toBe('Comes to €184.00 at this rate.')
    // On the way to 0.95 it is no rate yet.
    type(byTestId('tx-exchange-rate'), '0')
    expect(saidOf(byTestId('tx-amount-local'))).toBe('Counts as €200.00 until you enter it.')
    type(byTestId('tx-exchange-rate'), '0.92')
    await hotel({ amount: 200, exchange_rate: 0.92, amount_local: 184 })
  })

  it('keeps its rate when its own currency is chosen again, and no sum typed for another', async () => {
    await mountPage()
    await editRow('Hotel')
    type(byTestId('tx-exchange-rate'), '0.9')
    give(byTestId('tx-currency'), 'USD')
    expect(byTestId('tx-exchange-rate').value).toBe('0.9')
    type(byTestId('tx-amount-local'), '91.15')
    give(byTestId('tx-currency'), 'EUR')
    await hotel({ currency: 'EUR', amount: 100, exchange_rate: 1, amount_local: 100 })
  })

  it('says under the type why it cannot be another', async () => {
    await (
      await getDB()
    ).put('transactions', {
      ...(await stored(PLAIN)),
      description: 'Sample forgiven',
      category_id: null,
      account_id: null,
      forgives_person_id: 71,
    } as never)
    await mountPage()
    await editRow('Sample forgiven')
    const type = byTestId('tx-type-selector')
    give(type, 'income')
    save()
    await vi.waitFor(() => {
      expect(saidOf(type)).toBe(FORGIVE_MESSAGES.rowForgives)
    })
    // On the one that is chosen, where the arrows lead on from.
    expect(document.activeElement?.textContent).toBe('Income')
    // Nothing is asked for that such an entry has no question for: the account of a transfer.
    give(type, 'transfer')
    save()
    await flush()
    expect(saidOf(type)).toBe(FORGIVE_MESSAGES.rowForgives)
    expect(byTestId('tx-modal').textContent).not.toContain('Choose the account')
    give(type, 'expense')
    expect(saidOf(type)).toBe('')
    expect(await stored(PLAIN)).toMatchObject({ type: 'expense' })
  })

  it('saves a note, a beneficiary and a payor the person cleared', async () => {
    await mountPage()
    await editRow('Weekly groceries')

    type(byTestId('tx-notes'), '')
    type(byTestId('tx-beneficiary'), '')
    type(byTestId('tx-payor'), '')
    save()

    await vi.waitFor(async () => {
      expect(await stored(PLAIN)).toMatchObject({ notes: '', beneficiary: '', payor: '' })
    })
    expect(await stored(PLAIN)).toMatchObject({ description: 'Weekly groceries', amount: 82.4 })
  })
})

async function openAddForm(): Promise<void> {
  byTestId('add-transaction-btn').click()
  await vi.waitFor(() => {
    expect(modalOpen()).toBe(true)
  })
}

/** The account a new entry starts with, once the accounts are read. */
async function openAddFormWithAccount(): Promise<void> {
  await openAddForm()
  await vi.waitFor(() => {
    expect(valueOf(byTestId('tx-account'))).toBe(String(EVERYDAY))
  })
}

/** The drawer is on the page only while it is open. */
const modalOpen = () => host.querySelector('[data-test-id="tx-modal"]') !== null

const flush = () => new Promise((resolve) => setTimeout(resolve, 50))

async function count(): Promise<number> {
  return (await (await getDB()).getAll('transactions')).length
}

async function storedBy(description: string): Promise<Row | undefined> {
  const rows = (await (await getDB()).getAll('transactions')) as Row[]
  return rows.find((r) => r.description === description)
}

const failureToasts = () =>
  toasts()
    .filter((t) => t.type === 'error' || t.type === 'warning')
    .map((t) => t.message)
const successToasts = () =>
  toasts()
    .filter((t) => t.type === 'success')
    .map((t) => t.message)

/** Fills in a whole expense the rules take. */
function fillExpense(description = 'Market run', amount = '23.50'): void {
  type(byTestId('tx-description'), description)
  type(byTestId('tx-amount'), amount)
  give(byTestId('tx-category'), String(GROCERIES))
  give(byTestId('tx-account'), String(EVERYDAY))
}

/**
 * With the categories unread, the form called every entry Uncategorized, and a lent one moved out
 * of its loan category: any save asked "Move out of loans?", and a yes cleared the person.
 */
describe('a copy of an entry in another currency', () => {
  const duplicate = async () => {
    await mountPage()
    await editRow('Hotel')
    byTestId('tx-drawer-more').click()
    byTestId('tx-duplicate-btn').click()
    await vi.waitFor(() => {
      expect(byTestId('tx-modal').textContent).toContain('Duplicate transaction')
    })
    type(byTestId('tx-description'), 'Hotel, again')
  }
  const copied = async (saved: Row) => {
    save()
    await vi.waitFor(async () => {
      expect(await storedBy('Hotel, again')).toMatchObject(saved)
    })
  }

  it('counts as much as the first, at its rate', async () => {
    await duplicate()
    expect(saidOf(byTestId('tx-amount-local'))).toBe('Comes to €92.00 at this rate.')
    await copied({ currency: 'USD', amount: 100, exchange_rate: 0.92, amount_local: 92 })
  })

  // Dollars changed to euros kept the sum in dollars once.
  it('in one’s own currency counts as its amount, whatever the first was saved as', async () => {
    await (
      await getDB()
    ).put('transactions', { ...(await stored(FX)), currency: 'EUR', exchange_rate: 1 } as never)
    await duplicate()
    save()
    await vi.waitFor(async () => {
      const row = await storedBy('Hotel, again')
      expect(row).toMatchObject({ currency: 'EUR', amount: 100 })
      expect(row!.amount_local ?? row!.amount).toBe(100)
    })
  })

  it('counts as what was typed for the first', async () => {
    await (
      await getDB()
    ).put('transactions', { ...(await stored(FX)), amount_local: 93.1 } as never)
    await duplicate()
    expect(byTestId('tx-amount-local').value).toBe('93.1')
    await copied({ amount: 100, exchange_rate: 0.92, amount_local: 93.1 })
  })
})

// The row has the first Save's sum by then, and the form goes by what it was opened with, or by nothing.
describe('a second Save, after an answer that never came', () => {
  const nextAnswerIsLost = (call: 'createTransaction' | 'updateTransaction') => {
    const real = api[call].bind(api) as (...sent: unknown[]) => Promise<never>
    vi.spyOn(api, call).mockImplementationOnce(async (...sent: unknown[]) => {
      await real(...sent)
      throw new WriteUnconfirmedError()
    })
  }
  const saveUnanswered = async (call: 'createTransaction' | 'updateTransaction') => {
    nextAnswerIsLost(call)
    save()
    await vi.waitFor(() => {
      expect(host.textContent).toContain("Token Circles hasn't confirmed this change.")
    })
  }
  const newHotel = async () => {
    await mountPage()
    await openAddFormWithAccount()
    fillExpense('Sample hotel', '100')
    byTestId('line-add-currency').click()
    give(byTestId('tx-currency'), 'USD')
    type(byTestId('tx-exchange-rate'), '0.92')
  }

  it('of a new entry put into one’s own currency counts it as its amount', async () => {
    await newHotel()
    const before = await count()
    await saveUnanswered('createTransaction')
    expect(await storedBy('Sample hotel')).toMatchObject({ currency: 'USD', amount_local: 92 })
    give(byTestId('tx-currency'), 'EUR')
    save()
    await vi.waitFor(async () => {
      expect(await storedBy('Sample hotel')).toMatchObject({
        currency: 'EUR',
        amount: 100,
        exchange_rate: 1,
        amount_local: 100,
      })
    })
    expect(await count()).toBe(before + 1)
  })

  it('of a new entry of another amount keeps the sum typed', async () => {
    await newHotel()
    type(byTestId('tx-amount-local'), '93.10')
    await saveUnanswered('createTransaction')
    type(byTestId('tx-amount'), '105')
    save()
    await vi.waitFor(async () => {
      expect(await storedBy('Sample hotel')).toMatchObject({
        amount: 105,
        exchange_rate: 0.92,
        amount_local: 93.1,
      })
    })
  })

  it('of a new entry whose rate is cleared counts it as its amount', async () => {
    await newHotel()
    await saveUnanswered('createTransaction')
    type(byTestId('tx-exchange-rate'), '')
    expect(saidOf(byTestId('tx-amount-local'))).toBe('Counts as €100.00 until you enter it.')
    save()
    await vi.waitFor(async () => {
      expect(await storedBy('Sample hotel')).toMatchObject({
        amount: 100,
        exchange_rate: 1,
        amount_local: 100,
      })
    })
  })

  it('of an edit put back into the currency it had counts it as before', async () => {
    await mountPage()
    await editRow('Weekly groceries')
    byTestId('line-add-currency').click()
    give(byTestId('tx-currency'), 'USD')
    type(byTestId('tx-exchange-rate'), '0.92')
    await saveUnanswered('updateTransaction')
    expect(await stored(PLAIN)).toMatchObject({ currency: 'USD', amount_local: 75.81 })
    give(byTestId('tx-currency'), 'EUR')
    save()
    await vi.waitFor(async () => {
      expect(await stored(PLAIN)).toMatchObject({
        currency: 'EUR',
        amount: 82.4,
        exchange_rate: 1,
        amount_local: 82.4,
      })
    })
  })

  it('names no sum of the entry opened after it', async () => {
    await mountPage()
    await editRow('Hotel')
    await saveUnanswered('updateTransaction')
    byTestId('tx-drawer-close').click()
    await editRow('Weekly groceries')
    const sent = vi.spyOn(api, 'updateTransaction')
    type(byTestId('tx-description'), 'Weekly groceries, late')
    save()
    await vi.waitFor(async () => {
      expect(await stored(PLAIN)).toMatchObject({ description: 'Weekly groceries, late' })
    })
    expect(sent.mock.calls.at(-1)![1]).toMatchObject({ amount_local: undefined })
  })

  it('of an edit whose rate is cleared counts it as it says, at the rate it had', async () => {
    await mountPage()
    await editRow('Hotel')
    type(byTestId('tx-exchange-rate'), '0.9')
    await saveUnanswered('updateTransaction')
    expect(await stored(FX)).toMatchObject({ exchange_rate: 0.9, amount_local: 90 })
    type(byTestId('tx-exchange-rate'), '')
    expect(saidOf(byTestId('tx-amount-local'))).toBe('Saved as €92.00.')
    save()
    await vi.waitFor(async () => {
      expect(await stored(FX)).toMatchObject({ exchange_rate: 0.92, amount_local: 92 })
    })
  })
})

describe('an edit whose categories did not load', () => {
  const LENDING = 13
  const LENT = 44
  const ANA = 71

  beforeEach(async () => {
    const db = await getDB()
    await db.add('categories', {
      id: LENDING,
      profile_id: 1,
      name: 'Lending',
      type: 'expense',
      color: '#0ea5e9',
      icon: 'tag',
      parent_id: null,
      tax_deductible: false,
      exclude_from_totals: true,
      holds_loans: true,
      created_at: '2026-01-01T00:00:00.000Z',
    } as never)
    await db.add('people', { id: ANA, profile_id: 1, name: 'Ana' } as never)
    const groceries = (await db.get('transactions', PLAIN)) as Row
    await db.add('transactions', {
      ...groceries,
      id: LENT,
      description: 'Concert ticket',
      category_id: LENDING,
      person_id: ANA,
      loan_role: 'lent',
    } as never)
  })

  const refusal = () =>
    new ApiError(500, 'Something went wrong on our side. Try again in a moment.')
  const chosen = () => shownOf(byTestId('tx-category'))

  it("shows the entry's own category, and reads them on Try again", async () => {
    const read = vi.spyOn(api, 'getCategories').mockRejectedValue(refusal())
    await mountPage()
    await editRow('Weekly groceries')

    expect(chosen()).toBe('Groceries')
    expect(byTestId('tx-categories-failed').textContent).toContain("Your categories didn't load.")

    read.mockRestore()
    byTestId('tx-categories-retry').click()
    await vi.waitFor(() => {
      expect(choicesOf(byTestId('tx-category')).map((c) => c.label)).toContain('Lending')
    })
    expect(chosen()).toBe('Groceries')
    expect(host.querySelector('[data-test-id="tx-categories-failed"]')).toBeNull()
  })

  it('saves a lent entry where it is, with its person, and asks nothing', async () => {
    vi.spyOn(api, 'getCategories').mockRejectedValue(refusal())
    const asked = vi.spyOn(confirmStore, 'showConfirm').mockResolvedValue(true)
    await mountPage()
    await editRow('Concert ticket')

    expect(chosen()).toBe('Lending')
    expect(shownOf(byTestId('tx-loan-role'))).toBe('Lent')
    type(byTestId('tx-notes'), 'Two seats')
    save()

    await vi.waitFor(async () => {
      expect((await stored(LENT)).notes).toBe('Two seats')
    })
    expect(asked).not.toHaveBeenCalled()
    expect(await stored(LENT)).toMatchObject({
      category_id: LENDING,
      person_id: ANA,
      loan_role: 'lent',
    })
  })

  it('duplicates a lent entry with its category and its person', async () => {
    vi.spyOn(api, 'getCategories').mockRejectedValue(refusal())
    await mountPage()
    await editRow('Concert ticket')
    byTestId('tx-drawer-more').click()
    byTestId('tx-duplicate-btn').click()
    await vi.waitFor(() => {
      expect(byTestId('tx-modal').textContent).toContain('Duplicate transaction')
    })

    expect(chosen()).toBe('Lending')
    type(byTestId('tx-description'), 'Concert ticket, second')
    save()

    await vi.waitFor(async () => {
      expect(await storedBy('Concert ticket, second')).toMatchObject({
        category_id: LENDING,
        person_id: ANA,
        loan_role: 'lent',
      })
    })
  })

  it('still asks when the entry moves to an ordinary category', async () => {
    const asked = vi.spyOn(confirmStore, 'showConfirm').mockResolvedValue(true)
    await mountPage()
    await editRow('Concert ticket')
    await vi.waitFor(() => {
      expect(choicesOf(byTestId('tx-category')).map((c) => c.label)).toContain('Groceries')
    })
    give(byTestId('tx-category'), String(GROCERIES))
    save()

    await vi.waitFor(async () => {
      expect(await stored(LENT)).toMatchObject({
        category_id: GROCERIES,
        person_id: null,
        loan_role: null,
      })
    })
    expect(asked).toHaveBeenCalledTimes(1)
  })

  it('says the categories are loading while they are', async () => {
    vi.spyOn(api, 'getCategories').mockReturnValue(new Promise(() => {}))
    await mountPage()
    await openAddForm()
    expect(openedOf(byTestId('tx-category')).textContent).toContain('Loading categories…')
  })
})

/**
 * The form offered "Uncategorized" and refused it: "Choose a category from the list." So an entry filed
 * wrong could only be filed under something else, and one an import left without a category could not
 * have as much as its note changed.
 */
describe('an entry without a category', () => {
  const UNFILED = 45

  beforeEach(async () => {
    await (
      await getDB()
    ).add('transactions', {
      ...(await stored(PLAIN)),
      id: UNFILED,
      description: 'Corner shop',
      category_id: null,
    } as never)
  })

  /** What Auto-categorize lists, opened from the page's three dots. */
  async function autoCategorizeLists(): Promise<string[]> {
    byTestId('tx-tools').click()
    document.querySelector<HTMLElement>('[data-test-id="auto-categorize-btn"]')!.click()
    const rows = () => [...document.querySelectorAll<HTMLElement>('[data-test-id="auto-cat-row"]')]
    await vi.waitFor(() => {
      expect(rows().length).toBeGreaterThan(0)
    })
    return rows().map((row) => row.textContent ?? '')
  }

  it('goes back to Uncategorized, and Auto-categorize finds it there', async () => {
    await mountPage()
    await editRow('Weekly groceries')
    const uncategorized = choicesOf(byTestId('tx-category')).find(
      (choice) => choice.label === 'Uncategorized'
    )
    expect(uncategorized).toBeDefined()
    give(byTestId('tx-category'), uncategorized!.value)
    expect(shownOf(byTestId('tx-category'))).toBe('Uncategorized')
    save()

    await vi.waitFor(async () => {
      expect((await stored(PLAIN)).category_id).toBeNull()
    })
    await vi.waitFor(() => {
      expect(modalOpen()).toBe(false)
    })
    expect(await autoCategorizeLists()).toEqual(
      expect.arrayContaining([expect.stringContaining('Weekly groceries')])
    )
  })

  it('is not asked for one when something else is changed', async () => {
    await mountPage()
    await editRow('Corner shop')
    expect(shownOf(byTestId('tx-category'))).toBe('Uncategorized')
    type(byTestId('tx-notes'), 'Paid in coins')
    save()

    await vi.waitFor(async () => {
      expect(await stored(UNFILED)).toMatchObject({ notes: 'Paid in coins', category_id: null })
    })
  })

  it('is made when that is the answer, and a new entry is asked for one until then', async () => {
    await mountPage()
    await openAddFormWithAccount()
    type(byTestId('tx-description'), 'Kiosk')
    type(byTestId('tx-amount'), '3')
    save()
    await flush()
    expect(saidOf(byTestId('tx-category'))).toBe(F.category)
    expect(await storedBy('Kiosk')).toBeUndefined()

    give(
      byTestId('tx-category'),
      choicesOf(byTestId('tx-category')).find((choice) => choice.label === 'Uncategorized')!.value
    )
    save()
    await vi.waitFor(async () => {
      expect(await storedBy('Kiosk')).toMatchObject({ amount: 3, category_id: null })
    })
  })

  it('stays the answer when an expense turns out to be income', async () => {
    await mountPage()
    await editRow('Corner shop')
    byTestId('tx-type-income').click()
    expect(shownOf(byTestId('tx-category'))).toBe('Uncategorized')
    save()
    await vi.waitFor(async () => {
      expect(await stored(UNFILED)).toMatchObject({ type: 'income', category_id: null })
    })
  })
})

describe('a new entry the form refuses', () => {
  it('marks every field that is wrong, focuses the first, and sends nothing', async () => {
    await (await getDB()).clear('accounts')
    await mountPage()
    await openAddForm()
    const before = await count()

    save()
    await flush()

    expect(byTestId('tx-description').getAttribute('aria-invalid')).toBe('true')
    expect(saidOf(byTestId('tx-description'))).toBe(F.description)
    expect(saidOf(byTestId('tx-amount'))).toBe(M.amount)
    expect(saidOf(byTestId('tx-category'))).toBe(F.category)
    expect(saidOf(byTestId('tx-account'))).toBe(F.accountExpense)
    expect(document.activeElement).toBe(byTestId('tx-description'))
    expect(await count()).toBe(before)
    expect(failureToasts()).toEqual([])
    expect(modalOpen()).toBe(true)
  })

  it.each([
    ['an amount of zero', '0', M.amountPositive],
    ['a negative amount', '-5', M.amountPositive],
    ['an amount with three decimals', '1234.567', M.amountCents],
  ])('says what is wrong with %s, under the amount', async (_, amount, message) => {
    await mountPage()
    await openAddFormWithAccount()
    fillExpense('Market run', amount)

    save()
    await flush()

    expect(saidOf(byTestId('tx-amount'))).toBe(message)
    expect(document.activeElement).toBe(byTestId('tx-amount'))
    expect(await storedBy('Market run')).toBeUndefined()
  })

  // Left out, this browser's list took a rate of its own for it, and the account took the amount.
  it('in another currency without a rate is saved as the sum it says it counts as', async () => {
    await mountPage()
    await openAddFormWithAccount()
    fillExpense('Sample market', '20')
    byTestId('line-add-currency').click()
    give(byTestId('tx-currency'), 'GBP')
    expect(saidOf(byTestId('tx-amount-local'))).toBe('Counts as €20.00 until you enter it.')
    save()
    await vi.waitFor(async () => {
      expect(await storedBy('Sample market')).toMatchObject({
        currency: 'GBP',
        amount: 20,
        exchange_rate: 1,
        amount_local: 20,
      })
    })
  })

  it('in another currency counts as its amount at the rate typed', async () => {
    await mountPage()
    await openAddFormWithAccount()
    fillExpense('Sample museum', '20')
    byTestId('line-add-currency').click()
    give(byTestId('tx-currency'), 'USD')
    type(byTestId('tx-exchange-rate'), '0.92')
    save()
    await vi.waitFor(async () => {
      expect(await storedBy('Sample museum')).toMatchObject({
        currency: 'USD',
        amount: 20,
        exchange_rate: 0.92,
        amount_local: 18.4,
      })
    })
  })

  it('takes a day alone for the last one there was, not for one to come', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2026-12-28T10:00:00'))
      await mountPage()
      await openAddFormWithAccount()
      type(byTestId('tx-date'), '30')
      expect(valueOf(byTestId('tx-date'))).toBe('2026-11-30')
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks for the date it happened', async () => {
    await mountPage()
    await openAddFormWithAccount()
    fillExpense()
    type(byTestId('tx-date'), '')

    save()
    await flush()

    expect(saidOf(byTestId('tx-date'))).toBe(F.date)
    expect(await storedBy('Market run')).toBeUndefined()
  })

  it('asks for the account the money went into, for income', async () => {
    await (await getDB()).clear('accounts')
    await mountPage()
    await openAddForm()
    byTestId('tx-type-income').click()
    type(byTestId('tx-description'), 'Salary')
    type(byTestId('tx-amount'), '2500')
    give(byTestId('tx-category'), String(SALARY))

    save()
    await flush()

    expect(saidOf(byTestId('tx-account'))).toBe(F.accountIncome)
    expect(document.activeElement).toBe(byTestId('tx-account'))
  })

  it('asks a transfer for both accounts, the first one first', async () => {
    await (await getDB()).clear('accounts')
    await mountPage()
    await openAddForm()
    byTestId('tx-type-transfer').click()
    type(byTestId('tx-description'), 'To savings')
    type(byTestId('tx-amount'), '50')

    save()
    await flush()

    expect(saidOf(byTestId('tx-account'))).toBe(M.transferFrom)
    expect(saidOf(byTestId('tx-transfer-account'))).toBe(M.transferTo)
    expect(document.activeElement).toBe(byTestId('tx-account'))
  })

  it('moves money between two different accounts only', async () => {
    await mountPage()
    await openAddFormWithAccount()
    byTestId('tx-type-transfer').click()
    type(byTestId('tx-description'), 'To savings')
    type(byTestId('tx-amount'), '50')
    // The account it leaves is not offered as the one it goes to.
    expect(choicesOf(byTestId('tx-transfer-account')).map((c) => c.value)).toEqual([
      String(SAVINGS),
    ])
    give(byTestId('tx-transfer-account'), String(SAVINGS))
    give(byTestId('tx-account'), String(SAVINGS))
    save()
    await flush()

    expect(saidOf(byTestId('tx-transfer-account'))).toBe(M.transferSame)
    expect(byTestId('tx-account').getAttribute('aria-invalid')).toBeNull()
    expect(await storedBy('To savings')).toBeUndefined()
    expect(failureToasts()).toEqual([])
  })

  it('lets a message go as soon as its field is fixed', async () => {
    await mountPage()
    await openAddForm()
    save()
    await flush()

    type(byTestId('tx-description'), 'M')

    expect(byTestId('tx-description').getAttribute('aria-invalid')).toBeNull()
    expect(saidOf(byTestId('tx-amount'))).toBe(M.amount)
  })
})

describe('a save', () => {
  it('adds an expense with a tag, says so, and closes', async () => {
    await mountPage()
    await openAddFormWithAccount()
    fillExpense()
    byTestId('line-add-tags').click()
    await vi.waitFor(() => {
      expect(choicesOf(byTestId('tx-tags')).map((c) => c.label)).toEqual(['Trip'])
    })
    give(byTestId('tx-tags'), String(TRIP))
    expect(shownOf(byTestId('tx-tags'))).toBe('Trip')

    save()

    await vi.waitFor(async () => {
      expect(await storedBy('Market run')).toMatchObject({
        type: 'expense',
        amount: 23.5,
        category_id: GROCERIES,
        account_id: EVERYDAY,
        tag_ids: [TRIP],
      })
    })
    await vi.waitFor(() => {
      expect(modalOpen()).toBe(false)
    })
    expect(successToasts()).toEqual(['Added "Market run" to your transactions.'])
    expect(failureToasts()).toEqual([])
  })

  it('says why a tag typed into the form could not be created, in the tag rules words', async () => {
    await mountPage()
    await openAddForm()
    byTestId('line-add-tags').click()
    byTestId('tx-tags-new').click()
    const box = byTestId('tx-tags-new-name')
    type(box, 'Weekend trips to the seaside and the mountains in summer')

    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))

    await vi.waitFor(() => {
      expect(saidOf(box)).toBe(TAG_MESSAGES.nameLength)
    })
    expect(failureToasts()).toEqual([])
    expect(box.value).toBe('Weekend trips to the seaside and the mountains in summer')
    expect(((await (await getDB()).getAll('tags')) as Row[]).map((t) => t.name)).toEqual(['Trip'])
  })

  it('adds a transfer between two accounts, and moves both balances', async () => {
    await mountPage()
    await openAddForm()
    byTestId('tx-type-transfer').click()
    type(byTestId('tx-description'), 'To savings')
    type(byTestId('tx-amount'), '50')
    give(byTestId('tx-account'), String(EVERYDAY))
    give(byTestId('tx-transfer-account'), String(SAVINGS))

    save()

    await vi.waitFor(async () => {
      expect(await storedBy('To savings')).toMatchObject({
        type: 'transfer',
        account_id: EVERYDAY,
        transfer_account_id: SAVINGS,
        category_id: null,
      })
    })
    const db = await getDB()
    expect(((await db.get('accounts', EVERYDAY)) as { balance: number }).balance).toBeCloseTo(950)
    expect(((await db.get('accounts', SAVINGS)) as { balance: number }).balance).toBeCloseTo(550)
    expect(successToasts()).toEqual(['Added "To savings" to your transactions.'])
  })

  it('saves an edit, and names it in the toast', async () => {
    await mountPage()
    await editRow('Weekly groceries')
    type(byTestId('tx-description'), 'Groceries, week 40')

    save()

    await vi.waitFor(async () => {
      expect(await stored(PLAIN)).toMatchObject({ description: 'Groceries, week 40', amount: 82.4 })
    })
    await vi.waitFor(() => {
      expect(modalOpen()).toBe(false)
    })
    expect(successToasts()).toEqual(['Saved your changes to "Groceries, week 40".'])
  })

  it('saves a description change to a row an import stored with three decimals', async () => {
    await mountPage()
    await editRow('Imported fuel')
    type(byTestId('tx-description'), 'Fuel')

    save()

    await vi.waitFor(async () => {
      expect(await stored(CENTS)).toMatchObject({ description: 'Fuel', amount: 12.345 })
    })
    expect(failureToasts()).toEqual([])
  })

  it('puts a refusal it could not see coming under its field, and keeps the dialog open', async () => {
    await mountPage()
    await openAddFormWithAccount()
    fillExpense()
    // Deleted in another tab after the list was read: only the router can know.
    await (await getDB()).delete('categories', GROCERIES)

    save()

    await vi.waitFor(() => {
      expect(byTestId('tx-category').getAttribute('aria-invalid')).toBe('true')
    })
    expect(saidOf(byTestId('tx-category'))).toBe(M.category)
    expect(document.activeElement).toBe(byTestId('tx-category'))
    expect(await storedBy('Market run')).toBeUndefined()
    expect(modalOpen()).toBe(true)
    expect(failureToasts()).toEqual([])
  })
})

describe('the Cash account', () => {
  beforeEach(async () => {
    const db = await getDB()
    await db.clear('accounts')
  })

  /** Under the account, once the accounts are read and there are none. */
  const cashButton = async () => {
    await vi.waitFor(() => {
      expect(openedOf(byTestId('tx-account')).textContent).toContain('No accounts yet.')
    })
    return byTestId('tx-create-cash-account')
  }

  it('is created from the account field and chosen for the entry', async () => {
    await mountPage()
    await openAddForm()
    ;(await cashButton()).click()

    await vi.waitFor(async () => {
      expect(await (await getDB()).getAll('accounts')).toHaveLength(1)
    })
    const accounts = (await (await getDB()).getAll('accounts')) as { id: number; name: string }[]
    expect(accounts.map((a) => a.name)).toEqual(['Cash'])
    await vi.waitFor(() => {
      expect(valueOf(byTestId('tx-account'))).toBe(String(accounts[0].id))
    })
    expect(shownOf(byTestId('tx-account'))).toBe('Cash')
    expect(failureToasts()).toEqual([])
  })

  it('says why it could not be created, under the account field', async () => {
    // The base currency is USD and this browser asks for EUR: the router refuses with a 409.
    await (await getDB()).put('settings', { key: 'currency', value: 'USD' })
    await mountPage()
    await openAddForm()
    ;(await cashButton()).click()

    const conflict =
      'Account balances use USD. Change the base currency in Settings before adding financial data.'
    await vi.waitFor(() => {
      expect(saidOf(byTestId('tx-account'))).toBe(conflict)
    })
    expect(byTestId('tx-account').getAttribute('aria-invalid')).toBe('true')
    expect(await (await getDB()).getAll('accounts')).toEqual([])
    expect(failureToasts()).toEqual([])
  })
})
