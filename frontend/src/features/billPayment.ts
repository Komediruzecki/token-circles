/**
 * Mark paid and its undo, for every place that pays a bill (the Bills list, its calendar and its
 * drawer) and the editor that undoes one later.
 *
 * Marking paid says so in a toast with Undo. Undo calls POST /api/bills/:id/mark-unpaid with the
 * payment's expense, so a toast left over from a payment already undone undoes nothing; the
 * editor's Mark unpaid sends none and undoes the bill's latest payment. Neither runtime cares how
 * the payment was recorded: one that took an imported expense instead of writing one is undone
 * the same way, and the expense stays.
 */
import { apiPost, errorStatus, showToast } from '../core/api'
import { plainMessage } from '../core/apiError'

/** A bill as these calls need it. */
export interface PayableBill {
  id: number
  name: string
  /**
   * The profile that owns the bill. Its payment and the undo go there, whichever profile is active
   * when they are made: a household view lists every selected profile's bills.
   */
  profile_id?: number | null
}

/** The fields a bill carries for its latest payment (migration 0053, and local-first's twin). */
export interface BillPaymentFields {
  last_paid_date?: string | null
  payment_transaction_id?: number | null
  payment_wrote_transaction?: number | null
}

/** One toast channel, so a burst of payments and undos shows the latest only. */
const CHANNEL = 'bill-payment'

/** Long enough to read the toast and reach Undo; an error toast stays longer anyway. */
const UNDO_TOAST_MS = 8000

/** Whether the bill's latest payment can be undone: one this app recorded and not yet undone. */
export function hasUndoablePayment(bill: BillPaymentFields | null | undefined): boolean {
  return bill?.payment_wrote_transaction !== null && bill?.payment_wrote_transaction !== undefined
}

/**
 * Undo the bill's latest payment, or the one `transactionId` names. Answers whether it was undone.
 * A refusal (already undone, deleted elsewhere) says why in a toast; nothing is thrown.
 */
export async function undoBillPayment(bill: PayableBill, transactionId?: number): Promise<boolean> {
  try {
    await apiPost(
      `/api/bills/${bill.id}/mark-unpaid`,
      transactionId === undefined ? {} : { transactionId },
      { profileId: bill.profile_id }
    )
    showToast(`"${bill.name}" is unpaid again.`, 'success', { channel: CHANNEL })
    return true
  } catch (err) {
    const status = errorStatus(err)
    if (status === 404) {
      showToast('That bill was already deleted.', 'info', { channel: CHANNEL })
    } else if (status === 409) {
      showToast(plainMessage(err, 'That payment was already undone.'), 'info', {
        channel: CHANNEL,
      })
    } else {
      showToast(plainMessage(err, "Couldn't undo the payment. Try again."), 'error', {
        channel: CHANNEL,
      })
    }
    return false
  }
}

/**
 * Mark the bill paid and offer Undo in the toast. Throws what the request threw, so the caller can
 * put its list back; answers the expense the payment wrote.
 */
export async function markBillPaid(bill: PayableBill): Promise<number | undefined> {
  const reply = await apiPost<{ ok: boolean; transactionId?: number }>(
    `/api/bills/${bill.id}/mark-paid`,
    {},
    { profileId: bill.profile_id }
  )
  const transactionId = typeof reply?.transactionId === 'number' ? reply.transactionId : undefined
  showToast(`Marked "${bill.name}" paid.`, 'success', {
    channel: CHANNEL,
    durationMs: UNDO_TOAST_MS,
    action: {
      label: 'Undo',
      onClick: () => void undoBillPayment(bill, transactionId),
    },
  })
  return transactionId
}
