/**
 * The car beside selling it, a cheaper one, an electric one and driving less, and another car beside
 * a month's pay (shared/carCosts/whatIf.ts). Each comparison is checked against a count of its own.
 *
 * Every amount is invented; the fees and prices that are published say so in typical.json.
 */
import { describe, expect, it } from 'vitest'
import { carFigures, carReadings, carYear, worthAfter } from '../../../../shared/carCosts/model'
import { carFromPlan, emptyCarPlan } from '../../../../shared/carCosts/plan'
import { registrationCents, typical, usedCarFee } from '../../../../shared/carCosts/typical'
import {
  carSide,
  compare,
  drivenLess,
  mixOf,
  needsOf,
  otherCar,
  otherStart,
  owningAgainstMix,
  owningAgainstTaxi,
  owningFrom,
  payOf,
  priceWithin,
} from '../../../../shared/carCosts/whatIf'
import type { FoundCosts } from '../../../../shared/carCosts/entries'
import type { Car } from '../../../../shared/carCosts/model'
import type { CarPlan } from '../../../../shared/carCosts/plan'
import type { Asked } from '../../../../shared/carCosts/whatIf'
import type { OtherCar, WhatIfPlan } from '../../../../shared/carCosts/whatIfPlan'

const TODAY = '2026-12-22'
const EMPTY = emptyCarPlan()

type Typed = Partial<Omit<WhatIfPlan, 'cheaper' | 'electric' | 'another'>> & {
  cheaper?: Partial<OtherCar>
  electric?: Partial<OtherCar>
  another?: Partial<OtherCar>
}
const whatIf = ({ cheaper, electric, another, ...typed }: Typed): WhatIfPlan => ({
  ...EMPTY.whatIf,
  ...typed,
  cheaper: { ...EMPTY.whatIf.cheaper, ...cheaper },
  electric: { ...EMPTY.whatIf.electric, ...electric },
  another: { ...EMPTY.whatIf.another, ...another },
})
const ask = (
  fields: Partial<CarPlan> = {},
  typed: Typed = {},
  { found, currency = 'EUR' }: { found?: FoundCosts; currency?: string } = {}
): Asked => {
  const plan = { ...EMPTY, ...fields, whatIf: whatIf(typed) }
  return { plan, car: carFromPlan(plan, TODAY, currency, found), today: TODAY, currency, found }
}

/** An invented hatchback with seven payments left. */
const HATCHBACK: Partial<CarPlan> = {
  worth: 9500,
  registeredYear: 2018,
  kmPerYear: 12000,
  power: 'petrol',
  owed: { amount: 2333.63, rate: 4.9, months: 7, on: TODAY },
  costs: {
    energy: { amount: 104, per: 'month' },
    insurance: { amount: 120, per: 'month' },
    registration: { amount: 310, per: 'year' },
    parking: { amount: 22, per: 'month' },
    tolls: { amount: 96, per: 'year' },
  },
}
const running = (car: Car) =>
  Object.fromEntries(Object.entries(car.running).map(([part, { cents }]) => [part, cents]))

describe('selling it', () => {
  it.each([1, 3, 5, 10])(
    'differs from keeping it by what is paid, the value lost and a deposit’s interest over %i years',
    (years) => {
      const asked = ask(HATCHBACK)
      const { car } = asked
      // Keeping it: every payment leaves the account, and the car is worth something at the end.
      let keep = 0
      for (let year = 0; year < years; year++) {
        for (const part of carYear(car, year)) {
          if (part.paid && part.key !== 'interest') keep -= part.cents
        }
      }
      for (const { interest, principal } of car.debt.slice(0, years * 12)) {
        keep -= interest + principal
      }
      keep += worthAfter(car, years)
      // Selling it: what is left of its price after the loan, less the mix. Beside it stands a
      // deposit's interest on the money that keeping it has in the car at the start of each year.
      const month = 4778 + 60 * 125 + 10 * 200 + 2 * 4500 + 3042
      let sell = car.worth - car.owed - month * years * 12
      for (let year = 0; year < years; year++) {
        const owed = year === 0 ? car.owed : (car.debt[year * 12 - 1]?.left ?? 0)
        sell += Math.round((worthAfter(car, year) - owed) * 0.0155)
      }
      const sides = compare('sell', asked, years)
      expect(sides.keep.total - sides.instead.total).toBe(sell - keep)
    }
  )

  it('brings what the car is worth less its loan, or takes the rest of the loan', () => {
    expect(compare('sell', ask(HATCHBACK), 5).today).toBe(950000 - 233363)
    const under = ask({ ...HATCHBACK, worth: 1500 })
    expect(compare('sell', under, 5).today).toBe(150000 - 233363)
  })

  it('leaves the mix’s month on the account, and the car’s with its next payment', () => {
    const { keep, instead } = compare('sell', ask(HATCHBACK), 5)
    expect(instead).toEqual({ total: 26320 * 60, lost: 0, leaves: 26320, worth: null })
    const { car } = ask(HATCHBACK)
    const year = Object.values(running(car)).reduce((sum, cents) => sum + cents, 0)
    expect(keep.leaves).toBe(Math.round(year / 12) + car.debt[0].interest + car.debt[0].principal)
    expect(keep.worth).toBe(worthAfter(car, 5))
    expect(keep.lost).toBeLessThan(keep.total)
  })
})

