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
 * problem is said under its field, focus goes to the first, and nothing is sent until they are
 * fixed. A refusal the form could not see coming (a category deleted in another tab) lands under
 * its field the same way. A Cash account that could not be created says so under the account
 * field, where its button is.
 *
 * Ported from the legacy features/Transactions.tsx to features/transactionsRedesign: the drawer is
 * on the page only while it is open, an edit opens from the row itself, and the tags sit in the
 * form's main part rather than behind its "Currency and counterparties" toggle.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { TAG_MESSAGES } from '../../../../shared/tagSchema'
import { TRANSACTION_MESSAGES as M } from '../../../../shared/transactionSchema'
import { api } from '../../core/api'
import { ApiError } from '../../core/apiError'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import * as confirmStore from '../../core/confirmStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setOrbitAddFailed } from '../../core/orbitAdd'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import { TRANSACTION_FORM_MESSAGES as F } from '../transactionForm'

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

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  el.focus()
  el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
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
    if (!host.querySelector('[data-test-id="tx-currency"]')) byTestId('tx-advanced-toggle').click()
    expect(byTestId('tx-currency').value).toBe(currency)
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
    // Until the accounts are read, a line says so where the account field will be.
    expect(host.querySelector('[data-test-id="tx-account-loading"]')).toBeNull()
  })
}

/** The drawer is on the page only while it is open. */
const modalOpen = () => host.querySelector('[data-test-id="tx-modal"]') !== null

function choose(el: HTMLInputElement, value: string, event: 'input' | 'change' = 'input'): void {
  el.value = value
  el.dispatchEvent(new Event(event, { bubbles: true }))
}

/** The words under a control, error first: what a screen reader says after its name. */
const describedBy = (el: HTMLElement): string =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' | ')

/** The account field's own element: the select, or the group in its place with no accounts. */
const accountControl = (): HTMLElement =>
  host.querySelector<HTMLElement>('[data-test-id="tx-account"]') ??
  host
    .querySelector<HTMLElement>('[data-test-id="tx-create-cash-account"]')!
    .closest('[role="group"]')!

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
  choose(byTestId('tx-category'), String(GROCERIES), 'change')
  choose(byTestId('tx-account'), String(EVERYDAY))
}

/**
 * With the categories unread, the form called every entry Uncategorized, and a lent one moved out
 * of its loan category: any save asked "Move out of loans?", and a yes cleared the person.
 */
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
  const chosen = () => {
    const select = host.querySelector<HTMLSelectElement>('[data-test-id="tx-category"]')!
    return select.selectedOptions[0]?.textContent
  }

  it("shows the entry's own category, and reads them on Try again", async () => {
    const read = vi.spyOn(api, 'getCategories').mockRejectedValue(refusal())
    await mountPage()
    await editRow('Weekly groceries')

    expect(chosen()).toBe('Groceries')
    expect(byTestId('tx-categories-failed').textContent).toContain("Your categories didn't load.")

    read.mockRestore()
    byTestId('tx-categories-retry').click()
    await vi.waitFor(() => {
      expect(byTestId('tx-category').textContent).toContain('Lending')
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
    expect(byTestId('tx-loan-role').value).toBe('lent')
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
    const select = host.querySelector<HTMLSelectElement>('[data-test-id="tx-category"]')!
    await vi.waitFor(() => {
      expect(select.textContent).toContain('Groceries')
    })
    select.value = String(GROCERIES)
    select.dispatchEvent(new Event('change', { bubbles: true }))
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
    expect(chosen()).toBe('Loading categories...')
  })
})

