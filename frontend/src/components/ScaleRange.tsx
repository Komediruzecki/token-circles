/**
 * A slider over a scale (utils/sliderScale.ts): the range input runs over the scale's positions,
 * one per value, and reports the value at the position it is moved to.
 *
 * Arrow keys move one step, Home and End to either end, PageUp and PageDown to the next round
 * amount of the band (300 from 200, 750 from 500). A value off the scale, typed into the field
 * beside it, rests the thumb at the nearest step or at the end, and stays as typed until the
 * slider is moved. `aria-valuetext` reads the value itself, as typed, never the position.
 */
import { pageStep, positionOf, valueAt } from '../utils/sliderScale'
import type { SliderScale } from '../utils/sliderScale'

export interface ScaleRangeProps {
  scale: SliderScale
  value: number
  onChange: (value: number) => void
  /** How the value reads aloud: "€1,250". */
  valueText: (value: number) => string
  id?: string
  class?: string
  ariaLabel?: string
  ariaDescribedBy?: string
  testId?: string
  disabled?: boolean
  readOnlyOk?: boolean
}

export default function ScaleRange(props: ScaleRangeProps) {
  return (
    <input
      id={props.id}
      type="range"
      class={props.class}
      min={0}
      max={props.scale.last}
      step={1}
      value={positionOf(props.scale, props.value)}
      aria-label={props.ariaLabel}
      aria-describedby={props.ariaDescribedBy}
      aria-valuetext={props.valueText(props.value)}
      data-test-id={props.testId}
      data-read-only-ok={props.readOnlyOk ? '' : undefined}
      disabled={props.disabled}
      onInput={(e) => {
        const at = Number.parseInt(e.currentTarget.value, 10)
        if (Number.isFinite(at)) props.onChange(valueAt(props.scale, at))
      }}
      onKeyDown={(e) => {
        if (e.key !== 'PageUp' && e.key !== 'PageDown') return
        e.preventDefault()
        const next = pageStep(props.scale, props.value, e.key === 'PageUp' ? 1 : -1)
        if (next !== props.value) props.onChange(next)
      }}
    />
  )
}
