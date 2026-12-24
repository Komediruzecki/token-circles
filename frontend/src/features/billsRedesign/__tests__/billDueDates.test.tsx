/**
 * What the Bills & Subscriptions page says about when each bill is due, run against the real
 * local-first router on fake-indexeddb.
 *
 * The page read due_date, the first date a bill was saved with, which never moves. A monthly bill
 * saved in August said "49 days overdue" in October and was drawn as overdue, and once paid it
 * still showed its August date. Both runtimes answer next_due_date (shared/billSchedule.ts); the
 * rows and the detail drawer say that one.
 *
 * Ported from the legacy Bills page's card tests (features/__tests__/billCards.test.tsx): the
 * shipped page lists bills as rows and opens a detail drawer for each.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { setPeriod } from '../../../core/periodStore'
import { getDB } from '../../../core/storage/idb'
import BillsRedesign from '../BillsRedesign'

const UTILITIES = 11

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../../../core/storage/localApiRouter')
}, 120_000)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 9, 8, 12))
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  await db.add('categories', {
    id: UTILITIES,
    profile_id: 1,
    name: 'Sample Utilities',
    type: 'expense',
    color: '#F97316',
  } as never)
  // Saved in August, unpaid: due on the 20th of every month.
  await db.add('bills', bill({ id: 1, name: 'Sample Power', due_date: '2026-08-20' }))
  // Due on the 5th, paid on the 3rd: paid up for October.
  await db.add(
    'bills',
    bill({ id: 2, name: 'Sample Water', due_date: '2026-09-05', last_paid_date: '2026-10-03' })
  )
  // Its day passed unpaid.
  await db.add('bills', bill({ id: 3, name: 'Sample Phone', due_date: '2026-09-02' }))

  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }))
  setPage('bills')
  history.replaceState(null, '', '#bills')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** A monthly bill as local-first stores one. */
function bill(fields: Record<string, unknown>): never {
  return {
    profile_id: 1,
    amount: 60,
    day_of_month: null,
    frequency: 'monthly',
    category_id: UTILITIES,
    account_id: null,
    notes: '',
    type: 'bill',
    autopay: 0,
    last_paid_date: null,
    next_due_date: null,
    recurring: 1,
    is_active: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    ...fields,
  } as never
}

const rowNames = () =>
  Array.from(host.querySelectorAll('[data-test-id="recurring-row-name"]')).map((b) =>
    b.textContent?.trim()
  )

async function mountPage(count = 3): Promise<void> {
  dispose = render(() => <BillsRedesign />, host)
  await vi.waitFor(() => {
    expect(rowNames()).toHaveLength(count)
  })
}

const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()

function row(name: string): HTMLElement {
  const found = Array.from(
    host.querySelectorAll<HTMLElement>('[data-test-id="recurring-row"]')
  ).find(
    (r) => r.querySelector('[data-test-id="recurring-row-name"]')?.textContent?.trim() === name
  )
  if (!found) throw new Error(`no bill "${name}"`)
  return found
}

const drawer = () => host.querySelector<HTMLElement>('[data-test-id="recurring-detail-drawer"]')

/** The value under one of the drawer's stats, by its label ("Status", "Autopay"). */
function stat(label: string): string {
  const name = Array.from(drawer()!.querySelectorAll('div')).find(
    (d) => d.children.length === 0 && d.textContent?.trim() === label
  )
  if (!name) throw new Error(`no ${label} in the drawer`)
  return squash(name.nextElementSibling?.textContent)
}

/** The count beside the Bills tab's list heading. */
function listCount(): string {
  const heading = Array.from(host.querySelectorAll('[data-test-id="bills-filtered-list"] h2')).find(
    (h) => h.textContent?.trim() === 'Regular bills'
  )
  return squash(heading?.nextElementSibling?.textContent)
}

async function openDrawer(name: string): Promise<string> {
  row(name).querySelector<HTMLButtonElement>('[data-test-id="recurring-row-name"]')!.click()
  await vi.waitFor(() => {
    expect(drawer()).not.toBeNull()
  })
  return squash(drawer()!.textContent)
}

describe('the bill rows', () => {
  it('say when an unpaid bill falls due this month, not the date it was first due', async () => {
    await mountPage()

    const text = squash(row('Sample Power').textContent)
    expect(text).toContain('Sample Utilities · 20 Oct · Monthly')
    expect(text).toContain('Due in 12d')
    expect(text).not.toContain('overdue')
    expect(text).not.toContain('20 Aug')

    const details = await openDrawer('Sample Power')
    expect(details).toContain('Due in 12 days')
    expect(details).toContain('20 Oct 2026')
    expect(stat('Status')).toBe('Unpaid')
  })

  it('call an unpaid bill whose day has passed overdue, by that day', async () => {
    await mountPage()

    const text = squash(row('Sample Phone').textContent)
    expect(text).toContain('Sample Utilities · 2 Oct · Monthly')
    expect(text).toContain('6d overdue')

    const details = await openDrawer('Sample Phone')
    expect(details).toContain('6 days overdue')
    expect(details).toContain('2 Oct 2026')
    expect(stat('Status')).toBe('Overdue')
  })

  it('say when a paid bill is next due, list it after the unpaid ones, and offer no Mark paid', async () => {
    await mountPage()

    expect(rowNames()).toEqual(['Sample Phone', 'Sample Power', 'Sample Water'])
    const text = squash(row('Sample Water').textContent)
    expect(text).toContain('Sample Utilities · 5 Nov · Monthly')
    expect(text).toContain('Paid')
    expect(row('Sample Water').querySelector('[data-test-id="row-mark-paid-2"]')).toBeNull()
    expect(row('Sample Power').querySelector('[data-test-id="row-mark-paid-1"]')).not.toBeNull()

    const details = await openDrawer('Sample Water')
    expect(details).toContain('5 Nov 2026')
    expect(stat('Status')).toBe('Paid this cycle')
    expect(drawer()!.querySelector('[data-test-id="drawer-mark-paid-btn"]')).toBeNull()
  })
})

