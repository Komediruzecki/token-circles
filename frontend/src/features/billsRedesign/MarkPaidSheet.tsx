/**
 * Mark paid, for every place that pays a bill (the row, the drawer and the calendar): which charge
 * paid it, or that it was paid outside the app (shared/billPayments.ts).
 *
 * GET /api/bills/:id/payments answers the charges near the bill's date that no bill has yet. Those
 * whose payee names the bill are offered first (billCharges.ts); "Link this charge" links one and
 * adds no expense. With none, "Paid outside the app" records the payment with no transaction. A
 * profile that doesn't import also gets "Also add it to my transactions", on by default there,
 * which adds the expense as Mark paid always did (decision D3).
 */
import { createMemo, createResource, createSignal, For, Match, Show, Switch } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { answered } from '../../core/answered'
import { apiGet, errorStatus, formatCurrency, getLocalCurrency } from '../../core/api'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { chargesForBill } from '../billCharges'
import { payeeName, payeeText } from '../recurringPayments'
import shell from '../redesignShell/RedesignShell.module.css'
import styles from './BillsRedesign.module.css'
import type { BillCharge, BillPaymentsAnswer } from '../../../../shared/billPayments'
import type { MarkPaidBody } from '../billPayment'

export interface MarkPaidSheetProps {
  /** The bill, with the profile that owns it: the charges read and the payment go there. */
  bill: { id: number; name: string; amount: number; profile_id?: number | null }
  /**
   * An earlier date of the bill's to pay instead of the one due now: a missed payment's (Link a
   * transaction). The charges listed are those near it, and Paid outside the app files under it.
   */
  occurrence?: string
  onClose: () => void
  onPay: (body: MarkPaidBody) => void
  /** The bill was deleted elsewhere first: the page says so and drops it. */
  onGone: () => void
}

/** How a charge reads in the list: its day, who was paid, and what it took. */
function chargeParts(charge: BillCharge): { day: string; payee: string; amount: string } {
  const text = payeeText(charge)
  return {
    day: formatDate(charge.date, 'dayMonth'),
    payee: text === '' ? 'No description' : payeeName(text),
    amount: formatCurrency(Math.abs(charge.amount), charge.currency || getLocalCurrency()),
  }
}

