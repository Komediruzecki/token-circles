/**
 * The Housing page's Subscription Tracker, run against the real local-first router on
 * fake-indexeddb. It added up every subscription's amount whatever its frequency, so a yearly
 * 99.99 counted as a month's cost, and it labelled a yearly one "Biweekly". It now counts the
 * monthly equivalent Bills counts (shared/subscriptionMath.ts) and names each frequency.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { getDB } from '../../core/storage/idb'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([import('../Housing'), import('../../core/storage/localApiRouter')])
}, 120_000)

const sub = (fields: Record<string, unknown>) =>
  ({
    profile_id: 1,
    day_of_month: null,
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
  }) as never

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
  await db.add(
    'bills',
    sub({ name: 'Sample Stream', amount: 9.99, frequency: 'monthly', due_date: '2026-03-14' })
  )
  await db.add(
    'bills',
    sub({ name: 'Sample Backup', amount: 99.99, frequency: 'yearly', due_date: '2026-06-02' })
  )
  await db.add(
    'bills',
    sub({ name: 'Sample Paper', amount: 3, frequency: 'weekly', due_date: '2026-03-02' })
  )
  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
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
  setPage('housing')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
})

const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()

describe('the Subscription Tracker', () => {
  it('counts a month of each subscription, and names its frequency', async () => {
    const { default: Housing } = await import('../Housing')
    dispose = render(() => <Housing />, host)
    await vi.waitFor(() => {
      expect(host.textContent).toContain('Sample Backup')
    })
    // 9.99 + 99.99 / 12 + 3 * 52 / 12 = 9.99 + 8.3325 + 13 = 31.3225.
    expect(squash(host.textContent)).toContain('€31.32/mo')
    const metas = Array.from(host.querySelectorAll('div'))
      .filter((d) => d.children.length === 0 && /Due /.test(d.textContent ?? ''))
      .map((d) => squash(d.textContent))
    expect(metas.map((m) => m.split(' · ')[0]).sort()).toEqual(['Monthly', 'Weekly', 'Yearly'])
  })
})
