/**
 * A question answered by typing: a name, an amount, a note. Enter goes on to the next question without an
 * answer, and saves the form when there is none.
 *
 * The name of the thing and a note take as many lines as their words need. A number (`sign`, `unit`) is as it
 * was typed while one types, and as it was read once one is done (core/typedNumber.ts amountAtRest): 10000
 * is 10,000 and 126,5 is 126.50. A long amount is set smaller, so it is never cut off.
 *
 * With `under` it has questions of its own: the payment a rate starts with. They are there while one is at
 * it, and what is wrong with one of them is said here while they are not.
 */
import { createEffect, For, mergeProps, Show } from 'solid-js'
import {
  amountAtRest,
  belowZero,
  quantityAtRest,
  readAmount,
  turnedAmount,
  unitPriceAtRest,
  writeAmount,
} from '../../core/typedNumber'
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
  /** Stands before the answer, which is an amount of this currency. */
  sign?: string
  /** Stands after it, a number that is no money: "%", "months". */
  unit?: string
  /** A count or, with its `sign`, a price of one of many: any number of decimals (readQuantity). */
  exact?: boolean
  /** Its letters are drawn as capitals; the form holds them as they were typed. */
  capitals?: boolean
  /**
   * The word for an amount below zero: "Owed". It is a button under it that turns the sign, since a phone's
   * keys for numbers have no minus.
   */
  below?: string
  /** Two buttons under an amount that change it by this much, without the keyboard. */
  nudge?: { by: number; less: string; more: string }
  /** Amounts people mostly mean, a button each that fills it in. */
  offers?: readonly { amount: number; label: string }[]
  /** A text of several paragraphs, where Enter starts the next line. */
  several?: boolean
  type?: 'text' | 'url' | 'email'
  inputmode?: JSX.InputHTMLAttributes<HTMLInputElement>['inputmode']
  autocomplete?: string
  autocapitalize?: 'off' | 'none' | 'on' | 'sentences' | 'words' | 'characters'
  maxlength?: number
  spellcheck?: boolean
  disabled?: boolean
  id?: string
  /** Its own questions, a `<LineForm of={its name}>`, and what the form calls them. */
  under?: { names: readonly FieldName<T>[]; draw: () => JSX.Element }
}

