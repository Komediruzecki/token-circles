/**
 * "Show" after a link: Month by month at the payments just linked. The page is the real one over
 * the browser-only router (fake IndexedDB): an address with `show` marks the months a run pays and
 * puts focus on the first, opens Linked at a payment that pays no month, and is gone once done.
 * Invented names and amounts. Today is 18 December 2026.
 */
import { createEffect, createRoot, untrack } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiDelete, apiPost } from '../../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { removeToast, toasts } from '../../../core/toastStore'
import { showPayments } from '../loanRoute'
import type { LoanPaymentRole } from '../../../../../shared/loanHistory/types'

const PROFILE = { profileId: 1 }
const PLAN = 460.59

let host: HTMLDivElement
let dispose: (() => void) | undefined
let scrolled: { on: string | null; block: unknown }[] = []

const q = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const all = (id: string) => [...host.querySelectorAll<HTMLElement>(`[data-test-id="${id}"]`)]
/** The due day of each marked row of the schedule, as written. */
const marked = () =>
  all('loans-schedule-row')
    .filter((row) => row.dataset.shown !== undefined)
    .map((row) => row.children[1]!.textContent)

/** What the Paid cell in focus says: the cell keeps focus while its button is drawn again. */
const focused = () =>
  document.activeElement?.getAttribute('data-test-id') === 'loans-schedule-paid'
    ? document.activeElement.querySelector('button')?.getAttribute('aria-label')
    : null

