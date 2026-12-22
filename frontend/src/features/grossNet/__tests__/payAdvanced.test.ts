/**
 * Advanced: it starts as Simple's own answer, reaches every worked case, adds up a year, and says in
 * Simple what of it counts. The cases are payCases.ts; every other amount is made up.
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_PERSON, payMonth, settleYear } from '../../../../../shared/pay/engine'
import { HR_UNTAXED_EXTRAS, hrPayRules } from '../../../../../shared/pay/hr'
import { townByCode, townRates } from '../../../../../shared/pay/hrTowns'
import { PAY_CASES } from '../../../core/__tests__/payCases'
import { extraLimit, extrasCounted } from '../payAdvanced'
import { DEFAULT_SETTINGS, payAnswer, readSettings, saveSettings } from '../payForm'
import { countedFromAdvanced, yearTotals } from '../payTotals'
import type { PayCase } from '../../../core/__tests__/payCases'
import type { PaySettings } from '../payForm'

const ask = (part: Partial<PaySettings> = {}): PaySettings => ({ ...DEFAULT_SETTINGS, ...part })
const cents = (euros: number) => Math.round(euros * 100)
const euros = (amount: number) => amount / 100
const year = (settings: PaySettings, of = 2026) => yearTotals(settings, payAnswer(settings, of))

/** What Simple asks, from a worked case. */
const simple = (c: PayCase) =>
  ask({ amount: cents(c.gross), town: c.code, year: c.year, children: c.who.children ?? 0 })

/** The case as somebody would enter it, its special parts in Advanced. */
const entered = (c: PayCase): PaySettings => ({
  ...simple(c),
  mode: 'advanced',
  scheme: c.who.scheme ?? DEFAULT_SETTINGS.scheme,
  firstJob: c.who.firstJob ?? DEFAULT_SETTINGS.firstJob,
  childShare: c.who.childShare ?? DEFAULT_SETTINGS.childShare,
  dependants: c.who.dependants ?? DEFAULT_SETTINGS.dependants,
  disability: c.who.disability ?? DEFAULT_SETTINGS.disability,
  age: c.who.age ?? DEFAULT_SETTINGS.age,
  returned: c.who.returned ?? DEFAULT_SETTINGS.returned,
})

describe('Advanced untouched', () => {
  it.each(PAY_CASES)("is Simple's answer to the cent: $covers", (c) => {
    // The person Simple asks about, and nothing else, straight from the engine.
    const rules = hrPayRules(c.year)
    const rates = townRates(townByCode(c.code)!, c.year)
    const person = { ...DEFAULT_PERSON, children: c.who.children ?? 0 }
    const month = payMonth(rules, rates, person, cents(c.gross))
    for (const mode of ['simple', 'advanced'] as const) {
      const settings = { ...simple(c), mode }
      const answer = payAnswer(settings, c.year)
      expect(answer.month, mode).toEqual(month)
      const totals = yearTotals(settings, answer)
      expect(totals.months).toBe(12)
      expect(totals.second).toBeNull()
      // Whoever has no settlement to come gets exactly the twelve months.
      const back = settleYear(rules, rates, person, Array(12).fill(month)).back
      expect(Math.abs(back), 'rounding only').toBeLessThanOrEqual(12)
      expect(totals.settled).toEqual({ back: 0, extras: 0, reaches: month.net * 12 })
      expect(countedFromAdvanced(settings, c.year)).toBeNull()
    }
  })

  it('finds the same gross for a net', () => {
    for (const mode of ['simple', 'advanced'] as const) {
      const settings = ask({ mode, from: 'net', amount: 2_360_00, town: 3735 })
      expect(payAnswer(settings, 2026).month?.gross).toBe(3_500_00)
    }
  })
})

describe('the worked cases, entered in Advanced', () => {
  it.each(PAY_CASES)('$covers', (c) => {
    const settings = entered(c)
    const answer = payAnswer(settings, c.year)
    const m = answer.month!
    const pillar = (id: string) => m.withheld.find((p) => p.id === id)?.amount ?? 0
    expect([pillar('pillar1'), pillar('pillar2'), m.tax, m.net, m.cost].map(euros)).toEqual(c.month)
    if (!c.official) return
    // The official calculator's own rounding cents are no money back.
    const back = Math.abs(c.official[1]) <= 0.12 ? 0 : c.official[1]
    expect(euros(yearTotals(settings, answer).settled!.back)).toBe(back)
  })
})

describe('a contract for work', () => {
  const contract = ask({ mode: 'advanced', kind: 'contract', amount: 1_000_00 })

  it('takes half the pensions and the lower rate, with nothing untaxed', () => {
    const m = payAnswer(contract, 2026).month!
    expect([...m.withheld.map((p) => p.amount), m.tax, m.net, m.cost].map(euros)).toEqual([
      75, 25, 207, 693, 1075,
    ])
  })

  it('leaves out what only a salary has, without forgetting it', () => {
    const loaded: PaySettings = {
      ...contract,
      children: 2,
      other: 500_00,
      firstJob: true,
      dependants: 1,
      disability: 'full',
      months: 6,
      age: 'to25',
      extras: { award: 500_00 },
    }
    expect(payAnswer(loaded, 2026).month).toEqual(payAnswer(contract, 2026).month)
    expect(year(loaded)).toEqual({ months: 12, second: null, settled: null })
    expect(payAnswer({ ...loaded, kind: 'salary' }, 2026).month?.cost).toBe(1_000_00)
  })
})

