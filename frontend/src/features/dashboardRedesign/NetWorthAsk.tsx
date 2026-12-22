/**
 * "Count your loans in net worth?": asked once above the Summary, for a profile with a loan saved
 * before loans counted (migration 0075). Each loan with what it owes, "Count them", and a close
 * that leaves them out. The line under net worth's figure asks again.
 */
import { For, Show } from 'solid-js'
import shell from '../redesignShell/RedesignShell.module.css'
import DashboardCard from './DashboardCard'
import styles from './NetWorthAsk.module.css'
import { owedText } from './netWorthParts'

export interface NetWorthAskProps {
  loans: readonly { id: number; name: string; owed: number }[]
  busy: boolean
  /** Why counting them failed, under the buttons. */
  error: string | null
  onCount: () => void
  /** Add account on Property; the loans are counted once it is saved. */
  onAddHome: () => void
  onClose: () => void
  class?: string
}

export default function NetWorthAsk(props: NetWorthAskProps) {
  return (
    <DashboardCard
      title={
        props.loans.length === 1
          ? 'Count your loan in net worth?'
          : 'Count your loans in net worth?'
      }
      testId="net-worth-ask"
      class={props.class}
      headerAction={
        <button
          type="button"
          class={styles.close}
          aria-label={
            props.loans.length === 1
              ? 'Close, and leave the loan out'
              : 'Close, and leave the loans out'
          }
          data-test-id="net-worth-ask-close"
          onClick={() => {
            props.onClose()
          }}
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
      }
    >
      <ul class={styles.loans}>
        <For each={props.loans}>
          {(loan) => (
            <li class={styles.loan} data-test-id="net-worth-ask-loan">
              <span class={styles.name}>{loan.name}</span>
              <span class={styles.owed}>{owedText(loan.owed)}</span>
            </li>
          )}
        </For>
      </ul>
      <div class={styles.actions}>
        <button
          type="button"
          class={shell.btnPrimary}
          classList={{ [styles.action]: true }}
          data-test-id="net-worth-ask-count"
          disabled={props.busy}
          onClick={() => {
            props.onCount()
          }}
        >
          {props.loans.length === 1 ? 'Count it' : 'Count them'}
        </button>
        <button
          type="button"
          class={shell.btnSecondary}
          classList={{ [styles.action]: true }}
          data-test-id="net-worth-ask-home"
          disabled={props.busy}
          onClick={() => {
            props.onAddHome()
          }}
        >
          Add your home's value
        </button>
      </div>
      <Show when={props.error}>
        <p class={styles.error} role="alert" data-test-id="net-worth-ask-error">
          {props.error}
        </p>
      </Show>
    </DashboardCard>
  )
}
