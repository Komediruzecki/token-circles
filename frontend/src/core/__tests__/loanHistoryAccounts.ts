import { addDays } from '../../../../shared/calendarMonths'
import { proposeLoanHistory } from '../../../../shared/loanHistory/match'
import { amortizeLoan } from '../../../../shared/loanSchedule'
import type { HistoryLoan } from '../../../../shared/loanHistory/match'
import type { HistoryCharge, LoanHistoryProposal } from '../../../../shared/loanHistory/types'

// An invented loan and the rows of an invented person, for the tests of what the loan's payment
// review offers (loanHistoryWords, loanHistoryLeftOver). Invented holder, bank, shops and amounts,
// on a fixed clock.

export const TODAY = '2026-12-21'
export const HOLDER = 'Iva Uzorak'
export const LOAN = {
  id: 1,
  principal: 96000,
  interest_rate: 3.1,
  start_date: '2024-02-06',
  term_months: 240,
}
export const DUE = amortizeLoan(LOAN).rows.filter((row) => row.date <= TODAY)
export const SHOPS = [
  'Namirnice',
  'Pekara',
  'Gorivo',
  'Ljekarna',
  'Kino',
  'Rucak',
  'Knjige',
  'Odjeca',
  'Parking',
]

export interface Row extends HistoryCharge {
  /** The month of the plan it paid; null for a row that has nothing to do with the loan. */
  month: number | null
}

let lastId = 0
export const row = (
  date: string,
  who: string | null,
  what: string | null,
  amount: number,
  month: number | null = null,
  more: Partial<Row> = {}
): Row => {
  lastId += 1
  return {
    id: lastId,
    date,
    type: 'expense',
    beneficiary: who,
    description: what,
    amount: Math.round(amount * 100) / 100,
    account_id: 1,
    category_id: month === null ? 1 + (lastId % 5) : 9,
    month,
    ...more,
  }
}

/** Everyday rows between the due dates, `a month` of them, as `text` writes the nth. */
export const everyday = (
  aMonth: number,
  text: (n: number) => [who: string | null, what: string | null]
): Row[] =>
  DUE.flatMap((due, m) =>
    Array.from({ length: aMonth }, (_, k) => {
      const n = m * aMonth + k
      const [who, what] = text(n)
      return row(addDays(due.date, 2 + (n % 25)), who, what, 3 + ((n * 37) % 900) / 10)
    })
  )
export const shopping = (who: string | null, aMonth = 8) =>
  everyday(aMonth, (n) => [who, SHOPS[n % SHOPS.length]!])

/**
 * One larger row a month near the due date, two fifths of the installment: a charge in the payee's
 * words at such an amount is offered for a month nothing paid.
 */
export const larger = (text: (month: number) => [who: string | null, what: string | null]): Row[] =>
  DUE.map((due) => row(addDays(due.date, 2), ...text(due.month), due.payment * 0.4))

/** The loan's payments, one a month, as `text` writes month m's: `share` of the plan's installment. */
export const paid = (
  text: (month: number) => [who: string | null, what: string | null],
  share = 1
): Row[] => DUE.map((due) => row(due.date, ...text(due.month), due.payment * share, due.month))

export const links = (rows: readonly Row[]) =>
  rows.map((r, i) => ({
    id: i + 1,
    transaction_id: r.id,
    due_date: DUE.find((due) => due.month === r.month)!.date,
    role: 'installment' as const,
    amount: r.amount,
    run_id: 'r1',
  }))

export function propose(
  charges: readonly Row[],
  linked: readonly Row[],
  payeePattern?: string,
  more: Partial<HistoryLoan> = {}
) {
  return proposeLoanHistory({
    loan: { ...LOAN, ...more },
    today: TODAY,
    charges,
    loanPayments: links(linked),
    billPayments: [],
    decisions: [],
    payeePattern: payeePattern ?? null,
  })
}

export const offered = (p: LoanHistoryProposal) => [
  ...p.found,
  ...p.questions.flatMap((q) => q.links),
]
/** The offered rows that have nothing to do with the loan, by their texts. */
export const unrelated = (p: LoanHistoryProposal, charges: readonly Row[]) => {
  const byId = new Map(charges.map((r) => [r.id, r]))
  return offered(p)
    .map((l) => byId.get(l.transaction_id)!)
    .filter((r) => r.month === null)
    .map((r) => [r.beneficiary, r.description].filter(Boolean).join(' · '))
}
/** The months whose own payment is offered for them. */
export const months = (p: LoanHistoryProposal, charges: readonly Row[]) => {
  const byId = new Map(charges.map((r) => [r.id, r]))
  const month = new Map(DUE.map((due) => [due.date, due.month]))
  return new Set(
    offered(p)
      .filter((l) => byId.get(l.transaction_id)!.month === month.get(l.due_date))
      .map((l) => month.get(l.due_date))
  )
}
