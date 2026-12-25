/**
 * The page tour button: each page with a tour offers it in its header until that tour has been
 * taken, finished or ended early, and offers it again after Show page tours again in Settings.
 * "Taken" is the tour list the tour menu already keeps: this browser's in local-first, the
 * account's when signed in.
 */
import { createMemo, createRoot } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  answerUserStateValue,
  applyUserStateWrite,
  sqliteDateTime,
} from '../../../../shared/accountState'
import { __resetAccountStateForTest, setAccountStateOwner } from '../accountState'
import {
  endSpotlight,
  loadAccountTours,
  nextSpotlightStep,
  pageTourFor,
  pageTourOffered,
  resetAllTours,
  SPOTLIGHT_TOURS,
  startFullTour,
  startTour,
  tourSteps,
  toursWriteSettled,
} from '../spotlightStore'

const BROWSER_TOURS = 'finance_spotlight_tours'

/** Follow `pageTourOffered(page)` the way a header does, inside a reactive root. */
function watch(page: string) {
  return createRoot((dispose) => ({ offered: createMemo(() => pageTourOffered(page)), dispose }))
}

beforeEach(() => {
  localStorage.clear()
  __resetAccountStateForTest()
})

afterEach(async () => {
  await toursWriteSettled()
  vi.unstubAllGlobals()
  __resetAccountStateForTest()
  localStorage.clear()
})

describe('which tour a page offers', () => {
  it('is the tour made for that page', () => {
    expect(pageTourFor('accounts')?.id).toBe('accounts')
    expect(pageTourFor('budgets')?.id).toBe('budgets')
    // The calculators tour starts on the compound interest calculator.
    expect(pageTourFor('compound')?.id).toBe('calculators')
  })

  it('is none on a page without a tour', () => {
    expect(pageTourFor('people-ledger')).toBeUndefined()
    expect(pageTourOffered('people-ledger')).toBe(false)
  })

  it('covers every page tour, one tour per page', () => {
    const pages = SPOTLIGHT_TOURS.map((tour) => tour.page)
    expect(new Set(pages).size).toBe(pages.length)
    for (const tour of SPOTLIGHT_TOURS) expect(pageTourFor(tour.page)).toBe(tour)
  })
})

describe('in this browser (local-first)', () => {
  it('is offered until the tour is finished, then gone at once', () => {
    const accounts = watch('accounts')
    expect(accounts.offered()).toBe(true)

    startTour('accounts')
    for (let i = 0; i < tourSteps().length; i++) nextSpotlightStep()
    expect(accounts.offered()).toBe(false)
    expect(JSON.parse(localStorage.getItem(BROWSER_TOURS)!)).toEqual({ accounts: true })
    accounts.dispose()
  })

  it('is gone when the tour is ended early, and only on that page', () => {
    const budgets = watch('budgets')
    const goals = watch('goals')
    startTour('budgets')
    endSpotlight() // End tour, Escape
    expect(budgets.offered()).toBe(false)
    expect(goals.offered()).toBe(true)
    budgets.dispose()
    goals.dispose()
  })

  it('stays gone after a reload', async () => {
    startTour('goals')
    endSpotlight()
    vi.resetModules()
    const fresh = await import('../spotlightStore')
    expect(fresh.pageTourOffered('goals')).toBe(false)
    expect(fresh.pageTourOffered('loans')).toBe(true)
  })

  it('is gone on every page after the full tour', () => {
    startFullTour()
    endSpotlight()
    for (const tour of SPOTLIGHT_TOURS) expect(pageTourOffered(tour.page)).toBe(false)
  })

  it('comes back after Show page tours again', () => {
    const loans = watch('loans')
    startTour('loans')
    endSpotlight()
    expect(loans.offered()).toBe(false)
    resetAllTours()
    expect(loans.offered()).toBe(true)
    expect(localStorage.getItem(BROWSER_TOURS)).toBeNull()
    loans.dispose()
  })
})

describe('signed in', () => {
  /** A Worker that holds the account's tour list, by the Worker's own rules. */
  function worker(seen: string[] | null) {
    const state = { tours: (seen === null ? null : { seen }) as { seen: unknown } | null }
    const stored = () => (state.tours === null ? null : JSON.stringify(state.tours))
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      const path = new URL(url, 'http://localhost').pathname
      const method = (init.method ?? 'GET').toUpperCase()
      if (path === '/api/account/state' && method === 'GET') {
        return json({
          onboarding: null,
          tours: answerUserStateValue('tours', stored()),
          getting_started: null,
        })
      }
      if (path === '/api/account/state/tours' && method === 'PUT') {
        const body = typeof init.body === 'string' ? init.body : '{}'
        const write = applyUserStateWrite(
          'tours',
          JSON.parse(body) as unknown,
          stored(),
          sqliteDateTime(new Date())
        )
        if (write.ok && write.changed) state.tours = write.value as { seen: unknown }
        return json({ tours: write.ok ? write.value : null })
      }
      return json([])
    })
    return state
  }

  beforeEach(() => {
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    setAccountStateOwner('account-5')
  })

  it('waits for the account list, so a tour taken on another device never flashes up', async () => {
    worker(['dashboard'])
    const dashboard = watch('dashboard')
    const accounts = watch('accounts')
    expect(dashboard.offered()).toBe(false)
    expect(accounts.offered()).toBe(false)

    await loadAccountTours()
    expect(dashboard.offered()).toBe(false)
    expect(accounts.offered()).toBe(true)
    dashboard.dispose()
    accounts.dispose()
  })

  it('is gone as soon as the tour ends, before the account has answered', async () => {
    const state = worker([])
    await loadAccountTours()
    const accounts = watch('accounts')
    startTour('accounts')
    endSpotlight()
    expect(accounts.offered()).toBe(false)
    await toursWriteSettled()
    expect(state.tours).toEqual({ seen: ['accounts'] })
    expect(accounts.offered()).toBe(false)

    resetAllTours()
    await toursWriteSettled()
    expect(state.tours).toEqual({ seen: [] })
    expect(accounts.offered()).toBe(true)
    accounts.dispose()
  })
})
