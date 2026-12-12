/**
 * The header add buttons and the redesign gate (core/orbitAdd.ts, headerAddsShown). Closed, every
 * page draws its add in its header as it always has; open, none does, and the add button's fan
 * offers them instead under the same test ids. Budgets' add is in its section and stays there. What
 * sat beside an add moves to the row it acts on.
 *
 * Each page is rendered whole against the local-first router on fake-indexeddb, with one profile
 * and nothing in it, so what is checked is what a person with an empty profile sees.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { BANK_IMPORT_HASH } from '../../../../shared/importRoute'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'
import type { Component } from 'solid-js'
import type { PageName } from '../../types/models'

const gate = vi.hoisted(() => ({ open: false }))
vi.mock('../../core/redesignGate', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  redesignShown: () => gate.open,
}))

interface PageCase {
  readonly page: PageName
  readonly load: () => Promise<{ default: Component }>
  /** Whether the page has drawn its header. */
  readonly ready: (host: HTMLElement) => boolean
  /** The header add, found in the page. */
  readonly add: (host: HTMLElement) => Element | null
  /**
   * What shows once the page's first answers are in, for an empty profile. With the gate closed
   * the header add is there by then, so its absence after this sign means something.
   */
  readonly drawn: (host: HTMLElement) => boolean
}

/** Finds the element with this test id. */
const testId =
  (id: string) =>
  (host: HTMLElement): Element | null =>
    host.querySelector(`[data-test-id="${id}"]`)
/** Whether any of these test ids is drawn. */
const shows =
  (...ids: string[]) =>
  (host: HTMLElement): boolean =>
    ids.some((id) => host.querySelector(`[data-test-id="${id}"]`) !== null)
/** Whether a paragraph or heading says this. */
const says =
  (words: string) =>
  (host: HTMLElement): boolean =>
    Array.from(host.querySelectorAll('p, h2, h3')).some((el) => el.textContent?.trim() === words)

const PAGES: readonly PageCase[] = [
  {
    page: 'transactions',
    load: () => import('../Transactions'),
    ready: shows('transactions-header'),
    add: testId('add-transaction-btn'),
    // The empty state with the gate open, the table with it closed.
    drawn: shows('transactions-empty', 'transactions-table'),
  },
  {
    page: 'bills',
    load: () => import('../Bills'),
    ready: shows('bills-header'),
    add: testId('add-bill-btn'),
    drawn: shows('bills-empty'),
  },
  {
    page: 'accounts',
    load: () => import('../Accounts'),
    ready: shows('accounts-header'),
    add: testId('add-account-btn'),
    drawn: says('No accounts yet'),
  },
  {
    page: 'categories',
    load: () => import('../Categories'),
    ready: shows('categories-header'),
    add: testId('add-category-btn'),
    drawn: says('No categories yet'),
  },
  {
    page: 'goals',
    load: () => import('../Goals'),
    ready: shows('goals-header'),
    add: testId('add-goal-btn'),
    drawn: shows('goals-empty'),
  },
  {
    page: 'loans',
    load: () => import('../Loans'),
    ready: shows('loans-header'),
    add: testId('add-loan-btn'),
    drawn: shows('loans-empty'),
  },
  {
    page: 'housing',
    load: () => import('../Housing'),
    ready: shows('housing-header'),
    add: testId('add-housing-btn'),
    drawn: shows('housing-empty'),
  },
  {
    page: 'portfolio',
    load: () => import('../Portfolio'),
    ready: shows('portfolio-header'),
    add: testId('add-holding-btn'),
    drawn: shows('portfolio-summary'),
  },
  {
    page: 'retirement',
    load: () => import('../Retirement'),
    ready: shows('retirement-header'),
    add: testId('add-retirement-goal-btn'),
    drawn: shows('retirement-summary'),
  },
  {
    page: 'tags',
    load: () => import('../Tags'),
    // Its title is an h1 with the gate open and the h2 it always was with it closed.
    ready: (host) =>
      host.querySelector('[data-tour="tags-header"]')?.textContent?.trim() === 'Tags',
    // The one header add without a test id: found by its words, as a person finds it.
    add: (host) =>
      Array.from(host.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === '+ New tag'
      ) ?? null,
    drawn: says('No tags yet'),
  },
]

/** Budgets has no header add: its "Add Allocation" sits in its section, with the gate open too. */
const BUDGETS = {
  load: () => import('../Budgets'),
  ready: shows('budgets-header'),
  sectionAdd: 'budgets-add-allocation-btn',
  drawn: says('No allocations for this month yet.'),
} as const

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  // Paid here, not in the first test: the pages and the router are heavy imports.
  await Promise.all([
    ...PAGES.map((p) => p.load()),
    BUDGETS.load(),
    import('../../components/RecurringSection'),
    import('../../core/storage/localApiRouter'),
  ])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  setPeriod({ mode: 'range', year: 2026, preset: 'all' })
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
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
})

const byTestId = (id: string) => host.querySelector(`[data-test-id="${id}"]`)

async function mount(p: Pick<PageCase, 'load' | 'ready'> & { page: PageName }): Promise<void> {
  setPage(p.page)
  const { default: Page } = await p.load()
  dispose = render(() => <Page />, host)
  await vi.waitFor(() => {
    expect(p.ready(host)).toBe(true)
  })
}

/** The buttons in the Budgets header, leaving out the title's own explainer. */
function budgetsHeaderButtons(): HTMLButtonElement[] {
  const title = byTestId('budgets-header')!
  const header = title.parentElement!.parentElement!
  return Array.from(header.querySelectorAll('button')).filter((b) => !title.contains(b))
}

/** Until the page's first answers are drawn. */
async function untilDrawn(drawn: (host: HTMLElement) => boolean): Promise<void> {
  await vi.waitFor(() => {
    expect(drawn(host)).toBe(true)
  })
}

