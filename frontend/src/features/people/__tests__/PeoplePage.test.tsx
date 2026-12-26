/**
 * Unit tests for PeoplePage ("Who owes whom"):
 * - the list (open people sorted first, multi-currency lines, "Not named yet" leading the Open
 *   list, collapsible settled)
 * - an open row (running balance, role-disagreement flag shown verbatim), opened by the old
 *   person address #people/:id, which now opens the person's row on the list
 * - the old #people/unnamed address, which now opens "Not named yet" on the list
 * Rows, their actions and the add button's Add person: PeoplePageRows.test.tsx. "Not named yet",
 * its assigning and its going: PeopleNotNamedRow.test.tsx.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PeopleListSummary } from '../../../../../shared/peopleLedger'
import type * as ApiModule from '../../../core/api'
import type * as PageVisModule from '../../../core/pageVisibility'
import type * as ProfileAccessModule from '../../../core/profileAccess'

const mockReadOnly = vi.hoisted(() => ({ value: false }))

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    showToast: vi.fn(),
  }
})

vi.mock('../../../core/pageVisibility', async (importOriginal) => {
  const actual = await importOriginal<typeof PageVisModule>()
  return {
    ...actual,
    refetchOnActive: (_page: string, _track: () => unknown, run: () => void) => {
      run()
    },
    usePageActive: () => () => true,
  }
})

vi.mock('../../../core/profileAccess', async (importOriginal) => {
  const actual = await importOriginal<typeof ProfileAccessModule>()
  return {
    ...actual,
    activeIsReadOnly: () => mockReadOnly.value,
  }
})

import { choicesOf, give } from '../../../components/lineForm/testing'
import { api } from '../../../core/api'
import { pageAdds } from '../../../core/pageAddsRegistry'
import PeoplePage from '../PeoplePage'

const SAMPLE_SUMMARY: PeopleListSummary = {
  people: [
    {
      id: 1,
      profile_id: 1,
      name: 'Ana',
      note: 'Flatmate',
      linked_profile_id: null,
      linked_profile_name: null,
      balances: [
        { currency: 'EUR', open: 50, open_local: 50 },
        { currency: 'USD', open: -20, open_local: -20 },
      ],
      is_open: true,
      last_date: '2026-05-03',
      row_count: 3,
      flag_count: 1,
      created_at: '2026-05-01',
      updated_at: '2026-05-03',
    },
    {
      id: 2,
      profile_id: 1,
      name: 'Ben',
      note: '',
      linked_profile_id: null,
      linked_profile_name: null,
      balances: [],
      is_open: false,
      last_date: '2026-04-20',
      row_count: 2,
      flag_count: 0,
      created_at: '2026-04-01',
      updated_at: '2026-04-20',
    },
  ],
  household_members: [],
  unnamed: {
    count: 2,
    balances: [{ currency: 'EUR', open: 35, open_local: 35 }],
    last_date: '2026-05-04',
  },
}

const disposers: (() => void)[] = []

async function flush() {
  for (let i = 0; i < 6; i++) await Promise.resolve()
}

beforeEach(() => {
  // A row's day is without its year only in that year.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 4, 20) })
  mockReadOnly.value = false
  window.location.hash = '#people'
  localStorage.setItem('currentProfileId', '1')
  vi.spyOn(api, 'getPeople').mockResolvedValue(SAMPLE_SUMMARY)
  vi.spyOn(api, 'getAccounts').mockResolvedValue([
    {
      id: 10,
      profile_id: 1,
      name: 'Checking',
      type: 'giro',
      balance: 1000,
      currency: 'EUR',
    } as never,
  ])
  vi.spyOn(api, 'getCategories').mockResolvedValue([
    {
      id: 20,
      profile_id: 1,
      name: 'Borrowed',
      type: 'expense',
      color: '#f59e0b',
      icon: 'arrow-left-right',
      holds_loans: true,
      exclude_from_totals: true,
    } as never,
  ])
  vi.spyOn(api, 'getPersonRows').mockResolvedValue({
    person: {
      id: 1,
      profile_id: 1,
      name: 'Ana',
      name_key: 'ana',
      note: 'Flatmate',
      linked_profile_id: null,
      linked_profile_name: null,
      created_at: '2026-05-01',
      updated_at: '2026-05-03',
    },
    rows: [
      {
        id: 101,
        date: '2026-05-01',
        description: 'Tickets',
        type: 'expense',
        amount: 50,
        currency: 'EUR',
        loan_role: 'lent',
        category_name: 'Borrowed',
        account_name: 'Checking',
        source: 'loan',
        open_before: 0,
        open_after: 50,
        flag: null,
      },
      {
        id: 102,
        date: '2026-05-03',
        description: 'Extra paid back',
        type: 'income',
        amount: 10,
        currency: 'EUR',
        loan_role: 'repaid',
        category_name: 'Borrowed',
        account_name: 'Checking',
        source: 'loan',
        open_before: 0,
        open_after: -10,
        flag: 'Repaid, but nothing was open with Ana on 3 May.',
      },
    ],
    balances: [{ currency: 'EUR', open: 50, open_local: 50 }],
    last_date: '2026-05-03',
    flag_count: 1,
  })
  vi.spyOn(api, 'getUnnamedLoanRows').mockResolvedValue({
    rows: [
      {
        id: 201,
        date: '2026-05-04',
        description: 'Cash loan',
        type: 'expense',
        amount: 35,
        currency: 'EUR',
        loan_role: 'lent',
        category_name: 'Borrowed',
        account_name: 'Checking',
        source: 'loan',
        open_before: 0,
        open_after: 35,
        flag: null,
      },
    ],
    balances: [{ currency: 'EUR', open: 35, open_local: 35 }],
    count: 1,
    last_date: '2026-05-04',
  })
})

afterEach(() => {
  while (disposers.length) disposers.pop()?.()
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('PeoplePage', () => {
  it('offers to add the first person only once an answer says there is nobody', async () => {
    const getPeople = vi.spyOn(api, 'getPeople').mockRejectedValueOnce(new Error('network down'))
    const host = document.createElement('div')
    document.body.appendChild(host)
    disposers.push(render(() => <PeoplePage />, host))
    await flush()

    const failed = host.querySelector('[data-test-id="people-load-error"]')!
    expect(failed).not.toBeNull()
    expect(host.querySelector('[data-test-id="people-empty"]')).toBeNull()

    getPeople.mockResolvedValue({
      people: [],
      household_members: [],
      unnamed: { count: 0, balances: [], last_date: null },
    })
    failed.querySelector('button')!.click()
    await flush()
    expect(host.querySelector('[data-test-id="people-load-error"]')).toBeNull()
    expect(host.querySelector('[data-test-id="people-empty"]')).not.toBeNull()
  })

  it('renders open people with multi-currency lines, "Not named yet" first, and collapsible settled section', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    disposers.push(render(() => <PeoplePage />, host))
    await flush()

    // The loan rows that name nobody lead the Open list, as a row like the others.
    const firstOpen = host.querySelector('[data-test-id="people-open-rows"] > li')
    expect(firstOpen?.getAttribute('data-test-id')).toBe('unnamed-row-item')
    expect(firstOpen?.querySelector('[data-test-id="unnamed-row-toggle"]')?.textContent).toBe(
      'Not named yet'
    )
    expect(firstOpen?.querySelector('[data-test-id="unnamed-row-meta"]')?.textContent).toBe(
      '2 loan rows · Last 4 May'
    )
    expect(firstOpen?.querySelector('[data-test-id="unnamed-row-balance"]')?.textContent).toBe(
      'Owed to you €35.00'
    )
    const openRows = host.querySelectorAll(
      '[data-test-id="people-open-list"] [data-test-id="person-row"]'
    )
    expect(openRows).toHaveLength(1)
    expect(openRows[0]!.textContent).toContain('Owes you €50.00')
    expect(openRows[0]!.textContent).toContain('You owe $20.00')
    expect(openRows[0]!.textContent).toContain('1 note to check')

    // Settled section starts collapsed when open people exist, and expands on click.
    expect(host.querySelector('[data-test-id="people-settled-list"]')).toBeNull()
    const toggle = host.querySelector<HTMLButtonElement>('[data-test-id="toggle-settled-btn"]')!
    toggle.click()
    await flush()
    const settledRows = host.querySelectorAll(
      '[data-test-id="people-settled-list"] [data-test-id="person-row"]'
    )
    expect(settledRows).toHaveLength(1)
    expect(settledRows[0]!.textContent).toContain('Ben')
  })

  it("opens the person's row from #people/:id, with chronological running balances and the verbatim role-disagreement flag", async () => {
    window.location.hash = '#people/1'
    const host = document.createElement('div')
    document.body.append(host)
    disposers.push(render(() => <PeoplePage />, host))
    await flush()

    const toggle = host.querySelector('[data-test-id="person-row-toggle"]')!
    expect(toggle.textContent).toBe('Ana')
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const panel = host.querySelector('[data-test-id="person-panel"]')!
    const rows = panel.querySelectorAll('[data-test-id="person-ledger-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.textContent).toContain('After: owes you €50.00')
    const flag = panel.querySelector('[data-test-id="ledger-row-flag"]')
    expect(flag?.textContent).toBe('Repaid, but nothing was open with Ana on 3 May.')
  })

  it('opens "Not named yet" on the list from the old #people/unnamed, and assigns a row there', async () => {
    window.location.hash = '#people/unnamed'
    const markSpy = vi.spyOn(api, 'markTransactionsAsLoan').mockResolvedValue({
      ok: true,
      updated: 1,
      person_id: 1,
      person_name: 'Ana',
    })

    const host = document.createElement('div')
    document.body.append(host)
    disposers.push(render(() => <PeoplePage />, host))
    await flush()

    // The page that address had is gone: People's list, with the row open in place.
    expect(window.location.hash).toBe('#people')
    expect(host.querySelector('[data-test-id="people-open-list"]')).not.toBeNull()
    expect(
      host.querySelector('[data-test-id="unnamed-row-toggle"]')?.getAttribute('aria-expanded')
    ).toBe('true')
    expect(host.querySelector('[data-test-id="people-back-btn"]')).toBeNull()

    const nameBtn = host.querySelector<HTMLButtonElement>('[data-test-id="unnamed-assign-btn"]')!
    nameBtn.click()
    await flush()

    const modal = host.querySelector('[data-test-id="name-person-modal"]')
    expect(modal?.getAttribute('role')).toBe('dialog')
    expect(modal?.getAttribute('aria-modal')).toBe('true')

    give(host.querySelector<HTMLElement>('[data-test-id="name-person-select"]')!, '1')
    const submit = host.querySelector<HTMLButtonElement>('[data-test-id="name-person-submit"]')!
    submit.click()
    await flush()

    expect(markSpy).toHaveBeenCalledWith({ ids: [201], person_id: 1 })
  })

  it('excludes totals-only (household_summary) profiles from linkableProfiles (M5)', async () => {
    const { setProfiles } = await import('../../../core/appStore')
    localStorage.setItem('currentProfileId', '1')
    setProfiles([
      {
        id: 1,
        name: 'My Profile',
        created_at: '2026-01-01',
        is_owner: true,
      },
      {
        id: 2,
        name: 'Partner Full',
        created_at: '2026-01-01',
        is_owner: false,
        visibility: 'household_shared',
      },
      {
        id: 3,
        name: 'Partner Totals Only',
        created_at: '2026-01-01',
        is_owner: false,
        visibility: 'household_summary',
      },
    ])

    window.location.hash = '#people'
    const host = document.createElement('div')
    document.body.append(host)
    disposers.push(render(() => <PeoplePage />, host))
    await flush()

    // Add person is the add button's (core/pageAdds.ts).
    pageAdds('people')[0]!.run()
    await flush()

    host.querySelector<HTMLElement>('[data-test-id="line-add-linked_profile_id"]')!.click()
    const options = choicesOf(
      host.querySelector<HTMLElement>('[data-test-id="person-linked-profile-select"]')!
    ).map((choice) => choice.label)
    expect(options).toContain('Partner Full')
    expect(options).not.toContain('Partner Totals Only')
  })

  it('Edit sends only the fields the person changed, so another tab keeps its note', async () => {
    const updateSpy = vi.spyOn(api, 'updatePerson').mockResolvedValue({ ok: true } as never)
    const host = document.createElement('div')
    document.body.append(host)
    disposers.push(render(() => <PeoplePage />, host))
    await flush()

    for (const id of ['person-row-toggle', 'person-panel-menu', 'person-edit-btn']) {
      document.querySelector<HTMLButtonElement>(`[data-test-id="${id}"]`)!.click()
      await flush()
    }
    const name = document.querySelector<HTMLInputElement>('[data-test-id="person-name-input"]')!
    name.value = 'Ana Horvat'
    name.dispatchEvent(new Event('input', { bubbles: true }))
    name.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flush()

    expect(updateSpy).toHaveBeenCalledWith(1, { name: 'Ana Horvat' })
  })
})
