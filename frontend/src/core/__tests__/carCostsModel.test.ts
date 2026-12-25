/**
 * What a car costs (shared/carCosts), against sums worked by hand and against published ones.
 *
 * The amounts of the invented hatchback are nobody's. The article's and the inspection example's are
 * published figures, cited where they stand.
 */
import { describe, expect, it } from 'vitest'
import {
  carFigures,
  carOver,
  carReadings,
  carYear,
  kmStep,
  shares,
  worthAfter,
} from '../../../../shared/carCosts/model'
import { carFromPlan, emptyCarPlan } from '../../../../shared/carCosts/plan'
import { registrationCents, typical, valueLostPercent } from '../../../../shared/carCosts/typical'
import data from '../../../../shared/carCosts/typical.json'
import { TYPICAL } from '../../../../shared/carCosts/typical.messages'
import { definedCopies } from '../../../../shared/i18n/copy'
import type { Car, CarPartKey } from '../../../../shared/carCosts/model'
import type { CarPlan } from '../../../../shared/carCosts/plan'
import type { RegisteredCar, Source } from '../../../../shared/carCosts/typical'
import type { TypicalMessages } from '../../../../shared/carCosts/typical.messages'

const TODAY = '2026-12-22'
const yearly = (amount: number) => ({ amount, per: 'year' as const })
const monthly = (amount: number) => ({ amount, per: 'month' as const })

const carOf = (fields: Partial<CarPlan> = {}, currency = 'EUR'): Car =>
  carFromPlan({ ...emptyCarPlan(), ...fields }, TODAY, currency)

const centsOf = (car: Car, key: CarPartKey, year = 0): number =>
  carYear(car, year).find((part) => part.key === key)?.cents ?? NaN

/** An invented hatchback: some costs typed, the rest typical, seven payments left on a loan. */
const HATCHBACK: Partial<CarPlan> = {
  name: 'Hatchback',
  worth: 9500,
  registeredYear: 2018,
  kmPerYear: 12000,
  power: 'petrol',
  owed: { amount: 2333.63, rate: 4.9, months: 7, on: TODAY },
  costs: {
    energy: monthly(104),
    insurance: monthly(120),
    registration: yearly(310),
    parking: monthly(22),
    tolls: yearly(96),
  },
}

describe('one registration', () => {
  const petrol: RegisteredCar = {
    power: 'petrol',
    engineCc: 1500,
    powerKw: 77,
    co2: null,
    registeredYear: 2018,
    age: 8,
    kmPerYear: 12000,
  }

  it('is the station, the road fee, the environment charge and the vehicle tax', () => {
    expect(registrationCents(petrol)).toEqual({
      // (23.36 + 15.25 + 7.06 + 2 × 2.64 + 7.06 + 1.43) × 1.25
      station: 7430,
      roadFee: 7960,
      // 33.25 kn × 1.5 for 10,000 to 20,000 km, at 7.5345 kn a euro
      environment: 662,
      vehicleTax: 5300,
    })
  })

  it('asks an electric car for no emissions test and no environment charge, but for the tax', () => {
    const electric = { ...petrol, power: 'electric' as const, powerKw: 100, age: 4 }
    expect(registrationCents(electric)).toEqual({
      // (23.36 + 7.06 + 2.64 + 7.06 + 1.43) × 1.25: only the road fee is collected
      station: 5194,
      roadFee: 3840,
      environment: 0,
      vehicleTax: 6600,
    })
  })

  /**
   * index.hr, "Za par dana poskupljuju tehnički pregledi", 2024: inspection and registration of a VW
   * Golf VII 1.6 TDI driven up to 10,000 km a year comes to €127.64 with the fees of 17 September
   * 2024. That example leaves the vehicle tax out, and the road fee was still 374 kn, €49.64
   * (tportal.hr, 8 January 2018).
   */
  it('comes within three cents of a published total', () => {
    const golf = registrationCents({
      power: 'diesel',
      engineCc: 1598,
      powerKw: 77,
      co2: 99,
      registeredYear: 2013,
      age: 11,
      kmPerYear: 9000,
    })
    expect(golf.vehicleTax).toBe(0)
    const total = golf.station + 4964 + golf.environment
    expect(Math.abs(total - 12764)).toBeLessThanOrEqual(3)
  })

  it.each([
    ['under 10,000 km', { kmPerYear: 9999 }, 441],
    ['at 10,000 km', { kmPerYear: 10000 }, 662],
    ['at 20,000 km', { kmPerYear: 20000 }, 662],
    ['over 20,000 km', { kmPerYear: 20001 }, 883],
    ['a hybrid', { power: 'hybrid' as const }, 331],
    ['with 120 g of CO2', { co2: 120 }, 662],
    ['with 121 g of CO2', { co2: 121 }, 728],
    ['from before 2010 its CO2 does not count', { co2: 300, registeredYear: 2008 }, 794],
    ['a 1.6 petrol', { engineCc: 1600 }, 861],
    ['a 1.6 diesel', { power: 'diesel' as const, engineCc: 1600 }, 794],
  ])('charges the environment by the regulation: %s', (_, fields, cents) => {
    expect(registrationCents({ ...petrol, ...fields }).environment).toBe(cents)
  })

  it('drops the vehicle tax at 2, 5 and 10 years', () => {
    const tax = (age: number) => registrationCents({ ...petrol, age }).vehicleTax / 100
    expect([0, 1, 2, 4, 5, 9, 10, 20].map(tax)).toEqual([80, 80, 66, 66, 53, 53, 0, 0])
    // So a car that turns ten pays less from that year on.
    const car = carOf({ registeredYear: 2018 })
    const years = [0, 1, 2, 3, 30].map((year) => centsOf(car, 'registration', year))
    expect(years).toEqual([21352, 21352, 16052, 16052, 16052])
  })
})

