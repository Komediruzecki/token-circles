/**
 * The "i" beside a recalculation or a sum on the Loans page: a 44 px target whose panel says, one
 * fact a line, what happened and how it was worked out (loanEventCopy.ts, loanCostCopy.ts). Several
 * explanations in one place follow each other under their own titles.
 */
import { For, Show } from 'solid-js'
import InfoTip from '../../components/InfoTip'
import styles from './Loans.module.css'
import type { EventCopy } from './loanEventCopy'

export default function LoanEventTip(props: {
  copies: EventCopy[]
  label: string
  testId: string
}) {
  return (
    <InfoTip
      text={props.copies[0].title}
      label={props.label}
      class={styles.eventTip}
      testId={props.testId}
    >
      <For each={props.copies}>
        {(copy, i) => (
          <>
            <Show when={i() > 0}>
              <p class={styles.eventTitle}>{copy.title}</p>
            </Show>
            <ul class={styles.eventLines}>
              <For each={copy.lines}>{(line) => <li>{line}</li>}</For>
            </ul>
          </>
        )}
      </For>
    </InfoTip>
  )
}
