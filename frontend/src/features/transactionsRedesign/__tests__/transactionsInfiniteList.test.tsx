/**
 * The Transactions list without pages to click through: it asks the server for one page at a
 * time (`GET /api/transactions?keyset=1`, shared/transactionPage.ts) as the end of the list nears.
 *
 * The "server" here cuts its pages with the shared selector both runtimes use, over invented rows,
 * and holds each answer until the test lets it go, so a test can see what is out at any moment.
 * jsdom lays nothing out, so the screen is window.innerHeight tall from the top of the list: a
 * tall screen wants more pages at once, a short one wants only the first.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { selectTransactionPage } from '../../../../../shared/transactionPage'
import { api } from '../../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { setPeriod } from '../../../core/periodStore'
import TransactionsRedesign from '../TransactionsRedesign'
import type { PageLookups, TransactionPageQuery } from '../../../../../shared/transactionPage'
import type { ConfirmOptions } from '../../../core/confirmStore'
import type { Transaction } from '../../../types/models'

vi.mock('../../../core/confirmStore', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  showConfirm: vi.fn(async (_message: unknown, options?: ConfirmOptions) => {
    await options?.onConfirm?.(() => {})
    return true
  }),
}))

let host: HTMLDivElement | undefined
let dispose: (() => void) | undefined

/** Invented entries, one a day going back from 28 November 2026: entry 1 is the newest. */
function ledger(n: number): Transaction[] {
  return Array.from({ length: n }, (_, i) => {
    const id = i + 1
    const date = new Date(Date.UTC(2026, 10, 28 - i)).toISOString().slice(0, 10)
    return {
      id,
      profile_id: 1,
      description: `Sample entry ${id}`,
      type: id % 10 === 0 ? 'income' : 'expense',
      amount: 5 + (id % 7),
      amount_local: 5 + (id % 7),
      currency: 'EUR',
      exchange_rate: 1,
      date,
      account_id: null,
      transfer_account_id: null,
      category_id: null,
      category_name: null,
      category_color: null,
      reconciled: false,
      tags: [],
    } as unknown as Transaction
  })
}

const GROCERIES = { id: 7, name: 'Groceries', type: 'expense', color: '#228855', profile_id: 1 }

const lookups: PageLookups<Transaction> = {
  activeProfileId: 1,
  categoryOf: (row) => (row.category_id === GROCERIES.id ? GROCERIES : undefined),
  accountName: () => undefined,
  tagsOf: () => [],
  nettedGroups: new Set(),
}

interface Asked {
  query: TransactionPageQuery
  answer: (fail?: boolean) => void
}

let rows: Transaction[] = []
let everyRow: ReturnType<typeof vi.spyOn>
let asked: Asked[] = []
let out = 0
let mostOut = 0
let holding = true

function serve() {
  vi.spyOn(api, 'getTransactionPage').mockImplementation(
    (query: TransactionPageQuery) =>
      new Promise((resolve, reject) => {
        out += 1
        mostOut = Math.max(mostOut, out)
        const answer = (fail = false) => {
          out -= 1
          if (fail) reject(new Error('offline'))
          else resolve(selectTransactionPage(rows, query, lookups, 'EUR'))
        }
        if (holding) asked.push({ query, answer })
        else answer()
      })
  )
}

const flush = () => new Promise((r) => setTimeout(r, 0))

/** Let the oldest held answer go, and the page take it in. */
async function answerNext(fail = false) {
  const next = asked.shift()
  expect(next, 'a request is out').toBeDefined()
  next!.answer(fail)
  await flush()
  await flush()
}

const shownRows = () => host!.querySelectorAll('[data-test-id="transactions-row"]')
const descriptions = () =>
  Array.from(shownRows()).map(
    (row) => row.querySelector('[data-test-id="transactions-cell-description"]')?.textContent ?? ''
  )
const byTestId = (id: string) => host!.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const selectionCount = () =>
  byTestId('bulk-action-bar')?.querySelector('span')?.textContent?.trim() ?? null

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  setProfiles([{ id: 1, name: 'Sample Personal', created_at: '2026-01-01' }] as never)
  setCurrentProfile({ id: 1, name: 'Sample Personal', created_at: '2026-01-01' } as never)
  setPeriod({ mode: 'range', year: 2026, preset: 'all' })
  setPage('transactions')
  window.history.replaceState(null, '', '#transactions')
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
  vi.spyOn(api, 'getCategories').mockResolvedValue([])
  vi.spyOn(api, 'getAccounts').mockResolvedValue([])
  vi.spyOn(api, 'getTags').mockResolvedValue([])
  vi.spyOn(api, 'getRecurring').mockResolvedValue([])
  // The whole list is never read: a test that sees this called has fallen back to the old server.
  everyRow = vi
    .spyOn(api, 'getTransactions')
    .mockRejectedValue(new Error('the whole list was read'))
  rows = ledger(400)
  asked = []
  out = 0
  mostOut = 0
  holding = true
  serve()
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  window.history.replaceState(null, '', '#transactions')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  setCurrentProfile(null)
  setProfiles([])
})

