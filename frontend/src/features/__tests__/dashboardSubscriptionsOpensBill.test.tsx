/**
 * The Dashboard's bills and subscriptions line (SubscriptionsView): a bill shown under the line
 * opens in the Bills page's editor, as an Upcoming row does since #825. Tapping a mark on the line
 * opened its list, and tapping an item in that list did nothing; the phone's list, which stands in
 * for the line under 769 px, did nothing either.
 *
 * Its marks are drawn in their brands' colours: only Google's and Microsoft's, whose colours are
 * written into their paths, used to show any.
 *
 * Run against the real local-first router on fake-indexeddb, so a save is the same PUT the Bills
 * page sends and the line refreshes through the bills version. Every name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { billForm } from '../../../../shared/contract/scenarios/bills'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import { localToday } from '../../utils/period'
import { matchBrand } from '../subscriptionBrands'
import type * as ApiModule from '../../core/api'
import type { Profile } from '../../types/models'

const OWN = { id: 1, name: 'Robin Sample', created_at: '2026-01-01T00:00:00.000Z' }
const VIEW_ONLY = { ...OWN, visibility: 'household_view', is_owner: 0, household_id: 9 }
const MEMBERS_OWN = { id: 2, name: 'Sam Sample', created_at: OWN.created_at, is_owner: 1 }

let client: typeof ApiModule
let host: HTMLDivElement
let dispose: (() => void) | undefined
let waterId = 0

function dayAhead(days: number): string {
  const [y, m, d] = localToday().split('-').map(Number)
  const date = new Date(y!, m! - 1, d! + days)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`
}

beforeAll(async () => {
  client = await import('../../core/api')
  await import('../../core/storage/localApiRouter')
  await import('../dashboardRedesign/SubscriptionsView')
}, 120_000)

beforeEach(async () => {
  __resetDataVersionsForTest()
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  localStorage.setItem('localCurrency', 'EUR')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', OWN)
  await db.put('settings', { key: 'currency', value: 'EUR' })
  setProfiles([OWN as unknown as Profile])
  setCurrentProfile(OWN as unknown as Profile)
  waterId = (
    await client.apiPost<{ id: number }>(
      '/api/bills',
      billForm({ name: 'Sample Water Bill', amount: 61.5, dueDate: dayAhead(5) })
    )
  ).id
  await client.apiPost(
    '/api/bills',
    billForm({
      name: 'YouTube Premium',
      amount: 13.99,
      dueDate: dayAhead(9),
      type: 'subscription',
    })
  )
  // A recurring rule is not a bill: the editor cannot take it.
  await db.add('recurring', {
    profile_id: 1,
    description: 'Sample Allotment Rent',
    amount: 8,
    type: 'expense',
    frequency: 'monthly',
    start_date: dayAhead(12),
    next_date: dayAhead(12),
    category_id: null,
    account_id: null,
    is_active: 1,
  } as never)
  for (const toast of toasts()) removeToast(toast.id)
  Element.prototype.scrollIntoView = () => {}
  setPage('dashboard')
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
})

const editor = () => document.querySelector<HTMLElement>('[data-test-id="bill-modal"]')
const field = (id: string) =>
  editor()?.querySelector<HTMLInputElement>(`[data-test-id="${id}"]`) ?? null

/** The phone list's row for `name`. */
function phoneRow(name: string): HTMLElement | null {
  return (
    [...host.querySelectorAll<HTMLElement>('[data-test-id="subs-timeline-phone"] *')]
      .find((el) => el.children.length === 0 && el.textContent?.trim() === name)
      ?.closest<HTMLElement>('[data-test-id^="subs-phone-item-"]') ?? null
  )
}

async function mountLine(): Promise<void> {
  const { default: SubscriptionsView } = await import('../dashboardRedesign/SubscriptionsView')
  dispose = render(() => <SubscriptionsView />, host)
  await vi.waitFor(
    () => {
      expect(host.querySelector(`[data-test-id="subs-day-${dayAhead(5)}"]`)).not.toBeNull()
      expect(phoneRow('Sample Allotment Rent')).not.toBeNull()
    },
    { timeout: 10_000 }
  )
}

/**
 * Tap the line's mark for `date` and answer the list it opens below the line: a stack's, or a
 * single charge's where its bill cannot open in the editor (View only, a recurring rule).
 */
async function openDay(date: string): Promise<HTMLElement> {
  host.querySelector<HTMLButtonElement>(`[data-test-id="subs-day-${date}"]`)!.click()
  await vi.waitFor(() => {
    expect(host.querySelector('[data-test-id="subs-cluster-detail"]')).not.toBeNull()
  })
  return host.querySelector<HTMLElement>('[data-test-id="subs-cluster-detail"]')!
}

