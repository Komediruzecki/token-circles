import { describe, expect, it } from 'vitest'
import {
  baseRelief,
  DEFAULT_PERSON,
  grossForNet,
  monthlyAllowance,
  payMonth,
  settleYear,
  shareOf,
} from '../../../../shared/pay/engine'
import { HR_PAY_YEARS, hrPayRules, pensionCap } from '../../../../shared/pay/hr'
import { townByCode, townRates } from '../../../../shared/pay/hrTowns'
import { PAY_CASES } from './payCases'
import type { PayPerson, PayRules, PlaceRates } from '../../../../shared/pay/types'

const cents = (euros: number) => Math.round(euros * 100)
const euros = (amount: number) => amount / 100
const person = (who: Partial<PayPerson> = {}): PayPerson => ({ ...DEFAULT_PERSON, ...who })

const RATES: Record<string, PlaceRates> = {
  zagreb: { rates: [2300, 3300] },
  split: { rates: [2150, 3200] },
  osijek: { rates: [2000, 3000] },
  bjelovar: { rates: [1800, 2500] },
  vukovar: { rates: [2000, 3000], taxCut: 5000 },
}

/** The year of the official examples. The app offers 2026 on, so it lives here and not in hr.ts. */
const RULES_2024: PayRules = {
  ...hrPayRules(2026),
  year: 2024,
  allowance: { ...hrPayRules(2026).allowance, month: 56000 },
  bands: [
    { month: 420000, year: 5040000 },
    { month: Infinity, year: Infinity },
  ],
}

/**
 * The nine payslips of the tax administration's brochure on the relief for low pay ("Umanjenje
 * mjesečne osnovice", porezna-uprava.gov.hr, read 22 December 2026): 2024 rates, every printed line.
 */
describe('the nine official payslips', () => {
  const place: PlaceRates = { rates: [1750, 2750] }

  it.each<[string, number, Partial<PayPerson>, number[]]>([
    ['500, part-time', 500, {}, [30, 25, 445, 0, 0, 445, 82.5]],
    ['250, part-time', 250, {}, [0, 12.5, 237.5, 0, 0, 237.5, 41.25]],
    ['1,100, first job', 1100, { firstJob: true }, [150, 55, 895, 335, 58.63, 836.37, 0]],
    ['1,100, one pillar', 1100, { scheme: 'first' }, [200, 0, 900, 340, 59.5, 840.5, 181.5]],
  ])('example 1: %s', (_, gross, who, printed) => {
    const m = payMonth(RULES_2024, place, person(who), cents(gross))
    const pillar = (id: string) => m.withheld.find((p) => p.id === id)?.amount ?? 0
    expect(
      [
        pillar('pillar1'),
        pillar('pillar2'),
        m.income,
        m.taxable,
        m.tax,
        m.net,
        m.onTop[0]?.amount ?? 0,
      ].map(euros)
    ).toEqual(printed)
  })

  // In examples 2 and 3 the relief is given (it comes from the month before), so the engine's own
  // pieces are held to the printed lines, one by one.
  it.each([
    ['example 2, employer B', 500, 20.84, 560, 1500, 500, [71.87, 25, 403.13, 0, 0, 403.13]],
    ['example 2, employer C', 600, 16.67, 0, 1500, 500, [87.5, 30, 482.5, 482.5, 86.85, 395.65]],
    ['example 2, employer J', 300, 12.5, 0, 1500, 500, [43.13, 15, 241.87, 241.87, 43.54, 198.33]],
    ['example 3, first part', 500, 89.29, 560, 2000, 0, [82.14, 0, 417.86, 0, 0, 417.86]],
    ['example 3, second', 300, -16.56, 142.14, 2000, 0, [63.31, 0, 236.69, 94.55, 17.02, 219.67]],
  ])('%s', (_, gross, relief, allowance, first, second, printed) => {
    const one = shareOf(cents(gross) - cents(relief), first)
    const two = shareOf(cents(gross), second)
    const income = cents(gross) - one - two
    const taxable = Math.max(0, income - cents(allowance))
    const tax = shareOf(taxable, 1800)
    expect([one, two, income, taxable, tax, income - tax].map(euros)).toEqual(printed)
  })

  it('example 3: the relief shared by the part each employer pays', () => {
    const relief = hrPayRules(2026).kinds.salary.withheld.first[0].relief!
    expect(baseRelief(relief, cents(750), cents(300))).toBe(8929)
    expect(baseRelief(relief, cents(800), cents(300))).toBe(7273)
  })
})

/** porezna-uprava.gov.hr, "Oporezivanje rada": 24,000 a year at the average rate of 21.2%. */
it('the official yearly example: 4,800 contributions, 2,544 tax, 3,960 on top', () => {
  const place: PlaceRates = { rates: [2120, 3120] }
  const m = payMonth(hrPayRules(2026), place, person(), cents(2000))
  const year = settleYear(hrPayRules(2026), place, person(), Array(12).fill(m))
  expect((m.gross - m.income) * 12).toBe(cents(4800))
  expect(year.due).toBe(cents(2544))
  expect(m.onTop[0].amount * 12).toBe(cents(3960))
})

