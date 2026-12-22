/** What the Car Costs page says: names, where a figure comes from, and money by the kilometre. */
import { describe, expect, it } from 'vitest'
import { carFigures, carYear } from '../../../../../shared/carCosts/model'
import { carFromPlan, checkCarCosts } from '../../../../../shared/carCosts/plan'
import { typical } from '../../../../../shared/carCosts/typical'
import {
  carName,
  kmWords,
  partLine,
  partName,
  sourceLink,
  sourceWords,
  worthScale,
} from '../carWords'
import type { CarPartKey } from '../../../../../shared/carCosts/model'

const TODAY = '2026-12-22'

function lines(typed: Record<string, unknown>, currency = 'EUR') {
  const checked = checkCarCosts({ cars: [typed] }, TODAY)
  if (!checked.ok) throw new Error(JSON.stringify(checked.fields))
  const plan = checked.value.cars[0]
  const car = carFromPlan(plan, TODAY, currency)
  return (key: CarPartKey) =>
    partLine(
      carYear(car).find((part) => part.key === key)!,
      car,
      plan,
      currency
    )
}

it('calls a car without a name the person’s car', () => {
  expect(carName({ name: '' })).toBe('Your car')
  expect(carName({ name: 'Estate' })).toBe('Estate')
  expect(partName('energy', 'electric')).toBe('Charging')
  expect(partName('energy', 'diesel')).toBe('Fuel')
})

describe('a part’s line', () => {
  it('says a figure is typical, and from which day a price is', () => {
    const line = lines({})
    expect(line('energy')).toBe('Typical, 6.5 l at €1.56 on 15 Dec')
    expect(line('insurance')).toBe('Typical, compulsory only')
    expect(line('registration')).toBe('By the fees, 1,500 cc, 77 kW')
    expect(line('tyres')).toBe('Typical for 12,000 km a year')
    expect(line('parking')).toBe('Not in yet')
    expect(line('value')).toBe('Typical, €8,000 to €7,280 in a year')
    expect(line('tied')).toBe('1.55% on €8,000')
  })

  it('stops saying so for what the person typed', () => {
    const line = lines({
      use: 7,
      energyPrice: 1.599,
      depositRate: 0,
      worth: 5000,
      later: { worth: 5000, years: 5 },
      owed: { amount: 2000, rate: 4.9, months: 12 },
      costs: { insurance: { amount: 39.5, per: 'month' }, parking: { amount: 120, per: 'year' } },
    })
    expect(line('energy')).toBe('7 l at €1.599')
    expect(line('insurance')).toBe('Your figure, €39.50 a month')
    expect(line('parking')).toBe('Your figure, €120 a year')
    expect(line('value')).toBe('€5,000 to €5,000 in a year')
    expect(line('tied')).toBe('Not counted')
    expect(line('interest')).toBe('4.9% on €2,000')
    // A typed use at the typical price still says the day of the price.
    expect(lines({ use: 7 })('energy')).toBe('7 l at €1.56 on 15 Dec')
  })

  it('counts only the person’s own money as tied up', () => {
    const line = lines({ worth: 9000, owed: { amount: 6000, rate: 5, months: 24 } })
    expect(line('tied')).toBe('1.55% on €3,000')
    const owesMore = lines({ worth: 3000, owed: { amount: 6000, rate: 5, months: 24 } })
    expect(owesMore('tied')).toBe('1.55% on €0')
  })

  it('writes an electric car’s in kilowatt-hours', () => {
    const line = lines({ power: 'electric' })
    expect(line('energy')).toBe('Typical, 18 kWh at €0.18 on 1 Jan')
    expect(line('registration')).toBe('By the fees, 100 kW')
  })
})

describe('a kilometre’s cost', () => {
  const words = (typed: Record<string, unknown>, currency: string) => {
    const checked = checkCarCosts({ cars: [typed] }, TODAY)
    if (!checked.ok) throw new Error('does not fit')
    const { km } = carFigures(carFromPlan(checked.value.cars[0], TODAY, currency))
    return { km, ...kmWords(km, currency) }
  }

  it('is in cents up to a euro, and in pence for a pound', () => {
    const euro = words({}, 'EUR')
    expect(euro.long(euro.km.total)).toBe('25 cents')
    expect(euro.long(1)).toBe('1 cent')
    expect(euro.short(4)).toBe('4 c')
    expect(words({}, 'GBP').long(21)).toBe('21 pence')
  })

  it('is money above a euro, and where nobody counts in cents', () => {
    const little = words({ kmPerYear: 1000 }, 'EUR')
    expect(little.km.total).toBeGreaterThan(100)
    expect(little.long(little.km.total)).toMatch(/^€\d\.\d\d$/)
    const barely = words({ kmPerYear: 100 }, 'EUR')
    expect(barely.km.step).toBe(10)
    expect(barely.long(barely.km.total)).toMatch(/^€\d\d\.\d0$/)
    expect(words({}, 'SEK').long(280)).toMatch(/^SEK\s2\.80$/)
    const yen = words({}, 'JPY')
    expect(yen.long(yen.km.total)).toMatch(/^¥\d\d\.\d$/)
  })
})

describe('a source', () => {
  it('is named with its day and the day it was read', () => {
    expect(sourceWords(typical('petrolPrice'))).toBe(
      'From nafta.hr, the regulated prices. As of 15 Dec 2026, checked 22 Dec 2026.'
    )
    expect(sourceLink(typical('petrolPrice'))?.name).toBe('nafta.hr')
  })

  it('says so when there is none', () => {
    expect(sourceWords(typical('dieselUse'))).toBe(
      'A round figure: no published one was found. Checked 22 Dec 2026.'
    )
    expect(sourceLink(typical('dieselUse'))).toBeUndefined()
  })
})

it('sizes the worth slider to the currency', () => {
  expect(worthScale('EUR').max).toBe(60_000)
  expect(worthScale('GBP').max).toBe(60_000)
  expect(worthScale('KRW').max).toBe(60_000_000)
  // No rate, so the euro's.
  expect(worthScale('CZK').max).toBe(60_000)
})
