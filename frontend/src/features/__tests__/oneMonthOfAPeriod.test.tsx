/**
 * What shows one month of a longer period shows the month that is today, or the period's last month
 * when it is over. The bill calendar, Categories' limits, Search's budgets and the month of a PDF
 * report took the month the period starts in, so on Year to date they were on January, and bills and
 * limits looked gone. Budgets already chose this way (monthIn, utils/period.ts).
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { fromPill, monthPeriod, yearPeriod } from '../../utils/period'
import type { JSX } from 'solid-js'
import type * as ApiModule from '../../core/api'
import type { PageName } from '../../types/models'
import type { Period } from '../../utils/period'

const NOW = new Date(2026, 9, 21, 12) // 21 Oct 2026

/** Every read, as the URL that was asked for. */
let reads: string[] = []

const answer = (url: string): unknown => {
  reads.push(url)
  if (url.startsWith('/api/bills/calendar')) {
    return { year: 2026, month: 10, monthLabel: '', firstDow: 0, days: {}, summary: {} }
  }
  if (url.startsWith('/api/budgets/zero-based')) return { allocations: [] }
  return []
}

vi.mock('../../core/api', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiModule>()),
  apiGet: vi.fn(async (url: string) => answer(url)),
  apiHouseholdGet: vi.fn(async (url: string) => answer(url)),
  api: new Proxy({}, { get: () => async () => [] }),
}))
vi.mock('../../core/apiFetch', () => ({
  apiFetch: vi.fn(async () => new Response(JSON.stringify({ years: [2026, 2025] }))),
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../billsRedesign/RecurringCalendar')
  await import('../categoriesRedesign/CategoriesRedesign')
  await import('../dashboardRedesign/SearchPanel')
  await import('../settings/Reports')
}, 120_000)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  __resetDataVersionsForTest()
  localStorage.clear()
  reads = []
  Element.prototype.scrollIntoView = () => {}
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.useRealTimers()
})

async function draw(page: PageName, view: () => JSX.Element) {
  setPage(page)
  dispose = render(view, host)
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0))
}

/** The month each place shows, as YYYY-MM: from the read it makes, or from the picker. */
const PLACES: Record<string, () => Promise<string | undefined>> = {
  'the bill calendar': async () => {
    const { default: Calendar } = await import('../billsRedesign/RecurringCalendar')
    await draw('bills', () => (
      <Calendar
        bills={[]}
        soonestItemId={null}
        markingPaid={() => new Set()}
        onMarkPaid={async () => {}}
        onOpenItem={() => {}}
        monthlyPaceTotal={0}
      />
    ))
    const asked = new URLSearchParams(
      reads.find((url) => url.startsWith('/api/bills/calendar'))?.split('?')[1]
    )
    return `${asked.get('year')}-${asked.get('month')?.padStart(2, '0')}`
  },
  "Categories' limits": async () => {
    const { default: Categories } = await import('../categoriesRedesign/CategoriesRedesign')
    await draw('categories', () => <Categories />)
    return reads.find((url) => url.startsWith('/api/budgets/zero-based'))?.split('month=')[1]
  },
  "Search's budgets": async () => {
    const { default: Search } = await import('../dashboardRedesign/SearchPanel')
    await draw('dashboard', () => (
      <Search focus="overview" onClose={() => {}} onSelectFocus={() => {}} />
    ))
    return reads.find((url) => url.startsWith('/api/budgets/zero-based'))?.split('month=')[1]
  },
  'the month of a PDF report': async () => {
    const { Reports } = await import('../settings/Reports')
    await draw('settings', () => <Reports />)
    const [, year, month] = [...host.querySelectorAll('select')].map((el) => el.value)
    return `${year}-${month?.padStart(2, '0')}`
  },
}

const lastQuarter: Period = {
  mode: 'range',
  year: 2025,
  from: '2025-07-05',
  to: '2025-11-20',
  preset: 'custom',
}

describe.each(Object.keys(PLACES))('%s', (place) => {
  it.each([
    ['this month on Year to date', fromPill('ytd', NOW), '2026-10'],
    ['this month on the last 90 days', fromPill('last90', NOW), '2026-10'],
    ['the last month of a past year', yearPeriod(2025), '2025-12'],
    ['the last month of dates that are over', lastQuarter, '2025-11'],
    ['a single month itself', monthPeriod(2026, 2), '2026-03'],
  ] as const)('shows %s', async (_what, period, month) => {
    setPeriod(period)
    expect(await PLACES[place]!()).toBe(month)
  })
})
