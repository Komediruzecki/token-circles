/**
 * The Subscriptions list's filter chips and its order, run against the real local-first router on
 * fake-indexeddb.
 *
 * - Each subscription is grouped under the person's own category, or its brand's default when it
 *   has none, and the chips name those groups with how many active subscriptions each holds.
 * - "All active" lists the active ones, soonest due first, never a paused one; "Paused" lists only
 *   the paused ones; a group's chip narrows the list to that group.
 * - The order goes by the date each falls due next, not the first one it was saved with.
 *
 * Ported from the legacy page's helper tests (features/__tests__/subscriptionFilters.test.ts). The
 * shipped page groups and filters in features/billsRedesign (clusterRecurringItems and the page).
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import BillsRedesign from '../BillsRedesign'

type Row = Record<string, unknown>

const HEALTH = 41
const FUN = 42

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../../../core/storage/localApiRouter')
}, 120_000)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 8, 1, 12))
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  for (const [id, name] of [
    [HEALTH, 'Sample Health'],
    [FUN, 'Sample Fun'],
  ] as const) {
    await db.add('categories', {
      id,
      profile_id: 1,
      name,
      type: 'expense',
      color: '#F97316',
    } as never)
  }

  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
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
  setPage('bills')
  history.replaceState(null, '', '#bills')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** A monthly subscription as local-first stores one. */
function subscription(fields: Row): never {
  return {
    profile_id: 1,
    amount: 10,
    day_of_month: null,
    frequency: 'monthly',
    category_id: null,
    account_id: null,
    notes: '',
    type: 'subscription',
    autopay: 0,
    last_paid_date: null,
    next_due_date: null,
    recurring: 1,
    is_active: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    ...fields,
  } as never
}

async function seed(...rows: Row[]): Promise<void> {
  const db = await getDB()
  for (const row of rows) await db.add('bills', subscription(row))
}

/**
 * Two match a brand by name and have no category of their own (its default is Streaming), one is
 * of the same brand under the person's own category, one more has a brand defaulting to Music,
 * one is under the person's own category, and one is paused.
 */
const FLEET: Row[] = [
  { id: 1, name: 'Sample Netflix', due_date: '2026-09-20' },
  { id: 2, name: 'Sample Spotify', due_date: '2026-09-05', amount: 12 },
  { id: 3, name: 'Sample Disney Plus', due_date: '2026-09-03' },
  { id: 4, name: 'Sample Gym', due_date: '2026-09-10', amount: 15, category_id: HEALTH },
  { id: 5, name: 'Sample Old Paper', due_date: '2026-09-02', is_active: 0 },
  { id: 6, name: 'Sample Netflix Extra', due_date: '2026-09-25', amount: 5, category_id: FUN },
]

const rowNames = () =>
  Array.from(host.querySelectorAll('[data-test-id="recurring-row-name"]')).map((b) =>
    b.textContent?.trim()
  )

/** Open the page on its Subscriptions tab. */
async function mountSubscriptions(): Promise<void> {
  dispose = render(() => <BillsRedesign />, host)
  await vi.waitFor(() => {
    expect(rowNames().length).toBeGreaterThan(0)
  })
  host.querySelector<HTMLButtonElement>('[data-test-id="bills-tab-subscriptions"]')!.click()
  await vi.waitFor(() => {
    expect(host.querySelector('[data-test-id="bills-filtered-list"]')).not.toBeNull()
  })
}

const chips = () =>
  Array.from(
    host.querySelectorAll<HTMLButtonElement>(
      '[data-test-id="bills-filtered-list"] [role="group"] button'
    )
  )
const chipNames = () => chips().map((c) => c.textContent?.replace(/\s+/g, ' ').trim())
const chip = (startsWith: string) =>
  chips().find((c) => c.textContent?.trim().startsWith(startsWith))!

const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()
const rowText = (name: string) =>
  squash(
    Array.from(host.querySelectorAll('[data-test-id="recurring-row"]')).find(
      (r) => r.querySelector('[data-test-id="recurring-row-name"]')?.textContent?.trim() === name
    )?.textContent
  )

describe('the groups', () => {
  it("name a subscription by the person's category over its brand default", async () => {
    await seed(...FLEET)
    await mountSubscriptions()

    expect(rowText('Sample Netflix Extra')).toContain('Sample Fun ·')
    expect(rowText('Sample Netflix')).toContain('Streaming ·')
  })

  it('count only active subscriptions, the largest group by monthly spend first', async () => {
    await seed(...FLEET)
    await mountSubscriptions()

    expect(chipNames()).toEqual([
      'All active (5)',
      'Streaming (2)',
      'Sample Health (1)',
      'Music (1)',
      'Sample Fun (1)',
      'Paused (1)',
    ])
  })
})

describe('the filter chips', () => {
  it('"All active" lists active subscriptions soonest due first, never paused ones', async () => {
    await seed(...FLEET)
    await mountSubscriptions()

    expect(chip('All active').getAttribute('aria-pressed')).toBe('true')
    expect(rowNames()).toEqual([
      'Sample Disney Plus',
      'Sample Spotify',
      'Sample Gym',
      'Sample Netflix',
      'Sample Netflix Extra',
    ])
  })

  it('a group filter narrows by the same label the chips show', async () => {
    await seed(...FLEET)
    await mountSubscriptions()

    chip('Streaming').click()

    await vi.waitFor(() => {
      expect(rowNames()).toEqual(['Sample Disney Plus', 'Sample Netflix'])
    })
    expect(chip('Streaming').getAttribute('aria-pressed')).toBe('true')
    expect(chip('All active').getAttribute('aria-pressed')).toBe('false')
  })

  it('"Paused" lists only the paused ones', async () => {
    await seed(...FLEET)
    await mountSubscriptions()

    chip('Paused').click()

    await vi.waitFor(() => {
      expect(rowNames()).toEqual(['Sample Old Paper'])
    })
    expect(rowText('Sample Old Paper')).toContain('Paused')
  })
})

describe('the order of the rows', () => {
  it('goes by the date each falls due next, not the first one it was saved with', async () => {
    await seed(
      { id: 1, name: 'Sample Paper', due_date: '2026-01-25' },
      { id: 2, name: 'Sample Music', due_date: '2026-08-20' }
    )
    await mountSubscriptions()

    expect(rowNames()).toEqual(['Sample Music', 'Sample Paper'])
    expect(rowText('Sample Music')).toContain('Other · 20 Sep · Monthly')
  })
})
