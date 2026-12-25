/**
 * Every page that keeps a copy of server data follows writes made anywhere else in the app, and
 * refreshes when the app comes back from the background.
 *
 * Each page is the one the app ships, taken from the router's own map (router.tsx), so the test
 * follows whatever the app loads for that page: the redesigned pages, plus Loans and Housing,
 * which were never redesigned.
 *
 * A page that only tracked the profile never saw a write made on another page until a reload or
 * a profile switch, and resume revalidation (#573), which rides the same entity counters
 * (core/dataVersions.ts), refreshed none of them. Each case below writes one entity the page shows
 * and expects exactly one refetch.
 *
 * Each page also leaves the reload after its own writes to the counter: the write already bumps it
 * through apiFetch, so a manual reload makes the count two where it should be one. Each write is
 * also made with its bump withheld, when it must reload nothing at all: that is what fails if the
 * page reloads by hand, even where the hand-made reload is the only one.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asked, choicesOf, give, valueOf } from '../../components/lineForm/testing'
import { apiDelete, apiGet, apiPost, apiPut } from '../../core/api'
import { setPage } from '../../core/appStore'
import {
  __resetDataVersionsForTest,
  invalidateAllEntities,
  invalidateEntity,
  invalidateForRequest,
} from '../../core/dataVersions'
import { pageAdds } from '../../core/pageAddsRegistry'
import { setPeriod } from '../../core/periodStore'
import { pages } from '../../router'
import type { PageComponent, PageName } from '../../types/models'

/** The page the app ships for `name`, as the router loads it. */
const shipped = (name: PageName) =>
  pages[name] as PageComponent & { preload: () => Promise<unknown> }

/**
 * Every read, in order, as the URL the page asked for. A read through the typed client (`api`) is
 * recorded as `api.<method>`.
 */
let reads: string[] = []

/** How many times the page read one endpoint, whatever its query string. */
const readsOf = (path: string) => reads.filter((url) => url.split('?')[0] === path).length

/** Just enough of each endpoint for its page to render one row it can act on. */
function respond(url: string): unknown {
  reads.push(url)
  switch (url.split('?')[0]) {
    case '/api/accounts':
      return [
        {
          id: 1,
          name: 'Sample Checking',
          type: 'giro',
          bank_name: '',
          balance: 100,
          starting_balance: 100,
          currency: 'EUR',
          profile_id: 1,
        },
      ]
    case '/api/profiles':
      return [{ id: 1, name: 'Me' }]
    case '/api/categories':
      return [
        { id: 1, name: 'Groceries', type: 'expense', color: '#ef4444', icon: null, profile_id: 1 },
      ]
    case '/api/budgets/zero-based':
      // One expense category with no limit yet, so Budgets lists a row whose limit can be set.
      return {
        allocations: [
          {
            category_id: 1,
            profile_id: 1,
            category_name: 'Groceries',
            category_color: '#ef4444',
            amount: 0,
            spent: 0,
            can_allocate: true,
          },
        ],
      }
    case '/api/loans':
      return [
        {
          id: 1,
          name: 'Sample car loan',
          principal: 1000,
          interest_rate: 5,
          term_months: 12,
          start_date: '2026-01-01',
          profile_id: 1,
        },
      ]
    case '/api/portfolio/holdings':
      // With its profile, as both runtimes answer a holding: a buy merges only into the open
      // profile's.
      return [
        {
          id: 1,
          ticker: 'ACME',
          shares: 2,
          purchase_price: 10,
          purchase_date: '2026-01-01',
          profile_id: 1,
        },
      ]
    case '/api/portfolio/summary':
      return {
        totalValue: 20,
        totalCostBasis: 20,
        totalGain: 0,
        totalGainPercent: 0,
        holdings: [],
        allocation: [{ ticker: 'ACME', value: 20, shares: 2, percentage: 100 }],
      }
    case '/api/housing':
      return { housings: [{ id: 1, type: 'rent', property_name: 'Flat', monthly_amount: 500 }] }
    case '/api/retirement-goals':
      return {
        settings: {},
        goals: [{ id: 1, name: 'Retire early', target_amount: 1000, current_amount: 100 }],
      }
    case '/api/retirement/settings':
      return { settings: {}, filled: [], missing: [] }
    case '/api/calculator/emergency-fund':
      return { avgMonthlyExpenses: 100, totalEmergencyFund: 300, monthsWithData: 3, coverage: [] }
    case '/api/calculator/car-costs':
      return { cars: [] }
    case '/api/calculator/car-costs/entries':
      return { months: [], groups: [], categories: [], bills: [], loans: [] }
    case '/api/savings-goals':
      return [
        {
          id: 1,
          name: 'Holiday',
          target_amount: 1000,
          current_amount: 100,
          deadline: '2027-01-01',
          category_id: null,
          profile_id: 1,
        },
      ]
    case '/api/bills':
      return [
        {
          id: 1,
          name: 'Rent',
          amount: 500,
          due_date: '2026-10-01',
          frequency: 'monthly',
          category: '',
          autopay: false,
          paid: false,
          type: 'bill',
          is_active: 1,
          profile_id: 1,
        },
        {
          id: 2,
          name: 'Gym',
          amount: 30,
          due_date: '2026-10-05',
          frequency: 'monthly',
          category: '',
          autopay: false,
          paid: false,
          type: 'subscription',
          is_active: 1,
          profile_id: 1,
        },
      ]
    // Mark paid's sheet: no charge near Rent's date, in a profile that imports.
    case '/api/bills/1/payments':
      return {
        occurrence: '2026-10-01',
        window: { from: '2026-09-21', to: '2026-10-11' },
        imports: true,
        charges: [],
        payments: [],
      }
    case '/api/bills/calendar':
      return {
        year: 2026,
        month: 9,
        monthLabel: 'September 2026',
        firstDow: 2,
        days: {
          '15': [
            {
              id: 1,
              name: 'Rent',
              amount: 500,
              frequency: 'monthly',
              date: '2026-09-15',
              paid: false,
              type: 'bill',
              is_overdue: false,
            },
          ],
        },
        summary: { totalAmount: 500, paidAmount: 0, billCount: 1 },
      }
    default:
      return []
  }
}

