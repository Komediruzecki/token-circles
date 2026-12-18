/**
 * A missed payment (shared/billMissed.ts), wherever it shows: the bill's row on the Bills page, its
 * Activity item and the Dashboard's "Needs you" row. One question and the same actions everywhere
 * (shared/billMissedCopy.ts has the words):
 *
 * - Bills and loan payments: "Did you pay Example Home Loan this month? The payment due 10 Jan
 *   hasn't shown up." with Link a transaction (Mark paid's sheet, for that date, at any amount),
 *   Paid outside the app (an `outside` payment filed under that date) and Set up a standing order
 *   (advice only: nothing is written).
 * - Subscriptions: "No Example Streaming charge since 8 Oct. Did you cancel it?" with Stop tracking
 *   (the bill is paused, as its own Pause does), Link a transaction and Still paying (this date's
 *   question is answered, on this device, with no payment written).
 *
 * Every write goes to the bill's own profile. A profile shared as View only or Totals only shows
 * the question with no write buttons (rowIsReadOnly), as the Bills page does.
 */
import { createSignal, Show } from 'solid-js'
import {
  isSubscription,
  missedQuestion,
  standingOrderAdvice,
} from '../../../../shared/billMissedCopy'
import { apiPut, errorStatus, showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { rowIsReadOnly } from '../../core/profileAccess'
import { localToday } from '../../utils/period'
import { markBillPaid } from '../billPayment'
import { answerStillPaying } from '../dashboardRedesign/activityStore'
import MarkPaidSheet from './MarkPaidSheet'
import styles from './MissedPayment.module.css'
import type { MissedPayment as Missed } from '../../../../shared/billMissed'
import type { MarkPaidBody } from '../billPayment'

/** A bill as the prompt reads it: the list's row, with its missed date. */
export interface MissedBill {
  id: number
  name: string
  amount: number
  type?: string | null
  frequency?: string | null
  due_date?: string | null
  day_of_month?: number | null
  last_paid_date?: string | null
  profile_id?: number | null
  missed_payment?: Missed | null
}

export interface MissedPaymentProps {
  bill: MissedBill
  /** After a payment, Stop tracking or Still paying: the surface reads its bills again. */
  onChanged?: () => void
  /** Optional deterministic today, for tests. */
  today?: string
  /** Hides the question when the surface already shows it (Activity's detail line). */
  hideQuestion?: boolean
}

export default function MissedPaymentPrompt(props: MissedPaymentProps) {
  const [linking, setLinking] = createSignal(false)
  const [advising, setAdvising] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const missed = () => props.bill.missed_payment!
  const today = () => props.today ?? localToday()
  const subscription = () => isSubscription(props.bill)
  const question = () => missedQuestion(props.bill, missed(), today())
  const advice = () =>
    standingOrderAdvice(props.bill, missed().occurrence, missed().imports)
  const readOnly = () => rowIsReadOnly(props.bill.profile_id)
  const payable = () => ({
    id: props.bill.id,
    name: props.bill.name,
    profile_id: props.bill.profile_id,
  })

  const pay = async (body: MarkPaidBody) => {
    setLinking(false)
    if (readOnly() || busy()) return
    setBusy(true)
    try {
      await markBillPaid(payable(), body)
      props.onChanged?.()
    } catch (err) {
      if (errorStatus(err) === 404) showToast('That bill was already deleted.', 'info')
      else showToast(plainMessage(err, "Couldn't mark the bill paid. Try again."), 'error')
      props.onChanged?.()
    } finally {
      setBusy(false)
    }
  }

  const stopTracking = async () => {
    if (readOnly() || busy()) return
    setBusy(true)
    try {
      await apiPut(
        `/api/bills/${props.bill.id}`,
        { is_active: 0 },
        { profileId: props.bill.profile_id }
      )
      showToast(`Stopped tracking "${props.bill.name}". It's under Paused in Bills.`, 'success')
      props.onChanged?.()
    } catch (err) {
      showToast(plainMessage(err, "Couldn't stop tracking it. Try again."), 'error')
    } finally {
      setBusy(false)
    }
  }

  const stillPaying = () => {
    answerStillPaying(props.bill.id, missed().occurrence)
    showToast(`Got it. "${props.bill.name}" stays on your list.`, 'success')
    props.onChanged?.()
  }

  const linkButton = () => (
    <button
      type="button"
      class={styles.action}
      data-test-id="missed-link"
      disabled={busy()}
      onClick={() => setLinking(true)}
    >
      Link a transaction
    </button>
  )

  return (
    <div
      class={styles.prompt}
      data-test-id="missed-payment"
      data-bill-id={props.bill.id}
      onClick={(e) => {
        e.stopPropagation()
      }}
    >
      <Show when={!props.hideQuestion}>
        <p class={styles.question} data-test-id="missed-question">
          {question()}
        </p>
      </Show>
      <Show when={advising() && advice()}>
        <p class={styles.advice} data-test-id="missed-standing-order-advice">
          {advice()}
        </p>
      </Show>
      <div class={styles.actions}>
        <Show
          when={subscription()}
          fallback={
            <>
              <Show when={!readOnly()}>
                {linkButton()}
                <button
                  type="button"
                  class={styles.action}
                  data-test-id="missed-paid-outside"
                  disabled={busy()}
                  onClick={() => void pay({ kind: 'outside', occurrence: missed().occurrence })}
                >
                  Paid outside the app
                </button>
              </Show>
              <Show when={advice()}>
                <button
                  type="button"
                  class={styles.action}
                  data-test-id="missed-standing-order"
                  aria-expanded={advising()}
                  onClick={() => setAdvising(!advising())}
                >
                  Set up a standing order
                </button>
              </Show>
            </>
          }
        >
          <Show when={!readOnly()}>
            <button
              type="button"
              class={styles.action}
              data-test-id="missed-stop-tracking"
              disabled={busy()}
              onClick={() => void stopTracking()}
            >
              Stop tracking
            </button>
            {linkButton()}
            <button
              type="button"
              class={styles.action}
              data-test-id="missed-still-paying"
              disabled={busy()}
              onClick={stillPaying}
            >
              Still paying
            </button>
          </Show>
        </Show>
      </div>

      <Show when={linking()}>
        <MarkPaidSheet
          bill={{
            id: props.bill.id,
            name: props.bill.name,
            amount: props.bill.amount,
            profile_id: props.bill.profile_id,
          }}
          occurrence={missed().occurrence}
          onClose={() => setLinking(false)}
          onPay={(body) => void pay(body)}
          onGone={() => {
            setLinking(false)
            showToast('That bill was already deleted.', 'info')
            props.onChanged?.()
          }}
        />
      </Show>
    </div>
  )
}
