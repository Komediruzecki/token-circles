/**
 * Car costs in words: the figure and what it is made of, the questions, the list of what belongs to
 * the car, What if and Afford. Each sentence in English, and no plain word left in the test language.
 * What it works out is held by carCostsModel.test.ts and its neighbours, and what it does by
 * carCostsPage.test.tsx, carFound.test.tsx and whatIfPage.test.tsx. Invented names and amounts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyCarPlan } from '../../../../../shared/carCosts/plan'
import typicalCosts from '../../../../../shared/carCosts/typical.json'
import {
  byId,
  choose,
  click,
  draw,
  noPlainWordIsLeft,
  play,
  press,
  setTheStage,
  settle,
  strike,
  type,
  whatElseIsSaid,
  words,
} from '../../../__tests__/scenes'
import { unmovedTexts } from '../../../__tests__/unmovedTexts'
import { openProfile } from '../../../core/apiProfileScope'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { openLanguage } from '../../../core/language'
import { showCurrency } from '../../../core/shownCurrency'
import CarCosts from '../CarCosts'
import { foundLine, rowName, rowQuestion } from '../foundWords'
import { CITY_NAMES } from '../whatIfWords'
import type { CarEntries, EntryGroup, FoundRow } from '../../../../../shared/carCosts/entries'
import type { CarPlan } from '../../../../../shared/carCosts/plan'
import type { WhatIfPlan } from '../../../../../shared/carCosts/whatIfPlan'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'
import type { CarTab } from '../carRoute'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

const CARS = '/api/calculator/car-costs'
const ENTRIES = 'GET /api/calculator/car-costs/entries'
const TODAY = '2026-12-22'

type Car = Partial<Omit<CarPlan, 'whatIf'>> & { whatIf?: Partial<WhatIfPlan> }
const carOf = ({ whatIf, ...car }: Car) => {
  const empty = emptyCarPlan()
  return { ...empty, ...car, whatIf: { ...empty.whatIf, ...whatIf } }
}
/** An invented hatchback with a loan, its insurance typed. */
const HATCHBACK: Car = {
  ...{ name: 'CAR-A', worth: 9500, worthOn: '2026-10-01', registeredYear: 2018 },
  ...{ kmPerYear: 12000, owed: { amount: 2333.63, rate: 4.9, months: 7, on: TODAY } },
  costs: { insurance: { amount: 120, per: 'month' } },
}

const MONTHS = Array.from({ length: 12 }, (_, at) => {
  const month = at === 0 ? 12 : at
  return `${at === 0 ? 2025 : 2026}-${String(month).padStart(2, '0')}`
})
/** What the entries say, with each group the same amount in every month. */
const entriesOf = (more: Partial<CarEntries> = {}): CarEntries => ({
  ...{ months: MONTHS, groups: [], categories: [], bills: [], loans: [], pay: null },
  ...more,
})
const group = (name: string, month: number, more: Partial<EntryGroup> = {}): EntryGroup => ({
  ...{ category: null, payee: name.toLowerCase(), name, bill: null, seen: null, loan: null },
  ...{ entries: 12, cents: MONTHS.map(() => month * 100), spent: month * 1200 },
  ...more,
})
const loan = (id: number, name: string, left = 7) => ({
  ...{ id, name, profile: 1, owed: 233400, payment: 35000, spent: 0 },
  debt: Array.from({ length: left }, () => ({ interest: 1000, principal: 34000, left: 100000 })),
})
const FUEL = group('PAYEE-A', 100, { seen: 'energy' })
const INSURANCE = {
  ...{ id: 4, name: 'Car insurance', profile: 1, category: null },
  ...{ frequency: 'yearly', cents: 48000 },
}
/** A row of each kind, and one of each question. */
const ALL_KINDS = entriesOf({
  categories: [
    { id: 1, name: 'Fuel', profile: 1 },
    { id: 2, name: 'Car', profile: 1 },
    { id: 3, name: 'CATEGORY-A', profile: 2 },
  ],
  groups: [
    group('PAYEE-A', 100, { category: 1, entries: 1204 }),
    group('PAYEE-B', 20, { category: 2, entries: 1 }),
    group('PAYEE-C', 10, { seen: 'tyres' }),
    group('PAYEE-D', 10, { seen: 'tyres' }),
    ...(['gas', 'garage', 'station', 'transit', 'installment', 'price'] as const).map((seen, at) =>
      group(`PAYEE-${'EFGHIJ'[at]}`, 5, { seen })
    ),
    group('PAYEE-K', 8, { category: 3 }),
    group('PAYEE-L', 7),
  ],
  bills: [INSURANCE],
  loans: [loan(8, 'Car loan'), loan(9, 'LOAN-B', 1)],
  pay: { income: 200000, kept: 45000 },
})

/** How wide the page is: with room beside it, the list stands there. */
let wide = false
type Setting = {
  entries?: Answer
  tab?: CarTab
  currency?: string
  answers?: Record<string, Answer>
  profile?: Record<string, unknown>
  isWide?: boolean
}

const scene = (
  name: string,
  car: Car | null,
  act: () => Promise<unknown> = async () => {},
  { entries = entriesOf(), tab = 'costs', currency = 'EUR', answers, profile, isWide }: Setting = {}
): Scene => [
  name,
  { [`GET ${CARS}`]: { cars: car ? [carOf(car)] : [] }, [ENTRIES]: entries, ...answers },
  async () => {
    wide = isWide ?? false
    showCurrency(currency)
    const me = { id: 1, name: 'Home', is_owner: true, role: 'owner', ...profile }
    setProfiles([me] as never)
    setCurrentProfile(me as never)
    openProfile(1)
    window.location.hash = tab === 'costs' ? '#carCosts' : `#carCosts/${tab}`
    setPage('carCosts')
    await draw(() => <CarCosts />)
    await settle()
    await act()
  },
]
const id = (name: string) => `[data-test-id="${name}"]`
const fill = async (name: string, value: string) => {
  const field = byId(name) as HTMLInputElement
  field.focus()
  await type(id(name), value)
  field.blur()
  await settle()
}
const pick = (name: string, value: string) => choose(id(name), value)
const part = (key: string) => click(`${id(`car-part-${key}`)} button`)
const tap =
  (...names: string[]) =>
  async () => {
    for (const name of names) await press(name)
  }

const PARTS = [
  ...(['energy', 'insurance', 'registration', 'service', 'tyres'] as const),
  ...(['parking', 'tolls', 'value', 'tied'] as const),
]
const TYPED: Car = {
  ...{
    ...HATCHBACK,
    use: 7.1,
    energyPrice: 1.499,
    depositRate: 0,
    later: { worth: 5000, years: 1 },
  },
  costs: { parking: { amount: 39.5, per: 'month' }, tolls: { amount: 60, per: 'year' } },
}
const TICKED: CarPlan['picks'] = [
  { from: 'seen', id: 'energy', part: 'energy' },
  { from: 'bill', id: 4, part: 'insurance' },
  { from: 'loan', id: 8, part: 'loan' },
]
const OWN = entriesOf({ groups: [FUEL], bills: [INSURANCE], loans: [loan(8, 'Car loan')] })

const COSTS: readonly Scene[] = [
  scene('a car', HATCHBACK),
  scene('no car yet', null),
  scene('a car without a loan', { ...HATCHBACK, owed: null }),
  scene('a car worth nothing, its worth of long ago', {
    ...{ ...HATCHBACK, worth: 0, owed: null, later: null },
  }),
  scene('a worth of long ago', { ...HATCHBACK, worthOn: '2026-01-10' }),
  ...PARTS.map((key) => scene(`a car, ${key} open`, HATCHBACK, () => part(key))),
  scene('an electric car, its charging open', { ...HATCHBACK, power: 'electric' }, () =>
    part('energy')
  ),
  scene('a car with its own figures', TYPED, () => part('value')),
  scene('a car with its own deposit, open', TYPED, () => part('tied')),
  scene('a car with its own use', { ...HATCHBACK, use: 7.1 }),
  scene('a car with its own parking, open', TYPED, () => part('parking')),
  scene('a car with its own insurance, open', TYPED, async () => {
    await part('insurance')
    await fill('car-cost-insurance', '0.3')
  }),
  scene('a car of twenty kilometres a day', { ...HATCHBACK, kmPerYear: 200000 }),
  scene('a car that hardly drives', { ...HATCHBACK, kmPerYear: 900 }),
  scene('Advanced', HATCHBACK, tap('car-advanced')),
  scene('Advanced, electric', { ...HATCHBACK, power: 'electric' }, tap('car-advanced')),
  scene('Advanced, typed', {
    ...{ ...TYPED, engineCc: 1600, powerKw: 81, co2: 125 },
  }),
  scene('Advanced, typed and open', { ...TYPED, engineCc: 1600, powerKw: 81, co2: 125 }, () =>
    press('car-advanced')
  ),
  scene('pounds', HATCHBACK, undefined, { currency: 'GBP' }),
  scene('yen', HATCHBACK, undefined, { currency: 'JPY' }),
  scene('a currency without a rate', HATCHBACK, () => part('energy'), { currency: 'XAF' }),
  scene('what does not fit', HATCHBACK, async () => {
    await fill('car-worth', 'some')
    await fill('car-km', '5')
    await fill('car-owed-rate', '500')
  }),
  scene('saving', HATCHBACK, () => fill('car-worth', '9000'), {
    answers: { [`PUT ${CARS}`]: 'waits' },
  }),
  scene('saved', HATCHBACK, () => fill('car-worth', '9000')),
  scene('not saved', HATCHBACK, () => fill('car-worth', '9000'), {
    answers: { [`PUT ${CARS}`]: 500 },
  }),
  scene('not loaded', HATCHBACK, undefined, { answers: { [`GET ${CARS}`]: 500 } }),
  scene('not saved, for a reason nobody foresaw', HATCHBACK, () => fill('car-worth', '9000'), {
    answers: { [`PUT ${CARS}`]: 'breaks' },
  }),
  scene('a new car, one cost of its own', null, async () => {
    await part('insurance')
    await fill('car-cost-insurance', '30')
  }),
  scene('View only', HATCHBACK, undefined, {
    profile: { is_owner: false, visibility: 'household_view' },
  }),
  scene('Totals only', null, undefined, {
    profile: { is_owner: false, visibility: 'household_summary' },
  }),
]