/**
 * Make the next mocked write behave like the real one: apiFetch bumps the counters for the URL it
 * wrote to. The module mock replaces the raw helpers wholesale, so without this a page's own write
 * would look, to the page, as if it had changed nothing.
 */
function nextWriteInvalidates(
  helper: typeof apiDelete | typeof apiPost | typeof apiPut,
  method: string
) {
  vi.mocked(helper).mockImplementationOnce(async (url: string) => {
    invalidateForRequest(url, method, true)
    return { ok: true } as never
  })
}

vi.mock('../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  return {
    ...original,
    apiGet: vi.fn(async (url: string) => respond(url)),
    apiHouseholdGet: vi.fn(async (url: string) => respond(url)),
    apiPost: vi.fn(async () => ({ ok: true })),
    apiPut: vi.fn(async () => ({ ok: true })),
    apiDelete: vi.fn(async () => ({ ok: true })),
    showToast: vi.fn(),
    toast: vi.fn(),
    // Counterparties reads through the typed client. Each call is recorded as a read and answers
    // an empty list instead of reaching the network.
    api: new Proxy(
      {},
      {
        get: (_target, method) => async () => {
          reads.push(`api.${String(method)}`)
          return []
        },
      }
    ),
  }
})

// Deletes ask first through the shared modal. Answer yes, so the click runs the write.
vi.mock('../../core/confirmStore', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  return {
    ...original,
    showConfirm: vi.fn(async () => true),
  }
})

let host: HTMLDivElement
let dispose: (() => void) | undefined

const flush = () => new Promise((r) => setTimeout(r, 0))
/** Solid settles a resource over more than one microtask turn; three flushes covers a refetch. */
const settle = async () => {
  await flush()
  await flush()
  await flush()
}

// Loading a page module is the slow part of a mount. Done once up front, so a loaded machine
// cannot push a page's first test past its timeout: a mount that outlives its test keeps
// counting reads into the next one.
beforeAll(async () => {
  for (const page of new Set([...PAGES, ...OWN_WRITES].map((c) => c.page))) {
    await shipped(page).preload()
  }
}, 120_000)

beforeEach(() => {
  __resetDataVersionsForTest()
  reads = []
  // Reset, not clear: a one-off bumping implementation a failed test never used must not leak
  // into the next test's write.
  vi.mocked(apiPost).mockReset()
  vi.mocked(apiPut).mockReset()
  vi.mocked(apiDelete).mockReset()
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
  dispose = undefined
  host?.remove()
  vi.unstubAllGlobals()
})

/** Mount the shipped page as the visible page: every loader is gated on visibility. */
async function mountPage(page: PageName) {
  setPage(page)
  const Page = shipped(page)
  await Page.preload()
  dispose = render(() => <Page />, host)
  await settle()
  return host
}

