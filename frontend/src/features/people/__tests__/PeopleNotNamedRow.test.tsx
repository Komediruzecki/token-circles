/**
 * "Not named yet" on People (PeoplePage.tsx): the loan rows that name nobody, which an import
 * leaves when a row says "borrowed" with no name beside it.
 *
 * GIVEN such rows
 * THEN "Not named yet" is the first row of the Open list, and only while there are any
 * WHEN they open it
 * THEN it opens in place to those rows, each with which way the money went, how much, and Assign
 * WHEN they assign rows to someone on the list, or to a new person, one row or several selected
 * THEN one request does it, and the toast says how many went to whom
 * WHEN the last of them is assigned
 * THEN the row goes, and focus moves to the person they went to
 * WHEN a link names it (`#people?person=unnamed`, or the old `#people/unnamed` page)
 * THEN People opens with it open
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MockInstance } from 'vitest'
import type { PeopleListSummary, PersonLedgerRow } from '../../../../../shared/peopleLedger'
import type * as ApiModule from '../../../core/api'
import type * as PageVisModule from '../../../core/pageVisibility'
import type * as ProfileAccessModule from '../../../core/profileAccess'

const mockReadOnly = vi.hoisted(() => ({ value: false }))

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return { ...actual, showToast: vi.fn() }
})

// The page is shown, so it reads again whenever what it tracks changes (the real helper also
// waits for the page to be shown, which a test never does).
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

import { api, showToast } from '../../../core/api'
import { ApiError, lostAnswer } from '../../../core/apiError'
import { invalidateForRequest } from '../../../core/dataVersions'
import PeoplePage from '../PeoplePage'

type Person = PeopleListSummary['people'][number]

function person(over: Partial<Person> & Pick<Person, 'id' | 'name'>): Person {
  return {
    profile_id: 1,
    note: '',
    linked_profile_id: null,
    linked_profile_name: null,
    balances: [],
    is_open: false,
    last_date: '2026-05-01',
    row_count: 1,
    flag_count: 0,
    created_at: '2026-05-01',
    updated_at: '2026-05-01',
    ...over,
  }
}

const ANA = person({
  id: 1,
  name: 'Ana',
  balances: [{ currency: 'EUR', open: 50, open_local: 50 }],
  is_open: true,
  last_date: '2026-05-03',
})
const BEN = person({ id: 2, name: 'Ben', last_date: '2026-04-20' })
const CLEO = person({
  id: 3,
  name: 'Cleo',
  balances: [{ currency: 'EUR', open: -20, open_local: -20 }],
  is_open: true,
  last_date: '2026-05-06',
})

function loanRow(over: Partial<PersonLedgerRow> & Pick<PersonLedgerRow, 'id'>): PersonLedgerRow {
  return {
    date: '2026-05-04',
    description: 'Row',
    type: 'expense',
    amount: 10,
    currency: 'EUR',
    loan_role: 'lent',
    category_name: 'Borrowed',
    account_name: 'Checking',
    source: 'loan',
    open_before: 0,
    open_after: 10,
    flag: null,
    ...over,
  }
}

// Two rows an import filed under Borrowed with no name beside them.
const CASH = loanRow({ id: 901, description: 'Cash loan', amount: 35, open_after: 35 })
const FARE = loanRow({
  id: 902,
  date: '2026-05-06',
  description: 'Train fare cover',
  type: 'income',
  amount: 15,
  loan_role: 'borrowed',
  open_after: -15,
})

function summaryWith(people: Person[], unnamedRows: PersonLedgerRow[]): PeopleListSummary {
  const open = unnamedRows.reduce(
    (sum, r) => sum + (r.type === 'expense' ? r.amount : -r.amount),
    0
  )
  return {
    people,
    household_members: [],
    unnamed: {
      count: unnamedRows.length,
      balances: unnamedRows.length > 0 ? [{ currency: 'EUR', open, open_local: open }] : [],
      last_date: unnamedRows.length > 0 ? unnamedRows[unnamedRows.length - 1]!.date : null,
    },
  }
}

const disposers: (() => void)[] = []
let scrolled: Element[] = []
let unnamedSpy: MockInstance<typeof api.getUnnamedLoanRows>

/** What the server holds: the people, and the loan rows that name nobody. */
function serve(people: Person[], unnamedRows: PersonLedgerRow[]) {
  vi.spyOn(api, 'getPeople').mockResolvedValue(summaryWith(people, unnamedRows))
  unnamedSpy = vi.spyOn(api, 'getUnnamedLoanRows').mockResolvedValue({
    rows: unnamedRows,
    balances: summaryWith(people, unnamedRows).unnamed.balances,
    count: unnamedRows.length,
    last_date: summaryWith(people, unnamedRows).unnamed.last_date,
  })
}

