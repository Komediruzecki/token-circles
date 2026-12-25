/**
 * The last step of Add transaction, and what follows it: the day in the app's words, each answer a press
 * from being changed, and the ring that closes round a tick before the sheet goes.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GuidedOrbit } from '../GuidedOrbit'
import type { QuickEntryList } from '../../core/quickEntryLists'
import type { Account, Category } from '../../types/models'

const createTransaction = vi.fn()

vi.mock('../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  toast: () => {},
  api: { createTransaction: (body: Record<string, unknown>) => createTransaction(body) },
}))

function current<T>(items: T[]): QuickEntryList<T> {
  const [state] = createSignal<'ready'>('ready')
  return {
    items: () => items,
    status: state,
    profileId: () => 1,
    isCurrent: () => true,
    reload: () => {},
  }
}

const category = (id: number, name: string, color: string) =>
  ({ id, name, type: 'expense', color, profile_id: 1 }) as unknown as Category
const account = (id: number, name: string) =>
  ({ id, name, type: 'giro', profile_id: 1 }) as unknown as Account
// The first has the colour every category is given, the second one that a person picked.
const CATEGORIES = [category(11, 'Groceries', '#22c55e'), category(12, 'Books', '#70b0f1')]
const ACCOUNTS = [account(41, 'Everyday'), account(42, 'Wallet')]

let host: HTMLDivElement
let dispose: (() => void) | undefined
const [open, setOpen] = createSignal(true)
const onClose = vi.fn(() => setOpen(false))
const onSave = vi.fn()

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2041, 2, 9, 12) })
  createTransaction.mockReset().mockResolvedValue({ id: 900 })
  onClose.mockClear()
  onSave.mockClear()
  setOpen(true)
  localStorage.setItem('currentProfileId', '1')
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => (
      <GuidedOrbit
        isOpen={open}
        onClose={onClose}
        categories={current(CATEGORIES)}
        accounts={current(ACCOUNTS)}
        onSave={onSave}
      />
    ),
    host
  )
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  localStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  delete (Element.prototype as { animate?: unknown }).animate
})

const settle = () => vi.advanceTimersByTimeAsync(0)
const buttons = () => Array.from(host.querySelectorAll('button'))
const press = (words: RegExp) => {
  buttons()
    .find((b) => words.test(b.getAttribute('aria-label') ?? b.textContent?.trim() ?? ''))!
    .click()
}
const choices = () =>
  Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="orbit-category"]'))
const row = (label: string) =>
  Array.from(host.querySelectorAll<HTMLElement>('[class*="sumRow"]')).find((el) =>
    el.textContent?.startsWith(label)
  )!
const saved = () => host.querySelector('[data-test-id="orbit-saved"]')

async function toTheLastStep(which = 0): Promise<void> {
  press(/^5$/)
  press(/^Next$/)
  await settle()
  choices()[which].click()
  await settle()
}

/** A browser that animates: jsdom has no Element.animate, and there the ring is skipped. */
function withMovement(reduced: boolean): void {
  Element.prototype.animate = (() => ({
    cancel() {},
    finished: Promise.resolve(),
    addEventListener() {},
  })) as unknown as typeof Element.prototype.animate
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query.includes('reduce'),
    addEventListener() {},
    removeEventListener() {},
  }))
}

describe('the last step', () => {
  it('writes the day as the app does, over a field of the browser that takes the press', async () => {
    await toTheLastStep()
    expect(row('Date').textContent).toBe('Date9 Mar 2041')
    const field = row('Date').querySelector<HTMLInputElement>('input[type="date"]')!
    expect(field.value).toBe('2041-03-09')

    field.value = '2041-03-07'
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(row('Date').textContent).toBe('Date7 Mar 2041')
  })

  it('opens the browser’s calendar wherever the row is pressed, and lives without one', async () => {
    await toTheLastStep()
    const field = row('Date').querySelector<HTMLInputElement>('input[type="date"]')!
    const showPicker = vi.fn()
    field.showPicker = showPicker
    field.click()
    expect(showPicker).toHaveBeenCalledTimes(1)
    field.showPicker = () => {
      throw new DOMException('not now', 'NotAllowedError')
    }
    expect(() => {
      field.click()
    }).not.toThrow()
  })

  it('takes a press on the category back to the categories, with the one chosen marked', async () => {
    await toTheLastStep()
    row('Category').click()
    await settle()
    expect(choices().map((el) => el.getAttribute('aria-pressed'))).toEqual(['true', 'false'])
  })

  it('marks a category only with a colour that a person gave it', async () => {
    await toTheLastStep(0)
    expect(row('Category').querySelector('.tc-mark')).toBeNull()
    row('Category').click()
    await settle()
    choices()[1].click()
    await settle()
    expect(row('Category').querySelector<HTMLElement>('.tc-mark')?.style.cssText).toMatch(
      /^--own: oklch\(/
    )
  })
})

describe('once it is saved', () => {
  it('the ring closes round a tick, then the sheet goes, and only then does the page hear', async () => {
    withMovement(false)
    await toTheLastStep()
    press(/^Add /)
    await settle()
    expect(saved()).not.toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    expect(onSave).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1000)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(createTransaction).toHaveBeenCalledTimes(1)
  })

  it('it goes at once for someone who asked for less motion', async () => {
    withMovement(true)
    await toTheLastStep()
    press(/^Add /)
    await settle()
    expect(saved()).toBeNull()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a sheet closed by hand and opened again meanwhile stays open', async () => {
    withMovement(false)
    await toTheLastStep()
    press(/^Add /)
    await settle()
    press(/^Close$/)
    setOpen(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(open()).toBe(true)
    expect(saved()).toBeNull()
    expect(onSave).toHaveBeenCalledTimes(1)
  })
})
