/**
 * Mark paid, for every place that pays a bill (the row, the drawer and the calendar): which charge
 * paid it, or that it was paid outside the app (shared/billPayments.ts).
 *
 * GET /api/bills/:id/payments answers the charges near the bill's date that no bill has yet. Those
 * whose payee names the bill are offered first (billCharges.ts); "Link this charge" links one and
 * adds no expense. "Paid outside the app" is the other answer: it records the payment with no
 * transaction, and with it alone a profile that doesn't import gets "Also add it to my transactions",
 * on by default there, which adds the expense as Mark paid always did (decision D3).
 *
 * The sheet has one button, for the answer chosen. With no charge to choose from it is "Paid outside
 * the app" itself. With some, nothing is chosen until a charge fits the bill (likelyCharge) or the
 * person says, and the button waits for it.
 */
import {
  createMemo,
  createResource,
  createSignal,
  createUniqueId,
  For,
  Match,
  Show,
  Switch,
} from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { keptPattern } from '../../../../shared/payeeWords'
import { answered } from '../../core/answered'
import { apiGet, errorStatus, formatCurrency, getLocalCurrency } from '../../core/api'
import { useSheetViewport } from '../../core/visualViewport'
import { WORDS } from '../../core/words.messages'
import { dialogFocus } from '../../utils/dialogFocus'
import { chargesForBill, likelyCharge } from '../billCharges'
import { payeeName, payeeText } from '../recurringPayments'
import shell from '../redesignShell/RedesignShell.module.css'
import styles from './BillsRedesign.module.css'
import { MARK_PAID } from './markPaid.messages'
import type { BillCharge, BillPaymentsAnswer } from '../../../../shared/billPayments'
import type { ChargedBill } from '../billCharges'
import type { MarkPaidBody } from '../billPayment'

/** The bill the sheet pays: what finds its charge, and the profile its payment goes to. */
export interface PaidBill extends ChargedBill {
  id: number
  profile_id?: number | null
  payee_words_inert?: boolean | number | null
}

export interface MarkPaidSheetProps {
  /** The bill, with the profile that owns it: the charges read and the payment go there. */
  bill: PaidBill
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
    payee: text === '' ? MARK_PAID.noDescription : payeeName(text),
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
  // Payee words that name no payee find nothing, as where charges link on their own.
  const bill = createMemo(() => ({ ...props.bill, payee_pattern: keptPattern(props.bill) || null }))
  const sorted = createMemo(() => {
    const read = reply()
    return read ? chargesForBill(bill(), read.charges) : { named: [], others: [] }
  })
  const [showOthers, setShowOthers] = createSignal(false)
  const listed = createMemo(() =>
    showOthers() ? [...sorted().named, ...sorted().others] : sorted().named
  )
  const [picked, setPicked] = createSignal<number | 'outside' | null>(null)
  /** What paid it: as the person said, else the charge that fits the bill. Null while none does. */
  const chosen = createMemo((): number | 'outside' | null => {
    if (listed().length === 0) return 'outside'
    const said = picked()
    if (said === 'outside' || listed().some((charge) => charge.id === said)) return said
    return likelyCharge(bill(), listed())?.id ?? null
  })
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
  const billAmount = () => formatCurrency(props.bill.amount, getLocalCurrency())
  const whyId = `mark-paid-why-${createUniqueId()}`
  let chargeRows: HTMLFieldSetElement | undefined

  const press = () => {
    const answer = chosen()
    if (answer === null) return
    if (answer !== 'outside') props.onPay({ transactionId: answer })
    else if (props.occurrence) props.onPay({ kind: 'outside', occurrence: props.occurrence })
    else props.onPay(addsExpense() ? { kind: 'recorded' } : { kind: 'outside' })
  }

  /** The other charges near the date: the button goes, so focus moves on to the first it showed. */
  const othersButton = () => (
    <Show when={!showOthers() && sorted().others.length > 0}>
      <button
        type="button"
        class={styles.payOthers}
        data-test-id="mark-paid-others"
        onClick={() => {
          setShowOthers(true)
          chargeRows?.querySelectorAll('input')[sorted().named.length]?.focus()
        }}
      >
        {MARK_PAID.others(sorted().others.length)}
      </button>
    </Show>
  )

