/**
 * NumberField for money: a text field read as every amount is (core/typedNumber.ts), where a number
 * field hands over 1.15 for "1.150" and nothing at all for "1.150,50". It keeps what it was given
 * for free: the text stays the person's while they type, and an empty field is its `emptyValue`.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import { withLanguage } from '../../../../shared/i18n/testing'
import NumberField from '../NumberField'

let host: HTMLDivElement
let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  host?.remove()
})

function mount(start: number | null, amount = true) {
  host = document.createElement('div')
  document.body.append(host)
  const [value, setValue] = createSignal<number | null>(start)
  dispose = render(
    () => (
      <NumberField<number | null>
        amount={amount}
        value={value()}
        emptyValue={null}
        onChange={setValue}
        testId="field"
      />
    ),
    host
  )
  return { input: host.querySelector('input')!, value }
}

function type(input: HTMLInputElement, text: string) {
  input.focus()
  input.value = text
  input.dispatchEvent(new InputEvent('input', { bubbles: true }))
}

describe('a money NumberField', () => {
  it('is a text field for decimals, where a plain one stays a number field', () => {
    const { input } = mount(null)
    expect(input.type).toBe('text')
    expect(input.getAttribute('inputmode')).toBe('decimal')
    dispose?.()
    host.remove()
    expect(mount(null, false).input.type).toBe('number')
  })

  it.each([
    ['1.150', 1150],
    ['1,150', 1150],
    ['1 150', 1150],
    ['1.150,50', 1150.5],
    ['1,150.50', 1150.5],
    ['9,5', 9.5],
    ['0.500', 0.5],
    ['abc', null],
    ['12.34.56', null],
    ['', null],
  ])('reads %j as %j, and leaves the text as typed', (text, amount) => {
    const { input, value } = mount(5)
    type(input, text)
    expect(value()).toBe(amount)
    expect(input.value).toBe(text)
    expect(document.activeElement).toBe(input)
  })

  it.each([
    [1234.567, '1234.57'],
    [0.125, '0.13'],
    [1000, '1000'],
    [1234567.891, '1234567.89'],
    [1e-7, '0'],
    [-123.456, '-123.46'],
  ])(
    'opens on a stored %s as %j, which stands for the stored value while it is left so',
    (stored, text) => {
      const { input, value } = mount(stored)
      expect(input.value).toBe(text)
      type(input, `${text}5`)
      expect(value()).not.toBe(stored)
      type(input, text)
      expect(value()).toBe(stored)
    }
  )

  it('has the language’s own mark before the cents', () => {
    expect(withLanguage('hr', () => mount(1150.5).input.value)).toBe('1150,5')
  })

  it('shows the amount to the cent once it is left', () => {
    const { input } = mount(null)
    type(input, '1.150,5')
    input.blur()
    expect(input.value).toBe('1150.5')
  })
})

describe('a plain NumberField', () => {
  // A number input takes "3.75" and draws it with the browser's own mark. "3,75" empties it.
  it.each(['en', 'hr'] as const)('shows a rate with decimals in %s', (language) => {
    withLanguage(language, () => {
      const { input } = mount(3.75, false)
      expect(input.valueAsNumber).toBe(3.75)
      type(input, '4.25')
      input.blur()
      expect(input.valueAsNumber).toBe(4.25)
    })
  })
})
