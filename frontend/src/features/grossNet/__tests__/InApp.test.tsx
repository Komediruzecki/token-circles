/**
 * The two places the answer meets the app: the pay that arrived last, and the retirement plan. Run
 * through local-first's own handlers and store, so what is read and written is what the app has.
 * Invented names and amounts.
 */
import { render } from 'solid-js/web'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../../core/api'
import { lostAnswer } from '../../../core/apiError'
import { bumpProfileVersion, setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { routeApiRequest } from '../../../core/storage/localApiRouter'
import GrossNet from '../GrossNet'
import { SETTINGS_PREFIX } from '../payForm'
import type { Profile } from '../../../types/models'

const find = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

function at(id: string): HTMLElement {
  const el = find(id)
  if (!el) throw new Error(`no ${id} on the page`)
  return el
}
const words = (id: string) => at(id).textContent.replace(/\s+/g, ' ').trim()
const press = (id: string) => {
  at(id).click()
}

const PLAN = 'http://localhost/api/retirement/settings'
let close: (() => void) | undefined
let toasts: ReturnType<typeof vi.spyOn>

const person = (id: number, part: Partial<Profile> = {}): Profile =>
  ({ id, name: `Person ${id}`, created_at: '2026-01-01', ...part }) as Profile

function use(profile: Profile) {
  localStorage.setItem('currentProfileId', String(profile.id))
  localStorage.setItem('selectedProfileIds', `[${profile.id}]`)
  setCurrentProfile(profile)
}

let ids = 100

async function category(name: string, part: Record<string, unknown> = {}) {
  const id = ++ids
  const row = { id, name, type: 'income', parent_id: null, profile_id: 1, color: '#aa5500' }
  await (await getDB()).add('categories', { ...row, ...part })
  return id
}

async function arrived(category_id: number, date: string, amount: number, part = {}) {
  const row = { id: ++ids, type: 'income', description: 'Pay', currency: 'EUR', profile_id: 1 }
  await (await getDB()).add('transactions', { ...row, category_id, date, amount, ...part })
}

async function planOf(): Promise<Record<string, unknown>> {
  const res = await routeApiRequest(PLAN, { method: 'GET' })
  return ((await res.json()) as { settings: Record<string, unknown> }).settings
}
const storedPlan = async (id = 1) =>
  (
    (await (await getDB()).get('settings', `retirement_settings:${id}`)) as
      { value: unknown } | undefined
  )?.value

/** Until what was asked for has been answered. */
async function answers() {
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r))
}

async function open(now: string, settings: Record<string, unknown> = {}) {
  vi.setSystemTime(new Date(now))
  localStorage.setItem(`${SETTINGS_PREFIX}local:1`, JSON.stringify(settings))
  setPage('grossNet')
  const root = document.body.appendChild(document.createElement('div'))
  close = render(() => <GrossNet />, root)
  await answers()
}

