/**
 * The redesigned Budgets page when the month fails to load: it says so inline, under the period
 * bar, with a Retry button, instead of handing the whole page to the app's last-resort error
 * screen or showing an empty month. Retry reads the month again; once that works the figures show
 * and the banner goes. The forecast and the adherence history are extras: when only they fail,
 * the page stays quiet and shows what it has.
 *
 * Rendered the way the app renders a page: inside an error boundary.
 */
import { ErrorBoundary } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiGet, apiHouseholdGet } from '../../core/api'
import { ApiError } from '../../core/apiError'
import { setCurrentProfile, setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'

vi.mock('../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  return {
    ...original,
    apiGet: vi.fn(async () => null),
    apiHouseholdGet: vi.fn(async () => []),
    apiPost: vi.fn(async () => ({ ok: true })),
    apiPut: vi.fn(async () => ({ ok: true })),
    apiDelete: vi.fn(async () => ({ ok: true })),
    showToast: vi.fn(),
  }
})

/** An invented category with a limit and some spending. */
const GROCERIES = {
  budget_id: 11,
  category_id: 5,
  category_name: 'Groceries',
  category_color: '#336699',
  amount: 400,
  allocated: 400,
  spent: 150,
  remaining: 250,
  percent_used: 38,
  status: 'ok',
  is_fully_allocated: false,
  is_budgeted: true,
  can_allocate: true,
}

let host: HTMLDivElement
let dispose: (() => void) | undefined
/** Whether the month's allocations answer; false makes them fail with a server error. */
let allocationsWork: boolean
let forecastWorks: boolean

beforeEach(() => {
  __resetDataVersionsForTest()
  allocationsWork = true
  forecastWorks = true
  vi.mocked(apiGet).mockImplementation(((url: string) => {
    if (url.startsWith('/api/budgets/zero-based/summary')) {
      return Promise.resolve({ income: 3000 })
    }
    if (url.startsWith('/api/budgets/zero-based?')) {
      return allocationsWork
        ? Promise.resolve({ allocations: [GROCERIES] })
        : Promise.reject(new ApiError(503, "Token Circles isn't answering right now."))
    }
    if (url.startsWith('/api/budgets/forecast')) {
      return forecastWorks ? Promise.resolve(null) : Promise.reject(new ApiError(500, 'boom'))
    }
    return Promise.resolve(null)
  }) as never)
  vi.mocked(apiHouseholdGet).mockImplementation((() =>
    forecastWorks ? Promise.resolve([]) : Promise.reject(new ApiError(500, 'boom'))) as never)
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
  vi.spyOn(console, 'error').mockImplementation(() => {})
  setCurrentProfile({ id: 1, name: 'Me', is_owner: true } as never)
  // Months count from 0: April 2026.
  setPeriod({ mode: 'month', year: 2026, month: 3 })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  setCurrentProfile(null)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const banner = () => host.querySelector<HTMLElement>('[data-test-id="budgets-load-error"]')
const retry = () =>
  Array.from(banner()?.querySelectorAll('button') ?? []).find((b) => b.textContent === 'Retry')

async function renderPage() {
  setPage('budgets')
  const { default: BudgetsRedesign } = await import('../budgetsRedesign/BudgetsRedesign')
  dispose = render(
    () => (
      <ErrorBoundary fallback={<p data-test-id="page-error">Page error</p>}>
        <BudgetsRedesign />
      </ErrorBoundary>
    ),
    host
  )
}

describe('Budgets redesign, when the month fails to load', () => {
  it('says so inline with a Retry button, and never shows an empty month', async () => {
    allocationsWork = false
    await renderPage()
    await vi.waitFor(() => {
      expect(banner()).not.toBeNull()
    })
    expect(banner()!.getAttribute('role')).toBe('alert')
    expect(banner()!.textContent).toBe(
      "Couldn't load your budgets for April 2026. Try again in a moment.Retry"
    )
    expect(retry()).toBeDefined()
    expect(host.querySelector('[data-test-id="page-error"]')).toBeNull()
    expect(host.querySelector('[data-test-id="budgets-empty"]')).toBeNull()
    expect(host.querySelector('[data-test-id="budget-summary"]')).toBeNull()
    // The page itself stays: the period bar is still there to pick another month.
    expect(host.querySelector('[data-test-id="period-bar"]')).not.toBeNull()
  })

  it('shows the month and drops the banner once Retry works', async () => {
    allocationsWork = false
    await renderPage()
    await vi.waitFor(() => {
      expect(retry()).toBeDefined()
    })
    allocationsWork = true
    retry()!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="budget-summary"]')).not.toBeNull()
    })
    expect(banner()).toBeNull()
    expect(host.querySelector('[data-test-id="budgets-summary-allocated"]')!.textContent).toContain(
      '400'
    )
  })

  it('keeps the banner when Retry fails again', async () => {
    allocationsWork = false
    await renderPage()
    await vi.waitFor(() => {
      expect(retry()).toBeDefined()
    })
    const calls = vi.mocked(apiGet).mock.calls.length
    retry()!.click()
    await vi.waitFor(() => {
      expect(vi.mocked(apiGet).mock.calls.length).toBeGreaterThan(calls)
      expect(banner()).not.toBeNull()
    })
    expect(host.querySelector('[data-test-id="page-error"]')).toBeNull()
  })

  it('offers Retry on a profile shared as View only: reading again is not a change', async () => {
    setCurrentProfile({
      id: 2,
      name: 'Shared',
      is_owner: false,
      visibility: 'household_view',
    } as never)
    allocationsWork = false
    await renderPage()
    await vi.waitFor(() => {
      expect(retry()).toBeDefined()
    })
    expect(retry()!.disabled).toBe(false)
    allocationsWork = true
    retry()!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="budget-summary"]')).not.toBeNull()
    })
    expect(banner()).toBeNull()
  })

  it('stays quiet when only the forecast and the adherence history fail', async () => {
    forecastWorks = false
    await renderPage()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="budget-summary"]')).not.toBeNull()
    })
    expect(banner()).toBeNull()
    expect(host.querySelector('[data-test-id="page-error"]')).toBeNull()
  })
})
