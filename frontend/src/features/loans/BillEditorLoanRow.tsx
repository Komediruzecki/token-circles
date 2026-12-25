/**
 * The bill editor's loan payment row (BillEditorDialog.tsx), loaded on demand so the editor's own
 * chunk, which the Dashboard can open, names none of the loan payment code: a saved bill with no
 * loan offers "This is a loan payment"; one that pays a loan says so and offers "Not a loan
 * payment", in the bill's own profile. Its payments stay on it either way.
 */
import { createSignal, Show } from 'solid-js'
import { showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { LOAN_PAYMENT } from './loanPayment.messages'
import styles from './LoanPayment.module.css'
import { billSource, unbindBill } from './loanPaymentBinding'
import { LoanIcon, LoanPaymentButton } from './LoanPaymentPicker'
import type { BindableBill } from './loanPaymentBinding'

export interface BillEditorLoanRowProps {
  /** The saved bill, as GET /api/bills/:id answers it. */
  bill: Omit<BindableBill, 'profile_id'>
  /** The bill's own profile, where every request goes. */
  profileId: number
  /** The host's class for the "A loan payment" badge. */
  badgeClass: string
  /** Converted into a loan payment: the bill is saved as a bill now. */
  onBound: () => void
}

export default function BillEditorLoanRow(props: BillEditorLoanRowProps) {
  const [unbinding, setUnbinding] = createSignal(false)
  const unbind = async () => {
    if (unbinding()) return
    setUnbinding(true)
    try {
      await unbindBill({ ...props.bill, profile_id: props.profileId })
      showToast(LOAN_PAYMENT.unbound, 'success')
    } catch (err) {
      showToast(plainMessage(err, LOAN_PAYMENT.notUnbound), 'error')
    } finally {
      setUnbinding(false)
    }
  }
  return (
    <Show
      when={(props.bill.loan_id ?? null) === null}
      fallback={
        <>
          <span class={props.badgeClass} data-test-id="bill-editor-loan-badge">
            <LoanIcon size={12} />
            {LOAN_PAYMENT.billBadge}
          </span>
          <button
            type="button"
            class={styles.actionLink}
            data-test-id="bill-editor-unbind"
            disabled={unbinding()}
            onClick={() => void unbind()}
          >
            {LOAN_PAYMENT.notALoanPayment}
          </button>
        </>
      }
    >
      <LoanPaymentButton
        testId="bill-editor-loan-payment"
        source={() => billSource({ ...props.bill, profile_id: props.profileId })}
        onBound={() => {
          props.onBound()
        }}
      />
    </Show>
  )
}