describe('a year of a car', () => {
  it('is what was typed, the typical figure for the rest, and what is lost', () => {
    const parts = Object.fromEntries(
      carYear(carOf(HATCHBACK)).map(({ key, cents, paid, source }) => [key, [cents, paid, source]])
    )
    expect(parts).toEqual({
      energy: [124800, true, 'typed'],
      insurance: [144000, true, 'typed'],
      registration: [31000, true, 'typed'],
      service: [48000, true, 'typical'],
      tyres: [12000, true, 'typical'],
      parking: [26400, true, 'typed'],
      tolls: [9600, true, 'typed'],
      interest: [expect.any(Number), true, 'typed'],
      // 9% of 9,500 at eight years old
      value: [85500, false, 'typical'],
      // 1.55% of 9,500 less the 2,333.63 owed
      tied: [11108, false, 'typical'],
    })
  })

  it('works the energy out from the distance, the use and the price', () => {
    // 12,000 km × 6.5 l / 100 × €1.56, and 12,000 × 18 kWh / 100 × €0.18
    expect(centsOf(carOf({ power: 'petrol' }), 'energy')).toBe(121680)
    expect(centsOf(carOf({ power: 'electric' }), 'energy')).toBe(38880)
    const own = carOf({ use: 7.1, energyPrice: 1.499, kmPerYear: 8000 })
    expect(own.running.energy).toEqual({ cents: 85143, source: 'typed' })
    expect(carOf({ use: 7.1 }).running.energy.source).toBe('typical')
  })

  it('counts a part with no typed and no typical figure as missing, not as free', () => {
    const { parking, tolls, service } = carOf().running
    expect([parking, tolls]).toEqual([
      { cents: 0, source: 'missing' },
      { cents: 0, source: 'missing' },
    ])
    expect(service.source).toBe('typical')
    expect(carOf({ costs: { parking: monthly(0) } }).running.parking).toEqual({
      cents: 0,
      source: 'typed',
    })
  })

  it('reads the principal as leaving the account and not as a cost', () => {
    const { kept, paid, lost, leaves, costs } = carReadings(carOf(HATCHBACK))
    expect(kept).toBe(233363)
    expect(lost).toBe(85500 + 11108)
    expect(leaves).toBe(paid + kept)
    expect(costs).toBe(paid + lost)
    const interest = centsOf(carOf(HATCHBACK), 'interest')
    expect(paid).toBe(124800 + 144000 + 31000 + 48000 + 12000 + 26400 + 9600 + interest)
  })

  it('charges a loan by its own schedule, and nothing once it is repaid', () => {
    const car = carOf({ owed: { amount: 18000, rate: 4.9, months: 60, on: TODAY }, depositRate: 0 })
    expect(car.debt).toHaveLength(60)
    // The annuity for 18,000 at 4.9% over 60 months is 338.86.
    expect(car.debt[0].interest + car.debt[0].principal).toBe(33886)
    expect(car.debt[0].interest).toBe(7350)
    expect(car.debt.reduce((sum, month) => sum + month.principal, 0)).toBe(1800000)
    const interest = car.debt.reduce((sum, month) => sum + month.interest, 0)
    const years = [0, 1, 2, 3, 4].map((year) => centsOf(car, 'interest', year))
    expect(years.reduce((sum, year) => sum + year, 0)).toBe(interest)
    expect(centsOf(car, 'interest', 5)).toBe(0)
  })

  it('ties up only the money that is the person’s own', () => {
    // Owing more than the car is worth ties up nothing.
    const under = carOf({ worth: 5000, owed: { amount: 9000, rate: 5, months: 48, on: TODAY } })
    expect(centsOf(under, 'tied')).toBe(0)
    expect(centsOf(carOf({ worth: 5000 }), 'tied')).toBe(7750)
    expect(centsOf(carOf({ worth: 5000, depositRate: 0 }), 'tied')).toBe(0)
  })

  /** Keeping the hatchback five years, counted again as cash: what is paid, less what is owned. */
  it('agrees with the same five years counted as cash', () => {
    const car = carOf(HATCHBACK)
    const running = 124800 + 144000 + 31000 + 48000 + 12000 + 26400 + 9600
    const repaid = car.debt.reduce((sum, month) => sum + month.interest + month.principal, 0)
    const cash = running * 5 + repaid - worthAfter(car, 5)
    const freed = car.worth - car.owed
    const tied = [0, 1, 2, 3, 4].reduce((sum, year) => sum + centsOf(car, 'tied', year), 0)
    expect(carOver(car, 5)).toBe(cash + freed + tied)
  })
})