/**
 * The tax administration's tax wedge tables for 2025 and 2026 ("Porezni klin", read 22 December
 * 2026): shares of the employer's cost in percent, for shares of the average yearly gross. The
 * bands and the allowance are the same in both years.
 */
describe('the official tax wedge', () => {
  const AVERAGE: Record<number, number> = { 2025: 21479.73, 2026: 22988.19172795357 }
  const TOWN: Record<number, PlaceRates> = {
    2025: { rates: [2120, 3120] },
    2026: { rates: [2120, 3100] },
  }
  const shares = (year: number, part: number, who: Partial<PayPerson>, place: PlaceRates) => {
    const rules = hrPayRules(2026)
    const m = payMonth(rules, place, person(who), cents((AVERAGE[year] * part) / 12))
    const { due } = settleYear(rules, place, person(who), Array(12).fill(m))
    return [m.onTop[0].amount * 12, (m.gross - m.income) * 12, due].map(
      (v) => Math.round((v / (m.cost * 12)) * 10000) / 100
    )
  }

  it.each<[number, string, number, Partial<PayPerson>, number[]]>([
    [2025, '67% of the average', 0.67, {}, [14.16, 16.63, 5.57]],
    [2025, 'the average', 1, {}, [14.16, 17.17, 8.46]],
    [2025, '167%', 1.67, {}, [14.16, 17.17, 10.91]],
    [2025, 'four times', 4, {}, [14.16, 17.17, 13.19]],
    [2025, '67%, two children', 0.67, { children: 2 }, [14.16, 16.63, 0]],
    [2025, 'two children', 1, { children: 2 }, [14.16, 17.17, 1.14]],
    [2025, 'to 25', 1, { age: 'to25' }, [14.16, 17.17, 0]],
    [2025, '26 to 30', 1, { age: 'to30' }, [14.16, 17.17, 4.23]],
    [2026, '67% of the average', 0.67, {}, [14.16, 17.08, 6.07]],
    [2026, 'the average', 1, {}, [14.16, 17.17, 8.86]],
    // The table prints 11.14 here; 11.1451 rounds to 11.15, and nothing explains the difference.
    [2026, '167%', 1.67, {}, [14.16, 17.17, 11.15]],
    [2026, 'four times', 4, {}, [14.16, 17.17, 13.72]],
    [2026, '67%, two children', 0.67, { children: 2 }, [14.16, 17.08, 0]],
    [2026, 'two children', 1, { children: 2 }, [14.16, 17.17, 2.02]],
    [2026, 'to 25', 1, { age: 'to25' }, [14.16, 17.17, 0]],
    [2026, '26 to 30', 1, { age: 'to30' }, [14.16, 17.17, 4.43]],
  ])('%d, %s', (year, _, part, who, printed) => {
    expect(shares(year, part, who, TOWN[year])).toEqual(printed)
  })

  it.each([
    [2025, [2300, 3300], 9.18],
    [2025, [1500, 2500], 5.98],
    [2026, [2300, 3300], 9.61],
    [2026, [1500, 2500], 6.27],
  ])('%d, the average at %o', (year, rates, printed) => {
    expect(shares(year, 1, {}, { rates })[2]).toBe(printed)
  })
})

describe('forty-four worked salaries', () => {
  it.each(PAY_CASES)('$covers', ({ town, code, year, who, gross, month, official }) => {
    const place = townByCode(code)!
    expect(place.name).toBe(town)
    const rules = hrPayRules(year)
    const m = payMonth(rules, townRates(place, year), person(who), cents(gross))
    const pillar = (id: string) => m.withheld.find((p) => p.id === id)?.amount ?? 0
    expect([pillar('pillar1'), pillar('pillar2'), m.tax, m.net, m.cost].map(euros)).toEqual(month)
    if (!official) return
    const settled = settleYear(rules, townRates(place, year), person(who), Array(12).fill(m))
    expect([settled.taxBeforeRelief, settled.back].map(euros)).toEqual(official)
  })

  it('forty of them are confirmed by the official calculator, four are marked as not', () => {
    expect(PAY_CASES).toHaveLength(44)
    expect(PAY_CASES.filter((c) => c.official === null).map((c) => c.covers)).toEqual([
      'Vukovar: half the tax',
      'group I municipality, higher rate',
      'returnee',
      '26 to 30 in Vukovar: both reliefs, in order',
    ])
  })
})

describe('the settlement', () => {
  it('halved tax and the relief for the young, from the act alone', () => {
    const m = payMonth(hrPayRules(2026), RATES.vukovar, person(), cents(2000))
    const due = (who: Partial<PayPerson>) =>
      euros(settleYear(hrPayRules(2026), RATES.vukovar, person(who), Array(12).fill(m)).due)
    expect(euros(m.tax)).toBe(100)
    expect(due({})).toBe(1200)
    expect(due({ age: 'to30' })).toBe(600)
    expect(due({ returned: true })).toBe(0)
  })

  it('gives back the allowance of the months without pay', () => {
    const m = payMonth(hrPayRules(2026), RATES.zagreb, person(), cents(2000))
    const half = settleYear(hrPayRules(2026), RATES.zagreb, person(), Array(6).fill(m))
    // 6 x 1,600 income less 7,200 is 2,400 at 23%: 552 of the 1,380 withheld
    expect([half.due, half.paid, half.back].map(euros)).toEqual([552, 1380, 828])
  })
})

