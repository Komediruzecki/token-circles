/**
 * Payments to check, above the Bills list: the charges the payments matcher would not count on its
 * own (shared/billMatcher.ts), each with its question. A charge that fits a bill pays it without
 * a word; this lists the ones that almost fit, so the person decides.
 *
 * - amount, account, tie: "Is this your <Bill> payment?" with why it is asked. Mark paid links
 *   the charge (POST mark-paid { transactionId }); Not this one says it is not the bill's, and it
 *   is never asked about again (POST not-this-one).
 * - replaces: the bank's charge for a date the app already recorded an expense for. Remove mine
 *   links the charge and takes the recorded expense away (mark-paid with `replaces`); Keep both
 *   keeps both and asks no more (not-this-one). When autopay recorded it, the charge did not fit
 *   it (a charge that fits takes its place on its own), so the question names both amounts, and
 *   Replace does what Remove mine does.
 * - autopay: a bill with autopay on, on an account the person imports, whose date no import covers
 *   by the end of its month (shared/billAutopay.ts). "Did your bank pay <Bill>?" Add payment
 *   records it as autopay would have, the expense dated on the due date; Not paid leaves the date
 *   unpaid. Both POST /api/bills/:id/autopay, and neither asks again. Only a bill's oldest
 *   question has the answers: autopay takes them in order.
 *
 * Every answer goes to the bill's own profile. A POST under /api/bills bumps the bills version,
 * so this list and the page's bills read again, and the answered item goes. It reads again on that
 * version too, as the page's other reads do. Hidden while there is nothing to check.
 */
