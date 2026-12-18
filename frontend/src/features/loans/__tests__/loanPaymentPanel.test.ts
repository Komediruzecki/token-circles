/**
 * The Loans page reads a loan's bound payment (LoanPaymentPanel.tsx boundPaymentOf) in the loan's
 * own profile: its bills, then the payments of the bill that names it. Cloud scopes both reads to
 * X-Profile-Id, so a read in the active profile would miss another profile's loan payment.
 * Invented names and amounts.
 */
import { createComponent, render } from 'solid-js/web'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiGet, apiPut } from '../../../core/api'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { boundPaymentOf, LoanPaymentPanel } from '../LoanPaymentPanel'

vi.mock('../../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiGet: vi.fn(),
  apiPut: vi.fn(async () => ({ ok: true })),
  showToast: vi.fn(),
}))

const LOAN = {
  id: 3,
  name: 'Car loan',
  profile_id: 2,
  start_date: '2026-03-06',
  monthly_payment: 567.8,
}

beforeEach(() => {
  __resetDataVersionsForTest()
  vi.mocked(apiGet).mockReset()
  vi.mocked(apiGet).mockImplementation(async (path: string) => {
    if (path === '/api/bills') {
      return [
        { id: 7, name: 'Water', amount: 30, profile_id: 2, loan_id: null },
        {
          id: 9,
          name: 'Car loan',
          amount: 640,
          day_of_month: 10,
          profile_id: 2,
          loan_id: 3,
          is_active: 1,
        },
      ]
    }
    if (path === '/api/bills/9/payments') {
      return {
        payments: [
          {
            occurrence: '2026-12-10',
            paid_date: '2026-12-10',
            amount: 640,
            kind: 'confirmed',
            transaction_id: 41,
          },
        ],
      }
    }
    throw new Error(`unexpected read ${path}`)
  })
})

describe("a loan's bound payment", () => {
  it("is read in the loan's own profile", async () => {
    const bound = await boundPaymentOf(LOAN)
    expect(bound?.bill.id).toBe(9)
    expect(bound?.payments).toHaveLength(1)
    expect(vi.mocked(apiGet).mock.calls).toEqual([
      ['/api/bills', 'active', { profileId: 2 }],
      ['/api/bills/9/payments', 'active', { profileId: 2 }],
    ])
  })

  it('is nothing for a loan no bill names', async () => {
    expect(await boundPaymentOf({ ...LOAN, id: 4 })).toBeNull()
    expect(vi.mocked(apiGet).mock.calls).toEqual([['/api/bills', 'active', { profileId: 2 }]])
  })
})

describe('Use the 10th', () => {
  it("moves the day of the loan's first payment, in the loan's own profile", async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const dispose = render(
      () =>
        createComponent(LoanPaymentPanel, {
          loan: LOAN,
          canWrite: true,
          money: (amount: number) => amount.toFixed(2),
        }),
      host
    )
    const button = await vi.waitFor(() => {
      const found = host.querySelector<HTMLElement>('[data-test-id="loan-payment-use-day"]')
      expect(found).not.toBeNull()
      return found!
    })
    expect(button.textContent).toBe('Use the 10th')
    button.click()
    await vi.waitFor(() => {
      expect(vi.mocked(apiPut)).toHaveBeenCalledWith(
        '/api/loans/3',
        { start_date: '2026-03-10' },
        { profileId: 2 }
      )
    })
    dispose()
    host.remove()
  })
})

describe('Use the 31st', () => {
  it("is not offered when the schedule's first month has no 31st, and the note still says so", async () => {
    vi.mocked(apiGet).mockImplementation(async (path: string) => {
      if (path === '/api/bills') {
        return [
          {
            id: 9,
            name: 'Car loan',
            amount: 640,
            due_date: '2026-12-31',
            day_of_month: 31,
            profile_id: 2,
            loan_id: 3,
            is_active: 1,
          },
        ]
      }
      if (path === '/api/bills/9/payments') return { payments: [] }
      throw new Error(`unexpected read ${path}`)
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const dispose = render(
      () =>
        createComponent(LoanPaymentPanel, {
          loan: { ...LOAN, start_date: '2026-02-06' },
          canWrite: true,
          money: (amount: number) => amount.toFixed(2),
        }),
      host
    )
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="loan-payment-day-note"]')?.textContent).toBe(
        'Your bank takes it on the 31st. The schedule says the 6th.'
      )
    })
    expect(host.querySelector('[data-test-id="loan-payment-use-day"]')).toBeNull()
    dispose()
    host.remove()
  })
})

describe("the bank's day on the loan's page", () => {
  it('is the day the bank took the payments on, not the day a converted bill kept', async () => {
    vi.mocked(apiGet).mockImplementation(async (path: string) => {
      if (path === '/api/bills') {
        return [
          {
            id: 9,
            name: 'Mortgage',
            amount: 640,
            due_date: '2026-01-01',
            day_of_month: 1,
            profile_id: 2,
            loan_id: 3,
            is_active: 1,
          },
        ]
      }
      if (path === '/api/bills/9/payments') {
        return {
          payments: [
            {
              occurrence: '2026-11-01',
              paid_date: '2026-11-03',
              amount: 640,
              kind: 'confirmed',
              transaction_id: 40,
            },
            {
              occurrence: '2026-12-01',
              paid_date: '2026-12-03',
              amount: 640,
              kind: 'confirmed',
              transaction_id: 41,
            },
          ],
        }
      }
      throw new Error(`unexpected read ${path}`)
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const dispose = render(
      () =>
        createComponent(LoanPaymentPanel, {
          loan: { ...LOAN, start_date: '2026-03-01' },
          canWrite: true,
          money: (amount: number) => amount.toFixed(2),
        }),
      host
    )
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="loan-payment-day-note"]')?.textContent).toBe(
        'Your bank takes it on the 3rd. The schedule says the 1st.'
      )
    })
    expect(host.querySelector('[data-test-id="loan-payment-use-day"]')?.textContent).toBe(
      'Use the 3rd'
    )
    dispose()
    host.remove()
  })
})
