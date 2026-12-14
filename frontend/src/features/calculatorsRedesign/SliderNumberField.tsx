import { Show } from 'solid-js'
import { parseLocaleNumber } from './calcHelpers'
import styles from './CalculatorsRedesign.module.css'
import type { JSX } from 'solid-js'

export interface SliderNumberFieldProps {
  id: string
  label: string
  /** Current text shown in the numeric input (preserves intermediate keystrokes). */
  rawValue: string
  /** Current numeric value driving the range slider. */
  numericValue: number
  min: number
  max: number
  step: number
  inputMin?: number
  inputMax?: number
  prefix?: string
  suffix?: string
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
  const sliderVal = () => {
    const v = Number.isFinite(props.numericValue) ? props.numericValue : props.min
    return Math.min(props.max, Math.max(props.min, v))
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
              const parsed = parseLocaleNumber(raw, 0)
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
        <input
          type="range"
          class={styles.rangeInput}
          min={props.min}
          max={props.max}
          step={props.step}
          value={sliderVal()}
          aria-label={`${props.label} slider`}
          data-test-id={props.sliderTestId}
          data-read-only-ok={readOnlyAttr()}
          onInput={(e) => {
            const parsed = Number.parseFloat(e.currentTarget.value)
            if (Number.isFinite(parsed)) props.onSliderChange(parsed)
          }}
        />
      </div>

      {props.children}
    </div>
  )
}