/** Click a control, or the button inside the wrapper that carries the test id. */
function click(root: ParentNode, selector: string) {
  const found = root.querySelector<HTMLElement>(selector)
  expect(found, `nothing matches ${selector}`).not.toBeNull()
  const button = found!.tagName === 'BUTTON' ? found! : found!.querySelector('button')
  expect(button, `no button in ${selector}`).not.toBeNull()
  button!.click()
}

interface PageCase {
  page: PageName
  /** The endpoint that holds the page's own list. */
  reads: string
  /** Every entity whose writes change what that endpoint returns. */
  follows: string[]
}

const PAGES: PageCase[] = [
  // Balances, each account's latest transaction, the owner's profile name, and the transfers
  // waiting at a balance check.
  {
    page: 'accounts',
    reads: '/api/accounts',
    follows: ['accounts', 'transactions', 'profiles', 'transfer-reviews'],
  },
  // Each card shows its budget and what was spent against it this month.
  {
    page: 'categories',
    reads: '/api/categories',
    follows: ['categories', 'budgets', 'transactions'],
  },
  { page: 'loans', reads: '/api/loans', follows: ['loans'] },
  { page: 'portfolio', reads: '/api/portfolio/holdings', follows: ['portfolio'] },
  { page: 'housing', reads: '/api/housing', follows: ['housing'] },
  // The subscriptions panel on Housing is a list of bills.
  { page: 'housing', reads: '/api/bills', follows: ['bills'] },
  { page: 'retirement', reads: '/api/retirement-goals', follows: ['retirement-goals'] },
  // The plan starts from the net worth the accounts and transactions add up to, less what the
  // retirement goals already set aside. Gross to Net puts its net in it as the monthly income.
  {
    page: 'retirement',
    reads: '/api/retirement/settings',
    follows: ['transactions', 'accounts', 'retirement-goals', 'retirement'],
  },
  // A goal linked to a category counts that category's transactions, recomputed on every read.
  { page: 'goals', reads: '/api/savings-goals', follows: ['savings-goals', 'transactions'] },
  // A goal card names the category it is linked to.
  { page: 'goals', reads: '/api/categories', follows: ['categories'] },
  // Each row is labelled with its category.
  { page: 'bills', reads: '/api/bills', follows: ['bills', 'categories'] },
  // Every transaction and category write also bumps `budgets` (core/dataVersions.ts), which is
  // what keeps the spent column current.
  { page: 'budgets', reads: '/api/budgets/improvements', follows: ['budgets'] },
  // Counted by the categories read: the transactions read runs twice in one load when the last
  // 90 days have no named counterparty and the page falls back to all time. One load reads every
  // list, accounts included: the drawer names each transaction's account from it.
  {
    page: 'counterparties',
    reads: 'api.getCategories',
    follows: ['transactions', 'categories', 'people', 'accounts'],
  },
  {
    page: 'emergency',
    reads: '/api/calculator/emergency-fund',
    follows: ['transactions', 'accounts'],
  },
  // The saved car, which another tab or a restored backup can change under the page.
  { page: 'carCosts', reads: '/api/calculator/car-costs', follows: ['calculator', 'settings'] },
  // What pays for it: the entries under their categories, the bills and the loans.
  {
    page: 'carCosts',
    reads: '/api/calculator/car-costs/entries',
    follows: ['transactions', 'bills', 'loans', 'categories'],
  },
]

describe.each(PAGES)(
  '$page follows the data it shows in $reads',
  ({ page, reads: path, follows }) => {
    it('reads once on mount', async () => {
      await mountPage(page)
      expect(readsOf(path)).toBe(1)
    })

    it.each(follows)('refetches once when %s is written elsewhere', async (tag) => {
      await mountPage(page)
      expect(readsOf(path)).toBe(1)

      // What a write on any other page does: apiFetch raises the counter for everyone holding a
      // copy of that entity.
      invalidateEntity(tag)
      await settle()

      expect(readsOf(path)).toBe(2)
    })

    it('refetches once when the app resumes', async () => {
      await mountPage(page)
      expect(readsOf(path)).toBe(1)

      // Resume revalidation (core/dataRevalidation.ts) bumps every counter that is tracked.
      invalidateAllEntities()
      await settle()

      expect(readsOf(path)).toBe(2)
    })

    it('defers while hidden and refetches once on the next show', async () => {
      await mountPage(page)
      expect(readsOf(path)).toBe(1)

      setPage('transactions')
      await flush()
      for (const tag of follows) invalidateEntity(tag)
      invalidateAllEntities()
      await settle()
      expect(readsOf(path)).toBe(1)

      setPage(page)
      await settle()
      expect(readsOf(path)).toBe(2)
    })
  }
)