describe("the Dashboard's subscriptions line opens the bill", () => {
  it("opens a day's single bill in the editor in one tap on its node", async () => {
    await mountLine()
    const node = host.querySelector<HTMLButtonElement>(`[data-test-id="subs-day-${dayAhead(5)}"]`)!
    expect(node.getAttribute('aria-haspopup')).toBe('dialog')
    expect(node.hasAttribute('aria-expanded')).toBe(false)
    expect(editor()).toBeNull()

    node.click()

    await vi.waitFor(() => {
      expect(editor()).not.toBeNull()
    })
    expect(editor()?.textContent).toContain('Edit bill')
    expect(field('bill-form-name')?.value).toBe('Sample Water Bill')
    expect(field('bill-form-amount')?.value).toBe('61.50')
    expect(field('bill-form-date')?.dataset.value).toBe(dayAhead(5))
    // One tap opens the editor: no day list in between.
    expect(host.querySelector('[data-test-id="subs-cluster-detail"]')).toBeNull()
  })

  it("opens from the phone's list, and a subscription as a subscription", async () => {
    await mountLine()
    phoneRow('YouTube Premium')!
      .querySelector<HTMLButtonElement>('[data-test-id="subs-item-open"]')!
      .click()
    await vi.waitFor(() => {
      expect(editor()).not.toBeNull()
    })
    expect(editor()?.textContent).toContain('Edit subscription')
    expect(field('bill-form-amount')?.value).toBe('13.99')
  })

  it('saves, closes, and the line shows the new amount', async () => {
    await mountLine()
    phoneRow('Sample Water Bill')!.click()
    await vi.waitFor(() => {
      expect(editor()).not.toBeNull()
    })
    const amount = field('bill-form-amount')!
    amount.value = '72.25'
    amount.dispatchEvent(new InputEvent('input', { bubbles: true }))
    field('bill-form-submit')!.click()

    await vi.waitFor(
      () => {
        expect(editor()).toBeNull()
        expect(phoneRow('Sample Water Bill')?.textContent).toContain('72.25')
      },
      { timeout: 10_000 }
    )
    const saved = await client.apiGet<{ id: number; amount: number }[]>('/api/bills')
    expect(saved.find((b) => b.id === waterId)?.amount).toBe(72.25)
  })

  it('leaves a recurring rule plain: it is not a bill', async () => {
    await mountLine()
    const rule = phoneRow('Sample Allotment Rent')!
    expect(rule.querySelector('button')).toBeNull()
    rule.click()
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
    expect(editor()).toBeNull()
  })

  it('leaves every row plain on a View only profile', async () => {
    setProfiles([VIEW_ONLY, MEMBERS_OWN] as unknown as Profile[])
    setCurrentProfile(VIEW_ONLY as unknown as Profile)
    await mountLine()
    const water = phoneRow('Sample Water Bill')!
    expect(water.querySelector('button')).toBeNull()
    water.click()
    const detail = await openDay(dayAhead(5))
    expect(detail.querySelector('[data-test-id="subs-item-open"]')).toBeNull()
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
    expect(editor()).toBeNull()
  })
})