describe('a year', () => {
  it('gives back the allowance of the months without pay', () => {
    const half = year(ask({ months: 6 }))
    // 6 x 1,600 income less 7,200 is 2,400 at 23%: 552 of the 1,380 withheld.
    expect(half.months).toBe(6)
    expect(half.settled).toEqual({ back: 828_00, extras: 0, reaches: 6 * 1_370_00 + 828_00 })
  })

  it('counts a second job: its pay, taxed from the first euro, and what is owed after', () => {
    const settings = ask({ amount: 5_500_00, other: 1_000_00 })
    const both = year(settings)
    // 1,000 less 200 of pensions is 800, all of it taxed: 184. No relief: the two make 6,500.
    expect([both.second!.allowance, both.second!.tax, both.second!.net].map(euros)).toEqual([
      0, 184, 616,
    ])
    const month = payAnswer(settings, 2026).month!
    // 4,400 + 800 less 600 is 4,600 a month, under the 5,000 where the higher rate starts.
    expect(both.settled!.back).toBe(0)
    expect(both.settled!.reaches).toBe((month.net + both.second!.net) * 12)
    const owed = year(ask({ amount: 6_500_00, other: 1_000_00 }))
    // 5,200 + 800 less 600 is 5,400: 400 a month at 33% and not 23%, 40 a month to pay.
    expect(euros(owed.settled!.back)).toBe(-480)
  })

  it('is told twelve rounded months from money back', () => {
    // Its official settlement ends 6 cents up: that is rounding, and nobody is paid it.
    expect(year(ask({ amount: 1_000_00 })).settled!.back).toBe(0)
    expect(year(ask({ amount: 1_000_00, months: 11 })).settled!.back).toBeGreaterThan(100_00)
  })

  it('is empty without an amount', () => {
    expect(year(ask({ amount: null, extras: { award: 500_00 } })).settled).toEqual({
      back: 0,
      extras: 0,
      reaches: 0,
    })
  })
})

describe('untaxed extras', () => {
  const limit = (id: string, settings: PaySettings) =>
    euros(
      extraLimit(
        HR_UNTAXED_EXTRAS.find((e) => e.id === id)!,
        settings
      )
    )

  it('have the limits of the rulebook, by the year, the month and the child', () => {
    expect(HR_UNTAXED_EXTRAS.map((e) => limit(e.id, ask({ children: 2 })))).toEqual([
      1200, 700, 1200, 400, 840, 280,
    ])
    expect(limit('home', ask({ months: 6 }))).toBe(420)
    expect(limit('award', ask({ months: 6 }))).toBe(1200)
    expect(limit('gift', ask())).toBe(0)
  })

  it('count up to their limit and reach the person whole', () => {
    const settings = ask({ extras: { award: 1_500_00, meals: 600_00, gift: 140_00 } })
    expect(extrasCounted(settings)).toBe(1_800_00)
    expect(year(settings).settled!.reaches).toBe(12 * 1_370_00 + 1_800_00)
    expect(extrasCounted({ ...settings, children: 1 })).toBe(1_940_00)
  })
})

