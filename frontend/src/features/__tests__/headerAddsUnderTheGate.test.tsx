/**
 * The header add buttons and the redesign gate (core/orbitAdd.ts, headerAddsShown). Closed, every
 * page draws its add in its header as it always has; open, none does, and the add button's fan
 * offers them instead under the same test ids. What sat beside an add moves to the row it acts on.
 *
 * Each page is rendered whole against the local-first router on fake-indexeddb, with one profile
 * and nothing in it, so what is checked is what a person with an empty profile sees.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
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
  /** What shows once the page has drawn its header. */
  readonly ready: string
  /** The header add's test id. */
  readonly add: string
}

const PAGES: readonly PageCase[] = [
  {
    page: 'transactions',
    load: () => import('../Transactions'),
    ready: 'transactions-header',
    add: 'add-transaction-btn',
  },
  { page: 'bills', load: () => import('../Bills'), ready: 'bills-header', add: 'add-bill-btn' },
  {
    page: 'accounts',
    load: () => import('../Accounts'),
    ready: 'accounts-header',
    add: 'add-account-btn',
  },
  {
    page: 'categories',
    load: () => import('../Categories'),
    ready: 'categories-header',
    add: 'add-category-btn',
  },
  { page: 'goals', load: () => import('../Goals'), ready: 'goals-header', add: 'add-goal-btn' },
  { page: 'loans', load: () => import('../Loans'), ready: 'loans-header', add: 'add-loan-btn' },
  {
    page: 'housing',
    load: () => import('../Housing'),
    ready: 'housing-header',
    add: 'add-housing-btn',
  },
  {
    page: 'portfolio',
    load: () => import('../Portfolio'),
    ready: 'portfolio-header',
    add: 'add-holding-btn',
  },
  {
    page: 'retirement',
    load: () => import('../Retirement'),
    ready: 'retirement-header',
    add: 'add-retirement-goal-btn',
  },
]

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  // Paid here, not in the first test: the pages and the router are heavy imports.
  await Promise.all([
    ...PAGES.map((p) => p.load()),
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

async function mount(p: PageCase): Promise<void> {
  setPage(p.page)
  const { default: Page } = await p.load()
  dispose = render(() => <Page />, host)
  await vi.waitFor(() => {
    expect(byTestId(p.ready)).not.toBeNull()
  })
}

describe('with the redesign gate closed', () => {
  beforeEach(() => {
    gate.open = false
  })

  for (const p of PAGES) {
    it(`draws ${p.page}'s add in its header`, async () => {
      await mount(p)
      await vi.waitFor(() => {
        expect(byTestId(p.add)).not.toBeNull()
      })
    })
  }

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
    it(`draws no add in ${p.page}'s header`, async () => {
      await mount(p)
      // Long enough for the page's first answers to be drawn.
      await new Promise((r) => setTimeout(r, 50))
      expect(byTestId(p.add)).toBeNull()
    })
  }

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
    expect(window.location.hash).toBe('#import/bank')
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