beforeAll(async () => {
  await import('../../Loans')
  await import('../../../core/storage/localApiRouter')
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
  await db.put('settings', { key: 'currency', value: 'EUR' })
  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  setPage('loans')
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
  scrolled = []
  Element.prototype.scrollIntoView = function (this: Element, options?: unknown) {
    const { block } = (options ?? {}) as { block?: unknown }
    scrolled.push({ on: this.getAttribute('data-test-id'), block })
  }
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function addLoan(fields: Record<string, unknown> = {}): Promise<number> {
  const added = await apiPost<{ id: number }>(
    '/api/loans',
    {
      name: 'Sample van loan',
      principal: 20000,
      interest_rate: 5,
      term_months: 48,
      start_date: '2025-03-05',
      ...fields,
    },
    PROFILE
  )
  return added.id
}

async function charge(date: string, amount = PLAN): Promise<number> {
  const added = await apiPost<{ id: number }>(
    '/api/transactions',
    { description: 'NORDLICHT BANK RATA 7731', amount, type: 'expense', date },
    PROFILE
  )
  return added.id
}

/** Links each charge to its due date as one run, and answers the run's id. */
async function run(
  loan: number,
  links: { id: number | null; due: string; amount?: number; role?: LoanPaymentRole }[]
): Promise<string> {
  const { run_id } = await apiPost<{ run_id: string }>(
    `/api/loans/${String(loan)}/payments`,
    {
      links: links.map((l) => ({
        transaction_id: l.id,
        due_date: l.due,
        role: l.role ?? 'installment',
        amount: l.amount ?? PLAN,
        found_by: 'person',
      })),
    },
    PROFILE
  )
  return run_id
}

async function open(hash: string) {
  const { default: Loans } = await import('../../Loans')
  history.replaceState(null, '', hash)
  dispose = render(() => <Loans />, host)
  await vi.waitFor(() => {
    expect(window.location.hash).not.toContain('show=')
  })
  await vi.waitFor(() => {
    expect(q('loans-schedule-table')).not.toBeNull()
  })
}

const three = async (loan: number) =>
  run(loan, [
    { id: await charge('2025-05-05'), due: '2025-05-05' },
    { id: await charge('2025-06-05'), due: '2025-06-05' },
    { id: await charge('2025-07-07'), due: '2025-07-05' },
  ])

describe('the payments an address asks for', () => {
  it("marks a run's months, puts focus on the first Paid cell, and leaves the address", async () => {
    const loan = await addLoan()
    await run(loan, [{ id: await charge('2025-03-05'), due: '2025-03-05' }])
    const shown = await three(loan)
    await open(`#loans/${String(loan)}/schedule?show=${shown}`)
    expect(marked()).toEqual(['5 May 2025', '5 Jun 2025', '5 Jul 2025'])
    expect(focused()).toBe('Paid on 5 May 2025, due 5 May 2025')
    expect(scrolled.at(-1)).toEqual({ on: 'loans-schedule-paid', block: 'center' })
    expect(window.location.hash).toBe(`#loans/${String(loan)}/schedule`)
  })

  it('finds the month one transaction pays, also one paid on the loan bill', async () => {
    const loan = await addLoan()
    await three(loan)
    const id = await charge('2025-08-05')
    const bill = await apiPost<{ id: number }>(
      '/api/bills',
      {
        name: 'Sample van loan',
        amount: PLAN,
        dueDate: '2025-08-05',
        day_of_month: 5,
        frequency: 'monthly',
        type: 'bill',
        loan_id: loan,
      },
      PROFILE
    )
    await apiPost(`/api/bills/${String(bill.id)}/mark-paid`, { transactionId: id }, PROFILE)
    await open(`#loans/${String(loan)}/schedule?show=${String(id)}`)
    expect(marked()).toEqual(['5 Aug 2025'])
    expect(focused()).toBe('Paid on 5 Aug 2025, due 5 Aug 2025')
  })

  it('opens Linked at a payment that pays no month', async () => {
    const loan = await addLoan()
    await three(loan)
    const fee = await charge('2025-06-12', 24.5)
    await run(loan, [{ id: fee, due: '2025-06-12', amount: 24.5, role: 'fee' }])
    await open(`#loans/${String(loan)}/schedule?show=${String(fee)}`)
    expect(marked()).toEqual([])
    const rows = all('loan-review-run')
    expect(rows).toHaveLength(2)
    expect(rows.map((row) => row.dataset.shown !== undefined)).toEqual([true, false])
    expect(document.activeElement).toBe(
      rows[0]!.querySelector('[data-test-id="loan-review-run-title"]')
    )
    // Its date stays whole on a narrow line.
    expect(document.activeElement?.textContent).toBe('Fee, 12\u00a0Jun\u00a02025')
    expect(scrolled.at(-1)).toEqual({ on: 'loan-review-run', block: 'center' })
  })

  it('marks the row of the interim interest, with Linked left closed', async () => {
    const loan = await addLoan({ payout_date: '2025-01-20' })
    const id = await charge('2025-03-04', 119.44)
    await run(loan, [{ id, due: '2025-03-04', amount: 119.44, role: 'interim' }])
    await open(`#loans/${String(loan)}/schedule?show=${String(id)}`)
    expect(marked()).toEqual([])
    expect(q('loans-schedule-interim')!.dataset.shown).toBe('')
    expect(document.activeElement).toBe(q('loans-schedule-interim-paid'))
    expect(q('loan-review-runs-open')!.getAttribute('aria-expanded')).toBe('false')
  })

  it('drops the marks on another tab, and marks nothing for a run taken back', async () => {
    const loan = await addLoan()
    const shown = await three(loan)
    await open(`#loans/${String(loan)}/schedule?show=${shown}`)
    expect(marked()).toHaveLength(3)
    q('loans-tab-costs')!.click()
    await vi.waitFor(() => {
      expect(q('loans-schedule-table')).toBeNull()
    })
    q('loans-tab-schedule')!.click()
    await vi.waitFor(() => {
      expect(all('loans-schedule-row').length).toBeGreaterThan(0)
    })
    expect(marked()).toEqual([])

    dispose!()
    dispose = undefined
    await apiDelete(`/api/loans/${String(loan)}/payments/runs/${shown}`, PROFILE)
    const before = document.activeElement
    await open(`#loans/${String(loan)}/schedule?show=${shown}`)
    expect(marked()).toEqual([])
    expect(document.activeElement).toBe(before)
  })
})

describe('Show, pressed on the page', () => {
  /** The loan's page with three found payments, on `tab`. */
  async function page(tab: string) {
    const loan = await addLoan()
    for (const date of ['2025-05-05', '2025-06-05', '2025-07-07']) await charge(date)
    await run(loan, [{ id: await charge('2025-03-05'), due: '2025-03-05' }])
    const { default: Loans } = await import('../../Loans')
    history.replaceState(null, '', `#loans/${String(loan)}/${tab}`)
    dispose = render(() => <Loans />, host)
    return loan
  }

  it('marks the months just linked, once the history has them, and Back still leaves the page', async () => {
    const loan = await page('schedule')
    await vi.waitFor(() => {
      expect(q('loan-review-found-link')).not.toBeNull()
    })
    const entries = history.length
    // Pressed as the toast comes, before the history read after the write can be there.
    const stopFollowing = createRoot((stop) => {
      createEffect(() => {
        const toast = toasts().at(-1)
        if (toast?.also) {
          untrack(toast.also.onClick)
          removeToast(toast.id)
        }
      })
      return stop
    })
    q('loan-review-found-link')!.click()
    await vi.waitFor(() => {
      expect(marked()).toEqual(['5 May 2025', '5 Jun 2025', '5 Jul 2025'])
    })
    await vi.waitFor(() => {
      expect(focused()).toBe('Paid on 5 May 2025, due 5 May 2025')
    })
    expect(window.location.hash).toBe(`#loans/${String(loan)}/schedule`)
    expect(history.length).toBe(entries)
    stopFollowing()
  })

  it('is one step from another tab, so Back returns there', async () => {
    const loan = await page('costs')
    await vi.waitFor(() => {
      expect(q('loans-tab-costs')?.getAttribute('aria-selected')).toBe('true')
    })
    const entries = history.length
    const shown = await three(loan)
    showPayments(loan, { run: shown })
    await vi.waitFor(() => {
      expect(marked()).toEqual(['5 May 2025', '5 Jun 2025', '5 Jul 2025'])
    })
    expect(history.length).toBe(entries + 1)
  })
})
