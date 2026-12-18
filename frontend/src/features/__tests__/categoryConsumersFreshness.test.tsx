/**
 * Every page that keeps its own category list must follow writes made anywhere else.
 *
 * #570 gave Transactions the fix and left these four behind, listed as known-stale: Goals, Bills
 * and Budgets each hold a private copy loaded once per profile change, and Tags folds categories
 * into a resource keyed on profile and date range. A category created on the Categories page — or
 * in any *other* page's inline create modal — did not reach them until a revisit or a reload.
 *
 * Each page also created categories from its own modal and then called its own loader by hand.
 * That second mechanism is now redundant: the write already bumps the counter through apiFetch, so
 * the manual call is removed and the page refreshes through the same seam as everyone else. The
 * count assertions below are what pin that — a leftover manual reload shows up as a third fetch.
 *
 * Runs the pages that ship: goalsRedesign/GoalsRedesign.tsx, billsRedesign/BillsRedesign.tsx,
 * budgetsRedesign/BudgetsRedesign.tsx, and Tags. The Budgets page that ships keeps no category
 * list of its own: its rows are the month's allocation plan, which answers one row per expense
 * category, so it is pinned by that plan's reads.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiPost } from '../../core/api'
import { setPage } from '../../core/appStore'
import {
  __resetDataVersionsForTest,
  invalidateAllEntities,
  invalidateEntity,
  invalidateForRequest,
} from '../../core/dataVersions'
import { pageAdds } from '../../core/pageAddsRegistry'
import { setPeriod } from '../../core/periodStore'

type Cat = { id: number; name: string; type: 'income' | 'expense'; color: string }

/** The server's category list. Mutable, so a create elsewhere is visible to the next fetch. */
let serverCategories: Cat[] = []

/** Every read of /api/categories, by whichever client surface the page happens to use. */
const categoryFetches = vi.fn()

/** Every read of Budgets' allocation plan — the table the page is named for. */
const planFetches = vi.fn()

/** One expense category's row in the month's plan, with nothing budgeted or spent. */
const planRow = (c: Cat) => ({
  category_id: c.id,
  category_name: c.name,
  category_color: c.color,
  amount: 0,
  allocated: 0,
  spent: 0,
  remaining: 0,
  percent_used: 0,
  status: 'ok',
  is_budgeted: false,
  can_allocate: true,
})

function getByPath(url: string): unknown {
  if (url.startsWith('/api/categories')) {
    categoryFetches()
    return serverCategories
  }
  if (url.startsWith('/api/budgets/zero-based?')) {
    planFetches()
    return { allocations: serverCategories.filter((c) => c.type === 'expense').map(planRow) }
  }
  return []
}

/**
 * Make the next mocked write behave like the real one: apiFetch bumps the counters for the URL
 * it wrote to. The module mock replaces the raw helpers wholesale, so without this a page's own
 * write would look, to the page, as if it had changed nothing.
 */
function nextWriteInvalidates(helper: typeof apiPost, method: string, body: unknown) {
  vi.mocked(helper).mockImplementationOnce(async (url: string) => {
    invalidateForRequest(url, method, true)
    return body as never
  })
}

vi.mock('../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  return {
    ...original,
    apiGet: vi.fn(async (url: string) => getByPath(url)),
    apiHouseholdGet: vi.fn(async (url: string) => getByPath(url)),
    apiPost: vi.fn(async () => ({ ok: true })),
    apiPut: vi.fn(async () => ({ ok: true })),
    apiDelete: vi.fn(async () => ({ ok: true })),
    showToast: vi.fn(),
    api: {
      getCategories: vi.fn(async () => {
        categoryFetches()
        return serverCategories
      }),
      getAccounts: vi.fn(async () => []),
      getTagsSummary: vi.fn(async () => []),
      getTagRules: vi.fn(async () => []),
    },
  }
})

let host: HTMLDivElement
let dispose: (() => void) | undefined

const flush = () => new Promise((r) => setTimeout(r, 0))
/** Solid settles a resource over more than one microtask turn; two flushes covers a refetch. */
const settle = async () => {
  await flush()
  await flush()
}

