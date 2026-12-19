/**
 * Mark paid and its undo, for every place that pays a bill (the Bills list, its calendar and its
 * drawer, through the Mark paid sheet) and the editor that undoes one later.
 *
 * A payment is a row in bill_payments (migration 0054): a charge already in the app, linked; a
 * payment made outside the app; or an expense the app adds. Marking paid says so in a toast with
 * Undo. Undo calls POST /api/bills/:id/mark-unpaid with the payment's id, so a toast left over from
 * a payment already undone undoes nothing; the editor's Mark unpaid names none and undoes the
 * bill's latest payment. Undo removes the payment and, for an expense the app added, the expense;
 * a linked charge stays.
 */
import { formatDate } from '../../../shared/dateFormat'
import { apiPost, errorStatus, showToast } from '../core/api'
import { isAnswerLost, plainMessage } from '../core/apiError'
import type { BillPayment } from '../../../shared/billPayments'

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

/**
 * What GET /api/bills/:id says of the bill's latest payment: the row, and migration 0053's fields
 * made from it for a page from before bill_payments.
 */
export interface BillPaymentFields {
  last_paid_date?: string | null
  payment_transaction_id?: number | null
  payment_wrote_transaction?: number | null
  latest_payment?: BillPayment | null
}

/**
 * How Mark paid pays the bill (shared/billPayments.ts markPaidChoice reads it). `replaces` names
 * the payment on the charge's date it takes the place of ("Remove mine" in Payments to check).
 */
export type MarkPaidBody =
  | { transactionId: number; replaces?: number }
  | { kind: 'outside'; occurrence?: string }
  | { kind: 'recorded' }

/** Which payment an undo removes: the one the toast made, or the bill's latest. */
export interface UndoTarget {
  paymentId?: number
  transactionId?: number
}

/** One toast channel, so a burst of payments and undos shows the latest only. */
const CHANNEL = 'bill-payment'

/** Long enough to read the toast and reach Undo; an error toast stays longer anyway. */
const UNDO_TOAST_MS = 8000

/** Whether the bill has a payment to undo: its latest, from the row or the fields made from it. */
export function hasUndoablePayment(bill: BillPaymentFields | null | undefined): boolean {
  if (bill?.latest_payment) return true
  return bill?.payment_wrote_transaction !== null && bill?.payment_wrote_transaction !== undefined
}

/** The bill's latest payment in a line: how it was paid, and the day. */
export function paymentLine(payment: Pick<BillPayment, 'kind' | 'paid_date'>): string {
  const day = formatDate(payment.paid_date, 'dayMonth')
  if (payment.kind === 'outside') return `Paid outside the app · ${day}`
  if (payment.kind === 'recorded') return `Expense added · ${day}`
  if (payment.kind === 'autopay') return `Autopay recorded it · ${day}`
  return `Linked to a charge · ${day}`
}

/**
 * Undo the bill's latest payment, or the one `target` names. Answers whether it was undone. A
 * refusal (already undone, deleted elsewhere) says why in a toast; nothing is thrown.
 */
export async function undoBillPayment(
  bill: PayableBill,
  target: UndoTarget = {}
): Promise<boolean> {
  try {
    await apiPost(`/api/bills/${bill.id}/mark-unpaid`, target, { profileId: bill.profile_id })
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
 * Mark the bill paid as `body` says and offer Undo in the toast. Throws what the request threw, so
 * the caller can put its list back; answers the payment and the transaction it names, if any.
 *
 * A charge that `replaces` a payment ("Remove mine") offers no Undo: the expense the app recorded
 * is deleted with what it moved on its account, and undoing the link would not bring it back.
 */
export async function markBillPaid(
  bill: PayableBill,
  body: MarkPaidBody
): Promise<{ paymentId?: number; transactionId?: number }> {
  const reply = await apiPost<{ ok: boolean; paymentId?: number; transactionId?: number }>(
    `/api/bills/${bill.id}/mark-paid`,
    body,
    { profileId: bill.profile_id }
  )
  const paymentId = typeof reply?.paymentId === 'number' ? reply.paymentId : undefined
  const transactionId = typeof reply?.transactionId === 'number' ? reply.transactionId : undefined
  // A Worker from before bill_payments answers no payment id: its undo names the expense instead.
  const target: UndoTarget =
    paymentId !== undefined ? { paymentId } : transactionId !== undefined ? { transactionId } : {}
  if ('replaces' in body && body.replaces !== undefined) {
    showToast(`Removed your payment. The bank's charge pays "${bill.name}".`, 'success', {
      channel: CHANNEL,
    })
    return { paymentId, transactionId }
  }
  // Saved with its answer lost, the payment it made is not known: no Undo, which with nothing to
  // name could reach another payment of the bill.
  if (isAnswerLost(reply)) {
    showToast(`Marked "${bill.name}" paid. To undo it, open the bill.`, 'success', {
      channel: CHANNEL,
    })
    return { paymentId, transactionId }
  }
  showToast(`Marked "${bill.name}" paid.`, 'success', {
    channel: CHANNEL,
    durationMs: UNDO_TOAST_MS,
    action: {
      label: 'Undo',
      onClick: () => void undoBillPayment(bill, target),
    },
  })
  return { paymentId, transactionId }
}
