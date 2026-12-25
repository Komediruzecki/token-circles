/**
 * "This is a loan payment" for charges, loaded on demand: the picker, the binding and the Add loan
 * form come with the button's own chunk, the first time a payment is offered, and the pages that
 * offer it (the drawer, the bulk bar, the scan's menu) carry none of them. Nothing shows, and nothing
 * loads, while there is no payment to offer. The chunk comes with the install (SHELL_CHUNKS);
 * one that does not load draws nothing (LoanLazyPart).
 */
import { lazy, Show } from 'solid-js'
import { LoanLazyPart } from './LoanLazyPart'
import styles from './LoanPayment.module.css'
import type { ChargesPick } from './loanPaymentCharges'
import type { LoanPaymentButtonProps, LoanPaymentPickerProps } from './LoanPaymentPicker'

const Button = lazy(() =>
  import('./LoanPaymentPicker').then((m) => ({ default: m.LoanPaymentChargesButton }))
)

const Picker = lazy(() =>
  import('./LoanPaymentPicker').then((m) => ({ default: m.LoanPaymentChargesPicker }))
)

/** The picker for `pick`, opened by an item of a menu (the scan). */
export function LoanPaymentPick(
  props: Omit<LoanPaymentPickerProps, 'source'> & { pick: ChargesPick }
) {
  return (
    <LoanLazyPart>
      <Picker {...props} />
    </LoanLazyPart>
  )
}

export function LoanPaymentAction(
  props: Omit<LoanPaymentButtonProps, 'source'> & {
    pick: () => ChargesPick | null
    /** Hold the button's place (44 px) while it loads, so what is below it does not move. */
    holdPlace?: boolean
  }
) {
  return (
    <Show when={props.pick()}>
      <LoanLazyPart placeholder={props.holdPlace ? styles.placeholder : undefined}>
        <Button {...props} />
      </LoanLazyPart>
    </Show>
  )
}
