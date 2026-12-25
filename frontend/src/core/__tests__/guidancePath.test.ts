/**
 * The seven circles as Progress draws them (shared/guidance/path.ts): the few words that fit in
 * each circle, how much of the one being worked on is drawn, and how long the rest takes at the
 * person's own pace.
 */
import { describe, expect, it } from 'vitest'
import { placeCircle } from '../../../../shared/guidance/circles'
import { ledgerRows } from '../../../../shared/guidance/ledger'
import { pacePhrase, paceToNext, pathCircles } from '../../../../shared/guidance/path'
import { BASE_FACTS as base, facts, words } from './guidanceFixtures'
import type { GuidanceFacts } from '../../../../shared/guidance/facts'

const path = (f: GuidanceFacts) => {
  const placement = placeCircle(f)
  return pathCircles(placement, f, ledgerRows(placement, f, words), words)
}
const debt = (rate: number | null, owed = 400) => ({
  kind: 'card' as const,
  id: 3,
  name: 'Visa',
  owed,
  rate,
  payment: 50,
  carried: true,
  expensive: true,
})

describe('a circle that is reached', () => {
  it('says in a few words what it took', () => {
    const all = path(
      facts({ cushionMonths: 7, liquid: 14000, invested: 2000000, enoughPerYear: 40000 })
    )
    expect(all.map((c) => c.state)).toEqual(Array(7).fill('reached'))
    expect(all.map((c) => c.took)).toEqual([
      '12 months',
      '€500 left a month',
      '€14,000 in reach',
      '7 months put by',
      '2 years set aside',
      'Spending covered',
      '€1,000,000 reached',
    ])
  })

  it('says the spending is covered when nothing is left over, or investments cover it', () => {
    expect(path(facts({ ownIncome: 2500.2 }))[1].took).toBe('Spending covered')
    expect(path(facts({ ownIncome: 100, invested: 2000000 }))[1].took).toBe('Spending covered')
  })

  it('has no amount to give where nothing is marked as needed every month', () => {
    const none = path(facts({ cushionMonths: Infinity, essentials: 0 }))
    expect([none[2].took, none[3].took]).toEqual(['€4,000 in reach', 'Nothing needed'])
  })
})

describe('the circle being worked on', () => {
  it('counts whole months until a year is on file', () => {
    const [first] = path(facts({ monthsInYear: 7, firm: false }))
    expect(first).toMatchObject({ state: 'current', at: '7', under: 'of 12 months', months: 7 })
    expect(path(facts({ monthsInYear: 0, firm: false, averaged: false }))[0]).toMatchObject({
      at: '0',
      under: 'of 12 months',
      months: 0,
      measure: 0,
    })
  })

  it('says how much is sorted once the year is there', () => {
    expect(path(facts({ sortedShare: 83.9 }))[0]).toMatchObject({
      at: '83%',
      under: 'of spending sorted',
      months: null,
    })
  })

  it('sets own income against spending', () => {
    expect(path(facts({ ownIncome: 2000 }))[1]).toMatchObject({
      at: '€2,000',
      under: '80% of €2,500 a month',
    })
  })

  it('counts the cushion in days, then in months', () => {
    expect(path(facts({ liquid: 1000, cushionMonths: 0.5 }))[2]).toMatchObject({
      at: '15 days',
      under: 'of a month',
    })
    expect(path(base)[3]).toMatchObject({ at: '2', under: 'of 3 months' })
  })

  it('names the debt that stands between a full cushion and Solid ground', () => {
    const held = facts({ cushionMonths: 4, liquid: 8000, debts: [debt(19.9)] })
    expect(path(held)[3]).toMatchObject({ state: 'current', at: '€400', under: 'owed at 19.9%' })
    const unset = facts({ cushionMonths: 4, liquid: 8000, debts: [debt(null)] })
    expect(path(unset)[3]).toMatchObject({ at: '€400', under: 'owed, no rate set' })
  })

  it('sets money against its target', () => {
    const five = path(facts({ cushionMonths: 4, liquid: 8000, invested: 10000 }))[4]
    expect(five).toMatchObject({ at: '€10,000', under: '16% of €60,000' })
    const zero = path(facts({ cushionMonths: 4, liquid: 8000, invested: 0 }))[4]
    expect(zero).toMatchObject({ at: '€0', under: 'of €60,000' })
  })

  it('never reads as full, or drawn full, before it is reached', () => {
    const near = path(facts({ cushionMonths: 4, liquid: 8000, invested: 59999.8 }))[4]
    expect(near).toMatchObject({ state: 'current', at: '€1', under: 'short of €60,000' })
    expect(near.measure).toBeLessThan(1)
    const held = path(facts({ cushionMonths: 4, liquid: 8000, debts: [debt(19.9)] }))[3]
    expect(held.measure).toBeLessThan(1)
  })

  it('asks for the own number once Work optional is reached', () => {
    const seven = path(facts({ cushionMonths: 7, liquid: 14000, invested: 2000000 }))[6]
    expect(seven).toMatchObject({
      state: 'current',
      at: null,
      under: 'Your own number',
      measure: null,
    })
  })

  it('says why a figure is not known', () => {
    const unread = path(facts({ accountsKnown: false, liquid: null, cushionMonths: null }))
    expect(unread[2]).toMatchObject({ at: null, under: "Couldn't read your accounts" })
  })
})

describe('a circle still to come', () => {
  it('has its name and no figure', () => {
    for (const later of path(base).slice(4)) {
      expect(later).toMatchObject({ state: 'later', took: null, at: null, under: null })
    }
  })
})

describe('the pace', () => {
  it.each([
    [0.4, 'Less than a month at your pace'],
    [1, 'About a month at your pace'],
    [7.2, 'About 7 months at your pace'],
    [17.9, 'About 18 months at your pace'],
    [19, 'About 1½ years at your pace'],
    [24, 'About 2 years at your pace'],
    [89.5, 'About 7½ years at your pace'],
  ])('%s months reads "%s"', (months, said) => {
    expect(pacePhrase(months)).toBe(said)
  })

  it('divides what is left by what is kept in a month', () => {
    // 60,000 less 10,000, at 500 kept a month.
    const f = facts({
      cushionMonths: 4,
      liquid: 8000,
      invested: 10000,
      income: 3000,
      spending: 2500,
    })
    expect(paceToNext(placeCircle(f), f)).toEqual({ months: 100, keptPerMonth: 500 })
  })

  it('is not said while nothing is kept, before the averages, or for a gap money does not close', () => {
    const at = (more: Partial<GuidanceFacts>) => {
      const f = facts({ cushionMonths: 4, liquid: 8000, invested: 10000, ...more })
      return paceToNext(placeCircle(f), f)
    }
    expect(at({ income: 2500, spending: 2500 })).toBeNull()
    expect(at({ income: null, spending: null, averaged: false })).toBeNull()
    expect(at({ debts: [debt(19.9)] })).toBeNull()
    expect(at({ ownIncome: 100 })).toBeNull()
    // Past fifty years a pace says nothing a person can plan with.
    expect(at({ income: 2510, spending: 2500 })).toBeNull()
  })
})
