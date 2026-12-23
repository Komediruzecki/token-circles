/**
 * Bills opens at once: its header, tabs and strip stand while its reads are out.
 *
 * The page waited as a whole for the bills, the categories and Payments to check: "Loading..." and
 * nothing else, for up to two seconds on a slow phone. Its figures are bars until the bills are in.
 * The list waits a little longer, for the payments card over it, so no row moves once it can be
 * pressed. A first read that fails says so, with dashes and no "No bills yet"; one that fails later
 * leaves the bills where they are.
 */
import { Suspense } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as ApiModule from '../../../core/api'

const get = vi.fn<(url: string) => Promise<unknown>>()

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return { ...actual, apiHouseholdGet: (url: string) => get(url), showToast: vi.fn() }
})

import { ApiError } from '../../../core/apiError'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest, invalidateEntity } from '../../../core/dataVersions'
import { isPageReady, resetPageReadiness } from '../../../core/pageReadiness'
import BillsRedesign from '../BillsRedesign'

const RENT = {
  id: 7,
  name: 'Example rent',
  amount: 400,
  due_date: '2026-12-28',
  next_due_date: '2026-12-28',
  category_id: 1,
  category_name: 'Housing',
  frequency: 'monthly',
  paid: false,
  autopay: false,
  profile_id: 1,
  type: 'bill',
  is_active: 1,
}

/** What each address answers; a missing one never does. */
let answers: Record<string, () => Promise<unknown>>
let host: HTMLDivElement
let dispose: (() => void) | undefined

const at = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const rows = () => host.querySelectorAll('[data-test-id="recurring-row"]').length
const bars = () => host.querySelectorAll('[data-figure="waiting"]').length
const dashes = () => host.querySelectorAll('[data-figure="failed"]').length
const settle = () => new Promise((done) => setTimeout(done, 0))

function open() {
  dispose = render(
    () => (
      <Suspense fallback={<p>The whole page waits</p>}>
        <BillsRedesign />
      </Suspense>
    ),
    host
  )
}

beforeEach(() => {
  __resetDataVersionsForTest()
  resetPageReadiness()
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  setProfiles([{ id: 1, name: 'Personal', created_at: '2026-01-01' }] as never)
  setCurrentProfile({ id: 1, name: 'Personal', created_at: '2026-01-01' } as never)
  setPage('bills')
  window.history.replaceState(null, '', '#bills')
  answers = {
    '/api/bills': async () => [RENT],
    '/api/categories': async () => [{ id: 1, name: 'Housing', type: 'expense', color: '#6e9bff' }],
    '/api/bills/payments-to-check': async () => ({ checks: [], autopay: [] }),
  }
  get.mockReset()
  get.mockImplementation((url) => {
    if (url.startsWith('/api/bills/calendar')) {
      return Promise.resolve({ year: 2026, month: 12, firstDow: 2, days: {}, summary: {} })
    }
    return answers[url]?.() ?? new Promise(() => {})
  })
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.useRealTimers()
})

describe('Bills & Subscriptions while its reads are out', () => {
  it('has its header, tabs and strip, with bars for figures and nothing said about them', async () => {
    answers = {}
    open()
    await settle()
    expect(host.textContent).not.toContain('The whole page waits')
    expect(at('bills-header')).not.toBeNull()
    expect(at('bills-tab-calendar')).not.toBeNull()
    expect(at('bills-kpi-strip')?.getAttribute('aria-busy')).toBe('true')
    // Four figures and the counts on two tabs.
    expect(bars()).toBe(6)
    expect(at('loading-state')).not.toBeNull()
    expect(host.textContent).not.toMatch(/All paid|Nothing due|No bills|0 active/)
  })

  it('shows its figures as soon as the bills are in, and the list with the card over it', async () => {
    let answerChecks: (value: unknown) => void = () => {}
    answers['/api/bills/payments-to-check'] = () =>
      new Promise((done) => {
        answerChecks = done
      })
    open()
    await vi.waitFor(() => {
      expect(at('kpi-monthly-pace')?.textContent).toContain('400')
    })
    expect(at('bills-kpi-strip')?.hasAttribute('aria-busy')).toBe(false)
    expect(bars()).toBe(0)
    expect(rows()).toBe(0)
    expect(at('loading-state')).not.toBeNull()
    // What the page change and a tour wait for: the whole page, not the skeleton.
    expect(isPageReady('bills')).toBe(false)

    answerChecks({ checks: [], autopay: [] })
    await vi.waitFor(() => {
      expect(rows()).toBe(1)
    })
    expect(at('loading-state')).toBeNull()
    expect(isPageReady('bills')).toBe(true)
  })

  it('does not keep the list for a card that takes long', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    delete answers['/api/bills/payments-to-check']
    open()
    await vi.advanceTimersByTimeAsync(1000)
    expect(at('kpi-monthly-pace')?.textContent).toContain('400')
    expect(rows()).toBe(0)
    await vi.advanceTimersByTimeAsync(1000)
    expect(rows()).toBe(1)
  })
})

describe('Bills & Subscriptions after a read that failed', () => {
  const refuse = async () => {
    throw new ApiError(503, 'Service unavailable')
  }
  const retry = () => at('bills-load-error')!.querySelector('button')!

  it("says that the bills didn't load, never that there are none, and reads them again", async () => {
    answers['/api/bills'] = refuse
    open()
    await vi.waitFor(() => {
      expect(at('bills-load-error')).not.toBeNull()
    })
    expect(at('bills-load-error')!.textContent).toContain(
      "Your bills and subscriptions didn't load. Try again in a moment."
    )
    expect(dashes()).toBe(4)
    expect(at('bills-empty')).toBeNull()
    expect(at('loading-state')).toBeNull()
    expect(isPageReady('bills')).toBe(true)
    expect(host.textContent).not.toMatch(/All paid|Nothing due|No bills|0 active/)

    // The banner keeps its button, and with it the focus, until the answer is in.
    let answer: (value: unknown) => void = () => {}
    answers['/api/bills'] = () =>
      new Promise((done) => {
        answer = done
      })
    retry().focus()
    retry().click()
    await vi.waitFor(() => {
      expect(bars()).toBe(6)
    })
    expect(document.activeElement).toBe(retry())
    answer([RENT])
    await vi.waitFor(() => {
      expect(rows()).toBe(1)
    })
    expect(at('bills-load-error')).toBeNull()
    expect(dashes()).toBe(0)
  })

  it('keeps the bills on screen when a later read fails', async () => {
    open()
    await vi.waitFor(() => {
      expect(rows()).toBe(1)
    })
    answers['/api/bills'] = refuse
    invalidateEntity('bills')
    await vi.waitFor(() => {
      expect(at('bills-load-error')).not.toBeNull()
    })
    expect(rows()).toBe(1)
    expect(at('kpi-monthly-pace')?.textContent).toContain('400')

    answers['/api/bills'] = async () => [RENT, { ...RENT, id: 8, name: 'Example water' }]
    retry().click()
    await vi.waitFor(() => {
      expect(rows()).toBe(2)
    })
    expect(at('bills-load-error')).toBeNull()
  })
})