describe('getting around without a car', () => {
  it('is a pass, taxis by the kilometre and the ride, and rented days with their fuel', () => {
    const mix = mixOf(ask())
    // 47.78, then 60 km at 1.25 and ten rides at 2, then two days at 45 with 300 km of petrol.
    expect([mix.passesMonth, mix.taxiMonth, mix.rentMonth]).toEqual([4778, 9500, 12042])
    expect(mix.month).toBe(26320)
  })

  it('goes by what was typed, a price before a city’s', () => {
    expect(mixOf(ask({}, { passes: 2, passCity: 'split' })).passesMonth).toBe(7000)
    expect(mixOf(ask({}, { passCity: 'split', passPrice: 30.5 })).passesMonth).toBe(3050)
    expect(mixOf(ask({}, { passes: 0, taxiKm: 0, rentDays: 0 })).month).toBe(0)
    const own = mixOf(
      ask({}, { taxiKm: 120, taxiPrice: 1, taxiStart: 3, rentDays: 1, rentPrice: 60 })
    )
    expect([own.taxiMonth, own.rides, own.rentMonth]).toEqual([12000 + 6000, 20, 6000 + 1521])
  })

  it('has no price in a currency without a rate until one is typed', () => {
    const mix = mixOf(ask({}, {}, { currency: 'CZK' }))
    expect([mix.pass, mix.taxiPrice, mix.rentPrice, mix.month]).toEqual([null, null, null, 0])
    expect(mixOf(ask({}, { passPrice: 550 }, { currency: 'CZK' })).month).toBe(55000)
  })
})

describe('in a currency the typical figures cannot be said in', () => {
  const COSTS = Object.fromEntries(
    ['energy', 'insurance', 'registration', 'service', 'tyres'].map((part) => [
      part,
      { amount: 1200, per: 'year' as const },
    ])
  )
  const own = { worth: 200000, costs: COSTS }
  const koruna = (fields: Partial<CarPlan> = {}, typed: Typed = {}) =>
    ask(fields, typed, { currency: 'CZK' })

  it('waits for the car’s own costs and worth, but not for parking or tolls', () => {
    expect(needsOf('keep', koruna())).toEqual(['car'])
    expect(needsOf('less', koruna({ costs: COSTS }))).toEqual(['car'])
    for (const which of ['keep', 'less', 'cheaper'] as const) {
      expect(needsOf(which, koruna(own))).toEqual([])
    }
    const { tyres: _, ...four } = COSTS
    expect(needsOf('keep', koruna({ worth: 200000, costs: four }))).toEqual(['car'])
  })

  it('waits for each price that would count, and for none that would not', () => {
    expect(needsOf('sell', koruna(own))).toEqual(['pass', 'taxi', 'rent'])
    expect(needsOf('sell', koruna(own, { passPrice: 550, taxiKm: 0 }))).toEqual(['rent'])
    expect(needsOf('sell', koruna(own, { passes: 0, taxiPrice: 28, rentPrice: 900 }))).toEqual([])
    expect(needsOf('sell', koruna(own, { passPrice: 550, taxiPrice: 28, rentDays: 0 }))).toEqual([])
    expect(needsOf('electric', koruna(own))).toEqual(['price', 'charge'])
    const typed = { electric: { price: 400000, energyPrice: 6 }, another: { price: 300000 } }
    expect(needsOf('electric', koruna(own, typed))).toEqual([])
    expect(needsOf('another', koruna(own))).toEqual(['price'])
    expect(needsOf('another', koruna(own, typed))).toEqual([])
  })

  it('gives another car the person’s own registration, as there is no fee to go by', () => {
    const { car } = otherCar('another', koruna(own, { another: { price: 300000 } }))
    expect(car.running.registration).toEqual({ cents: 120000, source: 'typed' })
    expect(car.running.insurance).toEqual({ cents: 120000, source: 'typed' })
  })

  it('waits for nothing where there is a rate', () => {
    for (const currency of ['EUR', 'USD', 'JPY']) {
      for (const which of ['keep', 'sell', 'cheaper', 'electric', 'less', 'another'] as const) {
        expect(needsOf(which, ask({}, {}, { currency }))).toEqual([])
      }
    }
  })
})

