/**
 * A day on the spending heatmap opens the transactions of that day.
 *
 * The drill-down read the list from `transactions` or `rows` of the answer. That is the Worker's
 * envelope; local-first answers /api/transactions with a bare array, so every day said there were
 * no expense transactions, however much was spent on it.
 *
 * This runs the page that ships (features/analyticsRedesign/AnalyticsRedesign.tsx), whose day opens
 * a dialog, against the real local-first router on fake-indexeddb. Every name and amount is
 * invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'

// Last year: every day of it is in the past, so its heatmap cells can be clicked.
const YEAR = new Date().getFullYear() - 1
const DAY = `${YEAR}-03-10`

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  // Heavy imports, paid once here rather than inside the test's own waits.
  await Promise.all([
    import('../analyticsRedesign/AnalyticsRedesign'),
    import('../../core/storage/localApiRouter'),
  ])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Sample Self', created_at: '2026-01-01T00:00:00.000Z' })
  await db.add('categories', {
    id: 1,
    profile_id: 1,
    name: 'Sample Groceries',
    type: 'expense',
    color: '#59d2a2',
    icon: 'tag',
    parent_id: null,
  } as never)
  const row = (id: number, values: Record<string, unknown>) =>
    db.add('transactions', {
      id,
      profile_id: 1,
      type: 'expense',
      currency: 'EUR',
      exchange_rate: 1,
      category_id: 1,
      account_id: null,
      notes: '',
      created_at: `${YEAR}-01-01T09:00:00.000Z`,
      ...values,
    } as never)
  await row(1, { description: 'Sample Market', amount: 12.5, amount_local: 12.5, date: DAY })
  await row(2, { description: 'Sample Bakery', amount: 4, amount_local: 4, date: DAY })
  await row(3, {
    description: 'Sample Hardware',
    amount: 30,
    amount_local: 30,
    date: `${YEAR}-03-11`,
  })
  await row(4, {
    description: 'Sample Refund',
    amount: 9,
    amount_local: 9,
    date: DAY,
    type: 'income',
  })
  // The other profile's spending that day.
  await db.add('profiles', {
    id: 2,
    name: 'Sample Partner',
    created_at: '2026-01-01T00:00:00.000Z',
  })
  await row(5, {
    profile_id: 2,
    category_id: null,
    description: 'Sample Partner Market',
    amount: 100,
    amount_local: 100,
    date: DAY,
  })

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
  setPeriod({ mode: 'year', year: YEAR, preset: 'all' })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
})

const dialog = () => host.querySelector<HTMLElement>('[data-test-id="analytics-day-modal"]')

/** Opens Analytics and clicks 10 March on the Overview heatmap. Returns the cell. */
async function clickTheTenthOfMarch(): Promise<HTMLButtonElement> {
  setPage('analytics')
  const { default: Analytics } = await import('../analyticsRedesign/AnalyticsRedesign')
  dispose = render(() => <Analytics />, host)

  const cell = await vi.waitFor(
    () => {
      const found = host.querySelector<HTMLButtonElement>(
        `[data-widget-boundary="analytics-heatmap"] [data-date="${DAY}"]`
      )
      expect(found, 'no cell for 10 March').not.toBeNull()
      // The grid draws before the heatmap's read lands, and draws its cells again once it has.
      expect(found!.getAttribute('aria-label'), 'the heatmap has not loaded').not.toMatch(
        /\b0\.00$/
      )
      return found!
    },
    { timeout: 10_000 }
  )
  cell.focus()
  cell.click()
  await vi.waitFor(() => {
    expect(dialog(), 'the day opened no dialog').not.toBeNull()
  })
  return cell
}

describe('the spending heatmap in local-first', () => {
  it('lists the expenses of the day that was clicked', async () => {
    await clickTheTenthOfMarch()

    await vi.waitFor(() => {
      expect(dialog()!.textContent).toContain('Sample Market')
    })
    expect(dialog()!.textContent).toContain('Sample Bakery')
    expect(dialog()!.textContent).not.toContain('No expense entries recorded')
    // Only that day, only its expenses, and only this profile's.
    expect(dialog()!.textContent).not.toContain('Sample Hardware')
    expect(dialog()!.textContent).not.toContain('Sample Refund')
    expect(dialog()!.textContent).not.toContain('Sample Partner Market')
  })

  // The heatmap sums the profiles selected in the household; the day's list reads the same ones.
  it('lists both profiles of the household when both are selected', async () => {
    localStorage.setItem('selectedProfileIds', JSON.stringify([1, 2]))
    await clickTheTenthOfMarch()

    await vi.waitFor(() => {
      expect(dialog()!.textContent).toContain('Sample Partner Market')
    })
    expect(dialog()!.textContent).toContain('Sample Market')
    expect(dialog()!.textContent).toContain('Sample Bakery')
  })

  it("lists the other profile's alone when it is the one in use", async () => {
    localStorage.setItem('currentProfileId', '2')
    localStorage.setItem('selectedProfileIds', JSON.stringify([2]))
    await clickTheTenthOfMarch()

    await vi.waitFor(() => {
      expect(dialog()!.textContent).toContain('Sample Partner Market')
    })
    expect(dialog()!.textContent).not.toContain('Sample Market')
    expect(dialog()!.textContent).not.toContain('Sample Bakery')
  })

  it('says so for a day with no spending, instead of listing another day', async () => {
    setPage('analytics')
    const { default: Analytics } = await import('../analyticsRedesign/AnalyticsRedesign')
    dispose = render(() => <Analytics />, host)
    const empty = await vi.waitFor(
      () => {
        const found = host.querySelector<HTMLButtonElement>(
          `[data-widget-boundary="analytics-heatmap"] [data-date="${YEAR}-03-12"]`
        )
        expect(found, 'no cell for 12 March').not.toBeNull()
        return found!
      },
      { timeout: 10_000 }
    )
    empty.click()
    await vi.waitFor(() => {
      expect(dialog()?.textContent).toContain('No expense entries recorded')
    })
    expect(dialog()!.textContent).not.toContain('Sample Hardware')
    expect(dialog()!.textContent).not.toContain('Sample Market')
  })

  it('shuts on Escape and gives focus back to the day', async () => {
    const cell = await clickTheTenthOfMarch()
    await vi.waitFor(() => {
      expect(dialog()!.textContent).toContain('Sample Market')
    })
    expect(dialog()!.contains(document.activeElement)).toBe(true)

    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    )
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })
    expect(document.activeElement).toBe(cell)
  })
})
