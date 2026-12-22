/**
 * What the person's own entries, bills and loans say about the car: offered, ticked in a list, and
 * counted from then on. Over the local-first router, from the entries to the figure.
 *
 * Every name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyCarPlan } from '../../../../../shared/carCosts/plan'
import { billForm } from '../../../../../shared/contract/scenarios/bills'
import { loanForm } from '../../../../../shared/contract/scenarios/loans'
import { bumpProfileVersion, setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest, invalidateForRequest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { routeApiRequest } from '../../../core/storage/localApiRouter'
import CarCosts from '../CarCosts'
import type * as EntriesModule from '../../../../../shared/carCosts/entries'
import type { CarPick } from '../../../../../shared/carCosts/entries'
import type { CarPlan } from '../../../../../shared/carCosts/plan'
import type * as ApiModule from '../../../core/api'
import type { Profile } from '../../../types/models'

const ENTRIES = '/api/calculator/car-costs/entries'

const calls: string[] = []
let failEntries = false
/** Holds the entries' answer back until it is called. */
let holdEntries: Promise<void> | null = null

/** How often everything that can be added was worked out. */
const work = vi.hoisted(() => ({ addable: 0 }))
vi.mock('../../../../../shared/carCosts/entries', async (importOriginal) => {
  const actual = await importOriginal<typeof EntriesModule>()
  return {
    ...actual,
    addable: (...asked: Parameters<typeof actual.addable>) => {
      work.addable += 1
      return actual.addable(...asked)
    },
  }
})

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiHouseholdGet: async (path: string) => {
      calls.push(`GET ${path}`)
      if (failEntries) throw new Error('No answer')
      if (holdEntries) await holdEntries
      return actual.apiHouseholdGet(path)
    },
    apiPut: (path: string, ...rest: [unknown, never]) => {
      calls.push(`PUT ${path}`)
      return actual.apiPut(path, ...rest)
    },
  }
})

const ME = { id: 1, name: 'Robin Sample', created_at: '2026-01-01T00:00:00.000Z' }
const PARTNER = { id: 2, name: 'Sam Sample', created_at: ME.created_at }

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../../../core/storage/localApiRouter')
}, 60_000)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T10:00:00') })
  localStorage.clear()
  sessionStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  calls.length = 0
  failEntries = false
  holdEntries = null
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', ME)
  await db.add('profiles', PARTNER)
  setProfiles([ME, PARTNER] as unknown as Profile[])
  setCurrentProfile(ME as unknown as Profile)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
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

// ── What is there to find ────────────────────────────────────────────────────

async function add(path: string, body: unknown, profile = 1): Promise<number> {
  const reply = await routeApiRequest(path, {
    method: 'POST',
    headers: { 'X-Profile-Id': String(profile) },
    body: JSON.stringify(body),
  })
  expect(reply.status, path).toBeLessThan(300)
  return ((await reply.json()) as { id: number }).id
}