describe('the fee on a used car', () => {
  it('goes by the kilowatts and the calendar years, and a car of this year counts as one', () => {
    expect(usedCarFee(77, 0)).toBeCloseTo(77 * 6.64, 6)
    expect(usedCarFee(77, 1)).toBeCloseTo(77 * 6.64, 6)
    expect(usedCarFee(77, 2)).toBeCloseTo(77 * 5.97, 6)
    expect([8, 9, 10].map((age) => usedCarFee(100, age))).toEqual([199, 199, 199])
    expect([11, 14, 15, 18, 19, 20, 21, 30].map((age) => usedCarFee(100, age))).toEqual([
      133, 133, 66, 66, 40, 40, 13, 13,
    ])
    expect(usedCarFee(100, 31)).toBe(0)
  })
})

describe('a cheaper car', () => {
  const cheaper = (fields: Partial<CarPlan> = {}, typed: Partial<OtherCar> = {}) =>
    otherCar('cheaper', ask({ ...HATCHBACK, ...fields }, { cheaper: typed }))

  it('is half the price and five years older, paid at once, driven as far on the same fuel', () => {
    const { car, price, fee, down } = cheaper()
    // Two digits of 4,750.
    expect([price, down]).toEqual([480000, 480000])
    expect(car).toMatchObject({ worth: 480000, age: 13, kmPerYear: 12000, owed: 0, debt: [] })
    expect(fee).toBe(Math.round(77 * 1.33 * 100))
    const mine = running(ask(HATCHBACK).car)
    expect(running(car)).toEqual({
      ...mine,
      insurance: typical('compulsoryInsurance').value * 100,
      // By the fees again: it is over ten, so no vehicle tax.
      registration: Object.values(
        registrationCents({
          power: 'petrol',
          engineCc: 1500,
          powerKw: 77,
          co2: null,
          registeredYear: 2013,
          age: 13,
          kmPerYear: 12000,
        })
      ).reduce((sum, cents) => sum + cents, 0),
    })
    expect(car.registrationAhead.length).toBeGreaterThan(0)
  })

  it('goes by what was typed about it, and by no worth typed for the car today', () => {
    const { car, price, fee } = cheaper(
      { later: { worth: 9000, years: 2 } },
      { price: 3000, registeredYear: 2006, insurance: 250 }
    )
    expect([price, fee]).toEqual([300000, Math.round(77 * 0.4 * 100)])
    expect(car.age).toBe(20)
    expect(car.running.insurance).toEqual({ cents: 25000, source: 'typed' })
    expect(worthAfter(car, 1)).toBe(Math.round(300000 * 0.91))
  })

  it('starts from no less than 1,000 euros, whatever the car is worth', () => {
    expect(otherStart('cheaper', ask({ worth: 0 })).price).toBe(1000)
    expect(otherStart('cheaper', ask({ worth: 1200 })).price).toBe(1000)
    expect(otherStart('cheaper', ask({ worth: 80000 })).price).toBe(40000)
  })

  it('takes the entries’ figures along, but for the insurance and the registration', () => {
    const found: FoundCosts = {
      running: {
        energy: { cents: 150000, source: 'entries' },
        insurance: { cents: 90000, source: 'bill' },
        registration: { cents: 40000, source: 'bill' },
      },
      loan: {
        id: 4,
        name: 'Car Loan',
        profile: 1,
        owed: 100000,
        payment: 10000,
        debt: [],
        spent: 0,
      },
      held: 0,
    }
    const { car } = otherCar('cheaper', ask({}, {}, { found }))
    expect(car.running.energy).toEqual({ cents: 150000, source: 'entries' })
    expect(car.running.insurance.source).toBe('typical')
    expect(car.running.registration.source).toBe('typical')
    expect(car.owed).toBe(0)
  })

  it('needs its price and its fee on the day, less what the old one brings', () => {
    const asked = ask(HATCHBACK)
    const { price, fee } = otherCar('cheaper', asked)
    const { instead, today } = compare('cheaper', asked, 5)
    expect(today).toBe(950000 - 233363 - price - fee)
    expect(instead.total).toBe(carSide(otherCar('cheaper', asked).car, 5).total + fee)
  })
})

