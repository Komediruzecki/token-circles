/**
 * Which accounts a transfer between two profiles goes between, as From and To are chosen. Two accounts of
 * one profile, or of two currencies, are never the two of it. Names and amounts are invented.
 */
import { createRoot } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createProfileTransferForm } from '../profileTransferForm'
import type { ProfileTransferForm, TransferAccount } from '../profileTransferForm'

const account = (id: number, profile_id: number, name: string, currency = 'EUR') =>
  ({ id, profile_id, name, currency, type: 'giro', balance: 100 }) satisfies TransferAccount
const EVERYDAY = account(1, 1, 'Sample Everyday')
const SAVINGS = account(2, 1, 'Sample Savings')
const DOLLARS = account(3, 1, 'Sample Dollars', 'USD')
const KITTY = account(4, 2, 'Sample Kitty')
const TRAVEL = account(5, 2, 'Sample Travel', 'USD')

let form: ProfileTransferForm
let dispose: () => void
const open = (accounts: readonly TransferAccount[]) => {
  createRoot((undo) => {
    dispose = undo
    form = createProfileTransferForm({
      accounts: () => accounts,
      nameOf: (id) => `Profile ${id}`,
      onRecorded: () => {},
      onUnsure: () => {},
    })
  })
  form.open()
}
const between = () => [form.values.from, form.values.to].map((id) => form.accountOf(id)?.name)

beforeEach(() => {
  localStorage.clear()
})
afterEach(() => {
  dispose()
})

describe('the two accounts of a transfer between profiles', () => {
  it('are the first two that money can go between', () => {
    open([DOLLARS, EVERYDAY, KITTY])
    expect(between()).toEqual(['Sample Everyday', 'Sample Kitty'])
  })

  it('change places when the one it goes to is chosen to take it from', () => {
    open([EVERYDAY, SAVINGS, KITTY])
    form.takeFrom(String(SAVINGS.id))
    expect(between()).toEqual(['Sample Savings', 'Sample Kitty'])
    form.takeFrom(String(KITTY.id))
    expect(between()).toEqual(['Sample Kitty', 'Sample Savings'])
  })

  it('stay of one currency: another one to take it from finds the first it can go to', () => {
    open([EVERYDAY, DOLLARS, KITTY, TRAVEL])
    form.takeFrom(String(TRAVEL.id))
    expect(between()).toEqual(['Sample Travel', 'Sample Dollars'])
  })
})
