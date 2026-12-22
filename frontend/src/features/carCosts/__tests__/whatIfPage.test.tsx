/**
 * What if and Afford over the local-first router: every gap is the difference of the figures beside
 * it, what is typed is saved with the car and read back, and nobody without a car, a loan or a pay
 * entry finds a tab empty.
 *
 * Every name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CAR_COSTS_MESSAGES as M, emptyCarPlan } from '../../../../../shared/carCosts/plan'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { routeApiRequest } from '../../../core/storage/localApiRouter'
import CarCosts from '../CarCosts'
import type { CarPlan } from '../../../../../shared/carCosts/plan'
import type * as ApiModule from '../../../core/api'
import type { Profile } from '../../../types/models'

/** Every save on its way: the page sends what is waiting when it closes, after the test's end. */
const saves: Promise<unknown>[] = []
vi.mock('../../../core/api', async (importOriginal) => {
  const real = await importOriginal<typeof ApiModule>()
  const apiPut: typeof real.apiPut = (...asked) => {
    const answer = real.apiPut(...asked)
    saves.push(answer)
    return answer as never
  }
  return { ...real, apiPut }
})

const ME = { id: 1, name: 'Robin Sample', created_at: '2026-01-01T00:00:00.000Z' }
const HATCHBACK: CarPlan = {
  ...emptyCarPlan(),
  name: 'Hatchback',
  worth: 9500,
  worthOn: '2026-12-01',
  registeredYear: 2018,
  kmPerYear: 12000,
  owed: { amount: 2333.63, rate: 4.9, months: 7, on: '2026-12-22' },
  costs: {
    energy: { amount: 104, per: 'month' },
    insurance: { amount: 120, per: 'month' },
    registration: { amount: 310, per: 'year' },
    parking: { amount: 22, per: 'month' },
    tolls: { amount: 96, per: 'year' },
  },
}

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
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', ME)
  setProfiles([ME] as unknown as Profile[])
  setCurrentProfile(ME as unknown as Profile)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  window.location.hash = '#carCosts/what-if'
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(async () => {
  dispose?.()
  dispose = undefined
  while (saves.length > 0) {
    await saves.shift()?.catch(() => {})
    await new Promise((next) => setTimeout(next))
  }
  host.remove()
  window.location.hash = ''
  setProfiles([])
  setCurrentProfile(null)
  vi.unstubAllGlobals()
  vi.useRealTimers()
  localStorage.clear()
})

const at = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const text = (id: string) => at(id)?.textContent?.trim() ?? ''
const units = (words: string) => Number(words.replace(/[^\d]/g, ''))
const put = async (car: Partial<CarPlan>) => {
  const cars = [{ ...emptyCarPlan(), ...car }]
  await (await getDB()).put('settings', { key: 'car_costs:1', value: { cars } })
}
const stored = async () =>
  ((await (await getDB()).get('settings', 'car_costs:1')) as { value: { cars: CarPlan[] } })?.value
    .cars[0]
const waitFor = (check: () => void) => vi.waitFor(check, { timeout: 5000 })

async function open(tab: 'what-if' | 'afford' | 'costs' = 'what-if') {
  window.location.hash = tab === 'costs' ? '#carCosts' : `#carCosts/${tab}`
  setPage('carCosts')
  dispose = render(() => <CarCosts />, host)
  const first = { 'what-if': 'car-choices', afford: 'car-pay', costs: 'car-fields' }[tab]
  await waitFor(() => {
    expect(at(first)).not.toBeNull()
  })
}

function type(id: string, value: string) {
  const input = at(id) as HTMLInputElement
  input.focus()
  input.value = value
  input.dispatchEvent(new InputEvent('input', { bubbles: true }))
  input.blur()
}

function choose(id: string, value: string) {
  const select = at(id) as HTMLSelectElement
  select.value = value
  select.dispatchEvent(new Event('change', { bubbles: true }))
}
const press = (id: string) => {
  at(id)!.click()
}
/** The two columns of figures, by a row's name. */
const sides = () =>
  Object.fromEntries(
    [...at('car-sides')!.querySelectorAll('tbody tr')].map((row) => [
      row.querySelector('th')!.textContent,
      [...row.querySelectorAll('td')].map((cell) => cell.textContent),
    ])
  )