describe('an electric one', () => {
  it('charges at home for the same distance, with the rest as it is now', () => {
    const { car, price, fee } = otherCar('electric', ask(HATCHBACK))
    expect(price).toBe(1600000)
    expect(car.age).toBe(4)
    // 120 times 18 kWh at 0.18.
    expect(car.running.energy).toEqual({ cents: 38880, source: 'typical' })
    expect(car.running.insurance.cents).toBe(144000)
    expect(fee).toBe(Math.round(100 * 4.65 * 100))
  })

  it('does not take a petrol car’s use, price of a litre or fuel along', () => {
    const { car } = otherCar(
      'electric',
      ask({
        use: 9,
        energyPrice: 1.9,
        powerKw: 60,
        costs: { energy: { amount: 300, per: 'month' } },
      })
    )
    expect(car.running.energy.cents).toBe(38880)
    const own = otherCar('electric', ask({}, { electric: { use: 15, energyPrice: 0.4 } }))
    expect(own.car.running.energy.cents).toBe(120 * 15 * 40)
  })
})

describe('driving less', () => {
  it('moves what goes by the distance, and nothing else', () => {
    const asked = ask(HATCHBACK, { lessKm: 6000 })
    const [mine, less] = [running(asked.car), running(drivenLess(asked))]
    expect(less).toEqual({
      ...mine,
      energy: mine.energy / 2,
      service: mine.service / 2,
      tyres: mine.tyres / 2,
      tolls: mine.tolls / 2,
    })
    expect(drivenLess(asked).debt).toEqual(asked.car.debt)
    expect(compare('less', asked, 5).today).toBeNull()
    expect(compare('less', asked, 5).instead.worth).toBe(compare('less', asked, 5).keep.worth)
  })

  it('moves entries too, and works out a typed use and price once', () => {
    const found: FoundCosts = {
      running: { energy: { cents: 150000, source: 'entries' } },
      loan: null,
      held: 0,
    }
    expect(drivenLess(ask({}, { lessKm: 8000 }, { found })).running.energy.cents).toBe(100000)
    const own = ask({ use: 6, energyPrice: 1.5 }, { lessKm: 8000 })
    expect(drivenLess(own).running.energy.cents).toBe(80 * 6 * 150)
  })

  it('starts from two thirds of the distance, to 500 km', () => {
    const km = (kmPerYear: number) => drivenLess(ask({ kmPerYear })).kmPerYear
    expect([12000, 40000, 1000, 100].map(km)).toEqual([8000, 26500, 500, 500])
  })
})

describe('when owning costs less', () => {
  // A typed registration, so that nothing but the distance changes with the distance.
  const at = (kmPerYear: number, typed: Typed = {}) => {
    const perKm = kmPerYear / 12000
    return ask(
      {
        ...HATCHBACK,
        owed: null,
        kmPerYear,
        costs: {
          ...HATCHBACK.costs,
          energy: { amount: 1248 * perKm, per: 'year' },
          tolls: { amount: 96 * perKm, per: 'year' },
        },
      },
      typed
    )
  }

  it('meets taxis alone at the distance it says', () => {
    const asked = at(12000)
    const owning = owningAgainstTaxi(asked, mixOf(asked), 5)
    const from = (owning as { from: number }).from
    expect(from).toBeGreaterThan(100)
    expect(from).toBeLessThan(1000)
    const month = (km: number) => carSide(at(km * 12).car, 5).total / 60
    // 1.25 a km and 2 a ride of 6 km.
    const taxi = (km: number) => km * (125 + 200 / 6)
    expect(month(from + 1)).toBeLessThan(taxi(from + 1))
    expect(month(from - 1)).toBeGreaterThan(taxi(from - 1))
  })

  it('meets the mix where its taxis and rented days grow with the distance and its pass does not', () => {
    const typed = { taxiKm: 200, rentDays: 6 }
    const asked = at(12000, typed)
    const mix = mixOf(asked)
    const from = (owningAgainstMix(asked, mix, 5) as { from: number }).from
    const month = (km: number) => carSide(at(km * 12).car, 5).total / 60
    const other = (km: number) => mix.passesMonth + ((mix.taxiMonth + mix.rentMonth) * km) / 1000
    expect(month(from + 1)).toBeLessThan(other(from + 1))
    expect(month(from - 1)).toBeGreaterThan(other(from - 1))
  })

  it('is never, always or up to a distance, where the lines lie so', () => {
    const { car } = at(12000)
    expect(owningFrom(car, 5, 0, 1)).toBeNull()
    expect(owningFrom(car, 5, 10_000_000, 1000)).toEqual({ from: 0 })
    const upTo = owningFrom(car, 5, 100_000, 1)
    expect(upTo).toEqual({ upTo: expect.any(Number) as number })
    expect((upTo as { upTo: number }).upTo).toBeGreaterThan(0)
  })
})

