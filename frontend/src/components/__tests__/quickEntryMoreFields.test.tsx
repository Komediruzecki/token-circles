/**
 * "Transfer or more fields" in the Add transaction sheet (GuidedOrbit): the way to the full form
 * for what the sheet does not ask. Drawn on every step with the redesign gate open, and not at all
 * with it closed. It leaves what was entered so far for the Transactions page's form
 * (core/transactionDraft.ts), shuts the sheet and goes there.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../core/api'
import { takeTransactionDraft } from '../../core/transactionDraft'
import { GuidedOrbit } from '../GuidedOrbit'
import type { QuickEntryList } from '../../core/quickEntryLists'
import type { Account, Category } from '../../types/models'

const gate = vi.hoisted(() => ({ open: true }))
vi.mock('../../core/redesignGate', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  redesignShown: () => gate.open,
}))

const PROFILE = 3

function list<T>(items: T[]): QuickEntryList<T> {
  return {
    items: () => items,
    status: () => 'ready',
    profileId: () => PROFILE,
    isCurrent: () => true,
    reload: vi.fn(),
  }
}

const CATEGORIES = [
  { id: 11, profile_id: PROFILE, name: 'Groceries', type: 'expense', color: '#59d2a2' },
  { id: 12, profile_id: PROFILE, name: 'Salary', type: 'income', color: '#6e9bff' },
] as unknown as Category[]
const ACCOUNTS = [
  { id: 1, profile_id: PROFILE, name: 'Everyday' },
  { id: 2, profile_id: PROFILE, name: 'Savings' },
] as unknown as Account[]

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.setItem('currentProfileId', String(PROFILE))
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  localStorage.clear()
  takeTransactionDraft()
  window.location.hash = ''
  gate.open = true
})

/** Draws the sheet, open, with the gate as given. Returns what its Close reports to. */
function mount(gateOpen = true) {
  gate.open = gateOpen
  const [open] = createSignal(true)
  const onClose = vi.fn()
  dispose = render(
    () => (
      <GuidedOrbit
        isOpen={open}
        onClose={onClose}
        categories={list(CATEGORIES)}
        accounts={list(ACCOUNTS)}
        onSave={() => {}}
      />
    ),
    host
  )
  return onClose
}

const link = () =>
  Array.from(host.querySelectorAll('button')).find(
    (b) => b.textContent === 'Transfer or more fields'
  )
const button = (text: string) => {
  const found = Array.from(host.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === text || b.getAttribute('aria-label') === text
  )
  if (!found) throw new Error(`no button "${text}"`)
  return found
}
const input = (type: string) => host.querySelector<HTMLInputElement>(`input[type="${type}"]`)!

describe('the Add transaction sheet with the redesign gate open', () => {
  it('offers "Transfer or more fields" on every step', () => {
    mount()
    expect(link()).toBeDefined()
    button('4').click()
    button('Next').click()
    expect(link()).toBeDefined()
    host.querySelector<HTMLButtonElement>('[data-test-id="orbit-category"]')!.click()
    expect(input('date')).not.toBeNull()
    expect(link()).toBeDefined()
  })

  it('shuts the sheet and goes to the Transactions page with the draft left for its form', () => {
    const onClose = mount()
    link()!.click()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(window.location.hash).toBe('#transactions')
    expect(takeTransactionDraft()).not.toBeNull()
  })

  it('hands over nothing entered yet from the first step, with the account it would use', () => {
    mount()
    link()!.click()
    expect(takeTransactionDraft()).toMatchObject({
      type: 'expense',
      amount: '',
      categoryId: null,
      accountId: 1,
      note: '',
      profileId: PROFILE,
    })
  })

  it('hands over the amount, type, category, account, date and note entered', () => {
    mount()
    button('Income').click()
    for (const key of ['1', '2', '5', '0', '.', '7', '5']) button(key).click()
    button('Next').click()
    host.querySelector<HTMLButtonElement>('[data-test-id="orbit-category"]')!.click()
    // The account row cycles to the next account.
    Array.from(host.querySelectorAll('button'))
      .find((b) => b.textContent?.startsWith('Account'))!
      .click()
    const date = input('date')
    date.value = '2026-10-03'
    date.dispatchEvent(new Event('change', { bubbles: true }))
    const note = input('text')
    note.value = 'October salary'
    note.dispatchEvent(new Event('input', { bubbles: true }))

    link()!.click()

    expect(takeTransactionDraft()).toEqual({
      type: 'income',
      amount: '1250.75',
      categoryId: 12,
      accountId: 2,
      date: '2026-10-03',
      note: 'October salary',
      profileId: PROFILE,
    })
  })
})

/**
 * Enter on a focused button, as a browser does it: the keydown goes out first, and unless a
 * handler cancels it, the button is pressed.
 */
function pressEnterOn(target: HTMLButtonElement) {
  target.focus()
  const down = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  target.dispatchEvent(down)
  if (!down.defaultPrevented) target.click()
}

describe('"Transfer or more fields" from the keyboard', () => {
  let save: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    save = vi.spyOn(api, 'createTransaction').mockResolvedValue({ id: 99 } as never)
  })

  afterEach(() => {
    save.mockRestore()
  })

  it('opens the full form with Enter on the first step, and the sheet stays on that step', () => {
    mount()
    button('4').click()
    pressEnterOn(link()!)
    expect(takeTransactionDraft()).toMatchObject({ amount: '4' })
    expect(button('Cancel')).toBeDefined()
    expect(save).not.toHaveBeenCalled()
  })

  it('opens the full form with Enter on the category step', () => {
    mount()
    button('4').click()
    button('Next').click()
    pressEnterOn(link()!)
    expect(takeTransactionDraft()).toMatchObject({ amount: '4', categoryId: null })
    expect(save).not.toHaveBeenCalled()
  })

  it('opens the full form with Enter on the last step, and saves nothing', async () => {
    mount()
    button('4').click()
    button('Next').click()
    host.querySelector<HTMLButtonElement>('[data-test-id="orbit-category"]')!.click()
    expect(input('date')).not.toBeNull()
    pressEnterOn(link()!)
    await Promise.resolve()
    expect(takeTransactionDraft()).toMatchObject({ amount: '4', categoryId: 11 })
    expect(save).not.toHaveBeenCalled()
  })

  it('still moves on with Enter from the keypad on the first step', () => {
    mount()
    button('4').click()
    const down = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    button('4').dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    expect(host.querySelector('[data-test-id="orbit-category"]')).not.toBeNull()
    expect(takeTransactionDraft()).toBeNull()
  })
})

describe('the Add transaction sheet with the redesign gate closed', () => {
  it('draws no link on any step', () => {
    mount(false)
    expect(link()).toBeUndefined()
    button('4').click()
    button('Next').click()
    expect(link()).toBeUndefined()
    host.querySelector<HTMLButtonElement>('[data-test-id="orbit-category"]')!.click()
    expect(link()).toBeUndefined()
  })
})
