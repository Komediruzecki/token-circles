/**
 * A loan payment on the Bills and Loans pages, run against the real local-first router on
 * fake-indexeddb.
 *
 * - Bills: a bill naming a loan is listed under "Loan payments", with a Loan badge in place of its
 *   kind, below the other bills.
 * - Loans: the card says "Paid this month · 10 Dec" or "Not seen yet"; the loan's page counts the
 *   payments linked in one line that opens Month by month, offers to review the ones the matcher
 *   found, says when the bank's amount or day is not the schedule's, and "Use the 10th" moves only
 *   the day of the schedule's first payment.
 *
 * Invented names and amounts. Today is 18 December 2026.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { loanStatus } from '../../../../../shared/loanSchedule'
import { apiGet, apiPost, formatDate } from '../../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import BillsRedesign from '../../billsRedesign/BillsRedesign'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../../../core/storage/localApiRouter')
  await import('../../Loans')
}, 120_000)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 18, 12))
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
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
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const PROFILE = { profileId: 1 }

/** A loan whose schedule pays on the 6th, a bill for it taken on the 10th, and two charges. */
async function seedLoanPayment(options: {
  paidThisMonth: boolean
  profileId?: number
  /** The payments' dates; the two months before (or ending) this one when left out. */
  dates?: string[]
}) {
  const PROFILE = { profileId: options.profileId ?? 1 }
  const loan = await apiPost<{ id: number }>(
    '/api/loans',
    {
      name: 'Car loan',
      principal: 30000,
      interest_rate: 5.1,
      term_months: 60,
      start_date: '2026-03-06',
    },
    PROFILE
  )
  await apiPost('/api/bills', { name: 'Sample Water', amount: 30, dueDate: '2026-12-20' }, PROFILE)
  const dates =
    options.dates ??
    (options.paidThisMonth ? ['2026-11-10', '2026-12-10'] : ['2026-10-10', '2026-11-10'])
  const bill = await apiPost<{ id: number }>(
    '/api/bills',
    {
      name: 'Car loan',
      amount: 640,
      // Due on the first payment's month, or the oldest one, when a test names its own.
      dueDate: options.dates?.[0] ?? '2026-10-10',
      day_of_month: 10,
      frequency: 'monthly',
      type: 'bill',
      loan_id: loan.id,
    },
    PROFILE
  )
  for (const date of dates) {
    const tx = await apiPost<{ id: number }>(
      '/api/transactions',
      { description: 'NORTHWIND BANK LOAN 0091', amount: 640, type: 'expense', date },
      PROFILE
    )
    await apiPost(`/api/bills/${String(bill.id)}/mark-paid`, { transactionId: tx.id }, PROFILE)
  }
  return { loanId: loan.id, billId: bill.id }
}

const q = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const all = (id: string) => [...host.querySelectorAll<HTMLElement>(`[data-test-id="${id}"]`)]
const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()

describe('the Bills page', () => {
  it('lists a loan payment under "Loan payments", with a Loan badge', async () => {
    await seedLoanPayment({ paidThisMonth: true })
    setPage('bills')
    history.replaceState(null, '', '#bills')
    dispose = render(() => <BillsRedesign />, host)
    await vi.waitFor(() => {
      expect(q('bills-loan-payments')).not.toBeNull()
    })

    expect(q('bills-loan-payments')?.textContent).toBe('Loan payments')
    const loanRows = [
      ...q('bills-loan-payments-list')!.querySelectorAll('[data-test-id="recurring-row"]'),
    ]
    expect(
      loanRows.map((r) =>
        squash(r.querySelector('[data-test-id="recurring-row-name"]')?.textContent)
      )
    ).toEqual(['Car loan'])
    expect(
      squash(loanRows[0]!.querySelector('[data-test-id="recurring-row-loan-badge"]')?.textContent)
    ).toBe('Loan')
    // The water bill is listed above, with no badge.
    const names = all('recurring-row-name').map((n) => squash(n.textContent))
    expect(names.indexOf('Sample Water')).toBeLessThan(names.indexOf('Car loan'))
    expect(all('recurring-row-loan-badge')).toHaveLength(1)
  })
})

async function mountLoans(hash: string) {
  history.replaceState(null, '', hash)
  setPage('loans')
  const { default: Loans } = await import('../../Loans')
  dispose = render(() => <Loans />, host)
}

