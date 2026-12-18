/**
 * The Transactions page opens its form from the quick entry's draft (core/transactionDraft.ts):
 * "Transfer or more fields" leaves what was entered and comes here, and the form opens with it as
 * a new entry. Run against the real local-first router on fake-indexeddb, as transactionForm.test
 * does, and read back what a save stored.
 *
 * Ported from the legacy features/Transactions.tsx to the shipped page
 * (features/transactionsRedesign), which takes the draft as it is shown and opens its entry
 * drawer (TransactionDetailDrawer) with it. On a View only profile it opens nothing.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { readOnlyReason } from '../../core/profileAccess'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import {
  leaveTransactionDraft,
  takeTransactionDraft,
  transactionDraftWaiting,
} from '../../core/transactionDraft'
import type { TransactionDraft } from '../../core/transactionDraft'

const EVERYDAY = 1
const SAVINGS = 2
const GROCERIES = 11
const SALARY = 12

type Row = Record<string, unknown>

const DRAFT: TransactionDraft = {
  type: 'expense',
  amount: '42.5',
  categoryId: GROCERIES,
  accountId: SAVINGS,
  date: '2026-10-03',
  note: 'Market run',
  profileId: 1,
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  // Paid here: the page and the router are heavy imports (transactionForm.test.tsx says why).
  await Promise.all([
    import('../transactionsRedesign/TransactionsRedesign'),
    import('../../core/storage/localApiRouter'),
  ])
}, 120_000)

beforeEach(async () => {
  takeTransactionDraft()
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
  await db.add('transactions', {
    id: 41,
    profile_id: 1,
    type: 'expense',
    description: 'Weekly groceries',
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
  } as never)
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
  setPage('transactions')
  setPeriod({ mode: 'range', year: 2026, preset: 'all' })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  takeTransactionDraft()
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

function byTestId(id: string): HTMLInputElement {
  const el = host.querySelector<HTMLInputElement>(`[data-test-id="${id}"]`)
  if (!el) throw new Error(`no [data-test-id="${id}"] on the page`)
  return el
}

/** The drawer is on the page only while it is open. */
const modalOpen = () => host.querySelector('[data-test-id="tx-modal"]') !== null

async function formOpens(): Promise<void> {
  await vi.waitFor(() => {
    expect(modalOpen()).toBe(true)
  })
}

async function storedBy(description: string): Promise<Row | undefined> {
  const rows = (await (await getDB()).getAll('transactions')) as Row[]
  return rows.find((r) => r.description === description)
}

describe('the full form, opened from the quick entry', () => {
  it('opens as a new entry with what was entered, and saves it', async () => {
    leaveTransactionDraft(DRAFT)
    await mountPage()
    await formOpens()

    expect(byTestId('tx-amount').value).toBe('42.5')
    expect(byTestId('tx-description').value).toBe('Market run')
    expect(byTestId('tx-date').value).toBe('2026-10-03')
    expect(byTestId('tx-type-expense').getAttribute('aria-pressed')).toBe('true')
    await vi.waitFor(() => {
      expect(byTestId('tx-category').value).toBe(String(GROCERIES))
      expect(byTestId('tx-account').value).toBe(String(SAVINGS))
    })
    expect(transactionDraftWaiting()).toBe(false)

    byTestId('tx-save-btn').click()

    await vi.waitFor(async () => {
      expect(await storedBy('Market run')).toMatchObject({
        type: 'expense',
        amount: 42.5,
        date: '2026-10-03',
        category_id: GROCERIES,
        account_id: SAVINGS,
      })
    })
    // A new entry: the row that was there is as it was.
    expect(await storedBy('Weekly groceries')).toMatchObject({ amount: 10 })
  })

  it('makes a transfer out of the quick entry’s amount', async () => {
    leaveTransactionDraft({ ...DRAFT, note: 'To savings', accountId: EVERYDAY })
    await mountPage()
    await formOpens()

    byTestId('tx-type-transfer').click()
    // The page loads its accounts on its own, after the form can open (TransactionsRedesign's
    // loadAccounts). Until they are in, the destination lists none, and a value set on it does not
    // take: the save is then refused for having no destination, and nothing is stored.
    await vi.waitFor(() => {
      expect(
        byTestId('tx-transfer-account').querySelector(`option[value="${String(SAVINGS)}"]`)
      ).not.toBeNull()
    }, 5000)
    const to = byTestId('tx-transfer-account')
    to.value = String(SAVINGS)
    to.dispatchEvent(new Event('input', { bubbles: true }))
    byTestId('tx-save-btn').click()

    await vi.waitFor(async () => {
      expect(await storedBy('To savings')).toMatchObject({
        type: 'transfer',
        amount: 42.5,
        account_id: EVERYDAY,
        transfer_account_id: SAVINGS,
      })
    })
  })

  it('waits while the page is hidden, and opens when it shows', async () => {
    await mountPage()
    setPage('bills')
    leaveTransactionDraft(DRAFT)
    await new Promise((r) => setTimeout(r, 50))
    expect(modalOpen()).toBe(false)
    expect(transactionDraftWaiting()).toBe(true)

    setPage('transactions')
    await formOpens()
    expect(byTestId('tx-amount').value).toBe('42.5')
  })

  it('opens nothing without a draft', async () => {
    await mountPage()
    await new Promise((r) => setTimeout(r, 50))
    expect(modalOpen()).toBe(false)
  })

  it('opens nothing on a View only profile, and says why', async () => {
    // Another household member's profile, shared as View only.
    const viewOnly = {
      id: 1,
      name: 'Me',
      visibility: 'household_view',
      is_owner: 0,
      household_id: 9,
    }
    setProfiles([viewOnly, { id: 3, name: 'Sample own' }] as never)
    setCurrentProfile(viewOnly as never)
    leaveTransactionDraft(DRAFT)
    await mountPage()
    await new Promise((r) => setTimeout(r, 50))

    expect(modalOpen()).toBe(false)
    expect(readOnlyReason()).not.toBeNull()
    expect(toasts().map((t) => t.message)).toContain(readOnlyReason())
    expect(await storedBy('Market run')).toBeUndefined()
  })
})
