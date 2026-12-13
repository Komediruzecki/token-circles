/**
 * The write gate on every page made of records.
 *
 * On a profile shared with the person as View only, every record shows, and every way to change one
 * is hidden or disabled: add buttons, record forms, row actions, bulk actions and imports. On the
 * person's own profile the same page offers them all, which is also local-first's case: a local
 * profile is always its person's own (frontend/src/core/profileAccess.ts).
 *
 * The pages read real records through the local-first router, seeded with the contract's own forms
 * (shared/contract). The active profile is marked View only the way the Worker's profile list marks
 * it (`visibility`, `is_owner`). Every name and amount is invented.
 *
 * Each check runs in both layouts: today's, with the adds in the page header, and the redesign's,
 * where they move to the add button's fan and some page tools move next to their lists.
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
import { defaultPeriod } from '../../utils/period'
import type { Component } from 'solid-js'
import type { PageName, Profile } from '../../types/models'

vi.mock('../../components/Chart', () => ({ default: () => null }))

const gate = vi.hoisted(() => ({ open: false }))
vi.mock('../../core/redesignGate', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  redesignShown: () => gate.open,
}))

const LAYOUTS = [
  { layout: "today's layout", open: false },
  { layout: 'the redesign', open: true },
]

const OWN = { id: 1, name: 'Robin Sample', created_at: '2026-01-01T00:00:00.000Z' }
/** The same profile as a member sees it when its owner shares it as View only. */
const VIEW_ONLY = { ...OWN, visibility: 'household_view', is_owner: 0, household_id: 9 }
const MEMBERS_OWN = { id: 2, name: 'Sam Sample', created_at: OWN.created_at, is_owner: 1 }

type PageModule = { default: Component }

/** Each page made of records, and a record of its own that it shows. */
const PAGES: Record<string, { load: () => Promise<PageModule>; shows: string; reads?: true }> = {
  transactions: { load: () => import('../Transactions'), shows: 'Sample Kettle' },
  budgets: { load: () => import('../Budgets'), shows: 'Sample Groceries' },
  goals: { load: () => import('../Goals'), shows: 'Sample Bike' },
  bills: { load: () => import('../Bills'), shows: 'Sample Water' },
  loans: { load: () => import('../Loans'), shows: 'Sample Car Loan' },
  accounts: { load: () => import('../Accounts'), shows: 'Sample Current' },
  categories: { load: () => import('../Categories'), shows: 'Sample Groceries' },
  tags: { load: () => import('../Tags'), shows: 'Sample Tag' },
  // Read-only on any profile: its names come from the transactions.
  counterparties: {
    load: () => import('../Counterparties'),
    shows: 'Sample Hardware',
    reads: true,
  },
  portfolio: { load: () => import('../Portfolio'), shows: 'ACME' },
  retirement: { load: () => import('../Retirement'), shows: 'Sample Retirement' },
  housing: { load: () => import('../Housing'), shows: 'Sample Flat' },
  // Pages of totals and charts, which read on any profile: on View only they show it all, and
  // still offer no change (Analytics' "Set budgets" prompts go).
  dashboard: { load: () => import('../Dashboard'), shows: 'Dashboard', reads: true },
  progress: { load: () => import('../Progress'), shows: 'Progress', reads: true },
  emergency: {
    load: () => import('../EmergencyFundCalculator'),
    shows: 'Emergency Fund Tracker',
    reads: true,
  },
  analytics: { load: () => import('../Analytics'), shows: 'Analytics', reads: true },
}

/** The words a control that changes a record starts with. */
const CHANGE_WORDS = [
  ...['+', 'add', 'new', 'edit', 'delete', 'remove', 'save', 'create', 'import', 'upload'],
  ...['duplicate', 'copy', 'split', 'merge', 'archive', 'restore', 'reset', 'rename', 'move'],
  ...['link', 'unlink', 'reconcile', 'mark', 'apply', 'assign', 'pay', 'record', 'update'],
  ...['change', 'set', 'undo', 'auto-categorize', 'auto-categorise', 'auto categorize'],
  ...['autocategorize', 'categorize', 'categorise', 'allocate', 'fund', 'contribute', 'log'],
  ...['top up', 'adjust', 'repay', 'scan', 'attach', 'skip', 'pause', 'resume', 'dismiss'],
  ...['accept', 'approve', 'enable', 'disable'],
]