const FOUND: readonly Scene[] = [
  scene('entries that look like the car’s', { name: 'CAR-A' }, undefined, { entries: OWN }),
  scene('entries that could not be read', HATCHBACK, undefined, { entries: 500 }),
  scene('entries that could not be read, for a reason nobody foresaw', HATCHBACK, undefined, {
    entries: 'breaks',
  }),
  scene(
    'entries of a cost they typed',
    { name: 'CAR-A', costs: { energy: { amount: 30, per: 'month' } } },
    undefined,
    { entries: entriesOf({ groups: [FUEL] }) }
  ),
  scene('one entry', null, undefined, { entries: entriesOf({ groups: [FUEL] }) }),
  scene('one entry, beside the page', null, undefined, {
    ...{ entries: entriesOf({ groups: [FUEL] }), isWide: true },
  }),
  scene('entries and no loan', null, undefined, {
    entries: entriesOf({ groups: [FUEL], bills: [INSURANCE] }),
  }),
  scene('a loan alone', null, undefined, {
    entries: entriesOf({ loans: [loan(8, 'Car loan')] }),
  }),
  scene('an entry of next to nothing', null, undefined, {
    entries: entriesOf({ groups: [group('PAYEE-A', 0, { seen: 'energy' })] }),
  }),
  scene('what counts', { name: 'CAR-A', picks: TICKED }, undefined, { entries: OWN }),
  scene(
    'what counts, of one month, and something new',
    {
      ...{ name: 'CAR-A', picks: TICKED.slice(0, 1) },
    },
    undefined,
    {
      entries: { ...OWN, months: ['2026-11'], groups: [{ ...FUEL, cents: [10000] }] },
    }
  ),
  scene(
    'a loan that counts alone',
    {
      ...{ name: 'CAR-A', picks: [{ from: 'seen', id: 'energy', part: null }, TICKED[2]] },
    },
    undefined,
    { entries: OWN }
  ),
  scene(
    'nothing that counts',
    {
      ...{ name: 'CAR-A', picks: [{ from: 'seen', id: 'energy', part: null }] },
    },
    undefined,
    { entries: entriesOf({ groups: [FUEL] }) }
  ),
  scene(
    'entries and a bill of one part',
    {
      ...{ name: 'CAR-A' },
      picks: [
        { from: 'seen', id: 'energy', part: 'insurance' },
        { from: 'bill', id: 4, part: 'insurance' },
      ],
    },
    undefined,
    { entries: OWN }
  ),
  scene(
    'entries and bills of one part, and bills alone of another',
    {
      ...{ name: 'CAR-A' },
      picks: [
        { from: 'seen', id: 'energy', part: 'insurance' },
        { from: 'bill', id: 4, part: 'insurance' },
        { from: 'bill', id: 5, part: 'insurance' },
        { from: 'bill', id: 6, part: 'service' },
        { from: 'bill', id: 7, part: 'service' },
      ],
    },
    undefined,
    {
      entries: {
        ...OWN,
        bills: [4, 5, 6, 7].map((bill) => ({ ...INSURANCE, id: bill, name: `BILL-${bill}` })),
      },
    }
  ),
  scene(
    'the part of a bill, open',
    {
      ...{ name: 'CAR-A', picks: TICKED, costs: { insurance: { amount: 30, per: 'month' } } },
    },
    () => part('insurance'),
    { entries: OWN }
  ),
  scene(
    'the part of entries, open',
    {
      ...{ name: 'CAR-A', picks: TICKED, costs: { energy: { amount: 30, per: 'month' } } },
    },
    () => part('energy'),
    { entries: OWN }
  ),
  scene(
    'a distance the fuel does not agree with',
    {
      ...{ name: 'CAR-A', picks: TICKED, kmPerYear: 30000 },
    },
    undefined,
    { entries: OWN }
  ),
  scene(
    'a distance the charging does not agree with',
    {
      ...{ name: 'CAR-A', picks: TICKED, kmPerYear: 90000, power: 'electric' },
    },
    undefined,
    { entries: OWN }
  ),
]

const list = (car: Car, act?: () => Promise<unknown>, entries: CarEntries = ALL_KINDS) =>
  [
    { name: 'CAR-A', ...car },
    async () => {
      await press('car-found-open')
      await act?.()
    },
    { entries },
  ] as const
const LISTS: readonly Scene[] = [
  scene('the list', ...list({})),
  scene(
    'the list, with a figure of their own and a loan alone',
    ...list({
      costs: { energy: { amount: 30, per: 'month' }, insurance: { amount: 30, per: 'month' } },
      picks: [
        { from: 'rest', id: 2, part: null },
        { from: 'seen', id: 'tyres', part: null },
      ],
    })
  ),
  scene(
    'the list, with nothing ticked',
    ...list({
      picks: [
        { from: 'category', id: 1, part: null },
        { from: 'rest', id: 2, part: null },
        { from: 'seen', id: 'tyres', part: null },
        { from: 'bill', id: 4, part: null },
        { from: 'loan', id: 8, part: null },
      ],
    })
  ),
  scene(
    'the list, with figures of their own alone',
    ...list(
      {
        ...{ costs: { energy: { amount: 30, per: 'month' } }, picks: TICKED.slice(0, 1) },
      },
      undefined,
      entriesOf({ groups: [FUEL] })
    )
  ),
  scene('the list, with another to add', ...list({}, tap('car-found-add'))),
  scene(
    'the list, with none by that name',
    ...list({}, async () => {
      await press('car-found-add')
      await type(id('car-found-search'), 'Xyz')
    })
  ),
  scene(
    'the list, with no car in it',
    ...list({}, undefined, entriesOf({ groups: [group('PAYEE-L', 7)] }))
  ),
  scene(
    'the list, with nothing left to add',
    ...list(
      { picks: [{ from: 'loan', id: 8, part: 'loan' }] },
      tap('car-found-add'),
      entriesOf({ months: [], loans: [loan(8, 'Car loan')] })
    )
  ),
  scene(
    'the list, with bills of every kind',
    ...list(
      {},
      undefined,
      entriesOf({
        bills: ['daily', 'weekly', 'biweekly', 'monthly', 'annual'].map((frequency, at) => ({
          ...{ ...INSURANCE, id: 20 + at, frequency },
        })),
      })
    )
  ),
]

const LINES = ['car-pass-line', 'car-taxi-line', 'car-rent-line']
const instead = (car: Car | null, act?: () => Promise<unknown>, more: Setting = {}) =>
  [car, act, { tab: 'what-if', ...more }] as const
const PRICED: Partial<WhatIfPlan> = {
  ...{ passes: 2, passPrice: 40, taxiKm: 6, taxiPrice: 1.2, taxiStart: 0, rentDays: 1 },
}
const WHATIFS: readonly Scene[] = [
  scene('selling it', ...instead(HATCHBACK)),
  scene('selling it, each line open', ...instead(HATCHBACK, tap(...LINES))),
  scene(
    'selling it, in Split',
    ...instead({ ...HATCHBACK, whatIf: { passCity: 'split' } }, tap('car-pass-line'))
  ),
  scene(
    'selling it, in Rijeka',
    ...instead({ ...HATCHBACK, whatIf: { passCity: 'rijeka' } }, tap('car-pass-line'))
  ),
  scene('selling it, at prices of their own', ...instead({ ...HATCHBACK, whatIf: PRICED })),
  scene('selling it, with one ride', ...instead({ ...HATCHBACK, whatIf: { taxiKm: 6 } })),
  scene('selling a typical car', ...instead(null)),
  scene(
    'selling a car with more owed than it is worth',
    ...instead({
      ...{ ...HATCHBACK, worth: 1000, owed: { amount: 9000, rate: 4.9, months: 40, on: TODAY } },
    })
  ),
  scene('selling it, in one year', ...instead(HATCHBACK, () => pick('car-years', '1'))),
  scene('a car no taxi is dearer than', ...instead({ ...HATCHBACK, whatIf: { taxiPrice: 0 } })),
  scene(
    'a car any taxi is dearer than',
    ...instead({
      ...{ ...HATCHBACK, worth: 0, owed: null, whatIf: { taxiPrice: 90, passes: 0, rentDays: 0 } },
    })
  ),
  scene('driving less', ...instead(HATCHBACK, tap('car-choice-less'))),
  scene(
    'driving the same',
    ...instead({ ...HATCHBACK, whatIf: { lessKm: 12000 } }, tap('car-choice-less'))
  ),
  scene('a cheaper car', ...instead(HATCHBACK, tap('car-choice-cheaper', 'car-cheaper-line'))),
  scene('an electric car', ...instead(HATCHBACK, tap('car-choice-electric', 'car-electric-line'))),
  scene(
    'an electric car, in a currency without a rate',
    ...instead(HATCHBACK, tap('car-choice-electric', 'car-electric-line'), { currency: 'XAF' })
  ),
  scene(
    'selling it, in a currency without a rate',
    ...instead(HATCHBACK, tap(...LINES), {
      currency: 'XAF',
    })
  ),
  scene(
    'selling it, in a currency without a rate, at its own prices',
    ...instead({ ...HATCHBACK, whatIf: { ...PRICED, rentPrice: 30000 } }, undefined, {
      currency: 'XAF',
    })
  ),
  scene(
    'a cheaper car that does not fit',
    ...instead(HATCHBACK, async () => {
      await press('car-choice-cheaper')
      await fill('car-cheaper-price', 'some')
    })
  ),
]

const afford = (car: Car | null, act?: () => Promise<unknown>, more: Setting = {}) =>
  [car, act, { tab: 'afford', ...more }] as const
const AFFORDS: readonly Scene[] = [
  scene('what it takes of a typical pay', ...afford(HATCHBACK)),
  scene('a typical car', ...afford(null)),
  scene(
    'what it takes of the pay in the entries',
    ...afford(HATCHBACK, undefined, {
      entries: ALL_KINDS,
    })
  ),
  scene(
    'what it takes of one month’s pay',
    ...afford(HATCHBACK, undefined, {
      entries: entriesOf({ months: ['2026-11'], pay: { income: 200000, kept: 45000 } }),
    })
  ),
  scene('what it takes of a small pay', ...afford({ ...HATCHBACK, whatIf: { pay: 60 } })),
  scene('another car, its line open', ...afford(HATCHBACK, tap('car-another-line'))),
  scene(
    'another car, new and paid at once',
    ...afford({
      ...{
        ...HATCHBACK,
        whatIf: {
          another: {
            ...emptyCarPlan().whatIf.another,
            price: 20000,
            down: 20000,
            registeredYear: 2026,
          },
        },
      },
    })
  ),
  scene(
    'another car, of last year',
    ...afford({
      ...{
        ...HATCHBACK,
        whatIf: {
          another: { ...emptyCarPlan().whatIf.another, loanYears: 1, registeredYear: 2025 },
        },
      },
    })
  ),
  scene(
    'another car, in a currency without a rate',
    ...afford(HATCHBACK, tap('car-another-line'), {
      currency: 'XAF',
    })
  ),
]

const SCENES = [...COSTS, ...FOUND, ...LISTS, ...WHATIFS, ...AFFORDS]

setTheStage({ now: new Date(`${TODAY}T12:00:00`) })
beforeEach(() => {
  // jsdom lays nothing out, so it has nowhere to scroll to.
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', () => ({
    matches: wide,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
})