  /** What belongs to Paid outside the app alone: the expense, or what the bank's charge will do. */
  const outsideOnly = () => (
    <>
      <Show when={offersExpense()}>
        <label class={styles.payAddExpense}>
          <input
            type="checkbox"
            data-test-id="mark-paid-add-expense"
            checked={addsExpense()}
            onChange={(e) => setAddExpense(e.currentTarget.checked)}
          />
          {MARK_PAID.addExpense}
        </label>
      </Show>
      <Show when={!addsExpense()}>
        <p class={styles.payNote} data-test-id="mark-paid-outside-note">
          {MARK_PAID.later}
        </p>
      </Show>
    </>
  )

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
            {props.occurrence ? MARK_PAID.missedTitle : MARK_PAID.title}
          </h2>
          <button
            type="button"
            class={shell.modalClose}
            aria-label={props.occurrence ? MARK_PAID.missedClose : MARK_PAID.close}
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
          <span class={styles.payDue}>
            <Show when={reply()?.occurrence} fallback={billAmount()}>
              {(due) => MARK_PAID.due({ amount: billAmount(), day: formatDate(due(), 'dayMonth') })}
            </Show>
          </span>
        </p>

        <Switch>
          <Match when={answer.loading}>
            <p class={styles.payNote} data-test-id="mark-paid-loading">
              {MARK_PAID.looking}
            </p>
          </Match>
          <Match when={failed()}>
            <p class={styles.payNote} data-test-id="mark-paid-error">
              {MARK_PAID.notRead}
            </p>
          </Match>
          <Match when={reply()?.occurrence === null}>
            <p class={styles.payNote} data-test-id="mark-paid-already">
              {MARK_PAID.alreadyPaid}
            </p>
          </Match>
          <Match when={reply()}>
            <Show
              when={listed().length > 0}
              fallback={
                <>
                  <p class={styles.payNote} data-test-id="mark-paid-none">
                    {MARK_PAID.none}
                  </p>
                  {othersButton()}
                </>
              }
            >
              <fieldset ref={chargeRows} class={styles.payCharges}>
                <legend class={styles.payLegend}>{MARK_PAID.which}</legend>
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
                {othersButton()}
                <label class={styles.payCharge} data-test-id="mark-paid-outside-choice">
                  <input
                    type="radio"
                    name="mark-paid-charge"
                    value="outside"
                    checked={chosen() === 'outside'}
                    onChange={() => setPicked('outside')}
                  />
                  <span class={styles.payOutside}>{MARK_PAID.outside}</span>
                </label>
                <Show when={chosen() === 'outside'}>
                  <div class={styles.payUnder}>{outsideOnly()}</div>
                </Show>
              </fieldset>
            </Show>
          </Match>
        </Switch>

        <Show when={open() && listed().length === 0}>
          <div class={styles.payAlone}>{outsideOnly()}</div>
        </Show>

        <div class={`${shell.modalFooter} ${styles.payFooter}`} data-test-id="mark-paid-foot">
          <Show
            when={open()}
            fallback={
              <button type="button" class={shell.btnSecondary} onClick={props.onClose}>
                {WORDS.close}
              </button>
            }
          >
            <Show when={chosen() === null}>
              <span id={whyId} hidden>
                {MARK_PAID.chooseFirst}
              </span>
            </Show>
            <button
              type="button"
              class={`${shell.btnPrimary} ${styles.payPress}`}
              data-test-id={chosen() === 'outside' ? 'mark-paid-outside' : 'mark-paid-link'}
              aria-disabled={chosen() === null ? 'true' : undefined}
              aria-describedby={chosen() === null ? whyId : undefined}
              onClick={press}
            >
              <Show when={chosen() === 'outside'} fallback={MARK_PAID.link}>
                {listed().length === 0 ? MARK_PAID.outside : MARK_PAID.markPaid}
              </Show>
            </button>
          </Show>
        </div>
      </div>
    </div>
  )
}