describe('the tabs', () => {
  it('have addresses that open them, and Back returns to the one before', async () => {
    await open('costs')
    expect(at('car-tab-costs')!.getAttribute('aria-selected')).toBe('true')
    press('car-tab-afford')
    await waitFor(() => {
      expect(at('car-pay')).not.toBeNull()
    })
    expect(window.location.hash).toBe('#carCosts/afford')
    expect(at('car-tab-afford')!.getAttribute('aria-selected')).toBe('true')
    expect(at('car-fields')).toBeNull()
    window.history.back()
    await waitFor(() => {
      expect(at('car-fields')).not.toBeNull()
    })
  })

  it('go by the arrow keys, round the end', async () => {
    await open('costs')
    const arrow = (key: string) => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    }
    at('car-tab-costs')!.focus()
    arrow('ArrowLeft')
    await waitFor(() => {
      expect(at('car-pay')).not.toBeNull()
    })
    expect(document.activeElement).toBe(at('car-tab-afford'))
    expect(at('car-tab-costs')!.tabIndex).toBe(-1)
  })
})

describe('What if', () => {
  it('says the gap between the two figures it shows, for each choice', async () => {
    await put(HATCHBACK)
    await open()
    for (const choice of ['sell', 'cheaper', 'electric', 'less']) {
      press(`car-choice-${choice}`)
      expect(at(`car-choice-${choice}`)!.getAttribute('aria-checked')).toBe('true')
      const [keep, instead] = sides()['Costs you, average month'].map((cell) => units(cell!))
      expect(units(text('car-saved'))).toBe(Math.abs(keep - instead))
      const small = at(`car-choice-${choice}`)!.querySelector('small')!.textContent
      expect(units(small)).toBe(Math.abs(keep - instead))
      expect(small.startsWith(instead < keep ? '−' : '+')).toBe(true)
      expect(text('car-verdict-figures')).toContain(
        instead < keep ? 'less a month' : 'more a month'
      )
      const [all, other] = sides()['Over 5 years'].map((cell) => units(cell!))
      expect(units(text('car-saved-total'))).toBe(Math.abs(all - other))
    }
  })

  it('counts over the years chosen', async () => {
    await put(HATCHBACK)
    await open()
    const five = text('car-saved-total')
    choose('car-years', '10')
    expect(text('car-saved-total')).not.toBe(five)
    expect(Object.keys(sides())).toContain('Over 10 years')
    expect(Object.keys(sides())).toContain('Car worth in 10 years')
    choose('car-years', '1')
    expect(Object.keys(sides())).toContain('Over 1 year')
  })

  it('takes the presses on a pass, a taxi and a rented car, and stops at none', async () => {
    await put(HATCHBACK)
    await open()
    const before = units(sides()['Leaves your account now'][1]!)
    press('car-passes-more')
    expect(text('car-passes')).toBe('2')
    expect(units(sides()['Leaves your account now'][1]!)).toBe(before + 48)
    press('car-rent-less')
    press('car-rent-less')
    expect(text('car-rent')).toBe('0 days')
    expect(at('car-rent-less')!.getAttribute('aria-disabled')).toBe('true')
    press('car-rent-less')
    expect(text('car-rent')).toBe('0 days')
    press('car-taxi-more')
    expect(text('car-taxi')).toBe('80 km')
    await waitFor(() => {
      expect(text('car-tab-status')).toBe('Saved')
    })
    expect((await stored()).whatIf).toMatchObject({ passes: 2, rentDays: 0, taxiKm: 80 })
  })

  it('opens each line into its prices, and another city takes a typed one away', async () => {
    await put(HATCHBACK)
    await open()
    expect(text('car-pass-line')).toContain('Zagreb, €47.78 each')
    press('car-pass-line')
    type('car-mix-passPrice', '30')
    expect(text('car-pass-line')).toContain('€30 each')
    expect(text('car-pass-line')).not.toContain('Zagreb')
    choose('car-mix-passCity', 'split')
    expect(text('car-pass-line')).toContain('Split, €35 each')
    expect((at('car-mix-passPrice') as HTMLInputElement).value).toBe('')
  })

  it('says what is wrong with a price, and counts with the one before it', async () => {
    await put(HATCHBACK)
    await open()
    press('car-choice-cheaper')
    type('car-cheaper-price', '3000')
    const month = sides()['Costs you, average month'][1]
    press('car-cheaper-line')
    type('car-cheaper-insurance', '-5')
    expect(host.textContent).toContain(M.cost)
    expect(sides()['Costs you, average month'][1]).toBe(month)
    type('car-cheaper-price', '0')
    expect(host.textContent).toContain(M.price)
    expect(sides()['Costs you, average month'][1]).toBe(month)
    // An answer in another field counts meanwhile.
    type('car-cheaper-kmPerYear', '6000')
    expect(units(sides()['Costs you, average month'][1]!)).toBeLessThan(units(month!))
    await waitFor(async () => {
      expect((await stored()).whatIf.cheaper.kmPerYear).toBe(6000)
    })
    expect((await stored()).whatIf.cheaper).toMatchObject({ price: 3000, insurance: null })
  })

  it('works for someone without a car, and typing here does not make one', async () => {
    await open()
    expect(units(text('car-saved'))).toBeGreaterThan(0)
    press('car-passes-more')
    await waitFor(() => {
      expect(text('car-tab-status')).toBe('Saved')
    })
    dispose!()
    host.replaceChildren()
    await open('costs')
    // The questions still come first: a fresh page has no "Edit" beside the car's name.
    expect(at('car-edit')).toBeNull()
    expect(text('car-figure')).toContain('So far, with typical costs')
  })

  it('says what goes back into the pocket, or what has to be put in', async () => {
    await put(HATCHBACK)
    await open()
    expect(sides()['Money freed today']).toEqual(['–', '€7,166'])
    dispose!()
    host.replaceChildren()
    await put({ ...HATCHBACK, worth: 1000 })
    await open()
    expect(sides()['Put in today']).toEqual(['–', '€1,334'])
    press('car-choice-less')
    expect(Object.keys(sides())).not.toContain('Put in today')
  })

  it('names a typical car as one, until something of the person’s own is typed', async () => {
    await open()
    const heads = () =>
      [...at('car-sides')!.querySelectorAll('thead th')].map((th) => th.textContent)
    expect(heads()).toEqual(['Typical car', 'Sell it'])
    expect(text('car-strips')).toContain('Typical car')
    dispose!()
    host.replaceChildren()
    await put({ worth: 7000 })
    await open()
    expect(heads()).toEqual(['Keep it', 'Sell it'])
    expect(text('car-strips')).not.toContain('Typical car')
  })

  it('names no winner in a currency without a rate before every price is there', async () => {
    localStorage.setItem('localCurrency', 'CZK')
    const costs = Object.fromEntries(
      ['energy', 'insurance', 'registration', 'service', 'tyres'].map((part) => [
        part,
        { amount: 12000, per: 'year' },
      ])
    ) as CarPlan['costs']
    await put({ worth: 200000, costs })
    await open()
    expect(text('car-pass-line')).toContain('No price yet')
    expect(text('car-waiting')).toBe(
      'Waiting for the price of a pass, the price of a taxi and the price of a rented car.'
    )
    expect(at('car-saved')).toBeNull()
    expect(at('car-sides')).toBeNull()
    expect(at('car-owning')).toBeNull()
    expect(at('car-choice-sell')!.querySelector('small')).toBeNull()
    expect(at('car-choice-less')!.querySelector('small')).not.toBeNull()
    press('car-pass-line')
    type('car-mix-passPrice', '550')
    press('car-rent-less')
    press('car-rent-less')
    expect(text('car-waiting')).toBe('Waiting for the price of a taxi.')
    press('car-taxi-line')
    type('car-mix-taxiPrice', '28')
    expect(at('car-waiting')).toBeNull()
    expect(units(sides()['Leaves your account now'][1]!)).toBe(550 + 60 * 28)
  })
})