// A yearly subscription paid on its anniversary is paid for a year. Its row said only "Paid", and
// one whose stored date was wrong read "Due in 25d" though it was paid.
describe('a yearly subscription paid for its year', () => {
  it('reads "Paid until" with the date its next year is due', async () => {
    const db = await getDB()
    await db.add(
      'bills',
      bill({
        id: 4,
        name: 'Sample Cloud',
        amount: 89,
        frequency: 'yearly',
        type: 'subscription',
        due_date: '2025-09-20',
        last_paid_date: '2026-09-20',
      })
    )
    await mountPage(4)

    const text = squash(row('Sample Cloud').textContent)
    expect(text).toContain('Paid until 20 Sep 2027')
    expect(text).not.toContain('Due in')
    expect(row('Sample Cloud').querySelector('[data-test-id="row-mark-paid-4"]')).toBeNull()
  })
})

// Review M12: a count read "1 bills". The page counts in the singular for one.
describe('the counts', () => {
  const remaining = () => squash(host.querySelector('[data-test-id="kpi-remaining"]')!.textContent)

  it('count two bills left and one paid, and three regular bills as "3 items"', async () => {
    await mountPage()

    // Sample Phone overdue and Sample Power on the 20th are left, 60 each; Sample Water is paid.
    expect(remaining()).toContain('€120.00')
    expect(remaining()).toContain('2 left · 1 paid')
    host.querySelector<HTMLButtonElement>('[data-test-id="bills-tab-bills"]')!.click()
    // The Bills tab lists the active ones, two of them unpaid and one paid.
    await vi.waitFor(() => {
      expect(listCount()).toBe('3 items')
    })
  })

  it('count one bill as "1 item"', async () => {
    const db = await getDB()
    await db.delete('bills', 2)
    await db.delete('bills', 3)
    await mountPage(1)

    expect(remaining()).toContain('1 left · 0 paid')
    host.querySelector<HTMLButtonElement>('[data-test-id="bills-tab-bills"]')!.click()
    await vi.waitFor(() => {
      expect(listCount()).toBe('1 item')
    })
  })
})

// The Bills calendar started its weeks on Sunday, the Dashboard's grid and the period picker on
// Monday. All three start on the person's region's day now (utils/weekStart.ts): Monday unless
// the region is the United States.
describe('the calendar week', () => {
  const grid = () => host.querySelector<HTMLElement>('[data-test-id="bill-calendar-grid"]')
  const heads = () =>
    Array.from(grid()!.children)
      .slice(0, 7)
      .map((c) => c.textContent?.trim())
  /** The empty cells before the 1st. */
  const blanks = () =>
    Array.from(grid()!.children)
      .slice(7)
      .findIndex((c) => (c.textContent ?? '').trim() !== '')

  it('starts on Monday, with 1 October 2026, a Thursday, in the fourth column', async () => {
    setPeriod({ mode: 'month', year: 2026, month: 9 })
    await mountPage()
    await vi.waitFor(() => {
      expect(grid()).not.toBeNull()
    })
    expect(heads()).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    expect(blanks()).toBe(3)
  })

  it('starts on Sunday for a person in the United States', async () => {
    const { rememberWeekRegion } = await import('../../../utils/weekStart')
    rememberWeekRegion('US')
    setPeriod({ mode: 'month', year: 2026, month: 9 })
    try {
      await mountPage()
      await vi.waitFor(() => {
        expect(grid()).not.toBeNull()
      })
      expect(heads()).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'])
      expect(blanks()).toBe(4)
    } finally {
      rememberWeekRegion(null)
    }
  })

  // After the last day the grid's own ground stood there, one block in the colour of its lines.
  it('ends on a whole week, whichever day the month ends on', async () => {
    const { rememberWeekRegion } = await import('../../../utils/weekStart')
    const title = () =>
      host.querySelector('[data-test-id="bills-calendar-card"] h2')?.textContent?.trim()
    const cells = () => Array.from(grid()!.children).slice(7)
    /** The empty cells after the last day. */
    const after = () =>
      cells()
        .reverse()
        .findIndex((c) => (c.textContent ?? '').trim() !== '')

    setPeriod({ mode: 'month', year: 2026, month: 9 })
    await mountPage()
    try {
      for (const [region, year, month, name, empty, weeks] of [
        ['DE', 2026, 9, 'October 2026', 1, 5], // ends on a Saturday
        ['DE', 2026, 10, 'November 2026', 6, 6], // ends on a Monday, the week's first day
        ['DE', 2026, 4, 'May 2026', 0, 5], // ends on a Sunday, the week's last day
        ['DE', 2027, 1, 'February 2027', 0, 4], // four whole weeks
        // The same month, still open: on a first visit the region is worked out after the page is.
        ['US', 2027, 1, 'February 2027', 6, 5], // ends on a Sunday, the week's first day
        ['US', 2026, 9, 'October 2026', 0, 5], // ends on a Saturday, the week's last day
      ] as const) {
        rememberWeekRegion(region)
        setPeriod({ mode: 'month', year, month })
        await vi.waitFor(() => {
          expect(grid()).not.toBeNull()
          expect(title()).toBe(name)
        })
        expect(after(), `${name}, ${region}`).toBe(empty)
        expect(cells(), `${name}, ${region}`).toHaveLength(weeks * 7)
      }
    } finally {
      rememberWeekRegion(null)
    }
  })
})
