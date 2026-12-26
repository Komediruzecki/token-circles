/**
 * Creating an account in place on a statement's row (AccountSelect.tsx): the balance field can go
 * below zero with the shared BelowZero button ("Owed" on a card, "Overdrawn" elsewhere, hidden on
 * cash), explains a positive balance on a card, leaves balances above zero unchanged, and refuses
 * an unreadable balance (such as a lone minus after pressing Owed with nothing typed) at its field.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACCOUNT_MESSAGES } from '../../../../shared/accountSchema'
import { setCurrentProfile, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { getDB } from '../../core/storage/idb'
import { AccountSelect } from '../AccountSelect'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../../core/storage/localApiRouter')
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Personal', created_at: '2026-01-01T00:00:00.000Z' })
  setProfiles([{ id: 1, name: 'Personal' }] as never)
  setCurrentProfile({ id: 1, name: 'Personal' } as never)
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  setCurrentProfile(null)
})

function openCreate(onCreated = vi.fn(), onChange = vi.fn()) {
  dispose = render(
    () => (
      <AccountSelect
        accounts={() => [{ id: 1, name: 'Everyday' }]}
        value={() => ''}
        onChange={onChange}
        onCreated={onCreated}
      />
    ),
    host
  )
  const select = host.querySelector<HTMLSelectElement>('[data-test-id="account-select"]')!
  select.value = '__create-account__'
  select.dispatchEvent(new Event('change', { bubbles: true }))
  return { onCreated, onChange }
}

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

const describedBy = (el: HTMLElement): string =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' | ')

const type = (el: HTMLInputElement, value: string) => {
  el.focus()
  el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

const pickType = (kind: string) => {
  const select = byTestId('account-select-type') as HTMLSelectElement
  select.value = kind
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

describe('AccountSelect balance below zero', () => {
  it('stores a credit card balance below zero via Owed and explains a positive balance only on cards', async () => {
    const { onCreated, onChange } = openCreate()
    const name = byTestId('account-select-name') as HTMLInputElement
    const balance = byTestId('account-select-balance') as HTMLInputElement
    const below = () => byTestId('account-select-balance-below') as HTMLButtonElement | null

    // Default type is giro: Overdrawn, and no card hint on a positive figure.
    expect(below()?.textContent).toBe('Overdrawn')
    type(balance, '240')
    expect(describedBy(balance)).toBe('')

    // Switch to credit card: Owed, and the card-ahead hint tied to the field.
    pickType('credit')
    expect(below()?.textContent).toBe('Owed')
    expect(describedBy(balance)).toBe(
      'That is money the bank owes you. If you owe it, press "Owed".'
    )

    // Press Owed: flips to -240, clears the card hint, and stores -240.
    below()!.click()
    expect(balance.value).toBe('-240')
    expect(below()!.getAttribute('aria-pressed')).toBe('true')
    expect(describedBy(balance)).toBe('')

    type(name, 'Example Card')
    byTestId('account-select-submit')!.click()

    await vi.waitFor(() => {
      expect(onChange).toHaveBeenCalledWith('Example Card')
    })
    expect(onCreated).toHaveBeenCalledTimes(1)
    const accounts = (await (await getDB()).getAll('accounts')) as Array<{
      name: string
      type: string
      balance: number
      starting_balance: number
    }>
    expect(accounts).toEqual([
      expect.objectContaining({
        name: 'Example Card',
        type: 'credit',
        balance: -240,
        starting_balance: -240,
      }),
    ])
  })

  it('keeps an account above zero unchanged and hides the button on cash', async () => {
    const { onChange } = openCreate()
    const name = byTestId('account-select-name') as HTMLInputElement
    const balance = byTestId('account-select-balance') as HTMLInputElement

    pickType('cash')
    expect(byTestId('account-select-balance-below')).toBeNull()

    pickType('giro')
    type(name, 'Savings Jar')
    type(balance, '500')
    byTestId('account-select-submit')!.click()

    await vi.waitFor(() => {
      expect(onChange).toHaveBeenCalledWith('Savings Jar')
    })
    const accounts = (await (await getDB()).getAll('accounts')) as Array<{
      name: string
      balance: number
      starting_balance: number
    }>
    expect(accounts).toEqual([
      expect.objectContaining({ name: 'Savings Jar', balance: 500, starting_balance: 500 }),
    ])
  })

  it('refuses a lone minus at its field when Owed is pressed with nothing typed, and stores nothing', async () => {
    openCreate()
    const name = byTestId('account-select-name') as HTMLInputElement
    const balance = byTestId('account-select-balance') as HTMLInputElement
    type(name, 'Example Card')
    pickType('credit')

    const below = byTestId('account-select-balance-below') as HTMLButtonElement
    below.click()
    expect(balance.value).toBe('-')
    expect(document.activeElement).toBe(balance)

    byTestId('account-select-submit')!.click()
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(balance.getAttribute('aria-invalid')).toBe('true')
    expect(describedBy(balance)).toBe(ACCOUNT_MESSAGES.balance)
    expect(document.activeElement).toBe(balance)
    expect(await (await getDB()).getAll('accounts')).toEqual([])

    // Typing a number clears the refusal.
    type(balance, '-180')
    expect(balance.getAttribute('aria-invalid')).toBeNull()
    expect(describedBy(balance)).toBe('')
  })
})
