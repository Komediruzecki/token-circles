/**
 * The header add buttons and the add button at the bottom right (core/orbitAdd.ts,
 * headerAddsShown). With the add button there, no page draws an add in its header: the button's fan
 * offers them instead under the same test ids. If the add button's chunk fails to load, every page
 * draws its add in its header again, so nothing becomes impossible to add.
 *
 * The pages are the ones the app ships, from the router's own `pages` map (frontend/src/router.tsx).
 * Each is rendered whole against the local-first router on fake-indexeddb, with one profile and
 * nothing in it, so what is checked is what a person with an empty profile sees.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { billForm } from '../../../../shared/contract/scenarios/bills'
import { BANK_IMPORT_HASH } from '../../../../shared/importRoute'
import { apiPost } from '../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setOrbitAddFailed } from '../../core/orbitAdd'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'
import { pages } from '../../router'
import type { PageComponent, PageName } from '../../types/models'

interface PageCase {
  readonly page: PageName
  /** Whether the page has drawn its header. */
  readonly ready: (host: HTMLElement) => boolean
  /** The header add, found in the page. */
  readonly add: (host: HTMLElement) => Element | null
  /**
   * What shows once the page's first answers are in, for an empty profile. With the add button's
   * chunk failed the header add is there by then, so its absence after this sign means something.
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
    ready: shows('transactions-header'),
    add: testId('add-transaction-btn'),
    drawn: shows('transactions-empty'),
  },
  {
    page: 'bills',
    ready: shows('bills-header'),
    add: testId('add-bill-btn'),
    drawn: shows('bills-empty'),
  },
  {
    page: 'accounts',
    ready: shows('accounts-header'),
    add: testId('add-account-btn'),
    drawn: shows('accounts-empty'),
  },
  {
    page: 'categories',
    ready: shows('categories-header'),
    add: testId('add-category-btn'),
    drawn: shows('categories-empty'),
  },
  {
    page: 'goals',
    ready: shows('goals-header'),
    add: testId('add-goal-btn'),
    drawn: shows('goals-empty'),
  },
  {
    page: 'loans',
    ready: shows('loans-header'),
    add: testId('add-loan-btn'),
    drawn: shows('loans-empty'),
  },
  {
    page: 'housing',
    ready: shows('housing-header'),
    add: testId('add-housing-btn'),
    drawn: shows('housing-empty'),
  },
  {
    page: 'portfolio',
    ready: shows('portfolio-header'),
    add: testId('add-holding-btn'),
    drawn: shows('portfolio-empty'),
  },
  {
    page: 'retirement',
    ready: shows('retirement-header'),
    add: testId('add-retirement-goal-btn'),
    drawn: shows('retirement-summary'),
  },
  {
    page: 'tags',
    // Its title is an h1 with the add button there and the h2 it always was without it.
    ready: (host) =>
      host.querySelector('[data-tour="tags-header"]')?.textContent?.trim() === 'Tags',
    // The one header add without a test id: found by its words, as a person finds it.
    add: (host) =>
      Array.from(host.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === '+ New tag'
      ) ?? null,
    drawn: says('No tags yet'),
  },
  {
    page: 'budgets',
    ready: shows('budgets-header'),
    add: testId('budgets-add-allocation-btn'),
    drawn: shows('budgets-empty'),
  },
]

/** The page the app ships under `page`: the router's own entry. */
const shipped = (page: PageName) =>
  pages[page] as PageComponent & { preload: () => Promise<unknown> }

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  // Paid here, not in the first test: the pages and the router are heavy imports.
  await Promise.all([
    ...PAGES.map((p) => shipped(p.page).preload()),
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
  setOrbitAddFailed(false)
  vi.unstubAllGlobals()
})

const byTestId = (id: string) => host.querySelector(`[data-test-id="${id}"]`)

async function mount(p: Pick<PageCase, 'page' | 'ready'>): Promise<void> {
  setPage(p.page)
  const Page = shipped(p.page)
  await Page.preload()
  dispose = render(() => <Page />, host)
  await vi.waitFor(() => {
    expect(p.ready(host)).toBe(true)
  })
}

/** Until the page's first answers are drawn. */
async function untilDrawn(drawn: (host: HTMLElement) => boolean): Promise<void> {
  await vi.waitFor(() => {
    expect(drawn(host)).toBe(true)
  })
}

/** The Recurring Transactions strip on the shipped Transactions page. */
const recurringToggle = () =>
  byTestId('recurring-strip')!.querySelector<HTMLButtonElement>('button[aria-expanded]')!