describe('one write that moves several entities a page follows is one refetch', () => {
  // A transaction write bumps `transactions`, `accounts`, `budgets` and more in one batch; a
  // category write bumps `categories` and `budgets`. A page tracking several must load once, not
  // once per counter.
  it.each([
    { page: 'accounts', path: '/api/accounts', write: '/api/transactions' },
    { page: 'categories', path: '/api/categories', write: '/api/categories' },
    { page: 'categories', path: '/api/categories', write: '/api/transactions' },
    { page: 'retirement', path: '/api/retirement/settings', write: '/api/transactions' },
    { page: 'counterparties', path: 'api.getCategories', write: '/api/categories' },
    { page: 'emergency', path: '/api/calculator/emergency-fund', write: '/api/transactions' },
  ] as const)('$page, for a POST to $write', async ({ page, path, write }) => {
    await mountPage(page)
    expect(readsOf(path)).toBe(1)

    invalidateForRequest(write, 'POST', true)
    await settle()

    expect(readsOf(path)).toBe(2)
  })
})

/** Type into a field the way a person does: the value, then the input event Solid listens for. */
function typeInto(root: ParentNode, selector: string, value: string) {
  const field = root.querySelector<HTMLInputElement>(selector)
  expect(field, `nothing matches ${selector}`).not.toBeNull()
  field!.value = value
  field!.dispatchEvent(new Event('input', { bubbles: true }))
}

