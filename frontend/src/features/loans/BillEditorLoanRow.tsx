/**
 * The three dots in the bill editor's head (BillEditorDialog.tsx), loaded on demand so the editor's own
 * chunk, which the Dashboard can open, names none of the loan payment code. A saved bill with no loan
 * offers "This is a loan payment"; one that pays a loan offers "Not a loan payment", in the bill's own
 * profile. Its payments stay on it either way.
 */
import { createSignal, Show } from 'solid-js'
import { Portal } from 'solid-js/web'
import SheetMenu from '../../components/SheetMenu'
import { showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { LOAN_PAYMENT } from './loanPayment.messages'
import { billSource, unbindBill } from './loanPaymentBinding'
import { LoanIcon, LoanPaymentPicker } from './LoanPaymentPicker'
import type { BindableBill, LoanPaymentSource } from './loanPaymentBinding'

export interface BillEditorLoanRowProps {
  /** The saved bill, as GET /api/bills/:id answers it. */
  bill: Omit<BindableBill, 'profile_id'>
  /** The bill's own profile, where every request goes. */
  profileId: number
  /** The menu's name for a screen reader. */
  label: string
  /** Converted into a loan payment: the bill is saved as a bill now. */
  onBound: () => void
}

export default function BillEditorLoanRow(props: BillEditorLoanRowProps) {
  const [picking, setPicking] = createSignal<LoanPaymentSource | null>(null)
  const [unbinding, setUnbinding] = createSignal(false)
  const own = () => ({ ...props.bill, profile_id: props.profileId })
  const unbind = async () => {
    if (unbinding()) return
    setUnbinding(true)
    try {
      await unbindBill(own())
      showToast(LOAN_PAYMENT.unbound, 'success')
    } catch (err) {
      showToast(plainMessage(err, LOAN_PAYMENT.notUnbound), 'error')
    } finally {
      setUnbinding(false)
    }
  }
  const icon = () => <LoanIcon size={16} />
  return (
    <>
      <SheetMenu
        label={props.label}
        testId="bill-editor-more"
        items={
          (props.bill.loan_id ?? null) === null
            ? [
                {
                  label: LOAN_PAYMENT.action,
                  icon,
                  testId: 'bill-editor-loan-payment',
                  onSelect: () => setPicking(billSource(own())),
                },
              ]
            : [
                {
                  label: LOAN_PAYMENT.notALoanPayment,
                  icon,
                  disabled: unbinding(),
                  testId: 'bill-editor-unbind',
                  onSelect: () => void unbind(),
                },
              ]
        }
      />
      {/* On the body: a dialog it opens from may be transformed, which a fixed overlay inside it
          would be drawn within. */}
      <Show when={picking()} keyed>
        {(source) => (
          <Portal>
            <LoanPaymentPicker
              source={source}
              onClose={() => setPicking(null)}
              onBound={() => {
                props.onBound()
              }}
            />
          </Portal>
        )}
      </Show>
    </>
  )
}