describe('with the redesign gate closed', () => {
  beforeEach(() => {
    gate.open = false
  })

  for (const p of PAGES) {
    it(`draws ${p.page}'s add in its header, there by the time its first answers are`, async () => {
      await mount(p)
      await untilDrawn(p.drawn)
      expect(p.add(host)).not.toBeNull()
    })
  }

  it("keeps Budgets' add in its section, and draws none in its header", async () => {
    await mount({ ...BUDGETS, page: 'budgets' })
    await untilDrawn(BUDGETS.drawn)
    expect(byTestId(BUDGETS.sectionAdd)?.textContent?.trim()).toBe('Add Allocation')
    expect(budgetsHeaderButtons()).toEqual([])
  })

  it('keeps the Transactions header tools and the filter row as they were', async () => {
    await mount(PAGES[0])
    const header = byTestId('transactions-actions')!
    expect(Array.from(header.querySelectorAll('button')).map((b) => b.textContent?.trim())).toEqual(
      ['Add', 'Auto', 'Reconcile']
    )
    expect(byTestId('auto-categorize-btn')).toBeNull()
    expect(byTestId('clear-filters-btn')).toBeNull()
    expect(byTestId('transactions-empty')).toBeNull()
  })

  it('keeps the Recurring list add in its heading, and the list shut', async () => {
    localStorage.setItem('recurringListOpen', '1')
    const { default: RecurringSection } = await import('../../components/RecurringSection')
    dispose = render(() => <RecurringSection categories={[]} accounts={[]} />, host)
    const heading = host.querySelector('h2')!.parentElement!
    expect(heading.querySelector('button')?.textContent?.trim()).toBe('Add')
    expect(byTestId('recurring-add-row')).toBeNull()
    expect(host.textContent).not.toContain('No recurring items')
  })
})

describe('with the redesign gate open', () => {
  beforeEach(() => {
    gate.open = true
  })

  for (const p of PAGES) {
    it(`draws no add in ${p.page}'s header, with its first answers drawn`, async () => {
      await mount(p)
      await untilDrawn(p.drawn)
      expect(p.add(host)).toBeNull()
    })
  }

  it("keeps Budgets' add in its section as well, and draws none in its header", async () => {
    await mount({ ...BUDGETS, page: 'budgets' })
    await untilDrawn(BUDGETS.drawn)
    expect(byTestId(BUDGETS.sectionAdd)?.textContent?.trim()).toBe('Add Allocation')
    expect(budgetsHeaderButtons()).toEqual([])
  })

  it('moves Auto-categorize into the filter row, names its tools, and draws no Reconcile', async () => {
    await mount(PAGES[0])
    expect(byTestId('transactions-actions')).toBeNull()
    expect(byTestId('auto-categorize-btn')?.textContent?.trim()).toBe('Auto-categorize')
    expect(byTestId('clear-filters-btn')?.getAttribute('aria-label')).toBe('Clear filters')
    expect(byTestId('clear-filters-btn')?.getAttribute('title')).toBe('Clear filters')
    expect(byTestId('reconciled-toggle')?.getAttribute('aria-label')).toBe('Hide reconciled')
    expect(
      Array.from(host.querySelectorAll('button')).some((b) => b.textContent?.trim() === 'Reconcile')
    ).toBe(false)
  })

  it('says an empty profile has no transactions, with the two ways to add them', async () => {
    await mount(PAGES[0])
    await vi.waitFor(() => {
      expect(byTestId('transactions-empty')).not.toBeNull()
    })
    expect(byTestId('transactions-empty-add')?.textContent).toBe('Add transaction')
    expect(byTestId('transactions-empty-import')?.textContent).toBe('Import a statement')
    ;(byTestId('transactions-empty-import') as HTMLButtonElement).click()
    expect(window.location.hash).toBe(BANK_IMPORT_HASH)
  })

  it('makes the Recurring list add its last row, and opens the list as this device left it', async () => {
    const { default: RecurringSection } = await import('../../components/RecurringSection')
    dispose = render(() => <RecurringSection categories={[]} accounts={[]} />, host)
    const heading = host.querySelector('h2')!.parentElement!
    expect(heading.querySelector('button')).toBeNull()
    expect(byTestId('recurring-add-row')).toBeNull()

    // Opened, it remembers.
    ;(heading as HTMLElement).click()
    expect(byTestId('recurring-add-row')?.textContent?.trim()).toBe('Add recurring transaction')
    expect(localStorage.getItem('recurringListOpen')).toBe('1')
    dispose()
    dispose = render(() => <RecurringSection categories={[]} accounts={[]} />, host)
    expect(byTestId('recurring-add-row')).not.toBeNull()

    // Shut, it remembers that too.
    ;(host.querySelector('h2')!.parentElement as HTMLElement).click()
    expect(localStorage.getItem('recurringListOpen')).toBe('0')
    expect(byTestId('recurring-add-row')).toBeNull()
  })

  it('puts the subscription tools under the Bills tabs on the Subscriptions tab', async () => {
    await mount(PAGES[1])
    expect(byTestId('subscription-tools')).toBeNull()
    ;(byTestId('bills-tab-subscriptions') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(byTestId('subscription-tools')).not.toBeNull()
    })
    const tools = byTestId('subscription-tools')!
    expect(tools.querySelector('[data-test-id="scan-subscriptions-btn"]')).not.toBeNull()
    expect(tools.querySelector('[data-test-id="browse-catalog-btn"]')).not.toBeNull()
    // The header's top row: the title block, and nothing to press.
    const headerTop = byTestId('bills-header')!.parentElement!.parentElement!
    expect(headerTop.querySelectorAll('button')).toHaveLength(0)
  })
})
