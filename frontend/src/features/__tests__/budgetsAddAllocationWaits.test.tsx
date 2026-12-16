/**
 * "Add allocation", the Budgets chip of the add button, pressed before the month has loaded: it
 * waits for the load and then opens the dialog, and never says to add an expense category first
 * to a profile that has one. A load that fails drops it: the page says what went wrong in its own
 * banner (budgets-load-error), and the error boundary every page has in the app stays out of it.
 *
 * Runs the Budgets page that ships (budgetsRedesign/BudgetsRedesign.tsx).
 */
import { ErrorBoundary } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiGet, showToast } from '../../core/api'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { pageAdds } from '../../core/pageAddsRegistry'
import { setPeriod } from '../../core/periodStore'

vi.mock('../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  return {
    ...original,
    apiGet: vi.fn(async () => []),
    apiHouseholdGet: vi.fn(async () => []),
    apiPost: vi.fn(async () => ({ ok: true })),
    apiPut: vi.fn(async () => ({ ok: true })),
    apiDelete: vi.fn(async () => ({ ok: true })),
    showToast: vi.fn(),
    api: {
      getCategories: vi.fn(async () => []),
      getAccounts: vi.fn(async () => []),
    },
  }
})

const GROCERIES = {
  category_id: 5,
  category_name: 'Groceries',
  category_color: '#336699',
  amount: 0,
  allocated: 0,
  spent: 0,
  remaining: 0,
  percent_used: 0,
  status: 'ok',
  is_fully_allocated: false,
  is_budgeted: false,
  can_allocate: true,
}

const flush = () => new Promise((r) => setTimeout(r, 0))

let host: HTMLDivElement
let dispose: (() => void) | undefined
/** Settles the month's allocations, which the page asks for first. */
let answer: { resolve: (value: unknown) => void; reject: (reason: unknown) => void }

beforeEach(() => {
  __resetDataVersionsForTest()
  vi.mocked(showToast).mockClear()
  vi.mocked(apiGet).mockImplementation((url: string) => {
    if (url.startsWith('/api/budgets/zero-based?')) {
      return new Promise((resolve, reject) => {
        answer = { resolve, reject }
      }) as never
    }
    return Promise.resolve(url.includes('summary') ? {} : null) as never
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
  setPeriod({ mode: 'month', year: 2026, month: 3 })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  host?.remove()
  vi.unstubAllGlobals()
})

const dialog = () => document.querySelector('[data-test-id="budgets-allocate-modal"]')

async function pressBeforeTheMonthLoads() {
  setPage('budgets')
  const { default: Budgets } = await import('../budgetsRedesign/BudgetsRedesign')
  dispose = render(
    () => (
      <ErrorBoundary fallback={<p data-test-id="page-error">Page Error</p>}>
        <Budgets />
      </ErrorBoundary>
    ),
    host
  )
  await flush()
  const chip = pageAdds('budgets').find((add) => add.id === 'allocation')
  expect(chip).toBeDefined()
  chip!.run()
  await flush()
  // Still loading: nothing said, nothing open.
  expect(showToast).not.toHaveBeenCalled()
  expect(dialog()).toBeNull()
}

describe('Add allocation, pressed before the month has loaded', () => {
  it('waits for the month, then opens the dialog for a category without a budget', async () => {
    await pressBeforeTheMonthLoads()
    answer.resolve({ allocations: [GROCERIES] })
    await vi.waitFor(() => {
      expect(dialog()).not.toBeNull()
    })
    expect(showToast).not.toHaveBeenCalled()
  })

  it('says to add an expense category first only once the month shows there is none', async () => {
    await pressBeforeTheMonthLoads()
    answer.resolve({ allocations: [] })
    await vi.waitFor(() => {
      expect(showToast).toHaveBeenCalledWith(
        'Add an expense category first, then give it a budget here.',
        'info'
      )
    })
    expect(dialog()).toBeNull()
  })

  it('drops the press when the month fails to load, and never says a category is missing', async () => {
    await pressBeforeTheMonthLoads()
    answer.reject(new Error('offline'))
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="budgets-load-error"]')).not.toBeNull()
    })
    await flush()
    expect(host.querySelector('[data-test-id="page-error"]')).toBeNull()
    expect(showToast).not.toHaveBeenCalled()
    expect(dialog()).toBeNull()
  })
})
