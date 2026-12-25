/**
 * Why something typed about a car is refused: each sentence in English, under its field, and none kept
 * in the language it was first read in. Both runtimes run these rules; which cars they take is held by
 * carCostsPlan.test.ts.
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  CAR_COSTS_MESSAGES,
  checkCarCosts,
  MAX_CARS,
  MAX_NAME,
  MAX_PICKS,
} from '../../../../shared/carCosts/plan'
import { unmovedTexts } from '../../__tests__/unmovedTexts'
import { openLanguage } from '../language'

const TODAY = '2026-12-22'
const OWED = { amount: 4000, rate: 5.4, months: 12, on: TODAY }
const PICKS = Array.from({ length: MAX_PICKS + 1 }, () => ({}))

type Refused = readonly [car: object, field: string, sentence: string]
const REFUSALS: readonly Refused[] = [
  [{ name: 'x'.repeat(MAX_NAME + 1) }, 'name', 'Use a name of up to 40 letters.'],
  [{ worth: -1 }, 'worth', 'Enter what the car would sell for today, like 9500, or 0.'],
  [
    { registeredYear: 2027 },
    'registeredYear',
    'Enter the year it was first registered, like 2018.',
  ],
  [{ kmPerYear: 5 }, 'kmPerYear', 'Enter the kilometres a year, from 100 to 500000, like 12000.'],
  [{ power: 'steam' }, 'power', 'Choose petrol, diesel, hybrid or electric.'],
  [
    { owed: { ...OWED, amount: 0 } },
    'owed.amount',
    'Enter what is still owed, more than zero, like 4000.',
  ],
  [
    { owed: { ...OWED, rate: 51 } },
    'owed.rate',
    'Enter the yearly rate from 0 to 50 percent, like 5.4.',
  ],
  [
    { owed: { ...OWED, months: 601 } },
    'owed.months',
    'Enter how many payments are left, from 1 to 600.',
  ],
  [
    { owed: { ...OWED, on: '2026-02-30' } },
    'owed.on',
    'Enter the day as year, month and day, like 2026-12-22.',
  ],
  [{ use: 0 }, 'use', 'Enter what it uses for 100 km, from 0.1 to 100, like 6.5.'],
  [
    { energyPrice: 0 },
    'energyPrice',
    'Enter the price of a litre or a kWh, more than zero, like 1.56.',
  ],
  [{ engineCc: 49 }, 'engineCc', 'Enter the engine size in cubic centimetres, like 1500.'],
  [{ powerKw: 0 }, 'powerKw', 'Enter the engine power in kilowatts, like 77.'],
  [{ co2: 1001 }, 'co2', 'Enter the CO2 in grams a kilometre, from 0 to 1000, like 125.'],
  [
    { worth: 5000, later: { worth: 6000, years: 2 } },
    'later.worth',
    'Enter what it will be worth then: 0 or more, and not above what it is worth today.',
  ],
  [
    { worth: 5000, later: { worth: 4000, years: 21 } },
    'later.years',
    'Enter in how many years, from 1 to 20.',
  ],
  [
    { depositRate: 51 },
    'depositRate',
    'Enter the yearly interest from 0 to 50 percent, like 1.55.',
  ],
  [
    { costs: { tolls: { amount: -1, per: 'year' } } },
    'costs.tolls.amount',
    'Enter the amount as a number of zero or more, like 40.',
  ],
  [
    { costs: { tolls: { amount: 1, per: 'week' } } },
    'costs.tolls.per',
    'Choose a month or a year.',
  ],
  [
    { costs: { tolls: { amount: 1.005, per: 'year' } } },
    'costs.tolls.amount',
    'Use at most two decimal places, like 2.75.',
  ],
  [
    { picks: PICKS },
    'picks',
    'Send a list of up to 300 choices, each with what it is and what it pays for.',
  ],
  [{ whatIf: { passes: 0.5 } }, 'whatIf.passes', 'Enter a whole number, like 2.'],
  [
    { whatIf: { passCity: 'atlantis' } },
    'whatIf.passCity',
    'Choose Zagreb, Split or Rijeka, or enter a price.',
  ],
  [{ whatIf: { pay: 0 } }, 'whatIf.pay', 'Enter your net pay a month, more than zero, like 1345.'],
  [
    { whatIf: { another: { price: 0 } } },
    'whatIf.another.price',
    'Enter what it costs to buy, more than zero, like 12000.',
  ],
  [
    { whatIf: { another: { down: -1 } } },
    'whatIf.another.down',
    'Enter what you would pay at once, like 2400, or 0.',
  ],
  [
    { whatIf: { another: { loanYears: 11 } } },
    'whatIf.another.loanYears',
    'Choose a loan of 1 to 10 years.',
  ],
]
const TOO_MANY = Array.from({ length: MAX_CARS + 1 }, () => ({}))

const refused = (cars: readonly object[]) => {
  const checked = checkCarCosts({ cars }, TODAY)
  return checked.ok ? {} : checked.fields
}

afterEach(() => openLanguage('en'))

describe('in English', () => {
  it.each(REFUSALS)('%o', (car, field, sentence) => {
    expect(refused([car])).toEqual({ [`cars.0.${field}`]: sentence })
  })

  it('too many cars', () => {
    expect(refused(TOO_MANY)).toEqual({ cars: 'Send a list of up to 10 cars.' })
  })

  it('each limit stands in its sentence', () => {
    expect(CAR_COSTS_MESSAGES.cars).toContain(` ${MAX_CARS} `)
    expect(CAR_COSTS_MESSAGES.name).toContain(` ${MAX_NAME} `)
    expect(CAR_COSTS_MESSAGES.picks).toContain(` ${MAX_PICKS} `)
  })
})

it('follows the language', async () => {
  const everyOne = () => [
    ...REFUSALS.flatMap(([car]) => Object.values(refused([car]))),
    ...Object.values(refused(TOO_MANY)),
  ]
  everyOne()
  await openLanguage('en-XA')
  const page = document.createElement('div')
  for (const textContent of everyOne())
    page.append(Object.assign(document.createElement('p'), { textContent }))
  expect(page.children).toHaveLength(REFUSALS.length + 1)
  expect(unmovedTexts(page)).toEqual([])
})