it('writes what stands in a field in the new language too', async () => {
  const typed = () => {
    const page = document.createElement('div')
    for (const { value } of document.querySelectorAll('input'))
      page.append(Object.assign(document.createElement('p'), { textContent: value }))
    return page
  }
  for (const [name, unit] of [
    ['Advanced, typed and open', '12,000 km'],
    ['a car with its own figures', '1 year'],
  ]) {
    strike()
    await openLanguage('en')
    await play(COSTS, name)
    expect(typed().textContent).toContain(unit)
    await openLanguage('en-XA')
    await settle()
    expect(unmovedTexts(typed(), ['CAR-A'])).toEqual([])
  }
})

it('keeps the focus on the years where less turns into more', async () => {
  await play(WHATIFS, 'driving less')
  const verdict = () => words().find((text) => /(less|more) over/.test(text))
  byId('car-years').focus()
  expect(verdict()).toContain('less over')
  await type(id('car-less-km'), '30000')
  expect(verdict()).toContain('more over')
  expect(document.activeElement).toBe(byId('car-years'))
})

/** Where the typical figures are from. */
const SITES = [...JSON.stringify(typicalCosts).matchAll(/"https?:\/\/(?:www\.)?([^/"]+)/g)].map(
  ([, site]) => site
)
// A city keeps its name, a currency its sign, and a website is called by its address.
noPlainWordIsLeft(SCENES, [
  ...['Home', 'CAR-A', 'Fuel', 'Car insurance', 'Car loan', 'Car', 'CATEGORY-A', 'LOAN-B', 'Xyz'],
  ...'ABCDEFGHIJKL'.split('').map((letter) => `PAYEE-${letter}`),
  ...[4, 5, 6, 7].map((bill) => `BILL-${bill}`),
  ...[...Object.values(CITY_NAMES), 'FCFA', ...SITES],
])

/** A figure or a year alone: what they are is held by the neighbours. */
const isFigure = (text: string) => /^[-−+]?[€£¥]?[\d.,]+( [cp])?$/.test(text)
/** What the page and an open list say, but for the figures. */
const sentences = () => words(document.body).filter((text) => !isFigure(text))
/** Those a scene has that the first one has not. */
const more = (scenes: readonly Scene[]) => whatElseIsSaid(scenes, sentences)

