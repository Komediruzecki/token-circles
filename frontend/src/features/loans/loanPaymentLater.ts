/**
 * "This is a loan payment" for a loan with a history: whether the payment goes to the loan's bill
 * (loanPaymentBinding.ts) or to the loan itself (POST /api/loans/:id/payments, as the review
 * links), and what has to be asked first.
 *
 * A bill is what the bank takes every month from here on. So it takes the months it has a date
 * for, and a loan with none gets one from a payment of the last two months that is newer than every
 * month linked, while its plan goes on (loanPaymentPlace.ts billMonths). An older one never adds a
 * bill: it would start with every month since missing. It goes to its month on the loan itself, as
 * does one the loan's bill has no open date for.
 *
 * One payment that is not about a month's amount, whose month is paid, or that is from before the
 * plan or after its end, is asked about: "What was it?" (LoanPaymentPicker). Nothing is written
 * until the answer, except the new bill when another payment takes the month at that very moment. Of
 * several at once, each that plainly is a month goes to it, the bill's or the loan's own; the others
 * are left for their own details.
 */
import { LOAN_HISTORY_MESSAGES } from '../../../../shared/loanHistory/schema'
import { paymentBillOf } from '../../../../shared/loanPayments'
import { ApiError } from '../../core/apiError'
import { asOneWrite } from '../../core/dataVersions'
import { isProposal, linkRun, readHistory } from './loanHistoryApi'
import {
  bindLoanPayment,
  BindRefusal,
  chargesOfLoan,
  payeeOf,
  payingOf,
  paymentShapeOf,
  plainBillHasDate,
} from './loanPaymentBinding'
import { onOtherLoansHistoryLine } from './loanPaymentCopy'
import { ABOUT_SHARE, billMonths, onSchedule, standingOf } from './loanPaymentPlace'
import type { LoanHistoryProposal, LoanPaymentRole } from '../../../../shared/loanHistory/types'
import type { HistoryLoan, LinkRequest } from './loanHistoryApi'
import type {
  BindRequest,
  BindResult,
  LoanPaymentSource,
  Paying,
  PickedLoan,
} from './loanPaymentBinding'
import type { PaymentCharge } from './loanPaymentCharges'
import type { Standing } from './loanPaymentPlace'

/** What the person says one payment was: which month's, or something else for the loan. */
export interface PaymentAnswer {
  role: LoanPaymentRole
  /** The month's due date, for an installment; the nearest one when left out. */
  due_date?: string
}

/** What a payment has to be asked about before it is linked. */
export interface PaymentQuestion {
  ask: Pick<Standing, 'dues' | 'before'>
}

const NOTHING: BindResult = { billId: null, linked: 0, leftOut: 0, toCheck: 0, early: 0 }

/** Whether a binding did what it could: linked it, or said why it waits. */
const settled = (r: BindResult) => r.linked + r.toCheck + r.early > 0

/** What a payment counts toward the loan: a kuna one its euros. */
const counted = (charge: PaymentCharge) => charge.counts ?? charge.amount
const counting = (charge: PaymentCharge) => ({ ...charge, amount: counted(charge) })

/** Links `links` to the loan itself, in one run. */
async function linkItself(loan: PickedLoan, links: LinkRequest[]): Promise<BindResult> {
  const { run_id } = await linkRun(loan, links)
  return { ...NOTHING, linked: links.length, runId: run_id, show: { run: run_id } }
}

const linkOf = (charge: PaymentCharge, role: LoanPaymentRole, due: string): LinkRequest => ({
  transaction_id: charge.id,
  due_date: due,
  role,
  amount: counted(charge),
  found_by: 'person',
})