const zone = process.env.TZ
beforeAll(() => {
  Element.prototype.scrollIntoView = () => {}
})
afterAll(() => {
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  __resetDataVersionsForTest()
  localStorage.setItem('finance_storage_mode', 'serverless')
  const db = await getDB()
  for (const store of ['profiles', 'categories', 'transactions', 'accounts', 'settings'] as const) {
    await db.clear(store)
  }
  for (const id of [1, 2]) await db.add('profiles', person(id))
  setProfiles([person(1), person(2)])
  use(person(1))
  toasts = vi.spyOn(api, 'showToast').mockImplementation(() => {})
})
afterEach(() => {
  close?.()
  close = undefined
  document.body.textContent = ''
  localStorage.clear()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('the salary that arrived', () => {
  it('stands beside the net, with what is between them', async () => {
    const pay = await category('Plaća')
    await arrived(pay, '2026-11-10', 1500.5)
    await open('2026-12-22T12:00:00')
    expect(words('gross-net-salary')).toContain('Your salary in November')
    expect(words('gross-net-salary')).toContain('€130.50 more than this net')
    expect(at('gross-net-salary').querySelector('b')?.textContent).toBe('€1,500.50')
  })

  it.each([
    [[1300], '€70.00 less than this net'],
    [[1370], 'Equal to this net'],
    [[1000, 370], '2 payments, equal to this net'],
    [[1370, 500, 0.1], '3 payments, €500.10 more than this net'],
  ])('of %j is "%s"', async (amounts, line) => {
    const pay = await category('Salary')
    for (const amount of amounts) await arrived(pay, '2026-11-10', amount)
    await open('2026-12-22T12:00:00')
    expect(at('gross-net-salary').querySelector('small')?.textContent).toBe(line)
  })

  it('is not there without one, and nothing asks for entries then', async () => {
    const other = await category('Flat share')
    await arrived(other, '2026-11-10', 900)
    const asked = vi.spyOn(api, 'apiGet')
    await open('2026-12-22T12:00:00')
    expect(find('gross-net-salary')).toBeNull()
    expect(asked.mock.calls.map(([url]) => url)).not.toContainEqual(
      expect.stringContaining('/api/transactions')
    )
  })

  it('is not there when the entries did not load', async () => {
    const pay = await category('Salary')
    await arrived(pay, '2026-11-10', 1500)
    const real = api.apiGet
    vi.spyOn(api, 'apiGet').mockImplementation(((url: string, ...rest: []) =>
      url.startsWith('/api/transactions')
        ? Promise.reject(new Error('offline'))
        : real(url, ...rest)) as typeof api.apiGet)
    await open('2026-12-22T12:00:00')
    expect(find('gross-net-salary')).toBeNull()
    expect(at('gross-net-answer').textContent).toBe('€1,370.00')
    expect(find('gross-net-use')).not.toBeNull()
  })

  it('counts both nets with a second job, in Simple and in the year view', async () => {
    const pay = await category('Salary')
    await arrived(pay, '2026-11-10', 1370)
    await arrived(pay, '2026-11-12', 400)
    await open('2026-12-22T12:00:00', { other: 400_00 })
    expect(words('gross-net-salary')).toMatch(/2 payments, €[\d.]+ (more|less) than both nets/)
    press('gross-net-tab-advanced')
    close?.()
    await open('2026-12-22T12:00:00', { mode: 'advanced', per: 'year', other: 400_00 })
    expect(words('gross-net-salary')).toContain('than both monthly nets')
  })

  it('is not compared with a contract for work', async () => {
    const pay = await category('Salary')
    await arrived(pay, '2026-11-10', 1370)
    await open('2026-12-22T12:00:00', { mode: 'advanced', kind: 'contract' })
    expect(find('gross-net-salary')).toBeNull()
  })

  it('is what an empty amount can start from, as the net', async () => {
    const pay = await category('Salary')
    await arrived(pay, '2026-11-10', 1370)
    await open('2026-12-22T12:00:00', { amount: null })
    expect(find('gross-net-salary')).toBeNull()
    expect(find('gross-net-use')).toBeNull()
    expect(words('gross-net-start')).toBe("Start from November's salary, €1,370.00")
    press('gross-net-start')
    expect((at('gross-net-amount') as HTMLInputElement).value).toBe('1,370')
    expect(at('gross-net-answer').textContent).toBe('€2,000.00')
    expect(find('gross-net-start')).toBeNull()
    expect(words('gross-net-salary')).toContain('Equal to this net')
    // The button is gone: a key press goes on in the field it filled.
    expect(document.activeElement).toBe(at('gross-net-amount'))
  })

  it('does not open the keyboard of a phone for a tap on it', async () => {
    const pay = await category('Salary')
    await arrived(pay, '2026-11-10', 1370)
    await open('2026-12-22T12:00:00', { amount: null })
    at('gross-net-start').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    expect(find('gross-net-start')).toBeNull()
    expect(document.activeElement).not.toBe(at('gross-net-amount'))
  })

  it('follows an entry written while the page is open', async () => {
    const pay = await category('Salary')
    await open('2026-12-22T12:00:00')
    expect(find('gross-net-salary')).toBeNull()
    await api.apiPost('/api/transactions', {
      type: 'income',
      description: 'Pay',
      category_id: pay,
      date: '2026-12-10',
      amount: 1400,
      currency: 'EUR',
    })
    await answers()
    expect(words('gross-net-salary')).toContain('Your salary in December')
  })
})

describe("the month is the person's own", () => {
  // Fourteen hours before UTC, eleven behind it, and where most of the people are.
  it.each([
    ['Pacific/Kiritimati', -840],
    ['Pacific/Pago_Pago', 660],
    ['Europe/Zagreb', -60],
  ])('around midnight on New Year in %s', async (name, offset) => {
    process.env.TZ = name
    expect(new Date(2026, 11, 31).getTimezoneOffset()).toBe(offset)
    const pay = await category('Salary')
    await arrived(pay, '2026-11-10', 1100)
    await arrived(pay, '2026-12-31', 1200)
    await arrived(pay, '2027-01-01', 1300)

    // Last second of the 30th: December's is not here yet.
    const seen: string[] = []
    for (const now of [
      new Date(2026, 11, 30, 23, 59, 59),
      new Date(2026, 11, 31, 0, 0, 1),
      new Date(2026, 11, 31, 23, 59, 59),
      new Date(2027, 0, 1, 0, 0, 1),
      new Date(2027, 1, 28, 23, 59, 59),
      new Date(2027, 2, 1, 0, 0, 1),
    ]) {
      await open(now.toISOString())
      seen.push(find('gross-net-salary')?.querySelector('b')?.textContent ?? 'none')
      close?.()
      document.body.textContent = ''
    }
    expect(seen).toEqual(['€1,100.00', '€1,200.00', '€1,200.00', '€1,300.00', '€1,300.00', 'none'])

    // The same page left open over midnight, and looked at again.
    await open(new Date(2026, 11, 30, 23, 59, 59).toISOString())
    vi.setSystemTime(new Date(2026, 11, 31, 0, 0, 1))
    document.dispatchEvent(new Event('visibilitychange'))
    await answers()
    expect(at('gross-net-salary').querySelector('b')?.textContent).toBe('€1,200.00')
  })
})

describe('whose it is', () => {
  it("shows the active profile's own, also when a household is on screen", async () => {
    const mine = await category('Salary')
    const theirs = await category('Salary', { profile_id: 2 })
    await arrived(mine, '2026-11-10', 1370)
    await arrived(theirs, '2026-11-10', 5000, { profile_id: 2 })
    localStorage.setItem('selectedProfileIds', '[1,2]')
    await open('2026-12-22T12:00:00')
    expect(at('gross-net-salary').querySelector('b')?.textContent).toBe('€1,370.00')
  })

  it("never shows the last profile's while the next one's is read", async () => {
    const mine = await category('Salary')
    await arrived(mine, '2026-11-10', 1370)
    await open('2026-12-22T12:00:00')
    expect(find('gross-net-salary')).not.toBeNull()
    use(person(2))
    bumpProfileVersion()
    expect(find('gross-net-salary')).toBeNull()
    expect(find('gross-net-use')).toBeNull()
    await answers()
    expect(find('gross-net-salary')).toBeNull()
    expect(find('gross-net-use')).not.toBeNull()
  })

  it('has no salary and no button for a profile shared as totals only, and asks for neither', async () => {
    const pay = await category('Salary')
    await arrived(pay, '2026-11-10', 1370)
    use(person(1, { visibility: 'household_summary', is_owner: false }))
    const asked = vi.spyOn(api, 'apiGet')
    await open('2026-12-22T12:00:00')
    expect(find('gross-net-salary')).toBeNull()
    expect(find('gross-net-use')).toBeNull()
    expect(asked).not.toHaveBeenCalled()
  })

  it('has the salary and no button for a profile shared to look at', async () => {
    const pay = await category('Salary')
    await arrived(pay, '2026-11-10', 1370)
    use(person(1, { visibility: 'household_view', is_owner: false }))
    await open('2026-12-22T12:00:00')
    expect(find('gross-net-salary')).not.toBeNull()
    expect(find('gross-net-use')).toBeNull()
  })
})

describe('an app that does not count in euro', () => {
  it('compares what is known in euro, guesses no rate and leaves the plan alone', async () => {
    const pay = await category('Salary')
    await arrived(pay, '2026-11-10', 1370, { amount_local: 1480 })
    localStorage.setItem('localCurrency', 'USD')
    await open('2026-12-22T12:00:00')
    expect(at('gross-net-salary').querySelector('b')?.textContent).toBe('€1,370.00')
    expect(find('gross-net-use')).toBeNull()
    close?.()
    document.body.textContent = ''
    await arrived(pay, '2026-11-11', 100, { currency: 'USD' })
    await open('2026-12-22T12:00:00')
    expect(find('gross-net-salary')).toBeNull()
  })
})

describe('the net in Retirement', () => {
  const note = () => at('gross-net-plan').querySelector('small')?.textContent
  const last = () =>
    toasts.mock.calls.at(-1) as unknown as [
      string,
      string,
      { action?: { label: string; onClick: () => void } },
    ]
  const save = (plan: Record<string, unknown>) =>
    routeApiRequest(PLAN, { method: 'PUT', body: JSON.stringify(plan) })

  it('goes in on the press alone, and Undo puts back a plan with nothing set', async () => {
    await open('2026-12-22T12:00:00')
    expect(words('gross-net-use')).toBe('Use this net in Retirement')
    expect(await storedPlan()).toBeUndefined()

    press('gross-net-use')
    await answers()
    expect(await storedPlan()).toEqual({ monthlyIncome: 1370 })
    expect(last()[0]).toBe("Monthly income in Retirement's Advanced is now €1,370.00.")
    expect(last()[2].action?.label).toBe('Undo')
    expect(words('gross-net-use')).toBe("Retirement's Advanced has this net")
    expect(at('gross-net-use').getAttribute('aria-disabled')).toBe('true')

    last()[2].action?.onClick()
    await answers()
    expect(await storedPlan()).toBeUndefined()
    expect(last()[0]).toBe("Monthly income in Retirement's Advanced is back to €0.00.")
    expect(words('gross-net-use')).toBe('Use this net in Retirement')
  })

  it('says what a plan counts now, and changes nothing else in it', async () => {
    await save({ mode: 'advanced', monthlyIncome: 2100, netWorth: 7000 })
    const before = await planOf()
    await open('2026-12-22T12:00:00')
    expect(note()).toBe('Monthly income there now: €2,100.00')
    press('gross-net-use')
    await answers()
    expect(await planOf()).toEqual({ ...before, monthlyIncome: 1370 })
    expect(words('gross-net-plan')).toBe('Retirement has this net')
    expect(last()[0]).toBe('Monthly income in Retirement is now €1,370.00.')

    // What is changed in Retirement in between stays when the income goes back.
    await save({ ...(await planOf()), netWorth: 9000 })
    last()[2].action?.onClick()
    await answers()
    expect(await planOf()).toEqual({ ...before, netWorth: 9000 })
  })

  it('names the mode that counts it when the plan is in Simple', async () => {
    await save({ mode: 'simple', monthlyIncome: 2100 })
    await open('2026-12-22T12:00:00')
    expect(note()).toBe('Monthly income in its Advanced now: €2,100.00')
    press('gross-net-use')
    await answers()
    expect((await planOf()).mode).toBe('simple')
  })

  it('does nothing when the plan already has it', async () => {
    await save({ mode: 'advanced', monthlyIncome: 1370 })
    const sent = vi.spyOn(api, 'apiPatch')
    await open('2026-12-22T12:00:00')
    press('gross-net-use')
    await answers()
    expect(sent).not.toHaveBeenCalled()
    expect(at('gross-net-plan').querySelector('small')).toBeNull()
  })

  it('takes both nets of two jobs', async () => {
    await open('2026-12-22T12:00:00', { other: 400_00 })
    expect(words('gross-net-use')).toBe('Use both nets in Retirement')
    press('gross-net-use')
    await answers()
    expect((await planOf()).monthlyIncome).toBeGreaterThan(1370)
  })

  it('sends one change however often it is pressed', async () => {
    const sent = vi.spyOn(api, 'apiPatch')
    await open('2026-12-22T12:00:00')
    press('gross-net-use')
    press('gross-net-use')
    await answers()
    expect(sent).toHaveBeenCalledTimes(1)
  })

  it('is put back in the plan it was pressed for, after a switch too', async () => {
    await save({ mode: 'advanced', monthlyIncome: 2100 })
    await open('2026-12-22T12:00:00')
    press('gross-net-use')
    await answers()
    use(person(2))
    bumpProfileVersion()
    await answers()
    last()[2].action?.onClick()
    await answers()
    expect(await storedPlan(1)).toMatchObject({ monthlyIncome: 2100 })
    expect(await storedPlan(2)).toBeUndefined()
  })

  it('offers no Undo when the answer was lost, for what it was is not known', async () => {
    await open('2026-12-22T12:00:00')
    vi.spyOn(api, 'apiPatch').mockResolvedValueOnce(lostAnswer())
    press('gross-net-use')
    await answers()
    expect(last()[0]).toBe(
      "Monthly income in Retirement's Advanced is now €1,370.00. To undo it, open Retirement."
    )
    expect(last()[2].action).toBeUndefined()
  })

  it('says a refusal in its own words and leaves the button to press again', async () => {
    await open('2026-12-22T12:00:00')
    vi.spyOn(api, 'apiPatch').mockRejectedValueOnce(new Error('offline'))
    press('gross-net-use')
    await answers()
    expect(last().slice(0, 2)).toEqual(["Couldn't change the plan. Try again.", 'error'])
    expect(at('gross-net-use').getAttribute('aria-disabled')).toBe('false')
  })
})
