/**
 * A bill Search finds opens in the bill editor, as a bill on the Dashboard's line does (#833),
 * with the same launcher and rules: a native button that Enter and Space press, and nothing to
 * edit on a profile shared View only. Search used to send every bill to the Subscriptions view.
 *
 * The panel closes as the editor opens, so its host draws the editor beside the panel. Run against
 * the real local-first router on fake-indexeddb. Every name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { billForm } from '../../../../shared/contract/scenarios/bills'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import {
  globalUtilityPanel,
  openGlobalUtilityPanel,
  registerDashboardFocusHandler,
  resetGlobalUtilityStoreForTests,
} from '../../core/globalUtilityStore'
import { getDB } from '../../core/storage/idb'
import { localToday } from '../../utils/period'
import type * as ApiModule from '../../core/api'
import type { Profile } from '../../types/models'

const OWN = { id: 1, name: 'Robin Sample', created_at: '2026-01-01T00:00:00.000Z' }
const VIEW_ONLY = { ...OWN, visibility: 'household_view', is_owner: 0, household_id: 9 }
const MEMBERS_OWN = { id: 2, name: 'Sam Sample', created_at: OWN.created_at, is_owner: 1 }

let client: typeof ApiModule
let host: HTMLDivElement
let dispose: (() => void) | undefined
let waterId = 0

function dayAhead(days: number): string {
  const [y, m, d] = localToday().split('-').map(Number)
  const date = new Date(y!, m! - 1, d! + days)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`
}

beforeAll(async () => {
  client = await import('../../core/api')
  await import('../../core/storage/localApiRouter')
  await import('../../components/GlobalUtility/GlobalUtilityHost')
}, 120_000)

beforeEach(async () => {
  __resetDataVersionsForTest()
  resetGlobalUtilityStoreForTests()
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  localStorage.setItem('localCurrency', 'EUR')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', OWN)
  await db.put('settings', { key: 'currency', value: 'EUR' })
  setProfiles([OWN as unknown as Profile])
  setCurrentProfile(OWN as unknown as Profile)
  waterId = (
    await client.apiPost<{ id: number }>(
      '/api/bills',
      billForm({ name: 'Sample Water Bill', amount: 61.5, dueDate: dayAhead(5) })
    )
  ).id
  Element.prototype.scrollIntoView = () => {}
  setPage('accounts')
  host = document.createElement('div')
  document.body.appendChild(host)
}, 30_000)

afterEach(() => {
  dispose?.()
  dispose = undefined
  registerDashboardFocusHandler(null)
  host?.remove()
  setProfiles([])
  setCurrentProfile(null)
  localStorage.clear()
})

const editor = () => document.querySelector<HTMLElement>('[data-test-id="bill-modal"]')
const result = () =>
  document.querySelector<HTMLButtonElement>(`[data-test-id="search-result-bill:${waterId}"]`)

/** Open the app-wide Search, type `query`, and answer once the bill's result shows. */
async function searchFor(query: string): Promise<HTMLButtonElement> {
  const { GlobalUtilityHost } = await import('../../components/GlobalUtility/GlobalUtilityHost')
  dispose = render(() => <GlobalUtilityHost />, host)
  openGlobalUtilityPanel('search', null)
  await vi.waitFor(
    () => {
      const input = document.querySelector<HTMLInputElement>(
        '[data-test-id="dashboard-search-input"]'
      )!
      input.value = query
      input.dispatchEvent(new Event('input', { bubbles: true }))
      expect(result()).not.toBeNull()
    },
    { timeout: 10_000 }
  )
  return result()!
}

describe('a bill Search finds', () => {
  it('opens in the bill editor from a native button, and the panel closes', async () => {
    const focusSpy = vi.fn()
    registerDashboardFocusHandler(focusSpy)
    const row = await searchFor('water')
    expect(row.tagName).toBe('BUTTON')
    expect(row.type).toBe('button')
    expect(row.getAttribute('aria-haspopup')).toBe('dialog')

    row.click()

    await vi.waitFor(() => {
      expect(editor()).not.toBeNull()
    })
    expect(globalUtilityPanel()).toBeNull()
    expect(focusSpy).not.toHaveBeenCalled()
    expect(
      editor()!.querySelector<HTMLInputElement>('[data-test-id="bill-form-name"]')?.value
    ).toBe('Sample Water Bill')
  })

  it('goes to Subscriptions on a View only profile, with no editor', async () => {
    setProfiles([VIEW_ONLY, MEMBERS_OWN] as unknown as Profile[])
    setCurrentProfile(VIEW_ONLY as unknown as Profile)
    const focusSpy = vi.fn()
    registerDashboardFocusHandler(focusSpy)
    const row = await searchFor('water')
    expect(row.getAttribute('aria-haspopup')).toBeNull()

    row.click()

    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
    expect(editor()).toBeNull()
    expect(focusSpy).toHaveBeenCalledWith('subscriptions')
  })

  it('gives a result row a press state, beside its hover and focus states', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const css = readFileSync(
      join(import.meta.dirname, '..', 'dashboardRedesign', 'SearchPanel.module.css'),
      'utf8'
    )
    expect(css).toMatch(/\.resultRow:hover,/)
    expect(css).toMatch(/\.resultRow:focus-visible \{/)
    expect(css).toMatch(/\.resultRow:active \{/)
    // 44 px on a phone, already in place.
    expect(css).toMatch(/\.quickBtn,\s*\.resultRow \{\s*min-height: 44px;/)
  })
})
