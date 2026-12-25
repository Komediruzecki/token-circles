/**
 * Budgets, Goals, Retirement, Accounts and Categories on a profile shared as View only, page by
 * page: each shows its records, and each of its own ways to change one is gone or disabled. On the
 * person's own profile the same controls are there and enabled, so a check here cannot pass on a
 * page that simply failed to draw them.
 *
 * readOnlyWriteGate.test.tsx sweeps every records page for controls named like a change. This file
 * names each page's write controls by their test ids and labels, so a control renamed out of that
 * word list, or one inside a record's drawer, is still held to the gate.
 *
 * The pages are the ones the app ships, from the router's `pages` map, reading real records through
 * the local-first router. The profile is marked View only the way the Worker's profile list marks
 * it (`visibility`, `is_owner`). Every name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { isoDay, monthStart, transactionForm } from '../../../../shared/contract/helpers'
import { goalForm } from '../../../../shared/contract/scenarios/goals'
import { retirementForm } from '../../../../shared/contract/scenarios/retirement'
import { apiPost } from '../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'
import { pages } from '../../router'
import { defaultPeriod } from '../../utils/period'
import { changeControls } from './writeControls'
import type { PageComponent, PageName, Profile } from '../../types/models'

const OWN = { id: 1, name: 'Robin Sample', created_at: '2026-01-01T00:00:00.000Z' }
/** The same profile as a member sees it when its owner shares it as View only. */
const VIEW_ONLY = { ...OWN, visibility: 'household_view', is_owner: 0, household_id: 9 }
const MEMBERS_OWN = { id: 2, name: 'Sam Sample', created_at: OWN.created_at, is_owner: 1 }

const shipped = (name: PageName) =>
  pages[name] as PageComponent & { preload: () => Promise<unknown> }

let host: HTMLDivElement
let dispose: (() => void) | undefined
let categoryId = 0

beforeAll(async () => {
  await Promise.all([
    import('../../core/storage/localApiRouter'),
    ...(['accounts', 'budgets', 'goals', 'categories', 'retirement'] as const).map((name) =>
      shipped(name).preload()
    ),
  ])
}, 180_000)