import { createEffect, createResource, createSignal, For, on, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { answered as answerOf } from '../../core/answered'
import {
  apiHouseholdGet,
  apiPost,
  formatCurrency,
  getLocalCurrency,
  showToast,
} from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { gatedSource } from '../../core/pageVisibility'
import { rowIsReadOnly } from '../../core/profileAccess'
import { markBillPaid } from '../billPayment'
import { payeeName, payeeText } from '../recurringPayments'
import shell from '../redesignShell/RedesignShell.module.css'
import styles from './BillsRedesign.module.css'
import type { AutopayAsk } from '../../../../shared/billAutopay'
import type { PaymentToCheck } from '../../../../shared/billMatcher'

/** One of autopay's questions, as GET /api/bills/payments-to-check lists it (`autopay`). */
export interface AutopayToAsk extends AutopayAsk {
  bill_name: string
  profile_id: number
}

/** Autopay's question in a line: the due date, the bill and its amount. */
export function askLine(ask: AutopayToAsk): string {
  const amount = formatCurrency(ask.amount, getLocalCurrency())
  return `${formatDate(ask.occurrence, 'dayMonth')} · ${ask.bill_name} · ${amount}`
}

/** The line under the newest question when a bill has more open dates than it asks about. */
export function askMoreLine(ask: AutopayToAsk): string | null {
  const more = ask.more ?? 0
  if (more <= 0) return null
  return more === 1
    ? '1 earlier date has no import or payment either.'
    : `${more} earlier dates have no import or payment either.`
}

/** What autopay asks about a date no import covers. */
export function askQuestion(ask: AutopayToAsk): string {
  return `No import covers ${formatDate(ask.occurrence, 'dayMonth')} yet. Did your bank pay ${ask.bill_name}?`
}

/** The charge in a line: its day, who was paid, and what it took. */
export function chargeLine(check: PaymentToCheck): string {
  const text = payeeText(check.charge)
  const payee = text === '' ? 'No description' : payeeName(text)
  const amount = formatCurrency(
    Math.abs(check.charge.amount),
    check.charge.currency || getLocalCurrency()
  )
  return `${formatDate(check.charge.date, 'dayMonth')} · ${payee} · ${amount}`
}

/** What the item asks about the charge. Amounts in the base currency, as the bill's is. */
export function checkQuestion(check: PaymentToCheck): string {
  const bill = check.bill_name
  const money = (value: number) => formatCurrency(value, getLocalCurrency())
  switch (check.reason) {
    case 'replaces':
      if (check.payment_kind === 'autopay') {
        // The charge can be asked about for its account rather than its amount: then the amounts
        // read the same, and the question says only that it is here.
        const differs = Math.round(check.amount * 100) !== Math.round(check.expected * 100)
        return differs
          ? `Your bank's charge for ${bill} is ${money(check.amount)}, not ${money(check.expected)}. Replace the payment the app recorded?`
          : `Your bank's charge for ${bill} is here. Replace the payment the app recorded?`
      }
      return `Your bank's charge for ${bill} is here. Remove the payment you marked by hand on ${formatDate(check.paid_date ?? check.occurrence, 'dayMonth')}?`
    case 'account':
      return `Is this your ${bill} payment? It's on another account.`
    case 'tie':
      return `Is this your ${bill} payment? It fits another bill too.`
    default:
      return `Is this your ${bill} payment? ${money(check.amount)} instead of ${money(check.expected)}.`
  }
}

/** The button that pays the bill with the charge: Remove mine, Replace or Mark paid. */
export function payLabel(check: PaymentToCheck): string {
  if (check.reason !== 'replaces') return 'Mark paid'
  return check.payment_kind === 'autopay' ? 'Replace' : 'Remove mine'
}

/** One item's key: a charge can be asked about for two bills (a tie). */
const keyOf = (check: PaymentToCheck) => `${check.bill_id}|${check.transaction_id}`

/** An autopay question's key: one bill's date. */
const askKey = (ask: AutopayToAsk) => `autopay|${ask.bill_id}|${ask.occurrence}`

interface Questions {
  checks: PaymentToCheck[]
  asks: AutopayToAsk[]
}

export default function PaymentsToCheck(props: {
  /** Told once the first read is in, also after a failed one: the list below waits for it. */
  onRead?: () => void
}) {
  const state = useAppState()
  // A failed read shows nothing: the bills list says when the page could not load.
  const [checks] = createResource(
    gatedSource('bills', () => [state.profileVersion, entityVersion('bills')].join('|')),
    async (): Promise<Questions> => {
      try {
        const reply = await apiHouseholdGet<{
          checks?: PaymentToCheck[]
          autopay?: AutopayToAsk[]
        }>('/api/bills/payments-to-check')
        return {
          checks: Array.isArray(reply?.checks) ? reply.checks : [],
          asks: Array.isArray(reply?.autopay) ? reply.autopay : [],
        }
      } catch {
        return { checks: [], asks: [] }
      }
    }
  )
  const questions = () => answerOf(checks)
  /** Items answered here, hidden until the list reads again without them. */
  const [answered, setAnswered] = createSignal<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = createSignal<ReadonlySet<string>>(new Set())
  // A fresh read holds only what is still to check.
  createEffect(on(questions, () => setAnswered(new Set<string>()), { defer: true }))
  createEffect(() => {
    if (questions()) props.onRead?.()
  })
  const shown = () => (questions()?.checks ?? []).filter((check) => !answered().has(keyOf(check)))
  const asked = () => (questions()?.asks ?? []).filter((ask) => !answered().has(askKey(ask)))
  const count = () => shown().length + asked().length
  /**
   * Whether `ask` is its bill's oldest open question. Autopay takes the answers oldest first: an
   * answer moves autopay_through to its date, so a later one first would drop the earlier ones.
   */
  const answerable = (ask: AutopayToAsk) =>
    !asked().some((other) => other.bill_id === ask.bill_id && other.occurrence < ask.occurrence)

  const answerAsk = async (ask: AutopayToAsk, add: boolean) => {
    const key = askKey(ask)
    if (busy().has(key) || rowIsReadOnly(ask.profile_id)) return
    setBusy(new Set([...busy(), key]))
    try {
      await apiPost(
        `/api/bills/${ask.bill_id}/autopay`,
        { occurrence: ask.occurrence, add },
        { profileId: ask.profile_id }
      )
      setAnswered(new Set([...answered(), key]))
    } catch (err) {
      showToast(
        plainMessage(
          err,
          add ? "Couldn't add the payment. Try again." : "Couldn't save that. Try again."
        ),
        'error'
      )
    } finally {
      const next = new Set(busy())
      next.delete(key)
      setBusy(next)
    }
  }

  const answer = async (check: PaymentToCheck, pay: boolean) => {
    const key = keyOf(check)
    if (busy().has(key) || rowIsReadOnly(check.profile_id)) return
    setBusy(new Set([...busy(), key]))
    try {
      if (pay) {
        await markBillPaid(
          { id: check.bill_id, name: check.bill_name, profile_id: check.profile_id },
          check.reason === 'replaces' && check.payment_id !== undefined
            ? { transactionId: check.transaction_id, replaces: check.payment_id }
            : { transactionId: check.transaction_id }
        )
      } else {
        await apiPost(
          `/api/bills/${check.bill_id}/not-this-one`,
          { transactionId: check.transaction_id },
          { profileId: check.profile_id }
        )
      }
      setAnswered(new Set([...answered(), key]))
    } catch (err) {
      showToast(
        plainMessage(
          err,
          pay ? "Couldn't mark the bill paid. Try again." : "Couldn't save that. Try again."
        ),
        'error'
      )
    } finally {
      const next = new Set(busy())
      next.delete(key)
      setBusy(next)
    }
  }

  return (
    <Show when={count() > 0}>
      <section
        class={`${shell.card} ${shell.c12} ${styles.checks}`}
        aria-labelledby="payments-to-check-heading"
        data-test-id="payments-to-check"
      >
        <div class={shell.cardHead}>
          <h2 id="payments-to-check-heading" class={shell.cardTitle}>
            Payments to check
          </h2>
          <span class={styles.kpiHeaderNote}>{count()}</span>
        </div>
        <ul class={styles.checkList}>
          <For each={shown()}>
            {(check) => (
              <li class={styles.checkItem} data-test-id="payment-check">
                <p class={styles.checkCharge}>{chargeLine(check)}</p>
                <p class={styles.checkQuestion}>{checkQuestion(check)}</p>
                <Show when={!rowIsReadOnly(check.profile_id)}>
                  <div class={styles.checkActions}>
                    <button
                      type="button"
                      class={shell.btnPrimary}
                      data-test-id="payment-check-pay"
                      disabled={busy().has(keyOf(check))}
                      onClick={() => void answer(check, true)}
                    >
                      {payLabel(check)}
                    </button>
                    <button
                      type="button"
                      class={shell.btnSecondary}
                      data-test-id="payment-check-decline"
                      disabled={busy().has(keyOf(check))}
                      onClick={() => void answer(check, false)}
                    >
                      {check.reason === 'replaces' ? 'Keep both' : 'Not this one'}
                    </button>
                  </div>
                </Show>
              </li>
            )}
          </For>
          <For each={asked()}>
            {(ask) => (
              <li class={styles.checkItem} data-test-id="payment-check">
                <p class={styles.checkCharge}>{askLine(ask)}</p>
                <p class={styles.checkQuestion}>{askQuestion(ask)}</p>
                <Show when={askMoreLine(ask)}>
                  {(line) => (
                    <p class={styles.checkCharge} data-test-id="payment-check-more">
                      {line()}
                    </p>
                  )}
                </Show>
                <Show when={!rowIsReadOnly(ask.profile_id) && answerable(ask)}>
                  <div class={styles.checkActions}>
                    <button
                      type="button"
                      class={shell.btnPrimary}
                      data-test-id="payment-check-pay"
                      disabled={busy().has(askKey(ask))}
                      onClick={() => void answerAsk(ask, true)}
                    >
                      Add payment
                    </button>
                    <button
                      type="button"
                      class={shell.btnSecondary}
                      data-test-id="payment-check-decline"
                      disabled={busy().has(askKey(ask))}
                      onClick={() => void answerAsk(ask, false)}
                    >
                      Not paid
                    </button>
                  </div>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  )
}
