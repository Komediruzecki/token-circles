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
 * In Activity (`compact`) the row says the question, and the buttons take one row: a bill's Link a
 * transaction, a subscription's two answers, and three dots with the rest.
 *
 * Every write goes to the bill's own profile. A profile shared as View only or Totals only shows
 * the question with no write buttons (rowIsReadOnly), as the Bills page does.
 */
import { createMemo, createSignal, For, Show } from 'solid-js'
import {
  isSubscription,
  missedQuestion,
  standingOrderAdvice,
} from '../../../../shared/billMissedCopy'
import { menuIcon } from '../../components/menuIcon'
import OverflowMenu from '../../components/OverflowMenu'
import { apiPut, errorStatus, showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { rowIsReadOnly } from '../../core/profileAccess'
import { localToday } from '../../utils/period'
import { markBillPaid } from '../billPayment'
import { BILL_PAYMENT } from '../billPayment.messages'
import { ACTIVITY } from '../dashboardRedesign/activity.messages'
import { answerStillPaying } from '../dashboardRedesign/activityStore'
import { BILL_ASKS } from './billQuestions.messages'
import MarkPaidSheet from './MarkPaidSheet'
import styles from './MissedPayment.module.css'
import type { JSX } from 'solid-js'
import type { MissedPayment as Missed } from '../../../../shared/billMissed'
import type { MarkPaidBody } from '../billPayment'
import type { PaidBill } from './MarkPaidSheet'

/** A bill as the prompt reads it: the list's row, with its missed date. */
export interface MissedBill extends PaidBill {
  type?: string | null
  frequency?: string | null
  due_date?: string | null
  day_of_month?: number | null
  last_paid_date?: string | null
  missed_payment?: Missed | null
}

export interface MissedPaymentProps {
  bill: MissedBill
  /** After a payment, Stop tracking or Still paying: the surface reads its bills again. */
  onChanged?: () => void
  /** Optional deterministic today, for tests. */
  today?: string
  /** In Activity's row: it says the question itself, and the buttons take one row. */
  compact?: boolean
}

/** One of the things the prompt offers, as a button or in its menu. */
interface Action {
  testId: string
  readonly label: string
  icon: () => JSX.Element
  onSelect: () => void
  /** Sends something, so it waits while an answer is on its way. */
  sends: boolean
}

export default function MissedPaymentPrompt(props: MissedPaymentProps) {
  const [linking, setLinking] = createSignal(false)
  const [advising, setAdvising] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const missed = () => props.bill.missed_payment!
  const today = () => props.today ?? localToday()
  const subscription = () => isSubscription(props.bill)
  const question = () => missedQuestion(props.bill, missed(), today())
  const advice = () => standingOrderAdvice(props.bill, missed().occurrence, missed().imports)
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
      if (errorStatus(err) === 404) showToast(BILL_PAYMENT.billGone, 'info')
      else showToast(plainMessage(err, BILL_PAYMENT.notMarked), 'error')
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
      showToast(BILL_ASKS.stopped({ bill: props.bill.name }), 'success')
      props.onChanged?.()
    } catch (err) {
      showToast(plainMessage(err, BILL_ASKS.notStopped), 'error')
    } finally {
      setBusy(false)
    }
  }

  const stillPaying = () => {
    answerStillPaying(props.bill.id, missed().occurrence)
    showToast(BILL_ASKS.stays({ bill: props.bill.name }), 'success')
    props.onChanged?.()
  }

  let adviceText: HTMLParagraphElement | undefined
  const link: Action = {
    testId: 'missed-link',
    get label() {
      return BILL_ASKS.link
    },
    icon: menuIcon(
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    ),
    onSelect: () => setLinking(true),
    sends: true,
  }
  const outside: Action = {
    testId: 'missed-paid-outside',
    get label() {
      return BILL_ASKS.outside
    },
    icon: menuIcon(<path d="M5 12.5l4.5 4.5L19 7.5" />),
    onSelect: () => void pay({ kind: 'outside', occurrence: missed().occurrence }),
    sends: true,
  }
  const order: Action = {
    testId: 'missed-standing-order',
    get label() {
      return BILL_ASKS.standingOrder
    },
    icon: menuIcon(<path d="M4 6h16v14H4zM4 10.5h16M8.5 3.5v4M15.5 3.5v4" />),
    onSelect: () => {
      setAdvising(!advising())
      // Out of the menu nothing says that the advice has come: the focus goes to it.
      if (props.compact) adviceText?.focus()
    },
    sends: false,
  }
  const stop: Action = {
    testId: 'missed-stop-tracking',
    get label() {
      return BILL_ASKS.stopTracking
    },
    icon: menuIcon(<path d="M9 5v14M15 5v14" />),
    onSelect: () => void stopTracking(),
    sends: true,
  }
  const still: Action = {
    testId: 'missed-still-paying',
    get label() {
      return BILL_ASKS.stillPaying
    },
    icon: menuIcon(<path d="M5 12.5l4.5 4.5L19 7.5" />),
    onSelect: stillPaying,
    sends: true,
  }

  /** What stands as a button, and what is behind the three dots. */
  const actions = createMemo((): { inSight: Action[]; inMenu: Action[] } => {
    const advises = advice() ? [order] : []
    if (readOnly()) return { inSight: subscription() ? [] : advises, inMenu: [] }
    if (subscription())
      return props.compact
        ? { inSight: [stop, still], inMenu: [link] }
        : { inSight: [stop, link, still], inMenu: [] }
    return props.compact
      ? { inSight: [link], inMenu: [outside, ...advises] }
      : { inSight: [link, outside, ...advises], inMenu: [] }
  })
  let buttons: HTMLDivElement | undefined

  return (
    <div
      class={styles.prompt}
      classList={{ [styles.compact]: props.compact }}
      data-test-id="missed-payment"
      data-bill-id={props.bill.id}
      onClick={(e) => {
        e.stopPropagation()
      }}
    >
      <Show when={!props.compact}>
        <p class={styles.question} data-test-id="missed-question">
          {question()}
        </p>
      </Show>
      <Show when={advising() && advice()}>
        <p
          ref={adviceText}
          class={styles.advice}
          tabIndex={props.compact ? -1 : undefined}
          data-test-id="missed-standing-order-advice"
        >
          {advice()}
        </p>
      </Show>
      <div ref={buttons} class={styles.actions}>
        <For each={actions().inSight}>
          {(action) => (
            <button
              type="button"
              class={styles.action}
              data-test-id={action.testId}
              disabled={action.sends && busy()}
              aria-expanded={action === order ? advising() : undefined}
              onClick={() => {
                action.onSelect()
              }}
            >
              {action.label}
            </button>
          )}
        </For>
        <Show when={actions().inMenu.length > 0}>
          <OverflowMenu
            label={ACTIVITY.more({ entry: props.bill.name })}
            testId="missed-more"
            menuTestId="missed-more-list"
            class={styles.more}
            items={actions().inMenu.map(({ sends, ...item }) => ({
              ...item,
              disabled: sends && busy(),
            }))}
            mount={() => buttons?.closest<HTMLElement>('[role="dialog"]') ?? undefined}
          />
        </Show>
      </div>

      <Show when={linking()}>
        <MarkPaidSheet
          bill={props.bill}
          occurrence={missed().occurrence}
          onClose={() => setLinking(false)}
          onPay={(body) => void pay(body)}
          onGone={() => {
            setLinking(false)
            showToast(BILL_PAYMENT.billGone, 'info')
            props.onChanged?.()
          }}
        />
      </Show>
    </div>
  )
}
