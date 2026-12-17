/**
 * "Forgive the rest" in a person's open row (opened here by the old address #people/:id): the
 * action shows only for a currency in which the person owes you, saving turns it into spending and
 * settles them, and Remove on the forgiven row opens the loan again. Invented people, categories
 * and amounts.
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

/** The ledger behind the mocked API: whether the 40 is forgiven, and whether Ana borrowed USD. */
const ledger = { forgiven: false, usd: false }

function rowsNow() {
  const rows = [LENT, REPAID, ...(ledger.usd ? [BORROWED_USD] : [])]
  if (ledger.forgiven) rows.push(FORGIVEN)
  const balances = [
    ...(ledger.forgiven ? [] : [{ currency: 'EUR', open: 40, open_local: 40 }]),
    ...(ledger.usd ? [{ currency: 'USD', open: -20, open_local: -18.5 }] : []),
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

function forgiveButtons(host: HTMLElement): HTMLButtonElement[] {
  return Array.from(host.querySelectorAll<HTMLButtonElement>('[data-test-id="forgive-open-btn"]'))
}

beforeEach(() => {
  mockReadOnly.value = false
  confirmSpy.fn = null
  ledger.forgiven = false
  ledger.usd = false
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
  it('offers Forgive the rest only for a currency in which the person owes you', async () => {
    ledger.usd = true
    const host = mount()
    await flush()

    const balance = host.querySelector('[data-test-id="person-row-balance"]')!.textContent
    expect(balance).toContain('Owes you €40.00')
    expect(balance).toContain('You owe $20.00')
    const buttons = forgiveButtons(host)
    expect(buttons).toHaveLength(1)
    expect(buttons[0]!.dataset.currency).toBe('EUR')
    expect(buttons[0]!.textContent?.trim()).toBe('Forgive the rest')
    expect(buttons[0]!.getAttribute('aria-label')).toBe('Forgive the rest of €40.00')
  })

  it('hides the action on a profile you can only view', async () => {
    mockReadOnly.value = true
    const host = mount()
    await flush()

    expect(host.querySelector('[data-test-id="person-row-balance"]')!.textContent).toContain(
      'Owes you €40.00'
    )
    expect(host.querySelector('[data-test-id="person-panel"]')).not.toBeNull()
    expect(forgiveButtons(host)).toHaveLength(0)
  })

  it('forgives into a picked spending category, and the person reads as settled', async () => {
    const forgiveSpy = vi.spyOn(api, 'forgivePersonLoan').mockImplementation(async (id) => {
      ledger.forgiven = true
      invalidateForRequest(`/api/people/${id}/forgive`, 'POST', true)
      return { transaction: { id: FORGIVEN.id } as never, person_id: id, balances: [] }
    })
    const host = mount()
    await flush()

    forgiveButtons(host)[0]!.click()
    await flush()
    const form = host.querySelector<HTMLFormElement>('[data-test-id="forgive-form"]')!
    expect(form.textContent).toContain(
      'Ana owes you €40.00. Forgiving it turns it into spending in the category you pick, dated today. Remove it later to open the loan again.'
    )
    const options = Array.from(
      host.querySelectorAll<HTMLOptionElement>('[data-test-id="forgive-category-select"] option')
    ).map((o) => o.textContent)
    // Only spending categories that do not hold loans.
    expect(options).toEqual(['Choose a category', 'Gifts'])
    const confirm = host.querySelector<HTMLButtonElement>('[data-test-id="forgive-confirm-btn"]')!
    expect(confirm.textContent?.trim()).toBe('Forgive €40.00')

    // Without a category it says so and sends nothing.
    confirm.click()
    await flush()
    expect(host.querySelector('[data-test-id="forgive-form-error"]')?.textContent).toBe(
      'Pick a spending category.'
    )
    expect(forgiveSpy).not.toHaveBeenCalled()

    const select = host.querySelector<HTMLSelectElement>(
      '[data-test-id="forgive-category-select"]'
    )!
    select.value = '30'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    confirm.click()
    await flush()

    expect(forgiveSpy).toHaveBeenCalledWith(1, {
      currency: 'EUR',
      category_id: 30,
      date: localToday(),
    })
    expect(host.querySelector('[data-test-id="forgive-form"]')).toBeNull()
    expect(host.querySelector('[data-test-id="person-row-balance"]')!.textContent).toBe('Settled')
    expect(forgiveButtons(host)).toHaveLength(0)
    const rows = host.querySelectorAll('[data-test-id="person-ledger-row"]')
    const last = rows[rows.length - 1]!
    expect(last.querySelector('[data-test-id="ledger-forgiven-badge"]')?.textContent?.trim()).toBe(
      'Forgiven'
    )
    expect(last.textContent).toContain('Gifts')
    expect(last.textContent).toContain('After: Settled')
    expect(last.textContent).not.toContain('Repaid')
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

    expect(forgiveButtons(host)).toHaveLength(0)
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
    expect(forgiveButtons(host)).toHaveLength(1)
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
