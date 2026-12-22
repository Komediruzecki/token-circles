/**
 * A loan's bound payment on the Loans page (shared/loanPayments.ts): the bill that names the loan,
 * read in the loan's own profile, and its paid occurrences as the loan's payment history.
 *
 * - `LoanPaymentStatus`, on the overview card: "Paid this month · 10 Jan" or "Not seen yet".
 * - `LoanPaymentPanel`, on the loan's page: that status, the bank's amount and day against the
 *   schedule's, with "Use the 10th" to move the schedule's payment day, then the loan's history
 *   in one line ("30 of 31 payments linked · last on 5 Dec 2026") that opens Month by month, and
 *   "Review 21 payments" when the matcher has some to answer, which opens it at the review.
 *
 * The history is read on the loan's page only (LoanDetail's createLoanHistory), never on the
 * overview. Nothing shows for a loan with no bound payment and nothing linked or to review. The
 * reads follow the bills, loans and transactions counters, so a payment linked anywhere in the app
 * shows here without a reload. They hold nothing up: while one is under way the page stays, with
 * the loan's last answer.
 */
import { createResource, Show } from 'solid-js'
import {
  bankAmountOf,
  bankDayFrom,
  checkAgainstSchedule,
  dayOrdinal,
  paidThisMonth,
  paymentBillOf,
  startDateOnDay,
} from '../../../../shared/loanPayments'
import { answered } from '../../core/answered'
import { apiGet, apiPut, listRows, showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { entityVersion, sharedRead } from '../../core/dataVersions'
import { localToday } from '../../utils/period'
import styles from './LoanPayment.module.css'
import {
  amountMismatchLine,
  dayMismatchLine,
  NOT_SEEN_YET,
  paidThisMonthLine,
  useDayLabel,
} from './loanPaymentCopy'
import { panelParts, reviewCount, reviewLabel } from './loanReview'
import type { LoanPaymentBill, LoanPaymentRow } from '../../../../shared/loanPayments'
import type { LoanHistory } from './loanHistoryApi'

/** A loan as the panel reads it. */
export interface PanelLoan {
  id: number
  name: string
  profile_id: number
  start_date: string
  /** The payment the schedule expects next; 0 once repaid. */
  monthly_payment: number
}

type Bill = LoanPaymentBill & { profile_id?: number }

export interface BoundPayment {
  bill: Bill
  payments: LoanPaymentRow[]
}

/** The profile's bills, one read for every card asking between the same two writes. */
function billsOf(profileId: number): Promise<Bill[]> {
  return sharedRead(
    `/api/bills#loan-payments:${String(profileId)}`,
    String(profileId),
    ['bills', 'transactions'],
    async () => {
      const rows = listRows<Bill>(await apiGet('/api/bills', 'active', { profileId }))
      return rows.filter((bill) => bill.profile_id === undefined || bill.profile_id === profileId)
    }
  )
}

/** The loan's bound payment and its paid occurrences, or null when it has none. */
export async function boundPaymentOf(loan: PanelLoan): Promise<BoundPayment | null> {
  const bill = paymentBillOf(await billsOf(loan.profile_id), loan.id)
  if (!bill) return null
  const path = `/api/bills/${String(bill.id)}/payments`
  // One read for the list, the loan's card and its page between the same two writes.
  const reply = await sharedRead(
    `${path}#loan-payments`,
    String(loan.profile_id),
    ['bills', 'transactions'],
    () => apiGet<{ payments?: LoanPaymentRow[] }>(path, 'active', { profileId: loan.profile_id })
  )
  return { bill, payments: reply.payments ?? [] }
}

/** Each loan's last answer, so its line stands from the first frame when it is drawn again. */
const lastAnswers = new Map<string, BoundPayment | null>()

const keyOf = (loan: PanelLoan) => `${String(loan.profile_id)}|${String(loan.id)}`

/** Reads the loan's bound payment and remembers it. A read that fails keeps the last answer. */
async function readBound(loan: PanelLoan): Promise<BoundPayment | null> {
  const key = keyOf(loan)
  try {
    const bound = await boundPaymentOf(loan)
    lastAnswers.set(key, bound)
    return bound
  } catch (err) {
    console.error('Failed to read the payment of loan', loan.id, err)
    return lastAnswers.get(key) ?? null
  }
}

/** How long a list with a loan not read before waits for the payment lines of its cards. */
const LINES_WAIT_MS = 1000

/**
 * The payment lines of loans about to be drawn for the first time, so a card is drawn with its
 * line: a moment later the line would push the card's figures down. Never long: a read that takes
 * LINES_WAIT_MS or more adds its line when it comes.
 */
export async function paymentLinesOf(loans: readonly PanelLoan[]): Promise<void> {
  const unread = loans.filter((loan) => !lastAnswers.has(keyOf(loan)))
  if (unread.length === 0) return
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    Promise.all(unread.map(readBound)),
    new Promise<void>((resolve) => (timer = setTimeout(resolve, LINES_WAIT_MS))),
  ])
  clearTimeout(timer)
}