describe('a new entry the form refuses', () => {
  it('marks every field that is wrong, focuses the first, and sends nothing', async () => {
    await mountPage()
    await openAddForm()
    choose(byTestId('tx-account'), '')
    const before = await count()

    save()
    await flush()

    expect(byTestId('tx-description').getAttribute('aria-invalid')).toBe('true')
    expect(describedBy(byTestId('tx-description'))).toBe(F.description)
    expect(describedBy(byTestId('tx-amount'))).toBe(M.amount)
    expect(describedBy(byTestId('tx-category'))).toBe(F.category)
    expect(describedBy(byTestId('tx-account'))).toBe(F.accountExpense)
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
    await openAddForm()
    fillExpense('Market run', amount)

    save()
    await flush()

    expect(describedBy(byTestId('tx-amount'))).toBe(message)
    expect(document.activeElement).toBe(byTestId('tx-amount'))
    expect(await storedBy('Market run')).toBeUndefined()
  })

  it('asks for the date it happened', async () => {
    await mountPage()
    await openAddForm()
    fillExpense()
    type(byTestId('tx-date'), '')

    save()
    await flush()

    expect(describedBy(byTestId('tx-date'))).toBe(F.date)
    expect(await storedBy('Market run')).toBeUndefined()
  })

  it('asks for the account the money went into, for income', async () => {
    await mountPage()
    await openAddForm()
    byTestId('tx-type-income').click()
    type(byTestId('tx-description'), 'Salary')
    type(byTestId('tx-amount'), '2500')
    choose(byTestId('tx-category'), String(SALARY), 'change')
    choose(byTestId('tx-account'), '')

    save()
    await flush()

    expect(describedBy(byTestId('tx-account'))).toBe(F.accountIncome)
    expect(document.activeElement).toBe(byTestId('tx-account'))
  })

  it('asks a transfer for both accounts, and for two different ones', async () => {
    await mountPage()
    await openAddForm()
    byTestId('tx-type-transfer').click()
    type(byTestId('tx-description'), 'To savings')
    type(byTestId('tx-amount'), '50')
    choose(byTestId('tx-account'), '')

    save()
    await flush()

    expect(describedBy(byTestId('tx-transfer-account'))).toBe(M.transferTo)
    expect(describedBy(byTestId('tx-account'))).toBe(M.transferFrom)
    expect(document.activeElement).toBe(byTestId('tx-transfer-account'))

    choose(byTestId('tx-account'), String(EVERYDAY))
    choose(byTestId('tx-transfer-account'), String(EVERYDAY))
    save()
    await flush()

    expect(describedBy(byTestId('tx-transfer-account'))).toBe(M.transferSame)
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
    expect(describedBy(byTestId('tx-amount'))).toBe(M.amount)
  })
})

describe('a save', () => {
  it('adds an expense with a tag, says so, and closes', async () => {
    await mountPage()
    await openAddForm()
    fillExpense()
    // The tags are in the form's main part: no toggle to open first.
    await vi.waitFor(() => {
      expect(host.querySelector('button[aria-label="Add tag Trip"]')).not.toBeNull()
    })
    host.querySelector<HTMLButtonElement>('button[aria-label="Add tag Trip"]')!.click()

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
    const box = byTestId('tx-tag-new-input')
    box.value = 'Weekend trips to the seaside and the mountains in summer'

    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))

    await vi.waitFor(() => {
      expect(failureToasts()).toEqual([TAG_MESSAGES.nameLength])
    })
    expect(box.value).toBe('Weekend trips to the seaside and the mountains in summer')
    expect(((await (await getDB()).getAll('tags')) as Row[]).map((t) => t.name)).toEqual(['Trip'])
  })

  it('adds a transfer between two accounts, and moves both balances', async () => {
    await mountPage()
    await openAddForm()
    byTestId('tx-type-transfer').click()
    type(byTestId('tx-description'), 'To savings')
    type(byTestId('tx-amount'), '50')
    choose(byTestId('tx-account'), String(EVERYDAY))
    choose(byTestId('tx-transfer-account'), String(SAVINGS))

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
    await openAddForm()
    fillExpense()
    // Deleted in another tab after the list was read: only the router can know.
    await (await getDB()).delete('categories', GROCERIES)

    save()

    await vi.waitFor(() => {
      expect(byTestId('tx-category').getAttribute('aria-invalid')).toBe('true')
    })
    expect(describedBy(byTestId('tx-category'))).toBe(M.category)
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

  it('is created from the account field and chosen for the entry', async () => {
    await mountPage()
    await openAddForm()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="tx-create-cash-account"]')).not.toBeNull()
    })

    byTestId('tx-create-cash-account').click()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="tx-account"]')).not.toBeNull()
    })
    const accounts = (await (await getDB()).getAll('accounts')) as { id: number; name: string }[]
    expect(accounts.map((a) => a.name)).toEqual(['Cash'])
    await vi.waitFor(() => {
      expect(byTestId('tx-account').value).toBe(String(accounts[0].id))
    })
    expect(failureToasts()).toEqual([])
  })

  it('says why it could not be created, under the account field', async () => {
    // The base currency is USD and this browser asks for EUR: the router refuses with a 409.
    await (await getDB()).put('settings', { key: 'currency', value: 'USD' })
    await mountPage()
    await openAddForm()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="tx-create-cash-account"]')).not.toBeNull()
    })

    byTestId('tx-create-cash-account').click()

    const conflict =
      'Account balances use USD. Change the base currency in Settings before adding financial data.'
    await vi.waitFor(() => {
      expect(describedBy(accountControl())).toBe(conflict)
    })
    expect(accountControl().getAttribute('aria-invalid')).toBe('true')
    expect(await (await getDB()).getAll('accounts')).toEqual([])
    expect(failureToasts()).toEqual([])
  })
})
