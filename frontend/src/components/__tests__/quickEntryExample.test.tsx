/**
 * The command bar's example is words a person can type. On a phone the line has room for one: with
 * two, "salary 3000" was cut through its last figure.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandBar } from '../CommandBar'
import type { QuickEntryList } from '../../core/quickEntryLists'

function ready<T>(): QuickEntryList<T> {
  return {
    items: () => [],
    status: () => 'ready',
    profileId: () => 1,
    isCurrent: () => true,
    reload: vi.fn(),
  }
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.setItem('currentProfileId', '1')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  localStorage.clear()
  vi.unstubAllGlobals()
})

/** The bar opened, then shut, in a window this wide: the example it shows each time. */
function examples(width: number): { open: string; shut: string } {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: width <= Number(/max-width: (\d+)px/.exec(query)?.[1] ?? 0),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
  const [isOpen, setOpen] = createSignal(false)
  dispose = render(
    () => (
      <CommandBar
        isOpen={isOpen}
        onClose={() => setOpen(false)}
        categories={ready()}
        accounts={ready()}
        onSave={() => {}}
      />
    ),
    host
  )
  const line = () => host.querySelector<HTMLInputElement>('[aria-label="Quick entry"]')!.placeholder
  setOpen(true)
  const open = line()
  setOpen(false)
  return { open, shut: line() }
}

describe('the example in the command bar', () => {
  it('is one on a phone and two on a wide screen, and stays while the bar fades', () => {
    const phone = examples(390)
    expect(phone).toEqual({ open: 'Try “coffee 4.50”', shut: 'Try “coffee 4.50”' })
    dispose?.()
    const wide = examples(1280)
    expect(wide.open).toBe('Try “coffee 4.50” or “salary 3000”')
    expect(wide.shut).toBe(wide.open)
  })
})
