/**
 * The Car costs page over the local-first router: what it shows adds up, what is typed is saved to
 * the profile it was typed on, and a field that does not fit costs nothing else.
 *
 * Every name and amount is invented.
 */
import { batch } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CAR_COSTS_MESSAGES as M, emptyCarPlan } from '../../../../../shared/carCosts/plan'
import { bumpProfileVersion, setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest, invalidateForRequest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import CarCosts from '../CarCosts'
import type * as ApiModule from '../../../core/api'
import type { Profile } from '../../../types/models'

const calls: string[] = []
let refuse: { method: string; error: Error } | null = null
/** Holds the next read's answer back until it is called. */
let holdRead: Promise<void> | null = null

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  const through =
    (method: 'apiGet' | 'apiPut') =>
    (path: string, ...rest: unknown[]) => {
      calls.push(`${method} ${path}`)
      if (refuse?.method === method) return Promise.reject(refuse.error)
      const held = method === 'apiGet' ? holdRead : null
      const answer = (actual[method] as (...args: unknown[]) => Promise<unknown>)(path, ...rest)
      return held ? answer.then((value) => held.then(() => value)) : answer
    }
  return { ...actual, apiGet: through('apiGet'), apiPut: through('apiPut') }
})

const ME = { id: 1, name: 'Robin Sample', created_at: '2026-01-01T00:00:00.000Z' }
const PARTNER = { id: 2, name: 'Sam Sample', created_at: ME.created_at }
const HATCHBACK = {
  ...emptyCarPlan(),
  name: 'Hatchback',
  worth: 9500,
  registeredYear: 2018,
  kmPerYear: 12000,
  owed: { amount: 2333.63, rate: 4.9, months: 7 },
  costs: { insurance: { amount: 120, per: 'month' as const } },
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../../../core/storage/localApiRouter')
}, 60_000)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T10:00:00') })
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  calls.length = 0
  refuse = null
  holdRead = null
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', ME)
  await db.add('profiles', PARTNER)
  setProfiles([ME, PARTNER] as unknown as Profile[])
  setCurrentProfile(ME as unknown as Profile)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  setProfiles([])
  setCurrentProfile(null)
  vi.unstubAllGlobals()
  vi.useRealTimers()
  localStorage.clear()
})

const at = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const text = (id: string) => at(id)?.textContent?.trim() ?? ''
const field = (id: string) => at(id) as HTMLInputElement

const stored = async (profile = 1) =>
  (
    (await (await getDB()).get('settings', `car_costs:${profile}`)) as {
      value: { cars: unknown[] }
    }
  )?.value.cars

const put = async (cars: unknown[], profile = 1) => {
  await (await getDB()).put('settings', { key: `car_costs:${profile}`, value: { cars } })
}

async function open(): Promise<void> {
  setPage('carCosts')
  dispose = render(() => <CarCosts />, host)
  await vi.waitFor(
    () => {
      expect(at('car-fields')).not.toBeNull()
    },
    { timeout: 5000 }
  )
}

/** Types into a field a character at a time, as a person does. */
function type(input: HTMLInputElement, value: string) {
  input.focus()
  input.value = ''
  for (let i = 1; i <= value.length; i++) {
    input.value = value.slice(0, i)
    input.dispatchEvent(new InputEvent('input', { bubbles: true }))
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe(value.slice(0, i))
  }
  if (value === '') input.dispatchEvent(new InputEvent('input', { bubbles: true }))
}

