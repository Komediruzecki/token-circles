/**
 * What Goals, Bills, Budgets and Categories say when an action with no form in front of it fails,
 * on the pages that ship: goalsRedesign/GoalsRedesign.tsx, billsRedesign/BillsRedesign.tsx (with
 * its item drawer and calendar), budgetsRedesign/BudgetsRedesign.tsx and
 * categoriesRedesign/CategoriesRedesign.tsx.
 *
 * Each said "Failed to ..." whatever went wrong: a bill already paid in another tab, a goal or a
 * category deleted on another device, the server busy, the network down. Now each says the
 * answer's own words, and a plain sentence of its own for a failure that brought none
 * (plainMessage in core/apiError.ts).
 *
 * The pages run against the real local-first router on fake-indexeddb. A refusal that router gives
 * (a row deleted or paid elsewhere first) comes from it. A failure it cannot give, a server error,
 * no connection, or a TypeError from a bug, is answered at apiFetch in its place.
 *
 * Goals that fail to load say so in the page, in a banner with a Retry, not in a toast. Bills
 * pauses, resumes and deletes from the drawer a row opens. The Budgets page that ships deletes no
 * categories, so the legacy Budgets category-delete checks live on the Categories page alone.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SERVER_FAILURE } from '../../../../shared/serverFailure.messages'
import { networkError, statusMessage } from '../../core/apiError'
import * as fetching from '../../core/apiFetch'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { confirmRequests, resolveConfirm } from '../../core/confirmStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { FAILURE } from '../../core/failures.messages'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'
import * as localHandlers from '../../core/storage/localHandlers'
import { removeToast, toasts } from '../../core/toastStore'
import { defaultPeriod, localToday } from '../../utils/period'
import type { Component } from 'solid-js'

const GROCERIES = 1
const SAVINGS = 1
const RENT = 1
const GYM = 2

/** What the Worker answers when D1 is briefly locked (worker/src/error-response.ts). */
const RETRY_SHORTLY = 'Service temporarily unavailable, please retry shortly.'

type Row = Record<string, unknown>
type Page = 'goals' | 'bills' | 'budgets' | 'categories'

