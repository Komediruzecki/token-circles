/**
 * The loan a saved charge pays, read for its sheet, which draws it: the loan's name, and where the
 * payment is on the loan's own page. Nothing is drawn for a charge that pays none. Loaded on demand
 * (LoanPaymentAction.tsx, LoanOfCharge).
 */
import { createEffect, createSignal, onCleanup, Show } from 'solid-js'
import { entityVersion, sharedRead } from '../../core/dataVersions'
import { getStorageMode } from '../../core/storage/storageFactory'
import { LOAN_PAYMENT } from './loanPayment.messages'
import { loansOf, payingOf } from './loanPaymentBinding'
import { loanShownHash } from './loanRoute'
import type { JSX } from 'solid-js'
import type { Paying } from './loanPaymentBinding'

export interface ChargeLoanRowProps {
  chargeId: number
  /** The charge's own profile, where its links are read. */
  profileId: number
  /** Draws it: the loan, the word for what it is here, and the address of the payment on its page. */
  children: (loan: { name: string; label: string; href: string }) => JSX.Element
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
      {(paid) =>
        props.children({
          get name() {
            return paid().name
          },
          label: LOAN_PAYMENT.ofCharge,
          get href() {
            return loanShownHash(paid().id, { charge: props.chargeId })
          },
        })
      }
    </Show>
  )
}