describe('two jobs and a contract for work', () => {
  it('judges the relief on both grosses and uses the allowance once', () => {
    const main = payMonth(
      hrPayRules(2026),
      RATES.zagreb,
      person({ otherGross: cents(500) }),
      cents(600)
    )
    const second = payMonth(
      hrPayRules(2026),
      RATES.zagreb,
      person({ otherGross: cents(600), allowanceElsewhere: true }),
      cents(500)
    )
    // (1,300 - 1,100) / 2 = 100, shared 600 : 500
    expect(main.withheld[0].relief).toBe(5455)
    expect(second.withheld[0].relief).toBe(4545)
    expect(second.allowance).toBe(0)
  })

  it('a contract: 7.5% and 2.5% off, 7.5% on top, the lower rate on all of it', () => {
    const m = payMonth(hrPayRules(2026), RATES.zagreb, person({ kind: 'contract' }), cents(1000))
    expect([m.income, m.tax, m.net, m.cost].map(euros)).toEqual([900, 207, 693, 1075])
    const large = payMonth(
      hrPayRules(2026),
      RATES.vukovar,
      person({ kind: 'contract' }),
      cents(10000)
    )
    expect(euros(large.tax)).toBe(1800)
  })
})

describe('the allowance', () => {
  it.each<[Partial<PayPerson>, number]>([
    [{}, 600],
    [{ children: 1 }, 900],
    [{ children: 3 }, 1920],
    [{ children: 9 }, 12660],
    [{ children: 2, childShare: 5000 }, 960],
    [{ children: 2, childShare: 0 }, 600],
    [{ dependants: 2 }, 1200],
    [{ disability: 'partial' }, 780],
    [{ disability: 'full', children: 1 }, 1500],
  ])('%o is %d', (who, expected) => {
    expect(euros(monthlyAllowance(hrPayRules(2026), person(who)))).toBe(expected)
  })
})

describe('the years', () => {
  it('2026 has its order, 2027 is worked out from the average pay and says so', () => {
    expect(euros(pensionCap(hrPayRules(2026)))).toBe(11958)
    expect(hrPayRules(2026).capIsDerived).toBe(false)
    expect(euros(pensionCap(hrPayRules(2027)))).toBe(12996)
    expect(hrPayRules(2027).capIsDerived).toBe(true)
  })

  it('a year that is not known yet is counted with the last one, under its own number', () => {
    const last = HR_PAY_YEARS.at(-1)!
    expect(hrPayRules(last + 1).year).toBe(last)
    expect(hrPayRules(2020).year).toBe(HR_PAY_YEARS[0])
  })
})

describe('net to gross', () => {
  const SETS: [string, number, PlaceRates, Partial<PayPerson>][] = [
    ['Zagreb', 2026, RATES.zagreb, {}],
    ['Split, 21.5%', 2026, RATES.split, {}],
    ['Osijek, two children', 2026, RATES.osijek, { children: 2 }],
    ['Bjelovar', 2026, RATES.bjelovar, {}],
    ['one pillar', 2026, RATES.zagreb, { scheme: 'first' }],
    ['Vukovar', 2026, RATES.vukovar, {}],
    ['Zagreb 2027', 2027, RATES.zagreb, {}],
    ['beside another 500', 2026, RATES.zagreb, { otherGross: 50000 }],
    ['contract', 2026, RATES.zagreb, { kind: 'contract' }],
  ]

  it.each(SETS)('%s: every whole euro from 1 to 9,000 has its gross', (_, year, place, who) => {
    const rules = hrPayRules(year)
    const missed: number[] = []
    for (let net = 1; net <= 9000; net++) {
      const gross = grossForNet(rules, place, person(who), net * 100)
      if (gross === null || payMonth(rules, place, person(who), gross).net !== net * 100)
        missed.push(net)
    }
    expect(missed).toEqual([])
  })

  it.each(SETS)('%s: a whole gross comes back as itself', (_, year, place, who) => {
    const rules = hrPayRules(year)
    const other: number[] = []
    for (let gross = 1; gross <= 14000; gross += 3) {
      const { net } = payMonth(rules, place, person(who), gross * 100)
      if (grossForNet(rules, place, person(who), net) !== gross * 100) other.push(gross)
    }
    expect(other).toEqual([])
  })

  it('answers nothing for less than nothing, and zero for zero', () => {
    expect(grossForNet(hrPayRules(2026), RATES.zagreb, person(), 0)).toBe(0)
    expect(grossForNet(hrPayRules(2026), RATES.zagreb, person(), -1)).toBeNull()
  })

  it('reaches a million', () => {
    const gross = grossForNet(hrPayRules(2026), RATES.zagreb, person(), 100000000)!
    expect(payMonth(hrPayRules(2026), RATES.zagreb, person(), gross).net).toBe(100000000)
  })
})