function choose(id: string, value: string) {
  const select = at(id) as HTMLSelectElement
  select.value = value
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

const press = (id: string) => {
  ;(at(id)!.querySelector('button') ?? at(id)!).click()
}
const saved = () =>
  vi.waitFor(
    () => {
      expect(text('car-status')).toBe('Saved')
    },
    { timeout: 3000 }
  )
const number = (words: string) => Number(words.replace(/[^\d.-]/g, ''))

/** The month's figures of the rows of one group. */
function rows(paid: boolean): number[] {
  const list = at(paid ? 'car-paid' : 'car-lost')!.closest('div')!.nextElementSibling!
  return [...list.querySelectorAll('li')].flatMap((row) => {
    const amount = [...row.querySelectorAll('span')].at(-1)!
    const words = amount.firstChild!.textContent!
    return words === 'Add' ? [] : [words.startsWith('under') ? 0 : number(words)]
  })
}
const sum = (list: number[]) => list.reduce((total, one) => total + one, 0)

describe('what the page shows', () => {
  it.each([
    ['nothing typed yet', null],
    ['a car with a loan', HATCHBACK],
    ['a car worth nothing', { ...HATCHBACK, worth: 0, owed: null }],
    ['40,000 km a year', { ...HATCHBACK, kmPerYear: 40000 }],
    [
      'odd amounts',
      { ...HATCHBACK, worth: 12345.67, costs: { tolls: { amount: 33.33, per: 'month' } } },
    ],
  ])('adds up, with %s', async (_, car) => {
    if (car) await put([car])
    await open()
    const lost = at('car-lost') ? number(text('car-lost')) : 0
    expect(sum(rows(true))).toBe(number(text('car-paid')))
    if (at('car-lost')) expect(sum(rows(false))).toBe(lost)
    expect(number(text('car-paid')) + lost).toBe(number(text('car-month')))
    // The road has a dash for each cent in the figure above it.
    const cents = number(text('car-km-cost'))
    expect(cents).toBeGreaterThan(5)
    expect(host.querySelectorAll('[data-test-id="car-road"] rect')).toHaveLength(cents)
  })

  it('asks first where there is no car yet, and shows its figure first once there is', async () => {
    await open()
    const before = (a: string, b: string) =>
      Boolean(at(a)!.compareDocumentPosition(at(b)!) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(before('car-fields', 'car-figure')).toBe(true)
    expect(text('car-figure')).toContain('So far, with typical costs')
    expect(at('car-fields')!.querySelector('h2')!.textContent).toBe('Your car')
    // Typing the first answer does not move the page under the person's finger.
    type(field('car-worth'), '9500')
    field('car-worth').blur()
    await saved()
    expect(before('car-fields', 'car-figure')).toBe(true)
    // Nor does reading the saved car again, after another tab changed something.
    invalidateForRequest('/api/settings', 'PUT', true)
    await vi.waitFor(() => {
      expect(calls.filter((one) => one.startsWith('apiGet'))).toHaveLength(2)
    })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(before('car-fields', 'car-figure')).toBe(true)

    dispose!()
    await open()
    expect(before('car-figure', 'car-fields')).toBe(true)
  })

  it('leaves the two readings out where they are the same', async () => {
    await put([{ ...HATCHBACK, worth: 0, owed: null }])
    await open()
    expect(at('car-readings')).toBeNull()
  })

  it('reads the year both ways from the figures it shows', async () => {
    await put([HATCHBACK])
    await open()
    const [leaves, costs] = [...at('car-readings')!.querySelectorAll('strong')].map((one) =>
      number(one.textContent)
    )
    const [kept, lost] = [...at('car-readings')!.querySelectorAll('li')].map((one) =>
      number(one.textContent)
    )
    expect(kept).toBe(2334)
    expect(costs).toBe(number(text('car-year-cost')))
    expect(leaves - kept).toBe(costs - lost)
  })
})

describe('typing', () => {
  it('says what is wrong when the field is left, and keeps the last figure that fitted', async () => {
    await put([HATCHBACK])
    await open()
    const month = text('car-month')
    type(field('car-km'), '15')
    expect(at('car-fields')!.textContent).not.toContain(M.kmPerYear)
    expect(text('car-month')).toBe(month)
    field('car-km').blur()
    expect(field('car-km').getAttribute('aria-invalid')).toBe('true')
    const words = field('car-km').getAttribute('aria-describedby')!
    expect(document.getElementById(words)!.textContent).toBe(M.kmPerYear)

    type(field('car-km'), '15000')
    expect(field('car-km').getAttribute('aria-invalid')).toBeNull()
    expect(text('car-month')).not.toBe(month)
    field('car-km').blur()
    expect(field('car-km').value).toBe('15,000 km')
    await saved()
    expect(await stored()).toEqual([{ ...HATCHBACK, kmPerYear: 15000 }])
  })

  it('saves the other answers while a debt is half typed', async () => {
    await open()
    choose('car-owed', 'some')
    type(field('car-owed-amount'), '4000')
    type(field('car-worth'), '9500')
    field('car-worth').blur()
    await saved()
    expect(await stored()).toEqual([{ ...emptyCarPlan(), worth: 9500 }])
    // Leaving the debt says what it still lacks.
    expect(at('car-fields')!.textContent).toContain(M.owedRate)
    expect(at('car-fields')!.textContent).toContain(M.owedMonths)
    expect(at('car-fields')!.textContent).not.toContain(M.owedAmount)

    type(field('car-owed-rate'), '4,9')
    type(field('car-owed-months'), '12')
    await vi.waitFor(async () => {
      expect(await stored()).toEqual([
        { ...emptyCarPlan(), worth: 9500, owed: { amount: 4000, rate: 4.9, months: 12 } },
      ])
    })
  })

  it('goes back to the typical figure when a field is emptied', async () => {
    await put([HATCHBACK])
    await open()
    type(field('car-worth'), '')
    field('car-worth').blur()
    expect(field('car-worth').value).toBe('')
    expect(field('car-worth').placeholder).toBe('€8,000')
    await saved()
    expect(await stored()).toEqual([{ ...HATCHBACK, worth: null }])
  })

  it('drops a price per litre with the fuel it was for', async () => {
    await put([{ ...HATCHBACK, use: 7, energyPrice: 1.6 }])
    await open()
    choose('car-power', 'diesel')
    await saved()
    expect(await stored()).toMatchObject([{ power: 'diesel', use: 7, energyPrice: null }])
    choose('car-power', 'electric')
    await vi.waitFor(async () => {
      expect(await stored()).toMatchObject([{ power: 'electric', use: null, energyPrice: null }])
    })
  })

  it('keeps the profile’s other cars', async () => {
    const second = { ...emptyCarPlan(), name: 'Van' }
    await put([HATCHBACK, second])
    await open()
    type(field('car-worth'), '9000')
    await saved()
    expect(await stored()).toEqual([{ ...HATCHBACK, worth: 9000 }, second])
  })
})

describe('a part', () => {
  it('takes the person’s figure in place of the typical one, and gives it back', async () => {
    await put([HATCHBACK])
    await open()
    expect(text('car-part-parking')).toContain('Not in yet')
    press('car-part-parking')
    type(field('car-cost-parking'), '45')
    field('car-cost-parking').blur()
    expect(text('car-part-parking')).toContain('Your figure, €45 a month')
    // The row stays where it is while it is open, though it is no longer the cheapest.
    const order = () => [...at('car-parts')!.querySelectorAll('li')].map((row) => row.dataset.part)
    expect(order().slice(-4)).toEqual(['parking', 'tolls', 'value', 'tied'])
    choose('car-per-parking', 'year')
    expect(text('car-part-parking')).toContain('Your figure, €45 a year')
    await saved()
    expect(await stored()).toMatchObject([{ costs: { parking: { amount: 45, per: 'year' } } }])
    press('car-clear-parking')
    expect(text('car-part-parking')).toContain('Not in yet')
  })

  it('takes a later worth, from the worth on the page', async () => {
    await open()
    press('car-part-value')
    type(field('car-later-worth'), '5000')
    field('car-later-worth').blur()
    await saved()
    expect(await stored()).toMatchObject([{ worth: 8000, later: { worth: 5000, years: 5 } }])
    expect(text('car-part-value')).toContain('€8,000 to €7,282 in a year')
    expect(text('car-part-value')).toContain('Use the typical figure')
  })
})

describe('saving', () => {
  it('goes to the profile that was typed on, when another is chosen before it went', async () => {
    await put([{ ...HATCHBACK, name: 'Estate' }], 2)
    await open()
    type(field('car-worth'), '7000')
    batch(() => {
      localStorage.setItem('currentProfileId', '2')
      setCurrentProfile(PARTNER as unknown as Profile)
      bumpProfileVersion()
    })
    await vi.waitFor(() => {
      expect(text('car-figure')).toContain('Estate')
    })
    expect(await stored(1)).toEqual([{ ...emptyCarPlan(), worth: 7000 }])
    expect(await stored(2)).toEqual([{ ...HATCHBACK, name: 'Estate' }])
    expect(field('car-worth').value).toBe('€9,500')
    // Saved is said of the car on the page, not of the one left behind.
    expect(text('car-status')).toBe('')
  })

  it('is not undone by an older answer that comes after the typing', async () => {
    await put([HATCHBACK])
    await open()
    let answer = () => {}
    holdRead = new Promise((resolve) => (answer = resolve))
    invalidateForRequest('/api/settings', 'PUT', true)
    await vi.waitFor(() => {
      expect(calls.filter((one) => one.startsWith('apiGet'))).toHaveLength(2)
    })
    type(field('car-worth'), '7000')
    const month = text('car-month')
    answer()
    await saved()
    expect(text('car-month')).toBe(month)
    field('car-worth').blur()
    expect(field('car-worth').value).toBe('€7,000')
    expect(await stored()).toEqual([{ ...HATCHBACK, worth: 7000 }])
  })

  it('is given up when the profile it was typed on is gone', async () => {
    await open()
    type(field('car-worth'), '7000')
    await (await getDB()).delete('profiles', 1)
    localStorage.setItem('currentProfileId', '2')
    setCurrentProfile(PARTNER as unknown as Profile)
    bumpProfileVersion()
    await vi.waitFor(() => {
      expect(field('car-worth').value).toBe('')
    })
    expect(at('car-save-failed')).toBeNull()
    expect(await stored(1)).toBeUndefined()
    expect(await stored(2)).toBeUndefined()
    expect(text('car-status')).toBe('')
  })

  it('says when it failed, and tries again on request', async () => {
    await open()
    refuse = { method: 'apiPut', error: new TypeError('Failed to fetch') }
    type(field('car-worth'), '7000')
    await vi.waitFor(
      () => {
        expect(at('car-save-failed')).not.toBeNull()
      },
      { timeout: 3000 }
    )
    expect(text('car-save-failed')).toContain("Couldn't save your car.")
    expect(await stored()).toBeUndefined()
    refuse = null
    press('car-save-failed')
    await saved()
    expect(at('car-save-failed')).toBeNull()
    expect(await stored()).toMatchObject([{ worth: 7000 }])
  })

  it('does not happen where the profile is shared as View only', async () => {
    const shared = { ...ME, visibility: 'household_view', is_owner: 0, household_id: 9 }
    setProfiles([shared] as unknown as Profile[])
    setCurrentProfile(shared as unknown as Profile)
    await put([HATCHBACK])
    await open()
    const month = text('car-month')
    type(field('car-worth'), '20000')
    expect(text('car-month')).not.toBe(month)
    expect(text('car-status')).toBe('View only: nothing here is saved')
    await new Promise((resolve) => setTimeout(resolve, 800))
    expect(calls.filter((call) => call.startsWith('apiPut'))).toEqual([])
    expect(await stored()).toEqual([HATCHBACK])
  })

  it('asks nothing of a profile shared as totals only', async () => {
    const shared = { ...ME, visibility: 'household_summary', is_owner: 0, household_id: 9 }
    setProfiles([shared] as unknown as Profile[])
    setCurrentProfile(shared as unknown as Profile)
    await open()
    expect(calls).toEqual([])
    expect(text('car-status')).toBe('Totals only: nothing here is saved')
    expect(text('car-month')).toMatch(/^€\d+$/)
  })
})

it('offers no empty car to type over when the saved one could not be read', async () => {
  await put([HATCHBACK])
  refuse = { method: 'apiGet', error: new TypeError('Failed to fetch') }
  setPage('carCosts')
  dispose = render(() => <CarCosts />, host)
  await vi.waitFor(() => {
    expect(at('page-failure')).not.toBeNull()
  })
  expect(at('car-fields')).toBeNull()
  refuse = null
  press('page-failure-retry')
  await vi.waitFor(() => {
    expect(text('car-figure')).toContain('Hatchback')
  })
})
