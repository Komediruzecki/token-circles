/**
 * "This is a loan payment" for charges, loaded on demand: the picker, the binding and the Add loan
 * form come with the button's own chunk, the first time a payment is offered, and the pages that
 * offer it (the drawer, the bulk bar, the scan) carry none of them. Nothing shows, and nothing
 * loads, while there is no payment to offer.
 */
import { lazy, Show, Suspense } from 'solid-js'
import type { ChargesPick } from './loanPaymentCharges'
import type { LoanPaymentButtonProps } from './LoanPaymentPicker'

const Button = lazy(() =>
  import('./LoanPaymentPicker').then((m) => ({ default: m.LoanPaymentChargesButton }))
)

export function LoanPaymentAction(
  props: Omit<LoanPaymentButtonProps, 'source'> & { pick: () => ChargesPick | null }
) {
  return (
    <Show when={props.pick()}>
      <Suspense>
        <Button {...props} />
      </Suspense>
    </Show>
  )
}