const MODULES: Record<Page, string> = {
  goals: '../goalsRedesign/GoalsRedesign',
  bills: '../billsRedesign/BillsRedesign',
  budgets: '../budgetsRedesign/BudgetsRedesign',
  categories: '../categoriesRedesign/CategoriesRedesign',
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  // Paid here, not inside the first test's waitFor: the pages and the router `apiFetch` loads on
  // the first request are heavy imports, and a loaded machine made them outlast a timeout.
  await Promise.all([
    ...Object.values(MODULES).map((module) => import(/* @vite-ignore */ module)),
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
  await db.add('categories', {
    id: GROCERIES,
    profile_id: 1,
    name: 'Groceries',
    type: 'expense',
    color: '#59d2a2',
    icon: 'cart',
    parent_id: null,
    tax_deductible: false,
  } as never)
  await db.add('goals', {
    id: SAVINGS,
    profile_id: 1,
    name: 'Rainy Day',
    target_amount: 3000,
    current_amount: 500,
    category_id: null,
  } as never)
  await db.add('bills', bill({ id: RENT, name: 'Rent', amount: 900 }))
  await db.add(
    'bills',
    bill({ id: GYM, name: 'Gym', amount: 30, type: 'subscription', due_date: thisMonth(20) })
  )
  for (const toast of toasts()) removeToast(toast.id)

  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  setPeriod(defaultPeriod())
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
  vi.spyOn(console, 'error').mockImplementation(() => {})
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  setPeriod(defaultPeriod())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** This month's `day`, YYYY-MM-DD. */
const thisMonth = (day: number) => `${localToday().slice(0, 7)}-${String(day).padStart(2, '0')}`

/** A monthly bill as local-first stores one, due on the 15th of this month and not yet paid. */
function bill(fields: Row): never {
  return {
    profile_id: 1,
    due_date: thisMonth(15),
    day_of_month: null,
    frequency: 'monthly',
    category_id: null,
    account_id: null,
    notes: '',
    type: 'bill',
    autopay: 0,
    last_paid_date: null,
    next_due_date: null,
    recurring: 1,
    is_active: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    ...fields,
  } as never
}

/** Changes a stored row behind the page's back, as another tab or device does. */
async function elsewhere(store: 'bills' | 'goals' | 'categories', id: number, change: Row | null) {
  const db = await getDB()
  if (change === null) {
    await db.delete(store, id)
    return
  }
  await db.put(store, { ...(await db.get(store, id)), ...change } as never)
}

/**
 * Answers `method path` with `answer` in place of the router; a throw is the request failing.
 * Every other request goes through to it.
 */
function answerInstead(method: string, path: string, answer: () => Response): void {
  const real = fetching.apiFetch
  vi.spyOn(fetching, 'apiFetch').mockImplementation(async (url, init) =>
    (init?.method ?? 'GET').toUpperCase() === method && url.split('?')[0] === path
      ? answer()
      : real(url, init)
  )
}

/** An answer with words of its own, as both runtimes give them: `{ error }`. */
const saying = (status: number, error: string) => () =>
  new Response(JSON.stringify({ error }), {
    status,
    headers: { 'content-type': 'application/json' },
  })

/** An answer with none: a gateway's HTML page. */
const bare = (status: number) => () =>
  new Response('<html><body>Bad gateway</body></html>', {
    status,
    headers: { 'content-type': 'text/html' },
  })

/** No answer at all: what apiFetch throws when the network is down. */
const unreachable = (): Response => {
  throw networkError(new TypeError('Failed to fetch'))
}

/** Not an answer: a bug's TypeError, whose words mean nothing to the person reading them. */
const bug = (): Response => {
  throw new TypeError("Cannot read properties of undefined (reading 'id')")
}

async function mount(page: Page, ready: () => boolean): Promise<void> {
  setPage(page)
  const { default: Page } = (await import(/* @vite-ignore */ MODULES[page])) as {
    default: Component
  }
  dispose = render(() => <Page />, host)
  await vi.waitFor(() => {
    expect(ready()).toBe(true)
  })
}

const button = (selector: string) => host.querySelector<HTMLButtonElement>(selector)

/** The button that reads `text`, anywhere in the document (menus render in a portal). */
const byText = (text: string | RegExp): HTMLButtonElement | undefined =>
  Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((b) => {
    const said = b.textContent?.trim() ?? ''
    return typeof text === 'string' ? said === text : text.test(said)
  })

async function click(find: () => HTMLElement | null | undefined): Promise<void> {
  let el: HTMLElement | null | undefined
  await vi.waitFor(() => {
    el = find()
    expect(el).toBeTruthy()
  })
  el!.click()
}

/** Says yes to the confirmation the action asks for. */
async function confirm(): Promise<void> {
  await vi.waitFor(() => {
    expect(confirmRequests()).toHaveLength(1)
  })
  resolveConfirm(confirmRequests()[0]!.id, true)
}

/** The page said `message` as an error, and nothing else as one. */
async function saidOnly(message: string): Promise<void> {
  await vi.waitFor(() => {
    expect(
      toasts()
        .filter((t) => t.type === 'error')
        .map((t) => t.message)
    ).toEqual([message])
  })
}

/** The page said `message` as information, and said nothing else. */
async function toldOnly(message: string): Promise<void> {
  await vi.waitFor(() => {
    expect(toasts().map((t) => [t.type, t.message])).toEqual([['info', message]])
  })
}

describe('Goals, when an action fails', () => {
  const goalShown = () => host.querySelectorAll('[data-test-id="goal-card"]').length === 1
  const loadError = () =>
    host
      .querySelector('[data-test-id="goals-load-error"]')
      ?.textContent?.replace('Retry', '')
      .trim()
  const deleteGoal = async () => {
    await click(() => button('[data-test-id="goal-delete-btn"]'))
    await confirm()
  }

  it('says why the goals did not load, in the page', async () => {
    answerInstead('GET', '/api/savings-goals', bare(502))
    await mount('goals', () => loadError() !== undefined)

    expect(loadError()).toBe(statusMessage(502))
    expect(toasts().filter((t) => t.type === 'error')).toEqual([])
  })

  it('says a plain sentence when loading fails with no words of its own, and loads on Retry', async () => {
    answerInstead('GET', '/api/savings-goals', bug)
    await mount('goals', () => loadError() !== undefined)

    expect(loadError()).toBe("Couldn't load your savings goals. Try again.")

    vi.mocked(fetching.apiFetch).mockRestore()
    button('[data-test-id="goals-retry-btn"]')!.click()
    await vi.waitFor(() => {
      expect(goalShown()).toBe(true)
    })
    expect(loadError()).toBeUndefined()
  })

  // Gone is what was asked, so the page says so, as Bills does, and drops the card. It said the
  // answer's words as an error, and the cloud's were "Not found".
  it('drops a goal deleted elsewhere first, and says it was already deleted', async () => {
    await mount('goals', goalShown)
    await elsewhere('goals', SAVINGS, null)
    await deleteGoal()

    await toldOnly('"Rainy Day" was already deleted.')
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="goal-card"]')).toHaveLength(0)
    })
  })

  it('says a plain sentence when deleting fails with no words of its own', async () => {
    await mount('goals', goalShown)
    answerInstead('DELETE', `/api/savings-goals/${SAVINGS}`, bug)
    await deleteGoal()

    await saidOnly("Couldn't delete that goal.")
  })

  it('never shows what a delete threw in local-first', async () => {
    await mount('goals', goalShown)
    // What IndexedDB throws when the connection closes under a write.
    vi.spyOn(localHandlers, 'goalsDelete').mockRejectedValue(
      new TypeError("Failed to execute 'transaction' on 'IDBDatabase': The database is closing.")
    )
    await deleteGoal()

    await saidOnly(SERVER_FAILURE.onOurSide)
    expect(toasts().map((t) => t.message)).not.toContainEqual(expect.stringContaining('IDB'))
  })
})

