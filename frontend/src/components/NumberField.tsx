/**
 * NumberField — a numeric input that lets you finish typing.
 *
 * Binding `value={someNumber}` and writing back `Number(e.currentTarget.value)` on every
 * keystroke means the model fights the keyboard. Clear the box and `Number('')` is 0, so
 * the effect writes "0" straight back in and the field cannot be emptied.
 *
 * It is worse than cosmetic on a number input, because a partly-typed number is not a
 * number: while you are typing "3.75", the moment the text reads "3." the element reports
 * an empty value and enters its bad-input state. Anything that writes to `value` at that
 * instant discards the "3." you can still see in the box.
 *
 * So the element owns its text for as long as it has focus, and the model owns it the rest
 * of the time. Keystrokes still parse and still report upward — the projection stays live
 * — but nothing is written back under the caret. On blur the canonical number is displayed,
 * which is also what turns "007" into "7".
 *
 * Money (`amount`) is a text field read as every amount in the app is (core/typedNumber.ts):
 * "1.150" is a thousand one hundred and fifty, "1.150,50" has cents, where a number field hands
 * over 1.15 and nothing at all. It shows a stored value to the cent. Years, ages and percentages
 * stay number fields.
 */
import { createEffect, untrack } from 'solid-js'
import { sentAmount, writeAmount } from '../core/typedNumber'

/**
 * `E` is what an empty box means: a number (0 unless `emptyValue` says otherwise), or `null` for
 * a field that may be left empty, whose `null` value shows an empty box with its placeholder.
 */
export interface NumberFieldProps<E extends number | null = number> {
  value: number | E
  onChange: (value: number | E) => void
  /** What an emptied field means. Defaults to 0. */
  emptyValue?: E
  /** Money: typed as text and read as an amount, shown to the cent. */
  amount?: boolean
  step?: string
  min?: string
  max?: string
  inputMode?: 'none' | 'text' | 'tel' | 'url' | 'email' | 'numeric' | 'decimal' | 'search'
  enterKeyHint?: 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send'
  onEnter?: () => void
  onFocus?: () => void
  onBadInput?: (bad: boolean) => void
  ref?: (el: HTMLInputElement) => void
  class?: string
  ariaLabel?: string
  /** 'true' while a form marks the field (`Field`'s `aria-invalid`). */
  ariaInvalid?: 'true'
  /** The ids of the message and hint that describe the field (`Field`'s `aria-describedby`). */
  ariaDescribedBy?: string
  testId?: string
  id?: string
  disabled?: boolean
  placeholder?: string
  required?: boolean
}

export default function NumberField<E extends number | null = number>(props: NumberFieldProps<E>) {
  let el!: HTMLInputElement
  /** The value the field held when it took focus. */
  let opened: number | null = null

  /**
   * What the box is given for a value: nothing for `null`, an amount to the cent. A number input
   * takes "3.75" in every language and draws it as the browser does; "3,75" would empty it.
   */
  const shown = (value: number | null): string => {
    if (value === null) return ''
    return props.amount ? writeAmount(value) : String(value)
  }

  // Deliberately not `value={String(props.value)}`: that compiles to an effect that writes
  // on every model change, including the ones this field just caused.
  createEffect(() => {
    const next = shown(props.value)
    if (document.activeElement === el) return
    if (el.value !== next) el.value = next
  })

  return (
    <input
      ref={(node) => {
        el = node
        props.ref?.(node)
      }}
      id={props.id}
      type={props.amount ? 'text' : 'number'}
      inputmode={props.amount ? 'decimal' : props.inputMode}
      enterkeyhint={props.enterKeyHint}
      autocomplete={props.amount ? 'off' : undefined}
      step={props.amount ? undefined : props.step}
      min={props.amount ? undefined : props.min}
      max={props.amount ? undefined : props.max}
      class={props.class}
      data-test-id={props.testId}
      aria-label={props.ariaLabel}
      aria-invalid={props.ariaInvalid}
      aria-describedby={props.ariaDescribedBy}
      disabled={props.disabled}
      placeholder={props.placeholder}
      required={props.required}
      value={untrack(() => shown(props.value))}
      onFocus={() => {
        opened = props.value
        props.onFocus?.()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.isComposing && props.onEnter) {
          e.preventDefault()
          props.onEnter()
        }
      }}
      onInput={(e) => {
        const bad = e.currentTarget.validity.badInput
        props.onBadInput?.(bad)
        const text = e.currentTarget.value
        if (text === '') {
          // Either the box is genuinely empty or it holds something not yet a number
          // ("3.", "-"). Both read as ''. Treating the first as a value and the second as
          // a pause is impossible from here, so both leave the text alone and report the
          // empty reading; a half-typed decimal lands on its real value one keystroke on.
          if (!bad) props.onChange(props.emptyValue === undefined ? 0 : props.emptyValue)
          return
        }
        if (props.amount) {
          // The text it opened with stands for the stored amount (123.456 shows as "123.46").
          // Text that is no amount yet ("-", "12.34.5") reads as empty, as a number field's does.
          const sent = sentAmount(text, opened)
          const amount = typeof sent === 'number' ? sent : null
          props.onChange(amount ?? (props.emptyValue === undefined ? 0 : props.emptyValue))
          return
        }
        const parsed = Number(text)
        if (Number.isFinite(parsed)) props.onChange(parsed)
      }}
      onBlur={() => {
        // Show the canonical number now that the caret has gone.
        props.onBadInput?.(false)
        el.value = shown(props.value)
      }}
    />
  )
}