describe('what the car is worth later', () => {
  it('follows the typical share lost at each age', () => {
    expect([0, 1, 6, 7, 20].map(valueLostPercent)).toEqual([24, 12, 12, 9, 9])
    const car = carOf({ worth: 10000, registeredYear: 2026 })
    // 10,000 × 0.76, then × 0.88
    expect([0, 1, 2].map((years) => worthAfter(car, years))).toEqual([1000000, 760000, 668800])
  })

  it('stays close to the curve it was worked out from', () => {
    // BLS, share lost at each age from 0 to 9 (typical.json names the page).
    const published = [23.9, 11.3, 10.8, 14.0, 13.7, 13.1, 11.4, 8.7, 9.9, 6.9]
    let curve = 100
    let ours = 100
    published.forEach((lost, age) => {
      curve *= 1 - lost / 100
      ours *= 1 - valueLostPercent(age) / 100
      expect(Math.abs(curve - ours)).toBeLessThan(1.4)
    })
  })

  it('gets to a typed worth at one steady rate, then follows the typical shares', () => {
    const car = carOf({ worth: 10000, registeredYear: 2016, later: { worth: 6561, years: 4 } })
    // 0.9 a year: 10,000 → 9,000 → 8,100 → 7,290 → 6,561, then 9% at fourteen years old
    expect([1, 2, 3, 4, 5].map((years) => worthAfter(car, years))).toEqual([
      900000, 810000, 729000, 656100, 597051,
    ])
    expect(carYear(car).find((part) => part.key === 'value')?.source).toBe('typed')
  })

  it('falls by the same amount each year to nothing, which no steady rate reaches', () => {
    const car = carOf({ worth: 5000, later: { worth: 0, years: 5 } })
    expect([1, 2, 3, 4, 5, 6].map((years) => worthAfter(car, years))).toEqual([
      400000, 300000, 200000, 100000, 0, 0,
    ])
  })

  it('has nothing to lose when it is worth nothing', () => {
    const car = carOf({ worth: 0, later: null })
    expect(centsOf(car, 'value')).toBe(0)
    expect(centsOf(car, 'tied')).toBe(0)
  })
})

/**
 * "Stvaran trošak posjedovanja auta", tonivitali.com: three cars and a bicycle over five years, at
 * 15,000 km a year. Its table, in euros a year:
 *
 *                       new car   used car 1   used car 2   bicycle and transit
 *   price                25,000       10,000        5,000                   500
 *   fuel                  1,500        1,500        1,500                     0
 *   inspection, insurance   400          400          400                     0
 *   upkeep                  600          600          600                    50
 *   other                   200          200          200                   600
 *   value lost            3,000        1,200          600                    50
 *   a year                5,700        3,900        3,300                   700
 *   over five years      28,500       19,500       16,500                 3,500
 *
 * The article leaves out what the money tied up would earn, so the deposit rate is 0 here. Its value
 * lost is the five years' average; ours falls faster at first and comes to the same after five.
 */
