/**
 * The bank's payments never hold the Loans page. Each card's "Paid this month" line and the loan's
 * page read them, and those reads used to suspend the page: "Loading..." took the place of
 * everything until they answered, on every visit and every way back to the list, and for good when
 * one never did. Real local-first router on fake-indexeddb, with chosen reads held back. Invented
 * names and amounts. Today is 18 December 2026.
 */
import { Suspense } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiPost } from '../../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'

/** Paths whose read waits, and the reads that were asked. */
let held: RegExp | null = null
let release: (() => void)[] = []
let asked: string[] = []

vi.mock('../../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  return {
    ...original,
    apiGet: async (path: string, ...rest: unknown[]) => {
      asked.push(path)
      if (held?.test(path)) await new Promise<void>((resolve) => release.push(resolve))
      return (original.apiGet as (...args: unknown[]) => Promise<unknown>)(path, ...rest)
    },
  }
})

let host: HTMLDivElement
let dispose: (() => void) | undefined
const q = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const all = (id: string) => [...host.querySelectorAll<HTMLElement>(`[data-test-id="${id}"]`)]
const PROFILE = { profileId: 1 }

/** How many times the page's place was taken by its loader. */
let loaders = 0
let watch: MutationObserver | undefined

async function seedLoan(name: string, day: string) {
  const loan = await apiPost<{ id: number }>(
    '/api/loans',
    { name, principal: 21000, interest_rate: 4, term_months: 48, start_date: '2026-03-06' },
    PROFILE
  )
  const bill = await apiPost<{ id: number }>(
    '/api/bills',
    {
      name,
      amount: 474,
      dueDate: '2026-12-06',
      day_of_month: 6,
      frequency: 'monthly',
      type: 'bill',
      loan_id: loan.id,
    },
    PROFILE
  )
  const tx = await apiPost<{ id: number }>(
    '/api/transactions',
    { description: 'SAMPLE BANK RATA 0042', amount: 474, type: 'expense', date: day },
    PROFILE
  )
  await apiPost(`/api/bills/${String(bill.id)}/mark-paid`, { transactionId: tx.id }, PROFILE)
  return { loanId: loan.id, billId: bill.id }
}

async function mountLoans() {
  history.replaceState(null, '', '#loans')
  setPage('loans')
  const { default: Loans } = await import('../../Loans')
  loaders = 0
  dispose = render(
    () => (
      <Suspense fallback={<p data-test-id="page-loader">Loading...</p>}>
        <Loans />
      </Suspense>
    ),
    host
  )
  watch = new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes)
        if ((node as HTMLElement).dataset?.testId === 'page-loader') loaders += 1
  })
  watch.observe(host, { childList: true, subtree: true })
}

beforeAll(async () => {
  await import('../../../core/storage/localApiRouter')
  await import('../../Loans')
}, 120_000)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 18, 12))
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  held = null
  release = []
  asked = []
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  watch?.disconnect()
  dispose?.()
  dispose = undefined
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the Loans page while the bank’s payments are read', () => {
  it('draws the cards after a second even when that read never answers, and adds the line when it does', async () => {
    const { billId } = await seedLoan('Sample van loan', '2026-12-06')
    held = new RegExp(`/api/bills/${String(billId)}/payments`)
    await mountLoans()
    await vi.waitFor(
      () => {
        expect(all('loans-item')).toHaveLength(1)
      },
      { timeout: 3000 }
    )
    expect(q('loan-payment-status')).toBeNull()
    expect(q('page-loader')).toBeNull()
    held = null
    for (const go of release) go()
    await vi.waitFor(() => {
      expect(q('loan-payment-status')?.textContent).toBe('Paid this month · 6 Dec')
    })
    expect(loaders).toBe(0)
  })

  it('has each line with its card, and never swaps the page on the way to a loan and back', async () => {
    await seedLoan('Sample van loan', '2026-12-06')
    await seedLoan('Sample boat loan', '2026-12-07')
    /** What the list's cards said when they were first drawn. */
    let first: string[] | null = null
    const lines = () => all('loan-payment-status').map((line) => line.textContent ?? '')
    await mountLoans()
    const drawn = new MutationObserver(() => {
      if (first === null && all('loans-item').length > 0) first = lines().sort()
    })
    drawn.observe(host, { childList: true, subtree: true })
    await vi.waitFor(() => {
      expect(all('loans-item')).toHaveLength(2)
    })
    expect(first).toEqual(['Paid this month · 6 Dec', 'Paid this month · 7 Dec'])

    // Nothing written since: the loan's page and the way back ask for nothing again.
    asked = []
    q('loans-item-name')!.click()
    await vi.waitFor(() => {
      expect(q('loan-payment-panel')).not.toBeNull()
    })
    first = null
    window.location.hash = '#loans'
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    await vi.waitFor(() => {
      expect(all('loans-item')).toHaveLength(2)
    })
    expect(first).toEqual(['Paid this month · 6 Dec', 'Paid this month · 7 Dec'])
    expect(asked.filter((path) => path.endsWith('/payments'))).toEqual([])
    drawn.disconnect()
    expect(loaders).toBe(0)
  })
})
