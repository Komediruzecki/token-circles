/**
 * The payment a Paid cell of the schedule opens: its day, amount, the bank's text and account, and
 * "Open transaction"; then one "Take back" for the month. It takes back the loan's links of that
 * due date, both parts, and both months of one payment for two (loanReview.ts monthLinks). A
 * payment of the loan's bill is taken back on the bill, so it has only "Open transaction".
 */
import { For, Show } from 'solid-js'
import { Portal } from 'solid-js/web'
import { formatDate } from '../../../../shared/dateFormat'
import { buildTransactionFilterHash } from '../../../../shared/transactionFilterUrl'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { pressBeside } from '../../utils/pressBeside'
import shell from '../redesignShell/RedesignShell.module.css'
import { LOAN_PAYMENT } from './loanPayment.messages'
import { chargeText, monthLinks } from './loanReview'
import { LOAN_REVIEW } from './loanReview.messages'
import styles from './LoanReview.module.css'
import type {
  LinkedPayment,
  LoanHistoryProposal,
  LoanPaymentRole,
} from '../../../../shared/loanHistory/types'
import type { ReviewNames } from './loanReview'

interface Props {
  dueDate: string
  /** The row's role: an installment, or the interim interest on its own row. */
  role: LoanPaymentRole
  proposal: LoanHistoryProposal
  names: ReviewNames
  canWrite: boolean
  /** Take back `rows`, pressed on `button`. */
  onTakeBack: (rows: LinkedPayment[], button: HTMLElement) => void
  onClose: () => void
  /** Where focus goes as it shuts when its cell's button is gone: the cell. */
  returnTo?: () => HTMLElement | null | undefined
}

export function LoanPaidSheet(props: Props) {
  useSheetViewport(() => true, { overPages: true })
  const payments = () =>
    props.proposal.linked.filter(
      (l) => l.role === props.role && (props.role !== 'installment' || l.due_date === props.dueDate)
    )
  const toTakeBack = () => monthLinks(props.proposal, props.dueDate, props.role)
  const openHref = (l: LinkedPayment) =>
    l.charge
      ? buildTransactionFilterHash({
          from: l.charge.date,
          to: l.charge.date,
          ...(l.charge.account_id !== null ? { accountId: l.charge.account_id } : {}),
        })
      : null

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
            dialogFocus(el, { onEscape: props.onClose, returnTo: props.returnTo })
          }}
          class={shell.modal}
          role="dialog"
          aria-modal="true"
          aria-labelledby="loan-paid-heading"
          data-test-id="loan-paid-sheet"
        >
          <div class={shell.modalHeader}>
            <h2 id="loan-paid-heading" class={shell.modalTitle}>
              {props.role === 'interim'
                ? LOAN_REVIEW.interimOn({ day: formatDate(props.dueDate) })
                : LOAN_PAYMENT.due({ day: formatDate(props.dueDate) })}
            </h2>
            <button
              type="button"
              class={shell.modalClose}
              aria-label={LOAN_REVIEW.closePayment}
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
          <ul class={styles.sheetList}>
            <For each={payments()}>
              {(l) => (
                <li data-test-id="loan-paid-payment">
                  <dl class={styles.detail}>
                    <dt>{LOAN_REVIEW.paid}</dt>
                    <dd>{l.charge ? formatDate(l.charge.date) : LOAN_REVIEW.otherWay}</dd>
                    <dt>{LOAN_REVIEW.amount}</dt>
                    <dd>{props.names.money(l.amount)}</dd>
                    <Show when={l.charge}>
                      {(c) => (
                        <>
                          <dt>{LOAN_REVIEW.text}</dt>
                          <dd>{chargeText(c().text)}</dd>
                          <Show when={props.names.account(c().account_id)}>
                            {(name) => (
                              <>
                                <dt>{LOAN_REVIEW.account}</dt>
                                <dd>{name()}</dd>
                              </>
                            )}
                          </Show>
                        </>
                      )}
                    </Show>
                    <Show when={l.source === 'bill'}>
                      <dt>{LOAN_REVIEW.linkedHeading}</dt>
                      <dd>{LOAN_REVIEW.onBill}</dd>
                    </Show>
                  </dl>
                  <div class={styles.actions}>
                    <Show when={openHref(l)}>
                      {(href) => (
                        <a class={styles.secondary} href={href()} data-test-id="loan-paid-open">
                          {LOAN_REVIEW.openTransaction}
                        </a>
                      )}
                    </Show>
                  </div>
                </li>
              )}
            </For>
          </ul>
          <Show when={props.canWrite && toTakeBack().length > 0}>
            <div class={styles.actions}>
              <button
                type="button"
                class={styles.secondary}
                data-test-id="loan-paid-take-back"
                onClick={(e) => {
                  props.onTakeBack(toTakeBack(), e.currentTarget)
                }}
              >
                {LOAN_REVIEW.takeBack}
              </button>
            </div>
          </Show>
        </div>
      </div>
    </Portal>
  )
}
