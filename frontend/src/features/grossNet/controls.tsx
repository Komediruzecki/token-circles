/** The page's own small controls: a count, a choice of a few, an amount. */
import { createEffect, For } from 'solid-js'
import styles from './GrossNet.module.css'
import { MAX_AMOUNT } from './payAdvanced'
import { parseAmount, shownAmount } from './payForm'
import type { Cents } from '../../../../shared/pay/types'

export const Chevron = () => (
  <svg viewBox="0 0 24 24" class={styles.icon} aria-hidden="true">
    <path d="M9 5l7 7-7 7" />
  </svg>
)

interface StepperProps {
  /** The id of the words it counts. */
  labelledBy: string
  value: number
  min?: number
  max: number
  less: string
  more: string
  testId: string
  onPick: (value: number) => void
}

export function Stepper(props: StepperProps) {
  return (
    <span class={styles.stepper} role="group" aria-labelledby={props.labelledBy}>
      <button
        type="button"
        aria-label={props.less}
        disabled={props.value <= (props.min ?? 0)}
        data-test-id={`${props.testId}-less`}
        onClick={() => {
          props.onPick(props.value - 1)
        }}
      >
        <svg viewBox="0 0 24 24" class={styles.icon} aria-hidden="true">
          <path d="M6 12h12" />
        </svg>
      </button>
      <span class={styles.count} data-test-id={props.testId}>
        {props.value}
      </span>
      <button
        type="button"
        aria-label={props.more}
        disabled={props.value >= props.max}
        data-test-id={`${props.testId}-more`}
        onClick={() => {
          props.onPick(props.value + 1)
        }}
      >
        <svg viewBox="0 0 24 24" class={styles.icon} aria-hidden="true">
          <path d="M6 12h12M12 6v12" />
        </svg>
      </button>
    </span>
  )
}

/** Where an arrow, Home or End leads in a row of `count`; null for any other key. */
export function stepTo(key: string, at: number, count: number): number | null {
  if (key === 'ArrowRight' || key === 'ArrowDown') return (at + 1) % count
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (at - 1 + count) % count
  if (key === 'Home') return 0
  return key === 'End' ? count - 1 : null
}

interface PickProps<T extends string | number> {
  label: string
  choices: readonly (readonly [value: T, words: string])[]
  value: T
  testId: string
  onPick: (value: T) => void
}

/** One of a few, all of them in sight: a radio group, one stop for Tab and the arrows inside. */
export function Pick<T extends string | number>(props: PickProps<T>) {
  let group!: HTMLSpanElement
  const onKeyDown = (e: KeyboardEvent) => {
    const at = props.choices.findIndex(([value]) => value === props.value)
    const to = stepTo(e.key, at, props.choices.length)
    if (to === null) return
    e.preventDefault()
    props.onPick(props.choices[to]![0])
    ;(group.children[to] as HTMLElement).focus()
  }
  return (
    <span
      ref={group}
      class={styles.pick}
      role="radiogroup"
      aria-label={props.label}
      data-test-id={props.testId}
      onKeyDown={onKeyDown}
    >
      <For each={props.choices}>
        {([value, words]) => (
          <button
            type="button"
            role="radio"
            aria-checked={value === props.value}
            tabIndex={value === props.value ? 0 : -1}
            data-test-id={`${props.testId}-${value}`}
            onClick={() => {
              if (value !== props.value) props.onPick(value)
            }}
          >
            {words}
          </button>
        )}
      </For>
    </span>
  )
}

interface AmountProps {
  label: string
  value: Cents
  describedBy?: string
  bad?: boolean
  testId: string
  /** Every key. */
  onType: (value: Cents) => void
  /** Left with another amount than it was entered with. */
  onDone: () => void
}

/** An amount in euro. Empty is nothing. The field owns its text while somebody types in it. */
export function AmountField(props: AmountProps) {
  let input!: HTMLInputElement
  let entered = 0
  createEffect(() => {
    const { value } = props
    // Typed text is left alone while it means this amount; another profile's never does.
    const typed = document.activeElement === input && (parseAmount(input.value) ?? 0) === value
    if (!typed) input.value = shownAmount(value)
  })
  return (
    <span class={styles.field}>
      <span aria-hidden="true">€</span>
      <input
        ref={input}
        inputmode="decimal"
        enterkeyhint="done"
        autocomplete="off"
        placeholder="0"
        maxLength={12}
        aria-label={props.label}
        aria-describedby={props.describedBy}
        aria-invalid={props.bad ? 'true' : undefined}
        data-test-id={props.testId}
        onFocus={() => {
          entered = props.value
        }}
        onInput={(e) => {
          props.onType(Math.min(parseAmount(e.currentTarget.value) ?? 0, MAX_AMOUNT))
        }}
        onBlur={() => {
          input.value = shownAmount(props.value)
          if (props.value !== entered) props.onDone()
        }}
      />
    </span>
  )
}
