/**
 * On a bill whose saved payee words name no payee (shared/payeeWords.ts: the account holder's own
 * name, a prefix on everyone's charges, or words on transfers), so both runtimes turned them off
 * (bills.payee_words_inert): the bill's row says so, with Forget payee, which takes the words and
 * lets the bill's name, or the next charge linked to it, find its payee again. Before, only the
 * bill's editor said anything, and it said the words still paid the bill.
 *
 * A profile shared as View only or Totals only shows the line with no button (rowIsReadOnly).
 */
import { createSignal, Show } from 'solid-js'
import { apiPost } from '../../core/api'
import { ApiError } from '../../core/apiError'
import { invalidateEntity } from '../../core/dataVersions'
import { rowIsReadOnly } from '../../core/profileAccess'
import { BILL_ASKS } from './billQuestions.messages'
import styles from './MissedPayment.module.css'

export interface PayeeWordsOffBill {
  id: number
  profile_id?: number | null
  payee_pattern?: string | null
  payee_words_inert?: boolean | number | null
}

/** Whether the bill's saved words are off. */
export function payeeWordsOff(bill: PayeeWordsOffBill): boolean {
  const words = (bill.payee_pattern ?? '').trim()
  return words !== '' && (bill.payee_words_inert === true || bill.payee_words_inert === 1)
}

/** What the line says, for the row and the editor alike. */
export function payeeWordsOffLine(words: string): string {
  return BILL_ASKS.wordsOff({ words })
}

export default function PayeeWordsOff(props: { bill: PayeeWordsOffBill; onChanged?: () => void }) {
  const [forgetting, setForgetting] = createSignal(false)
  /** Why it was not forgotten: what the server said, or the app in the page's language. */
  const [error, setError] = createSignal<(() => string) | null>(null)
  const forget = async () => {
    if (forgetting()) return
    setForgetting(true)
    setError(null)
    try {
      await apiPost(
        `/api/bills/${String(props.bill.id)}/forget-payee`,
        {},
        { profileId: props.bill.profile_id ?? null }
      )
      invalidateEntity('bills')
      props.onChanged?.()
    } catch (err) {
      const said = err instanceof ApiError && err.status !== 0 ? err.says : null
      setError(() => () => said?.() || BILL_ASKS.notForgotten)
    } finally {
      setForgetting(false)
    }
  }
  return (
    <div
      class={styles.prompt}
      data-test-id="bill-payee-off"
      onClick={(e) => {
        e.stopPropagation()
      }}
    >
      <p class={styles.question}>{payeeWordsOffLine((props.bill.payee_pattern ?? '').trim())}</p>
      <Show when={!rowIsReadOnly(props.bill.profile_id ?? null)}>
        <div class={styles.actions}>
          <button
            type="button"
            class={styles.action}
            data-test-id="bill-payee-off-forget"
            disabled={forgetting()}
            onClick={() => void forget()}
          >
            {forgetting() ? BILL_ASKS.forgetting : BILL_ASKS.forget}
          </button>
        </div>
      </Show>
      <Show when={error()}>
        <p class={styles.question} role="alert" data-test-id="bill-payee-off-error">
          {error()?.()}
        </p>
      </Show>
    </div>
  )
}
