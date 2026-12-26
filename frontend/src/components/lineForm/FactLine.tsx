/** Something the form knows and does not ask, on the line like the rest: when a bill was paid, and at its
    end the word that undoes it. */
import { Show } from 'solid-js'
import ErrorGlyph from '../form/ErrorGlyph'
import Line from './Line'
import styles from './lineForm.module.css'
import type { JSX } from 'solid-js'
import type { AskedLine } from './Line'

export default function FactLine(
  props: Pick<AskedLine, 'icon' | 'info' | 'infoTestId' | 'testId'> & {
    name: string
    children: JSX.Element
    /** What it is, beside it as beside any answer: "Loan". */
    label?: string
    /** What can be done about it, a word: "Mark unpaid". */
    action?: { label: string; testId?: string; busy?: boolean; disabled?: boolean; run: () => void }
    /** In its place: a button of its own, which wears `lineStyles.act`. */
    end?: JSX.Element
    /** Why that did not work. */
    failed?: string | null
    failedTestId?: string
  }
): JSX.Element {
  return (
    <Line
      name={props.name}
      icon={props.icon}
      answered
      optional
      info={props.info}
      infoTestId={props.infoTestId}
      foot={
        <Show when={props.failed}>
          <p class={styles.error} role="alert" data-test-id={props.failedTestId}>
            <ErrorGlyph />
            <span>{props.failed}</span>
          </p>
        </Show>
      }
    >
      <div class={`${styles.row} ${styles.fact}`} data-test-id={props.testId}>
        <span class={styles.value}>{props.children}</span>
        <Show when={props.label}>
          <span class={styles.label}>{props.label}</span>
        </Show>
        {props.end}
        <Show when={props.action}>
          {(action) => (
            <button
              type="button"
              class={styles.act}
              data-test-id={action().testId}
              // Not disabled while it works: a disabled button loses the focus of who pressed it.
              aria-disabled={action().busy || undefined}
              disabled={action().disabled}
              onClick={() => {
                if (!action().busy) action().run()
              }}
            >
              {action().label}
            </button>
          )}
        </Show>
      </div>
    </Line>
  )
}
