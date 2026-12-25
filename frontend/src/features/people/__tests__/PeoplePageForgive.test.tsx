/**
 * "Forgive the rest" in the menu of a person's open row (opened here by the old address #people/:id): it
 * is there only for a currency in which the person owes you, its sheet turns that into spending and
 * settles them, and Remove on the forgiven row opens the loan again. Invented people, categories and
 * amounts.
 *
 * The page's data is a small in-memory ledger behind the mocked API. Each write tells the page what
 * changed the way apiFetch does (invalidateForRequest), so the page reloads as it does in the app.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PersonLedgerRow } from '../../../../../shared/peopleLedger'
import type * as ApiModule from '../../../core/api'
import type * as ConfirmModule from '../../../core/confirmStore'
import type * as PageVisModule from '../../../core/pageVisibility'
import type * as ProfileAccessModule from '../../../core/profileAccess'

const mockReadOnly = vi.hoisted(() => ({ value: false }))
const confirmSpy = vi.hoisted(() => ({ fn: null as null | ((...args: unknown[]) => unknown) }))

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return { ...actual, showToast: vi.fn() }
})

// The page is visible, so it refetches whenever what it tracks changes (the real one also waits
// for the page to be shown, which a test never does).
vi.mock('../../../core/pageVisibility', async (importOriginal) => {
  const actual = await importOriginal<typeof PageVisModule>()
  const { createEffect, untrack } = await import('solid-js')
  return {
    ...actual,
    usePageActive: () => () => true,
    refetchOnActive: (_page: string, track: () => unknown, run: () => void) => {
      createEffect(() => {
        track()
        untrack(run)
      })
    },
  }
})

vi.mock('../../../core/profileAccess', async (importOriginal) => {
  const actual = await importOriginal<typeof ProfileAccessModule>()
  return { ...actual, activeIsReadOnly: () => mockReadOnly.value }
})

vi.mock('../../../core/confirmStore', async (importOriginal) => {
  const actual = await importOriginal<typeof ConfirmModule>()
  return {
    ...actual,
    showConfirm: (...args: unknown[]) => confirmSpy.fn?.(...args) ?? Promise.resolve(true),
  }
})

import { api } from '../../../core/api'
import { invalidateForRequest } from '../../../core/dataVersions'
import { localToday } from '../../../utils/period'
import PeoplePage from '../PeoplePage'

const ANA = {
  id: 1,
  profile_id: 1,
  name: 'Ana',
  name_key: 'ana',
  note: '',
  linked_profile_id: null,
  linked_profile_name: null,
}

const LENT: PersonLedgerRow = {
  id: 101,
  date: '2026-05-01',
  description: 'Concert tickets',
  type: 'expense',
  amount: 100,
  currency: 'EUR',
  loan_role: 'lent',
  category_name: 'Lent out',
  account_name: 'Checking',
  source: 'loan',
  open_before: 0,
  open_after: 100,
  flag: null,
}

const REPAID: PersonLedgerRow = {
  id: 102,
  date: '2026-05-02',
  description: 'Ana paid back',
  type: 'income',
  amount: 60,
  currency: 'EUR',
  loan_role: 'repaid',
  category_name: 'Paid back',
  account_name: 'Checking',
  source: 'loan',
  open_before: 100,
  open_after: 40,
  flag: null,
}

const BORROWED_USD: PersonLedgerRow = {
  id: 103,
  date: '2026-05-03',
  description: 'Taxi money',
  type: 'income',
  amount: 20,
  currency: 'USD',
  loan_role: 'borrowed',
  category_name: 'Paid back',
  account_name: 'Checking',
  source: 'loan',
  open_before: 0,
  open_after: -20,
  flag: null,
}

const FORGIVEN: PersonLedgerRow = {
  id: 104,
  date: '2026-05-20',
  description: "Forgave the rest of Ana's loan",
  type: 'expense',
  amount: 40,
  currency: 'EUR',
  loan_role: null,
  category_id: 30,
  category_name: 'Gifts',
  account_id: null,
  account_name: null,
  forgives_person_id: 1,
  source: 'forgiven',
  open_before: 40,
  open_after: 0,
  flag: null,
}

const LENT_GBP: PersonLedgerRow = {
  ...LENT,
  id: 105,
  date: '2026-05-04',
  description: 'Train to Leeds',
  amount: 15,
  currency: 'GBP',
  open_after: 15,
}

/** The ledger behind the mocked API: whether the 40 is forgiven, and what else is open with Ana. */
const ledger = { forgiven: false, usd: false, gbp: false }