describe('Bills, when an action fails', () => {
  const billsShown = () => host.querySelectorAll('[data-test-id="recurring-row"]').length > 0
  const row = (name: string) =>
    Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="recurring-row"]')).find(
      (r) => r.querySelector('[data-test-id="recurring-row-name"]')?.textContent?.trim() === name
    )
  /** Opens the drawer of the item called `name`, from its row in the list. */
  const openDrawer = async (name: string) => {
    await click(() => row(name)?.querySelector<HTMLElement>('[data-test-id="recurring-row-name"]'))
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="recurring-detail-drawer"]')).not.toBeNull()
    })
  }
  const pauseGym = async () => {
    await openDrawer('Gym')
    await click(() => button('[data-test-id="recurring-drawer-more"]'))
    await click(() => button('[data-test-id="drawer-pause-btn"]'))
  }
  const resumeGym = async () => {
    // A paused item is listed under the Paused filter only.
    await click(() => button('[data-test-id="list-filter-paused"]'))
    await openDrawer('Gym')
    expect(button('[data-test-id="drawer-resume-btn"]')!.textContent?.trim()).toBe('Resume')
    await click(() => button('[data-test-id="drawer-resume-btn"]'))
  }
  /** Opens Mark paid's sheet for Rent, from its row. */
  const markRentPaid = () => click(() => button(`[data-test-id="row-mark-paid-${RENT}"]`))
  /** Waits for the sheet to have read Rent's charges, so a change made now comes after it. */
  const sheetRead = () =>
    vi.waitFor(() => {
      expect(button('[data-test-id="mark-paid-outside"]')).toBeTruthy()
    })
  const payOutside = () => click(() => button('[data-test-id="mark-paid-outside"]'))
  const deleteRent = async () => {
    await openDrawer('Rent')
    await click(() => button('[data-test-id="recurring-drawer-more"]'))
    await click(() => button('[data-test-id="drawer-delete-btn"]'))
    await confirm()
  }
  /** Opens Rent's day, the 15th, on the calendar tab. */
  const openRentsDay = async () => {
    await click(() => button('[data-test-id="bills-tab-calendar"]'))
    await click(() => button('[data-test-id="cal-day-15"]'))
  }
  const payFromCalendar = () => click(() => button(`[data-test-id="day-drawer-pay-${RENT}"]`))

  it('says a subscription deleted elsewhere first is not there, on pausing it', async () => {
    await mount('bills', billsShown)
    await elsewhere('bills', GYM, null)
    await pauseGym()

    await saidOnly('Bill not found')
  })

  it('says a plain sentence when pausing fails with no words of its own', async () => {
    await mount('bills', billsShown)
    answerInstead('PUT', `/api/bills/${GYM}`, bug)
    await pauseGym()

    await saidOnly("Couldn't pause the item. Try again.")
  })

  it('says a subscription deleted elsewhere first is not there, on resuming it', async () => {
    await elsewhere('bills', GYM, { is_active: 0 })
    await mount('bills', billsShown)
    await elsewhere('bills', GYM, null)
    await resumeGym()

    await saidOnly('Bill not found')
  })

  it('says a plain sentence when resuming fails with no words of its own', async () => {
    await elsewhere('bills', GYM, { is_active: 0 })
    await mount('bills', billsShown)
    answerInstead('PUT', `/api/bills/${GYM}`, bug)
    await resumeGym()

    await saidOnly("Couldn't resume the item. Try again.")
  })

  it('says a bill paid elsewhere first is paid already', async () => {
    await mount('bills', billsShown)
    await markRentPaid()
    await sheetRead()
    await elsewhere('bills', RENT, { last_paid_date: localToday() })
    await payOutside()

    await saidOnly('Bill already paid for current period')
  })

  it('says a plain sentence when marking paid fails with no words of its own', async () => {
    await mount('bills', billsShown)
    answerInstead('POST', `/api/bills/${RENT}/mark-paid`, bug)
    await markRentPaid()
    await payOutside()

    await saidOnly("Couldn't mark the bill paid. Try again.")
  })

  it('says a bill paid elsewhere first is paid already, from the calendar', async () => {
    await mount('bills', billsShown)
    await openRentsDay()
    await payFromCalendar()
    await sheetRead()
    await elsewhere('bills', RENT, { last_paid_date: localToday() })
    await payOutside()

    await saidOnly('Bill already paid for current period')
  })

  it('says a plain sentence when paying from the calendar fails with no words of its own', async () => {
    await mount('bills', billsShown)
    await openRentsDay()
    answerInstead('POST', `/api/bills/${RENT}/mark-paid`, bug)
    await payFromCalendar()
    await payOutside()

    await saidOnly("Couldn't mark the bill paid. Try again.")
  })

  it("says the server's words when deleting a bill fails", async () => {
    await mount('bills', billsShown)
    answerInstead('DELETE', `/api/bills/${RENT}`, saying(503, RETRY_SHORTLY))
    await deleteRent()

    await saidOnly(RETRY_SHORTLY)
  })

  it('says a plain sentence when deleting fails with no words of its own', async () => {
    await mount('bills', billsShown)
    answerInstead('DELETE', `/api/bills/${RENT}`, bug)
    await deleteRent()

    await saidOnly("Couldn't delete the bill. Try again.")
  })

  it('drops a bill deleted elsewhere first, and says it was already deleted', async () => {
    await mount('bills', billsShown)
    await elsewhere('bills', RENT, null)
    await deleteRent()

    await toldOnly('That bill was already deleted.')
    await vi.waitFor(() => {
      expect(row('Rent')).toBeUndefined()
    })
  })

  it('drops a bill deleted elsewhere first when marking it paid, and says it was already deleted', async () => {
    await mount('bills', billsShown)
    await elsewhere('bills', RENT, null)
    await markRentPaid()

    await toldOnly('That bill was already deleted.')
    await vi.waitFor(() => {
      expect(row('Rent')).toBeUndefined()
    })
  })
})

