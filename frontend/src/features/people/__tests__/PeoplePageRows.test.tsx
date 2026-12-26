/**
 * Who owes whom as rows (no person page): a row is one press, and opens downwards to Record money, a menu
 * with the rest (Edit, Merge, Delete; Forgive is in PeoplePageForgive.test.tsx), the balance over time and
 * the history. Add person comes from the add button at the bottom right (and from the empty page's
 * shortcut), a link that names a person opens their row, and a profile you can only view offers none of
 * the changes. What Record money does is in RecordMoneySheet.test.tsx. Invented people, categories and
 * amounts.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MockInstance } from 'vitest'
import type { PeopleListSummary, PersonLedgerRow } from '../../../../../shared/peopleLedger'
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

vi.mock('../../../core/confirmStore', async (importOriginal) => {
  const actual = await importOriginal<typeof ConfirmModule>()
  return {
    ...actual,
    showConfirm: (...args: unknown[]) => confirmSpy.fn?.(...args) ?? Promise.resolve(true),
  }
})

import { choicesOf, give } from '../../../components/lineForm/testing'
import { OrbitAdd } from '../../../components/OrbitAdd/OrbitAdd'
import { api } from '../../../core/api'
import { invalidateForRequest } from '../../../core/dataVersions'
import { pageAdds } from '../../../core/pageAddsRegistry'
import PeoplePage from '../PeoplePage'

const SUMMARY: PeopleListSummary = {
  people: [
    {
      id: 1,
      profile_id: 1,
      name: 'Ana',
      note: 'Flatmate',
      linked_profile_id: null,
      linked_profile_name: null,
      balances: [{ currency: 'EUR', open: 50, open_local: 50 }],
      is_open: true,
      last_date: '2026-05-03',
      row_count: 2,
      flag_count: 0,
      created_at: '2026-05-01',
      updated_at: '2026-05-03',
    },
    {
      id: 3,
      profile_id: 1,
      name: 'Cleo',
      note: '',
      linked_profile_id: null,
      linked_profile_name: null,
      balances: [{ currency: 'EUR', open: -20, open_local: -20 }],
      is_open: true,
      last_date: '2026-05-06',
      row_count: 1,
      flag_count: 0,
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
  unnamed: { count: 0, balances: [], last_date: null },
}

const EMPTY: PeopleListSummary = {
  people: [],
  household_members: [],
  unnamed: { count: 0, balances: [], last_date: null },
}

function row(over: Partial<PersonLedgerRow> & Pick<PersonLedgerRow, 'id'>): PersonLedgerRow {
  return {
    date: '2026-05-01',
    description: 'Row',
    type: 'expense',
    amount: 10,
    currency: 'EUR',
    loan_role: 'lent',
    category_name: 'Lent out',
    account_name: 'Checking',
    source: 'loan',
    open_before: 0,
    open_after: 10,
    flag: null,
    ...over,
  }
}

const ROWS: Record<number, PersonLedgerRow[]> = {
  1: [
    row({
      id: 101,
      date: '2026-05-01',
      description: 'Concert tickets',
      amount: 80,
      open_after: 80,
    }),
    row({
      id: 102,
      date: '2026-05-03',
      description: 'Ana paid back',
      type: 'income',
      amount: 30,
      loan_role: 'repaid',
      open_before: 80,
      open_after: 50,
    }),
  ],
  2: [
    row({ id: 201, date: '2026-04-10', description: 'Bike part', amount: 25, open_after: 25 }),
    row({
      id: 202,
      date: '2026-04-20',
      description: 'Ben paid back',
      type: 'income',
      amount: 25,
      loan_role: 'repaid',
      open_before: 25,
      open_after: 0,
    }),
  ],
  3: [
    row({
      id: 301,
      date: '2026-05-06',
      description: 'Cleo covered lunch',
      type: 'income',
      amount: 20,
      loan_role: 'borrowed',
      open_after: -20,
    }),
  ],
}

const disposers: (() => void)[] = []
let scrolled: Element[] = []
let rowsSpy: MockInstance<typeof api.getPersonRows>

async function flush() {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

function mount(): HTMLDivElement {
  const host = document.createElement('div')
  document.body.append(host)
  disposers.push(render(() => <PeoplePage />, host))
  return host
}

const q = (root: ParentNode, testId: string) =>
  root.querySelector<HTMLElement>(`[data-test-id="${testId}"]`)

/** A text field in a dialog: an input, or the note's textarea. */
const field = (root: ParentNode, testId: string) => {
  const el = root.querySelector<HTMLInputElement>(`[data-test-id="${testId}"]`)
  if (!el) throw new Error(`no field ${testId}`)
  return el
}