describe('the figures of the article the owner reads', () => {
  const article = (worth: number, after: number, fields: Partial<CarPlan> = {}): Car =>
    carOf({
      worth,
      later: { worth: after, years: 5 },
      kmPerYear: 15000,
      depositRate: 0,
      costs: {
        energy: yearly(1500),
        registration: yearly(400),
        insurance: yearly(0),
        service: yearly(600),
        tyres: yearly(0),
        tolls: yearly(200),
      },
      ...fields,
    })

  it.each([
    ['the new car', 25000, 10000, 5700],
    ['used car 1', 10000, 4000, 3900],
    ['used car 2', 5000, 2000, 3300],
  ])('%s', (_, worth, after, aYear) => {
    const total = carOver(article(worth, after), 5)
    expect(total).toBe(aYear * 5 * 100)
    expect(total / 5).toBe(aYear * 100)
  })

  it('the bicycle with transit and taxis', () => {
    const bicycle = article(500, 250, {
      costs: {
        energy: yearly(0),
        registration: yearly(0),
        insurance: yearly(0),
        tyres: yearly(0),
        service: yearly(50),
        tolls: monthly(50),
      },
    })
    expect(carOver(bicycle, 5)).toBe(3500 * 100)
  })

  it('differs by his rounding where the fuel is worked out', () => {
    // 15,000 km × 6.5 l / 100 × €1.50 is 1,462.50; the article writes 1,500.
    const { energy, ...costs } = {
      energy: null,
      registration: yearly(400),
      insurance: yearly(0),
      service: yearly(600),
      tyres: yearly(0),
      tolls: yearly(200),
    }
    expect(energy).toBeNull()
    const car = article(10000, 4000, { use: 6.5, energyPrice: 1.5, costs })
    expect(centsOf(car, 'energy')).toBe(146250)
    expect(carOver(car, 5)).toBe((3900 - 37.5) * 5 * 100)
  })
})

describe('what is shown adds up', () => {
  it('gives what rounding left over to the parts that lost the most by it', () => {
    // The mockup's own slip: 71.25 and 9.26 stood as 71 and 9 under an 81.
    expect(shares([71.25, 9.26], 81)).toEqual([71, 10])
    expect(shares([1.5, 1.5, 1.5], 5)).toEqual([2, 2, 1])
    expect(shares([], 0)).toEqual([])
    expect(shares([0, 0], 0)).toEqual([0, 0])
  })

  /** A small repeatable generator (mulberry32), so a failure can be run again. */
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  it('in every column, for any car', () => {
    const next = random(20261222)
    const money = (most: number) => Math.round(next() * most * 100) / 100
    for (let i = 0; i < 400; i++) {
      const worth = money(60000)
      const car = carOf({
        worth,
        registeredYear: 1995 + Math.floor(next() * 32),
        kmPerYear: 100 + Math.floor(next() * 60000),
        power: (['petrol', 'diesel', 'hybrid', 'electric'] as const)[Math.floor(next() * 4)],
        owed:
          next() < 0.5
            ? { amount: money(30000) + 1, rate: money(12), months: 36, on: TODAY }
            : null,
        costs: { parking: monthly(money(90)), tolls: yearly(money(400)) },
      })
      const figures = carFigures(car)
      const columns = { month: figures.month, year: figures.year, km: figures.km }
      for (const [name, column] of Object.entries(columns)) {
        const rows = (paid: boolean) =>
          figures.parts
            .filter((part) => part.paid === paid)
            .reduce((sum, part) => sum + (column.parts[part.key] ?? NaN), 0)
        expect([rows(true), rows(false)], `car ${i}, ${name}`).toEqual([column.paid, column.lost])
        expect(column.paid + column.lost, `car ${i}, ${name}`).toBe(column.total)
      }
      // And no figure is a whole step away from what it stands for.
      for (const part of figures.parts) {
        expect(Math.abs((figures.month.parts[part.key] ?? NaN) - part.cents / 1200)).toBeLessThan(1)
      }
    }
  })

  it('leaves out the parts that come to nothing, and puts the dearest first', () => {
    const { parts } = carFigures(carOf({ worth: 0, costs: { insurance: yearly(2000) } }))
    expect(parts.map((part) => part.key)).toEqual([
      'insurance',
      'energy',
      'service',
      'registration',
      'tyres',
    ])
  })

  it('shows a kilometre in whole cents, and in three digits when it takes more', () => {
    expect([0, 41.4, 999.9, 1000, 12345, 170000].map(kmStep)).toEqual([1, 1, 1, 10, 100, 1000])
    const won = carFigures(carOf({ worth: 15000000 }, 'KRW'))
    expect(won.km.total).toBeLessThan(1000)
    expect(won.km.total).toBeGreaterThanOrEqual(100)
  })
})