describe('Afford', () => {
  async function add(path: string, body: unknown) {
    const reply = await routeApiRequest(path, {
      method: 'POST',
      headers: { 'X-Profile-Id': '1' },
      body: JSON.stringify(body),
    })
    expect(reply.ok).toBe(true)
    return ((await reply.json()) as { id: number }).id
  }
  /** An amount without the share of net pay under it. */
  const amount = (id: string) => units(at(id)!.firstChild!.textContent ?? '')

  /** Three months of pay and rent. */
  async function months() {
    for (const month of ['09', '10', '11']) {
      await add('/api/transactions', {
        date: `2026-${month}-01`,
        type: 'income',
        amount: 2400,
        description: 'Pay',
      })
      await add('/api/transactions', {
        date: `2026-${month}-02`,
        type: 'expense',
        amount: 900,
        description: 'Rent',
      })
      await add('/api/transactions', {
        date: `2026-${month}-12`,
        type: 'expense',
        amount: 300,
        description: 'Food',
      })
    }
  }

  it('starts from the median pay, says so, and has no rows it cannot fill', async () => {
    await open('afford')
    expect((at('car-net-pay') as HTMLInputElement).placeholder).toBe('€1,345')
    expect(text('car-pay')).toContain('Typical, the median')
    expect(at('car-ruler')).not.toBeNull()
    expect(at('car-kept')).toBeNull()
    expect(at('car-would-keep')).toBeNull()
    expect(text('car-rules')).toContain('a car of €')
  })

  it('takes the entries’ pay before the median, and a typed one before both', async () => {
    await months()
    await put(HATCHBACK)
    await open('afford')
    await waitFor(() => {
      expect((at('car-net-pay') as HTMLInputElement).placeholder).toBe('€2,400')
    })
    expect(text('car-pay')).toContain('Average of 3 months')
    expect(text('car-kept')).toBe('€1,200')
    // Nothing is ticked, so nothing in the entries would go with this car.
    expect(amount('car-another-leaves')).toBeGreaterThan(0)
    expect(amount('car-would-keep')).toBe(1200 - amount('car-another-leaves'))
    type('car-net-pay', '3000')
    expect(text('car-pay')).not.toContain('Average of')
    expect(text('car-kept')).toBe('€1,800')
    await waitFor(() => {
      expect(text('car-tab-status')).toBe('Saved')
    })
    expect((await stored()).whatIf.pay).toBe(3000)
  })

  it('adds back what the entries hold for this car, and no loan or bill they never paid', async () => {
    await months()
    const car = await add('/api/categories', { name: 'Fuel', type: 'expense' })
    for (const month of ['09', '10', '11']) {
      await add('/api/transactions', {
        date: `2026-${month}-14`,
        type: 'expense',
        amount: 100,
        category_id: car,
        description: '',
      })
    }
    const loan = await add('/api/loans', {
      name: 'Car Loan',
      principal: 12000,
      interest_rate: 5,
      start_date: '2025-07-01',
      term_months: 48,
    })
    const insurance = await add('/api/bills', {
      name: 'Car Insurance',
      amount: 120,
      frequency: 'monthly',
      due_date: '2026-12-28',
    })
    await put({
      worth: 9000,
      picks: [
        { from: 'category', id: car, part: 'energy' },
        { from: 'loan', id: loan, part: 'loan' },
        { from: 'bill', id: insurance, part: 'insurance' },
      ],
    })
    await open('afford')
    await waitFor(() => {
      expect(text('car-kept')).toBe('€1,100')
    })
    expect(amount('car-would-keep')).toBe(1200 - amount('car-another-leaves'))
  })

  it('opens the line under the other car’s price into its terms', async () => {
    await put(HATCHBACK)
    await open('afford')
    expect(text('car-another-line')).toContain('€2,400 down, 4 years at 5.37%')
    expect(text('car-another-line')).toContain('5 years old, 12,000 km a year')
    press('car-another-line')
    type('car-another-down', '0')
    choose('car-another-loanYears', '6')
    type('car-another-loanRate', '4.5')
    choose('car-another-registeredYear', '2026')
    type('car-another-kmPerYear', '20000')
    expect(text('car-another-line')).toContain('€0 down, 6 years at 4.5%')
    expect(text('car-another-line')).toContain('New this year, 20,000 km a year')
    expect(text('car-another-month')).toContain('Leaves your account, 6 years')
    type('car-another-down', '12000')
    expect(text('car-another-line')).toContain('Paid at once')
  })

  it('names a typical car as one', async () => {
    await open('afford')
    expect(text('car-pay')).toContain('A typical car in your pay')
    dispose!()
    host.replaceChildren()
    await put(HATCHBACK)
    await open('afford')
    expect(text('car-pay')).toContain('This car in your pay')
  })

  it('asks for what it cannot know in a currency without a rate', async () => {
    localStorage.setItem('localCurrency', 'CZK')
    await put({ worth: 200000 })
    await open('afford')
    const field = (id: string) => at(id) as HTMLInputElement
    expect(field('car-net-pay').placeholder).toBe('Not typed')
    expect(field('car-another-price').placeholder).toBe('Not typed')
    expect(text('car-another-line')).not.toContain('Paid at once')
    type('car-net-pay', '45000')
    expect(text('car-pay')).toContain('Waiting for this car’s costs.')
    expect(text('car-another-waiting')).toBe(
      'Waiting for this car’s costs and the other car’s price.'
    )
    for (const id of ['car-ruler', 'car-another-month', 'car-rules']) expect(at(id)).toBeNull()

    // The page still saves the pay as it goes.
    await waitFor(() => {
      expect(text('car-tab-status')).toBe('Saved')
    })
    dispose!()
    host.replaceChildren()
    const costs = Object.fromEntries(
      ['energy', 'insurance', 'registration', 'service', 'tyres'].map((part) => [
        part,
        { amount: 12000, per: 'year' },
      ])
    ) as CarPlan['costs']
    await put({ worth: 200000, costs })
    await open('afford')
    type('car-net-pay', '45000')
    type('car-another-price', '300000')
    for (const id of ['car-ruler', 'car-another-month', 'car-rules']) expect(at(id)).not.toBeNull()
  })
})