/** Binds one payment, or answers what to ask about it. */
async function bindOne(
  request: BindRequest,
  answer: PaymentAnswer | undefined,
  paying: Paying,
  history: LoanHistoryProposal
): Promise<BindResult | PaymentQuestion> {
  const { loan, charge } = request
  const standing = standingOf(history, counting(charge))
  const billFits = billFitting(history, charge)
  if (standing.linked) {
    const rows = history.linked.filter((l) => l.transaction_id === charge.id)
    const there = rows.some((l) => l.source === 'loan' || onSchedule(history, l.due_date))
    return { ...NOTHING, already: true, ...(there ? { show: { charge: charge.id } } : {}) }
  }
  const own = paymentBillOf(paying.bills, loan.id)
  const theirs = paying.loan.get(charge.id)
  if (theirs) throw new BindRefusal(() => onOtherLoansHistoryLine(theirs.name))

  // A month from before the plan has no row on the schedule, so there is nothing to show.
  const toBill = async () => {
    const result = await bindLoanPayment({ ...request, billFits }, paying)
    return (result.linked > 0 || paying.bill.has(charge.id)) && standing.scheduled
      ? { ...result, show: { charge: charge.id } }
      : result
  }
  // A plain bill has it: that bill becomes the loan's payment, unless its amount says it is a fee or
  // an extra payment. The loan's own bill stays as it is.
  if (paying.bill.has(charge.id)) {
    const plain = paying.bills.find((b) => b.id === paying.bill.get(charge.id))
    if (own || !standing.sized || (plain && !billFits(plain.amount)))
      throw new BindRefusal(() => LOAN_HISTORY_MESSAGES.chargeTakenByBill)
    return toBill()
  }

  const toLoan = async (role: LoanPaymentRole, due_date: string) => ({
    ...(await linkItself(loan, [linkOf(charge, role, due_date)])),
    as: { role, due_date },
  })
  if (answer && answer.role !== 'installment') return toLoan(answer.role, charge.date)

  const nearest = standing.dues.at(0)
  // The loan has no plan to measure it against.
  if (!nearest) return toBill()
  if (answer || standing.plain) {
    const due = answer?.due_date ?? nearest.due_date
    // Less than a month's amount, answered as that month: a part of it, and no bill is that small.
    const part = answer?.due_date !== undefined && standing.share < 1 - ABOUT_SHARE
    const starts = !part && billMonths(history, [due]).length > 0
    // A bill places a payment by its day alone, so it takes the nearest date only.
    if (due === nearest.due_date && (own !== null || starts)) {
      // The plain bill its words find may have this month from another payment.
      if (!own && !answer && (await plainBillHasDate(paying, charge, billFits))) {
        const paid = { ...nearest, paid: { on: null, by: 'bill' as const } }
        return { ask: { dues: [paid, ...standing.dues.slice(1)], before: standing.before } }
      }
      const result = await toBill()
      if (settled(result)) return result
      if (own === null) {
        // That bill is the loan's now, and may have the month from another payment since.
        const history = await historyOf(loan)
        const now = history ? standingOf(history, counting(charge)) : standing
        if (now.linked) return { ...result, linked: 1, leftOut: 0, show: { charge: charge.id } }
        if (!now.open && !answer) return { ask: { dues: now.dues, before: now.before } }
        // Undo wouldn't take the bill back.
        return { ...(await toLoan('installment', due)), runId: undefined }
      }
    }
    return toLoan('installment', due)
  }
  // The loan's bill knows how its date was paid: by autopay or outside the app, the bank's own
  // payment takes that one's place.
  if (standing.fits && nearest.paid?.by === 'bill') {
    const result = await toBill()
    if (settled(result)) return result
  }
  return { ask: { dues: standing.dues, before: standing.before } }
}

/** Whether a plain bill of an amount can be the loan's: its amount can be an installment's. */
const billFitting =
  (history: LoanHistoryProposal, { date }: PaymentCharge) =>
  (amount: number): boolean =>
    standingOf(history, { id: 0, date, amount }).sized

interface Placed {
  one: PaymentCharge
  standing: Standing
  due: string
}

/** Whether `a` is more plainly a month's payment than `b`: nearer its amount, then its day. */
const closer = (a: Placed, b: Placed) =>
  a.standing.off - b.standing.off || a.standing.apart - b.standing.apart

/** This many payments of one amount are what the bank takes, though the schedule says another. */
const USUAL_COUNT = 3
/** From this share of the installment on: under it they are a premium or a fee of every month. */
const USUAL_LEAST = 0.5

/** The amount most of `charges` share, when enough of them do. */
function usualAmount(charges: readonly PaymentCharge[]): number | null {
  const { amount } = paymentShapeOf(charges)
  return charges.filter((one) => one.amount === amount).length >= USUAL_COUNT ? amount : null
}

/**
 * Binds several payments: each that plainly is a month, one a month, to the bill where it has or can
 * start with that date, else to the loan itself. A month is plain by its amount too when most of
 * them share it, and any amount is when the loan was just added from them (`answer`). The others are
 * counted, for their own details.
 */