export default function MarkPaidSheet(props: MarkPaidSheetProps) {
  useSheetViewport(() => true)

  // A failed read answers null, not a throw: a resource that threw throws again wherever it is read.
  const [failed, setFailed] = createSignal(false)
  const [answer] = createResource(
    () => props.bill.id,
    async (id): Promise<BillPaymentsAnswer | null> => {
      try {
        const asked = props.occurrence ? `?occurrence=${props.occurrence}` : ''
        return await apiGet<BillPaymentsAnswer>(`/api/bills/${id}/payments${asked}`, 'active', {
          profileId: props.bill.profile_id,
        })
      } catch (err) {
        if (errorStatus(err) === 404) props.onGone()
        else setFailed(true)
        return null
      }
    }
  )
  /** The answer so far, without suspending the page behind the sheet (core/answered.ts). */
  const reply = () => answered(answer)
  const sorted = createMemo(() => {
    const read = reply()
    return read ? chargesForBill(props.bill, read.charges) : { named: [], others: [] }
  })
  const [showOthers, setShowOthers] = createSignal(false)
  const listed = createMemo(() =>
    showOthers() ? [...sorted().named, ...sorted().others] : sorted().named
  )
  const [picked, setPicked] = createSignal<number | null>(null)
  /** The charge Link this charge links: the one picked, else the nearest listed. */
  const chosen = () => {
    const id = picked()
    return listed().some((charge) => charge.id === id) ? id : (listed()[0]?.id ?? null)
  }
  /** Undefined until the person touches it: then the profile's default no longer applies. */
  const [addExpense, setAddExpense] = createSignal<boolean | undefined>(undefined)
  // The expense Mark paid adds is dated today, for the date due now: not for a missed one.
  const offersExpense = () => !props.occurrence && reply()?.imports === false
  const addsExpense = () => offersExpense() && (addExpense() ?? true)
  /** Whether the bill can be paid from here: its charges read (or not readable), and not paid. */
  const open = () => {
    if (answer.loading) return false
    const read = reply()
    return failed() || (read !== null && read !== undefined && read.occurrence !== null)
  }
  const othersLabel = () => {
    const count = sorted().others.length
    return `Show ${count} other ${count === 1 ? 'charge' : 'charges'} near the date`
  }

  const payOutside = () => {
    if (props.occurrence) props.onPay({ kind: 'outside', occurrence: props.occurrence })
    else props.onPay(addsExpense() ? { kind: 'recorded' } : { kind: 'outside' })
  }
  const linkCharge = () => {
    const id = chosen()
    if (id !== null) props.onPay({ transactionId: id })
  }

  return (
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
        aria-labelledby="mark-paid-heading"
        data-test-id="mark-paid-sheet"
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <div class={shell.modalHeader}>
          <h2 id="mark-paid-heading" class={shell.modalTitle}>
            {props.occurrence ? 'Link a transaction' : 'Mark paid'}
          </h2>
          <button
            type="button"
            class={shell.modalClose}
            aria-label={props.occurrence ? 'Close Link a transaction' : 'Close Mark paid'}
            onClick={props.onClose}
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

        <p class={styles.paySummary}>
          <span class={styles.payName}>{props.bill.name}</span>
          <span>
            {formatCurrency(props.bill.amount, getLocalCurrency())}
            <Show when={reply()?.occurrence}>
              {(due) => <> due {formatDate(due(), 'dayMonth')}</>}
            </Show>
          </span>
        </p>

        <Switch>
          <Match when={answer.loading}>
            <p class={styles.payNote} data-test-id="mark-paid-loading">
              Looking for its charge...
            </p>
          </Match>
          <Match when={failed()}>
            <p class={styles.payNote} data-test-id="mark-paid-error">
              Couldn't load the charges near its date. You can still mark it paid outside the app.
            </p>
          </Match>
          <Match when={reply()?.occurrence === null}>
            <p class={styles.payNote} data-test-id="mark-paid-already">
              Already paid for this period.
            </p>
          </Match>
          <Match when={reply()}>
            <Show
              when={listed().length > 0}
              fallback={
                <p class={styles.payNote} data-test-id="mark-paid-none">
                  No matching charge yet.
                </p>
              }
            >
              <fieldset class={styles.payCharges}>
                <legend class={styles.payLegend}>Which charge paid it?</legend>
                <For each={listed()}>
                  {(charge) => {
                    const parts = chargeParts(charge)
                    return (
                      <label class={styles.payCharge} data-test-id="mark-paid-charge">
                        <input
                          type="radio"
                          name="mark-paid-charge"
                          value={charge.id}
                          checked={chosen() === charge.id}
                          onChange={() => setPicked(charge.id)}
                        />
                        <span class={styles.payChargeDay}>{parts.day}</span>
                        <span class={styles.payChargePayee}>{parts.payee}</span>
                        <span class={styles.payChargeAmount}>{parts.amount}</span>
                      </label>
                    )
                  }}
                </For>
              </fieldset>
            </Show>
            <Show when={!showOthers() && sorted().others.length > 0}>
              <button
                type="button"
                class={styles.payOthers}
                data-test-id="mark-paid-others"
                onClick={() => setShowOthers(true)}
              >
                {othersLabel()}
              </button>
            </Show>
          </Match>
        </Switch>

        <Show when={open() && offersExpense()}>
          <label class={styles.payAddExpense}>
            <input
              type="checkbox"
              data-test-id="mark-paid-add-expense"
              checked={addsExpense()}
              onChange={(e) => setAddExpense(e.currentTarget.checked)}
            />
            Also add it to my transactions
          </label>
        </Show>

        <Show when={open() && !addsExpense()}>
          <p class={`${styles.payNote} ${styles.payLater}`} data-test-id="mark-paid-outside-note">
            If your bank's charge arrives later, it takes this one's place.
          </p>
        </Show>

        <div class={`${shell.modalFooter} ${styles.payFooter}`}>
          <Show
            when={open()}
            fallback={
              <button type="button" class={shell.btnSecondary} onClick={props.onClose}>
                Close
              </button>
            }
          >
            <button
              type="button"
              class={listed().length > 0 ? shell.btnSecondary : shell.btnPrimary}
              data-test-id="mark-paid-outside"
              onClick={payOutside}
            >
              Paid outside the app
            </button>
            <Show when={listed().length > 0}>
              <button
                type="button"
                class={shell.btnPrimary}
                data-test-id="mark-paid-link"
                disabled={chosen() === null}
                onClick={linkCharge}
              >
                Link this charge
              </button>
            </Show>
          </Show>
        </div>
      </div>
    </div>
  )
}