function rowOf(host: HTMLElement, name: string): HTMLElement {
  const found = Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="person-row"]')).find(
    (el) => q(el, 'person-row-toggle')?.textContent?.trim() === name
  )
  if (!found) throw new Error(`no row for ${name}`)
  return found
}

const toggleOf = (host: HTMLElement, name: string) => q(rowOf(host, name), 'person-row-toggle')!

const click = (el: Element | null) => {
  if (!el) throw new Error('nothing to click')
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

beforeEach(() => {
  // A row's day is without its year only in that year.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 4, 20) })
  mockReadOnly.value = false
  confirmSpy.fn = null
  scrolled = []
  window.location.hash = '#people'
  localStorage.setItem('currentProfileId', '1')
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this)
  }
  vi.spyOn(api, 'getPeople').mockResolvedValue(SUMMARY)
  vi.spyOn(api, 'getAccounts').mockResolvedValue([
    { id: 10, profile_id: 1, name: 'Checking', type: 'giro', balance: 900, currency: 'EUR' },
  ] as never)
  vi.spyOn(api, 'getCategories').mockResolvedValue([
    { id: 20, profile_id: 1, name: 'Lent out', type: 'expense', holds_loans: true },
    { id: 21, profile_id: 1, name: 'Paid back', type: 'income', holds_loans: true },
    { id: 30, profile_id: 1, name: 'Gifts', type: 'expense', holds_loans: false },
  ] as never)
  rowsSpy = vi.spyOn(api, 'getPersonRows').mockImplementation(async (id: number) => {
    const person = SUMMARY.people.find((p) => p.id === id)!
    return {
      person: { ...person, name_key: person.name.toLowerCase() },
      rows: ROWS[id] ?? [],
      balances: person.balances,
      last_date: person.last_date,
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

describe('a person is one row', () => {
  it('shows the name and what is open and which way, and is one press, with no person page to enter', async () => {
    const host = mount()
    await flush()

    const ana = rowOf(host, 'Ana')
    expect(q(ana, 'person-row-balance')?.textContent).toBe('Owes you €50.00')
    expect(q(rowOf(host, 'Cleo'), 'person-row-balance')?.textContent).toBe('You owe €20.00')
    expect(q(ana, 'person-row-meta')?.textContent).toBe('Last 3 May')
    expect(Array.from(ana.querySelectorAll('button, a'))).toEqual([q(ana, 'person-row-toggle')])
    // Nothing on the page leads to a page of its own (a person's, or the loan rows that name
    // nobody), and nothing leads back.
    expect(host.querySelector('a[href^="#people/"]')).toBeNull()
    expect(q(host, 'people-back-btn')).toBeNull()
    // Add person lives in the add button, not in the header.
    expect(q(host, 'add-person-btn')).toBeNull()
  })

  it('says the year of the last row only when it is another year', async () => {
    const [ana, cleo] = SUMMARY.people
    vi.spyOn(api, 'getPeople').mockResolvedValue({
      ...SUMMARY,
      people: [
        { ...ana!, last_date: '2026-01-02' },
        { ...cleo!, last_date: '2025-12-30' },
      ],
    })
    const host = mount()
    await flush()

    expect(q(rowOf(host, 'Ana'), 'person-row-meta')?.textContent).toBe('Last 2 Jan')
    expect(q(rowOf(host, 'Cleo'), 'person-row-meta')?.textContent).toBe('Last 30 Dec 2025')
  })

  it('says a household member once: the profile is named only when it is called something else', async () => {
    const [ana, cleo, ben] = SUMMARY.people
    vi.spyOn(api, 'getPeople').mockResolvedValue({
      ...SUMMARY,
      people: [
        { ...ana!, linked_profile_id: 7, linked_profile_name: ' ana ' },
        { ...cleo!, linked_profile_id: 8, linked_profile_name: 'Flat', flag_count: 2 },
        ben!,
      ],
    })
    const host = mount()
    await flush()

    expect(q(rowOf(host, 'Ana'), 'person-row-chips')?.textContent).toBe('Household')
    expect(q(rowOf(host, 'Cleo'), 'person-row-chips')?.textContent).toBe('Household: Flat')
    // The household, the day and the notes to check are one line.
    expect(q(rowOf(host, 'Cleo'), 'person-row-meta')?.textContent).toBe(
      'Household: Flat · Last 6 May · 2 notes to check'
    )
  })
})

describe('opening a row', () => {
  it('opens downwards to the balance over time and the history, one row at a time, and closes again', async () => {
    const host = mount()
    await flush()

    const ana = toggleOf(host, 'Ana')
    expect(ana.tagName).toBe('BUTTON')
    expect(ana.getAttribute('aria-expanded')).toBe('false')
    expect(q(host, 'person-panel')).toBeNull()

    click(ana)
    await flush()
    expect(ana.getAttribute('aria-expanded')).toBe('true')
    const panel = q(rowOf(host, 'Ana'), 'person-panel')!
    expect(panel.id).toBe(ana.getAttribute('aria-controls'))
    expect(rowsSpy).toHaveBeenCalledWith(1)
    expect(q(panel, 'person-panel-note')?.textContent).toBe('Flatmate')
    expect(panel.querySelectorAll('[data-test-id="person-ledger-row"]')).toHaveLength(2)
    const chart = q(panel, 'person-balance-chart')!
    expect(chart.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe(
      'Your balance with Ana in EUR after each of the 2 rows, 1 May 2026 to 3 May 2026. Above zero, Ana owes you. Below zero, you owe Ana.'
    )
    expect(chart.querySelector('[data-test-id="svg-line-end-label"]')?.textContent).toBe('€50')

    // One open at a time: Cleo's opens, Ana's closes.
    click(toggleOf(host, 'Cleo'))
    await flush()
    expect(q(rowOf(host, 'Ana'), 'person-panel')).toBeNull()
    expect(toggleOf(host, 'Ana').getAttribute('aria-expanded')).toBe('false')
    const cleo = q(rowOf(host, 'Cleo'), 'person-panel')!
    // One row is no line to draw: the history alone.
    expect(q(cleo, 'person-balance-chart')).toBeNull()
    expect(cleo.querySelectorAll('[data-test-id="person-ledger-row"]')).toHaveLength(1)

    // A second press closes it.
    click(toggleOf(host, 'Cleo'))
    await flush()
    expect(q(host, 'person-panel')).toBeNull()
    expect(toggleOf(host, 'Cleo').getAttribute('aria-expanded')).toBe('false')
  })

  it('closes with Escape and gives focus back to the name, and has no cross of its own', async () => {
    const host = mount()
    await flush()

    click(toggleOf(host, 'Ana'))
    await flush()
    expect(q(host, 'person-panel')!.querySelector('[aria-label="Close"]')).toBeNull()
    const record = q(host, 'record-money-btn')!
    record.focus()
    record.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flush()
    expect(q(host, 'person-panel')).toBeNull()
    expect(document.activeElement).toBe(toggleOf(host, 'Ana'))
  })

  it('explains the chart behind its i, not in a line under it', async () => {
    const host = mount()
    await flush()
    click(toggleOf(host, 'Ana'))
    await flush()

    const chart = q(host, 'person-balance-chart')!
    expect(chart.textContent).not.toContain('Above zero')
    click(q(chart, 'person-chart-info'))
    await flush()
    expect(document.body.textContent).toContain(
      'Above zero, Ana owes you. Below zero, you owe Ana.'
    )
  })
})

describe('a loan row says which way the money went', () => {
  const said = (host: HTMLElement) =>
    Array.from(host.querySelectorAll('[data-test-id="person-ledger-row"]')).map((el) =>
      (['ledger-what-happened', 'ledger-amount', 'ledger-running-balance'] as const).map(
        (id) => q(el as HTMLElement, id)?.textContent
      )
    )

  it('in words, with the amount plain: no plus or minus, and what was open after it', async () => {
    const host = mount()
    await flush()
    click(toggleOf(host, 'Ana'))
    await flush()
    expect(said(host)).toEqual([
      ['You lent', '€80.00', 'After: owes you €80.00'],
      ['Repaid to you', '€30.00', 'After: owes you €50.00'],
    ])

    click(toggleOf(host, 'Cleo'))
    await flush()
    expect(said(host)).toEqual([['You borrowed', '€20.00', 'After: you owe €20.00']])
  })

  it('names a category somebody named, and leaves out the two the app makes for loans', async () => {
    rowsSpy.mockResolvedValue({
      person: { ...SUMMARY.people[0]!, name_key: 'ana' },
      rows: [
        row({ id: 101, category_name: 'Lent out' }),
        row({ id: 102, category_name: 'Loans' }),
        row({ id: 103, category_name: 'Borrowed', type: 'income', loan_role: 'repaid' }),
        // With nothing to call it by, the category is its name, and is said once.
        row({ id: 104, category_name: 'Lent out', description: '' }),
      ],
      balances: [],
      last_date: null,
      flag_count: 0,
    } as never)
    const host = mount()
    await flush()
    click(toggleOf(host, 'Ana'))
    await flush()

    const lines = Array.from(host.querySelectorAll('[data-test-id="person-ledger-row"] p')).map(
      (el) => el.textContent
    )
    expect(lines).toEqual([
      'You lent · 1 May 2026 · Lent out · Checking',
      'You lent · 1 May 2026 · Checking',
      'Repaid to you · 1 May 2026 · Checking',
      'You lent · 1 May 2026 · Checking',
    ])
  })
})

describe('an open row', () => {
  it('has one button, Record money, and a menu with the rest', async () => {
    const host = mount()
    await flush()
    click(toggleOf(host, 'Cleo'))
    await flush()

    const panel = q(host, 'person-panel')!
    const record = q(panel, 'record-money-btn')!
    expect(record.textContent?.trim()).toBe('Record money')
    expect(Array.from(panel.querySelectorAll('button'))).toEqual([
      record,
      q(panel, 'person-panel-menu'),
    ])
    expect(q(panel, 'person-panel-menu')?.getAttribute('aria-label')).toBe('More actions for Cleo')

    // You owe Cleo: nothing to forgive.
    click(q(panel, 'person-panel-menu'))
    await flush()
    const items = Array.from(document.querySelectorAll('[role="menuitem"]'))
    expect(items.map((item) => item.textContent?.trim())).toEqual([
      'Edit',
      'Merge into another person',
      'Delete',
    ])
  })

  it('opens the person from Edit, filled in, and stays open under the dialog', async () => {
    const host = mount()
    await flush()

    click(toggleOf(host, 'Ana'))
    await flush()
    click(q(host, 'person-panel-menu'))
    await flush()
    click(document.querySelector('[data-test-id="person-edit-btn"]'))
    await flush()
    const modal = q(host, 'person-modal')!
    expect(modal.getAttribute('role')).toBe('dialog')
    expect(modal.querySelector('h2')?.textContent).toBe('Edit person')
    expect(field(modal, 'person-name-input').value).toBe('Ana')
    expect(field(modal, 'person-note-input').value).toBe('Flatmate')
    expect(q(host, 'person-panel')).not.toBeNull()
  })

  it('says what is missing while there is no account to record money on, and leads there', async () => {
    vi.spyOn(api, 'getAccounts').mockResolvedValue([] as never)
    const host = mount()
    await flush()
    click(toggleOf(host, 'Ana'))
    await flush()

    const record = q(host, 'record-money-btn') as HTMLButtonElement
    expect(record.disabled).toBe(true)
    const why = document.getElementById(record.getAttribute('aria-describedby')!)!
    expect(why.textContent).toBe('Add an account first')
    expect(why.getAttribute('href')).toBe('#accounts')
  })

  it('merges and deletes from the menu', async () => {
    const asked: unknown[][] = []
    confirmSpy.fn = (...args) => {
      asked.push(args)
      return Promise.resolve(true)
    }
    const del = vi.spyOn(api, 'deletePerson').mockResolvedValue({ ok: true } as never)
    const host = mount()
    await flush()

    click(toggleOf(host, 'Ana'))
    await flush()
    click(q(host, 'person-panel-menu'))
    await flush()
    click(document.querySelector('[data-test-id="person-merge-item"]'))
    await flush()
    const merge = q(host, 'merge-person-modal')!
    expect(merge.querySelector('h2')?.textContent).toBe('Merge Ana into…')
    const targets = choicesOf(q(merge, 'merge-target-select') as HTMLElement)
    expect(targets.map((choice) => choice.label)).toEqual(['Cleo', 'Ben'])
    click(merge.querySelector('[aria-label="Close"]'))
    await flush()

    click(q(host, 'person-panel-menu'))
    await flush()
    click(document.querySelector('[data-test-id="person-delete-item"]'))
    await flush()
    expect(asked).toHaveLength(1)
    expect(asked[0]![1]).toMatchObject({ title: 'Delete Ana?', danger: true })
    expect(del).toHaveBeenCalledWith(1)
  })
})

describe('an open row whose balance changes side', () => {
  it('follows its person to Settled, open and in view, and the list it left closes it no more', async () => {
    const host = mount()
    await flush()
    click(toggleOf(host, 'Ana'))
    await flush()
    expect(q(host, 'toggle-settled-btn')?.getAttribute('aria-expanded')).toBe('false')

    // Ana pays back the rest: she is settled now.
    const settled = {
      ...SUMMARY,
      people: SUMMARY.people.map((p) => (p.id === 1 ? { ...p, balances: [], is_open: false } : p)),
    }
    vi.spyOn(api, 'getPeople').mockResolvedValue(settled)
    scrolled = []
    invalidateForRequest('/api/transactions', 'POST', true)
    await flush()

    expect(q(host, 'toggle-settled-btn')?.getAttribute('aria-expanded')).toBe('true')
    const ana = rowOf(host, 'Ana')
    expect(ana.closest('[data-test-id="people-settled-list"]')).not.toBeNull()
    expect(q(ana, 'person-row-toggle')?.getAttribute('aria-expanded')).toBe('true')
    expect(q(ana, 'person-panel')).not.toBeNull()
    expect(scrolled).toContain(ana)

    // Closing the Settled list closes the row in it, and the list stays closed.
    click(q(host, 'toggle-settled-btn'))
    await flush()
    expect(q(host, 'toggle-settled-btn')?.getAttribute('aria-expanded')).toBe('false')
    expect(q(host, 'person-panel')).toBeNull()
  })
})

describe('the Settled list', () => {
  it('stays open once shown open, when someone in it gets a balance', async () => {
    const dora = { ...SUMMARY.people[2]!, id: 4, name: 'Dora' }
    const allSettled = {
      ...SUMMARY,
      people: [SUMMARY.people[2]!, dora],
    }
    vi.spyOn(api, 'getPeople').mockResolvedValue(allSettled)
    const host = mount()
    await flush()
    // Nobody open: the Settled list shows itself.
    expect(q(host, 'toggle-settled-btn')?.getAttribute('aria-expanded')).toBe('true')

    // Ben borrows: he has an open balance now, and Dora's row is still where it was.
    vi.spyOn(api, 'getPeople').mockResolvedValue({
      ...allSettled,
      people: [
        {
          ...SUMMARY.people[2]!,
          balances: [{ currency: 'EUR', open: -15, open_local: -15 }],
          is_open: true,
        },
        dora,
      ],
    })
    invalidateForRequest('/api/transactions', 'POST', true)
    await flush()
    expect(rowOf(host, 'Ben').closest('[data-test-id="people-open-list"]')).not.toBeNull()
    expect(q(host, 'toggle-settled-btn')?.getAttribute('aria-expanded')).toBe('true')
    expect(rowOf(host, 'Dora').closest('[data-test-id="people-settled-list"]')).not.toBeNull()
  })
})

describe('merging or deleting the person whose row is open', () => {
  it('reads no rows of a person who is gone', async () => {
    vi.spyOn(api, 'mergePerson').mockImplementation(async (id) => {
      invalidateForRequest(`/api/people/${id}/merge`, 'POST', true)
      return { ok: true } as never
    })
    const host = mount()
    await flush()
    click(toggleOf(host, 'Cleo'))
    await flush()
    rowsSpy.mockClear()

    click(q(host, 'person-panel-menu'))
    await flush()
    click(document.querySelector('[data-test-id="person-merge-item"]'))
    await flush()
    const merge = q(host, 'merge-person-modal')!
    give(q(merge, 'merge-target-select') as HTMLElement, '1')
    merge
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flush()

    // Merged into Ana: her row opens, and Cleo's rows are never asked for.
    expect(rowsSpy.mock.calls.map((c) => c[0])).not.toContain(3)
    expect(rowsSpy).toHaveBeenCalledWith(1)
    expect(toggleOf(host, 'Ana').getAttribute('aria-expanded')).toBe('true')
  })

  it('keeps the row open when the delete is refused', async () => {
    vi.spyOn(api, 'deletePerson').mockRejectedValue(new Error('Person still has loan rows'))
    const host = mount()
    await flush()
    click(toggleOf(host, 'Ana'))
    await flush()

    click(q(host, 'person-panel-menu'))
    await flush()
    click(document.querySelector('[data-test-id="person-delete-item"]'))
    await flush()
    expect(toggleOf(host, 'Ana').getAttribute('aria-expanded')).toBe('true')
    expect(q(rowOf(host, 'Ana'), 'person-panel')).not.toBeNull()
  })
})

describe('adding a person', () => {
  it("is the add button's Add person, beside Add transaction", async () => {
    const addTransaction = vi.fn()
    const host = mount()
    const orb = document.createElement('div')
    document.body.append(orb)
    const [page] = createSignal<'people'>('people')
    disposers.push(render(() => <OrbitAdd page={page} onAddTransaction={addTransaction} />, orb))
    await flush()

    click(q(orb, 'orbit-add-btn'))
    await flush()
    const chips = Array.from(orb.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    expect(chips.map((c) => c.getAttribute('data-test-id'))).toEqual([
      'add-person-btn',
      'orbit-add-transaction',
    ])
    expect(chips[0]!.textContent).toContain('Add person')

    click(chips[0]!)
    await flush()
    const modal = q(host, 'person-modal')!
    expect(modal.querySelector('h2')?.textContent).toBe('Add person')
    expect(field(modal, 'person-name-input').value).toBe('')
    expect(addTransaction).not.toHaveBeenCalled()
  })

  it('with nobody here yet, the empty page has a shortcut to the same dialog', async () => {
    vi.spyOn(api, 'getPeople').mockResolvedValue(EMPTY)
    const create = vi.spyOn(api, 'createPerson').mockResolvedValue({
      id: 7,
      profile_id: 1,
      name: 'Dora',
      name_key: 'dora',
      note: '',
      linked_profile_id: null,
    } as never)
    const host = mount()
    await flush()

    const empty = q(host, 'people-empty')!
    const shortcut = q(empty, 'people-empty-add-btn')!
    expect(shortcut.textContent?.trim()).toBe('Add person')
    click(shortcut)
    await flush()
    const modal = q(host, 'person-modal')!
    expect(modal.querySelector('h2')?.textContent).toBe('Add person')
    const name = field(modal, 'person-name-input')
    name.value = 'Dora'
    name.dispatchEvent(new InputEvent('input', { bubbles: true }))
    modal
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flush()
    expect(create).toHaveBeenCalledWith({ name: 'Dora', note: '', linked_profile_id: null })
  })
})

describe('a link that names a person', () => {
  it('opens People with their row open and in view, from the settled list too', async () => {
    window.location.hash = '#people?person=2'
    const host = mount()
    await flush()

    // Ben is settled: the settled list opens to show him.
    expect(q(host, 'toggle-settled-btn')?.getAttribute('aria-expanded')).toBe('true')
    const ben = toggleOf(host, 'Ben')
    expect(ben.getAttribute('aria-expanded')).toBe('true')
    expect(q(rowOf(host, 'Ben'), 'person-panel')).not.toBeNull()
    expect(rowsSpy).toHaveBeenCalledWith(2)
    expect(scrolled).toContain(rowOf(host, 'Ben'))
    expect(document.activeElement).toBe(ben)
    // Read once: a reload does not open it again.
    expect(window.location.hash).toBe('#people')
    expect(toggleOf(host, 'Ana').getAttribute('aria-expanded')).toBe('false')
  })

  it('opens the row from a link followed while People is already open', async () => {
    const host = mount()
    await flush()
    expect(q(host, 'person-panel')).toBeNull()

    window.location.hash = '#people?person=3'
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    await flush()
    expect(toggleOf(host, 'Cleo').getAttribute('aria-expanded')).toBe('true')
    expect(scrolled).toContain(rowOf(host, 'Cleo'))
    expect(window.location.hash).toBe('#people')
  })

  it('still opens the row from the old person address, #people/<id>', async () => {
    window.location.hash = '#people/1'
    const host = mount()
    await flush()

    expect(toggleOf(host, 'Ana').getAttribute('aria-expanded')).toBe('true')
    expect(q(rowOf(host, 'Ana'), 'person-panel')).not.toBeNull()
    expect(window.location.hash).toBe('#people')
  })

  it('opens nothing for a person who is not here', async () => {
    window.location.hash = '#people?person=99'
    const host = mount()
    await flush()

    expect(q(host, 'person-panel')).toBeNull()
    expect(window.location.hash).toBe('#people')
  })
})

describe('a profile you can only view', () => {
  it('shows every row and its history, and offers no change', async () => {
    mockReadOnly.value = true
    const host = mount()
    await flush()

    const ana = rowOf(host, 'Ana')
    expect(q(ana, 'person-row-balance')?.textContent).toBe('Owes you €50.00')

    click(toggleOf(host, 'Ana'))
    await flush()
    const panel = q(host, 'person-panel')!
    expect(panel.querySelectorAll('[data-test-id="person-ledger-row"]')).toHaveLength(2)
    expect(q(panel, 'person-balance-chart')).not.toBeNull()
    for (const id of ['record-money-btn', 'person-panel-menu']) {
      expect(panel.querySelector(`[data-test-id="${id}"]`)).toBeNull()
    }

    // The add button is not drawn on such a profile (App); its Add person opens nothing anyway.
    pageAdds('people')[0]!.run()
    await flush()
    expect(q(host, 'person-modal')).toBeNull()
  })

  it('offers no Add person on the empty page', async () => {
    mockReadOnly.value = true
    vi.spyOn(api, 'getPeople').mockResolvedValue(EMPTY)
    const host = mount()
    await flush()

    expect(q(host, 'people-empty')).not.toBeNull()
    expect(q(host, 'people-empty-add-btn')).toBeNull()
  })
})