describe('the Recurring items table opens the bill', () => {
  /** The table's row for `name`. */
  const tableRow = (name: string) =>
    [...host.querySelectorAll<HTMLElement>('[data-test-id="subs-table-row"]')].find(
      (row) => row.querySelector('td')?.textContent?.trim() === name
    ) ?? null

  it('opens from the row, or from its name, a native button for Enter and Space', async () => {
    await mountLine()
    const row = tableRow('Sample Water Bill')!
    const name = row.querySelector<HTMLButtonElement>('[data-test-id="subs-table-open"]')
    expect(name?.tagName).toBe('BUTTON')
    expect(name?.type).toBe('button')
    expect(name?.getAttribute('aria-haspopup')).toBe('dialog')

    row.querySelectorAll('td')[3]!.click()
    await vi.waitFor(() => {
      expect(editor()).not.toBeNull()
    })
    expect(field('bill-form-name')?.value).toBe('Sample Water Bill')
    editor()!.querySelector<HTMLButtonElement>('[aria-label="Close bill dialog"]')!.click()
    await vi.waitFor(() => {
      expect(editor()).toBeNull()
    })

    tableRow('YouTube Premium')!
      .querySelector<HTMLButtonElement>('[data-test-id="subs-table-open"]')!
      .click()
    await vi.waitFor(() => {
      expect(editor()).not.toBeNull()
    })
    expect(editor()?.textContent).toContain('Edit subscription')
  })

  it('leaves a recurring rule plain, and every row on a View only profile', async () => {
    await mountLine()
    const rule = tableRow('Sample Allotment Rent')!
    expect(rule.querySelector('button')).toBeNull()
    rule.click()
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
    expect(editor()).toBeNull()
    dispose?.()

    setProfiles([VIEW_ONLY, MEMBERS_OWN] as unknown as Profile[])
    setCurrentProfile(VIEW_ONLY as unknown as Profile)
    await mountLine()
    const water = tableRow('Sample Water Bill')!
    expect(water.querySelector('button')).toBeNull()
    water.click()
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
    expect(editor()).toBeNull()
  })

  it('gives an opening row 44 px and hover, focus and press states', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const css = readFileSync(
      join(import.meta.dirname, '..', 'dashboardRedesign', 'SubscriptionsView.module.css'),
      'utf8'
    )
    expect(css).toMatch(/\.tableRowOpens td \{[^}]*height: 44px/)
    expect(css).toMatch(/\.tableRowOpens:hover td,\s*\.tableRowOpens:focus-within td \{/)
    expect(css).toMatch(/\.tableRowOpens:active td \{/)
  })
})

describe("the line's brand marks", () => {
  it("draw in the brand's colour for each theme, on the line and in its lists", async () => {
    await mountLine()
    const youtube = matchBrand('YouTube Premium')
    const marks = [
      host.querySelector(`[data-test-id="subs-day-${dayAhead(9)}"] [data-brand-glyph]`),
      phoneRow('YouTube Premium')?.querySelector('[data-brand-glyph]'),
    ]
    for (const mark of marks) {
      const style = (mark as HTMLElement | null)?.style
      expect(style?.getPropertyValue('--brand-light')).toBe(youtube.lightColor)
      expect(style?.getPropertyValue('--brand-dark')).toBe(youtube.darkColor)
    }
  })
})

describe("the Spending orbit's bill dots open the bill", () => {
  /** The Spending view for the month the Water bill falls due in, with the bills as Upcoming. */
  async function mountOrbit(): Promise<void> {
    const { default: SpendingView } = await import('../dashboardRedesign/SpendingView')
    const bills = await client.apiGet<never[]>('/api/bills')
    const due = dayAhead(5)
    const [year, month] = due.split('-').map(Number) as [number, number]
    dispose = render(
      () => (
        <SpendingView
          period={{ mode: 'month', year, month }}
          periodLabel="This month"
          year={year}
          month={month}
          includeExcluded={false}
          tagId={null}
          metrics={{
            totalIncome: 0,
            totalExpenses: 0,
            balance: 0,
            incomeByCategory: [],
            expenseByCategory: [],
            recentTransactions: [],
            upcomingBills: bills,
          }}
          yearHeatmapDays={[]}
          loadingMetrics={false}
          onCategoryTrace={() => undefined}
          onDayTrace={() => undefined}
        />
      ),
      host
    )
    await vi.waitFor(() => {
      expect(dot()).not.toBeNull()
    })
  }
  const dot = () => host.querySelector<SVGGElement>(`[data-test-id="budget-orbit-bill-${waterId}"]`)

  it('opens the bill on a click, and on Enter or Space', async () => {
    await mountOrbit()
    dot()!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await vi.waitFor(() => {
      expect(editor()).not.toBeNull()
    })
    expect(field('bill-form-name')?.value).toBe('Sample Water Bill')
    editor()!.querySelector<HTMLButtonElement>('[aria-label="Close bill dialog"]')!.click()
    await vi.waitFor(() => {
      expect(editor()).toBeNull()
    })

    for (const key of ['Enter', ' ']) {
      dot()!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      await vi.waitFor(() => {
        expect(editor()).not.toBeNull()
      })
      editor()!.querySelector<HTMLButtonElement>('[aria-label="Close bill dialog"]')!.click()
      await vi.waitFor(() => {
        expect(editor()).toBeNull()
      })
    }
  })

  it('opens nothing on a View only profile', async () => {
    setProfiles([VIEW_ONLY, MEMBERS_OWN] as unknown as Profile[])
    setCurrentProfile(VIEW_ONLY as unknown as Profile)
    await mountOrbit()
    dot()!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    dot()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
    expect(editor()).toBeNull()
    expect(dot()!.getAttribute('aria-haspopup')).toBeNull()
  })
})
