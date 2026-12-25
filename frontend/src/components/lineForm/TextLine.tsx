/**
 * A question answered by typing: a name, an amount, a note. Enter goes on to the next question without an
 * answer, and saves the form when there is none.
 */
import { Show } from 'solid-js'
import { fieldParts } from '../form/fieldParts'
import Line, { Asked } from './Line'
import styles from './lineForm.module.css'
import { useLines } from './lines'
import type { JSX } from 'solid-js'
import type { FieldName, Form, FormValues } from '../form'
import type { AskedLine } from './Line'

export interface TextLineProps<T extends FormValues> extends AskedLine {
  form: Form<T>
  name: FieldName<T>
  /** What the form holds, as text. */
  value: string
  onInput: (value: string) => void
  /** `title` for the name of the thing itself, `amount` for what it costs: larger than the rest. */
  look?: 'title' | 'amount'
  /** Stands before the answer: the currency of an amount. */
  sign?: string
  /** Stands after it: "%", "months". */
  unit?: string
  /** A text of several lines, where Enter starts the next. */
  several?: boolean
  type?: 'text' | 'url' | 'email'
  inputmode?: JSX.InputHTMLAttributes<HTMLInputElement>['inputmode']
  autocomplete?: string
  autocapitalize?: 'off' | 'none' | 'on' | 'sentences' | 'words' | 'characters'
  maxlength?: number
  spellcheck?: boolean
  disabled?: boolean
  id?: string
}

export default function TextLine<T extends FormValues>(props: TextLineProps<T>): JSX.Element {
  const lines = useLines()
  const parts = fieldParts(props)
  let control!: HTMLInputElement | HTMLTextAreaElement
  const last = () => lines.next(props.name) === undefined
  const common = {
    get id() {
      return parts.controlId
    },
    get 'aria-invalid'() {
      return parts.message() === undefined ? undefined : ('true' as const)
    },
    get 'aria-describedby'() {
      return parts.describedBy()
    },
    get required() {
      return props.required ?? props.optional !== true
    },
  }
  return (
    <Line
      name={props.name}
      icon={props.icon}
      answered={props.value !== ''}
      optional={props.optional}
      parts={parts}
      hint={props.hint}
      info={props.info}
      infoTestId={props.infoTestId}
      look={props.look}
      focus={() => {
        control.focus({ preventScroll: true })
      }}
    >
      <label class={styles.row} for={parts.controlId}>
        <Show when={props.sign}>
          <span class={styles.sign} aria-hidden="true">
            {props.sign}
          </span>
        </Show>
        <Asked id={parts.labelId}>{props.label}</Asked>
        <Show
          when={props.several}
          fallback={
            <input
              {...common}
              ref={(el) => {
                control = el
              }}
              class={`tc-bare ${styles.field}`}
              // Its letters are 17 px and more: the rule that keeps a phone from zooming in lets it be.
              data-allow-large-font=""
              type={props.type ?? 'text'}
              inputmode={props.inputmode ?? (props.look === 'amount' ? 'decimal' : undefined)}
              autocomplete={props.autocomplete ?? 'off'}
              autocapitalize={props.autocapitalize}
              maxlength={props.maxlength}
              spellcheck={props.spellcheck}
              disabled={props.disabled}
              enterkeyhint={last() ? 'done' : 'next'}
              data-test-id={props.testId}
              value={props.value}
              onInput={(event) => {
                props.onInput(event.currentTarget.value)
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.isComposing) return
                const next = lines.next(props.name)
                if (next === undefined) return
                event.preventDefault()
                lines.go(next)
              }}
            />
          }
        >
          <textarea
            {...common}
            ref={(el) => {
              control = el
            }}
            class={`tc-bare ${styles.field}`}
            data-allow-large-font=""
            rows={1}
            maxlength={props.maxlength}
            spellcheck={props.spellcheck}
            disabled={props.disabled}
            data-test-id={props.testId}
            value={props.value}
            onInput={(event) => {
              props.onInput(event.currentTarget.value)
            }}
          />
        </Show>
        <Show when={props.unit}>
          <span class={styles.unit} aria-hidden="true">
            {props.unit}
          </span>
        </Show>
      </label>
    </Line>
  )
}