/** The twelve months before December 2026. */
const MONTHS = [
  '2025-12',
  ...Array.from({ length: 11 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`),
]

/** An expense in each of the twelve months. */
async function monthly(
  beneficiary: string,
  amount: number,
  category_id: number | null = null,
  profile = 1
) {
  for (const month of MONTHS) {
    await add(
      '/api/transactions',
      {
        date: `${month}-10`,
        type: 'expense',
        amount,
        beneficiary,
        description: '',
        ...(category_id === null ? {} : { category_id }),
      },
      profile
    )
  }
}

/** Three entries a month that are nobody's car: a month counts once it holds that many. */
async function lived() {
  const groceries = await add('/api/categories', { name: 'Groceries', type: 'expense' })
  for (let i = 0; i < 3; i++) await monthly('Orchard Corner Shop', 100, groceries)
}

/** Fuel 100 and insurance 40 a month, groceries, and a car loan. */
async function household() {
  await lived()
  await monthly('Tidemark Petrol', 100)
  const insurance = await add(
    '/api/bills',
    billForm({ name: 'Car insurance', amount: 40, dueDate: '2026-12-28' })
  )
  const loan = await add(
    '/api/loans',
    loanForm({ name: 'Car loan', principal: 12000, start_date: '2025-06-15' })
  )
  return { insurance, loan }
}

// ── The page ─────────────────────────────────────────────────────────────────

const at = (id: string, within: ParentNode = document) =>
  within.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const text = (id: string) => at(id)?.textContent?.trim() ?? ''
const number = (words: string) => Number(words.replace(/[^\d.-]/g, ''))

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

const put = async (car: Partial<CarPlan>, profile = 1) => {
  const cars = [{ ...emptyCarPlan(), ...car }]
  await (await getDB()).put('settings', { key: `car_costs:${profile}`, value: { cars } })
}
const stored = async (profile = 1) =>
  (
    (await (await getDB()).get('settings', `car_costs:${profile}`)) as {
      value: { cars: CarPlan[] }
    }
  )?.value.cars[0]

const sheet = () => at('car-found-sheet')!
const row = (key: string) => sheet().querySelector<HTMLElement>(`[data-row="${key}"]`)!
const box = (key: string) => row(key).querySelector<HTMLInputElement>('input')!
const small = (key: string) =>
  [...row(key).querySelectorAll('small')].map((el) => el.textContent!.trim())
const rows = () =>
  [...sheet().querySelectorAll<HTMLElement>('[data-row]')].map((el) => el.dataset.row!)
const use = () => at('car-found-use')!
/** A part's line on the page: where its figure comes from. */
const line = (part: string) => at(`car-part-${part}`)!.querySelector('small')!.textContent!.trim()
const amount = (part: string) =>
  number(at(`car-part-${part}`)!.querySelectorAll('span')[1].firstChild!.textContent!)
const openList = () => {
  at('car-found-open')!.click()
  expect(sheet()).not.toBeNull()
}
const saved = () =>
  vi.waitFor(
    () => {
      expect(text('car-status')).toBe('Saved')
    },
    { timeout: 3000 }
  )

function pays(key: string, part: string) {
  const select = row(key).querySelector('select')!
  select.value = part
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

function pick(id: string, value: string) {
  const select = at(id) as HTMLSelectElement
  select.value = value
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

function type(input: HTMLInputElement, value: string) {
  input.focus()
  input.value = value
  input.dispatchEvent(new InputEvent('input', { bubbles: true }))
}

describe('the offer', () => {
  it('says what looks like the car’s, and counts none of it before the person does', async () => {
    const { insurance, loan } = await household()
    await open()
    expect(text('car-offer')).toContain(
      '3 things in your entries look like this car’s, €140 a month and a loan.'
    )
    expect(line('energy')).toContain('Typical')
    expect(line('insurance')).toBe('Typical, compulsory only')
    const month = text('car-month')

    openList()
    expect(rows()).toEqual(['seen:energy', `bill:${insurance}`, `loan:${loan}`])
    expect(rows().every((key) => box(key).checked)).toBe(true)
    expect(text('car-month')).toBe(month)

    // Closing it is no answer.
    sheet().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(at('car-found-sheet')).toBeNull()
    expect(at('car-offer')).not.toBeNull()
    expect(text('car-month')).toBe(month)
    expect(calls.filter((call) => call.startsWith('PUT'))).toEqual([])
  })

  it('becomes a row that says what counts, once the person has looked', async () => {
    const { insurance, loan } = await household()
    await open()
    openList()
    expect(use().textContent).toBe('Use €140 a month and the loan')
    use().click()

    expect(at('car-found-sheet')).toBeNull()
    expect(at('car-offer')).toBeNull()
    expect(text('car-found-open')).toContain('3 ticked, 12 months')
    expect(text('car-found-open')).toContain('€140and the Car loan')
    expect([amount('energy'), line('energy')]).toEqual([100, 'Your entries, 12 months'])
    expect([amount('insurance'), line('insurance')]).toEqual([40, 'Your bill, monthly'])
    expect(line('interest')).toMatch(/^Car loan, €[\d,]+ left$/)
    // What is on screen still adds up.
    expect(number(text('car-paid')) + number(text('car-lost'))).toBe(number(text('car-month')))
    await saved()
    expect((await stored()).picks).toEqual<CarPick[]>([
      { from: 'seen', id: 'energy', part: 'energy' },
      { from: 'bill', id: insurance, part: 'insurance' },
      { from: 'loan', id: loan, part: 'loan' },
    ])
  })

  it('does not come back after None of these, and names what is new since', async () => {
    const { insurance } = await household()
    await open()
    openList()
    for (const key of rows()) box(key).click()
    expect(use().textContent).toBe('None of these')
    use().click()
    expect(at('car-offer')).toBeNull()
    expect(text('car-found-open')).toContain('Nothing ticked')
    expect(line('energy')).toContain('Typical')
    await saved()
    expect((await stored()).picks.map((one) => one.part)).toEqual([null, null, null])

    await add(
      '/api/bills',
      billForm({ name: 'Car registration', amount: 120, frequency: 'yearly' })
    )
    invalidateForRequest('/api/bills', 'POST', true)
    await vi.waitFor(() => {
      expect(text('car-found-open')).toContain('Nothing ticked, 1 new')
    })
    openList()
    expect(box(`bill:${insurance}`).checked).toBe(false)
  })

  it('is not made where there is nothing to find, and there is no row without any entries', async () => {
    await open()
    expect(at('car-offer')).toBeNull()
    expect(at('car-found-open')).toBeNull()

    await lived()
    invalidateForRequest('/api/transactions', 'POST', true)
    await vi.waitFor(() => {
      expect(text('car-found-open')).toContain('Nothing ticked')
    })
    expect(at('car-offer')).toBeNull()
    openList()
    expect(sheet().textContent).toContain('No category, payee or bill of yours names a car.')
    expect(at('car-found-search')).not.toBeNull()
  })
})

describe('the list', () => {
  it('adds up what is ticked, and moves a row to another part', async () => {
    const { insurance } = await household()
    await open()
    openList()
    box(`bill:${insurance}`).click()
    expect(use().textContent).toBe('Use €100 a month and the loan')
    expect(small(`bill:${insurance}`)[1]).toContain('Not the car’s')
    pays(`bill:${insurance}`, 'tolls')
    expect(box(`bill:${insurance}`).checked).toBe(true)
    expect(use().textContent).toBe('Use €140 a month and the loan')
    pays('seen:energy', '')
    expect(box('seen:energy').checked).toBe(false)
    use().click()
    expect([amount('tolls'), line('tolls')]).toEqual([40, 'Your bill, monthly'])
    expect(line('insurance')).toBe('Typical, compulsory only')
    expect(line('energy')).toContain('Typical')
  })

  it('has one loan at a time', async () => {
    const { loan } = await household()
    const older = await add(
      '/api/loans',
      loanForm({ name: 'Second car', start_date: '2026-02-15' })
    )
    await open()
    openList()
    const ticked = () => [loan, older].filter((id) => box(`loan:${id}`).checked)
    expect(ticked()).toHaveLength(1)
    for (const id of [loan, older, loan]) {
      if (!box(`loan:${id}`).checked) box(`loan:${id}`).click()
      expect(ticked()).toEqual([id])
    }
    use().click()
    expect(line('interest')).toMatch(/^Car loan, /)
  })

  it('asks what a name leaves open, and ticks nothing it is not sure of', async () => {
    await lived()
    await monthly('Gas', 60)
    await monthly('Lanternway Transit', 40)
    await open()
    expect(at('car-offer')).toBeNull()
    openList()
    expect(small('seen:gas')[0]).toBe('For the car or the home?')
    expect(small('seen:transit')[0]).toBe('Payee, 12 entries')
    box('seen:gas').click()
    expect(small('seen:gas')).toEqual(['Payee, 12 entries', 'Fuel'])
    expect(use().textContent).toBe('Use €60 a month')
  })

  it('asks about an installment and about the car’s own price, and counts neither', async () => {
    await lived()
    const car = await add('/api/categories', { name: 'Car', type: 'expense' })
    await monthly('Example Bank', 500, car)
    await monthly('Bracken Yard', 25, car)
    await add('/api/transactions', {
      date: '2026-03-04',
      type: 'expense',
      amount: 9500,
      beneficiary: 'Example Motors',
      description: '',
      category_id: car,
    })
    // 15,000 over 30 months without interest: 500 a month.
    const loan = await add(
      '/api/loans',
      loanForm({ name: 'Car loan', start_date: '2025-06-15', interest_rate: 0, term_months: 30 })
    )
    await open()
    expect(text('car-offer')).toContain('€25 a month and a loan.')
    openList()
    expect(rows()).toEqual([`rest:${car}`, `loan:${loan}`, 'seen:price', 'seen:installment'])
    expect(small('seen:installment')).toEqual(['Already in the loan?', 'Not the car’s'])
    expect(small('seen:price')).toEqual(['The car itself, or a repair?', 'Not the car’s'])
    expect([box('seen:installment').checked, box('seen:price').checked]).toEqual([false, false])
    expect(use().textContent).toBe('Use €25 a month and the loan')

    box('seen:price').click()
    expect(small('seen:price')).toEqual(['Payee, 1 entry', 'Service and repairs'])
  })

  it('works out what can be added once, however much is typed in the search', async () => {
    await household()
    await monthly('Bracken Yard', 25)
    await open()
    openList()
    work.addable = 0
    at('car-found-add')!.click()
    const search = at('car-found-search') as HTMLInputElement
    for (const words of ['y', 'ya', 'yar', 'yard']) type(search, words)
    expect(sheet().textContent).toContain('Bracken Yard')
    expect(work.addable).toBe(1)
  })

  it('shuts when the page is left, and is not there on the way back', async () => {
    await household()
    await open()
    openList()
    setPage('dashboard')
    expect(at('car-found-sheet')).toBeNull()
    setPage('carCosts')
    expect(at('car-found-sheet')).toBeNull()
    expect(calls.filter((call) => call.startsWith('PUT'))).toEqual([])
  })

  it('gives the focus to the row that took the offer’s place', async () => {
    await household()
    await open()
    at('car-found-open')!.focus()
    openList()
    use().focus()
    use().click()
    expect(at('car-offer')).toBeNull()
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(at('car-found-open'))
    })
    expect(at('car-found-open')!.textContent).toContain('From your entries')
  })

  it('stands over a figure that is no longer all typical', async () => {
    await household()
    await open()
    const heading = () => at('car-figure')!.querySelector('h2')!.textContent.trim()
    expect(heading()).toBe('So far, with typical costs')
    openList()
    use().click()
    expect(line('energy')).toBe('Your entries, 12 months')
    expect(line('service')).toContain('Typical')
    expect(heading()).toBe('So far')
  })

  it('finds a payee by its name, and counts it for the part chosen', async () => {
    await household()
    await monthly('Bracken Yard', 25)
    await open()
    openList()
    at('car-found-add')!.click()
    type(at('car-found-search') as HTMLInputElement, 'yard')
    const found = [...sheet().querySelectorAll('button')].filter((button) =>
      button.textContent.includes('Bracken Yard')
    )
    expect(found).toHaveLength(1)
    found[0].click()
    expect(at('car-found-search')).toBeNull()
    expect(box('payee:bracken yard').checked).toBe(true)
    expect(document.activeElement).toBe(box('payee:bracken yard'))
    expect(small('payee:bracken yard')[1]).toContain('Service and repairs')
    pays('payee:bracken yard', 'parking')
    use().click()
    expect([amount('parking'), line('parking')]).toEqual([25, 'Your entries, 12 months'])
  })

  it('leaves a typed figure in place, says so, and does not count it twice', async () => {
    const { insurance } = await household()
    await put({ costs: { insurance: { amount: 55, per: 'month' } } })
    await open()
    expect(text('car-offer')).toContain('€100 a month')
    openList()
    expect(small(`bill:${insurance}`)[0]).toBe('Your own figure is used')
    expect(use().textContent).toBe('Use €100 a month and the loan')
    use().click()
    expect([amount('insurance'), line('insurance')]).toEqual([55, 'Your figure, €55 a month'])

    // Taking it away goes back to the bill, not to the typical figure.
    at('car-part-insurance')!.querySelector('button')!.click()
    expect(text('car-clear-insurance')).toBe('Use your bill')
    at('car-clear-insurance')!.click()
    expect([amount('insurance'), line('insurance')]).toEqual([40, 'Your bill, monthly'])
    expect(at('car-clear-insurance')).toBeNull()
    at('car-choose-insurance')!.click()
    expect(sheet()).not.toBeNull()
  })
})

describe('what the fields make of it', () => {
  it('lists the loans under Still owed, and a typed debt takes the place of one', async () => {
    const { loan } = await household()
    await open()
    const owed = () => (at('car-owed') as HTMLSelectElement).value
    expect(owed()).toBe('nothing')
    pick('car-owed', `loan:${loan}`)
    expect(owed()).toBe(`loan:${loan}`)
    expect(line('interest')).toMatch(/^Car loan, /)
    // The rest is still offered.
    expect(text('car-offer')).toContain('€140 a month')
    pick('car-owed', 'some')
    expect(at('car-part-interest')).toBeNull()
    expect(at('car-owed-amount')).not.toBeNull()
    pick('car-owed', `loan:${loan}`)
    pick('car-owed', 'nothing')
    expect(at('car-part-interest')).toBeNull()
    await saved()
    const { owed: debt, picks } = await stored()
    expect([debt, picks]).toEqual([null, [{ from: 'loan', id: loan, part: null }]])
  })

  it('keeps a typed debt over a loan ticked in the list, until the loan is chosen', async () => {
    const { loan } = await household()
    await put({ owed: { amount: 3000, rate: 6, months: 20, on: '2026-12-22' } })
    await open()
    openList()
    expect(small(`loan:${loan}`)[0]).toBe('Your own figure is used')
    expect(use().textContent).toBe('Use €140 a month')
    use().click()
    expect(line('interest')).toBe('6% on €3,000')
    expect((at('car-owed') as HTMLSelectElement).value).toBe('some')
    pick('car-owed', `loan:${loan}`)
    expect(line('interest')).toMatch(/^Car loan, /)
    expect(at('car-owed-amount')).toBeNull()
    await saved()
    expect((await stored()).owed).toBeNull()
  })

  it('says nothing of a distance the fuel agrees with', async () => {
    // 1,200 a year at 1.56 a litre and 6.5 litres for 100 km: 11,800 km, and the page says 12,000.
    await household()
    await open()
    openList()
    use().click()
    expect(line('energy')).toBe('Your entries, 12 months')
    expect(at('car-bought')).toBeNull()
  })

  it('says what distance the fuel buys where the page says another, and takes it on a press', async () => {
    await lived()
    await monthly('Tidemark Petrol', 200)
    await open()
    openList()
    use().click()
    expect(text('car-bought')).toContain('Your fuel buys about 23,700 km.')
    at('car-bought')!.querySelector('button')!.click()
    expect((at('car-km') as HTMLInputElement).value).toBe('23,700 km')
    expect(at('car-bought')).toBeNull()
    await saved()
    expect((await stored()).kmPerYear).toBe(23700)
  })
})

describe('reading them', () => {
  it('waits for the entries a figure is made of, however late', async () => {
    await household()
    await put({ picks: [{ from: 'seen', id: 'energy', part: 'energy' }] })
    let answer!: () => void
    holdEntries = new Promise((resolve) => (answer = resolve))
    setPage('carCosts')
    dispose = render(() => <CarCosts />, host)
    await new Promise((resolve) => setTimeout(resolve, 1900))
    expect(at('car-month')).toBeNull()
    answer()
    await vi.waitFor(() => {
      expect(at('car-month')).not.toBeNull()
    })
    expect(line('energy')).toBe('Your entries, 12 months')
  })

  it('shows the page without them after a moment when no figure needs them', async () => {
    await household()
    holdEntries = new Promise(() => {})
    await open()
    expect(text('car-month')).toMatch(/^€\d+$/)
    expect(at('car-offer')).toBeNull()
  })

  it('says when they could not be read, keeps the page, and tries again on request', async () => {
    await household()
    await put({ picks: [{ from: 'seen', id: 'energy', part: 'energy' }] })
    failEntries = true
    await open()
    expect(at('car-entries-failed')).not.toBeNull()
    expect(line('energy')).toContain('Typical')
    failEntries = false
    at('car-entries-failed')!.querySelector('button')!.click()
    // The page stays where it is while it asks.
    expect(at('car-month')).not.toBeNull()
    await vi.waitFor(() => {
      expect(line('energy')).toBe('Your entries, 12 months')
    })
    expect(at('car-entries-failed')).toBeNull()
  })

  it('asks nothing of a profile shared as totals only', async () => {
    const shared = { ...ME, visibility: 'household_summary', is_owner: 0, household_id: 9 }
    setProfiles([shared] as unknown as Profile[])
    setCurrentProfile(shared as unknown as Profile)
    await open()
    expect(calls.filter((call) => call.includes(ENTRIES))).toEqual([])
    expect(at('car-found-open')).toBeNull()
  })

  it('reads the profiles in view, says whose each row is, and saves to the one in use', async () => {
    await household()
    const theirs = await add('/api/bills', billForm({ name: 'Car tax', amount: 30 }), 2)
    const policy = await add('/api/bills', billForm({ name: 'Car insurance', amount: 30 }), 2)
    localStorage.setItem('selectedProfileIds', JSON.stringify([1, 2]))
    await open()
    openList()
    expect(rows()).toContain(`bill:${policy}`)
    expect(rows()).not.toContain(`bill:${theirs}`)
    expect(small(`bill:${policy}`)[0]).toBe('Bill, monthly, Sam Sample')
    use().click()
    expect(line('insurance')).toBe('2 of your bills')
    await saved()
    expect((await stored(1)).picks.length).toBeGreaterThan(0)
    expect(await stored(2)).toBeUndefined()

    // With the partner's profile out of view their bill is not counted, and the choice is kept.
    localStorage.setItem('selectedProfileIds', JSON.stringify([1]))
    bumpProfileVersion()
    await vi.waitFor(() => {
      expect(line('insurance')).toBe('Your bill, monthly')
    })
    openList()
    expect(rows()).not.toContain(`bill:${policy}`)
    use().click()
    await saved()
    expect((await stored(1)).picks).toContainEqual({ from: 'bill', id: policy, part: 'insurance' })
  })
})
