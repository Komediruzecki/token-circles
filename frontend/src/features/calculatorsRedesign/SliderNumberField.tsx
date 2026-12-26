import { Show } from 'solid-js'
import { formatNumber, formatPercent } from '../../../../shared/i18n/format'
import ScaleRange from '../../components/ScaleRange'
import { readField } from './calcHelpers'
import { CALCULATORS } from './calculators.messages'
import styles from './CalculatorsRedesign.module.css'
import type { JSX } from 'solid-js'
import type { NumberKind } from '../../core/typedNumber'
import type { SliderScale } from '../../utils/sliderScale'

export interface SliderNumberFieldProps {
  id: string
  label: string
  /** Current text shown in the numeric input (preserves intermediate keystrokes). */
  rawValue: string
  /** Current numeric value driving the range slider. */
  numericValue: number
  /**
   * The slider's values, for an amount of money: fine steps where most people are, a fixed
   * maximum, and the field for anything larger (utils/sliderScale.ts). Without it the slider is a
   * line from `min` to `max` in steps of `step`.
   */
  scale?: SliderScale
  min?: number
  max?: number
  step?: number
  inputMin?: number
  inputMax?: number
  prefix?: string
  suffix?: string
  /**
   * How "1.150" reads: a thousand in an amount, one and fifteen hundredths in a quantity. A field
   * with a currency in front is an amount unless this says otherwise; any other a quantity.
   */
  kind?: NumberKind
  narrow?: boolean
  inputMode?: 'decimal' | 'numeric'
  inputTestId?: string
  sliderTestId?: string
  readOnlyOk?: boolean
  onTextChange: (raw: string, parsed: number) => void
  onSliderChange: (value: number) => void
  children?: JSX.Element
}

export default function SliderNumberField(props: SliderNumberFieldProps) {
  const lo = () => props.min ?? 0
  const hi = () => props.max ?? 100
  const sliderVal = () => {
    const v = Number.isFinite(props.numericValue) ? props.numericValue : lo()
    return Math.min(hi(), Math.max(lo(), v))
  }

  /** The value as the field shows it, read aloud with its sign: "€12,000", "7.5%", "10 yrs". */
  const valueText = (value: number) => {
    const size = Number.isFinite(value) ? Math.abs(value) : 0
    const amount = formatNumber(size)
    const { prefix: symbol, suffix: unit } = props
    let read = amount
    if (symbol) read = CALCULATORS.amountRead({ symbol, amount })
    else if (unit === '%') read = formatPercent(size, { maximumFractionDigits: 3 })
    else if (unit) read = CALCULATORS.unitRead({ amount, unit })
    return `${value < 0 ? '-' : ''}${read}`
  }

  const readOnlyAttr = () => (props.readOnlyOk ? '' : undefined)

  return (
    <div class={styles.sliderField}>
      <div class={styles.sliderHead}>
        <label class={styles.sliderLabel} for={props.id}>
          {props.label}
        </label>
        <div class={styles.inlineNumWrap}>
          <Show when={props.prefix}>
            <span class={styles.inlineAffix} aria-hidden="true">
              {props.prefix}
            </span>
          </Show>
          <input
            id={props.id}
            type="text"
            inputmode={props.inputMode ?? 'decimal'}
            class={styles.inlineNum}
            classList={{ [styles.inlineNumNarrow]: Boolean(props.narrow) }}
            value={props.rawValue}
            aria-label={props.label}
            data-test-id={props.inputTestId}
            data-read-only-ok={readOnlyAttr()}
            onInput={(e) => {
              const raw = e.currentTarget.value
              const parsed = readField(raw, props.kind ?? (props.prefix ? 'amount' : 'quantity'))
              const lo = props.inputMin ?? 0
              const hi = props.inputMax ?? Number.MAX_SAFE_INTEGER
              props.onTextChange(raw, Math.min(hi, Math.max(lo, parsed)))
            }}
          />
          <Show when={props.suffix}>
            <span class={styles.inlineAffix} aria-hidden="true">
              {props.suffix}
            </span>
          </Show>
        </div>
      </div>

      <div class={styles.rangeWrap}>
        <Show
          when={props.scale}
          fallback={
            <input
              type="range"
              class={styles.rangeInput}
              min={lo()}
              max={hi()}
              step={props.step ?? 1}
              value={sliderVal()}
              aria-label={CALCULATORS.slider({ label: props.label })}
              aria-valuetext={valueText(props.numericValue)}
              data-test-id={props.sliderTestId}
              data-read-only-ok={readOnlyAttr()}
              onInput={(e) => {
                const parsed = Number(e.currentTarget.value)
                if (Number.isFinite(parsed)) props.onSliderChange(parsed)
              }}
            />
          }
        >
          {(scale) => (
            <ScaleRange
              scale={scale()}
              value={props.numericValue}
              onChange={props.onSliderChange}
              valueText={valueText}
              class={styles.rangeInput}
              ariaLabel={CALCULATORS.slider({ label: props.label })}
              testId={props.sliderTestId}
              readOnlyOk={props.readOnlyOk}
            />
          )}
        </Show>
      </div>

      {props.children}
    </div>
  )
}