async function bindSeveral(
  { loan }: BindRequest,
  answer: PaymentAnswer | undefined,
  charges: readonly PaymentCharge[],
  paying: Paying,
  history: LoanHistoryProposal
): Promise<BindResult> {
  const own = paymentBillOf(paying.bills, loan.id)
  const placed: Placed[] = charges.map((one) => {
    const standing = standingOf(history, counting(one))
    return { one, standing, due: standing.dues.at(0)?.due_date ?? '' }
  })
  const there = placed.filter(({ standing }) => standing.linked)
  const usual = usualAmount(charges)
  const isMonth = ({ one, standing }: Placed) =>
    standing.plain ||
    (standing.open &&
      (answer !== undefined ||
        (standing.sized && standing.share >= USUAL_LEAST && one.amount === usual)))
  const months = new Map<string, Placed>()
  for (const p of placed) {
    const { one, standing, due } = p
    if (standing.linked || paying.loan.has(one.id) || paying.bill.has(one.id)) continue
    // A date the bill paid by autopay or outside the app is the bank's own payment's to take.
    const onBill = own !== null && standing.fits && standing.dues.at(0)?.paid?.by === 'bill'
    if (!isMonth(p) && !onBill) continue
    const best = months.get(due)
    if (!best || closer(p, best) < 0) months.set(due, p)
  }
  // A plain bill that has some of them becomes the loan's payment, as with one.
  const billFits = billFitting(history, charges.at(-1)!)
  const canBeTheLoans = (id: number) => {
    const bill = paying.bills.find((b) => b.id === id)
    return bill !== undefined && (bill.loan_id ?? null) === null && billFits(bill.amount)
  }
  const plainBills = placed.filter(
    ({ one, standing }) =>
      own === null &&
      standing.sized &&
      paying.bill.has(one.id) &&
      canBeTheLoans(paying.bill.get(one.id)!)
  )
  const start = new Set(billMonths(history, [...months.keys()]))
  const forBill = [
    ...plainBills,
    ...[...months.values()].filter(
      ({ due }) => own !== null || plainBills.length > 0 || start.has(due)
    ),
  ].map(({ one }) => one)

  let bill = NOTHING
  if (forBill.length > 0) {
    const [charge, ...others] = [...forBill].reverse() as [PaymentCharge, ...PaymentCharge[]]
    bill = await bindLoanPayment({ loan, charge, others, billFits }, paying)
  }
  // What the bill has no open date for goes to its month on the loan itself, once the plan has begun.
  const left = new Set(bill.left)
  const begun = history.due.length > 0
  const rest = [...months.values()].filter(
    ({ one }) => begun && (left.has(one.id) || !forBill.includes(one))
  )
  // A plain bill brought its own payments along: a month one of them paid is not paid again.
  const brought = own === null && bill.billId !== null
  const now = brought && rest.length > 0 ? ((await historyOf(loan)) ?? history) : history
  const links = rest
    .filter(({ one }) => standingOf(now, counting(one)).open)
    .map(({ one, due }) => linkOf(one, 'installment', due))
  const itself = links.length > 0 ? await linkItself(loan, links) : NOTHING
  // Those already on the plain bill that is the loan's now are linked, with no new link.
  const converted = new Set(
    placed
      .filter(({ one }) => brought && paying.bill.get(one.id) === bill.billId)
      .map(({ one }) => one.id)
  )
  const linked = bill.linked + converted.size + itself.linked
  const taken = placed.filter(
    ({ one, standing }) =>
      !standing.linked &&
      !converted.has(one.id) &&
      (paying.loan.has(one.id) || paying.bill.has(one.id))
  ).length
  const onBill = new Set([...converted, ...(bill.done ?? [])])
  const shown = placed
    .filter(({ one, standing }) => onBill.has(one.id) && standing.scheduled)
    .at(-1)
  return {
    ...bill,
    linked,
    leftOut: bill.early,
    taken,
    unclear: charges.length - there.length - linked - taken - bill.early - bill.toCheck,
    show: itself.show ?? (shown && { charge: shown.one.id }),
    // Undo takes back the loan's own run, so it is offered only when that is all that was written.
    ...(!brought && onBill.size === 0 && itself.runId ? { runId: itself.runId } : {}),
  }
}

/** What both runtimes answer for a loan deleted meanwhile, with a 404 too: in English in each. */
const LOAN_GONE = 'Loan not found'

/** The loan's history; null from a server without that route, which answers 404 or something else. */
async function historyOf(loan: HistoryLoan): Promise<LoanHistoryProposal | null> {
  try {
    const history: unknown = await readHistory(loan)
    return isProposal(history) ? history : null
  } catch (err) {
    if (err instanceof ApiError && err.status === 404 && err.message !== LOAN_GONE) return null
    throw err
  }
}

/**
 * Binds what the source brings to `loan`, or answers what to ask about a single payment. One write to
 * the rest of the app: read again in the middle, the bills would link payments by themselves.
 */
export const bindPayments = (
  request: BindRequest,
  answer?: PaymentAnswer
): Promise<BindResult | PaymentQuestion> => asOneWrite(() => bindNow(request, answer))

async function bindNow(
  request: BindRequest,
  answer?: PaymentAnswer
): Promise<BindResult | PaymentQuestion> {
  const { loan, charge } = request
  if (charge.profile_id !== loan.profile_id) throw new Error('The loan is of another profile.')
  const charges = chargesOfLoan(loan, [charge, ...(request.others ?? [])])
  const [history, paying] = await Promise.all([historyOf(loan), payingOf(loan.profile_id)])
  // An older server: the bill's way, as before a loan had a history.
  if (!history) return bindLoanPayment(request, paying)
  return charges.length === 1
    ? bindOne(request, answer, paying, history)
    : bindSeveral(request, answer, charges, paying, history)
}

/**
 * The picker's source for charges: `charge` the one picked, `others` the same payment's earlier
 * ones. The payee is `payee` when given (the scan's name for the find), else the charge's own text.
 */
export function chargesSource(
  charge: PaymentCharge,
  others: readonly PaymentCharge[] = [],
  payee?: string
): LoanPaymentSource {
  const all = chargesOfLoan({ id: 0, name: '', profile_id: charge.profile_id }, [charge, ...others])
  return {
    payee: payeeOf(charge, payee),
    amount: paymentShapeOf(all).amount,
    firstDate: all[0]?.date ?? charge.date,
    profileId: charge.profile_id,
    on: all.length === 1 ? charge.date : undefined,
    bind: (loan, answer) => bindPayments({ loan, charge, others }, answer),
  }
}
