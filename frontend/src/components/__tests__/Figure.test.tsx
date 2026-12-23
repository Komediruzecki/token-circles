/**
 * Figure: a figure that waits for its read.
 *
 * Before the first answer a page stated "€0", "0 entries" or "No saved sheets yet" as facts. A
 * figure now stands as a bar in the skeleton colours until its read answers, and a figure whose
 * read failed is a dash that says it isn't loaded, never a zero.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import { Figure, FigureLine, NOT_LOADED, readState } from '../Figure'
import css from '../Figure.module.css?raw'
import type { ReadState } from '../Figure'

let host: HTMLDivElement
let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
})

const mount = (view: () => ReturnType<typeof Figure>) => {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(view, host)
}

describe('readState', () => {
  it('is ready once there is an answer, failed or waiting before it', () => {
    expect(readState({ answered: false, failed: false })).toBe('waiting')
    expect(readState({ answered: false, failed: true })).toBe('failed')
    expect(readState({ answered: true, failed: false })).toBe('ready')
    // An answer from before stays on screen when a later read fails.
    expect(readState({ answered: true, failed: true })).toBe('ready')
  })
})

describe('Figure', () => {
  it('is a bar, hidden from assistive tech, while its read is out', () => {
    mount(() => (
      <span data-test-id="value">
        <Figure state="waiting" chars={6}>
          €1,250
        </Figure>
      </span>
    ))
    const value = host.querySelector('[data-test-id="value"]')!
    expect(value.textContent).toBe('')
    const bar = value.querySelector<HTMLElement>('[data-figure="waiting"]')!
    expect(bar).not.toBeNull()
    expect(bar.getAttribute('aria-hidden')).toBe('true')
    expect(bar.style.getPropertyValue('--figure-chars')).toBe('6')
  })

  it('is a dash named "Not loaded" when its read failed, never a zero', () => {
    mount(() => (
      <span data-test-id="value">
        <Figure state="failed">€0</Figure>
      </span>
    ))
    const value = host.querySelector('[data-test-id="value"]')!
    const failed = value.querySelector('[data-figure="failed"]')!
    expect(failed.querySelector('[aria-hidden="true"]')!.textContent).toBe('–')
    expect(failed.textContent).toBe(`–${NOT_LOADED}`)
    expect(value.textContent).not.toMatch(/0/)
  })

  it('shows its figure once the answer is in, and nothing of the wait', () => {
    const [state, setState] = createSignal<ReadState>('waiting')
    mount(() => (
      <span data-test-id="value">
        <Figure state={state()}>€1,250</Figure>
      </span>
    ))
    const value = host.querySelector('[data-test-id="value"]')!
    expect(value.textContent).toBe('')
    setState('ready')
    expect(value.textContent).toBe('€1,250')
    expect(value.querySelector('[data-figure]')).toBeNull()
  })
})

describe('FigureLine', () => {
  it('keeps the line under a figure at its height with nothing in it until the answer', () => {
    const [state, setState] = createSignal<ReadState>('waiting')
    mount(() => (
      <span data-test-id="sub">
        <FigureLine state={state()}>3 active accounts</FigureLine>
      </span>
    ))
    const sub = host.querySelector('[data-test-id="sub"]')!
    // A no-break space: the line keeps its height and says nothing.
    expect(sub.textContent).toBe('\u00a0')
    expect(sub.querySelector('[aria-hidden="true"]')).not.toBeNull()
    setState('failed')
    expect(sub.textContent).toBe('\u00a0')
    setState('ready')
    expect(sub.textContent).toBe('3 active accounts')
  })
})

describe('the bar', () => {
  it('paints in the skeleton colours and shimmers only without reduced motion', () => {
    expect(css).toMatch(/\.bar,\s*\.disc\s*{[^}]*background:\s*var\(--skeleton-base\)/)
    const motion = css.match(/@media \(prefers-reduced-motion: no-preference\)\s*{([\s\S]*?)\n}/)
    expect(motion?.[1]).toMatch(/var\(--skeleton-shine\)/)
    expect(motion?.[1]).toMatch(/animation:/)
    // No animation outside that query: reduced motion gets the still bar.
    expect(css.replace(motion![0], '')).not.toMatch(/animation:/)
  })
})