describe('the typical figures', () => {
  const sources = [
    ...Object.entries(data.figures),
    ['valueLost', data.valueLost] as const,
    ['usedCarFee', data.usedCarFee] as const,
    ...Object.entries(data.registration),
  ]

  it.each(sources)(
    '%s names its page and the day it was read, or says it was chosen',
    (_, figure) => {
      expect(figure.checked).toMatch(/^20\d\d-\d\d-\d\d$/)
      if (figure.basis === 'chosen') {
        expect([figure.source, figure.url]).toEqual([null, null])
      } else {
        // By a name that typical.messages.ts has words for, which say how it was come by.
        const words = TYPICAL.source((figure as Source).source!)
        expect(words).toMatch(figure.basis === 'workedOut' ? /^Worked out from / : /^From /)
        expect(figure.url).toMatch(/^https:\/\//)
        // A page without a date says so in the note.
        if (figure.from === null) {
          expect(TYPICAL.note((figure as Source).note!)).toMatch(/has no date/)
        } else expect(figure.from).toMatch(/^20\d\d-\d\d-\d\d$/)
        expect((figure.from ?? '') <= figure.checked).toBe(true)
      }
    }
  )

  it('say which page each is from, and what to know of it', () => {
    expect(
      Object.fromEntries(
        sources.map(([name, figure]) => {
          const { source, note } = figure as Source
          return [name, [source ?? 'chosen', note ?? ''].filter(Boolean).join(', ')]
        })
      )
    ).toMatchInlineSnapshot(`
      {
        "compulsoryInsurance": "insuranceBureau, compulsoryOnly",
        "depositRate": "centralBank, newDeposits",
        "dieselPrice": "nafta",
        "dieselUse": "chosen",
        "electricUse": "adac, electricUse",
        "electricityPrice": "eurostat, chargingAtHome",
        "environment": "environmentCharge, environmentCharge",
        "hybridUse": "chosen",
        "loanRate": "centralBank, anyLoan",
        "medianNetPay": "statistics, median",
        "petrolPrice": "nafta",
        "petrolUse": "workedExample, petrolUse",
        "rentDay": "chosen",
        "rijekaPass": "rijekaTickets, rijekaZone",
        "roadFee": "roadFee, roadFee",
        "service": "fromWorkedExample, serviceYear",
        "splitPass": "splitTickets, splitCity",
        "station": "stationFees, stationFees",
        "taxiKm": "numbeo, zagreb",
        "taxiStart": "numbeo, zagreb",
        "tyres": "tyreShops, twoSets",
        "usedCarFee": "usedCarFee, usedCarFee",
        "valueLost": "labourStatistics, valueLost",
        "vehicleTax": "vehicleTax, vehicleTax",
        "zagrebPass": "zagrebTickets, zagrebYear",
      }
    `)
  })

  it('have each source and each note there are words for', () => {
    const english = definedCopies().get('i18n:typicalCosts') as unknown as TypicalMessages
    const named = (of: 'source' | 'note') =>
      [...new Set(sources.map(([, figure]) => (figure as Source)[of]).filter(Boolean))].sort()
    expect(named('source')).toEqual(Object.keys(english.source.cases).sort())
    expect(named('note')).toEqual(Object.keys(english.note.cases).sort())
  })

  it('turn into the person’s currency at the app’s own rates', () => {
    const inEuro = carOf({ worth: 8000 })
    const inPounds = carOf({ worth: 8000 }, 'GBP')
    // €163 at 1.17 euros a pound
    expect(inEuro.running.insurance.cents).toBe(16300)
    expect(inPounds.running.insurance.cents).toBe(13932)
    // What was typed is already in the person's currency.
    expect(inPounds.worth).toBe(inEuro.worth)
    // 8,000 euros are 6,837.61 pounds. Nobody typed that, so it is a round figure.
    expect(carOf({}, 'GBP').worth).toBe(680000)
  })

  it('are missing, not wrong, in a currency without a rate', () => {
    const car = carOf({ worth: 200000, costs: { insurance: yearly(4000) } }, 'CZK')
    expect(car.running.insurance).toEqual({ cents: 400000, source: 'typed' })
    expect(car.running.service).toEqual({ cents: 0, source: 'missing' })
    expect(car.running.energy.source).toBe('missing')
    expect(car.running.registration.source).toBe('missing')
    expect(centsOf(car, 'registration', 3)).toBe(0)
    expect(typical('service').value).toBeCloseTo(0.04, 10)
  })
})