beforeEach(() => {
  __resetDataVersionsForTest()
  serverCategories = [{ id: 1, name: 'Groceries', type: 'expense', color: '#fff' }]
  categoryFetches.mockClear()
  planFetches.mockClear()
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
  setPeriod({ mode: 'range', year: 2026, preset: 'all' })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  host?.remove()
  vi.unstubAllGlobals()
})

/** Mount one page as the visible page — the loaders are all gated on visibility. */
async function mountPage(page: 'goals' | 'bills' | 'budgets' | 'tags', module: string) {
  setPage(page)
  const { default: Page } = await import(module)
  dispose = render(() => <Page />, host)
  await settle()
  return host
}

const PAGES = [
  { page: 'goals', module: '../goalsRedesign/GoalsRedesign' },
  { page: 'bills', module: '../billsRedesign/BillsRedesign' },
  { page: 'tags', module: '../Tags' },
] as const

describe.each(PAGES)('$page keeps its category list fresh', ({ page, module }) => {
  it('loads categories exactly once on mount', async () => {
    await mountPage(page, module)
    expect(categoryFetches).toHaveBeenCalledTimes(1)
  })

  it('refetches when a category is created elsewhere, without a browser reload', async () => {
    await mountPage(page, module)
    expect(categoryFetches).toHaveBeenCalledTimes(1)

    // What a create on any other surface does: the row lands on the server, and apiFetch raises
    // the counter for everyone holding a copy.
    serverCategories = [
      ...serverCategories,
      { id: 2, name: 'Utilities', type: 'expense', color: '#000' },
    ]
    invalidateEntity('categories')
    await settle()

    // Exactly two: the mount load and this one. A third would mean the page still calls its own
    // loader by hand as well as tracking the counter.
    expect(categoryFetches).toHaveBeenCalledTimes(2)
  })

  it('defers the refetch while hidden and flushes it once on the next show', async () => {
    await mountPage(page, module)
    expect(categoryFetches).toHaveBeenCalledTimes(1)

    setPage('dashboard')
    await flush()

    // Two writes land off screen. A mounted-but-hidden page refetching for each one is the
    // keep-alive fan-out that pageVisibility exists to prevent.
    invalidateEntity('categories')
    invalidateEntity('categories')
    await settle()
    expect(categoryFetches).toHaveBeenCalledTimes(1)

    setPage(page)
    await settle()
    expect(categoryFetches).toHaveBeenCalledTimes(2)
  })
})

describe('Bills creates a category from its own form', () => {
  it('does not reload by hand after its own create', async () => {
    const root = await mountPage('bills', '../billsRedesign/BillsRedesign')
    expect(categoryFetches).toHaveBeenCalledTimes(1)

    pageAdds('bills')
      .find((a) => a.testId === 'add-bill-btn')!
      .run()
    await settle()
    Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.trim() === '+ Add category')!
      .click()
    await settle()
    const label = Array.from(root.querySelectorAll('label')).find(
      (l) => l.textContent?.trim() === 'Category Name'
    )!
    const name = document.getElementById(label.htmlFor) as HTMLInputElement
    name.value = 'Utilities'
    name.dispatchEvent(new Event('input', { bubbles: true }))
    nextWriteInvalidates(apiPost, 'POST', { id: 2 })
    name.closest('form')!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
    await settle()
    await settle()

    expect(apiPost).toHaveBeenCalledWith(
      '/api/categories',
      expect.objectContaining({ name: 'Utilities' })
    )
    // Two: the mount and the write's own bump. A third is a leftover manual reload.
    expect(categoryFetches).toHaveBeenCalledTimes(2)
  })
})

