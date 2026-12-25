/**
 * A row in the Dashboard's Upcoming card opens that bill in the Bills page's editor
 * (features/billsRedesign/BillEditorDialog.tsx), so its due date or amount can be changed without
 * leaving the Dashboard. Tapping a row used to do nothing.
 *
 * Run against the real local-first router on fake-indexeddb: the save goes through the same
 * PUT /api/bills/:id the Bills page sends, and the card refreshes because a bills write bumps the
 * 'dashboard' version (core/dataVersions.ts), not because the test tells it to.
 *
 * On a profile shared as View only the rows stay plain rows, as Bills opens no editor there. Every
 * name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { billForm } from '../../../../shared/contract/scenarios/bills'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import { defaultPeriod, localToday } from '../../utils/period'
import type * as ApiModule from '../../core/api'
import type { Profile } from '../../types/models'

vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

const OWN = { id: 1, name: 'Robin Sample', created_at: '2026-01-01T00:00:00.000Z' }
/** The same profile as a member sees it when its owner shares it as View only. */
const VIEW_ONLY = { ...OWN, visibility: 'household_view', is_owner: 0, household_id: 9 }
const MEMBERS_OWN = { id: 2, name: 'Sam Sample', created_at: OWN.created_at, is_owner: 1 }

let client: typeof ApiModule
let host: HTMLDivElement
let dispose: (() => void) | undefined
let categoryId = 0
let billId = 0

