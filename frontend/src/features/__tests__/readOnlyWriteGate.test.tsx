/**
 * The write gate on every page made of records.
 *
 * On a profile shared with the person as View only, every record shows, and every way to change one
 * is hidden or disabled: add buttons, record forms, row actions, bulk actions and imports. On the
 * person's own profile the same page offers them all, which is also local-first's case: a local
 * profile is always its person's own (frontend/src/core/profileAccess.ts).
 *
 * The pages are the ones the app ships: each comes from the router's own `pages` map
 * (frontend/src/router.tsx), so a page swapped there is the page tested here. They read real records
 * through the local-first router, seeded with the contract's own forms (shared/contract). The active
 * profile is marked View only the way the Worker's profile list marks it (`visibility`,
 * `is_owner`). Every name and amount is invented.
 *
 * A page's adds sit in the add button's fan, which App draws and which App swaps for a disabled
 * quick add on a View only profile (__tests__/readOnlyProfileApp.test.tsx).
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { isoDay, monthStart, transactionForm } from '../../../../shared/contract/helpers'
import { billForm } from '../../../../shared/contract/scenarios/bills'
import { goalForm } from '../../../../shared/contract/scenarios/goals'
import { housingForm } from '../../../../shared/contract/scenarios/housing'
import { loanForm } from '../../../../shared/contract/scenarios/loans'
import { holdingForm } from '../../../../shared/contract/scenarios/portfolio'
import { ruleForm } from '../../../../shared/contract/scenarios/recurring'
import { retirementForm } from '../../../../shared/contract/scenarios/retirement'
import { VIEW_ONLY_REFUSAL } from '../../../../shared/householdAccess'
import { apiPost } from '../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { pageAdds } from '../../core/pageAddsRegistry'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'
import { toasts } from '../../core/toastStore'
import { leaveTransactionDraft } from '../../core/transactionDraft'
import { pages } from '../../router'
import { defaultPeriod } from '../../utils/period'
import { changeControls, nameOf } from './writeControls'
import type { PageComponent, PageName, Profile } from '../../types/models'

vi.mock('../../components/Chart', () => ({ default: () => null }))

const OWN = { id: 1, name: 'Robin Sample', created_at: '2026-01-01T00:00:00.000Z' }
/** The same profile as a member sees it when its owner shares it as View only. */
const VIEW_ONLY = { ...OWN, visibility: 'household_view', is_owner: 0, household_id: 9 }
const MEMBERS_OWN = { id: 2, name: 'Sam Sample', created_at: OWN.created_at, is_owner: 1 }

/** Each page made of records, and a record of its own that it shows. */
const PAGES: Record<string, { shows: string; reads?: true }> = {
  transactions: { shows: 'Sample Kettle' },
  budgets: { shows: 'Sample Groceries' },
  goals: { shows: 'Sample Bike' },
  bills: { shows: 'Sample Water' },
  loans: { shows: 'Sample Car Loan' },
  accounts: { shows: 'Sample Current' },
  categories: { shows: 'Sample Groceries' },
  tags: { shows: 'Sample Tag' },
  // Read-only on any profile: its names come from the transactions. A shop's spending sits in the
  // shops group, which says how many shops it holds.
  counterparties: { shows: '1 merchant', reads: true },
  portfolio: { shows: 'ACME' },
  retirement: { shows: 'Sample Retirement' },
  housing: { shows: 'Sample Flat' },
  // Pages of totals and charts, which read on any profile: on View only they show it all, and
  // still offer no change.
  dashboard: { shows: 'Dashboard', reads: true },
  progress: { shows: 'Progress', reads: true },
  emergency: { shows: 'Emergency Fund', reads: true },
  // Every control tries a figure out; on View only none of it is saved.
  carCosts: { shows: 'Car Costs', reads: true },
  analytics: { shows: 'Analytics', reads: true },
}

/**
 * Controls that open a record whose every change control is disabled on View only, so they may
 * stay. Each has a test of its own below that opens it and finds nothing to change.
 */
const OPENS_READ_ONLY: Partial<Record<string, readonly RegExp[]>> = {
  // A phone row of Budgets' allocations opens that category's limit sheet.
  budgets: [/^Edit .+ limit and rollover$/],
}

/** The page the app ships under `name`: the router's own entry. */
const shipped = (name: string) =>
  pages[name as PageName] as PageComponent & { preload: () => Promise<unknown> }

const lastToast = () => toasts().at(-1)

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([
    import('../../core/storage/localApiRouter'),
    ...Object.keys(PAGES).map((name) => shipped(name).preload()),
  ])
}, 180_000)