async function mount(screen: number) {
  vi.stubGlobal('innerHeight', screen)
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <TransactionsRedesign />, host)
  await flush()
}

describe('the list loads as it is read, a page at a time', () => {
  it('asks for the first page with the totals, and no page after it until the end nears', async () => {
    await mount(800)
    expect(asked).toHaveLength(1)
    expect(asked[0]!.query).toMatchObject({ limit: 50, withSummary: true, sort: 'date' })
    expect(asked[0]!.query.cursor).toBeUndefined()
    await answerNext()

    expect(descriptions()[0]).toBe('Sample entry 1')
    // 50 rows reach far past a short screen and a screen and a half below it: nothing more yet.
    expect(asked).toHaveLength(0)
    expect(byTestId('tx-kpi-entries')?.textContent).toContain('400')
    expect(everyRow).not.toHaveBeenCalled()
  })

  it('has one request out at a time, and carries on from the last row it holds', async () => {
    // A screen tall enough to want several pages at once.
    await mount(6000)
    await answerNext()
    expect(asked).toHaveLength(1)
    const second = asked[0]!.query
    expect(second.cursor).toBeTruthy()
    expect(second.withSummary).toBeUndefined()

    // However often the screen asks while it is out, nothing else is sent.
    window.dispatchEvent(new Event('scroll'))
    window.dispatchEvent(new Event('resize'))
    await flush()
    expect(asked).toHaveLength(1)

    await answerNext()
    expect(asked).toHaveLength(1)
    await answerNext()
    expect(mostOut).toBe(1)
    // Each page started after the one before it ended: no row twice, none skipped.
    holding = false
    while (asked.length > 0) await answerNext()
    await flush()
    const ids = descriptions().map((d) => Number(d.replace('Sample entry ', '')))
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual([...ids].sort((a, b) => a - b))
  })

  it('shows placeholder rows where the next page will go, while it is on its way', async () => {
    await mount(6000)
    await answerNext()
    expect(asked).toHaveLength(1)
    expect(host!.querySelectorAll('[data-test-id="transactions-skeleton"]')).toHaveLength(3)
    expect(byTestId('transactions-table')?.querySelector('table')?.getAttribute('aria-busy')).toBe(
      'true'
    )
  })

  it('says it loaded more, politely, without moving focus', async () => {
    await mount(6000)
    await answerNext()
    const focused = document.activeElement
    await answerNext()
    expect(byTestId('transactions-live')?.textContent).toBe('Loaded 50 more entries.')
    expect(byTestId('transactions-live')?.getAttribute('aria-live')).toBe('polite')
    expect(document.activeElement).toBe(focused)
  })

  it('offers Retry where a page failed to load, and asks for it again only then', async () => {
    await mount(6000)
    await answerNext()
    await answerNext(true)
    const failed = byTestId('transactions-load-more-failed')
    expect(failed?.textContent).toContain("Couldn't load more entries.")
    // A failure is not retried behind the person's back.
    window.dispatchEvent(new Event('scroll'))
    await flush()
    expect(asked).toHaveLength(0)

    failed!.querySelector('button')!.click()
    await flush()
    expect(asked).toHaveLength(1)
    await answerNext()
    expect(byTestId('transactions-load-more-failed')).toBeNull()
    expect(shownRows().length).toBeGreaterThan(50)
  })

  it('says where the list ends, with how many entries it has', async () => {
    rows = ledger(30)
    await mount(800)
    await answerNext()
    expect(byTestId('transactions-list-end')?.textContent).toBe('30 entries')
    expect(host!.querySelectorAll('[data-test-id="transactions-skeleton"]')).toHaveLength(0)
  })

  it('renders a bounded number of rows, however many it holds', async () => {
    rows = ledger(2000)
    holding = false
    await mount(800)
    await flush()
    await flush()
    // The first page holds 50; a short screen renders the rows near it, not all of them.
    expect(shownRows().length).toBeGreaterThan(10)
    expect(shownRows().length).toBeLessThan(40)
  })
})

describe('a new filter starts the list over', () => {
  it('ignores what the request for the old filter answers', async () => {
    await mount(800)
    // The first page of every entry is still out when the person picks Income.
    const income = Array.from(host!.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'Income'
    )!
    income.click()
    await flush()
    expect(asked).toHaveLength(2)
    expect(asked[1]!.query.type).toBe('income')

    // The old answer comes back last of all: it is not shown.
    const [old, current] = asked
    asked = []
    current!.answer()
    await flush()
    await flush()
    old!.answer()
    await flush()
    await flush()

    expect(descriptions().length).toBeGreaterThan(0)
    expect(descriptions().every((d) => Number(d.replace('Sample entry ', '')) % 10 === 0)).toBe(
      true
    )
  })
})

