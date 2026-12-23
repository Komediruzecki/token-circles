/**
 * Hash-route resolution, including the routes that must NOT hit the 404 catch-all.
 *
 * `#logs` is Settings' diagnostics sub-view and `#reset-password` is a full-screen route App
 * renders before the shell. Sending "anything not in the router map" to the 404 page broke both:
 * the Settings "View Logs" button landed on the error page, and finishing a password reset —
 * which clears the hash — left the user on it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dropRowsFromAddress, resolvePageFromHash, setHashParam, takeHashFlag } from '../hashRoute'

const PAGES = new Set([
  'dashboard',
  'transactions',
  'budgets',
  'settings',
  'tags',
  'loans',
  'progress',
  'import',
  'notFound',
])
const isPage = (name: string) => PAGES.has(name)
const resolve = (hash: string) => resolvePageFromHash(hash, isPage)

describe('resolvePageFromHash', () => {
  it('selects a registered page', () => {
    expect(resolve('#transactions')).toBe('transactions')
    expect(resolve('transactions')).toBe('transactions') // with or without the '#'
  })

  it('ignores a query suffix', () => {
    expect(resolve('#transactions?tag=3')).toBe('transactions')
  })

  it('sends an empty hash to the dashboard, however it is spelled', () => {
    expect(resolve('')).toBe('dashboard')
    expect(resolve('#')).toBe('dashboard')
  })

  it('sends a genuinely unknown fragment to the 404 page', () => {
    expect(resolve('#does-not-exist')).toBe('notFound')
    expect(resolve('#transactionz')).toBe('notFound')
  })

  it('selects Loans for a loan of its own, with or without a tab and a query', () => {
    // The Loans page reads the rest of the path, `#loans/<id>/<tab>`, to pick the loan.
    expect(resolve('#loans')).toBe('loans')
    expect(resolve('#loans/12')).toBe('loans')
    expect(resolve('#loans/12/compare')).toBe('loans')
    expect(resolve('#loans/12/compare?b=one-payment.10000.12.lower&period=2026-10')).toBe('loans')
    expect(resolve('#loans/')).toBe('loans')
    // An id the page does not know is the page's own not-found, not the app's 404.
    expect(resolve('#loans/abc/schedule')).toBe('loans')
  })

  it("selects Progress for a circle's own view", () => {
    expect(resolve('#progress/4')).toBe('progress')
    expect(resolve('#progress/4?period=2026-10')).toBe('progress')
    // A circle that is not 1 to 7 is Progress's to show as the page.
    expect(resolve('#progress/9')).toBe('progress')
  })

  it('selects Import for its Bank Imports tab (review M4)', () => {
    // The day-2 mail and Getting started open `#import/bank`; the page reads the tab itself.
    expect(resolve('#import/bank')).toBe('import')
    expect(resolve('#import/bank?period=2026-10')).toBe('import')
    expect(resolve('#import')).toBe('import')
  })

  it('sends a path under a page that has no views below it to the 404 page', () => {
    expect(resolve('#transactions/5')).toBe('notFound')
    expect(resolve('#loanz/12')).toBe('notFound')
    expect(resolve('#/loans')).toBe('notFound')
  })

  it('keeps Settings on screen for its #logs sub-view', () => {
    expect(resolve('#logs')).toBe('settings')
  })

  it('routes #transfers-to-check and #transfer-reviews to the transferReviews page', () => {
    expect(resolve('#transfers-to-check')).toBe('transferReviews')
    expect(resolve('#transfer-reviews')).toBe('transferReviews')
  })

  it('leaves the active page alone for #reset-password', () => {
    // App renders the reset screen over the shell; changing the page underneath it would strand
    // the user on whatever it changed to once the reset finishes.
    expect(resolve('#reset-password')).toBeNull()
    expect(resolve('#reset-password?token=abc')).toBeNull()
  })

  it('leaves the active page alone for #forgot-password, which the sign-in screen reads', () => {
    // The "already has an account" mail links there. Signed in, the app stays where it is
    // instead of showing the 404 page.
    expect(resolve('#forgot-password')).toBeNull()
  })
})

describe('takeHashFlag', () => {
  afterEach(() => {
    history.replaceState(null, '', '#')
  })

  it("answers a link's flag once, and takes it off the address without a hashchange", () => {
    history.replaceState(null, '', '#bills?scan=1&period=2026-09')
    const changes = vi.fn()
    window.addEventListener('hashchange', changes)

    expect(takeHashFlag('bills', 'scan')).toBe(true)
    expect(window.location.hash).toBe('#bills?period=2026-09')
    expect(takeHashFlag('bills', 'scan')).toBe(false)

    history.replaceState(null, '', '#bills?scan=1')
    expect(takeHashFlag('bills', 'scan')).toBe(true)
    expect(window.location.hash).toBe('#bills')

    window.removeEventListener('hashchange', changes)
    expect(changes).not.toHaveBeenCalled()
  })

  it("leaves another page's flag, and a flag with another value, where they are", () => {
    history.replaceState(null, '', '#transactions?scan=1')
    expect(takeHashFlag('bills', 'scan')).toBe(false)
    expect(window.location.hash).toBe('#transactions?scan=1')

    history.replaceState(null, '', '#bills?scan=yes')
    expect(takeHashFlag('bills', 'scan')).toBe(false)
    expect(window.location.hash).toBe('#bills?scan=yes')
  })
})

describe('dropRowsFromAddress', () => {
  const left = (hash: string) => {
    window.location.hash = hash
    dropRowsFromAddress()
    return window.location.hash
  }
  afterEach(() => {
    window.location.hash = ''
  })

  it('takes a row of the last profile off the address', () => {
    expect(left('#loans/12/compare?b=one-payment.10000.12.lower')).toBe('#loans')
    expect(left('#people/12')).toBe('#people')
    expect(left('#people?person=12')).toBe('#people')
    expect(left('#analytics?tag=3')).toBe('#analytics')
    expect(left('#budgets?focusCategory=5')).toBe('#budgets')
  })

  it('takes a traced figure off with everything it filtered by', () => {
    expect(
      left(
        '#transactions?type=expense&categoryId=5&excludeExcluded=1&trace=Groceries&period=2026-12'
      )
    ).toBe('#transactions?period=2026-12')
  })

  it('leaves the page, its period and the views that name nobody', () => {
    for (const hash of [
      '#dashboard?focus=spending&period=2026-12',
      '#transactions?from=2026-11-05&to=2026-12-04',
      '#progress/4',
      '#import/bank',
      '#carCosts/afford',
      '#loans',
      // Settings stays open over a switch, on its tab.
      '#settings?tab=household',
      '',
    ]) {
      expect(left(hash)).toBe(hash)
    }
  })

  it('adds no step to the history', () => {
    window.location.hash = '#loans/12'
    const steps = history.length
    dropRowsFromAddress()
    expect(history.length).toBe(steps)
  })
})

describe('setHashParam', () => {
  afterEach(() => {
    history.replaceState(null, '', '#')
  })

  it("sets one parameter on its page's address and keeps the rest, without a hashchange", () => {
    history.replaceState(null, '', '#analytics?period=2026-07')
    const changes = vi.fn()
    window.addEventListener('hashchange', changes)

    setHashParam('analytics', 'tag', '3')
    expect(window.location.hash).toBe('#analytics?period=2026-07&tag=3')
    setHashParam('analytics', 'tag', '5')
    expect(window.location.hash).toBe('#analytics?period=2026-07&tag=5')

    window.removeEventListener('hashchange', changes)
    expect(changes).not.toHaveBeenCalled()
  })

  it('takes it off for null, and leaves the rest of the query', () => {
    history.replaceState(null, '', '#analytics?period=2026-07&tag=3')
    setHashParam('analytics', 'tag', null)
    expect(window.location.hash).toBe('#analytics?period=2026-07')

    history.replaceState(null, '', '#analytics?tag=3')
    setHashParam('analytics', 'tag', null)
    expect(window.location.hash).toBe('#analytics')
  })

  it("leaves another page's address alone", () => {
    history.replaceState(null, '', '#transactions?period=2026-07&tag=3')
    setHashParam('analytics', 'tag', null)
    setHashParam('dashboard', 'tag', '5')
    expect(window.location.hash).toBe('#transactions?period=2026-07&tag=3')
  })

  it("counts an address with no route as the Dashboard's, the page it opens", () => {
    history.replaceState(null, '', '#')
    setHashParam('analytics', 'tag', '3')
    expect(window.location.hash).toBe('')
    setHashParam('dashboard', 'tag', '3')
    expect(window.location.hash).toBe('#dashboard?tag=3')
  })

  it('writes nothing when the address already says it', () => {
    history.replaceState(null, '', '#dashboard?period=2026-07&tag=3')
    const replace = vi.spyOn(history, 'replaceState')
    setHashParam('dashboard', 'tag', '3')
    setHashParam('dashboard', 'tagId', null)
    expect(replace).not.toHaveBeenCalled()
    replace.mockRestore()
  })
})