/** Click the button that reads `text`. The whole document: menus render in a portal. */
function clickText(text: string) {
  const button = [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find(
    (b) => b.textContent?.trim() === text
  )
  expect(button, `no button reads ${text}`).toBeDefined()
  button!.click()
}

/**
 * Submit the form that holds `selector`. Dispatched rather than clicked, so jsdom's constraint
 * validation stays out of it: what is under test is what the save does, not the form's fields.
 */
function submit(root: ParentNode, selector = 'button[type="submit"]') {
  const form = root.querySelector(selector)?.closest('form')
  expect(form, `no form holds ${selector}`).toBeTruthy()
  form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
}

const WRITE_HELPERS = { apiDelete, apiPost, apiPut }

interface OwnWrite {
  /** What the user does, as the test names it. */
  does: string
  page: PageName
  reads: string
  /** Everything the user does, ending in the write. */
  act: (root: HTMLElement) => void | Promise<void>
  helper: keyof typeof WRITE_HELPERS
  method: string
  /** The URL written to, or a matcher for one whose query the page computes. */
  url: unknown
  /** The row's own profile, which a change to an existing bill names (api.ts, RowRequest). */
  row?: { profileId: number }
}

/** Open an account's detail drawer from its name in the list. */
async function openAccount(root: HTMLElement) {
  click(root, '[data-test-id="account-name"]')
  await settle()
}

/** Open the category dialog from the card's Edit button. */
async function openCategory(root: HTMLElement) {
  click(root, '[data-test-id="edit-category-btn"]')
  await settle()
}

/** Open a holding's detail drawer from its row. */
async function openHolding(root: HTMLElement) {
  click(root, '[data-test-id="portfolio-holding-row"]')
  await settle()
}

/** Open a bill or subscription's detail drawer from its row on the Overview list. */
async function openRecurring(root: HTMLElement, id: number) {
  click(
    root,
    `[data-test-id="recurring-row"][data-item-id="${id}"] [data-test-id="recurring-row-name"]`
  )
  await settle()
}

/** Fill the Portfolio add form with one buy of `ticker` and save it, merged when it is `held`. */
async function addHolding(root: HTMLElement, ticker: string, held = false) {
  pageAdds('portfolio')
    .find((a) => a.testId === 'add-holding-btn')!
    .run()
  await settle()
  typeInto(root, '[data-test-id="portfolio-form-ticker"]', ticker)
  typeInto(root, '[data-test-id="portfolio-form-shares"]', '1')
  typeInto(root, '[data-test-id="portfolio-form-price"]', '12')
  typeInto(root, '[data-test-id="portfolio-form-date"]', '2026-02-01')
  if (held) give(root.querySelector<HTMLElement>('[data-test-id="portfolio-form-held"]')!, 'merge')
  submit(root, '[data-test-id="portfolio-modal-submit"]')
}

const ACCOUNT_NAME = '[data-test-id="account-form-name"]'

const OWN_WRITES: OwnWrite[] = [
  {
    does: 'creates an account',
    page: 'accounts',
    reads: '/api/accounts',
    act: async (root) => {
      pageAdds('accounts')
        .find((a) => a.testId === 'add-account-btn')!
        .run()
      await settle()
      typeInto(root, ACCOUNT_NAME, 'Sample Savings')
      submit(root, ACCOUNT_NAME)
    },
    helper: 'apiPost',
    method: 'POST',
    url: '/api/accounts',
  },
  {
    does: 'edits an account',
    page: 'accounts',
    reads: '/api/accounts',
    act: async (root) => {
      await openAccount(root)
      click(document.body, '[data-test-id="account-edit-btn"]')
      await settle()
      submit(root, ACCOUNT_NAME)
    },
    helper: 'apiPut',
    method: 'PUT',
    url: '/api/accounts/1',
  },
  {
    does: 'deletes an account',
    page: 'accounts',
    reads: '/api/accounts',
    act: async (root) => {
      await openAccount(root)
      click(document.body, '[data-test-id="account-drawer-more"]')
      click(document.body, '[data-test-id="account-delete-btn"]')
    },
    helper: 'apiDelete',
    method: 'DELETE',
    url: '/api/accounts/1',
  },
  {
    does: 'edits a category',
    page: 'categories',
    reads: '/api/categories',
    act: async (root) => {
      await openCategory(root)
      submit(root, '[data-test-id="category-modal-overlay"] button[type="submit"]')
    },
    helper: 'apiPut',
    method: 'PUT',
    url: '/api/categories/1',
    row: { profileId: 1 },
  },
  {
    does: 'deletes a category',
    page: 'categories',
    reads: '/api/categories',
    act: async (root) => {
      await openCategory(root)
      click(root, '[data-test-id="category-more"]')
      click(root, '[data-test-id="delete-category-btn"]')
    },
    helper: 'apiDelete',
    method: 'DELETE',
    url: '/api/categories/1',
    row: { profileId: 1 },
  },
  {
    // A colour is picked in the category dialog and saved with it.
    does: 'recolours a category',
    page: 'categories',
    reads: '/api/categories',
    act: async (root) => {
      await openCategory(root)
      const color = asked(root, 'Color')
      const other = choicesOf(color).find(({ value }) => value !== valueOf(color))
      expect(other, 'no other colour to pick').toBeDefined()
      give(color, other!.value)
      submit(root, '[data-test-id="category-modal-overlay"] button[type="submit"]')
    },
    helper: 'apiPut',
    method: 'PUT',
    url: '/api/categories/1',
    row: { profileId: 1 },
  },
  {
    // A category's monthly limit is set on Budgets; the Categories card's "Set budget" goes there.
    does: 'sets a category budget',
    page: 'budgets',
    reads: '/api/budgets/improvements',
    act: (root) => {
      const field = root.querySelector<HTMLInputElement>(
        'input[aria-label="Groceries monthly budget limit"]'
      )
      expect(field, 'no limit field for Groceries').not.toBeNull()
      field!.value = '250'
      field!.dispatchEvent(new Event('input', { bubbles: true }))
      field!.dispatchEvent(new FocusEvent('blur'))
    },
    helper: 'apiPost',
    method: 'POST',
    url: expect.stringMatching(/^\/api\/budgets\/allocate\?month=\d{4}-\d{2}$/),
    row: { profileId: 1 },
  },
  {
    does: 'edits a loan',
    page: 'loans',
    reads: '/api/loans',
    act: async (root) => {
      // Edit is in the card's menu, which is portalled to <body>.
      click(root, '[data-test-id="loans-item-menu"]')
      click(document.body, '[data-test-id="loans-item-edit"]')
      await settle()
      submit(root)
    },
    helper: 'apiPut',
    method: 'PUT',
    url: '/api/loans/1',
  },
  {
    does: 'deletes a loan',
    page: 'loans',
    reads: '/api/loans',
    act: (root) => {
      click(root, '[data-test-id="loans-item-menu"]')
      click(document.body, '[data-test-id="loans-item-delete"]')
    },
    helper: 'apiDelete',
    method: 'DELETE',
    url: '/api/loans/1',
  },
  {
    // The holding's drawer opens the page's form in its place.
    does: 'edits a holding',
    page: 'portfolio',
    reads: '/api/portfolio/holdings',
    act: async (root) => {
      await openHolding(root)
      click(root, '[data-test-id="holding-edit-btn"]')
      await settle()
      submit(root, '[data-test-id="portfolio-modal-submit"]')
    },
    helper: 'apiPut',
    method: 'PUT',
    url: '/api/portfolio/holdings/1',
  },
  {
    // A buy of a ticker already held is merged into that holding, when the form is told to.
    does: 'merges a buy into the holding it adds to',
    page: 'portfolio',
    reads: '/api/portfolio/holdings',
    act: (root) => addHolding(root, 'ACME', true),
    helper: 'apiPut',
    method: 'PUT',
    url: '/api/portfolio/holdings/1',
  },
  {
    does: 'adds a holding',
    page: 'portfolio',
    reads: '/api/portfolio/holdings',
    act: (root) => addHolding(root, 'NEWCO'),
    helper: 'apiPost',
    method: 'POST',
    url: '/api/portfolio/holdings',
  },
  {
    does: 'deletes a holding',
    page: 'portfolio',
    reads: '/api/portfolio/holdings',
    act: async (root) => {
      await openHolding(root)
      click(root, '[data-test-id="holding-drawer-more"]')
      click(root, '[data-test-id="holding-delete-btn"]')
    },
    helper: 'apiDelete',
    method: 'DELETE',
    url: '/api/portfolio/holdings/1',
  },
  {
    does: 'adds a housing cost',
    page: 'housing',
    reads: '/api/housing',
    act: async (root) => {
      pageAdds('housing')
        .find((a) => a.testId === 'add-housing-btn')!
        .run()
      await settle()
      typeInto(root, '[data-test-id="housing-form-name"]', 'Studio')
      typeInto(root, '[data-test-id="housing-form-amount"]', '400')
      submit(root, '[data-test-id="housing-form-submit"]')
    },
    helper: 'apiPost',
    method: 'POST',
    url: '/api/housing',
  },
  {
    does: 'deletes a housing cost',
    page: 'housing',
    reads: '/api/housing',
    act: (root) => {
      click(root, '[data-test-id="housing-card-delete"]')
    },
    helper: 'apiDelete',
    method: 'DELETE',
    url: '/api/housing/1',
  },
  {
    does: 'edits a retirement goal',
    page: 'retirement',
    reads: '/api/retirement-goals',
    act: async (root) => {
      click(root, '[data-test-id="retirement-goal-edit-btn"]')
      await settle()
      submit(root, '[data-test-id="retirement-modal-submit"]')
    },
    helper: 'apiPut',
    method: 'PUT',
    url: '/api/retirement-goals/1',
  },
  {
    does: 'deletes a retirement goal',
    page: 'retirement',
    reads: '/api/retirement-goals',
    act: (root) => {
      click(root, '[data-test-id="retirement-goal-delete-btn"]')
    },
    helper: 'apiDelete',
    method: 'DELETE',
    url: '/api/retirement-goals/1',
  },
  {
    does: 'edits a goal',
    page: 'goals',
    reads: '/api/savings-goals',
    act: async (root) => {
      click(root, '[data-test-id="goal-edit-btn"]')
      await settle()
      // An edit sends only what changed, and one with no change sends nothing.
      typeInto(root, '[data-test-id="goals-form-name"]', 'Renamed goal')
      submit(root, '[data-test-id="goals-modal-submit"]')
    },
    helper: 'apiPut',
    method: 'PUT',
    url: '/api/savings-goals/1',
    row: { profileId: 1 },
  },
  {
    does: 'puts money towards a goal',
    page: 'goals',
    reads: '/api/savings-goals',
    act: async (root) => {
      click(root, '[data-test-id="goal-contribute-btn"]')
      await settle()
      typeInto(root, '[data-test-id="goal-contribute-amount"]', '50')
      submit(root, '[data-test-id="goal-contribute-amount"]')
    },
    helper: 'apiPost',
    method: 'POST',
    url: '/api/savings-goals/1/contribute',
    row: { profileId: 1 },
  },
  {
    does: 'deletes a goal',
    page: 'goals',
    reads: '/api/savings-goals',
    act: (root) => {
      click(root, '[data-test-id="goal-delete-btn"]')
    },
    helper: 'apiDelete',
    method: 'DELETE',
    url: '/api/savings-goals/1',
    row: { profileId: 1 },
  },
  {
    does: 'edits a bill',
    page: 'bills',
    reads: '/api/bills',
    act: async (root) => {
      await openRecurring(root, 1)
      click(root, '[data-test-id="drawer-edit-btn"]')
      await settle()
      // An edit sends only what changed, and one with no change sends nothing.
      typeInto(root, '[data-test-id="bill-form-amount"]', '99')
      submit(root, '[data-test-id="bill-form-submit"]')
    },
    helper: 'apiPut',
    method: 'PUT',
    url: '/api/bills/1',
    row: { profileId: 1 },
  },
  {
    does: 'marks a bill paid',
    page: 'bills',
    reads: '/api/bills',
    act: async (root) => {
      click(root, '[data-test-id="row-mark-paid-1"]')
      await settle()
      click(document, '[data-test-id="mark-paid-outside"]')
    },
    helper: 'apiPost',
    method: 'POST',
    url: '/api/bills/1/mark-paid',
    row: { profileId: 1 },
  },
  {
    does: 'pauses a subscription',
    page: 'bills',
    reads: '/api/bills',
    act: async (root) => {
      await openRecurring(root, 2)
      click(root, '[data-test-id="recurring-drawer-more"]')
      click(root, '[data-test-id="drawer-pause-btn"]')
    },
    helper: 'apiPut',
    method: 'PUT',
    url: '/api/bills/2',
    row: { profileId: 1 },
  },
  {
    does: 'deletes a subscription',
    page: 'bills',
    reads: '/api/bills',
    act: async (root) => {
      await openRecurring(root, 2)
      click(root, '[data-test-id="recurring-drawer-more"]')
      click(root, '[data-test-id="drawer-delete-btn"]')
    },
    helper: 'apiDelete',
    method: 'DELETE',
    url: '/api/bills/2',
    row: { profileId: 1 },
  },
  {
    does: 'adds a subscription from the catalog',
    page: 'bills',
    reads: '/api/bills',
    act: async (root) => {
      click(root, '[data-test-id="bills-tab-subscriptions"]')
      await settle()
      click(root, '[data-test-id="browse-catalog-btn"]')
      await settle()
      typeInto(document.body, 'input[aria-label="Search the catalog"]', 'Netflix')
      await settle()
      const tick = document.querySelector<HTMLElement>(
        '[data-test-id="catalog-row"][data-name="Netflix"] [data-test-id="catalog-tick"]'
      )
      expect(tick, 'the catalog offers no Netflix').not.toBeNull()
      tick!.click()
      await settle()
      clickText('Add 1')
    },
    helper: 'apiPost',
    method: 'POST',
    url: '/api/bills',
  },
]

describe.each(OWN_WRITES)(
  '$page, when the user $does',
  ({ page, reads: path, act, helper, method, url, row }) => {
    const write = WRITE_HELPERS[helper]
    const body = [...(helper === 'apiDelete' ? [] : [expect.anything()]), ...(row ? [row] : [])]

    it('reloads once, through the counter the write bumps', async () => {
      const root = await mountPage(page)
      expect(readsOf(path)).toBe(1)

      nextWriteInvalidates(write, method)
      await act(root)
      await settle()

      expect(write).toHaveBeenCalledWith(url, ...body)
      // Two: the mount and the write's own bump. A third is a leftover manual reload.
      expect(readsOf(path)).toBe(2)
    })

    it('does not reload by hand: with the bump withheld, nothing reloads', async () => {
      const root = await mountPage(page)
      expect(readsOf(path)).toBe(1)

      // The mocked helper succeeds without bumping anything. The one reload above has to be the
      // counter's: a page that still reloads after its own write reads a second time here.
      await act(root)
      await settle()

      expect(write).toHaveBeenCalledWith(url, ...body)
      expect(readsOf(path)).toBe(1)
    })
  }
)

describe('writes that take more than one click', () => {
  it('Portfolio: refreshing prices does not reload the holdings', async () => {
    const root = await mountPage('portfolio')
    expect(readsOf('/api/portfolio/holdings')).toBe(1)

    // The real apiFetch hands every POST to invalidateForRequest. A quote lookup has to come out
    // of it having bumped nothing, or every refresh reloads the page it was pressed on.
    vi.mocked(apiPost).mockImplementationOnce(async (url: string) => {
      invalidateForRequest(url, 'POST', true)
      return { ACME: { price: 11, previousClose: 10, change: 1, changePercent: 10 } } as never
    })
    click(root, '[data-test-id="refresh-prices-btn"]')
    await settle()

    expect(apiPost).toHaveBeenCalledWith('/api/portfolio/prices', { tickers: ['ACME'] })
    expect(readsOf('/api/portfolio/holdings')).toBe(1)
  })

  it('Housing: each list reloads only for writes to what it shows', async () => {
    await mountPage('housing')
    expect(readsOf('/api/housing')).toBe(1)
    expect(readsOf('/api/bills')).toBe(1)

    // A subscription edited on the Bills page.
    invalidateForRequest('/api/bills/3', 'PUT', true)
    await settle()
    expect(readsOf('/api/bills')).toBe(2)
    expect(readsOf('/api/housing')).toBe(1)

    invalidateForRequest('/api/housing', 'POST', true)
    await settle()
    expect(readsOf('/api/housing')).toBe(2)
    expect(readsOf('/api/bills')).toBe(2)
  })
})

/**
 * Open the Calendar tab on Bills, focused on September 2026, and return how many times the
 * calendar has been read so far. The Overview tab carries a calendar of its own, so the count at
 * this point is not always one: what follows is measured from it.
 */
async function openCalendar() {
  setPeriod({ mode: 'month', year: 2026, month: 9, preset: 'all' })
  const root = await mountPage('bills')
  click(root, '[data-test-id="bills-tab-calendar"]')
  await settle()
  expect(root.querySelector('[data-test-id="bill-calendar-grid"]')).not.toBeNull()
  return { root, calendarReads: readsOf('/api/bills/calendar') }
}

/** Open the 15th on the calendar and press Pay on Rent. */
async function payFromCalendar(root: HTMLElement) {
  click(root, '[data-test-id="cal-day-15"]')
  await settle()
  click(root, '[data-test-id="day-drawer-pay-1"]')
  await settle()
  click(document, '[data-test-id="mark-paid-outside"]')
  await settle()
}

describe('Bills marks a bill paid through the counter, not by hand', () => {
  it('still reloads once to undo the optimistic tick when marking paid fails', async () => {
    const root = await mountPage('bills')
    expect(readsOf('/api/bills')).toBe(1)

    // A rejected write bumps nothing, so the page has to ask for the refetch that reverts it.
    vi.mocked(apiPost).mockRejectedValueOnce(new Error('offline'))
    click(root, '[data-test-id="row-mark-paid-1"]')
    await settle()
    click(document, '[data-test-id="mark-paid-outside"]')
    await settle()

    expect(apiPost).toHaveBeenCalledWith(
      '/api/bills/1/mark-paid',
      { kind: 'outside' },
      { profileId: 1 }
    )
    expect(readsOf('/api/bills')).toBe(2)
  })

  it('reloads the calendar and the list once each when paid from the calendar', async () => {
    const { root, calendarReads } = await openCalendar()
    expect(readsOf('/api/bills')).toBe(1)

    nextWriteInvalidates(apiPost, 'POST')
    await payFromCalendar(root)

    expect(apiPost).toHaveBeenCalledWith(
      '/api/bills/1/mark-paid',
      { kind: 'outside' },
      { profileId: 1 }
    )
    // One each, from the write's bump.
    expect(readsOf('/api/bills/calendar')).toBe(calendarReads + 1)
    expect(readsOf('/api/bills')).toBe(2)
  })

  it("keeps Mark paid's sheet, and its one read of the charges, when the list reloads under it", async () => {
    const root = await mountPage('bills')
    click(root, '[data-test-id="row-mark-paid-1"]')
    await settle()
    const sheetReads = () =>
      vi.mocked(apiGet).mock.calls.filter(([url]) => url === '/api/bills/1/payments').length
    expect(sheetReads()).toBe(1)

    invalidateEntity('bills')
    await settle()

    expect(readsOf('/api/bills')).toBe(2)
    expect(root.querySelector('[data-test-id="mark-paid-sheet"]')).not.toBeNull()
    expect(sheetReads()).toBe(1)
  })

  it('leaves both reloads after paying from the calendar to the counter', async () => {
    const { root, calendarReads } = await openCalendar()

    // The mocked write succeeds without bumping anything, so any reload here is one by hand.
    await payFromCalendar(root)

    expect(apiPost).toHaveBeenCalledWith(
      '/api/bills/1/mark-paid',
      { kind: 'outside' },
      { profileId: 1 }
    )
    expect(readsOf('/api/bills/calendar')).toBe(calendarReads)
    expect(readsOf('/api/bills')).toBe(1)
  })
})

describe('the bill calendar', () => {
  it('refetches once when a bill is written elsewhere', async () => {
    const { calendarReads } = await openCalendar()
    invalidateEntity('bills')
    await settle()
    expect(readsOf('/api/bills/calendar')).toBe(calendarReads + 1)
  })

  it('refetches once when a category is written elsewhere', async () => {
    // Each bill on it carries its category's name and colour, joined on the server.
    const { calendarReads } = await openCalendar()
    invalidateEntity('categories')
    await settle()
    expect(readsOf('/api/bills/calendar')).toBe(calendarReads + 1)
  })
})