describe('another car beside the pay', () => {
  it('is bought with a fifth down and four years, and shows the month the page shows of a car', () => {
    const { car, price, down } = otherCar('another', ask())
    expect([price, down, car.owed]).toEqual([1200000, 240000, 960000])
    expect(car.debt).toHaveLength(48)
    expect(car.debt[0].interest).toBe(Math.round((960000 * 5.37) / 1200))
    expect(carReadings(car).costs).toBeGreaterThan(0)
    expect(carFigures(car).month.total).toBe(Math.round(carReadings(car).costs / 1200))
  })

  it('goes by its own terms', () => {
    const { car, down } = otherCar(
      'another',
      ask(HATCHBACK, {
        another: { price: 20000, down: 5000, loanYears: 6, loanRate: 0, kmPerYear: 24000 },
      })
    )
    expect(down).toBe(500000)
    expect(car.debt).toHaveLength(72)
    expect(car.debt[0]).toMatchObject({ interest: 0 })
    expect(car.kmPerYear).toBe(24000)
    // Twice the distance on the fuel the person pays for now.
    expect(car.running.energy.cents).toBe(2 * 124800)
    expect(car.running.insurance.cents).toBe(144000)
  })

  it('has no loan when the whole price is paid at once, or more than it', () => {
    for (const down of [12000, 90000]) {
      const bought = otherCar('another', ask({}, { another: { down } }))
      expect([bought.down, bought.car.owed, bought.car.debt]).toEqual([1200000, 0, []])
    }
  })
})

describe('what a rule of thumb allows', () => {
  const bought = otherCar('another', ask())
  const yearly = Object.values(running(bought.car)).reduce((sum, cents) => sum + cents, 0)

  it('is the dearest car whose payment and running costs stay within it', () => {
    const limit = 50000
    const price = priceWithin(limit, bought, 5.37)!
    const month = (of: number) => {
      const { car } = otherCar('another', ask({}, { another: { price: of, down: of * 0.2 } }))
      return car.debt[0].interest + car.debt[0].principal + yearly / 12
    }
    expect(month(price)).toBeLessThanOrEqual(limit)
    // It is rounded down to two digits, and the next such price is too much.
    expect(month(price + 1000)).toBeGreaterThan(limit)
    expect(price % 1000).toBe(0)
  })

  it('is none when running a car takes all of it', () => {
    expect(priceWithin(yearly / 12, bought, 5.37)).toBeNull()
    expect(priceWithin(0, bought, 5.37)).toBeNull()
  })

  it('works without interest, and in small amounts', () => {
    // 48 payments of 100 are four fifths of it.
    expect(priceWithin(yearly / 12 + 10000, bought, 0)).toBe(6000)
    expect(priceWithin(yearly / 12 + 10, bought, 0)).toBe(6)
  })
})

describe('net pay', () => {
  it('is what was typed, else what the entries say, else the median', () => {
    expect(payOf(ask({}, { pay: 2100.5 }), 150000)).toEqual({ cents: 210050, source: 'typed' })
    expect(payOf(ask(), 150000)).toEqual({ cents: 150000, source: 'entries' })
    expect(payOf(ask(), null)).toEqual({ cents: 134500, source: 'typical' })
  })

  it('is the median in the person’s currency, or none where there is no rate', () => {
    const dollars = payOf(ask({}, {}, { currency: 'USD' }), null).cents!
    expect(dollars).toBeGreaterThan(134500)
    expect(payOf(ask({}, {}, { currency: 'CZK' }), null)).toEqual({
      cents: null,
      source: 'typical',
    })
  })
})
