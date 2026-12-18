/**
 * A forgive row in the Dashboard search panel. It is spending on no account: the panel finds it by
 * its description and category, shows it as spending, and names no account for it. Invented names
 * and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as AchievementsStoreModule from '../../../core/achievementsStore'

vi.mock('../../../core/achievementsStore', async (importOriginal) => {
  const actual = await importOriginal<typeof AchievementsStoreModule>()
  return { ...actual, unlocks: () => [], snapshot: () => null }
})

import { api } from '../../../core/api'
import SearchPanel from '../../dashboardRedesign/SearchPanel'

let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.clear()
  document.body.innerHTML = ''
  vi.spyOn(api, 'getTransactions').mockResolvedValue([
    {
      id: 104,
      description: "Forgave the rest of Ana's loan",
      amount: 40,
      type: 'expense',
      date: '2026-05-20',
      category_id: 30,
      category_name: 'Gifts',
      account_id: null,
      transfer_account_id: null,
      beneficiary: '',
      payor: '',
      notes: '',
      means_of_payment: '',
      currency: 'EUR',
      amount_local: 40,
      exchange_rate: 1,
      person_id: null,
      loan_role: null,
      forgives_person_id: 7,
      profile_id: 1,
    },
  ] as never)
  vi.spyOn(api, 'getAccounts').mockResolvedValue([
    { id: 10, name: 'Checking', type: 'checking', currency: 'EUR', balance: 460, profile_id: 1 },
  ] as never)
  vi.spyOn(api, 'getCategories').mockResolvedValue([{ id: 30, name: 'Gifts' }] as never)
  vi.spyOn(api, 'getBills').mockResolvedValue([])
  vi.spyOn(api, 'getRecurring').mockResolvedValue([])
  vi.spyOn(api, 'getLoans').mockResolvedValue([])
  vi.spyOn(api, 'getGoals').mockResolvedValue([])
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('Dashboard search: a forgive row', () => {
  it('finds it by description and by category, as spending, with no account named', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(
      () => <SearchPanel focus="overview" onSelectFocus={() => undefined} onClose={() => {}} />,
      host
    )
    const input = host.querySelector<HTMLInputElement>('[data-test-id="dashboard-search-input"]')!
    const result = () => host.querySelector<HTMLElement>('[data-test-id="search-result-tx:104"]')

    /** Types a query, then waits for the panel to answer it. waitFor's own 1 s ran out in the full
     * suite, where the panel's first data load can take longer. */
    const search = async (query: string, found: boolean) => {
      await vi.waitFor(
        () => {
          input.value = query
          input.dispatchEvent(new Event('input', { bubbles: true }))
          expect(result() !== null).toBe(found)
        },
        { timeout: 10_000 }
      )
    }

    await search('forgave', true)
    const text = result()!.textContent ?? ''
    expect(text).toContain("Forgave the rest of Ana's loan")
    expect(text).toContain('Gifts')
    expect(text).toContain('−€40.00')
    expect(text).not.toContain('Checking')

    // By category: clear the row first, so finding it again is the category's doing.
    await search('no such words', false)
    await search('gifts', true)
  })
})