/** The loan's bound payment, read again after a write: null while it has none, or none is read. */
function createBoundPayment(loan: () => PanelLoan): () => BoundPayment | null {
  const [read] = createResource(
    () => {
      const l = loan()
      return [
        l.id,
        l.profile_id,
        entityVersion('bills'),
        entityVersion('transactions'),
        entityVersion('loans'),
      ].join('|')
    },
    async () => {
      const asked = loan()
      return { key: keyOf(asked), bound: await readBound(asked) }
    }
  )
  // Without suspending (core/answered.ts): every card and the loan's page used to put "Loading..."
  // in the page's place until the bank's payments were read, on each visit and each way back.
  return () => {
    const key = keyOf(loan())
    const answer = answered(read)
    return (answer?.key === key ? answer.bound : lastAnswers.get(key)) ?? null
  }
}

function StatusLine(props: { payments: readonly LoanPaymentRow[] }) {
  const paid = () => paidThisMonth(props.payments, localToday())
  return (
    <span
      class={styles.status}
      classList={{ [styles.statusPaid]: paid() !== null, [styles.statusOpen]: paid() === null }}
      data-test-id="loan-payment-status"
    >
      <Show
        when={paid()}
        fallback={
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="2" />
          </svg>
        }
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </Show>
      {paid() ? paidThisMonthLine(paid()!) : NOT_SEEN_YET}
    </span>
  )
}

/** The overview card's line: whether this month's payment was seen. */
export function LoanPaymentStatus(props: { loan: PanelLoan }) {
  const bound = createBoundPayment(() => props.loan)
  return <Show when={bound()}>{(b) => <StatusLine payments={b().payments} />}</Show>
}

export interface LoanPaymentPanelProps {
  loan: PanelLoan
  /** Whether the person may change the loan: "Use the 10th" is a change. */
  canWrite: boolean
  /** Money to the cent, in the page's currency. */
  money: (amount: number) => string
  /** The loan's history, read once on its page. */
  history?: LoanHistory
  /** Opens Month by month, at the review when `review` is set. */
  onOpenSchedule?: (review: boolean) => void
  /** The review is on the screen already (Month by month): no button to open it. */
  reviewShown?: boolean
}