async function flush() {
  for (let i = 0; i < 12; i++) await Promise.resolve()
}

function mount(): HTMLDivElement {
  const host = document.createElement('div')
  document.body.append(host)
  disposers.push(render(() => <PeoplePage />, host))
  return host
}

const q = (root: ParentNode, testId: string) =>
  root.querySelector<HTMLElement>(`[data-test-id="${testId}"]`)
const qa = (root: ParentNode, testId: string) =>
  Array.from(root.querySelectorAll<HTMLElement>(`[data-test-id="${testId}"]`))

const click = (el: Element | null) => {
  if (!el) throw new Error('nothing to click')
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

const loanRowOf = (host: HTMLElement, id: number) => {
  const found = host.querySelector<HTMLElement>(`[data-test-id="unnamed-row"][data-row-id="${id}"]`)
  if (!found) throw new Error(`no loan row ${id}`)
  return found
}

const personToggle = (host: HTMLElement, id: number) =>
  host.querySelector<HTMLButtonElement>(`[data-person-toggle="${id}"]`)

function typeInto(el: HTMLInputElement, value: string) {
  el.value = value
  el.dispatchEvent(new InputEvent('input', { bubbles: true }))
}

async function openNotNamed(host: HTMLElement) {
  click(q(host, 'unnamed-row-toggle'))
  await flush()
}

beforeEach(() => {
  // A row's day is without its year only in that year.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 4, 20) })
  mockReadOnly.value = false
  scrolled = []
  window.location.hash = '#people'
  localStorage.setItem('currentProfileId', '1')
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this)
  }
  serve([ANA, BEN, CLEO], [CASH, FARE])
  vi.spyOn(api, 'getAccounts').mockResolvedValue([
    { id: 10, profile_id: 1, name: 'Checking', type: 'giro', balance: 900, currency: 'EUR' },
  ] as never)
  vi.spyOn(api, 'getCategories').mockResolvedValue([
    { id: 20, profile_id: 1, name: 'Borrowed', type: 'expense', holds_loans: true },
  ] as never)
  vi.spyOn(api, 'getPersonRows').mockImplementation(async (id: number) => {
    const p = [ANA, BEN, CLEO].find((x) => x.id === id)!
    return {
      person: { ...p, name_key: p.name.toLowerCase() },
      rows: [],
      balances: p.balances,
      last_date: p.last_date,
      flag_count: 0,
    }
  })
})