/** One record of each kind, in this month where the page reads a month. */
async function seed(): Promise<void> {
  const today = isoDay(new Date())
  const account = (await apiPost('/api/accounts', {
    name: 'Sample Current',
    type: 'checking',
    balance: 1000,
    currency: 'EUR',
  })) as { id: number }
  const category = (await apiPost('/api/categories', {
    name: 'Sample Groceries',
    type: 'expense',
    color: '#59d2a2',
  })) as { id: number }
  await apiPost(
    '/api/transactions',
    transactionForm({
      description: 'Sample Kettle',
      beneficiary: 'Sample Hardware',
      amount: 35,
      date: today,
      category_id: category.id,
      account_id: account.id,
    })
  )
  await apiPost('/api/budgets', {
    category_id: category.id,
    amount: 200,
    period: 'monthly',
    start_date: monthStart(),
  })
  await apiPost('/api/savings-goals', goalForm({ name: 'Sample Bike', target_date: '2027-06-01' }))
  await apiPost('/api/bills', billForm({ name: 'Sample Water', dueDate: today }))
  await apiPost('/api/loans', loanForm({ name: 'Sample Car Loan' }))
  await apiPost('/api/tags', { name: 'Sample Tag', color: '#3b82f6' })
  await apiPost('/api/portfolio/holdings', holdingForm())
  await apiPost('/api/recurring', ruleForm({ description: 'Sample Rent', next_date: today }))
  await apiPost('/api/retirement-goals', retirementForm({ name: 'Sample Retirement' }))
  await apiPost('/api/housing', housingForm({ property_name: 'Sample Flat' }))
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', OWN)
  await db.put('settings', { key: 'currency', value: 'EUR' })
  setProfiles([OWN as unknown as Profile])
  setCurrentProfile(OWN as unknown as Profile)
  setPeriod(defaultPeriod())
  await seed()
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
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  setProfiles([])
  setCurrentProfile(null)
  vi.unstubAllGlobals()
  localStorage.clear()
})

/** The page, on screen, with its record loaded. */
async function open(name: string): Promise<void> {
  const page = PAGES[name]!
  setPage(name as never)
  const Page = shipped(name)
  await Page.preload()
  dispose = render(() => <Page />, host)
  await vi.waitFor(
    () => {
      expect(host.textContent).toContain(page.shows)
    },
    { timeout: 10_000 }
  )
  // Rows, menus and forms that come after the first read.
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
}

describe('the write gate on every page made of records', () => {
  describe('a page made of records, on a profile shared as View only', () => {
    it.each(Object.keys(PAGES))(
      '%s: shows its records and offers no way to change one',
      async (name) => {
        setProfiles([VIEW_ONLY, MEMBERS_OWN] as unknown as Profile[])
        setCurrentProfile(VIEW_ONLY as unknown as Profile)
        await open(name)
        const found = changeControls(host, OPENS_READ_ONLY[name])
        expect(found, found.join(' | ')).toEqual([])
      }
    )
  })

  it('keeps the transaction form shut on a View only profile, and says why', async () => {
    setProfiles([VIEW_ONLY, MEMBERS_OWN] as unknown as Profile[])
    setCurrentProfile(VIEW_ONLY as unknown as Profile)
    // A quick entry's "Transfer or more fields" leaves a draft that opens the form on this page.
    // Quick entries do not open here, so this stands for any way in that slipped past them.
    leaveTransactionDraft({
      type: 'expense',
      amount: '12',
      categoryId: null,
      accountId: null,
      date: isoDay(new Date()),
      note: 'Sample draft',
      profileId: VIEW_ONLY.id,
    })
    await open('transactions')
    // The entry drawer is mounted only while open.
    expect(host.querySelector('[data-test-id="tx-modal"]')).toBeNull()
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(lastToast()?.message).toBe(VIEW_ONLY_REFUSAL)
  })

  it("opens Budgets' phone limit sheet with nothing to change on a View only profile", async () => {
    setProfiles([VIEW_ONLY, MEMBERS_OWN] as unknown as Profile[])
    setCurrentProfile(VIEW_ONLY as unknown as Profile)
    await open('budgets')
    const row = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Edit Sample Groceries limit and rollover"]'
    )!
    row.click()
    const sheet = await vi.waitFor(() => {
      const found = host.querySelector<HTMLElement>('[data-test-id="budgets-limit-sheet"]')
      expect(found).not.toBeNull()
      return found!
    })
    expect(sheet.textContent).toContain('Sample Groceries')
    const shutters = new Set(['Close category budget editor', 'Cancel'])
    const live = Array.from(sheet.querySelectorAll<HTMLElement>('button, input, select, textarea'))
      .filter((el) => !el.matches(':disabled') && !shutters.has(nameOf(el)))
      .map((el) => nameOf(el) || el.tagName.toLowerCase())
    expect(live, live.join(' | ')).toEqual([])
  })

  describe("the same page on the person's own profile, as in local-first", () => {
    const writable = Object.keys(PAGES).filter((name) => !PAGES[name]!.reads)
    it.each(writable)('%s: offers its ways to change a record', async (name) => {
      await open(name)
      // In the redesign a page's adds sit in the add button's fan, which App draws.
      const adds = pageAdds(name as PageName).length
      expect(changeControls(host).length + adds).toBeGreaterThan(0)
    })
  })
})
