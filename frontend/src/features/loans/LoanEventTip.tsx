/**
 * The "i" beside a recalculation or a sum on the Loans page: the app's one InfoTip, whose panel
 * says, one fact a line, what happened and how it was worked out (loanEventCopy.ts,
 * loanCostCopy.ts). Several explanations in one place follow each other under their own titles.
 * `leading` puts it before its figure, for a figure in a right-aligned column.
 */
import { For, Show } from 'solid-js'
import InfoTip from '../../components/InfoTip'
import styles from './Loans.module.css'
import type { EventCopy } from './loanEventCopy'

export default function LoanEventTip(props: {
  copies: EventCopy[]
  label: string
  testId: string
  leading?: boolean
  /** The line keeps its height; the box reaches into the free space around it (InfoTip). */
  overhang?: boolean
}) {
  return (
    <InfoTip
      text={props.copies[0].title}
      label={props.label}
      leading={props.leading}
      overhang={props.overhang}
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
