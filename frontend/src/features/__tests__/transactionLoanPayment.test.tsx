/**
 * "This is a loan payment" on the Transactions page: in a saved expense's drawer, and in the bulk
 * bar for a selection of expenses of one profile. Both read the loans of the transaction's own
 * profile and bind there (loanPaymentBinding.ts). An income, or a selection that is not all
 * expenses, is not offered it. Invented names and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiGet, apiPost } from '../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setOrbitAddFailed } from '../../core/orbitAdd'
import { setPeriod } from '../../core/periodStore'
import { removeToast, toasts } from '../../core/toastStore'
import type { Transaction } from '../../types/models'

const row = (id: number, description: string, extra: Partial<Transaction>): Transaction =>
  ({
    id,
    description,
    type: 'expense',
    amount: 640,
    amount_local: 640,
    currency: 'EUR',
    exchange_rate: 1,
    date: '2026-12-10',
    transfer_account_id: null,
    receipt_id: null,
    reconciled: false,
    tags: [],
    profile_id: 1,
    category_id: 11,
    account_id: 31,
    ...extra,
  }) as unknown as Transaction

const ROWS = [
  row(1, 'NORTHWIND BANK LOAN 0091', {}),
  row(2, 'NORTHWIND BANK LOAN 0088', { date: '2026-11-10' }),
  row(3, 'Salary', { type: 'income' as never, amount: 2000, amount_local: 2000 }),
]

vi.mock('../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPut: vi.fn(async () => ({ ok: true })),
  api: new Proxy(
    {
      getTransactions: async () => ROWS.map((r) => ({ ...r })),
      getCategories: async () => [
        { id: 11, name: 'Housing', type: 'expense', color: '#22c55e', profile_id: 1 },
      ],
      getAccounts: async () => [{ id: 31, name: 'Main', type: 'giro', profile_id: 1 }],
      getTags: async () => [],
    } as Record<string, unknown>,
    { get: (target, name: string) => target[name] ?? (async () => []) }
  ),
}))

const flush = () => new Promise((r) => setTimeout(r, 0))
const settle = async () => {
  for (let i = 0; i < 5; i++) await flush()
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  // The button's chunk loads on demand (LoanPaymentAction). Loaded here, so a test that it is
  // not offered fails when the check breaks, whatever ran first.
  await import('../loans/LoanPaymentPicker')
  await import('../transactionsRedesign/TransactionsRedesign')
}, 120_000)

beforeEach(() => {
  __resetDataVersionsForTest()
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', JSON.stringify([1]))
  setProfiles([{ id: 1, name: 'Personal' }] as never)
  setCurrentProfile({ id: 1, name: 'Personal' } as never)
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
  vi.mocked(apiGet).mockImplementation(async (path: string) => {
    if (path === '/api/loans') return [{ id: 3, name: 'Car loan', profile_id: 1 }]
    if (path === '/api/bills') return []
    if (path === '/api/bills/linked-transactions') return { links: [] }
    return []
  })
  vi.mocked(apiPost).mockImplementation(async (path: string) =>
    path === '/api/bills' ? { id: 90 } : { ok: true }
  )
  setPage('transactions')
  setPeriod({ mode: 'range', year: 2026, preset: 'all' })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  vi.mocked(apiGet).mockReset()
  vi.mocked(apiPost).mockReset()
  localStorage.clear()
  setOrbitAddFailed(false)
  for (const t of toasts()) removeToast(t.id)
})

async function mountPage() {
  setOrbitAddFailed(true)
  const { default: TransactionsRedesign } =
    await import('../transactionsRedesign/TransactionsRedesign')
  dispose = render(() => <TransactionsRedesign />, host)
  await settle()
}

const rowOf = (text: string) =>
  Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="transactions-row"]')).find((r) =>
    r.textContent?.includes(text)
  )!

async function openRow(text: string) {
  rowOf(text)
    .querySelector<HTMLButtonElement>('[data-test-id="transactions-cell-description"] button')!
    .click()
  await settle()
}

function select(text: string) {
  const box = host.querySelector<HTMLInputElement>(`input[aria-label="Select ${text}"]`)!
  box.click()
}

const q = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

/** The profile each binding request named. */
const profilesNamed = () => [
  ...vi
    .mocked(apiGet)
    .mock.calls.filter(([path]) => path.startsWith('/api/loans') || path.startsWith('/api/bills'))
    .map(([, , row]) => (row as { profileId?: number } | undefined)?.profileId),
  ...vi.mocked(apiPost).mock.calls.map(([, , o]) => (o as { profileId?: number })?.profileId),
]