function rowsNow() {
  const rows = [
    ...[LENT, REPAID],
    ...(ledger.usd ? [BORROWED_USD] : []),
    ...(ledger.gbp ? [LENT_GBP] : []),
  ]
  if (ledger.forgiven) rows.push(FORGIVEN)
  const balances = [
    ...(ledger.forgiven ? [] : [{ currency: 'EUR', open: 40, open_local: 40 }]),
    ...(ledger.usd ? [{ currency: 'USD', open: -20, open_local: -18.5 }] : []),
    ...(ledger.gbp ? [{ currency: 'GBP', open: 15, open_local: 17.55 }] : []),
  ]
  return { person: ANA, rows, balances, last_date: rows[rows.length - 1]!.date, flag_count: 0 }
}

const disposers: (() => void)[] = []

async function flush() {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

function mount(): HTMLDivElement {
  const host = document.createElement('div')
  document.body.append(host)
  disposers.push(render(() => <PeoplePage />, host))
  return host
}

const q = (testId: string) => document.querySelector<HTMLElement>(`[data-test-id="${testId}"]`)

const press = async (testId: string) => {
  q(testId)!.click()
  await flush()
}

/** What the open row's menu offers to forgive. It is shut again after. */
async function toForgive(): Promise<(string | undefined)[]> {
  await press('person-panel-menu')
  const items = Array.from(document.querySelectorAll('[data-test-id="forgive-open-btn"]'))
  await press('person-panel-menu')
  return items.map((item) => item.textContent?.trim())
}

/** The sheet of the first of them. */
async function openForgive() {
  await press('person-panel-menu')
  await press('forgive-open-btn')
}

beforeEach(() => {
  mockReadOnly.value = false
  confirmSpy.fn = null
  ledger.forgiven = false
  ledger.usd = false
  ledger.gbp = false
  window.location.hash = '#people/1'
  localStorage.setItem('currentProfileId', '1')
  vi.spyOn(api, 'getPeople').mockImplementation(async () => ({
    people: [
      {
        ...ANA,
        balances: rowsNow().balances,
        is_open: rowsNow().balances.length > 0,
        last_date: '2026-05-20',
        row_count: rowsNow().rows.length,
        flag_count: 0,
      },
    ],
    household_members: [],
    unnamed: { count: 0, balances: [], last_date: null },
  }))
  vi.spyOn(api, 'getAccounts').mockResolvedValue([
    { id: 10, profile_id: 1, name: 'Checking', type: 'giro', balance: 460, currency: 'EUR' },
  ] as never)
  vi.spyOn(api, 'getCategories').mockResolvedValue([
    { id: 20, profile_id: 1, name: 'Lent out', type: 'expense', holds_loans: true },
    { id: 21, profile_id: 1, name: 'Paid back', type: 'income', holds_loans: true },
    { id: 30, profile_id: 1, name: 'Gifts', type: 'expense', holds_loans: false },
    { id: 31, profile_id: 1, name: 'Salary', type: 'income', holds_loans: false },
  ] as never)
  vi.spyOn(api, 'getPersonRows').mockImplementation(async () => rowsNow())
})

afterEach(() => {
  while (disposers.length) disposers.pop()?.()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('PeoplePage: Forgive the rest', () => {
  it('is in the menu for a currency in which the person owes you, and no other', async () => {
    ledger.usd = true
    mount()
    await flush()

    const balance = q('person-row-balance')!.textContent
    expect(balance).toContain('Owes you €40.00')
    expect(balance).toContain('You owe $20.00')
    expect(await toForgive()).toEqual(['Forgive the rest'])
  })

  it('names the amounts when they owe you in two currencies, and forgives the one that is picked', async () => {
    ledger.gbp = true
    mount()
    await flush()

    expect(await toForgive()).toEqual(['Forgive €40.00', 'Forgive £15.00'])
    await press('person-panel-menu')
    document.querySelectorAll<HTMLElement>('[data-test-id="forgive-open-btn"]')[1]!.click()
    await flush()
    expect(q('forgive-modal')!.textContent).toContain('Owes you £15.00')
    expect(q('forgive-confirm-btn')!.textContent?.trim()).toBe('Forgive £15.00')
  })

  it('hides the action on a profile you can only view', async () => {
    mockReadOnly.value = true
    mount()
    await flush()

    expect(q('person-row-balance')!.textContent).toContain('Owes you €40.00')
    expect(q('person-panel')).not.toBeNull()
    expect(q('person-panel-menu')).toBeNull()
  })

  it('forgives into a picked spending category, and the person reads as settled', async () => {
    const forgiveSpy = vi.spyOn(api, 'forgivePersonLoan').mockImplementation(async (id) => {
      ledger.forgiven = true
      invalidateForRequest(`/api/people/${id}/forgive`, 'POST', true)
      return { transaction: { id: FORGIVEN.id } as never, person_id: id, balances: [] }
    })
    const host = mount()
    await flush()

    await openForgive()
    const sheet = q('forgive-modal')!
    expect(sheet.getAttribute('role')).toBe('dialog')
    // It is named by what it does and whom it is about, and says how much.
    const heard = sheet
      .getAttribute('aria-labelledby')!
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
    expect(heard).toEqual(['Forgive the rest', 'Ana'])
    expect(sheet.textContent).toContain('Owes you €40.00')
    const options = Array.from(
      host.querySelectorAll<HTMLOptionElement>('[data-test-id="forgive-category-select"] option')
    ).map((o) => o.textContent)
    // Only spending categories that do not hold loans.
    expect(options).toEqual(['Choose a category', 'Gifts'])
    expect(q('forgive-confirm-btn')!.textContent?.trim()).toBe('Forgive €40.00')

    // Without a category it says so at the field and sends nothing.
    await press('forgive-confirm-btn')
    const select = q('forgive-category-select') as HTMLSelectElement
    expect(select.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(select)
    expect(q('forgive-form')!.textContent).toContain('Pick a spending category.')
    expect(forgiveSpy).not.toHaveBeenCalled()

    select.value = '30'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await press('forgive-confirm-btn')

    expect(forgiveSpy).toHaveBeenCalledWith(1, {
      currency: 'EUR',
      category_id: 30,
      date: localToday(),
    })
    expect(q('forgive-form')).toBeNull()
    expect(q('person-row-balance')!.textContent).toBe('Settled')
    expect(await toForgive()).toEqual([])
    const rows = host.querySelectorAll('[data-test-id="person-ledger-row"]')
    const last = rows[rows.length - 1]!
    expect(last.querySelector('[data-test-id="ledger-forgiven-badge"]')?.textContent?.trim()).toBe(
      'Forgiven'
    )
    expect(last.textContent).toContain('Gifts')
    expect(last.textContent).toContain('After: settled')
    expect(last.textContent).not.toContain('Repaid')
  })

  it('takes its sheet away when there is nothing left to forgive', async () => {
    mount()
    await flush()
    await openForgive()
    expect(q('forgive-modal')).not.toBeNull()

    // Ana's loan was forgiven in another tab.
    ledger.forgiven = true
    invalidateForRequest('/api/people/1/forgive', 'POST', true)
    await flush()
    expect(q('forgive-modal')).toBeNull()
    expect(q('person-row-balance')!.textContent).toBe('Settled')
  })

  it('Remove on the forgiven row asks first, deletes it, and the loan is open again', async () => {
    ledger.forgiven = true
    const asked: unknown[][] = []
    confirmSpy.fn = (...args) => {
      asked.push(args)
      return Promise.resolve(true)
    }
    const deleteSpy = vi.spyOn(api, 'deleteTransaction').mockImplementation(async (id) => {
      ledger.forgiven = false
      invalidateForRequest(`/api/transactions/${id}`, 'DELETE', true)
    })
    const host = mount()
    await flush()

    expect(await toForgive()).toEqual([])
    const remove = host.querySelector<HTMLButtonElement>(
      '[data-test-id="ledger-remove-forgiven-btn"]'
    )!
    expect(remove.textContent?.trim()).toBe('Remove')
    // Only the forgiven row has it.
    expect(host.querySelectorAll('[data-test-id="ledger-remove-forgiven-btn"]')).toHaveLength(1)
    remove.click()
    await flush()

    expect(asked).toHaveLength(1)
    expect(asked[0]![0]).toBe('Ana will owe you €40.00 again, and the row leaves your spending.')
    expect(deleteSpy).toHaveBeenCalledWith(FORGIVEN.id)
    expect(host.querySelector('[data-test-id="person-row-balance"]')!.textContent).toContain(
      'Owes you €40.00'
    )
    expect(await toForgive()).toEqual(['Forgive the rest'])
    expect(host.querySelector('[data-test-id="ledger-forgiven-badge"]')).toBeNull()
  })

  it('keeps the row when Remove is not confirmed', async () => {
    ledger.forgiven = true
    confirmSpy.fn = () => Promise.resolve(false)
    const deleteSpy = vi.spyOn(api, 'deleteTransaction').mockResolvedValue(undefined)
    const host = mount()
    await flush()

    host.querySelector<HTMLButtonElement>('[data-test-id="ledger-remove-forgiven-btn"]')!.click()
    await flush()
    expect(deleteSpy).not.toHaveBeenCalled()
    expect(host.querySelector('[data-test-id="ledger-forgiven-badge"]')).not.toBeNull()
  })
})