describe('select all', () => {
  it('picks the loaded rows, never every match, and a bulk delete sends exactly those', async () => {
    const remove = vi.spyOn(api, 'bulkDeleteTransactions').mockResolvedValue(undefined)
    await mount(800)
    await answerNext()

    const all = host!.querySelector<HTMLInputElement>(
      'thead input[type=checkbox][aria-label="Select all loaded transactions"]'
    )!
    all.checked = true
    all.dispatchEvent(new Event('change', { bubbles: true }))
    await flush()
    // 400 match; 50 are loaded, and those are what is selected.
    expect(selectionCount()).toBe('50 selected')

    byTestId('bulk-more')!.click()
    document.querySelector<HTMLElement>('[data-test-id="bulk-delete-btn"]')!.click()
    await vi.waitFor(() => {
      expect(remove).toHaveBeenCalled()
    })
    const sent = remove.mock.calls[0]![0]
    expect(sent).toHaveLength(50)
    expect([...sent].sort((a, b) => a - b)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1))
  })
})

describe('an old link with ?page=', () => {
  it('opens the list at its top, without an error', async () => {
    window.history.replaceState(null, '', '#transactions?page=7')
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    await mount(800)
    await answerNext()
    expect(asked).toHaveLength(0)
    expect(descriptions()[0]).toBe('Sample entry 1')
    expect(errors).not.toHaveBeenCalled()
  })
})

describe('Auto-categorize over the list it reads', () => {
  const openAutoCategorize = () => {
    byTestId('tx-tools')!.click()
    document.querySelector<HTMLElement>('[data-test-id="auto-categorize-btn"]')!.click()
  }

  it('says that its read failed, not that nothing is left, and reads again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // The suggestions are still out: the failed read does not wait for them.
    let answerMappings: (rows: never[]) => void = () => {}
    vi.spyOn(api, 'getCategoryMappings').mockImplementation(
      () => new Promise((resolve) => (answerMappings = resolve))
    )
    await mount(800)
    await answerNext()
    openAutoCategorize()
    await flush()
    const modal = byTestId('auto-cat-modal')!
    expect(asked[0]!.query.uncategorised).toBe(true)
    expect(modal.textContent).toContain('Loading the entries…')
    await answerNext(true)
    expect(byTestId('auto-cat-failed')?.textContent).toBe("Couldn't load the entries")
    expect(byTestId('auto-cat-nothing')).toBeNull()

    byTestId('auto-cat-retry')!.click()
    await flush()
    expect(byTestId('auto-cat-failed')).toBeNull()
    await answerNext()
    answerMappings([])
    await flush()
    expect(byTestId('auto-cat-count')?.textContent).toBe('400 entries without a category')
  })

  it('drops each entry that saved, so a second Apply sends only what failed', async () => {
    holding = false
    // Six uncategorised entries among filed ones.
    rows = ledger(60).map((row, i) => (i < 6 ? row : { ...row, category_id: GROCERIES.id }))
    vi.spyOn(api, 'getCategories').mockResolvedValue([GROCERIES] as never)
    vi.spyOn(api, 'getCategoryMappings').mockResolvedValue([] as never)
    const refused = new Set<number>()
    const update = vi.spyOn(api, 'updateTransaction').mockImplementation((id: number) => {
      // Entries 2 and 4 do not save the first time.
      if ((id === 2 || id === 4) && !refused.has(id)) {
        refused.add(id)
        return Promise.reject(new Error('offline'))
      }
      return Promise.resolve({} as never)
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await mount(800)
    await flush()
    openAutoCategorize()
    await flush()
    await flush()
    const picks = () =>
      host!.querySelectorAll<HTMLSelectElement>('[data-test-id="auto-cat-manual-select"]')
    expect(picks()).toHaveLength(6)
    for (const pick of picks()) {
      pick.value = String(GROCERIES.id)
      pick.dispatchEvent(new Event('input', { bubbles: true }))
      pick.dispatchEvent(new Event('change', { bubbles: true }))
    }
    await flush()
    byTestId('auto-cat-apply')!.click()
    await flush()
    await flush()
    expect(update).toHaveBeenCalledTimes(6)
    // The four that saved leave the list; the two that did not stay, still picked.
    expect(picks()).toHaveLength(2)
    update.mockClear()
    byTestId('auto-cat-apply')!.click()
    await flush()
    await flush()
    expect(update.mock.calls.map((call) => call[0]).sort()).toEqual([2, 4])
  })
})
