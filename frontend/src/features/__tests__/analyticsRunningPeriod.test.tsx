/**
 * A month still running counts its days up to today on Analytics, as on the Dashboard
 * (shared/periodComparison.ts), in every figure: the totals, spending by category and the
 * Transactions it opens. The totals already stopped at today; spending by category and its trace
 * read the whole month, so a row dated later this month was in the categories and not in the
 * totals beside them.
 *
 * The page that ships, against the real local-first router on fake-indexeddb, on 15 December 2026.
 * Every name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([
    import('../analyticsRedesign/AnalyticsRedesign'),
    import('../../core/storage/localApiRouter'),
  ])
}, 120_000)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 15, 12))
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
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
      created_at: '2026-12-01T09:00:00.000Z',
      ...values,
    } as never)
  await row(1, { description: 'Sample Market', amount: 40, amount_local: 40, date: '2026-12-05' })
  // Dated later this month: put in early, still ahead on the 15th.
  await row(2, { description: 'Sample Rent', amount: 500, amount_local: 500, date: '2026-12-28' })
  await row(3, { description: 'Sample Shop', amount: 25, amount_local: 25, date: '2026-11-10' })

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
  setPeriod({ mode: 'month', year: 2026, month: 11 })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const squash = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim()

describe('a month still running, on Analytics', () => {
  it('counts the days up to today in the totals and in spending by category alike', async () => {
    setPage('analytics')
    const { default: Analytics } = await import('../analyticsRedesign/AnalyticsRedesign')
    dispose = render(() => <Analytics />, host)
    await vi.waitFor(
      () => {
        expect(
          squash(host.querySelector('[data-test-id="analytics-monthly-expense"]')?.textContent)
        ).toContain('€40')
        expect(squash(host.textContent)).toContain('Sample Groceries')
      },
      { timeout: 10_000 }
    )
    // The ranking of where the money went: the 40 so far, not 540 with the rent still ahead.
    const page = squash(host.textContent)
    expect(page).not.toContain('€540')
    expect(page).not.toContain('€500')

    // The expenses trace opens Transactions on the days counted.
    host.querySelector<HTMLButtonElement>('[data-test-id="analytics-monthly-expense"]')!.click()
    await vi.waitFor(() => {
      expect(
        document.querySelector('[data-test-id="trace-drawer-open-transactions"]')
      ).not.toBeNull()
    })
    document
      .querySelector<HTMLButtonElement>('[data-test-id="trace-drawer-open-transactions"]')!
      .click()
    const hash = window.location.hash
    const params = new URLSearchParams(hash.slice(hash.indexOf('?') + 1))
    expect([params.get('from'), params.get('to')]).toEqual(['2026-12-01', '2026-12-15'])
  }, 60_000)

  it('counts the same days for every selected profile, and its drawer says to when', async () => {
    const db = await getDB()
    await db.add('profiles', {
      id: 2,
      name: 'Sample Partner',
      created_at: '2026-01-01T00:00:00.000Z',
    })
    await db.add('categories', {
      id: 2,
      profile_id: 2,
      name: 'Sample Fuel',
      type: 'expense',
      color: '#f0a860',
      icon: 'tag',
      parent_id: null,
    } as never)
    for (const [id, amount, date] of [
      [11, 10, '2026-12-03'],
      [12, 300, '2026-12-27'],
    ] as const) {
      await db.add('transactions', {
        id,
        profile_id: 2,
        type: 'expense',
        currency: 'EUR',
        exchange_rate: 1,
        category_id: 2,
        account_id: null,
        notes: '',
        description: 'Sample Fuel stop',
        amount,
        amount_local: amount,
        date,
        created_at: '2026-12-01T09:00:00.000Z',
      } as never)
    }
    localStorage.setItem('selectedProfileIds', JSON.stringify([1, 2]))
    setPage('analytics')
    const { default: Analytics } = await import('../analyticsRedesign/AnalyticsRedesign')
    dispose = render(() => <Analytics />, host)
    await vi.waitFor(
      () => {
        expect(
          squash(host.querySelector('[data-test-id="analytics-monthly-expense"]')?.textContent)
        ).toContain('€50')
        expect(squash(host.textContent)).toContain('Sample Fuel€10.00')
      },
      { timeout: 10_000 }
    )
    expect(squash(host.textContent)).toContain('Sample Groceries€40.00')
    host.querySelector<HTMLButtonElement>('[data-test-id="analytics-monthly-expense"]')!.click()
    await vi.waitFor(() => {
      expect(
        squash(document.querySelector('[data-test-id="trace-drawer-scope"]')?.textContent)
      ).toContain('Counted up to15 Dec 2026')
    })
    expect(document.querySelector('[data-test-id="trace-drawer-days"]')?.textContent).toBe(
      'December 2026'
    )
  }, 60_000)

  it('counts what is entered for a month not begun in the totals too, not in its categories alone', async () => {
    const db = await getDB()
    await db.add('transactions', {
      id: 21,
      profile_id: 1,
      type: 'expense',
      currency: 'EUR',
      exchange_rate: 1,
      category_id: 1,
      account_id: null,
      notes: '',
      description: 'Sample Rent',
      amount: 610,
      amount_local: 610,
      date: '2027-01-02',
      created_at: '2026-12-01T09:00:00.000Z',
    } as never)
    setPeriod({ mode: 'month', year: 2027, month: 0 })
    setPage('analytics')
    const { default: Analytics } = await import('../analyticsRedesign/AnalyticsRedesign')
    dispose = render(() => <Analytics />, host)
    await vi.waitFor(
      () => {
        expect(squash(host.textContent)).toContain('Sample Groceries€610.00')
        expect(
          squash(host.querySelector('[data-test-id="analytics-monthly-expense"]')?.textContent)
        ).toContain('€610')
      },
      { timeout: 10_000 }
    )
  }, 60_000)
})
