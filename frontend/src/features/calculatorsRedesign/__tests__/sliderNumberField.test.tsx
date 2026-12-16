/**
 * The calculators' slider with its number field (SliderNumberField).
 *
 * A slider exists here because the value it carries is a trade-off rather than a figure: you learn
 * what an interest rate costs by moving it and watching the rest of the page answer. So these care
 * about what it emits while being dragged, and about the slider staying on its track when the bound
 * value sits outside it, which it can, because the same value is also typed into the number field
 * beside it.
 *
 * Ported from the legacy RangeField's tests (components/RangeField.tsx no longer ships). Its
 * readout, fill percentage and disabled state have no counterpart here: the number field is the
 * readout and shows exactly what was typed.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SliderNumberField from '../SliderNumberField'
import type { SliderNumberFieldProps } from '../SliderNumberField'

let host: HTMLDivElement
let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
})

const mount = (ui: () => unknown) => {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(ui as never, host)
  return host
}

const slider = () => host.querySelector<HTMLInputElement>('input[type="range"]')!
const field = () => host.querySelector<HTMLInputElement>('input[type="text"]')!

// Getters keep a signal's value reactive through the spread below.
type Overrides = Partial<SliderNumberFieldProps>

/** A rate slider from 1 to 12 in tenths, as the calculators lay one out. */
function rateField(overrides: Overrides = {}) {
  return (
    <SliderNumberField
      id="sample-rate"
      label="Interest rate"
      rawValue="4"
      numericValue={4}
      min={1}
      max={12}
      step={0.1}
      onTextChange={() => {}}
      onSliderChange={() => {}}
      {...overrides}
    />
  )
}

function drag(value: string) {
  slider().value = value
  slider().dispatchEvent(new Event('input', { bubbles: true }))
}

describe('SliderNumberField', () => {
  it('reports every value it is dragged through', () => {
    const onSliderChange = vi.fn()
    mount(() => rateField({ onSliderChange }))

    for (const v of ['4.5', '7', '11.9']) drag(v)
    expect(onSliderChange.mock.calls.map((c) => c[0])).toEqual([4.5, 7, 11.9])
  })

  it('follows the value when something else changes it', () => {
    const [value, setValue] = createSignal(4)
    mount(() =>
      rateField({
        get numericValue() {
          return value()
        },
        get rawValue() {
          return String(value())
        },
      })
    )
    expect(slider().value).toBe('4')
    expect(field().value).toBe('4')

    setValue(9.5)
    expect(slider().value).toBe('9.5')
    expect(field().value).toBe('9.5')
  })

  it('keeps the slider on its track for a value typed outside it', () => {
    // The same figure is typed into the number field, so it can legitimately be off the slider.
    // A browser also holds a range input's value inside min and max, so this pins what a person
    // sees rather than the component's own clamp.
    const [value, setValue] = createSignal(4)
    mount(() =>
      rateField({
        get numericValue() {
          return value()
        },
        get rawValue() {
          return String(value())
        },
      })
    )

    setValue(50)
    expect(slider().value).toBe('12')
    // The number field still shows what was typed.
    expect(field().value).toBe('50')
    setValue(-20)
    expect(slider().value).toBe('1')
  })

  it('puts the slider at its start for a value that is not a number', () => {
    mount(() => rateField({ numericValue: Number.NaN, rawValue: '' }))
    expect(slider().value).toBe('1')
  })

  it('ignores a slider input event that carries no number', () => {
    const onSliderChange = vi.fn()
    mount(() => rateField({ onSliderChange }))
    // A range input cannot normally produce this, but the guard is what keeps a NaN out of the
    // model if one ever does.
    Object.defineProperty(slider(), 'value', { value: 'not a number', configurable: true })
    slider().dispatchEvent(new Event('input', { bubbles: true }))
    expect(onSliderChange).not.toHaveBeenCalled()
  })

  it('reports typed text as typed, with its number held inside the field bounds', () => {
    const onTextChange = vi.fn()
    mount(() => rateField({ onTextChange, inputMin: 0, inputMax: 30 }))

    for (const raw of ['4,5', '45', '-3', '']) {
      field().value = raw
      field().dispatchEvent(new Event('input', { bubbles: true }))
    }
    expect(onTextChange.mock.calls).toEqual([
      ['4,5', 4.5],
      ['45', 30],
      ['-3', 0],
      ['', 0],
    ])
  })

  it('names both controls for a screen reader', () => {
    mount(() => rateField({ suffix: '%' }))
    expect(host.querySelector('label')?.getAttribute('for')).toBe('sample-rate')
    expect(field().id).toBe('sample-rate')
    expect(field().getAttribute('aria-label')).toBe('Interest rate')
    expect(slider().getAttribute('aria-label')).toBe('Interest rate slider')
  })

  it('carries test ids only when given, and marks a display-only field for the write gate', () => {
    mount(() => rateField())
    expect(field().getAttribute('data-test-id')).toBeNull()
    expect(slider().getAttribute('data-test-id')).toBeNull()
    expect(field().hasAttribute('data-read-only-ok')).toBe(false)
    dispose?.()
    host.remove()

    mount(() =>
      rateField({ inputTestId: 'rate-input', sliderTestId: 'rate-slider', readOnlyOk: true })
    )
    expect(field().getAttribute('data-test-id')).toBe('rate-input')
    expect(slider().getAttribute('data-test-id')).toBe('rate-slider')
    expect(field().hasAttribute('data-read-only-ok')).toBe(true)
    expect(slider().hasAttribute('data-read-only-ok')).toBe(true)
  })
})
