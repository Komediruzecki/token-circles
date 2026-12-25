/**
 * "This is a loan payment" for charges, loaded on demand: the picker, the binding and the Add loan
 * form come with the button's own chunk, the first time a payment is offered, and the pages that
 * offer it (the drawer, the bulk bar, the scan's menu) carry none of them. Nothing shows, and nothing
 * loads, while there is no payment to offer. The chunk comes with the install (SHELL_CHUNKS);
 * one that does not load draws nothing (LoanLazyPart).
 */
import { lazy } from 'solid-js'
import { LoanLazyPart } from './LoanLazyPart'
import type { ChargeLoanRowProps } from './ChargeLoanRow'
import type { ChargesPick } from './loanPaymentCharges'
import type { LoanPaymentPickerProps } from './LoanPaymentPicker'

const Picker = lazy(() =>
  import('./LoanPaymentPicker').then((m) => ({ default: m.LoanPaymentChargesPicker }))
)

const LoanRow = lazy(() => import('./ChargeLoanRow'))

/** The loan a saved charge pays, as a row of its sheet. Nothing for one that pays none. */
export function LoanOfCharge(props: ChargeLoanRowProps) {
  return (
    <LoanLazyPart>
      <LoanRow {...props} />
    </LoanLazyPart>
  )
}

/** The picker for `pick`, opened by an item of a menu (a transaction's sheet, the scan). */
export function LoanPaymentPick(
  props: Omit<LoanPaymentPickerProps, 'source'> & { pick: ChargesPick }
) {
  return (
    <LoanLazyPart>
      <Picker {...props} />
    </LoanLazyPart>
  )
}
