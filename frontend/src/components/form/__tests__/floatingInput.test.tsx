/**
 * FloatingInput: the sign-in fields' box for an input that belongs to no form. Its label names it,
 * and `data-filled` is what moves the label out of the value's way (Form.module.css).
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import { FloatingInput } from '../index'
import type { JSX } from 'solid-js'

let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  document.body.innerHTML = ''
})

function mount(view: () => JSX.Element): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(view, host)
  return host
}

const boxOf = (input: HTMLInputElement) => input.parentElement!

describe('FloatingInput', () => {
  it('names the input with its label', () => {
    const host = mount(() => <FloatingInput label="Starting balance (EUR)" value="" testId="x" />)
    const label = host.querySelector('label')!
    expect(label.textContent).toBe('Starting balance (EUR)')
    expect(label.control).toBe(host.querySelector('[data-test-id="x"]'))
  })

  it('stands the label in an empty text box, and at the edge of a filled one', () => {
    const [value, setValue] = createSignal('')
    const host = mount(() => (
      <FloatingInput label="Balance" inputmode="decimal" value={value()} onInput={setValue} />
    ))
    const input = host.querySelector('input')!
    expect(input.type).toBe('text')
    expect(input.inputMode).toBe('decimal')
    expect(boxOf(input).dataset.filled).toBeUndefined()

    input.value = '1200'
    input.dispatchEvent(new InputEvent('input', { bubbles: true }))
    expect(value()).toBe('1200')
    expect(boxOf(input).dataset.filled).toBe('true')
    // The same box, so typing goes on in it.
    expect(host.querySelector('input')).toBe(input)

    setValue('')
    expect(boxOf(input).dataset.filled).toBeUndefined()
  })

  it("keeps a date's label at the edge, empty or not", () => {
    const [value, setValue] = createSignal('')
    const host = mount(() => (
      <FloatingInput label="From" type="date" value={value()} onChange={setValue} />
    ))
    const input = host.querySelector('input')!
    expect(input.type).toBe('date')
    expect(boxOf(input).dataset.filled).toBe('true')

    input.value = '2026-10-01'
    input.dispatchEvent(new Event('change', { bubbles: true }))
    expect(value()).toBe('2026-10-01')
    expect(boxOf(input).dataset.filled).toBe('true')
  })
})
