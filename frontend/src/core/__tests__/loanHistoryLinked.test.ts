import { describe, expect, it } from 'vitest'
import { proposeLoanHistory } from '../../../../shared/loanHistory/match'
import type { HistoryCharge, LoanHistoryProposal } from '../../../../shared/loanHistory/types'

// What the review offers beside a linked row (review of #942): "Add to the plan" for an extra
// payment or a fee the plan does not have on its day, worked out where a question's add_to_plan
// is. Invented bank, amounts and dates.

describe('a linked extra payment or fee the plan does not have', () => {
  // Invented: a loan with one extra payment in its plan, and three rows linked by the person.
  const charge = (id: number, date: string, amount: number): HistoryCharge => ({
    id,
    date,
    type: 'expense',
    description: 'BRIGHTWATER BANK 0274',
    amount,
    account_id: 1,
  })
  const linkedRow = (id: number, date: string, role: 'extra' | 'fee', amount: number) => ({
    id,
    transaction_id: id,
    due_date: date,
    role,
    amount,
    run_id: `run-${String(id)}`,
  })
  const answer = (prepayments: { month: number; amount: number; paid_on: string }[]) =>
    proposeLoanHistory({
      loan: {
        id: 1,
        principal: 148320,
        interest_rate: 0,
        term_months: 360,
        start_date: '2024-07-06',
        prepayments,
        fees: [{ id: 1, date: '2025-03-02', amount: 9.5, note: null }],
      },
      today: '2026-12-22',
      charges: [
        charge(1, '2025-02-17', 1800),
        charge(2, '2025-09-10', 640),
        charge(3, '2025-03-04', 9.5),
        charge(4, '2025-05-21', 12),
      ],
      loanPayments: [
        linkedRow(1, '2025-02-17', 'extra', 1800),
        linkedRow(2, '2025-09-10', 'extra', 640),
        linkedRow(3, '2025-03-04', 'fee', 9.5),
        linkedRow(4, '2025-05-21', 'fee', 12),
      ],
      billPayments: [],
      decisions: [],
    })
  it('is offered Add to the plan until the plan has one on its day', () => {
    const offered = (p: LoanHistoryProposal) =>
      Object.fromEntries(p.linked.map((l) => [l.transaction_id, l.add_to_plan]))
    expect(offered(answer([]))).toEqual({ 1: true, 2: true, 3: false, 4: true })
    expect(offered(answer([{ month: 8, amount: 1800, paid_on: '2025-02-17' }]))).toEqual({
      1: false,
      2: true,
      3: false,
      4: true,
    })
  })
})