describe('what of Advanced counts in Simple', () => {
  const counted = (part: Partial<PaySettings>) => countedFromAdvanced(ask(part), 2026)

  it.each<[Partial<PaySettings>, string, string]>([
    [{ kind: 'contract' }, 'Contract for work', 'kind'],
    [{ amount: 800_00, other: 600_00 }, 'Second job', 'kind'],
    [{ scheme: 'first', amount: 1_000_00 }, 'First pillar only', 'kind'],
    [{ firstJob: true }, 'First permanent job', 'kind'],
    [{ children: 1, childShare: 5000 }, '1 child shared', 'allowance'],
    [{ children: 2, childShare: 5000 }, '2 children shared', 'allowance'],
    [{ children: 2, childShare: 0 }, 'Children not counted', 'allowance'],
    [{ dependants: 1 }, '1 other dependant', 'allowance'],
    [{ dependants: 2 }, '2 other dependants', 'allowance'],
    [{ disability: 'partial' }, 'Partial disability', 'allowance'],
    [{ disability: 'full' }, 'Full disability', 'allowance'],
    [{ months: 6 }, '6 months paid', 'settlement'],
    [{ months: 1 }, '1 month paid', 'settlement'],
  ])('%o is "%s"', (part, text, group) => {
    expect(counted(part)).toEqual({ text, group })
  })

  it('is one line for several, with one capital', () => {
    expect(counted({ amount: 1_250_00, other: 100_00, children: 1, childShare: 5000 })?.text).toBe(
      'Second job, 1 child shared'
    )
  })

  it('names two and counts the rest', () => {
    const two = { firstJob: true, months: 6 } as const
    expect(counted(two)?.text).toBe('First permanent job, 6 months paid')
    expect(counted({ ...two, dependants: 1 })?.text).toBe(
      'First permanent job, 1 other dependant and 1 more'
    )
    expect(counted({ ...two, dependants: 1, disability: 'full', amount: 5_000_00 })?.text).toBe(
      'First permanent job, 1 other dependant and 2 more'
    )
  })

  it('is nothing when no number on Simple is another for it', () => {
    // The age, moving back and the extras only show after the year, in Advanced.
    expect(counted({ age: 'to25', returned: true, extras: { award: 500_00 } })).toBeNull()
    expect(counted({ children: 0, childShare: 0 })).toBeNull()
    expect(counted({ kind: 'contract', dependants: 3, months: 4 })?.text).toBe('Contract for work')
  })

  it('is a second job whatever it does to the first, for its net goes beside the salary', () => {
    // Far over the low-pay relief the first one's payslip is the same with it.
    expect(counted({ amount: 3_500_00, other: 1_000_00 })?.text).toBe('Second job')
  })

  it('names one of two that hide each other', () => {
    // Either alone already leaves nothing to tax, so taking one away changes nothing.
    const both = { amount: 1_100_00, dependants: 2, disability: 'full' } as const
    expect(counted(both)?.text).toBe('2 other dependants, full disability')
  })

  it('names one that counts only beside another', () => {
    // One child already leaves nothing to tax. Once it is not counted, the disability matters.
    const beside = { amount: 1_100_00, children: 1, disability: 'partial' } as const
    expect(counted(beside)).toBeNull()
    expect(counted({ ...beside, childShare: 0 })?.text).toBe(
      'Children not counted, partial disability'
    )
  })

  it('never lets Simple differ from its own answer without a word', () => {
    // A fixed walk through 4,000 people: the same ones on every run.
    let seed = 20261222
    const next = (below: number) => {
      seed = (seed * 48271) % 2147483647
      return seed % below
    }
    const of = <T>(choices: readonly T[]) => choices[next(choices.length)]!
    const wrong: PaySettings[] = []
    for (let i = 0; i < 4000; i++) {
      const settings = ask({
        amount: next(9_000_00) + 1,
        from: of(['gross', 'net'] as const),
        children: next(4),
        kind: of(['salary', 'salary', 'salary', 'contract'] as const),
        other: of([0, 0, next(1_500_00)]),
        scheme: of(['both', 'both', 'first'] as const),
        firstJob: next(4) === 0,
        childShare: of([10000, 10000, 5000, 0] as const),
        dependants: of([0, 0, 1, 2]),
        disability: of(['none', 'none', 'partial', 'full'] as const),
        months: of([12, 12, 7]),
      })
      const plain = ask({
        amount: settings.amount,
        from: settings.from,
        children: settings.children,
      })
      const numbers = (s: PaySettings) => {
        const answer = payAnswer(s, 2026)
        return JSON.stringify([
          answer.month?.gross,
          answer.month?.withheld.map((p) => p.amount),
          answer.month?.tax,
          answer.month?.net,
          answer.month?.cost,
          yearTotals(s, answer).months,
          yearTotals(s, answer).second?.net,
        ])
      }
      const differs = numbers(settings) !== numbers(plain)
      if (differs !== (countedFromAdvanced(settings, 2026) !== null)) wrong.push(settings)
    }
    expect(wrong).toEqual([])
  })
})

describe('what the device keeps of it', () => {
  it('gives back every choice', () => {
    const all = ask({
      mode: 'advanced',
      per: 'year',
      kind: 'contract',
      other: 500_00,
      scheme: 'first',
      firstJob: true,
      childShare: 5000,
      dependants: 2,
      disability: 'partial',
      extras: { award: 1_500_00 },
      age: 'to30',
      months: 7,
      returned: true,
    })
    saveSettings('local:7', all)
    expect(readSettings('local:7')).toEqual(all)
  })

  it('takes the default for each one that is spoiled', () => {
    const spoiled = {
      mode: 'pro',
      per: 'week',
      kind: 'gift',
      other: -5,
      scheme: 'third',
      firstJob: 'yes',
      childShare: 3333,
      dependants: 99,
      disability: 1,
      extras: { award: '5', cash: 100, meals: 200 },
      age: 7,
      months: 0,
      returned: 1,
      children: 2,
    }
    localStorage.setItem('grossNetCalculatorSettings:local:7', JSON.stringify(spoiled))
    expect(readSettings('local:7')).toEqual(ask({ children: 2, extras: { meals: 200 } }))
  })

  it('reads what was kept before there was an Advanced', () => {
    const before = { from: 'net', amount: 180000, year: 2027, town: 3735, children: 1 }
    localStorage.setItem('grossNetCalculatorSettings:local:7', JSON.stringify(before))
    expect(readSettings('local:7')).toEqual(ask({ ...before, from: 'net' }))
  })
})
