/**
 * "Pick a payment" for a month of a loan nothing pays: the loan's profile's expenses and transfers
 * from a month before its due date to a month after, nearest the date first, under the month's due
 * date and installment to compare them with. A press on one links it at once (LoanReview.tsx), with
 * Undo in the toast. Those already linked to the loan are left out; one that pays a bill or another
 * loan is refused by the route, which says so.
 */
import { createMemo, createResource, createSignal, For, Match, Show, Switch } from 'solid-js'
import { Portal } from 'solid-js/web'
import { dayNumber } from '../../../../shared/calendarMonths'
import { formatDate } from '../../../../shared/dateFormat'
import { answered } from '../../core/answered'
import { apiGet, listRows } from '../../core/api'
import { useSheetViewport } from '../../core/visualViewport'
import { WORDS } from '../../core/words.messages'
import { dialogFocus } from '../../utils/dialogFocus'
import { pressBeside } from '../../utils/pressBeside'
import shell from '../redesignShell/RedesignShell.module.css'
import { LOAN_PAYMENT } from './loanPayment.messages'
import { pickWindow } from './loanReview'
import { LOAN_REVIEW } from './loanReview.messages'
import styles from './LoanReview.module.css'
import type { HistoryLoan } from './loanHistoryApi'
import type { ReviewNames } from './loanReview'

interface Charge {
  id: number
  date: string
  type: string
  description?: string | null
  beneficiary?: string | null
  amount: number
  amount_local?: number | null
  account_id?: number | null
}

/** How many the list shows before "Show more". */
const FIRST = 12

interface Props {
  loan: HistoryLoan
  dueDate: string
  /** The month's installment: the plan's, else the nearest one paid (loanReview.ts outsideAmount). */
  expected: number
  names: ReviewNames
  exclude: ReadonlySet<number>
  onPick: (charge: { id: number; amount: number }) => void
  onClose: () => void
}

const amountOf = (c: Charge) => Math.round(Math.abs(c.amount_local ?? c.amount) * 100) / 100
const textOf = (c: Charge) =>
  [c.beneficiary, c.description]
    .filter((t): t is string => typeof t === 'string' && t.trim() !== '')
    .map((t) => t.trim())
    .filter((t, i, all) => all.indexOf(t) === i)
    .join(' · ') || LOAN_REVIEW.noDescription

export function LoanPickPayment(props: Props) {
  useSheetViewport(() => true, { overPages: true })
  const [shown, setShown] = createSignal(FIRST)
  const [charges, { refetch }] = createResource(
    () => props.dueDate,
    async (due): Promise<Charge[] | null> => {
      const { from, to } = pickWindow(due)
      try {
        const rows = listRows<Charge>(
          await apiGet(`/api/transactions?startDate=${from}&endDate=${to}&limit=500`, 'active', {
            profileId: props.loan.profile_id,
          })
        )
        return rows
      } catch (err) {
        console.error('Failed to read the transactions near a due date', err)
        return null
      }
    }
  )
  /** The payments read, null when they could not be; undefined until then (core/answered.ts). */
  const read = () => answered(charges)
  const nearest = createMemo(() => {
    const at = dayNumber(props.dueDate)
    return (read() ?? [])
      .filter((c) => (c.type === 'expense' || c.type === 'transfer') && !props.exclude.has(c.id))
      .sort(
        (a, b) =>
          Math.abs(dayNumber(a.date.slice(0, 10)) - at) -
            Math.abs(dayNumber(b.date.slice(0, 10)) - at) || a.id - b.id
      )
  })

  return (
    <Portal>
      <div
        class={shell.modalOverlay}
        {...pressBeside(() => {
          props.onClose()
        })}
      >
        <div
          ref={(el) => {
            dialogFocus(el, { onEscape: props.onClose })
          }}
          class={shell.modal}
          role="dialog"
          aria-modal="true"
          aria-labelledby="loan-pick-heading"
          data-test-id="loan-pick-sheet"
        >
          <div class={shell.modalHeader}>
            <div class={styles.sheetHead}>
              <h2 id="loan-pick-heading" class={shell.modalTitle}>
                {LOAN_PAYMENT.paymentFor({ month: formatDate(props.dueDate, 'month') })}
              </h2>
              <p class={styles.sheetSub} data-test-id="loan-pick-due">
                {LOAN_PAYMENT.due({ day: formatDate(props.dueDate) })}
                <Show when={props.expected > 0}> · {props.names.money(props.expected)}</Show>
              </p>
            </div>
            <button
              type="button"
              class={shell.modalClose}
              aria-label={LOAN_REVIEW.closePick}
              onClick={() => {
                props.onClose()
              }}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <path
                  d="M6 6l12 12M18 6L6 18"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                />
              </svg>
            </button>
          </div>
          <Switch>
            <Match when={charges.loading && !read()}>
              <p class={styles.note} aria-busy="true">
                {LOAN_REVIEW.readingNear({ day: formatDate(props.dueDate) })}
              </p>
            </Match>
            <Match when={read() === null && !charges.loading}>
              <p class={styles.failed} role="alert" data-test-id="loan-pick-failed">
                {LOAN_REVIEW.nearNotLoaded({ day: formatDate(props.dueDate) })}{' '}
                <button
                  type="button"
                  class={styles.quiet}
                  data-test-id="loan-pick-retry"
                  onClick={() => void refetch()}
                >
                  {WORDS.tryAgain}
                </button>
              </p>
            </Match>
            <Match when={nearest().length === 0}>
              <p class={styles.note} data-test-id="loan-pick-none">
                {LOAN_REVIEW.noneBetween({
                  from: formatDate(pickWindow(props.dueDate).from),
                  to: formatDate(pickWindow(props.dueDate).to),
                })}
              </p>
            </Match>
            <Match when={nearest().length > 0}>
              <ul class={styles.sheetList}>
                <For each={nearest().slice(0, shown())}>
                  {(c) => (
                    <li>
                      <button
                        type="button"
                        class={styles.pick}
                        data-test-id="loan-pick-charge"
                        onClick={() => {
                          props.onPick({ id: c.id, amount: amountOf(c) })
                        }}
                      >
                        <span class={styles.paymentDay}>{formatDate(c.date, 'dayMonth')}</span>
                        <span class={styles.pickText}>
                          <span>{textOf(c)}</span>
                          <span class={styles.pickSub}>
                            {props.names.account(c.account_id ?? null) ?? ''}
                          </span>
                        </span>
                        <span class={styles.paymentAmount}>{props.names.money(amountOf(c))}</span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
              {nearest().length > shown() ? (
                <button
                  type="button"
                  class={styles.quiet}
                  data-test-id="loan-pick-more"
                  onClick={() => setShown((n) => n + FIRST)}
                >
                  {LOAN_REVIEW.showMore(Math.min(FIRST, nearest().length - shown()))}
                </button>
              ) : null}
            </Match>
          </Switch>
        </div>
      </div>
    </Portal>
  )
}