afterEach(() => {
  while (disposers.length) disposers.pop()?.()
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('"Not named yet" is a row of the list', () => {
  it('leads the Open list while loan rows name nobody, and is not there once none do', async () => {
    const host = mount()
    await flush()

    const items = Array.from(host.querySelectorAll('[data-test-id="people-open-rows"] > li'))
    expect(items.map((li) => li.getAttribute('data-test-id'))).toEqual([
      'unnamed-row-item',
      'person-row',
      'person-row',
    ])
    expect(q(host, 'unnamed-row-meta')?.textContent).toBe('2 loan rows · Last 6 May')
    expect(q(host, 'unnamed-row-balance')?.textContent).toBe('Owed to you €20.00')
    // No page of its own: no banner, no link away.
    expect(q(host, 'people-unnamed-banner')).toBeNull()
    expect(host.querySelector('a[href^="#people/"]')).toBeNull()

    serve([ANA, BEN, CLEO], [])
    invalidateForRequest('/api/transactions', 'POST', true)
    await flush()
    expect(q(host, 'unnamed-row-item')).toBeNull()
  })

  it('shows the Open list for it alone when nobody has an open balance', async () => {
    serve([BEN], [CASH])
    const host = mount()
    await flush()

    const items = Array.from(host.querySelectorAll('[data-test-id="people-open-rows"] > li'))
    expect(items.map((li) => li.getAttribute('data-test-id'))).toEqual(['unnamed-row-item'])
    expect(q(host, 'unnamed-row-meta')?.textContent).toBe('1 loan row · Last 4 May')
  })

  it('opens in place to its rows, each with what happened and Assign, and closes again', async () => {
    const host = mount()
    await flush()
    expect(unnamedSpy).not.toHaveBeenCalled()

    const toggle = q(host, 'unnamed-row-toggle')!
    expect(toggle.tagName).toBe('BUTTON')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await openNotNamed(host)

    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const panel = q(host, 'unnamed-panel')!
    expect(toggle.getAttribute('aria-controls')).toBe(panel.id)
    expect(panel.closest('[data-test-id="unnamed-row-item"]')).not.toBeNull()
    expect(qa(panel, 'unnamed-row').map((r) => r.getAttribute('data-row-id'))).toEqual([
      '901',
      '902',
    ])
    const cash = loanRowOf(host, 901)
    expect(cash.textContent).toContain('Cash loan')
    // Which way the money went is in words, and the amount is plain.
    const said = (row: HTMLElement) =>
      ['ledger-what-happened', 'ledger-amount'].map((id) => q(row, id)?.textContent)
    expect(said(cash)).toEqual(['You lent', '€35.00'])
    expect(said(loanRowOf(host, 902))).toEqual(['You borrowed', '€15.00'])
    expect(Array.from(cash.querySelectorAll('button'))).toEqual([q(cash, 'unnamed-assign-btn')])
    expect(q(cash, 'unnamed-assign-btn')?.textContent?.trim()).toBe('Assign')
    expect(q(cash, 'unnamed-assign-btn')?.getAttribute('aria-label')).toBe(
      'Assign Cash loan to a person'
    )

    // One row open at a time: a person's row closes it.
    click(personToggle(host, 1))
    await flush()
    expect(q(host, 'unnamed-panel')).toBeNull()
    expect(q(host, 'person-panel')).not.toBeNull()

    await openNotNamed(host)
    expect(q(host, 'person-panel')).toBeNull()
    click(toggle)
    await flush()
    expect(q(host, 'unnamed-panel')).toBeNull()
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
  })

  it('says when its rows did not load, and reads them again on Try again', async () => {
    const host = mount()
    await flush()
    unnamedSpy.mockRejectedValueOnce(new Error('offline'))
    await openNotNamed(host)

    const error = q(host, 'unnamed-panel-error')!
    expect(error.getAttribute('role')).toBe('alert')
    expect(error.textContent).toContain('These rows did not load. Try again in a moment.')
    click(error.querySelector('button'))
    await flush()
    expect(q(host, 'unnamed-panel-error')).toBeNull()
    expect(qa(host, 'unnamed-row')).toHaveLength(2)
  })
})

describe('assigning loan rows', () => {
  it('assigns a row to someone on the list', async () => {
    const markSpy = vi.spyOn(api, 'markTransactionsAsLoan').mockResolvedValue({
      ok: true,
      updated: 1,
      person_id: 3,
      person_name: 'Cleo',
    })
    const host = mount()
    await flush()
    await openNotNamed(host)

    click(q(loanRowOf(host, 901), 'unnamed-assign-btn'))
    await flush()
    const modal = q(host, 'name-person-modal')!
    expect(modal.getAttribute('role')).toBe('dialog')
    expect(modal.querySelector('h2')?.textContent).toBe('Assign a person')
    expect(modal.textContent).toContain('Assign 1 loan row to a person.')
    const select = modal.querySelector<HTMLSelectElement>('[data-test-id="name-person-select"]')!
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual([
      'Ana',
      'Ben',
      'Cleo',
      '+ New person...',
    ])
    select.value = '3'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await flush()
    expect(q(modal, 'name-person-submit')?.textContent?.trim()).toBe('Assign')
    click(q(modal, 'name-person-submit'))
    await flush()

    expect(markSpy).toHaveBeenCalledTimes(1)
    expect(markSpy).toHaveBeenCalledWith({ ids: [901], person_id: 3 })
    expect(showToast).toHaveBeenCalledWith('Assigned 1 loan row to Cleo.', 'success')
    expect(q(host, 'name-person-modal')).toBeNull()
  })

  it('adds a new person and assigns the row to them in one step', async () => {
    const markSpy = vi.spyOn(api, 'markTransactionsAsLoan').mockResolvedValue({
      ok: true,
      updated: 1,
      person_id: 4,
      person_name: 'Dana',
    })
    const host = mount()
    await flush()
    await openNotNamed(host)

    click(q(loanRowOf(host, 902), 'unnamed-assign-btn'))
    await flush()
    const modal = q(host, 'name-person-modal')!
    expect(q(modal, 'name-person-new-input')).toBeNull()
    const select = modal.querySelector<HTMLSelectElement>('[data-test-id="name-person-select"]')!
    select.value = '__new__'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await flush()
    const name = modal.querySelector<HTMLInputElement>('[data-test-id="name-person-new-input"]')!
    expect(q(modal, 'name-person-submit')?.textContent?.trim()).toBe('Add and assign')

    // An empty name is caught here, and nothing is sent.
    modal
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flush()
    expect(markSpy).not.toHaveBeenCalled()
    expect(modal.textContent).toContain("Enter the person's name.")

    typeInto(name, '  Dana  ')
    await flush()
    click(q(modal, 'name-person-submit'))
    await flush()

    expect(markSpy).toHaveBeenCalledTimes(1)
    expect(markSpy).toHaveBeenCalledWith({ ids: [902], person_name: 'Dana' })
    expect(showToast).toHaveBeenCalledWith('Assigned 1 loan row to Dana.', 'success')
  })

  it('assigns several selected rows at once', async () => {
    const markSpy = vi.spyOn(api, 'markTransactionsAsLoan').mockResolvedValue({
      ok: true,
      updated: 2,
      person_id: 1,
      person_name: 'Ana',
    })
    const host = mount()
    await flush()
    await openNotNamed(host)

    const bulk = q(host, 'unnamed-bulk-assign-btn') as HTMLButtonElement
    expect(bulk.textContent?.trim()).toBe('Assign selected')
    expect(bulk.disabled).toBe(true)
    click(q(loanRowOf(host, 901), 'unnamed-row-check'))
    click(q(loanRowOf(host, 902), 'unnamed-row-check'))
    await flush()
    expect(bulk.disabled).toBe(false)
    expect(q(host, 'unnamed-bulk-bar')?.textContent).toContain('2 selected')

    click(bulk)
    await flush()
    const modal = q(host, 'name-person-modal')!
    expect(modal.textContent).toContain('Assign 2 loan rows to a person.')
    click(q(modal, 'name-person-submit'))
    await flush()

    expect(markSpy).toHaveBeenCalledWith({ ids: [901, 902], person_id: 1 })
    expect(showToast).toHaveBeenCalledWith('Assigned 2 loan rows to Ana.', 'success')
  })

  it("opens on a new person's name while nobody is on the list yet", async () => {
    serve([], [CASH])
    const host = mount()
    await flush()
    await openNotNamed(host)

    click(q(loanRowOf(host, 901), 'unnamed-assign-btn'))
    await flush()
    const modal = q(host, 'name-person-modal')!
    expect(modal.querySelector('h2')?.textContent).toBe('New person')
    expect(modal.textContent).toContain('Add a person and assign this loan row to them.')
    // Straight to the name: there is no list to pick from.
    expect(q(modal, 'name-person-select')).toBeNull()
    expect(q(modal, 'name-person-new-input')).not.toBeNull()
  })

  it('keeps the dialog open with what went wrong when the assign is refused', async () => {
    // The rows were deleted in another tab meanwhile.
    vi.spyOn(api, 'markTransactionsAsLoan').mockRejectedValue(
      new ApiError(404, 'No matching transactions found')
    )
    const host = mount()
    await flush()
    await openNotNamed(host)

    click(q(loanRowOf(host, 901), 'unnamed-assign-btn'))
    await flush()
    click(q(host, 'name-person-submit'))
    await flush()

    const modal = q(host, 'name-person-modal')!
    expect(modal.textContent).toContain('No matching transactions found')
    expect(showToast).not.toHaveBeenCalled()
  })

  it('offers no assigning on a profile that can only be viewed', async () => {
    mockReadOnly.value = true
    const host = mount()
    await flush()
    await openNotNamed(host)

    expect(qa(host, 'unnamed-row')).toHaveLength(2)
    expect(q(host, 'unnamed-assign-btn')).toBeNull()
    expect(q(host, 'unnamed-row-check')).toBeNull()
    expect(q(host, 'unnamed-bulk-assign-btn')).toBeNull()
  })
})

describe('when the last loan row is assigned', () => {
  it('the row goes, and focus moves to the person the rows went to', async () => {
    const dana = person({
      id: 4,
      name: 'Dana',
      balances: [{ currency: 'EUR', open: 20, open_local: 20 }],
      is_open: true,
      last_date: '2026-05-06',
      row_count: 2,
    })
    vi.spyOn(api, 'markTransactionsAsLoan').mockImplementation(async () => {
      serve([ANA, BEN, CLEO, dana], [])
      invalidateForRequest('/api/transactions/mark-loan', 'POST', true)
      return { ok: true, updated: 2, person_id: 4, person_name: 'Dana' }
    })
    const host = mount()
    await flush()
    await openNotNamed(host)

    click(q(loanRowOf(host, 901), 'unnamed-row-check'))
    click(q(loanRowOf(host, 902), 'unnamed-row-check'))
    await flush()
    click(q(host, 'unnamed-bulk-assign-btn'))
    await flush()
    const select = host.querySelector<HTMLSelectElement>('[data-test-id="name-person-select"]')!
    select.value = '__new__'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await flush()
    typeInto(
      host.querySelector<HTMLInputElement>('[data-test-id="name-person-new-input"]')!,
      'Dana'
    )
    await flush()
    scrolled = []
    click(q(host, 'name-person-submit'))
    await flush()

    expect(q(host, 'unnamed-row-item')).toBeNull()
    expect(q(host, 'unnamed-panel')).toBeNull()
    const danaToggle = personToggle(host, 4)!
    expect(document.activeElement).toBe(danaToggle)
    expect(scrolled).toContain(danaToggle.closest('li'))
    // Dana's row is shown, not opened.
    expect(danaToggle.getAttribute('aria-expanded')).toBe('false')
  })

  it('with rows still to assign, it stays open on what is left, with focus back on it', async () => {
    vi.spyOn(api, 'markTransactionsAsLoan').mockImplementation(async () => {
      serve([ANA, BEN, CLEO], [FARE])
      invalidateForRequest('/api/transactions/mark-loan', 'POST', true)
      return { ok: true, updated: 1, person_id: 1, person_name: 'Ana' }
    })
    const host = mount()
    await flush()
    await openNotNamed(host)

    click(q(loanRowOf(host, 901), 'unnamed-assign-btn'))
    await flush()
    click(q(host, 'name-person-submit'))
    await flush()

    expect(q(host, 'unnamed-row-toggle')?.getAttribute('aria-expanded')).toBe('true')
    expect(qa(host, 'unnamed-row').map((r) => r.getAttribute('data-row-id'))).toEqual(['902'])
    expect(q(host, 'unnamed-row-meta')?.textContent).toBe('1 loan row · Last 6 May')
    expect(document.activeElement).toBe(q(host, 'unnamed-row-toggle'))
    // One row left: nothing to select.
    expect(q(host, 'unnamed-bulk-bar')).toBeNull()
  })
})

describe('when the answer to an assign is lost on the way', () => {
  /** The rows are assigned, and `left` are still without a person. */
  const assignsUnheard = (left: Parameters<typeof serve>[1]) => {
    vi.spyOn(api, 'markTransactionsAsLoan').mockImplementation(async () => {
      serve([ANA, BEN, CLEO], left)
      invalidateForRequest('/api/transactions/mark-loan', 'POST', true)
      return lostAnswer() as Awaited<ReturnType<typeof api.markTransactionsAsLoan>>
    })
  }
  const pick = async (host: HTMLElement, value: string) => {
    const select = host.querySelector<HTMLSelectElement>('[data-test-id="name-person-select"]')!
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await flush()
  }

  it('focus goes back to the rows still to assign, also from someone new', async () => {
    assignsUnheard([FARE])
    const host = mount()
    await flush()
    await openNotNamed(host)

    // As a keyboard opens it. The button goes with its row.
    const opener = q(loanRowOf(host, 901), 'unnamed-assign-btn') as HTMLElement
    opener.focus()
    click(opener)
    await flush()
    await pick(host, '__new__')
    typeInto(
      host.querySelector<HTMLInputElement>('[data-test-id="name-person-new-input"]')!,
      'Dana'
    )
    await flush()
    click(q(host, 'name-person-submit'))
    await flush()

    expect(qa(host, 'unnamed-row').map((r) => r.getAttribute('data-row-id'))).toEqual(['902'])
    expect(document.activeElement).toBe(q(host, 'unnamed-row-toggle'))
  })

  it('with none left it goes to the person who was picked', async () => {
    assignsUnheard([])
    const host = mount()
    await flush()
    await openNotNamed(host)

    click(q(loanRowOf(host, 901), 'unnamed-row-check'))
    click(q(loanRowOf(host, 902), 'unnamed-row-check'))
    await flush()
    click(q(host, 'unnamed-bulk-assign-btn'))
    await flush()
    await pick(host, String(BEN.id))
    click(q(host, 'name-person-submit'))
    await flush()

    expect(q(host, 'unnamed-row-item')).toBeNull()
    expect(document.activeElement).toBe(personToggle(host, BEN.id))
  })
})

describe('links to "Not named yet"', () => {
  it('opens it from #people?person=unnamed, on the list, with the address cleaned', async () => {
    window.location.hash = '#people?person=unnamed'
    const host = mount()
    await flush()

    expect(window.location.hash).toBe('#people')
    expect(q(host, 'unnamed-row-toggle')?.getAttribute('aria-expanded')).toBe('true')
    expect(qa(host, 'unnamed-row')).toHaveLength(2)
    expect(document.activeElement).toBe(q(host, 'unnamed-row-toggle'))
    expect(scrolled).toContain(q(host, 'unnamed-row-item'))
  })

  it('opens it when the old #people/unnamed is followed while People is shown', async () => {
    const host = mount()
    await flush()
    expect(q(host, 'unnamed-panel')).toBeNull()

    history.replaceState(null, '', '#people/unnamed')
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    await flush()

    expect(window.location.hash).toBe('#people')
    expect(q(host, 'unnamed-row-toggle')?.getAttribute('aria-expanded')).toBe('true')
    expect(q(host, 'people-back-btn')).toBeNull()
  })

  it('opens nothing once every loan row has a person', async () => {
    serve([ANA, BEN, CLEO], [])
    window.location.hash = '#people/unnamed'
    const host = mount()
    await flush()

    expect(window.location.hash).toBe('#people')
    expect(q(host, 'unnamed-row-item')).toBeNull()
    expect(q(host, 'unnamed-panel')).toBeNull()
    expect(q(host, 'people-open-list')).not.toBeNull()
  })
})
