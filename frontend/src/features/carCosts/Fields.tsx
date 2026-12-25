/**
 * The page's own fields: a label at the left, the value at the right, a slider and the words for a
 * value that does not fit under them.
 */
import { createEffect, createUniqueId, Show, untrack } from 'solid-js'
import ErrorGlyph from '../../components/form/ErrorGlyph'
import InfoTip from '../../components/InfoTip'
import ScaleRange from '../../components/ScaleRange'
import { readTyped, writeAmount, writeQuantity } from '../../core/typedNumber'
import { positionOf } from '../../utils/sliderScale'
import styles from './CarCosts.module.css'
import { sourceLink, sourceWords } from './carWords'
import { Chevron } from './icons'
import type { JSX } from 'solid-js'
import type { Source } from '../../../../shared/carCosts/typical'
import type { NumberKind } from '../../core/typedNumber'
import type { SliderScale } from '../../utils/sliderScale'
import type { Typed } from './carPlanState'

export interface Control {
  id: string
  invalid: boolean
  describedBy: string | undefined
}

export function FieldRow(props: {
  label: string
  /** What the label is about, for a screen reader, where the row it stands in says it to the eye. */
  about?: string
  /** Small, under the label. */
  note?: string
  /** The i beside the label: what it is about, and where the typical figure comes from. */
  tip?: { label: string; source: Source }
  error?: string
  children: (control: Control) => JSX.Element
  /** Under the value: a slider. */
  below?: JSX.Element
  /** Last, under the words of a value that does not fit. */
  after?: JSX.Element
}) {
  const id = `car-${createUniqueId()}`
  const control: Control = {
    id,
    get invalid() {
      return Boolean(props.error)
    },
    get describedBy() {
      return props.error ? `${id}-error` : undefined
    },
  }
  return (
    <div class={styles.field}>
      <div class={styles.fieldHead}>
        <span class={styles.fieldName}>
          <label for={id}>
            {props.label}
            <Show when={props.about}>
              {(about) => <span class={styles.unseen}>, {about()}</span>}
            </Show>
          </label>
          <Show when={props.note}>{(note) => <small>{note()}</small>}</Show>
        </span>
        <Show when={props.tip}>
          {(tip) => <SourceTip label={tip().label} source={tip().source} />}
        </Show>
        <span class={styles.fieldValue}>{props.children(control)}</span>
      </div>
      {props.below}
      <Show when={props.error}>
        {(words) => (
          <p id={`${id}-error`} class={styles.error}>
            <ErrorGlyph />
            <span>{words()}</span>
          </p>
        )}
      </Show>
      {props.after}
    </div>
  )
}

/** The i of a figure: where it comes from, with the way there. */
export function SourceTip(props: { label: string; source: Source }) {
  return (
    <InfoTip text={sourceWords(props.source)} label={props.label} interactive overhang>
      <Show when={sourceLink(props.source)}>
        {(link) => (
          <a class={styles.tipLink} href={link().url} target="_blank" rel="noopener noreferrer">
            {link().name}
          </a>
        )}
      </Show>
    </InfoTip>
  )
}

/** A slider under an amount, drawn as one line up to its thumb. */
export function Slider(props: {
  scale: SliderScale
  value: number
  label: string
  valueText: (value: number) => string
  onChange: (value: number) => void
  testId: string
}) {
  const along = () => (positionOf(props.scale, props.value) / props.scale.last) * 100
  return (
    <div class={styles.slider} style={{ '--along': `${along().toFixed(2)}%` }}>
      <ScaleRange
        scale={props.scale}
        value={props.value}
        onChange={props.onChange}
        valueText={props.valueText}
        ariaLabel={props.label}
        testId={props.testId}
        readOnlyOk
      />
    </div>
  )
}

/**
 * A number to type. While the field has focus its text is the person's alone; at rest it shows the
 * value with its unit and its thousands. Empty means the typical figure, which the placeholder says.
 */
export function TypedNumber(props: {
  control: Control
  value: Typed
  decimals: number
  /**
   * How "1.150" reads: a thousand in an amount, one and fifteen hundredths in a quantity. Fields
   * with three decimals or more (a price per litre) hold quantities, the rest amounts, unless this
   * says otherwise: a rate or a use for 100 km is a quantity with two.
   */
  kind?: NumberKind
  /** The value at rest: "€8,000", "12,000 km". */
  write: (value: number) => string
  placeholder?: string
  onChange: (value: Typed) => void
  onLeave: () => void
  testId?: string
}) {
  let el!: HTMLInputElement
  /** What the field showed when it took focus, and the value that text stands for. */
  let opened: { text: string; value: Typed } | undefined
  const kind = (): NumberKind => props.kind ?? (props.decimals < 3 ? 'amount' : 'quantity')
  const atRest = () =>
    typeof props.value === 'number' ? props.write(props.value) : (props.value ?? '')

  createEffect(() => {
    const next = atRest()
    if (document.activeElement !== el && el.value !== next) el.value = next
  })

  return (
    <input
      ref={el}
      id={props.control.id}
      type="text"
      class={styles.number}
      inputmode={props.decimals === 0 ? 'numeric' : 'decimal'}
      enterkeyhint="done"
      autocomplete="off"
      placeholder={props.placeholder}
      aria-invalid={props.control.invalid ? 'true' : undefined}
      aria-describedby={props.control.describedBy}
      data-test-id={props.testId}
      data-read-only-ok=""
      value={untrack(atRest)}
      onFocus={() => {
        // Written as the reader reads it back: a stored 123.456 in a money field opens as "123.46",
        // which "123.456" would not (it reads as 123456). While the text is still that, the value
        // stays the stored one.
        const value = props.value
        if (typeof value !== 'number') el.value = value ?? ''
        else el.value = kind() === 'amount' ? writeAmount(value) : writeQuantity(value)
        opened = { text: el.value, value }
        el.select()
      }}
      onInput={() => {
        props.onChange(el.value === opened?.text ? opened.value : readTyped(el.value, kind()))
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') el.blur()
      }}
      onBlur={() => {
        el.value = atRest()
        props.onLeave()
      }}
    />
  )
}

/**
 * A choice from a short list, as the value it is set to. What is typical is an answer of its own at
 * the top: picking the same thing further down makes it the person's, which no year moves.
 */
export function Pick(props: {
  control: Control
  value: string
  /** What stands for no answer (an empty value): "Typical, 2018", drawn like a placeholder. */
  typical?: string
  options: readonly { value: string; label: string }[]
  onChange: (value: string) => void
  testId?: string
}) {
  const options = () =>
    props.typical === undefined
      ? props.options
      : [{ value: '', label: props.typical }, ...props.options]
  return (
    <span class={styles.pick}>
      <select
        id={props.control.id}
        aria-invalid={props.control.invalid ? 'true' : undefined}
        aria-describedby={props.control.describedBy}
        data-test-id={props.testId}
        data-usual={props.typical !== undefined && props.value === '' ? '' : undefined}
        data-read-only-ok=""
        onChange={(event) => {
          props.onChange(event.currentTarget.value)
        }}
      >
        {options().map((option) => (
          <option value={option.value} selected={option.value === props.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Chevron />
    </span>
  )
}
