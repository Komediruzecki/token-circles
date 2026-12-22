/**
 * The payment a Paid cell of the schedule opens: its day, amount, the bank's text and account,
 * "Open transaction" and "Take back". A payment of the loan's bill is taken back on the bill, so
 * it has only "Open transaction". Take back takes back the run the payment was linked in, and
 * says how many that is.
 */
import { For, Show } from 'solid-js'
import { Portal } from 'solid-js/web'
import { formatDate } from '../../../../shared/dateFormat'
import { buildTransactionFilterHash } from '../../../../shared/transactionFilterUrl'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import shell from '../redesignShell/RedesignShell.module.css'
import { chargeText } from './loanReview'
import styles from './LoanReview.module.css'
import type { LinkedPayment, LoanHistoryProposal } from '../../../../shared/loanHistory/types'
import type { ReviewNames } from './loanReview'

interface Props {
  dueDate: string
  proposal: LoanHistoryProposal
  names: ReviewNames
  canWrite: boolean
  onTakeBack: (runId: string) => void
  onClose: () => void
}

export function LoanPaidSheet(props: Props) {
  useSheetViewport(() => true)
  const payments = () =>
    props.proposal.linked.filter((l) => l.due_date === props.dueDate && l.role === 'installment')
  const runSize = (runId: string) =>
    props.proposal.linked.filter((l) => l.source === 'loan' && l.run_id === runId).length
  const takeBackLabel = (l: LinkedPayment) => {
    const n = l.run_id ? runSize(l.run_id) : 1
    return n <= 1 ? 'Take back' : `Take back ${String(n)} payments`
  }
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
        onClick={(e) => {
          if (e.target === e.currentTarget) props.onClose()
        }}
      >
        <div
          ref={(el) => {
            dialogFocus(el, { onEscape: props.onClose })
          }}
          class={shell.modal}
          role="dialog"
          aria-modal="true"
          aria-labelledby="loan-paid-heading"
          data-test-id="loan-paid-sheet"
        >
          <div class={shell.modalHeader}>
            <h2 id="loan-paid-heading" class={shell.modalTitle}>
              Due {formatDate(props.dueDate)}
            </h2>
            <button
              type="button"
              class={shell.modalClose}
              aria-label="Close the payment"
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
                    <dt>Paid</dt>
                    <dd>{l.charge ? formatDate(l.charge.date) : 'Another way'}</dd>
                    <dt>Amount</dt>
                    <dd>{props.names.money(l.amount)}</dd>
                    <Show when={l.charge}>
                      {(c) => (
                        <>
                          <dt>Text</dt>
                          <dd>{chargeText(c().text)}</dd>
                          <Show when={props.names.account(c().account_id)}>
                            {(name) => (
                              <>
                                <dt>Account</dt>
                                <dd>{name()}</dd>
                              </>
                            )}
                          </Show>
                        </>
                      )}
                    </Show>
                    <Show when={l.source === 'bill'}>
                      <dt>Linked</dt>
                      <dd>On the loan's bill</dd>
                    </Show>
                  </dl>
                  <div class={styles.actions}>
                    <Show when={openHref(l)}>
                      {(href) => (
                        <a class={styles.secondary} href={href()} data-test-id="loan-paid-open">
                          Open transaction
                        </a>
                      )}
                    </Show>
                    <Show when={props.canWrite && l.source === 'loan' && l.run_id}>
                      {(runId) => (
                        <button
                          type="button"
                          class={styles.secondary}
                          data-test-id="loan-paid-take-back"
                          onClick={() => {
                            props.onTakeBack(runId())
                          }}
                        >
                          {takeBackLabel(l)}
                        </button>
                      )}
                    </Show>
                  </div>
                </li>
              )}
            </For>
          </ul>
        </div>
      </div>
    </Portal>
  )
}