describe('when the OrbitAdd chunk fails to load (header fallback)', () => {
  beforeEach(() => {
    setOrbitAddFailed(true)
  })

  for (const p of PAGES) {
    it(`draws ${p.page}'s add in its header, there by the time its first answers are`, async () => {
      await mount(p)
      await untilDrawn(p.drawn)
      expect(p.add(host)).not.toBeNull()
    })
  }

  it('opens the entry form from the Transactions empty state, as no quick entry is there', async () => {
    await mount(PAGES[0])
    await untilDrawn(PAGES[0].drawn)
    ;(byTestId('transactions-empty-add') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(byTestId('tx-detail-drawer')).not.toBeNull()
    })
  })

  it('keeps the Recurring list shut, and does not remember it on this device', async () => {
    localStorage.setItem('recurringListOpen', '1')
    await mount(PAGES[0])
    await vi.waitFor(() => {
      expect(byTestId('recurring-strip')).not.toBeNull()
    })
    expect(recurringToggle().getAttribute('aria-expanded')).toBe('false')
    expect(byTestId('recurring-add-row')).toBeNull()
    recurringToggle().click()
    expect(byTestId('recurring-add-row')?.textContent?.trim()).toBe('Add recurring transaction')
    expect(localStorage.getItem('recurringListOpen')).toBe('1')
    recurringToggle().click()
    expect(localStorage.getItem('recurringListOpen')).toBe('1')
  })
})

describe('with the default OrbitAdd button', () => {
  beforeEach(() => {
    setOrbitAddFailed(false)
  })

  for (const p of PAGES) {
    it(`draws no add in ${p.page}'s header, with its first answers drawn`, async () => {
      await mount(p)
      await untilDrawn(p.drawn)
      expect(p.add(host)).toBeNull()
    })
  }

  it("puts Transactions' three dots at the end of the filter row, Auto-categorize first in them, and draws no Reconcile", async () => {
    await mount(PAGES[0])
    const dots = byTestId('tx-tools') as HTMLButtonElement
    expect(dots.getAttribute('aria-label')).toBe('More for Transactions')
    expect(byTestId('filter-bar')!.contains(dots)).toBe(true)
    expect(byTestId('transactions-header')!.contains(dots)).toBe(false)
    dots.click()
    const items = [...document.querySelectorAll('[data-test-id="tx-tools-list"] [role="menuitem"]')]
    expect(items.map((item) => item.textContent?.trim())).toEqual([
      'Auto-categorize',
      'Mark all as reconciled',
    ])
    expect(byTestId('filter-clear')?.textContent?.trim()).toBe('Clear filters')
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

  it('opens the Recurring list as this device left it, and remembers it', async () => {
    await mount(PAGES[0])
    await vi.waitFor(() => {
      expect(byTestId('recurring-strip')).not.toBeNull()
    })
    expect(recurringToggle().getAttribute('aria-expanded')).toBe('false')
    expect(byTestId('recurring-add-row')).toBeNull()

    // Opened, it remembers.
    recurringToggle().click()
    expect(byTestId('recurring-add-row')?.textContent?.trim()).toBe('Add recurring transaction')
    expect(localStorage.getItem('recurringListOpen')).toBe('1')
    dispose!()
    dispose = undefined
    await mount(PAGES[0])
    await vi.waitFor(() => {
      expect(byTestId('recurring-add-row')).not.toBeNull()
    })

    // Shut, it remembers that too.
    recurringToggle().click()
    expect(localStorage.getItem('recurringListOpen')).toBe('0')
    expect(byTestId('recurring-add-row')).toBeNull()
  })

  it('puts the subscription tools under the Bills tabs on the Subscriptions tab only', async () => {
    await apiPost('/api/bills', billForm({ name: 'Sample Water' }))
    await mount(PAGES[1])
    await vi.waitFor(() => {
      expect(host.textContent).toContain('Sample Water')
    })
    expect(byTestId('subscription-tools')).toBeNull()
    ;(byTestId('bills-tab-subscriptions') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(byTestId('subscription-tools')).not.toBeNull()
    })
    const tools = byTestId('subscription-tools')!
    expect(tools.querySelector('[data-test-id="scan-subscriptions-btn"]')).not.toBeNull()
    expect(tools.querySelector('[data-test-id="browse-catalog-btn"]')).not.toBeNull()
    // None of them sits in the page header.
    const header = byTestId('bills-header')!.closest('header') ?? byTestId('bills-header')!
    expect(header.contains(tools)).toBe(false)
  })
})