describe('in English', () => {
  it('what a car costs', async () => {
    await play(SCENES, 'a car')
    expect(sentences()).toMatchInlineSnapshot(`
      [
        "Car costs",
        "Search",
        "Activity",
        "Car costs",
        "Costs",
        "What if",
        "Afford",
        "A month",
        "A kilometre",
        "37 cents",
        "CAR-A",
        "Edit",
        "a month",
        "About the figure a month",
        "37 cents a kilometre",
        "€4,475 a year",
        "One kilometre costs 37 cents: Insurance 12 cents, Fuel 10 cents, Service and repairs 4 cents, Registration 2 cents, Tyres 1 cent, Value lost 7 cents, Money tied up 1 cent",
        "Insurance",
        "Fuel",
        "Value lost",
        "Service",
        "Paid",
        "Lost",
        "1 dash, 1 cent",
        "Two ways to read the year",
        "About the two ways to read the year",
        "leaves your account",
        "costs you",
        "€2,334 pays off the loan and stays yours",
        "€966 never shows on the account",
        "What it is made of",
        "a month",
        "Paid",
        "Insurance",
        "Your figure, €120 a month",
        "12 c a km",
        "Fuel",
        "Typical, 6.5 l at €1.56 on 15 Dec",
        "10 c a km",
        "Service and repairs",
        "Typical for 12,000 km a year",
        "4 c a km",
        "Registration",
        "By the fees, 1,500 cc, 77 kW",
        "2 c a km",
        "Tyres",
        "Typical for 12,000 km a year",
        "1 c a km",
        "Loan interest",
        "4.9% on €2,333.63",
        "under 1 c a km",
        "Parking",
        "Not in yet",
        "Add",
        "Tolls",
        "Not in yet",
        "Add",
        "Lost without a payment",
        "Value lost",
        "Typical, €9,500 to €8,645 in a year",
        "7 c a km",
        "Money tied up",
        "1.55% on €7,166",
        "1 c a km",
        "CAR-A",
        "Worth today",
        "Worth today, slider",
        "Distance a year",
        "12,000 km",
        "Distance a year, slider",
        "First registered",
        "Typical, 2018",
        "Runs on",
        "Typical, petrol",
        "Petrol",
        "Diesel",
        "Hybrid",
        "Electric",
        "Still owed",
        "Nothing",
        "An amount",
        "Still owed",
        "Amount",
        "like €4,000",
        "Yearly rate",
        "like 5.4%",
        "Payments left",
        "like 36",
        "Advanced",
        "1 typed",
      ]
    `)
  })
  it('what the tips say', async () => {
    const tips = new Set<string>()
    for (const name of [
      ...['a car', 'Advanced', 'Advanced, electric', 'a car, value open', 'a car, tied open'],
      ...['a car, energy open', 'a car, insurance open', 'a car, registration open'],
      ...['a car, service open', 'a car, tyres open', 'an electric car, its charging open'],
      ...['selling it, each line open', 'selling it, in Split', 'selling it, in Rijeka'],
      ...['a cheaper car', 'an electric car'],
      ...['another car, its line open', 'what it takes of the pay in the entries'],
    ]) {
      strike()
      await play(SCENES, name)
      for (const tip of document.querySelectorAll<HTMLElement>('[data-info-tip]')) {
        tip.click()
        await settle()
        const panel = document.getElementById(
          (tip.getAttribute('aria-controls') ?? tip.getAttribute('aria-describedby'))!
        )!
        tips.add([tip.getAttribute('aria-label'), ...words(panel)].join(' | '))
      }
    }
    expect([...tips]).toMatchInlineSnapshot(`
      [
        "About the figure a month | The twelve months ahead, divided by twelve: what you pay for the car, the interest on what you owe, the value it loses, and what your money in it would earn in a term deposit. Repaying a loan isn't counted, because it buys a car you own.",
        "About the two ways to read the year | Repaying a loan leaves your account but buys a car you own, so it isn't a cost. The value the car loses is a cost, and no payment shows it.",
        "About uses for 100 km | From tonivitali.com, a worked example. No average for Croatia was found. Cars in Germany average 7.4 litres, petrol and diesel together. As of 1 Mar 2024, checked 22 Dec 2026. | tonivitali.com",
        "About price of a litre | From nafta.hr, the regulated prices. As of 15 Dec 2026, checked 22 Dec 2026. | nafta.hr",
        "About uses for 100 km | Worked out from ADAC's consumption tests. 16.5 to 17.4 for compact cars and 19.2 across 30 newer models, charging losses included. As of 5 Nov 2026, checked 22 Dec 2026. | adac.de",
        "About price of a kWh | From euenergyprices.eu, quoting Eurostat for the first half of 2026. Charging at home, taxes included. Public chargers cost two to four times as much. As of 1 Jan 2026, checked 22 Dec 2026. | euenergyprices.eu",
        "About the value lost | Worked out from US Bureau of Labor Statistics, cars sold from 1996 to 2022. Within 1.4 points of the published curve in each of the first ten years. No curve for Croatia was found. As of 31 Mar 2022, checked 22 Dec 2026. | bls.gov",
        "About term deposits | From informator.hr, the central bank's averages for October 2026. New household term deposits of up to a year. As of 1 Oct 2026, checked 22 Dec 2026. | informator.hr",
        "About the price | From nafta.hr, the regulated prices. As of 15 Dec 2026, checked 22 Dec 2026. | nafta.hr",
        "About the use | From tonivitali.com, a worked example. No average for Croatia was found. Cars in Germany average 7.4 litres, petrol and diesel together. As of 1 Mar 2024, checked 22 Dec 2026. | tonivitali.com",
        "About insurance | From top7.hr, quoting the Croatian Insurance Bureau for 2024. Compulsory insurance only. As of 1 Jan 2024, checked 11 Dec 2026. | top7.hr",
        "About inspection and papers | From Official Gazette 105/2024 and 155/2022, fees at inspection stations. Before VAT, which is added. Collecting is charged once for each charge collected, but not for the vehicle tax. As of 17 Sep 2024, checked 22 Dec 2026. | narodne-novine.nn.hr",
        "About road fee | From Official Gazette 155/2025, the yearly fee for public roads. Follows inflation from 1 March 2027. As of 1 Jan 2026, checked 22 Dec 2026. | narodne-novine.nn.hr",
        "About environment charge | From Official Gazette 114/2014, 147/2014 and 2/2021, the environment fund's charge. In kuna, at the fixed 7.5345 for a euro. Without a CO2 figure the engine, the fuel and the emission class decide, as the regulation says; the class is taken from the year of first registration. As of 16 Jan 2021, checked 22 Dec 2026. | narodne-novine.nn.hr",
        "About vehicle tax | From Tax Administration, the yearly tax on road vehicles. By engine power and age. Nothing from ten years on. As of 1 Jan 2017, checked 22 Dec 2026. | porezna-uprava.gov.hr",
        "About service | Worked out from tonivitali.com, a worked example. €600 a year at 15,000 km. As of 1 Mar 2024, checked 22 Dec 2026. | tonivitali.com",
        "About tyres | Worked out from shop prices on jeftinije.hr. Two sets of about €300 over 60,000 km. As of 1 Dec 2026, checked 22 Dec 2026. | jeftinije.hr",
        "About the price | From euenergyprices.eu, quoting Eurostat for the first half of 2026. Charging at home, taxes included. Public chargers cost two to four times as much. As of 1 Jan 2026, checked 22 Dec 2026. | euenergyprices.eu",
        "About the use | Worked out from ADAC's consumption tests. 16.5 to 17.4 for compact cars and 19.2 across 30 newer models, charging losses included. As of 5 Nov 2026, checked 22 Dec 2026. | adac.de",
        "About the comparison | Both sides are counted alike over the years chosen, in today's money: what you pay, the value lost, and what the money in the car would earn in a term deposit. A used car bought from a person has a fee, which is in here too.",
        "About a pass a month | From zet.hr, the ticket prices. 461.88 when paid for a year. As of 10 Sep 2026, checked 22 Dec 2026. | zet.hr",
        "About a kilometre | From total-croatia-news.com, quoting prices people sent to Numbeo. Zagreb. As of 30 Jul 2026, checked 22 Dec 2026. | total-croatia-news.com",
        "About each ride starts at | From total-croatia-news.com, quoting prices people sent to Numbeo. Zagreb. As of 30 Jul 2026, checked 22 Dec 2026. | total-croatia-news.com",
        "About a day | A round figure: no published one was found. Checked 22 Dec 2026.",
        "About when owning costs less | The distance a month from which the car is the cheaper way. As it grows, the taxis and rented days of your mix grow with it, and the passes stay.",
        "About a pass a month | From promet-split.hr, the price list. Inside the city. 45 to 100 beyond it. As of 1 Jun 2026, checked 22 Dec 2026. | promet-split.hr",
        "About a pass a month | From autotrolej.hr, the ticket prices. Zone 1. The page has no date. Checked 22 Dec 2026. | autotrolej.hr",
        "About fee for buying it used | From Tax Administration, the fee on a used car bought in Croatia. Euros a kW, by this year less the year it was made. None is due on a car a dealer sells with VAT in its price. The page says nothing of electric cars, and has no date. Checked 22 Dec 2026. | porezna-uprava.gov.hr",
        "About net pay a month | From the Croatian Bureau of Statistics, for June 2026. The median net pay: half of the people employed get less, half more. The average is 1,555. As of 1 Jun 2026, checked 22 Dec 2026. | podaci.dzs.hr",
        "About yearly rate | From informator.hr, the central bank's averages for October 2026. Household loans without a set purpose, not car loans. As of 1 Oct 2026, checked 22 Dec 2026. | informator.hr",
        "About where the rules land | The dearest car whose loan and running costs stay within that share, with a fifth paid at once and the rest over 4 years at 5.37%. 20/4/10 is an American rule and goes by pay before tax. Here it goes by net pay, so it allows less.",
        "About you would keep | What you keep now, plus what your entries hold for this car, less what would leave your account for the other.",
      ]
    `)
  }, 30_000)
  it('what else it says of a car', async () => {
    expect(await more(COSTS)).toMatchInlineSnapshot(`
      {
        "Advanced": [
          "Name",
          "Your car",
          "Uses for 100 km",
          "About uses for 100 km",
          "6.5 l",
          "Price of a litre",
          "About price of a litre",
          "Engine size",
          "1,500 cc",
          "Engine power",
          "77 kW",
          "CO2 a kilometre",
          "Not typed",
        ],
        "Advanced, electric": [
          "30 cents",
          "30 cents a kilometre",
          "€3,576 a year",
          "One kilometre costs 30 cents: Insurance 12 cents, Service and repairs 4 cents, Charging 3 cents, Registration 1 cent, Tyres 1 cent, Loan interest 1 cent, Value lost 7 cents, Money tied up 1 cent",
          "Charging",
          "Typical, 18 kWh at €0.18 on 1 Jan",
          "3 c a km",
          "By the fees, 100 kW",
          "Name",
          "Your car",
          "Uses for 100 km",
          "About uses for 100 km",
          "18 kWh",
          "Price of a kWh",
          "About price of a kWh",
          "Engine power",
          "100 kW",
        ],
        "Advanced, typed": [
          "61 cents",
          "61 cents a kilometre",
          "€7,327 a year",
          "One kilometre costs 61 cents: Fuel 11 cents, Service and repairs 4 cents, Parking 4 cents, Registration 2 cents, Insurance 1 cent, Tyres 1 cent, Tolls 1 cent, Value lost 37 cents",
          "1 dash, 2 cents",
          "€4,500 never shows on the account",
          "7.1 l at €1.499",
          "11 c a km",
          "Your figure, €39.50 a month",
          "By the fees, 1,600 cc, 81 kW",
          "Typical, compulsory only",
          "Your figure, €60 a year",
          "€9,500 to €5,000 in a year",
          "37 c a km",
          "Not counted",
          "6 typed",
        ],
        "Advanced, typed and open": [
          "61 cents",
          "61 cents a kilometre",
          "€7,327 a year",
          "One kilometre costs 61 cents: Fuel 11 cents, Service and repairs 4 cents, Parking 4 cents, Registration 2 cents, Insurance 1 cent, Tyres 1 cent, Tolls 1 cent, Value lost 37 cents",
          "1 dash, 2 cents",
          "€4,500 never shows on the account",
          "7.1 l at €1.499",
          "11 c a km",
          "Your figure, €39.50 a month",
          "By the fees, 1,600 cc, 81 kW",
          "Typical, compulsory only",
          "Your figure, €60 a year",
          "€9,500 to €5,000 in a year",
          "37 c a km",
          "Not counted",
          "Name",
          "Your car",
          "Uses for 100 km",
          "About uses for 100 km",
          "6.5 l",
          "Price of a litre",
          "About price of a litre",
          "Engine size",
          "1,500 cc",
          "Engine power",
          "77 kW",
          "CO2 a kilometre",
          "Not typed",
        ],
        "Totals only": [
          "25 cents",
          "Your car",
          "Totals only: nothing here is saved",
          "So far, with typical costs",
          "25 cents a kilometre",
          "€3,037 a year",
          "One kilometre costs 25 cents: Fuel 10 cents, Service and repairs 4 cents, Registration 2 cents, Insurance 1 cent, Tyres 1 cent, Value lost 6 cents, Money tied up 1 cent",
          "€844 never shows on the account",
          "Typical, compulsory only",
          "Typical, €8,000 to €7,280 in a year",
          "6 c a km",
          "1.55% on €8,000",
        ],
        "View only": [
          "View only: nothing here is saved",
        ],
        "a car of twenty kilometres a day": [
          "16 cents",
          "16 cents a kilometre",
          "€32,940 a year",
          "One kilometre costs 16 cents: Fuel 10 cents, Service and repairs 4 cents, Tyres 1 cent, Insurance 1 cent",
          "Typical for 200,000 km a year",
          "Typical for 200,000 km a year",
        ],
        "a car that hardly drives": [
          "€3.10 a kilometre",
          "€2,792 a year",
          "One kilometre costs €3.10: Insurance €1.60, Registration €0.24, Fuel €0.10, Loan interest €0.04, Service and repairs €0.04, Tyres €0.01, Value lost €0.95, Money tied up €0.12",
          "1 dash, €0.10",
          "€1.60 a km",
          "€0.24 a km",
          "€0.10 a km",
          "€0.04 a km",
          "Typical for 900 km a year",
          "€0.04 a km",
          "Typical for 900 km a year",
          "€0.01 a km",
          "€0.95 a km",
          "€0.12 a km",
        ],
        "a car with its own deposit, open": [
          "61 cents",
          "61 cents a kilometre",
          "€7,326 a year",
          "One kilometre costs 61 cents: Fuel 11 cents, Service and repairs 4 cents, Parking 4 cents, Registration 2 cents, Insurance 1 cent, Tyres 1 cent, Tolls 1 cent, Value lost 37 cents",
          "1 dash, 2 cents",
          "€4,500 never shows on the account",
          "7.1 l at €1.499",
          "11 c a km",
          "Your figure, €39.50 a month",
          "Typical, compulsory only",
          "Your figure, €60 a year",
          "€9,500 to €5,000 in a year",
          "37 c a km",
          "Not counted",
          "A term deposit pays",
          "1.55% a year",
          "Typical in Croatia: 1.55% a year",
          "About term deposits",
          "3 typed",
        ],
        "a car with its own figures": [
          "61 cents",
          "61 cents a kilometre",
          "€7,326 a year",
          "One kilometre costs 61 cents: Fuel 11 cents, Service and repairs 4 cents, Parking 4 cents, Registration 2 cents, Insurance 1 cent, Tyres 1 cent, Tolls 1 cent, Value lost 37 cents",
          "1 dash, 2 cents",
          "€4,500 never shows on the account",
          "7.1 l at €1.499",
          "11 c a km",
          "Your figure, €39.50 a month",
          "Typical, compulsory only",
          "Your figure, €60 a year",
          "€9,500 to €5,000 in a year",
          "37 c a km",
          "It will be worth",
          "In",
          "5 years",
          "Typical at this age: 9% a year",
          "About the value lost",
          "Use the typical figure",
          "Not counted",
          "3 typed",
        ],
        "a car with its own insurance, open": [
          "60 cents",
          "60 cents a kilometre",
          "€7,163 a year",
          "One kilometre costs 60 cents: Fuel 11 cents, Service and repairs 4 cents, Parking 4 cents, Registration 2 cents, Tyres 1 cent, Value lost 38 cents",
          "€4,500 never shows on the account",
          "7.1 l at €1.499",
          "11 c a km",
          "Your figure, €39.50 a month",
          "Your figure, €0.30 a year",
          "under €1",
          "Your figure, a year",
          ", Insurance",
          ", Insurance",
          "each month",
          "each year",
          "Typical in Croatia: €163 a year, compulsory only",
          "About insurance",
          "Use the typical figure",
          "Your figure, €60 a year",
          "€9,500 to €5,000 in a year",
          "38 c a km",
          "Not counted",
          "Saved",
          "3 typed",
        ],
        "a car with its own parking, open": [
          "61 cents",
          "61 cents a kilometre",
          "€7,326 a year",
          "One kilometre costs 61 cents: Fuel 11 cents, Service and repairs 4 cents, Parking 4 cents, Registration 2 cents, Insurance 1 cent, Tyres 1 cent, Tolls 1 cent, Value lost 37 cents",
          "1 dash, 2 cents",
          "€4,500 never shows on the account",
          "7.1 l at €1.499",
          "11 c a km",
          "Your figure, €39.50 a month",
          "Your figure, a month",
          ", Parking",
          ", Parking",
          "each month",
          "each year",
          "Leave it out",
          "Typical, compulsory only",
          "Your figure, €60 a year",
          "€9,500 to €5,000 in a year",
          "37 c a km",
          "Not counted",
          "3 typed",
        ],
        "a car with its own use": [
          "38 cents",
          "38 cents a kilometre",
          "€4,587 a year",
          "One kilometre costs 38 cents: Insurance 12 cents, Fuel 11 cents, Service and repairs 4 cents, Registration 2 cents, Tyres 1 cent, Value lost 7 cents, Money tied up 1 cent",
          "7.1 l at €1.56 on 15 Dec",
          "11 c a km",
          "2 typed",
        ],
        "a car without a loan": [
          "€4,473 a year",
          "€1,002 never shows on the account",
          "1.55% on €9,500",
        ],
        "a car worth nothing, its worth of long ago": [
          "29 cents",
          "29 cents a kilometre",
          "€3,470 a year",
          "One kilometre costs 29 cents: Insurance 12 cents, Fuel 10 cents, Service and repairs 4 cents, Registration 2 cents, Tyres 1 cent",
        ],
        "a car, energy open": [
          "Your figure, a month",
          ", Fuel",
          ", Fuel",
          "each month",
          "each year",
          "Typical price €1.56 a litre",
          "About the price",
          "Typical use 6.5 litres for 100 km",
          "About the use",
        ],
        "a car, insurance open": [
          "Your figure, a month",
          ", Insurance",
          ", Insurance",
          "each month",
          "each year",
          "Typical in Croatia: €163 a year, compulsory only",
          "About insurance",
          "Use the typical figure",
        ],
        "a car, parking open": [
          "Your figure, a month",
          ", Parking",
          "Not typed",
          ", Parking",
          "each month",
          "each year",
        ],
        "a car, registration open": [
          "Your figure, a year",
          ", Registration",
          ", Registration",
          "each month",
          "each year",
          "Registration in Croatia, a year",
          "Inspection and papers",
          "About inspection and papers",
          "Road fee",
          "About road fee",
          "Environment charge",
          "About environment charge",
          "Vehicle tax",
          "About vehicle tax",
        ],
        "a car, service open": [
          "Your figure, a year",
          ", Service and repairs",
          ", Service and repairs",
          "each month",
          "each year",
          "Typical in Croatia: 4 cents a km",
          "About service",
        ],
        "a car, tied open": [
          "A term deposit pays",
          "1.55% a year",
          "Typical in Croatia: 1.55% a year",
          "About term deposits",
        ],
        "a car, tolls open": [
          "Your figure, a month",
          ", Tolls",
          "Not typed",
          ", Tolls",
          "each month",
          "each year",
        ],
        "a car, tyres open": [
          "Your figure, a year",
          ", Tyres",
          ", Tyres",
          "each month",
          "each year",
          "Typical in Croatia: 1 cent a km",
          "About tyres",
        ],
        "a car, value open": [
          "It will be worth",
          "In",
          "5 years",
          "Typical at this age: 9% a year",
          "About the value lost",
        ],
        "a currency without a rate": [
          "FCFA 204",
          "FCFA 0.20",
          "FCFA 204",
          "FCFA 0.20 a kilometre",
          "FCFA 2,444 a year",
          "One kilometre costs FCFA 0.20: Insurance FCFA 0.12, Value lost FCFA 0.07, Money tied up FCFA 0.01",
          "FCFA 0.12",
          "FCFA 0.07",
          "1 dash, FCFA 0.01",
          "FCFA 3,812",
          "FCFA 2,444",
          "FCFA 2,334 pays off the loan and stays yours",
          "FCFA 966 never shows on the account",
          "FCFA 123",
          "Your figure, FCFA 120 a month",
          "FCFA 120",
          "FCFA 0.12 a km",
          "4.9% on FCFA 2,334",
          "FCFA 3",
          "under FCFA 0.01 a km",
          "Your figure, a month",
          ", Fuel",
          "Not typed",
          ", Fuel",
          "each month",
          "each year",
          "Typical price FCFA 2 a litre",
          "About the price",
          "Typical use 6.5 litres for 100 km",
          "About the use",
          "FCFA 81",
          "Typical, FCFA 9,500 to FCFA 8,645 in a year",
          "FCFA 71",
          "FCFA 0.07 a km",
          "1.55% on FCFA 7,166",
          "FCFA 10",
          "FCFA 0.01 a km",
          "FCFA 9,500",
          "like FCFA 4,000",
        ],
        "a new car, one cost of its own": [
          "24 cents",
          "Your car",
          "Saved",
          "So far",
          "24 cents a kilometre",
          "€2,904 a year",
          "One kilometre costs 24 cents: Fuel 10 cents, Service and repairs 4 cents, Registration 2 cents, Tyres 1 cent, Value lost 6 cents, Money tied up 1 cent",
          "€844 never shows on the account",
          "Your figure, €30 a year",
          "Your figure, a year",
          ", Insurance",
          ", Insurance",
          "each month",
          "each year",
          "Typical in Croatia: €163 a year, compulsory only",
          "About insurance",
          "Use the typical figure",
          "Typical, €8,000 to €7,280 in a year",
          "6 c a km",
          "1.55% on €8,000",
        ],
        "a worth of long ago": [
          "From 10 Jan 2026",
        ],
        "an electric car, its charging open": [
          "30 cents",
          "30 cents a kilometre",
          "€3,576 a year",
          "One kilometre costs 30 cents: Insurance 12 cents, Service and repairs 4 cents, Charging 3 cents, Registration 1 cent, Tyres 1 cent, Loan interest 1 cent, Value lost 7 cents, Money tied up 1 cent",
          "Charging",
          "Typical, 18 kWh at €0.18 on 1 Jan",
          "3 c a km",
          "Your figure, a month",
          ", Charging",
          ", Charging",
          "each month",
          "each year",
          "Typical price €0.18 a kWh",
          "About the price",
          "Typical use 18 kWh for 100 km",
          "About the use",
          "By the fees, 100 kW",
        ],
        "no car yet": [
          "25 cents",
          "Your car",
          "So far, with typical costs",
          "25 cents a kilometre",
          "€3,037 a year",
          "One kilometre costs 25 cents: Fuel 10 cents, Service and repairs 4 cents, Registration 2 cents, Insurance 1 cent, Tyres 1 cent, Value lost 6 cents, Money tied up 1 cent",
          "€844 never shows on the account",
          "Typical, compulsory only",
          "Typical, €8,000 to €7,280 in a year",
          "6 c a km",
          "1.55% on €8,000",
        ],
        "not loaded": [
          "This page didn't load",
          "This didn't load. Try again in a moment.",
          "Try again",
          "Open the Dashboard",
          "Details",
        ],
        "not saved": [
          "€4,422 a year",
          "€913 never shows on the account",
          "Typical, €9,000 to €8,190 in a year",
          "1.55% on €6,666",
          "Something went wrong on our side. Try again in a moment.",
          "Try again",
        ],
        "not saved, for a reason nobody foresaw": [
          "€4,422 a year",
          "€913 never shows on the account",
          "Typical, €9,000 to €8,190 in a year",
          "1.55% on €6,666",
          "Couldn't save your car.",
          "Try again",
        ],
        "pounds": [
          "35 pence",
          "35 pence a kilometre",
          "£4,180 a year",
          "One kilometre costs 35 pence: Insurance 12 pence, Fuel 9 pence, Service and repairs 3 pence, Registration 2 pence, Tyres 1 penny, Value lost 7 pence, Money tied up 1 penny",
          "1 dash, 1 penny",
          "£2,334 pays off the loan and stays yours",
          "£966 never shows on the account",
          "Your figure, £120 a month",
          "12 p a km",
          "Typical, 6.5 l at £1.33 on 15 Dec",
          "9 p a km",
          "3 p a km",
          "2 p a km",
          "1 p a km",
          "4.9% on £2,333.63",
          "under 1 p a km",
          "Typical, £9,500 to £8,645 in a year",
          "7 p a km",
          "1.55% on £7,166",
          "1 p a km",
          "like £4,000",
        ],
        "saved": [
          "€4,422 a year",
          "€913 never shows on the account",
          "Typical, €9,000 to €8,190 in a year",
          "1.55% on €6,666",
          "Saved",
        ],
        "saving": [
          "€4,422 a year",
          "€913 never shows on the account",
          "Typical, €9,000 to €8,190 in a year",
          "1.55% on €6,666",
          "Saving",
        ],
        "what does not fit": [
          "Saved",
          "Enter what the car would sell for today, like 9500, or 0.",
          "Enter the kilometres a year, from 100 to 500000, like 12000.",
          "Enter the yearly rate from 0 to 50 percent, like 5.4.",
        ],
        "yen": [
          "¥27.5 a kilometre",
          "¥329,915 a year",
          "One kilometre costs ¥27.5: Fuel ¥16.4, Service and repairs ¥6.4, Registration ¥2.9, Tyres ¥1.6, Insurance ¥0.1, Value lost ¥0.1",
          "1 dash, ¥0.5",
          "¥2,334 pays off the loan and stays yours",
          "¥966 never shows on the account",
          "Typical, 6.5 l at ¥252 on 15 Dec",
          "¥16.4 a km",
          "¥6.4 a km",
          "¥2.9 a km",
          "¥1.6 a km",
          "Your figure, ¥120 a month",
          "¥0.1 a km",
          "4.9% on ¥2,334",
          "under ¥0.1 a km",
          "Typical, ¥9,500 to ¥8,645 in a year",
          "¥0.1 a km",
          "1.55% on ¥7,166",
          "under ¥0.1 a km",
          "like ¥4,000",
        ],
      }
    `)
  }, 30_000)
  it('what a typed figure reads as in its field', async () => {
    const typed = async (name: string) => {
      strike()
      await play(COSTS, name)
      return [...document.querySelectorAll('input')].map(({ value }) => value).filter(Boolean)
    }
    expect(await typed('Advanced, typed and open')).toMatchInlineSnapshot(`
      [
        "€9,500",
        "38",
        "12,000 km",
        "22",
        "€2,333.63",
        "4.9%",
        "7",
        "CAR-A",
        "7.1 l",
        "€1.499",
        "1,600 cc",
        "81 kW",
        "125 g",
      ]
    `)
    expect(await typed('a car with its own figures')).toMatchInlineSnapshot(`
      [
        "€5,000",
        "1 year",
        "€9,500",
        "38",
        "12,000 km",
        "22",
        "€2,333.63",
        "4.9%",
        "7",
      ]
    `)
    expect(await typed('a car with its own deposit, open')).toMatchInlineSnapshot(`
      [
        "0% a year",
        "€9,500",
        "38",
        "12,000 km",
        "22",
        "€2,333.63",
        "4.9%",
        "7",
      ]
    `)
  })

  it('a row without a name', () => {
    expect(rowName({ id: 'energy-1', name: '' } as unknown as FoundRow)).toBe('Entries')
  })

  it.each([
    ['energy', 'Petrol stations'],
    ['insurance', 'Car insurers'],
    ['registration', 'Registration'],
    ['service', 'Car services'],
    ['tyres', 'Tyre shops'],
    ['parking', 'Parking'],
    ['tolls', 'Tolls'],
    ['transit', 'Other transport'],
    ['gas', 'Gas'],
    ['garage', 'Garages'],
    ['station', 'Ina'],
    ['installment', 'Installments'],
    ['price', 'Large payments'],
  ])('several payees of %s', (id, name) => {
    expect(rowName({ id, name: '' } as unknown as FoundRow)).toBe(name)
  })

  it.each([
    ['gas', 'For the car or the home?'],
    ['garage', 'Parking or repairs?'],
    ['station', 'A petrol station, or a person?'],
    ['installment', 'Already in the loan?'],
    ['lease', 'Loan or leasing?'],
    ['price', 'The car itself, or a repair?'],
    ['transit', null],
  ])('what %s leaves open', (doubt, question) => {
    expect(rowQuestion({ doubt } as unknown as FoundRow, false)).toBe(question)
    expect(rowQuestion({ doubt } as unknown as FoundRow, true)).toBeNull()
  })

  it('what a part is read from, by its months and bills', () => {
    const rowOf = (from: string, id: string | number) =>
      ({ from, id, frequency: 'yearly' }) as unknown as FoundRow
    const bills = [4, 5].map((bill) => rowOf('bill', bill))
    const line = (rows: FoundRow[], months: number) =>
      foundLine(
        'energy',
        rows,
        rows.map(({ from, id }) => ({ from, id, part: 'energy' })) as CarPlan['picks'],
        months
      )
    const entry = rowOf('seen', 'energy')
    expect(
      [1, 2, 12].flatMap((months) => [
        line([entry], months),
        line([entry, bills[0]], months),
        line([entry, ...bills], months),
      ])
    ).toEqual([
      'Your entries, 1 month',
      'Your entries, 1 month, and a bill',
      'Your entries, 1 month, and bills',
      'Your entries, 2 months',
      'Your entries, 2 months, and a bill',
      'Your entries, 2 months, and bills',
      'Your entries, 12 months',
      'Your entries, 12 months, and a bill',
      'Your entries, 12 months, and bills',
    ])
    expect([line([bills[0]], 1), line(bills, 1)]).toEqual(['Your bill, yearly', '2 of your bills'])
  })

  it('what it says of the entries', async () => {
    expect(await more([COSTS[1], ...FOUND])).toMatchInlineSnapshot(`
      {
        "a distance the charging does not agree with": [
          "8 cents",
          "CAR-A",
          "Edit",
          "8 cents a kilometre",
          "€7,201 a year",
          "One kilometre costs 8 cents: Service and repairs 4 cents, Charging 1 cent, Tyres 1 cent, Insurance 1 cent, Value lost 1 cent",
          "€2,380 pays off the loan and stays yours",
          "€808 never shows on the account",
          "Typical for 90,000 km a year",
          "Charging",
          "Your entries, 12 months",
          "Typical for 90,000 km a year",
          "Your bill, yearly",
          "By the fees, 100 kW",
          "under 1 c a km",
          "Loan interest",
          "Car loan, €2,334 left",
          "under 1 c a km",
          "1.55% on €5,666",
          "under 1 c a km",
          "From your entries",
          "3 ticked, 12 months",
          "and the Car loan",
          "CAR-A",
          "Your charging buys about 37,000 km.",
          "Use it",
          "Car loan, €2,334",
          "1 typed",
        ],
        "a distance the fuel does not agree with": [
          "14 cents",
          "CAR-A",
          "Edit",
          "14 cents a kilometre",
          "€4,274 a year",
          "One kilometre costs 14 cents: Fuel 4 cents, Service and repairs 4 cents, Insurance 1 cent, Tyres 1 cent, Registration 1 cent, Value lost 3 cents",
          "Value",
          "€2,380 pays off the loan and stays yours",
          "€808 never shows on the account",
          "Your entries, 12 months",
          "Typical for 30,000 km a year",
          "Your bill, yearly",
          "Typical for 30,000 km a year",
          "Loan interest",
          "Car loan, €2,334 left",
          "under 1 c a km",
          "3 c a km",
          "1.55% on €5,666",
          "under 1 c a km",
          "From your entries",
          "3 ticked, 12 months",
          "and the Car loan",
          "CAR-A",
          "Your fuel buys about 11,800 km.",
          "Use it",
          "Car loan, €2,334",
          "1 typed",
        ],
        "a loan alone": [
          "Car loan looks like this car’s loan.",
          "Check it",
          "Car loan, €2,334",
        ],
        "a loan that counts alone": [
          "26 cents",
          "CAR-A",
          "Edit",
          "26 cents a kilometre",
          "€3,071 a year",
          "One kilometre costs 26 cents: Fuel 10 cents, Service and repairs 4 cents, Registration 2 cents, Insurance 1 cent, Tyres 1 cent, Loan interest 1 cent, Value lost 6 cents, Money tied up 1 cent",
          "€2,380 pays off the loan and stays yours",
          "€808 never shows on the account",
          "Loan interest",
          "Car loan, €2,334 left",
          "1.55% on €5,666",
          "From your entries",
          "1 ticked, 12 months, 1 new",
          "Car loan",
          "CAR-A",
          "Car loan, €2,334",
          "1 typed",
        ],
        "an entry of next to nothing": [
          "From your entries",
          "Nothing ticked",
        ],
        "entries and a bill of one part": [
          "38 cents",
          "CAR-A",
          "Edit",
          "38 cents a kilometre",
          "€4,554 a year",
          "One kilometre costs 38 cents: Insurance 14 cents, Fuel 10 cents, Service and repairs 4 cents, Registration 2 cents, Tyres 1 cent, Value lost 6 cents, Money tied up 1 cent",
          "Service",
          "Your entries, 12 months, and a bill",
          "14 c a km",
          "From your entries",
          "2 ticked, 12 months, 1 new",
          "CAR-A",
          "Car loan, €2,334",
          "1 typed",
        ],
        "entries and bills of one part, and bills alone of another": [
          "46 cents",
          "CAR-A",
          "Edit",
          "46 cents a kilometre",
          "€5,514 a year",
          "One kilometre costs 46 cents: Insurance 18 cents, Fuel 10 cents, Service and repairs 8 cents, Registration 2 cents, Tyres 1 cent, Value lost 6 cents, Money tied up 1 cent",
          "Service",
          "Your entries, 12 months, and bills",
          "18 c a km",
          "2 of your bills",
          "8 c a km",
          "From your entries",
          "5 ticked, 12 months, 1 new",
          "CAR-A",
          "Car loan, €2,334",
          "1 typed",
        ],
        "entries and no loan": [
          "2 things in your entries look like this car’s, .",
          "€140 a month",
          "Check them",
        ],
        "entries of a cost they typed": [
          "18 cents",
          "CAR-A",
          "Edit",
          "18 cents a kilometre",
          "€2,181 a year",
          "One kilometre costs 18 cents: Service and repairs 4 cents, Fuel 3 cents, Registration 2 cents, Insurance 1 cent, Tyres 1 cent, Value lost 6 cents, Money tied up 1 cent",
          "Service",
          "Your figure, €30 a month",
          "3 c a km",
          "A loan looks like this car’s loan.",
          "Check it",
          "CAR-A",
          "1 typed",
        ],
        "entries that could not be read": [
          "37 cents",
          "CAR-A",
          "Edit",
          "37 cents a kilometre",
          "€4,475 a year",
          "One kilometre costs 37 cents: Insurance 12 cents, Fuel 10 cents, Service and repairs 4 cents, Registration 2 cents, Tyres 1 cent, Value lost 7 cents, Money tied up 1 cent",
          "Service",
          "€2,334 pays off the loan and stays yours",
          "€966 never shows on the account",
          "Your figure, €120 a month",
          "12 c a km",
          "Loan interest",
          "4.9% on €2,333.63",
          "under 1 c a km",
          "Typical, €9,500 to €8,645 in a year",
          "7 c a km",
          "1.55% on €7,166",
          "Something went wrong on our side. Try again in a moment.",
          "Try again",
          "CAR-A",
          "Amount",
          "like €4,000",
          "Yearly rate",
          "like 5.4%",
          "Payments left",
          "like 36",
          "1 typed",
        ],
        "entries that could not be read, for a reason nobody foresaw": [
          "37 cents",
          "CAR-A",
          "Edit",
          "37 cents a kilometre",
          "€4,475 a year",
          "One kilometre costs 37 cents: Insurance 12 cents, Fuel 10 cents, Service and repairs 4 cents, Registration 2 cents, Tyres 1 cent, Value lost 7 cents, Money tied up 1 cent",
          "Service",
          "€2,334 pays off the loan and stays yours",
          "€966 never shows on the account",
          "Your figure, €120 a month",
          "12 c a km",
          "Loan interest",
          "4.9% on €2,333.63",
          "under 1 c a km",
          "Typical, €9,500 to €8,645 in a year",
          "7 c a km",
          "1.55% on €7,166",
          "Couldn't read your entries.",
          "Try again",
          "CAR-A",
          "Amount",
          "like €4,000",
          "Yearly rate",
          "like 5.4%",
          "Payments left",
          "like 36",
          "1 typed",
        ],
        "entries that look like the car’s": [
          "CAR-A",
          "Edit",
          "3 things in your entries look like this car’s,  and a loan.",
          "€140 a month",
          "Check them",
          "CAR-A",
          "Car loan, €2,334",
          "1 typed",
        ],
        "nothing that counts": [
          "CAR-A",
          "Edit",
          "From your entries",
          "Nothing ticked",
          "CAR-A",
          "1 typed",
        ],
        "one entry": [
          "One thing in your entries looks like this car’s, .",
          "€100 a month",
          "Check it",
        ],
        "one entry, beside the page": [
          "One thing in your entries looks like this car’s, .",
          "€100 a month",
          "Check it",
        ],
        "the part of a bill, open": [
          "27 cents",
          "CAR-A",
          "Edit",
          "27 cents a kilometre",
          "€3,251 a year",
          "One kilometre costs 27 cents: Fuel 10 cents, Service and repairs 4 cents, Insurance 3 cents, Registration 2 cents, Tyres 1 cent, Value lost 6 cents, Money tied up 1 cent",
          "€2,380 pays off the loan and stays yours",
          "€808 never shows on the account",
          "Your entries, 12 months",
          "Your figure, €30 a month",
          "3 c a km",
          "Your figure, a month",
          ", Insurance",
          ", Insurance",
          "each month",
          "each year",
          "Typical in Croatia: €163 a year, compulsory only",
          "About insurance",
          "Use your bill",
          "Choose what counts",
          "Loan interest",
          "Car loan, €2,334 left",
          "under 1 c a km",
          "1.55% on €5,666",
          "From your entries",
          "3 ticked, 12 months",
          "and the Car loan",
          "CAR-A",
          "Car loan, €2,334",
          "1 typed",
        ],
        "the part of entries, open": [
          "21 cents",
          "CAR-A",
          "Edit",
          "21 cents a kilometre",
          "€2,531 a year",
          "One kilometre costs 21 cents: Insurance 4 cents, Service and repairs 4 cents, Fuel 3 cents, Registration 2 cents, Tyres 1 cent, Value lost 6 cents, Money tied up 1 cent",
          "€2,380 pays off the loan and stays yours",
          "€808 never shows on the account",
          "Your bill, yearly",
          "Your figure, €30 a month",
          "3 c a km",
          "Your figure, a month",
          ", Fuel",
          ", Fuel",
          "each month",
          "each year",
          "Typical price €1.56 a litre",
          "About the price",
          "Typical use 6.5 litres for 100 km",
          "About the use",
          "Use your entries",
          "Choose what counts",
          "Loan interest",
          "Car loan, €2,334 left",
          "under 1 c a km",
          "1.55% on €5,666",
          "From your entries",
          "3 ticked, 12 months",
          "and the Car loan",
          "CAR-A",
          "Car loan, €2,334",
          "1 typed",
        ],
        "what counts": [
          "28 cents",
          "CAR-A",
          "Edit",
          "28 cents a kilometre",
          "€3,371 a year",
          "One kilometre costs 28 cents: Fuel 10 cents, Insurance 4 cents, Service and repairs 4 cents, Registration 2 cents, Tyres 1 cent, Value lost 6 cents, Money tied up 1 cent",
          "Service",
          "€2,380 pays off the loan and stays yours",
          "€808 never shows on the account",
          "Your entries, 12 months",
          "Your bill, yearly",
          "Loan interest",
          "Car loan, €2,334 left",
          "under 1 c a km",
          "1.55% on €5,666",
          "From your entries",
          "3 ticked, 12 months",
          "and the Car loan",
          "CAR-A",
          "Car loan, €2,334",
          "1 typed",
        ],
        "what counts, of one month, and something new": [
          "CAR-A",
          "Edit",
          "€3,021 a year",
          "Your entries, 1 month",
          "From your entries",
          "1 ticked, 1 month, 2 new",
          "CAR-A",
          "Car loan, €2,334",
          "1 typed",
        ],
      }
    `)
  }, 30_000)
  it('the list', async () => {
    await play(SCENES, 'the list')
    expect(words(byId('car-found-sheet'))).toMatchInlineSnapshot(`
      [
        "What belongs to the car",
        "Close",
        "Dec 2025 to Nov 2026, a month",
        "Fuel",
        "Category, 1,204 entries",
        "€100",
        "Fuel",
        "What Fuel pays for",
        "Not the car’s",
        "Fuel",
        "Insurance",
        "Registration",
        "Service and repairs",
        "Tyres",
        "Parking",
        "Tolls",
        "Car insurance",
        "Bill, yearly",
        "€40",
        "Insurance",
        "What Car insurance pays for",
        "Not the car’s",
        "Fuel",
        "Insurance",
        "Registration",
        "Service and repairs",
        "Tyres",
        "Parking",
        "Tolls",
        "Car",
        "Rest of the category, 1 entry",
        "€20",
        "Service and repairs",
        "What Car pays for",
        "Not the car’s",
        "Fuel",
        "Insurance",
        "Registration",
        "Service and repairs",
        "Tyres",
        "Parking",
        "Tolls",
        "Tyre shops",
        "2 payees, 24 entries",
        "€20",
        "Tyres",
        "What Tyre shops pays for",
        "Not the car’s",
        "Fuel",
        "Insurance",
        "Registration",
        "Service and repairs",
        "Tyres",
        "Parking",
        "Tolls",
        "Car loan",
        "Loan, 7 payments left",
        "€350",
        "Loan",
        "PAYEE-F",
        "Parking or repairs?",
        "€5",
        "Not the car’s",
        "What PAYEE-F pays for",
        "Not the car’s",
        "Fuel",
        "Insurance",
        "Registration",
        "Service and repairs",
        "Tyres",
        "Parking",
        "Tolls",
        "PAYEE-E",
        "For the car or the home?",
        "€5",
        "Not the car’s",
        "What PAYEE-E pays for",
        "Not the car’s",
        "Fuel",
        "Insurance",
        "Registration",
        "Service and repairs",
        "Tyres",
        "Parking",
        "Tolls",
        "PAYEE-I",
        "Already in the loan?",
        "€5",
        "Not the car’s",
        "What PAYEE-I pays for",
        "Not the car’s",
        "Fuel",
        "Insurance",
        "Registration",
        "Service and repairs",
        "Tyres",
        "Parking",
        "Tolls",
        "PAYEE-J",
        "The car itself, or a repair?",
        "€5",
        "Not the car’s",
        "What PAYEE-J pays for",
        "Not the car’s",
        "Fuel",
        "Insurance",
        "Registration",
        "Service and repairs",
        "Tyres",
        "Parking",
        "Tolls",
        "PAYEE-G",
        "A petrol station, or a person?",
        "€5",
        "Not the car’s",
        "What PAYEE-G pays for",
        "Not the car’s",
        "Fuel",
        "Insurance",
        "Registration",
        "Service and repairs",
        "Tyres",
        "Parking",
        "Tolls",
        "PAYEE-H",
        "Payee, 12 entries",
        "€5",
        "Not the car’s",
        "What PAYEE-H pays for",
        "Not the car’s",
        "Fuel",
        "Insurance",
        "Registration",
        "Service and repairs",
        "Tyres",
        "Parking",
        "Tolls",
        "Use €180 a month and the loan",
        "Add another category or payee",
      ]
    `)
  })
  it('what else is in the list', async () => {
    expect(await more(LISTS)).toMatchInlineSnapshot(`
      {
        "the list, with a figure of their own and a loan alone": [
          "20 cents",
          "20 cents a kilometre",
          "€2,378 a year",
          "One kilometre costs 20 cents: Service and repairs 4 cents, Fuel 3 cents, Insurance 3 cents, Registration 2 cents, Tyres 1 cent, Value lost 6 cents, Money tied up 1 cent",
          "Your figure, €30 a month",
          "3 c a km",
          "Your figure, €30 a month",
          "3 c a km",
          "From your entries",
          "Nothing ticked, 3 new",
          "Your own figure is used",
          "Your own figure is used",
          "Use the loan",
        ],
        "the list, with another to add": [
          "Find a category, payee or bill",
          "Category, payee or bill",
          "LOAN-B",
          "Loan, 1 payment left",
          "PAYEE-A",
          "Payee, 1,204 entries",
          "Category, 1 entry",
          "PAYEE-B",
          "Payee, 1 entry",
          "PAYEE-C",
          "PAYEE-D",
        ],
        "the list, with bills of every kind": [
          "5 things in your entries look like this car’s, .",
          "€200 a month",
          "Bill, daily",
          "Bill, weekly",
          "Bill, biweekly",
          "Bill, monthly",
          "Bill, annual",
          "Use €200 a month",
        ],
        "the list, with figures of their own alone": [
          "18 cents",
          "18 cents a kilometre",
          "€2,181 a year",
          "One kilometre costs 18 cents: Service and repairs 4 cents, Fuel 3 cents, Registration 2 cents, Insurance 1 cent, Tyres 1 cent, Value lost 6 cents, Money tied up 1 cent",
          "Service",
          "Your figure, €30 a month",
          "3 c a km",
          "From your entries",
          "1 ticked, 12 months",
          "PAYEE-A",
          "Your own figure is used",
          "What PAYEE-A pays for",
          "Done",
        ],
        "the list, with no car in it": [
          "From your entries",
          "Nothing ticked",
          "No category, payee or bill of yours names a car.",
          "Find a category, payee or bill",
          "Category, payee or bill",
          "PAYEE-L",
          "None of these",
        ],
        "the list, with none by that name": [
          "Find a category, payee or bill",
          "Category, payee or bill",
          "Nothing by that name.",
        ],
        "the list, with nothing left to add": [
          "26 cents",
          "26 cents a kilometre",
          "€3,071 a year",
          "One kilometre costs 26 cents: Fuel 10 cents, Service and repairs 4 cents, Registration 2 cents, Insurance 1 cent, Tyres 1 cent, Loan interest 1 cent, Value lost 6 cents, Money tied up 1 cent",
          "€2,380 pays off the loan and stays yours",
          "€808 never shows on the account",
          "Loan interest",
          "Car loan, €2,334 left",
          "1.55% on €5,666",
          "From your entries",
          "1 ticked",
          "Find a category, payee or bill",
          "Category, payee or bill",
          "Nothing left to add.",
          "Use the loan",
        ],
        "the list, with nothing ticked": [
          "From your entries",
          "Nothing ticked",
          "None of these",
        ],
      }
    `)
  }, 30_000)
  it('What if', async () => {
    await play(SCENES, 'selling it, each line open')
    expect(sentences()).toMatchInlineSnapshot(`
      [
        "Car costs",
        "Search",
        "Activity",
        "Car costs",
        "Costs",
        "What if",
        "Afford",
        "Sell it, a month",
        "Over 5 years",
        "Instead of this car",
        "Sell it",
        "Cheaper car",
        "Electric",
        "Drive less",
        "less a month",
        "About the comparison",
        "less over",
        "Years compared",
        "1 year",
        "3 years",
        "5 years",
        "10 years",
        "Keep it, €287 a month paid and €69 lost. Sell it, €263 a month paid",
        "Keep it",
        "Sell it",
        "Paid",
        "Lost",
        "1 dash, €10 a month",
        "Sell it",
        "Monthly pass",
        "Less, monthly pass",
        "More, monthly pass",
        "Zagreb, €47.78 each",
        "What a pass costs:",
        "What a pass costs",
        "City",
        "Typical, Zagreb",
        "Zagreb",
        "Split",
        "Rijeka",
        "A pass a month",
        "About a pass a month",
        "Taxi",
        "Less, taxi",
        "60 km",
        "More, taxi",
        "€1.25 a km, 10 rides at €2",
        "What a taxi costs:",
        "What a taxi costs",
        "A kilometre",
        "About a kilometre",
        "Each ride starts at",
        "About each ride starts at",
        "Rented car",
        "Less, rented car",
        "2 days",
        "More, rented car",
        "€45 a day, 150 km of fuel each",
        "What a rented car costs:",
        "What a rented car costs",
        "A day",
        "About a day",
        "Keep it, or sell it",
        "Keep it",
        "Sell it",
        "Costs you, average month",
        "Leaves your account now",
        "Over 5 years",
        "Money freed today",
        "–",
        "Car worth in 5 years",
        "–",
        "When owning costs less",
        "About when owning costs less",
        "Against taxis alone",
        "from 144 km a month",
        "Against this mix",
        "from 2,456 km a month",
        "You drive",
        "1,000 km a month",
      ]
    `)
  })
  it('what else What if says', async () => {
    expect(await more(WHATIFS)).toMatchInlineSnapshot(`
      {
        "a car any taxi is dearer than": [
          "more a month",
          "more over",
          "Keep it, €287 a month paid. Sell it, €5,420 a month paid",
          "1 dash, €200 a month",
          "€90 a km, 10 rides at €2",
          "0 days",
          "from 2 km a month",
          "from 26 km a month",
        ],
        "a car no taxi is dearer than": [
          "Keep it, €287 a month paid and €69 lost. Sell it, €188 a month paid",
          "€0 a km, 10 rides at €2",
          "from 1,127 km a month",
          "never",
        ],
        "a cheaper car": [
          "Cheaper car, a month",
          "Keep it, €287 a month paid and €69 lost. Cheaper car, €180 a month paid and €35 lost",
          "The cheaper car",
          "The cheaper car, slider",
          "13 years old, 12,000 km a year",
          "The cheaper car:",
          "The cheaper car",
          "First registered",
          ", The cheaper car",
          "Typical, 2013",
          "Distance a year",
          ", The cheaper car",
          "12,000 km",
          "Insurance a year",
          ", The cheaper car",
          "Fee for buying it used",
          "About fee for buying it used",
          "Keep it, or cheaper car",
        ],
        "a cheaper car that does not fit": [
          "Saved",
          "Cheaper car, a month",
          "Keep it, €287 a month paid and €69 lost. Cheaper car, €180 a month paid and €35 lost",
          "The cheaper car",
          "The cheaper car, slider",
          "Enter what it costs to buy, more than zero, like 12000.",
          "13 years old, 12,000 km a year",
          "The cheaper car:",
          "The cheaper car",
          "Keep it, or cheaper car",
        ],
        "an electric car": [
          "Electric, a month",
          "Keep it, €287 a month paid and €69 lost. Electric, €222 a month paid and €133 lost",
          "The electric one",
          "The electric one, slider",
          "4 years old, 12,000 km a year",
          "The electric one:",
          "18 kWh for 100 km at €0.18",
          "The electric one",
          "First registered",
          ", The electric one",
          "Typical, 2022",
          "Distance a year",
          ", The electric one",
          "12,000 km",
          "Uses for 100 km",
          ", The electric one",
          "About uses for 100 km",
          "18 kWh",
          "Price of a kWh",
          ", The electric one",
          "About price of a kWh",
          "Insurance a year",
          ", The electric one",
          "Fee for buying it used",
          "About fee for buying it used",
          "Keep it, or electric",
          "Put in today",
        ],
        "an electric car, in a currency without a rate": [
          "Waiting for this car’s costs, the other car’s price and the price of a kWh.",
          "The electric one",
          "Not typed",
          "The electric one, slider",
          "4 years old, 12,000 km a year",
          "The electric one:",
          "18 kWh for 100 km",
          "The electric one",
          "First registered",
          ", The electric one",
          "Typical, 2022",
          "Distance a year",
          ", The electric one",
          "12,000 km",
          "Uses for 100 km",
          ", The electric one",
          "About uses for 100 km",
          "18 kWh",
          "Price of a kWh",
          ", The electric one",
          "About price of a kWh",
          "Not typed",
          "Insurance a year",
          ", The electric one",
          "FCFA 1,440",
          "Fee for buying it used",
          "About fee for buying it used",
          "FCFA 0",
        ],
        "driving less": [
          "Drive less, a month",
          "Keep it, €287 a month paid and €69 lost. Drive less, €237 a month paid and €69 lost",
          "Distance a year",
          "Now 12,000 km",
          "8,000 km",
          "Distance a year driving less, slider",
          "Keep it, or drive less",
        ],
        "driving the same": [
          "Drive less, a month",
          "The same",
          "a month",
          "Keep it, €287 a month paid and €69 lost. Drive less, €287 a month paid and €69 lost",
          "Distance a year",
          "Now 12,000 km",
          "12,000 km",
          "Distance a year driving less, slider",
          "Keep it, or drive less",
        ],
        "selling a car with more owed than it is worth": [
          "Keep it, €300 a month paid and €6 lost. Sell it, €263 a month paid",
          "Put in today",
          "from 108 km a month",
          "from 1,667 km a month",
        ],
        "selling a typical car": [
          "more a month",
          "more over",
          "Typical car, €180 a month paid and €59 lost. Sell it, €263 a month paid",
          "Typical car",
          "Typical car, or sell it",
          "Typical car",
          "from 62 km a month",
          "from 621 km a month",
        ],
        "selling it, at prices of their own": [
          "Keep it, €287 a month paid and €69 lost. Sell it, €147 a month paid",
          "€40 each",
          "6 km",
          "€1.20 a km",
          "1 day",
          "from 196 km a month",
          "never",
        ],
        "selling it, each line open": [
          "City",
          "Typical, Zagreb",
          "Zagreb",
          "Split",
          "Rijeka",
          "A pass a month",
          "About a pass a month",
          "A kilometre",
          "About a kilometre",
          "Each ride starts at",
          "About each ride starts at",
          "A day",
          "About a day",
        ],
        "selling it, in Rijeka": [
          "Rijeka, €48 each",
          "City",
          "Typical, Zagreb",
          "Zagreb",
          "Split",
          "Rijeka",
          "A pass a month",
          "About a pass a month",
          "from 2,452 km a month",
        ],
        "selling it, in Split": [
          "Keep it, €287 a month paid and €69 lost. Sell it, €250 a month paid",
          "Split, €35 each",
          "City",
          "Typical, Zagreb",
          "Zagreb",
          "Split",
          "Rijeka",
          "A pass a month",
          "About a pass a month",
          "from 2,655 km a month",
        ],
        "selling it, in a currency without a rate": [
          "Waiting for this car’s costs, the price of a pass, the price of a taxi and the price of a rented car.",
          "No price yet",
          "City",
          "Typical, Zagreb",
          "Zagreb",
          "Split",
          "Rijeka",
          "A pass a month",
          "About a pass a month",
          "Not typed",
          "No price yet",
          "A kilometre",
          "About a kilometre",
          "Not typed",
          "Each ride starts at",
          "About each ride starts at",
          "Not typed",
          "No price yet",
          "A day",
          "About a day",
          "Not typed",
        ],
        "selling it, in a currency without a rate, at its own prices": [
          "Waiting for this car’s costs.",
          "FCFA 40 each",
          "6 km",
          "FCFA 1 a km",
          "1 day",
          "FCFA 30,000 a day",
        ],
        "selling it, in one year": [
          "Over 1 year",
          "Keep it, €292 a month paid and €81 lost. Sell it, €263 a month paid",
          "Over 1 year",
          "Car worth in 1 year",
          "from 155 km a month",
          "from 2,714 km a month",
        ],
        "selling it, with one ride": [
          "Keep it, €287 a month paid and €69 lost. Sell it, €178 a month paid",
          "6 km",
          "€1.25 a km, 1 ride at €2",
          "never",
        ],
      }
    `)
  }, 30_000)
  it('Afford', async () => {
    await play(SCENES, 'what it takes of a typical pay')
    expect(sentences()).toMatchInlineSnapshot(`
      [
        "Car costs",
        "Search",
        "Activity",
        "Car costs",
        "Costs",
        "What if",
        "Afford",
        "This car in your pay",
        "Costs you 27.7%, Leaves your account 46.7% of net pay. The rules of thumb are at 10%, and from 15 to 20%.",
        "0%",
        "10%",
        "20%",
        "30%",
        "40%",
        "50%",
        "20/4/10",
        "15 to 20 rule",
        "Costs you",
        "27.7%",
        "Leaves your account",
        "46.7%",
        "Net pay a month",
        "Typical, the median",
        "About net pay a month",
        "Another car instead",
        "Price",
        "Price of the other car, slider",
        "€2,400 down, 4 years at 5.37%",
        "The other car:",
        "5 years old, 12,000 km a year",
        "The other car",
        "Costs you a month",
        "33.5% of net pay",
        "Leaves your account, 4 years",
        "38.1% of net pay",
        "Where the rules land",
        "About where the rules land",
        "20/4/10, on net pay",
        "no car",
        "15% of net pay",
        "no car",
        "20% of net pay",
        "no car",
      ]
    `)
  })
  it('what else Afford says', async () => {
    expect(await more(AFFORDS)).toMatchInlineSnapshot(`
      {
        "a typical car": [
          "A typical car in your pay",
          "Costs you 18.8%, Leaves your account 13.6% of net pay. The rules of thumb are at 10%, and from 15 to 20%.",
          "5%",
          "15%",
          "25%",
          "18.8%",
          "13.6%",
          "25.6% of net pay",
          "30.1% of net pay",
          "a car of €1,000",
          "a car of €4,600",
        ],
        "another car, in a currency without a rate": [
          "Waiting for this car’s costs.",
          "Not typed",
          "Not typed",
          "Down payment",
          ", Price",
          "FCFA 0",
          "Loan",
          ", Price",
          "Typical, 4 years",
          "1 year",
          "2 years",
          "3 years",
          "4 years",
          "5 years",
          "6 years",
          "7 years",
          "8 years",
          "9 years",
          "10 years",
          "Yearly rate",
          ", Price",
          "About yearly rate",
          "5.37%",
          "First registered",
          ", Price",
          "Typical, 2021",
          "Distance a year",
          ", Price",
          "12,000 km",
          "Insurance a year",
          ", Price",
          "FCFA 1,440",
          "Fee for buying it used",
          "About fee for buying it used",
          "FCFA 0",
          "Waiting for this car’s costs and the other car’s price.",
        ],
        "another car, its line open": [
          "Down payment",
          ", Price",
          "Loan",
          ", Price",
          "Typical, 4 years",
          "1 year",
          "2 years",
          "3 years",
          "4 years",
          "5 years",
          "6 years",
          "7 years",
          "8 years",
          "9 years",
          "10 years",
          "Yearly rate",
          ", Price",
          "About yearly rate",
          "5.37%",
          "First registered",
          ", Price",
          "Typical, 2021",
          "Distance a year",
          ", Price",
          "12,000 km",
          "Insurance a year",
          ", Price",
          "Fee for buying it used",
          "About fee for buying it used",
        ],
        "another car, new and paid at once": [
          "Paid at once",
          "New this year, 12,000 km a year",
          "53.3% of net pay",
          "21.7% of net pay",
        ],
        "another car, of last year": [
          "€2,400 down, 1 year at 5.37%",
          "1 year old, 12,000 km a year",
          "32.6% of net pay",
          "Leaves your account, 1 year",
          "82.9% of net pay",
        ],
        "what it takes of a small pay": [
          "Costs you 621%, Leaves your account 1,047% of net pay. The rules of thumb are at 10%, and from 15 to 20%.",
          "2,000%",
          "621%",
          "Leaves",
          "1,047%",
          "751% of net pay",
          "853% of net pay",
        ],
        "what it takes of one month’s pay": [
          "Costs you 18.6%, Leaves your account 31.4% of net pay. The rules of thumb are at 10%, and from 15 to 20%.",
          "18.6%",
          "31.4%",
          "Average of 1 month",
          "You keep now",
          "22.5% of net pay",
          "25.6% of net pay",
          "You would keep",
          "About you would keep",
          "a car of €580",
          "a car of €5,900",
        ],
        "what it takes of the pay in the entries": [
          "Costs you 18.6%, Leaves your account 31.4% of net pay. The rules of thumb are at 10%, and from 15 to 20%.",
          "18.6%",
          "31.4%",
          "Average of 12 months",
          "You keep now",
          "22.5% of net pay",
          "25.6% of net pay",
          "You would keep",
          "About you would keep",
          "a car of €580",
          "a car of €5,900",
        ],
      }
    `)
  }, 30_000)
})