describe('the Loans page', () => {
  it('says "Paid this month" on the card once this month\'s payment is seen', async () => {
    await seedLoanPayment({ paidThisMonth: true })
    await mountLoans('#loans')
    await vi.waitFor(() => {
      expect(q('loan-payment-status')).not.toBeNull()
    })
    expect(squash(q('loan-payment-status')?.textContent)).toBe('Paid this month · 10 Dec')
  })

  it('says "Not seen yet" until it is', async () => {
    await seedLoanPayment({ paidThisMonth: false })
    await mountLoans('#loans')
    await vi.waitFor(() => {
      expect(q('loan-payment-status')).not.toBeNull()
    })
    expect(squash(q('loan-payment-status')?.textContent)).toBe('Not seen yet')
  })

  it("counts the payments linked, says what differs from the schedule, and moves the schedule's day", async () => {
    const { loanId } = await seedLoanPayment({ paidThisMonth: true })
    await mountLoans(`#loans/${String(loanId)}`)
    await vi.waitFor(() => {
      expect(q('loan-payment-history-toggle')).not.toBeNull()
    })

    expect(squash(q('loan-payment-status')?.textContent)).toBe('Paid this month · 10 Dec')
    expect(squash(q('loan-payment-history-toggle')?.textContent)).toBe(
      `2 of 10 payments linked · last on ${formatDate('2026-12-10')}`
    )
    // What the schedule expects next, as the page works it out.
    const stored = await apiGet<Parameters<typeof loanStatus>[0]>(
      `/api/loans/${String(loanId)}`,
      'active',
      PROFILE
    )
    const { monthly_payment } = loanStatus(stored, '2026-12-18')
    expect(monthly_payment).toBeGreaterThan(500)
    expect(monthly_payment).toBeLessThan(600)
    const expected = monthly_payment.toFixed(2)
    expect(q('loan-payment-amount-note')?.textContent).toBe(
      `Your bank takes 640.00 a month. This schedule expects ${expected}. Check the rate or the balance.`
    )
    expect(q('loan-payment-day-note')?.textContent).toBe(
      'Your bank takes it on the 10th. The schedule says the 6th.'
    )
    expect(q('loan-payment-use-day')?.textContent).toBe('Use the 10th')

    q('loan-payment-use-day')!.click()
    await vi.waitFor(async () => {
      const loan = await apiGet<{ start_date: string }>(
        `/api/loans/${String(loanId)}`,
        'active',
        PROFILE
      )
      expect(loan.start_date).toBe('2026-03-10')
    })
    await vi.waitFor(() => {
      expect(q('loan-payment-day-note')).toBeNull()
    })
  })
})

describe("the loan's history on its page", () => {
  // The list sat open in the middle of the loan's page, in the way of What if (LoanPaymentPanel).
  // Now one line opens Month by month, where the Paid column and the review are.
  it('is one line with the count linked and the last date, and opens Month by month', async () => {
    const { loanId } = await seedLoanPayment({ paidThisMonth: true })
    await mountLoans(`#loans/${String(loanId)}`)
    await vi.waitFor(() => {
      expect(q('loan-payment-history-toggle')).not.toBeNull()
    })
    expect(all('loan-payment-history-row')).toHaveLength(0)
    expect(q('loan-payment-review')).toBeNull()
    q('loan-payment-history-toggle')!.click()
    await vi.waitFor(() => {
      expect(q('loans-schedule-table')).not.toBeNull()
    })
    expect(window.location.hash).toBe(`#loans/${String(loanId)}/schedule`)
    // Nothing to answer: no review card, and the Paid column has both payments.
    expect(q('loan-review-card')).toBeNull()
    const paid = all('loans-schedule-paid').map(
      (c) => c.querySelector('[data-paid]')?.getAttribute('data-paid') ?? ''
    )
    expect(paid.filter((kind) => kind === 'paid')).toHaveLength(2)
  })

  it('offers to review the payments the matcher found, and opens Month by month at the review', async () => {
    const { loanId } = await seedLoanPayment({ paidThisMonth: true })
    // One more of the bank's payments, on the schedule's amount, that nothing links yet.
    const stored = await apiGet<Parameters<typeof loanStatus>[0]>(
      `/api/loans/${String(loanId)}`,
      'active',
      PROFILE
    )
    const { monthly_payment } = loanStatus(stored, '2026-12-18')
    await apiPost(
      '/api/transactions',
      {
        description: 'NORTHWIND BANK LOAN 0091',
        amount: Math.round(monthly_payment * 100) / 100,
        type: 'expense',
        date: '2026-10-06',
      },
      PROFILE
    )
    await mountLoans(`#loans/${String(loanId)}`)
    await vi.waitFor(() => {
      expect(q('loan-payment-review')).not.toBeNull()
    })
    expect(squash(q('loan-payment-review')?.textContent)).toBe('Review 1 payment')
    q('loan-payment-review')!.click()
    await vi.waitFor(() => {
      expect(q('loan-review-card')).not.toBeNull()
    })
    expect(document.activeElement?.id).toBe('loan-review-head')
    expect(window.location.hash).toBe(`#loans/${String(loanId)}/schedule`)
  })
})

describe('in a household', () => {
  it("reads the loan's payment in the loan's own profile, not the active one", async () => {
    const db = await getDB()
    await db.add('profiles', { id: 2, name: 'Family', created_at: '2026-01-01T00:00:00.000Z' })
    setProfiles([
      { id: 1, name: 'Me' },
      { id: 2, name: 'Family' },
    ] as never)
    localStorage.setItem('selectedProfileIds', JSON.stringify([1, 2]))
    const { loanId } = await seedLoanPayment({ paidThisMonth: true, profileId: 2 })
    await mountLoans(`#loans/${String(loanId)}`)
    await vi.waitFor(() => {
      expect(q('loan-payment-panel')).not.toBeNull()
    })
    expect(squash(q('loan-payment-status')?.textContent)).toBe('Paid this month · 10 Dec')
    await vi.waitFor(() => {
      expect(squash(q('loan-payment-history-toggle')?.textContent)).toContain(
        '2 of 10 payments linked'
      )
    })

    // The page changes only the active profile's loans, so the note is said and the button is not.
    expect(q('loan-payment-day-note')).not.toBeNull()
    expect(q('loan-payment-use-day')).toBeNull()
  })
})
