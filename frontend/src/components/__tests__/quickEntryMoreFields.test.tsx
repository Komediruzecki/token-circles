/**
 * "Transfer or more fields" in the Add transaction sheet (GuidedOrbit): the way to the full form
 * for what the sheet does not ask. Drawn on every step when the app gives a place to go, and not
 * at all otherwise (the redesign gate closed). It hands over what was entered so far.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GuidedOrbit } from '../GuidedOrbit'
import type { QuickEntryList } from '../../core/quickEntryLists'
import type { TransactionDraft } from '../../core/transactionDraft'
import type { Account, Category } from '../../types/models'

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
})

function mount(onMoreFields?: (draft: TransactionDraft) => void) {
  const [open] = createSignal(true)
  dispose = render(
    () => (
      <GuidedOrbit
        isOpen={open}
        onClose={() => {}}
        categories={list(CATEGORIES)}
        accounts={list(ACCOUNTS)}
        onSave={() => {}}
        onMoreFields={onMoreFields}
      />
    ),
    host
  )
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

describe('the Add transaction sheet, given a way to the full form', () => {
  it('offers "Transfer or more fields" on every step', () => {
    mount(vi.fn())
    expect(link()).toBeDefined()
    button('4').click()
    button('Next').click()
    expect(link()).toBeDefined()
    host.querySelector<HTMLButtonElement>('[data-test-id="orbit-category"]')!.click()
    expect(input('date')).not.toBeNull()
    expect(link()).toBeDefined()
  })

  it('hands over nothing entered yet from the first step, with the account it would use', () => {
    const more = vi.fn<(draft: TransactionDraft) => void>()
    mount(more)
    link()!.click()
    expect(more).toHaveBeenCalledTimes(1)
    expect(more.mock.calls[0][0]).toMatchObject({
      type: 'expense',
      amount: '',
      categoryId: null,
      accountId: 1,
      note: '',
      profileId: PROFILE,
    })
  })

  it('hands over the amount, type, category, account, date and note entered', () => {
    const more = vi.fn<(draft: TransactionDraft) => void>()
    mount(more)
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

    expect(more.mock.calls[0][0]).toEqual({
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

describe('the Add transaction sheet with no way to the full form', () => {
  it('draws no link on any step', () => {
    mount()
    expect(link()).toBeUndefined()
    button('4').click()
    button('Next').click()
    expect(link()).toBeUndefined()
    host.querySelector<HTMLButtonElement>('[data-test-id="orbit-category"]')!.click()
    expect(link()).toBeUndefined()
  })
})