describe("a saved expense's drawer", () => {
  it('offers "This is a loan payment", and binds the charge in its own profile', async () => {
    await mountPage()
    await openRow('NORTHWIND BANK LOAN 0091')
    q('tx-drawer-more')!.click()
    expect(q('tx-loan-payment')?.textContent).toBe('This is a loan payment')
    q('tx-loan-payment')!.click()
    // The picker is loaded on demand (LoanPaymentAction).
    await vi.waitFor(() => {
      expect(q('loan-payment-picker')).not.toBeNull()
    })
    await settle()
    expect(q('loan-payment-picker')?.textContent).toContain('Which loan does it pay?')
    document.querySelector<HTMLElement>('[data-test-id="loan-payment-choice"]')!.click()
    await settle()

    expect(vi.mocked(apiPost)).toHaveBeenCalledWith(
      '/api/bills',
      expect.objectContaining({ loan_id: 3, amount: 640, account_id: 31, category_id: 11 }),
      { profileId: 1 }
    )
    expect(vi.mocked(apiPost)).toHaveBeenCalledWith(
      '/api/bills/90/mark-paid',
      { transactionId: 1 },
      { profileId: 1 }
    )
    expect(profilesNamed().every((id) => id === 1)).toBe(true)
  })

  it('names the loan it pays in a row of its own, and then the menu has nothing more to offer', async () => {
    const read = vi.mocked(apiGet).getMockImplementation()!
    vi.mocked(apiGet).mockImplementation(async (path, ...rest) =>
      path === '/api/bills/linked-transactions'
        ? { links: [], loans: [{ loan_id: 3, name: 'Car loan', transaction_id: 1 }] }
        : read(path, ...rest)
    )
    await mountPage()
    await openRow('NORTHWIND BANK LOAN 0091')
    await vi.waitFor(() => {
      // The loan's name, and what it is here.
      expect(q('tx-loan-row')?.textContent).toBe('Car loanLoan')
    })
    // Its name opens the payment on the loan's own page.
    expect(q('tx-loan-row')!.querySelector('a')!.getAttribute('href')).toBe(
      '#loans/3/schedule?show=1'
    )
    q('tx-drawer-more')!.click()
    expect(q('tx-duplicate-btn')).not.toBeNull()
    expect(q('tx-loan-payment')).toBeNull()
  })

  it('names the loan of the bill it pays', async () => {
    const read = vi.mocked(apiGet).getMockImplementation()!
    vi.mocked(apiGet).mockImplementation(async (path, ...rest) => {
      if (path === '/api/bills') return [{ id: 90, name: 'Car loan', profile_id: 1, loan_id: 3 }]
      if (path === '/api/bills/linked-transactions')
        return { links: [{ bill_id: 90, transaction_id: 1 }], loans: [] }
      return read(path, ...rest)
    })
    await mountPage()
    await openRow('NORTHWIND BANK LOAN 0091')
    await vi.waitFor(() => {
      // The loan's name, and what it is here.
      expect(q('tx-loan-row')?.textContent).toBe('Car loanLoan')
    })
  })

  it('is not offered on an income', async () => {
    await mountPage()
    await openRow('Salary')
    expect(q('tx-modal')).not.toBeNull()
    q('tx-drawer-more')!.click()
    expect(q('tx-duplicate-btn')).not.toBeNull()
    expect(q('tx-loan-payment')).toBeNull()
  })
})

describe('the bulk bar', () => {
  it('offers it for expenses of one profile, and links every one selected', async () => {
    await mountPage()
    select('NORTHWIND BANK LOAN 0091')
    select('NORTHWIND BANK LOAN 0088')
    await settle()
    q('bulk-more')!.click()
    expect(q('bulk-loan-payment-btn')?.textContent).toBe('This is a loan payment')
    q('bulk-loan-payment-btn')!.click()
    await settle()
    document.querySelector<HTMLElement>('[data-test-id="loan-payment-choice"]')!.click()
    await settle()

    const linked = vi
      .mocked(apiPost)
      .mock.calls.filter(([path]) => path.endsWith('/mark-paid'))
      .map(([, body]) => (body as { transactionId: number }).transactionId)
    // Oldest first.
    expect(linked).toEqual([2, 1])
    expect(profilesNamed().every((id) => id === 1)).toBe(true)
  })

  it('does not offer it once an income is in the selection', async () => {
    await mountPage()
    select('NORTHWIND BANK LOAN 0091')
    select('Salary')
    await settle()
    q('bulk-more')!.click()
    expect(q('bulk-delete-btn')).not.toBeNull()
    expect(q('bulk-loan-payment-btn')).toBeNull()
  })
})
