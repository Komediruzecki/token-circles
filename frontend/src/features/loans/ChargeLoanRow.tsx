/**
 * The loan a saved charge pays, as a row of its sheet: the loan's name, which opens the payment on
 * the loan's own page. Nothing is drawn for a charge that pays none. Loaded on demand
 * (LoanPaymentAction.tsx, LoanOfCharge).
 */
import { createEffect, createSignal, onCleanup, Show } from 'solid-js'
import { entityVersion, sharedRead } from '../../core/dataVersions'
import { getStorageMode } from '../../core/storage/storageFactory'
import { loansOf, payingOf } from './loanPaymentBinding'
import { LOAN_PAYMENT } from './loanPayment.messages'
import { loanShownHash } from './loanRoute'
import type { Paying } from './loanPaymentBinding'

export interface ChargeLoanRowProps {
  chargeId: number
  /** The charge's own profile, where its links are read. */
  profileId: number
  /** The host's classes for a row and for its link. */
  class: string
  linkClass: string
  /** Told each time it is read: the loan, or null. */
  onLoan: (loan: { id: number; name: string } | null) => void
}

/** What the links are made of: a bill, a loan, and an import's own matching. */
const TAGS = ['bills', 'loans', 'transactions'] as const

/** What a profile's charges pay, asked once between two writes that could change it. */
const payingNow = (profileId: number): Promise<Paying> =>
  sharedRead('charges-pay', `${getStorageMode()}:${String(profileId)}`, TAGS, () =>
    payingOf(profileId)
  )

/** The loan the charge is linked to, or the one its bill pays. */
async function loanPaidBy(
  chargeId: number,
  profileId: number,
  read: Promise<Paying>
): Promise<{ id: number; name: string } | null> {
  const paying = await read
  const own = paying.loan.get(chargeId)
  if (own) return own
  const billId = paying.bill.get(chargeId)
  const loanId = paying.bills.find((bill) => bill.id === billId)?.loan_id ?? null
  if (loanId === null) return null
  return (await loansOf(profileId)).find((loan) => loan.id === loanId) ?? null
}

export default function ChargeLoanRow(props: ChargeLoanRowProps) {
  const [loan, setLoan] = createSignal<{ id: number; name: string } | null>(null)
  createEffect(() => {
    const { chargeId, profileId, onLoan } = props
    // Read again after a payment is linked, here or anywhere else.
    for (const tag of TAGS) entityVersion(tag)
    let left = false
    onCleanup(() => (left = true))
    const say = (paid: { id: number; name: string } | null) => {
      if (left) return
      setLoan(paid)
      onLoan(paid)
    }
    loanPaidBy(chargeId, profileId, payingNow(profileId)).then(say, (err: unknown) => {
      // The row is a help: without it the payment can still be linked, and says so then.
      console.error('Failed to read which loan a payment is for', chargeId, err)
      say(null)
    })
  })
  return (
    <Show when={loan()}>
      {(paid) => (
        <div class={props.class} data-test-id="tx-loan-row">
          <span>{LOAN_PAYMENT.ofCharge}</span>
          <a class={props.linkClass} href={loanShownHash(paid().id, { charge: props.chargeId })}>
            {paid().name}
          </a>
        </div>
      )}
    </Show>
  )
}