describe('Budgets follows every write that moves its figures', () => {
  // The allocation plan is keyed on categories and totals spending, so a category write and a
  // transaction write both change it. It used to follow only the focus month and the profile:
  // a category created on the Categories page never became a row here until the month changed.
  it('loads the allocation plan exactly once on mount', async () => {
    await mountPage('budgets', '../budgetsRedesign/BudgetsRedesign')
    expect(planFetches).toHaveBeenCalledTimes(1)
  })

  it('shows a category created elsewhere without a reload', async () => {
    const root = await mountPage('budgets', '../budgetsRedesign/BudgetsRedesign')
    expect(root.textContent).toContain('Groceries')
    expect(root.textContent).not.toContain('Utilities')

    serverCategories = [
      ...serverCategories,
      { id: 2, name: 'Utilities', type: 'expense', color: '#000' },
    ]
    invalidateForRequest('/api/categories', 'POST', true)
    await settle()

    expect(root.textContent).toContain('Utilities')
  })

  it('refetches the allocation plan when a transaction is saved elsewhere', async () => {
    await mountPage('budgets', '../budgetsRedesign/BudgetsRedesign')
    expect(planFetches).toHaveBeenCalledTimes(1)

    invalidateForRequest('/api/transactions', 'POST', true)
    await settle()

    expect(planFetches).toHaveBeenCalledTimes(2)
  })

  it('refetches the allocation plan once for a category write, which bumps two counters', async () => {
    await mountPage('budgets', '../budgetsRedesign/BudgetsRedesign')
    expect(planFetches).toHaveBeenCalledTimes(1)

    // A category write bumps `categories` and, through the fan-out, `budgets`. If the two bumps
    // arrived as separate updates a page tracking both would load everything twice.
    invalidateForRequest('/api/categories', 'POST', true)
    await settle()

    expect(planFetches).toHaveBeenCalledTimes(2)
  })

  // Checked on 18 Dec 2026 after "Budgets follows only `budgets`, so a category renamed elsewhere
  // or a reconnect may not reach it": a category write in this tab or another bumps `budgets`
  // through the fan-out (ALSO_INVALIDATES, tabSync relays the full list), and a reconnect or a
  // resume bumps every counter. Pinned here rather than changed.
  it('shows a category renamed elsewhere, and reads once on a reconnect', async () => {
    const root = await mountPage('budgets', '../budgetsRedesign/BudgetsRedesign')
    expect(root.textContent).toContain('Groceries')

    serverCategories = serverCategories.map((c) =>
      c.name === 'Groceries' ? { ...c, name: 'Food shop' } : c
    )
    invalidateForRequest('/api/categories/1', 'PUT', true)
    await settle()
    expect(root.textContent).toContain('Food shop')
    expect(planFetches).toHaveBeenCalledTimes(2)

    // What the browser's online event does (core/dataRevalidation.ts revalidateNow).
    invalidateAllEntities()
    await settle()
    expect(planFetches).toHaveBeenCalledTimes(3)
  })

  it('defers the refetch while hidden and flushes it once on the next show', async () => {
    await mountPage('budgets', '../budgetsRedesign/BudgetsRedesign')
    expect(planFetches).toHaveBeenCalledTimes(1)

    setPage('dashboard')
    await flush()

    invalidateForRequest('/api/transactions', 'POST', true)
    invalidateForRequest('/api/categories', 'POST', true)
    await settle()
    expect(planFetches).toHaveBeenCalledTimes(1)

    setPage('budgets')
    await settle()
    expect(planFetches).toHaveBeenCalledTimes(2)
  })

  it('does not refetch by hand after its own bulk action', async () => {
    const root = await mountPage('budgets', '../budgetsRedesign/BudgetsRedesign')
    expect(planFetches).toHaveBeenCalledTimes(1)

    nextWriteInvalidates(apiPost, 'POST', { ok: true, count: 2 })
    const copyLastMonth = root.querySelector<HTMLButtonElement>(
      '[data-test-id="budgets-copy-last"]'
    )
    expect(copyLastMonth).not.toBeNull()
    copyLastMonth!.click()
    await settle()

    expect(apiPost).toHaveBeenCalledWith('/api/budgets/duplicate-last', expect.anything())
    // Two: the mount and the write's own bump. A third is a leftover manual refetch.
    expect(planFetches).toHaveBeenCalledTimes(2)
  })
})