/** The day `days` after today, YYYY-MM-DD. */
function dayAhead(days: number): string {
  const [y, m, d] = localToday().split('-').map(Number)
  const date = new Date(y!, m! - 1, d! + days)
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${mm}-${dd}`
}

beforeAll(async () => {
  client = await import('../../core/api')
  await import('../../core/storage/localApiRouter')
  await import('../dashboardRedesign/DashboardRedesign')
}, 120_000)

beforeEach(async () => {
  __resetDataVersionsForTest()
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  localStorage.setItem('localCurrency', 'EUR')
  localStorage.setItem('dashboard_focus', 'overview')
  history.replaceState(null, '', '#dashboard')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', OWN)
  await db.put('settings', { key: 'currency', value: 'EUR' })
  setProfiles([OWN as unknown as Profile])
  setCurrentProfile(OWN as unknown as Profile)
  const category = await client.apiPost<{ id: number }>('/api/categories', {
    name: 'Sample Utilities',
    type: 'expense',
    color: '#f97316',
    icon: 'tag',
  })
  categoryId = category.id
  const bill = await client.apiPost<{ id: number }>(
    '/api/bills',
    billForm({
      name: 'Sample Water Bill',
      amount: 61.5,
      dueDate: dayAhead(5),
      category_id: categoryId,
      frequency: 'monthly',
      type: 'bill',
    })
  )
  billId = bill.id
  await client.apiPost(
    '/api/bills',
    billForm({
      name: 'Sample Streaming',
      amount: 9.99,
      dueDate: dayAhead(9),
      frequency: 'monthly',
      type: 'subscription',
      autopay: true,
    })
  )
  for (const toast of toasts()) removeToast(toast.id)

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
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  setPeriod(defaultPeriod())
  host = document.createElement('div')
  document.body.appendChild(host)
}, 30_000)

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  setProfiles([])
  setCurrentProfile(null)
  localStorage.clear()
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
})

/** The Upcoming card, by its heading. */
const upcoming = () =>
  [...host.querySelectorAll<HTMLElement>('section')].find(
    (s) => s.querySelector('h2')?.textContent?.trim() === 'Upcoming'
  ) ?? null

/**
 * The Upcoming row that names `name`: the element that shows the name, up to its row. Found by the
 * name rather than by the row's test id, so a row that does not open still fails on what it does.
 */
function row(name: string): HTMLElement | null {
  const shown = [...(upcoming()?.querySelectorAll<HTMLElement>('*') ?? [])].find(
    (el) => el.children.length === 0 && el.textContent?.trim() === name
  )
  if (!shown) return null
  return shown.closest<HTMLElement>('[data-test-id="dashboard-upcoming-row"]') ?? shown
}

const editor = () => document.querySelector<HTMLElement>('[data-test-id="bill-modal"]')
/** A control in the editor: an input, a select or a button, all with a value or a click. */
const field = (id: string) =>
  editor()?.querySelector<HTMLInputElement>(`[data-test-id="${id}"]`) ?? null

async function mountDashboard(): Promise<void> {
  setPage('dashboard')
  const { default: Dashboard } = await import('../dashboardRedesign/DashboardRedesign')
  dispose = render(() => <Dashboard />, host)
  await vi.waitFor(
    () => {
      expect(row('Sample Water Bill')).not.toBeNull()
      expect(row('Sample Streaming')).not.toBeNull()
    },
    { timeout: 10_000 }
  )
}

/** The editor's fields hold the Water bill as it was saved. */
function expectWaterBillInEditor(): void {
  expect(editor()?.textContent).toContain('Edit bill')
  expect(field('bill-form-name')?.value).toBe('Sample Water Bill')
  expect(field('bill-form-amount')?.value).toBe('61.50')
  expect(field('bill-form-date')?.dataset.value).toBe(dayAhead(5))
  expect(field('bill-form-category')?.dataset.value).toBe(String(categoryId))
  expect(field('bill-form-frequency')?.dataset.value).toBe('monthly')
  expect(field('bill-form-type')?.dataset.value).toBe('bill')
}

describe("the Dashboard's Upcoming rows open the bill", () => {
  it('opens the bill in the editor when the row is clicked', async () => {
    await mountDashboard()
    expect(editor()).toBeNull()

    row('Sample Water Bill')!.click()

    await vi.waitFor(() => {
      expect(editor()).not.toBeNull()
    })
    expectWaterBillInEditor()
  })

  it("opens it from the row's name, a native button keyboard users reach and press", async () => {
    await mountDashboard()
    const name = row('Sample Water Bill')!.querySelector<HTMLButtonElement>(
      '[data-test-id="dashboard-upcoming-open"]'
    )
    expect(name?.tagName).toBe('BUTTON')
    expect(name?.type).toBe('button')
    expect(name?.textContent?.trim()).toBe('Sample Water Bill')
    name!.focus()
    expect(document.activeElement).toBe(name)

    // Enter and Space on a focused button are the browser's click; jsdom does not synthesise it.
    // The real key press is covered by tests/redesign/dashboard-upcoming-opens-bill.spec.ts.
    name!.click()

    await vi.waitFor(() => {
      expect(editor()).not.toBeNull()
    })
    expectWaterBillInEditor()
  })

  it('opens a subscription as a subscription', async () => {
    await mountDashboard()
    row('Sample Streaming')!.click()
    await vi.waitFor(() => {
      expect(editor()).not.toBeNull()
    })
    expect(editor()?.textContent).toContain('Edit subscription')
    expect(field('bill-form-type')?.dataset.value).toBe('subscription')
    expect(field('bill-form-amount')?.value).toBe('9.99')
  })

  it('saves a new amount and due date, closes, and the Upcoming row shows them', async () => {
    await mountDashboard()
    row('Sample Water Bill')!.click()
    await vi.waitFor(() => {
      expect(editor()).not.toBeNull()
    })

    const amount = field('bill-form-amount')!
    amount.value = '72.25'
    amount.dispatchEvent(new InputEvent('input', { bubbles: true }))
    const date = field('bill-form-date')!
    date.value = dayAhead(3)
    date.dispatchEvent(new InputEvent('input', { bubbles: true }))
    field('bill-form-submit')!.click()

    await vi.waitFor(
      () => {
        expect(editor()).toBeNull()
        expect(row('Sample Water Bill')?.textContent).toContain('72.25')
        expect(row('Sample Water Bill')?.textContent).toContain('Due in 3 days')
      },
      { timeout: 10_000 }
    )
    expect(row('Sample Water Bill')?.textContent).not.toContain('61.50')

    const saved =
      await client.apiGet<{ id: number; amount: number; due_date: string }[]>('/api/bills')
    const water = saved.find((b) => b.id === billId)
    expect(water?.amount).toBe(72.25)
    expect(water?.due_date).toBe(dayAhead(3))
  })

  it('leaves the rows plain on a View only profile: no editor, no Save', async () => {
    setProfiles([VIEW_ONLY, MEMBERS_OWN] as unknown as Profile[])
    setCurrentProfile(VIEW_ONLY as unknown as Profile)
    await mountDashboard()

    const water = row('Sample Water Bill')!
    water.click()
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))

    expect(editor()).toBeNull()
    expect(document.querySelector('[data-test-id="bill-form-submit"]')).toBeNull()
    // Nothing on the row says it opens: no button to reach, no tab stop.
    expect(water.querySelector('button')).toBeNull()
    expect(water.getAttribute('tabindex')).toBeNull()
  })

  it('leaves a row plain when the editor cannot take it: a type it does not know', async () => {
    const db = await getDB()
    await db.add('bills', {
      profile_id: 1,
      name: 'Sample Odd Row',
      amount: 12,
      due_date: dayAhead(2),
      day_of_month: null,
      frequency: 'monthly',
      category_id: null,
      account_id: null,
      notes: '',
      type: 'loan',
      autopay: 0,
      last_paid_date: null,
      next_due_date: null,
      recurring: 1,
      is_active: 1,
      created_at: '2026-01-01T00:00:00.000Z',
    } as never)
    await mountDashboard()
    await vi.waitFor(() => {
      expect(row('Sample Odd Row')).not.toBeNull()
    })

    const odd = row('Sample Odd Row')!
    expect(odd.querySelector('button')).toBeNull()
    odd.click()
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
    expect(editor()).toBeNull()
    // The bills it can take still open.
    expect(row('Sample Water Bill')!.querySelector('button')).not.toBeNull()
  })
})