describe('Budgets, when an action fails', () => {
  const budgetsShown = () =>
    host.textContent.includes('Groceries') &&
    button('[data-test-id="budgets-copy-last"]')?.disabled === false
  const copyLastMonth = () => click(() => button('[data-test-id="budgets-copy-last"]'))
  /** The month has no budgets and no expense categories: the page offers to build them. */
  const emptyShown = () => host.querySelector('[data-test-id="budgets-empty"]') !== null
  const buildFromSpending = () => click(() => byText('Build from spending'))

  it("says the server's words when copying last month's budgets fails", async () => {
    await mount('budgets', budgetsShown)
    answerInstead('POST', '/api/budgets/duplicate-last', saying(503, RETRY_SHORTLY))
    await copyLastMonth()

    await saidOnly(RETRY_SHORTLY)
  })

  it('says a plain sentence when copying fails with no words of its own', async () => {
    await mount('budgets', budgetsShown)
    answerInstead('POST', '/api/budgets/duplicate-last', bug)
    await copyLastMonth()

    await saidOnly("Couldn't copy last month's budgets.")
  })

  it('says the network is down when building from spending cannot reach the server', async () => {
    await elsewhere('categories', GROCERIES, null)
    await mount('budgets', emptyShown)
    answerInstead('POST', '/api/budgets/from-expenses', unreachable)
    await buildFromSpending()

    await saidOnly(FAILURE.unreachable)
  })

  it('says a plain sentence when building from spending fails with no words of its own', async () => {
    await elsewhere('categories', GROCERIES, null)
    await mount('budgets', emptyShown)
    answerInstead('POST', '/api/budgets/from-expenses', bug)
    await buildFromSpending()

    await saidOnly("Couldn't build budgets from spending.")
  })
})

describe('Categories, when deleting one fails', () => {
  const categoriesShown = () => host.textContent.includes('Groceries')
  const more = () => button('[data-test-id="category-more"]')
  const deleteCategory = async () => {
    await click(() => button('button[aria-label="Edit Groceries"]'))
    await click(more)
    await click(() => button('[data-test-id="delete-category-btn"]'))
    await confirm()
  }

  it('drops a category deleted elsewhere first, and says it was already deleted', async () => {
    await mount('categories', categoriesShown)
    await elsewhere('categories', GROCERIES, null)
    await deleteCategory()

    await toldOnly('That category was already deleted.')
    await vi.waitFor(() => {
      expect(more()).toBeNull()
      expect(host.querySelector('[data-test-id="category-card"]')).toBeNull()
    })
  })

  it("never shows the cloud's bare words for a category deleted elsewhere", async () => {
    await mount('categories', categoriesShown)
    answerInstead('DELETE', `/api/categories/${GROCERIES}`, saying(404, 'Not found'))
    await deleteCategory()

    await toldOnly('That category was already deleted.')
  })

  it('says a plain sentence when deleting fails with no words of its own', async () => {
    await mount('categories', categoriesShown)
    answerInstead('DELETE', `/api/categories/${GROCERIES}`, bug)
    await deleteCategory()

    await saidOnly("Couldn't delete the category. Try again.")
  })
})