/** One record of each kind these pages show, in this month. */
async function seed(): Promise<void> {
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
  categoryId = category.id
  await apiPost(
    '/api/transactions',
    transactionForm({
      description: 'Sample Kettle',
      amount: 35,
      date: isoDay(new Date()),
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
  await apiPost('/api/retirement-goals', retirementForm({ name: 'Sample Retirement' }))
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

/** Marks the active profile as shared with the person as View only. */
function viewOnly(): void {
  setProfiles([VIEW_ONLY, MEMBERS_OWN] as unknown as Profile[])
  setCurrentProfile(VIEW_ONLY as unknown as Profile)
}

/** The shipped page on screen, once it shows `record`. */
async function open(name: PageName, record: string): Promise<void> {
  setPage(name)
  const Page = shipped(name)
  await Page.preload()
  dispose = render(() => <Page />, host)
  await vi.waitFor(
    () => {
      expect(host.textContent).toContain(record)
    },
    { timeout: 10_000 }
  )
  // Rows, menus and forms that come after the first read.
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
}

const byTestId = (id: string, root: ParentNode = host) =>
  root.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

/** Whether the control is there and takes no input (`:disabled` holds inside a disabled fieldset). */
function isDisabled(el: Element | null, name: string): boolean {
  expect(el, `${name} is drawn`).not.toBeNull()
  return el!.matches(':disabled')
}

describe('Accounts', () => {
  /** The account's drawer, opened from its name in the list. */
  async function openDrawer(): Promise<HTMLElement> {
    byTestId('account-name')!.click()
    return vi.waitFor(() => {
      const drawer = byTestId('account-detail-drawer')
      expect(drawer?.textContent).toContain('Sample Current')
      return drawer!
    })
  }

  it('opens an account on View only with no way to edit or delete it', async () => {
    viewOnly()
    await open('accounts', 'Sample Current')
    const drawer = await openDrawer()
    expect(byTestId('account-edit-btn', drawer)).toBeNull()
    expect(byTestId('account-drawer-more', drawer)).toBeNull()
    expect(changeControls(drawer)).toEqual([])
  })

  it("offers Edit and Delete in the same drawer on the person's own profile", async () => {
    await open('accounts', 'Sample Current')
    const drawer = await openDrawer()
    expect(byTestId('account-edit-btn', drawer)).not.toBeNull()
    const dots = byTestId('account-drawer-more', drawer)!
    expect(dots.getAttribute('aria-label')).toBe('More actions for Sample Current')
    expect(byTestId('account-delete-btn', drawer)).toBeNull()
    dots.click()
    expect(byTestId('account-delete-btn', drawer)?.textContent).toBe('Delete')
  })
})

describe('Budgets', () => {
  const limitInput = () =>
    host.querySelector<HTMLInputElement>(
      'input[aria-label="Sample Groceries monthly budget limit"]'
    )

  it('shows the limit on View only with its field disabled and no copy from last month', async () => {
    viewOnly()
    await open('budgets', 'Sample Groceries')
    expect(limitInput()?.value).toBe('200')
    expect(isDisabled(limitInput(), 'limit field')).toBe(true)
    expect(byTestId('budgets-copy-last')).toBeNull()
    expect(byTestId('budgets-add-allocation-btn')).toBeNull()
  })

  it('lets the person change the limit and copy last month on their own profile', async () => {
    await open('budgets', 'Sample Groceries')
    expect(limitInput()?.value).toBe('200')
    expect(isDisabled(limitInput(), 'limit field')).toBe(false)
    expect(isDisabled(byTestId('budgets-copy-last'), 'Copy last month')).toBe(false)
  })
})

describe('Goals', () => {
  const goalControls = ['goal-actions', 'goal-edit-btn', 'goal-delete-btn', 'goal-contribute-btn']

  it('shows a goal and its progress on View only with no way to edit, fund or delete it', async () => {
    viewOnly()
    await open('goals', 'Sample Bike')
    const card = byTestId('goal-card')!
    expect(byTestId('goal-name', card)?.textContent).toBe('Sample Bike')
    expect(byTestId('goal-progress-percent', card)).not.toBeNull()
    for (const id of goalControls) expect(byTestId(id, card), id).toBeNull()
  })

  it("offers Edit, Delete and a contribution on the person's own profile", async () => {
    await open('goals', 'Sample Bike')
    const card = byTestId('goal-card')!
    for (const id of goalControls) expect(byTestId(id, card), id).not.toBeNull()
  })
})

describe('Categories', () => {
  const card = () =>
    Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="category-card"]')).find((el) =>
      el.textContent?.includes('Sample Groceries')
    )!

  it('shows a category and its budget on View only with no way to edit it or set a budget', async () => {
    viewOnly()
    await open('categories', 'Sample Groceries')
    expect(byTestId(`category-budget-${categoryId}`, card())).not.toBeNull()
    expect(byTestId('edit-category-btn', card())).toBeNull()
    expect(byTestId('delete-category-btn', card())).toBeNull()
    expect(byTestId(`category-set-budget-${categoryId}`)).toBeNull()
    expect(changeControls(card())).toEqual([])
  })

  it("offers Edit on the person's own profile", async () => {
    await open('categories', 'Sample Groceries')
    expect(byTestId('edit-category-btn', card())?.getAttribute('aria-label')).toBe(
      'Edit Sample Groceries'
    )
  })
})

describe('Retirement', () => {
  const planFields = [
    'retirement-input-contribution',
    'retirement-slider-contribution',
    'retirement-input-return',
    'retirement-input-life',
    'retirement-slider-swr',
  ]
  const writeButtons = [
    'retirement-save-settings',
    'retirement-reset-defaults',
    'retirement-goal-edit-btn',
    'retirement-goal-delete-btn',
  ]

  it('shows the plan and goals on View only with every plan field disabled and no save', async () => {
    viewOnly()
    await open('retirement', 'Sample Retirement')
    for (const id of planFields) expect(isDisabled(byTestId(id), id), id).toBe(true)
    for (const id of writeButtons) expect(byTestId(id), id).toBeNull()
  })

  it("leaves the plan open to change on the person's own profile", async () => {
    await open('retirement', 'Sample Retirement')
    for (const id of planFields) expect(isDisabled(byTestId(id), id), id).toBe(false)
    for (const id of writeButtons) expect(byTestId(id), id).not.toBeNull()
  })
})