export default function TextLine<T extends FormValues>(props: TextLineProps<T>): JSX.Element {
  const lines = useLines()
  const parts = fieldParts<T>(
    mergeProps(props, {
      speaksFor: () => (lines.open() === props.name ? [] : (props.under?.names ?? [])),
    })
  )
  const signId = `${parts.controlId}-sign`
  const unitId = `${parts.controlId}-unit`
  let control!: HTMLInputElement | HTMLTextAreaElement
  const last = () => lines.next(props.name) === undefined
  const onEnter = (
    event: KeyboardEvent & { currentTarget: HTMLInputElement | HTMLTextAreaElement }
  ) => {
    if (event.key !== 'Enter' || event.isComposing) return
    const next = lines.next(props.name)
    if (next !== undefined) {
      event.preventDefault()
      lines.go(next)
    } else if (props.look === 'title') {
      // An <input> sends its form by itself; the name stands in a field of several lines.
      event.preventDefault()
      event.currentTarget.form?.requestSubmit()
    }
  }
  const common = {
    get id() {
      return parts.controlId
    },
    get 'aria-invalid'() {
      return parts.message() === undefined ? undefined : ('true' as const)
    },
    get 'aria-describedby'() {
      // Its sign and its unit are hidden where they stand, and said with the answer.
      const measure = [props.sign && signId, props.unit && unitId]
      return [...measure, parts.describedBy()].filter(Boolean).join(' ') || undefined
    },
    get required() {
      return props.required ?? props.optional !== true
    },
    get disabled() {
      return props.disabled
    },
    get maxlength() {
      return props.maxlength
    },
    get spellcheck() {
      return props.spellcheck
    },
    get autocapitalize() {
      return props.capitals ? ('characters' as const) : props.autocapitalize
    },
    // Its letters are 17 px and more: the rule that keeps a phone from zooming in lets it be.
    'data-allow-large-font': '',
    get 'data-test-id'() {
      return props.testId
    },
  }
  const change = (by: number) => {
    const cents = Math.round(((readAmount(props.value) ?? 0) + by) * 100)
    props.onInput(writeAmount(Math.max(0, cents) / 100))
  }
  const turn = () => {
    props.onInput(turnedAmount(props.value))
    // No amount yet, or zero: its digits come next. Where the button goes with the minus (cash), it would
    // take the focus along.
    if (!readAmount(props.value) || !props.below) control.focus({ preventScroll: true })
  }
  const Below = (below: { word: string }) => (
    <div class={`${styles.foot} ${styles.nudge}`} data-below="">
      <button
        type="button"
        class={`${styles.act} tc-choice`}
        aria-pressed={belowZero(props.value)}
        data-test-id={props.testId && `${props.testId}-below`}
        onClick={turn}
      >
        {below.word}
      </button>
    </div>
  )
  const Nudge = (nudge: { by: number; less: string; more: string }) => (
    <div class={`${styles.foot} ${styles.nudge}`}>
      <button
        type="button"
        class={styles.act}
        data-test-id={props.testId && `${props.testId}-less`}
        onClick={() => {
          change(-nudge.by)
        }}
      >
        {nudge.less}
      </button>
      <button
        type="button"
        class={styles.act}
        data-test-id={props.testId && `${props.testId}-more`}
        onClick={() => {
          change(nudge.by)
        }}
      >
        {nudge.more}
      </button>
    </div>
  )
  const Offers = () => (
    <div class={`${styles.foot} ${styles.nudge}`}>
      <For each={props.offers}>
        {(offer) => (
          <button
            type="button"
            class={styles.act}
            data-test-id={props.testId && `${props.testId}-offer`}
            onClick={() => {
              props.onInput(writeAmount(offer.amount))
            }}
          >
            {offer.label}
          </button>
        )}
      </For>
    </div>
  )
  /** A number: an amount of money, or a quantity with its unit. */
  const isNumber = () =>
    props.look === 'amount' ||
    props.sign !== undefined ||
    props.unit !== undefined ||
    props.exact === true
  const atRest = (text: string) => {
    if (props.exact && props.sign !== undefined) return unitPriceAtRest(text)
    return props.exact || props.unit !== undefined ? quantityAtRest(text) : amountAtRest(text)
  }
  const Numeric = () => {
    // Written while nobody types in it, and left alone while they do.
    createEffect(() => {
      const text = props.value
      if (control.value === text) return
      control.value = document.activeElement === control ? text : atRest(text)
    })
    return (
      <span class={styles.sum} data-words={atRest(props.value)}>
        <input
          {...common}
          data-value={props.value}
          ref={(el) => {
            control = el
          }}
          class={`tc-bare ${styles.field}`}
          type="text"
          inputmode={props.inputmode ?? 'decimal'}
          autocomplete="off"
          enterkeyhint={last() ? 'done' : 'next'}
          onInput={(event) => {
            props.onInput(event.currentTarget.value)
          }}
          onFocus={(event) => {
            const field = event.currentTarget
            if (field.value === props.value) return
            // Tab chooses all of it, to be typed over.
            const all = field.selectionStart === 0 && field.selectionEnd === field.value.length
            field.value = props.value
            if (all) field.select()
          }}
          onBlur={(event) => {
            event.currentTarget.value = atRest(props.value)
          }}
          onKeyDown={onEnter}
        />
      </span>
    )
  }
  const Words = () => (
    <span
      class={styles.grow}
      classList={{ [styles.capitals]: props.capitals }}
      data-words={props.value}
    >
      <textarea
        {...common}
        ref={(el) => {
          control = el
        }}
        class={`tc-bare ${styles.field}`}
        rows={1}
        autocomplete={props.autocomplete ?? 'off'}
        enterkeyhint={props.several ? undefined : last() ? 'done' : 'next'}
        value={props.value}
        onInput={(event) => {
          const text = event.currentTarget.value
          // A name pasted with its line breaks is one line.
          props.onInput(props.several ? text : text.replace(/\s*\n\s*/g, ' '))
        }}
        onKeyDown={(event) => {
          if (!props.several) onEnter(event)
        }}
      />
    </span>
  )
  const Plain = () => (
    <input
      {...common}
      ref={(el) => {
        control = el
      }}
      class={`tc-bare ${styles.field}`}
      type={props.type ?? 'text'}
      inputmode={props.inputmode}
      autocomplete={props.autocomplete ?? 'off'}
      enterkeyhint={last() ? 'done' : 'next'}
      value={props.value}
      onInput={(event) => {
        props.onInput(event.currentTarget.value)
      }}
      onKeyDown={onEnter}
    />
  )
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
      foot={
        <Show when={!props.disabled}>
          <Show when={props.nudge}>{(nudge) => <Nudge {...nudge()} />}</Show>
          <Show when={props.below}>{(word) => <Below word={word()} />}</Show>
          <Show when={props.offers?.length}>
            <Offers />
          </Show>
        </Show>
      }
      look={props.look}
      panel={props.under?.draw}
      eager
      focus={() => {
        control.focus({ preventScroll: true })
      }}
    >
      <label
        class={styles.row}
        for={parts.controlId}
        style={{
          '--signs':
            props.look === 'amount'
              ? atRest(props.value).length + (props.sign ?? '').length || 1
              : undefined,
          '--letters': props.look && props.label.length,
        }}
      >
        <Show when={props.sign}>
          <span id={signId} class={styles.sign} data-sign="" aria-hidden="true">
            {props.sign}
          </span>
        </Show>
        <Asked id={parts.labelId}>{props.label}</Asked>
        <Show
          when={props.several || props.look === 'title'}
          fallback={
            <Show when={isNumber()} fallback={<Plain />}>
              <Numeric />
            </Show>
          }
        >
          <Words />
        </Show>
        <Show when={props.unit}>
          <span id={unitId} class={styles.unit} data-unit="" aria-hidden="true">
            {props.unit}
          </span>
        </Show>
      </label>
    </Line>
  )
}