/** Whether a control's name starts with one of those words, as a whole word. */
function namesAChange(name: string): boolean {
  const text = name.toLowerCase()
  return CHANGE_WORDS.some(
    (word) => text.startsWith(word) && (word === '+' || !/\w/.test(text.charAt(word.length)))
  )
}

/** The same words in a test id, which names an icon-only control (`goal-edit-btn`). */
const CHANGE_ID_PARTS = new Set([
  ...['add', 'new', 'edit', 'delete', 'remove', 'save', 'create', 'import', 'upload'],
  ...['duplicate', 'copy', 'archive', 'restore', 'reset', 'rename', 'reconcile', 'pay', 'paid'],
  ...['mark', 'apply', 'assign', 'record', 'update', 'change', 'set', 'split', 'merge', 'link'],
  ...['unlink', 'submit'],
])
const idNamesAChange = (testId: string) =>
  testId
    .toLowerCase()
    .split('-')
    .some((part) => CHANGE_ID_PARTS.has(part))

/** A control's name as a person hears it. */
function nameOf(el: HTMLElement): string {
  return (
    (
      el.getAttribute('aria-label') ??
      el.getAttribute('title') ??
      (el as HTMLInputElement).value ??
      ''
    ).trim() || (el.textContent ?? '').replace(/\s+/g, ' ').trim()
  )
}

// `:disabled` holds for a control inside a disabled fieldset too, as the browser treats it.
const enabled = (el: Element) =>
  !el.matches(':disabled') && el.getAttribute('aria-disabled') !== 'true'

/**
 * Whether `el` sits in a dialog that is shut. The Transactions form stays mounted while shut, out
 * of sight (`display: none`) and modal only while open; that it never opens here is its own test.
 */
const inShutDialog = (el: Element) =>
  el.closest('[role="dialog"]:not([aria-modal="true"])') !== null

/** Every control on the page that would change a record if pressed, filled or dropped on. */
function changeControls(root: HTMLElement): string[] {
  const found: string[] = []
  for (const el of root.querySelectorAll<HTMLElement>(
    'button, [role="button"], [role="menuitem"], input[type="submit"], input[type="button"]'
  )) {
    const name = nameOf(el)
    const testId = el.getAttribute('data-test-id') ?? ''
    // `data-read-only-ok` marks a display option, such as a chart toggle, that changes no record.
    if (el.closest('[data-read-only-ok]') || inShutDialog(el)) continue
    if (enabled(el) && (namesAChange(name) || idNamesAChange(testId))) {
      found.push(`control "${name || testId}"`)
    }
  }
  for (const el of root.querySelectorAll<HTMLElement>('input[type="file"]')) {
    if (enabled(el)) found.push('file input')
  }
  // A record form, or an editor inside a row: anything typed or chosen there is a change.
  for (const el of root.querySelectorAll<HTMLElement>(
    'form input, form select, form textarea, tr input, tr select, tr textarea, [role="row"] input, [role="row"] select, [contenteditable="true"]'
  )) {
    if (!enabled(el) || el.closest('[data-read-only-ok]') || inShutDialog(el)) continue
    found.push(`field "${nameOf(el) || el.getAttribute('name') || el.tagName.toLowerCase()}"`)
  }
  for (const el of root.querySelectorAll<HTMLElement>('[draggable="true"]')) {
    found.push(`draggable "${nameOf(el).slice(0, 40)}"`)
  }
  return [...new Set(found)]
}

const lastToast = () => toasts().at(-1)

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([
    import('../../core/storage/localApiRouter'),
    ...Object.values(PAGES).map((page) => page.load()),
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
  const { default: Page } = await page.load()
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

describe.each(LAYOUTS)('in $layout', ({ open: redesign }) => {
  beforeEach(() => {
    gate.open = redesign
  })

  describe('a page made of records, on a profile shared as View only', () => {
    it.each(Object.keys(PAGES))(
      '%s: shows its records and offers no way to change one',
      async (name) => {
        setProfiles([VIEW_ONLY, MEMBERS_OWN] as unknown as Profile[])
        setCurrentProfile(VIEW_ONLY as unknown as Profile)
        await open(name)
        const found = changeControls(host)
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
    expect(host.querySelector('[data-test-id="tx-modal"]')!.getAttribute('aria-modal')).toBeNull()
    expect(lastToast()?.message).toBe(VIEW_ONLY_REFUSAL)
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
