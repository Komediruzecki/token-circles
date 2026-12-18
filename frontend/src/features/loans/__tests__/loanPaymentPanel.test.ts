/**
 * The Loans page reads a loan's bound payment (LoanPaymentPanel.tsx boundPaymentOf) in the loan's
 * own profile: its bills, then the payments of the bill that names it. Cloud scopes both reads to
 * X-Profile-Id, so a read in the active profile would miss another profile's loan payment.
 * Invented names and amounts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiGet } from '../../../core/api'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { boundPaymentOf } from '../LoanPaymentPanel'

vi.mock('../../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiGet: vi.fn(),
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
        { id: 9, name: 'Car loan', amount: 640, profile_id: 2, loan_id: 3, is_active: 1 },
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