/** The loan page's section about the payment the bank takes. */
export function LoanPaymentPanel(props: LoanPaymentPanelProps) {
  const bound = createBoundPayment(() => props.loan)
  const proposal = () => props.history?.latest() ?? null
  const toReview = () => {
    const p = proposal()
    return p && props.canWrite && !props.reviewShown ? reviewCount(p) : 0
  }
  /** The history's line shows once something is linked, or the loan has its bill. */
  const showsLine = () => {
    const p = proposal()
    return p !== null && p.counts.due > 0 && (p.counts.linked > 0 || Boolean(bound()))
  }
  /** A loan with its bill will have the line: its place is held while the history is first read. */
  const holdsLine = () =>
    props.history?.latest() === undefined &&
    (props.history?.loading() ?? false) &&
    Boolean(bound())

  const check = () => {
    const b = bound()
    if (!b) return null
    return checkAgainstSchedule(
      { amount: bankAmountOf(b.bill, b.payments), day: bankDayFrom(b.bill, b.payments) },
      { amount: props.loan.monthly_payment, startDate: props.loan.start_date }
    )
  }

  // "Use the 31st" only where the first payment's month has the 31st: startDateOnDay clamps to
  // the month's last day, and the schedule would still say another day.
  const landsOn = (day: number | null) =>
    day !== null && Number(startDateOnDay(props.loan.start_date, day).slice(8, 10)) === day

  // Only the day of the first payment's date moves, so every month of the schedule stays.
  const useBankDay = async (day: number) => {
    const moved = startDateOnDay(props.loan.start_date, day)
    if (!moved || !landsOn(day)) return
    try {
      await apiPut(
        `/api/loans/${String(props.loan.id)}`,
        { start_date: moved },
        { profileId: props.loan.profile_id }
      )
      showToast(
        `The schedule's payments are on the ${dayOrdinal(Number(moved.slice(8, 10)))} now.`,
        'success'
      )
    } catch (err) {
      showToast(plainMessage(err, "Couldn't move the payment day. Try again."), 'error')
    }
  }

  return (
    <Show when={bound() || showsLine() || toReview() > 0}>
      <section
        class={styles.payment}
        aria-label="The payment your bank takes"
        data-test-id="loan-payment-panel"
      >
        <Show when={bound()}>{(b) => <StatusLine payments={b().payments} />}</Show>
        <Show when={check() && amountMismatchLine(check()!)}>
          {(line) => (
            <p class={styles.note} data-test-id="loan-payment-amount-note">
              {line()}
            </p>
          )}
        </Show>
        <Show when={check() && dayMismatchLine(check()!)}>
          {(line) => (
            <div class={styles.noteRow}>
              <p class={styles.note} data-test-id="loan-payment-day-note">
                {line()}
              </p>
              <Show when={props.canWrite && landsOn(check()!.bankDay)}>
                <button
                  type="button"
                  class={styles.useDay}
                  data-test-id="loan-payment-use-day"
                  onClick={() => void useBankDay(check()!.bankDay!)}
                >
                  {useDayLabel(check()!.bankDay!)}
                </button>
              </Show>
            </div>
          )}
        </Show>
        {/* The history in one line that opens Month by month: open in place, the list sat in the
              middle of the page, in the way of What if. */}
        <Show when={showsLine() || toReview() > 0 || holdsLine()}>
          <div class={styles.historyBar}>
            <Show when={holdsLine()}>
              <div class={styles.historyHeld} data-test-id="loan-payment-history-held" />
            </Show>
            <Show when={showsLine()}>
              <button
                type="button"
                class={styles.historyToggle}
                data-test-id="loan-payment-history-toggle"
                onClick={() => props.onOpenSchedule?.(false)}
              >
                <span>
                  {panelParts(proposal()!).head}
                  <Show when={panelParts(proposal()!).last}>
                    {(last) => (
                      <>
                        {' · last on '}
                        <span class={styles.nowrap}>{last()}</span>
                      </>
                    )}
                  </Show>
                </span>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </button>
            </Show>
            <Show when={toReview() > 0}>
              <button
                type="button"
                class={styles.review}
                data-test-id="loan-payment-review"
                onClick={() => props.onOpenSchedule?.(true)}
              >
                {reviewLabel(toReview())}
              </button>
            </Show>
          </div>
        </Show>
      </section>
    </Show>
  )
}
