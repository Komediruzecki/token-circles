/**
 * "Remaining <Month>" on Bills is what is still to pay by the end of the month, on the example
 * data the app ships, read through the real local-first router on fake-indexeddb.
 *
 * It added up the monthly equivalent of every bill not paid up: on 21 December Example Mid Income
 * read 38 and "3 unpaid", where only iCloud+ (22nd) and Amazon Prime (27th) were left, 11.98
 * together. The third was the 310 car registration due on 1 January, counted at a twelfth. And
 * the calendar beside it read "2 scheduled · 0 paid" while the list read eight bills paid: the
 * seed saved a paid bill's next date as its first due date, so its date this month was before the
 * bill began, and the charge that paid it was never linked (shared/billsDue.ts, exampleSeed.ts).
 *
 * Run in Kiritimati (UTC+14), where the day is ahead of UTC's for most of it.
 */
process.env.TZ = 'Pacific/Kiritimati'

import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { setPeriod } from '../../../core/periodStore'
import { getDB, seedDemoProfiles } from '../../../core/storage/idb'
import { defaultPeriod } from '../../../utils/period'
import BillsRedesign from '../BillsRedesign'

type Row = Record<string, any>

let host: HTMLDivElement
let dispose: (() => void) | undefined

async function seedOn(moment: Date): Promise<void> {
  await import('../../../core/storage/localApiRouter')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(moment)
  // The calendar opens on the month picked, which the app reads once, as it starts.
  setPeriod(defaultPeriod())
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await seedDemoProfiles()
  const mid = ((await db.getAll('profiles')) as Row[]).find((p) => p.name === 'Example Mid Income')!
  localStorage.setItem('currentProfileId', String(mid.id))
  localStorage.removeItem('selectedProfileIds')
  setProfiles([mid] as never)
  setCurrentProfile(mid as never)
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
}

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()
const cell = (id: string) => squash(host.querySelector(`[data-test-id="${id}"]`)?.textContent)
/** A KPI cell's label, value and line under it, apart. */
const kpi = (id: string) =>
  Array.from(host.querySelectorAll(`[data-test-id="${id}"] > span`)).map((s) =>
    squash(s.textContent)
  )

async function mount(): Promise<void> {
  dispose = render(() => <BillsRedesign />, host)
  await vi.waitFor(
    () => {
      expect(host.querySelectorAll('[data-test-id="recurring-row"]').length).toBeGreaterThan(0)
      expect(cell('bills-calendar-card')).toContain('scheduled')
    },
    { timeout: 10_000 }
  )
}

describe('Remaining this month, on the example data', () => {
  it('is the two bills still due in December, and the calendar counts what the list does', async () => {
    // 21 December at 09:00 in Kiritimati, still the 20th in UTC.
    await seedOn(new Date(2026, 11, 21, 9))
    await mount()

    expect(kpi('kpi-remaining')).toEqual(['Remaining Dec', '€11.98', '2 left · 9 paid'])
    expect(cell('bills-calendar-card')).toContain('11 scheduled · 9 paid')
  }, 60_000)

  it('counts a yearly bill in full in the month it falls due', async () => {
    // 1 December at 05:00 in Kiritimati, still 30 November in UTC.
    await seedOn(new Date(2026, 11, 1, 5))
    await mount()
    // Every December date but the rent's and the car loan's, and the 310 car registration due on 12
    // December.
    expect(kpi('kpi-remaining')).toEqual(['Remaining Dec', '€682.94', '10 left · 2 paid'])
    expect(cell('bills-calendar-card')).toContain('12 scheduled · 2 paid')
  }, 60_000)
})
