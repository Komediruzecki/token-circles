/**
 * Which kind of thing a form is about, at its head: Expense, Income or Transfer; Bill or Subscription. Two
 * or three short words beside each other, or four two by two, one of them always chosen, before the line
 * begins.
 */
import { For, Show } from 'solid-js'
import ErrorGlyph from '../form/ErrorGlyph'
import { fieldParts } from '../form/fieldParts'
import styles from './lineForm.module.css'
import type { JSX } from 'solid-js'
import type { FieldName, Form, FormValues } from '../form'

export interface KindTrackProps<T extends FormValues, K extends string> {
  form: Form<T>
  name: FieldName<T>
  /** What is chosen here, for a screen reader: "Type". */
  label: string
  kinds: readonly { value: K; label: string; testId?: string }[]
  value: K
  onChoose: (kind: K) => void
  disabled?: boolean
  testId?: string
}

export default function KindTrack<T extends FormValues, K extends string>(
  props: KindTrackProps<T, K>
): JSX.Element {
  const parts = fieldParts(props)
  let track!: HTMLDivElement
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (step === undefined || props.disabled) return
    event.preventDefault()
    const at = props.kinds.findIndex((kind) => kind.value === props.value) + step
    const next = props.kinds[(at + props.kinds.length) % props.kinds.length]!
    props.onChoose(next.value)
    track.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
  }
  return (
    <div class={styles.kinds} classList={{ [styles.twoByTwo]: props.kinds.length > 3 }}>
      <div
        ref={track}
        id={parts.controlId}
        class="tc-track"
        role="radiogroup"
        aria-label={props.label}
        aria-invalid={parts.message() === undefined ? undefined : 'true'}
        aria-describedby={parts.describedBy()}
        data-test-id={props.testId}
        data-value={props.value}
        onKeyDown={onKeyDown}
      >
        <For each={props.kinds}>
          {(kind) => (
            <button
              type="button"
              role="radio"
              class="tc-segment tc-choice"
              aria-checked={kind.value === props.value}
              tabindex={kind.value === props.value ? 0 : -1}
              disabled={props.disabled}
              data-value={kind.value}
              data-test-id={kind.testId}
              onClick={() => {
                props.onChoose(kind.value)
              }}
            >
              {kind.label}
            </button>
          )}
        </For>
      </div>
      <Show when={parts.message()}>
        {(text) => (
          <p id={parts.errorId} class={styles.error}>
            <ErrorGlyph />
            <span>{text()}</span>
          </p>
        )}
      </Show>
    </div>
  )
}
