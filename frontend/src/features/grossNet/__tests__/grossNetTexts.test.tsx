/**
 * Gross to net in words: the page, its Advanced, the sheets of towns and of sources, the salary that
 * arrived and the retirement plan. Each sentence in English, and no plain word left in the test
 * language. What it works out is held by payForm.test.ts and payAdvanced.test.ts. Invented amounts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { formatDate } from '../../../../../shared/dateFormat'
import { countyName, HR_TOWNS } from '../../../../../shared/pay/hrTowns'
import { serverNowSays } from '../../../__tests__/fakeServer'
import {
  byId,
  draw,
  noPlainWordIsLeft,
  one,
  play,
  press,
  setTheStage,
  settle,
  stage,
  strike,
  type,
  whatElseIsSaid,
  words,
} from '../../../__tests__/scenes'
import { openProfile } from '../../../core/apiProfileScope'
import { setCurrentProfile, setPage } from '../../../core/appStore'
import { removeToast, toasts } from '../../../core/toastStore'
import GrossNet from '../GrossNet'
import { olderYearNote, SETTINGS_PREFIX } from '../payForm'
import { SOURCES_READ, townName } from '../payWords'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'
import type { PaySettings } from '../payForm'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

const PAY = 7
const ENTRIES =
  'GET /api/transactions?type=income&startDate=2026-11-01&endDate=2026-12-22&category_ids=7'
const PLAN = '/api/retirement/settings'
const plan = (monthlyIncome: number, mode: 'simple' | 'advanced') => ({
  settings: { monthlyIncome, mode },
})
const arrived = (...amounts: number[]): Record<string, Answer> => ({
  'GET /api/categories': [{ id: PAY, name: 'Salary', type: 'income', profile_id: 1 }],
  [ENTRIES]: amounts.map((amount, id) => ({
    ...{ id, amount, amount_local: amount, currency: 'EUR', profile_id: 1 },
    ...{ type: 'income', category_id: PAY, date: '2026-11-10' },
  })),
})

const scene = (
  name: string,
  settings: Partial<PaySettings>,
  act: () => Promise<unknown> = async () => {},
  { answers = {} as Record<string, Answer>, today = '2026-12-22' } = {}
): Scene => [
  name,
  answers,
  async () => {
    vi.setSystemTime(new Date(`${today}T12:00:00`))
    setCurrentProfile({ id: 1, name: 'Home', is_owner: true, role: 'owner' } as never)
    openProfile(1)
    for (const where of ['cloud', 'local'])
      localStorage.setItem(`${SETTINGS_PREFIX}${where}:1`, JSON.stringify(settings))
    setPage('grossNet')
    await draw(() => <GrossNet />)
    await settle()
    await act()
  },
]

const ADVANCED = { mode: 'advanced', amount: 200000 } as const
const EVERYTHING: Partial<PaySettings> = {
  ...{ other: 60000, scheme: 'first', firstJob: true, children: 1, childShare: 5000 },
  ...{ dependants: 1, disability: 'partial', months: 11, age: 'to30' },
}
/** An amount typed and left, which says the answer aloud. */
const ask = async (amount: string) => {
  await type('#gross-net-amount', amount)
  document.querySelector('#gross-net-amount')!.dispatchEvent(new FocusEvent('blur'))
  await settle()
}
const use = async () => {
  await press('gross-net-use')
  await settle()
}

/** What the page calls its net: one job's or both's, and in the year view a month's. With what it is. */
const NETS: readonly [name: string, settings: Partial<PaySettings>, net: number][] = [
  ['this net', {}, 1370],
  ['both nets', { other: 60000 }, 1739.6],
  ['the monthly net', { per: 'year' }, 1370],
  ['both monthly nets', { per: 'year', other: 60000 }, 1739.6],
]
const NET_SCENES = NETS.flatMap(([name, settings, net]) => {
  const at = (what: string, came: number, has: number, mode: 'simple' | 'advanced') =>
    scene(`${name}, ${what}`, { ...ADVANCED, ...settings }, undefined, {
      answers: { ...arrived(came), [`GET ${PLAN}`]: plan(has, mode) },
    })
  return [
    at('as the salary, to use in the plan', net, 1200, 'advanced'),
    at('under the salary, in the plan', net + 100, net, 'advanced'),
    at("over the salary, in the plan's Advanced", net - 100, net, 'simple'),
  ]
})

const SCENES: readonly Scene[] = [
  scene('a gross', { amount: 200000 }, () => ask('2500')),
  scene('a net', { from: 'net', amount: 150000 }, () => ask('1600')),
  scene('nothing typed', { amount: null }),
  scene('a high pay', { amount: 1000000 }),
  scene('a pay over the cap, in a year whose cap is not out', { amount: 1500000, year: 2027 }),
  scene('under the minimum', { amount: 80000 }),
  scene('too much', { amount: 200000 }, () => ask('2000000')),
  scene('a low pay', { amount: 110000 }),
  scene('half the tax', { amount: 300000, town: 5185 }),
  scene('a year to come', { amount: 200000 }, undefined, { today: '2031-05-05' }),

  scene('Advanced, untouched', ADVANCED),
  scene('Advanced, with all of it', { ...ADVANCED, ...EVERYTHING }),
  scene('Advanced, a second job and a high pay', { ...ADVANCED, amount: 1300000, other: 60000 }),
  scene('Advanced, a second job and a low pay', { ...ADVANCED, amount: 90000, other: 20000 }),
  scene('Advanced, for the year', { ...ADVANCED, per: 'year', other: 60000, returned: true }),
  scene('Advanced, a net for the year', { ...ADVANCED, per: 'year', from: 'net', age: 'to25' }),
  scene('Advanced, one month, full disability', {
    ...ADVANCED,
    ...{ months: 1, disability: 'full', returned: true },
  }),
  scene('Advanced, a contract', { ...ADVANCED, kind: 'contract', children: 2 }),
  scene('Advanced, a contract with the first pillar', {
    ...ADVANCED,
    ...{ kind: 'contract', scheme: 'first' },
  }),
  scene('Advanced, extras', {
    ...ADVANCED,
    ...{ children: 2, extras: { award: 150000, meals: 100000, gift: 28000 } },
  }),

  scene('Simple, untouched', { amount: 200000 }),
  scene('Simple, with a second job', { amount: 200000, other: 60000 }),
  scene('Simple, with two choices', { amount: 200000, scheme: 'first', dependants: 2 }),
  scene('Simple, with three choices', {
    ...{ amount: 200000, children: 2, childShare: 0, disability: 'full', months: 10 },
  }),
  scene('Simple, with all of it', { amount: 200000, ...EVERYTHING }),
  scene('Simple, a contract', { amount: 200000, kind: 'contract', children: 1 }),
  scene('Simple, a shared child', { amount: 200000, children: 1, childShare: 5000 }),
  scene('Simple, two shared children', { amount: 200000, children: 2, childShare: 5000 }),
  scene('Simple, months and a dependant', { amount: 200000, dependants: 1, months: 1 }),
  scene('Simple, a first job', { amount: 200000, firstJob: true, disability: 'partial' }),

  scene('the towns', { amount: 200000 }, () => press('gross-net-town')),
  scene('one town with half the tax', { amount: 200000 }, async () => {
    await press('gross-net-town')
    await type('[data-test-id="gross-net-town-search"]', 'Vukovar')
  }),
  scene('no such town', { amount: 200000 }, async () => {
    await press('gross-net-town')
    await type('[data-test-id="gross-net-town-search"]', ' Xyz ')
  }),
  scene(
    'the towns, a year to come',
    { amount: 200000 },
    async () => {
      await press('gross-net-town')
      await type('[data-test-id="gross-net-town-search"]', 'Rovinj')
    },
    { today: '2031-05-05' }
  ),
  scene('the sources', { amount: 200000 }, () => press('gross-net-sources-open')),
  scene(
    'the sources, with Advanced, in a year whose cap is not out',
    { ...ADVANCED, year: 2027 },
    () => press('gross-net-sources-open')
  ),

  scene('a salary to start from', { amount: null }, undefined, { answers: arrived(1500) }),
  scene('a salary, more than the net', { amount: 200000 }, undefined, { answers: arrived(1500.5) }),
  scene('a salary, less than both nets', { amount: 200000, other: 60000 }, undefined, {
    answers: arrived(1000, 200),
  }),
  scene('a salary equal to the net', { amount: 200000 }, undefined, {
    answers: arrived(1000, 370),
  }),

  scene('the plan', { amount: 200000 }, undefined, {
    answers: { [`GET ${PLAN}`]: plan(1200, 'advanced') },
  }),
  scene('the plan has it', { amount: 200000 }, undefined, {
    answers: { [`GET ${PLAN}`]: plan(1370, 'advanced') },
  }),
  scene('the plan, in its Simple', { amount: 200000, other: 60000 }, undefined, {
    answers: { [`GET ${PLAN}`]: plan(1200, 'simple') },
  }),
  scene('the plan, in its Simple, has it', { amount: 200000 }, undefined, {
    answers: { [`GET ${PLAN}`]: plan(1370, 'simple') },
  }),
  scene('the plan changed', { amount: 200000 }, use, {
    answers: {
      [`GET ${PLAN}`]: plan(1200, 'advanced'),
      [`PATCH ${PLAN}`]: { ...plan(1370, 'advanced'), before: { monthlyIncome: 1200 } },
    },
  }),
  ...NET_SCENES,
]

setTheStage({ now: new Date('2026-12-22T12:00:00') })
beforeEach(() => {
  // jsdom lays nothing out, so it has nowhere to scroll to.
  Element.prototype.scrollIntoView = () => {}
})

// The towns are called what they are, and what was looked for stands as it was typed.
// So do the articles of a law. The longest first: one town's name can be a part of another's.
const TOWNS = HR_TOWNS.flatMap((town) => [town.name, townName(town)])
noPlainWordIsLeft(
  SCENES,
  ['Home', 'Xyz', '21.a', ...TOWNS].sort((a, b) => b.length - a.length)
)

/** A figure alone: what they are is held by payForm.test.ts. */
const isFigure = (text: string) => /^-?€?[\d.,]+$/.test(text)
/** What the page and an open sheet say, but for the figures. */
const sentences = () => words(document.body).filter((text) => !isFigure(text))

describe('in English', () => {
  it('how a salary and the plan compare with each net', async () => {
    const said: Record<string, string[]> = {}
    for (const [name] of NET_SCENES) {
      await play(SCENES, name)
      // The page's own name ends in "net" too.
      said[name] = sentences().filter(
        (text) => / nets?( in Retirement)?$/u.test(text) && text !== 'Gross to net'
      )
      strike()
    }
    expect(said).toMatchInlineSnapshot(`
      {
        "both monthly nets, as the salary, to use in the plan": [
          "From net",
          "Equal to both monthly nets",
          "Use both monthly nets in Retirement",
        ],
        "both monthly nets, over the salary, in the plan's Advanced": [
          "From net",
          "€100.00 less than both monthly nets",
          "Retirement's Advanced has both monthly nets",
        ],
        "both monthly nets, under the salary, in the plan": [
          "From net",
          "€100.00 more than both monthly nets",
          "Retirement has both monthly nets",
        ],
        "both nets, as the salary, to use in the plan": [
          "From net",
          "Equal to both nets",
          "Use both nets in Retirement",
        ],
        "both nets, over the salary, in the plan's Advanced": [
          "From net",
          "€100.00 less than both nets",
          "Retirement's Advanced has both nets",
        ],
        "both nets, under the salary, in the plan": [
          "From net",
          "€100.00 more than both nets",
          "Retirement has both nets",
        ],
        "the monthly net, as the salary, to use in the plan": [
          "From net",
          "Equal to the monthly net",
          "Use the monthly net in Retirement",
        ],
        "the monthly net, over the salary, in the plan's Advanced": [
          "From net",
          "€100.00 less than the monthly net",
          "Retirement's Advanced has the monthly net",
        ],
        "the monthly net, under the salary, in the plan": [
          "From net",
          "€100.00 more than the monthly net",
          "Retirement has the monthly net",
        ],
        "this net, as the salary, to use in the plan": [
          "From net",
          "Equal to this net",
          "Use this net in Retirement",
        ],
        "this net, over the salary, in the plan's Advanced": [
          "From net",
          "€100.00 less than this net",
          "Retirement's Advanced has this net",
        ],
        "this net, under the salary, in the plan": [
          "From net",
          "€100.00 more than this net",
          "Retirement has this net",
        ],
      }
    `)
  })
  it('what was read out stays while somebody types on', async () => {
    await play(SCENES, 'a gross')
    const readOut = () => byId('gross-net-said').textContent
    const before = readOut()
    expect(before).toBe('Net a month €1,678.00.')
    await type('#gross-net-amount', '2000')
    expect(byId('gross-net-answer').textContent).not.toContain('1,678')
    expect(readOut()).toBe(before)
  })
  it('Simple', async () => {
    await play(SCENES, 'a gross')
    expect(words(stage())).toMatchInlineSnapshot(`
      [
        "Gross to net",
        "Tax goes by the day you're paid. December's pay that arrives in January follows January's rules.",
        "Croatia",
        ", paid in",
        "Year the pay arrives",
        "2026",
        "2027",
        "Search",
        "Activity",
        "How much to ask",
        "Simple",
        "Advanced",
        "Gross a month",
        "From net",
        "€",
        "0",
        "Town you live in",
        "Zagreb",
        "23% / 33%",
        "Children",
        "Fewer children",
        "0",
        "More children",
        "Answer",
        "Net a month",
        "€1,678.00",
        "€20,136.00 a year",
        "Net a month €1,678.00.",
        "Pension, first pillar",
        "15% for the state pension.",
        "15% of gross",
        "€375.00",
        "Pension, second pillar",
        "5% into your own pension fund.",
        "5% of gross",
        "€125.00",
        "Income tax",
        "€2,000.00 after pensions, less the untaxed €600.00. 23% of €1,400.00 is €322.00.",
        "12.9% of gross",
        "€322.00",
        "Costs your employer",
        "The gross and €412.50 for health insurance (16.5%), paid on top.",
        "€2,912.50",
        "Rates for Zagreb, 2026. For information, not tax advice.",
        "Rules and sources",
      ]
    `)
  })
  it('Advanced', async () => {
    await play(SCENES, 'Advanced, untouched')
    expect(words(stage())).toMatchInlineSnapshot(`
      [
        "Gross to net",
        "Tax goes by the day you're paid. December's pay that arrives in January follows January's rules.",
        "Croatia",
        ", paid in",
        "Year the pay arrives",
        "2026",
        "2027",
        "Search",
        "Activity",
        "How much to ask",
        "Simple",
        "Advanced",
        "Gross a month",
        "From net",
        "€",
        "0",
        "Town you live in",
        "Zagreb",
        "23% / 33%",
        "Children",
        "Fewer children",
        "0",
        "More children",
        "Kind of pay",
        "Salary",
        "Paid as",
        "Paid as",
        "Salary",
        "Contract for work",
        "Gross from another job",
        "€",
        "Gross from another job, a month",
        "0",
        "Pension pillars",
        "Pension pillars",
        "Both",
        "First only",
        "First permanent job",
        "For someone who never had a permanent contract, the employer pays no health contribution for up to a year. Your net stays the same.",
        "First permanent job",
        "Untaxed allowance",
        "€600.00",
        "Other dependants",
        "A partner or parent you support who earns up to €3,600 a year. Each adds €300 a month to the untaxed allowance.",
        "Fewer dependants",
        "0",
        "More dependants",
        "Disability",
        "Disability",
        "None",
        "Partial",
        "Full",
        "Untaxed extras",
        "None",
        "Performance award",
        "Up to €1,200 a year",
        "€",
        "Performance award, a year",
        "0",
        "Christmas and holiday bonus",
        "Up to €700 a year",
        "€",
        "Christmas and holiday bonus, a year",
        "0",
        "Meals",
        "Up to €1,200 a year",
        "€",
        "Meals, a year",
        "0",
        "Holiday services",
        "Up to €400 a year",
        "€",
        "Holiday services, a year",
        "0",
        "Work from home",
        "Up to €840 a year",
        "€",
        "Work from home, a year",
        "0",
        "Yearly settlement",
        "Full year",
        "Age this year",
        "The age you reach during the year. Up to 25 the lower-rate tax on pay comes back in full, from 26 to 30 half of it. It comes after the year, not on the payslip.",
        "Age you reach this year",
        "To 25",
        "26–30",
        "31+",
        "Months paid",
        "Fewer months",
        "12",
        "More months",
        "Moved back to Croatia",
        "Croatian citizens who lived abroad for two years or more get the tax on their pay back for five years.",
        "Moved back to Croatia",
        "Answer",
        "Net a month",
        "€1,370.00",
        "Shown for",
        "Month",
        "Year",
        "Pension, first pillar",
        "15% for the state pension.",
        "15% of gross",
        "€300.00",
        "Pension, second pillar",
        "5% into your own pension fund.",
        "5% of gross",
        "€100.00",
        "Income tax",
        "€1,600.00 after pensions, less the untaxed €600.00. 23% of €1,000.00 is €230.00.",
        "11.5% of gross",
        "€230.00",
        "Costs your employer",
        "The gross and €330.00 for health insurance (16.5%), paid on top.",
        "€2,330.00",
        "Tax back after the year",
        "The tax administration adds the year up and returns what was paid over. Months without pay, a second job and your age all count.",
        "None",
        "Reaches you in the year",
        "€16,440.00",
        "Rates for Zagreb, 2026. For information, not tax advice.",
        "Rules and sources",
        "Net a month",
        "€1,370.00",
      ]
    `)
  })

  const those = (which: RegExp, not = /^$/) =>
    SCENES.filter(([name]) => which.test(name) && !not.test(name))
  it('as the pay and the year change', async () => {
    expect(await whatElseIsSaid(those(/^a |^nothing|^under|^too|^half/, /salary/), sentences))
      .toMatchInlineSnapshot(`
      {
        "a high pay": [
          "€72,696.00 a year",
          "€8,000.00 after pensions, less the untaxed €600.00. 23% of €5,000.00 and 33% of €2,400.00 is €1,942.00.",
          "19.4% of gross",
          "The gross and €1,650.00 for health insurance (16.5%), paid on top.",
        ],
        "a low pay": [
          "€9,925.80 a year",
          "15% for the state pension. Gross under €1,300 is charged on less: €1,000.00 instead of €1,100.00.",
          "13.6% of gross",
          "€895.00 after pensions, less the untaxed €600.00. 23% of €295.00 is €67.85.",
          "6.2% of gross",
          "The gross and €181.50 for health insurance (16.5%), paid on top.",
        ],
        "a net": [
          "From gross",
          "€28,480.56 a year",
          "Gross a month €2,373.38.",
          "€1,898.70 after pensions, less the untaxed €600.00. 23% of €1,298.70 is €298.70.",
          "12.6% of gross",
          "The gross and €391.61 for health insurance (16.5%), paid on top.",
        ],
        "a pay over the cap, in a year whose cap is not out": [
          "The 2027 pension cap isn't published yet. €12,996 follows from the average pay.",
          "€108,078.48 a year",
          "15% for the state pension. Charged on €12,996.00 at most.",
          "13% of gross",
          "5% into your own pension fund. Charged on €12,996.00 at most.",
          "4.3% of gross",
          "€12,400.80 after pensions, less the untaxed €600.00. 23% of €5,000.00 and 33% of €6,800.80 is €3,394.26.",
          "22.6% of gross",
          "The gross and €2,475.00 for health insurance (16.5%), paid on top.",
          "Rates for Zagreb, 2027. For information, not tax advice.",
        ],
        "a year to come": [
          "No 2031 rules or town rates here yet. Counted with 2027's.",
          "€16,440.00 a year",
          "€1,600.00 after pensions, less the untaxed €600.00. 23% of €1,000.00 is €230.00.",
          "11.5% of gross",
          "The gross and €330.00 for health insurance (16.5%), paid on top.",
          "Rates for Zagreb, 2027. For information, not tax advice.",
        ],
        "half the tax": [
          "Vukovar",
          "20% / 30%",
          "€26,640.00 a year",
          "Income tax, halved",
          "€2,400.00 after pensions, less the untaxed €600.00. 20% of €1,800.00 is €360.00. People who live in Vukovar pay half of it.",
          "6% of gross",
          "The gross and €495.00 for health insurance (16.5%), paid on top.",
          "Rates for Vukovar, 2026. For information, not tax advice.",
        ],
        "nothing typed": [
          "€0.00 a year",
        ],
        "too much": [
          "Up to €1,000,000 a month.",
          "€0.00 a year",
          "Net a month €0.00. Up to €1,000,000 a month.",
        ],
        "under the minimum": [
          "Under the 2026 full-time minimum, €1,050 gross.",
          "€7,916.04 a year",
          "15% for the state pension. Gross under €1,300 is charged on less: €550.00 instead of €800.00.",
          "10.3% of gross",
          "€677.50 after pensions, less the untaxed €600.00. 23% of €77.50 is €17.83.",
          "2.2% of gross",
          "The gross and €132.00 for health insurance (16.5%), paid on top.",
        ],
      }
    `)
  })
  it('as Advanced is filled in', async () => {
    expect(await whatElseIsSaid(those(/^Advanced/), sentences)).toMatchInlineSnapshot(`
      {
        "Advanced, a contract": [
          "Not counted",
          "7.5% for the state pension.",
          "7.5% of gross",
          "2.5% into your own pension fund.",
          "2.5% of gross",
          "€1,800.00 after pensions. A contract for work has no untaxed allowance. 23% of €1,800.00 is €414.00.",
          "20.7% of gross",
          "The gross and €150.00 for health insurance (7.5%), paid on top.",
        ],
        "Advanced, a contract with the first pillar": [
          "Not counted",
          "10% for the state pension.",
          "10% of gross",
          "0% of gross",
          "€1,800.00 after pensions. A contract for work has no untaxed allowance. 23% of €1,800.00 is €414.00.",
          "20.7% of gross",
          "The gross and €150.00 for health insurance (7.5%), paid on top.",
        ],
        "Advanced, a net for the year": [
          "From gross",
          "Gross a year",
          "€2,418.18 after pensions, less the untaxed €600.00. 23% of €1,818.18 is €418.18.",
          "13.8% of gross",
          "The gross and €498.75 for health insurance (16.5%), paid on top.",
          "Gross a year",
        ],
        "Advanced, a second job and a high pay": [
          "Salary, two jobs",
          "15% for the state pension. Charged on €11,958.00 at most.",
          "13.8% of gross",
          "5% into your own pension fund. Charged on €11,958.00 at most.",
          "4.6% of gross",
          "€10,608.40 after pensions, less the untaxed €600.00. 23% of €5,000.00 and 33% of €5,008.40 is €2,802.77.",
          "21.6% of gross",
          "The gross and €2,145.00 for health insurance (16.5%), paid on top.",
          "Net from the second job",
          "Taxed from the first euro: the untaxed allowance is used at the job above.",
          "Tax to pay after the year",
        ],
        "Advanced, a second job and a low pay": [
          "Under the 2026 full-time minimum, €1,050 gross.",
          "Salary, two jobs",
          "15% for the state pension. Two jobs under €1,300 together are charged on less: €818.18 instead of €900.00.",
          "13.6% of gross",
          "€732.27 after pensions, less the untaxed €600.00. 23% of €132.27 is €30.42.",
          "3.4% of gross",
          "The gross and €148.50 for health insurance (16.5%), paid on top.",
          "Net from the second job",
          "Taxed from the first euro: the untaxed allowance is used at the job above.",
        ],
        "Advanced, extras": [
          "Children, your share",
          "Your share of the children",
          "All",
          "Half",
          "€2,480.00 a year",
          "€300.00 over: taxed as pay, not counted",
          "Gifts for children up to 15",
          "Up to €280 a year",
          "Gifts for children up to 15, a year",
          "€1,600.00 after pensions, less the untaxed €1,320.00. 23% of €280.00 is €64.40.",
          "3.2% of gross",
          "Untaxed extras in the year",
        ],
        "Advanced, for the year": [
          "Salary, two jobs",
          "Moved back",
          "Net a year",
          "Net from the second job",
          "Taxed from the first euro: the untaxed allowance is used at the job above.",
          "Net a year",
        ],
        "Advanced, one month, full disability": [
          "Up to €70 a year",
          "Moved back, 1 month",
          "€1,600.00 after pensions, less the untaxed €1,200.00. 23% of €400.00 is €92.00.",
          "4.6% of gross",
        ],
        "Advanced, with all of it": [
          "Salary, two jobs, first pillar, first job",
          "Children, your share",
          "Your share of the children",
          "All",
          "Half",
          "Up to €770 a year",
          "Gifts for children up to 15",
          "Up to €140 a year",
          "Gifts for children up to 15, a year",
          "26 to 30, 11 months",
          "20% for the state pension.",
          "20% of gross",
          "0% of gross",
          "€1,600.00 after pensions, less the untaxed €1,230.00. 23% of €370.00 is €85.10.",
          "4.3% of gross",
          "The gross alone: no health insurance on top for up to a year.",
          "Net from the second job",
          "Taxed from the first euro: the untaxed allowance is used at the job above.",
        ],
      }
    `)
  })
  it('in Simple, of what Advanced counts', async () => {
    const all = those(/^Simple/)
    expect(await whatElseIsSaid(all, () => words(byId('gross-net-counted') ?? new Image())))
      .toMatchInlineSnapshot(`
      {
        "Simple, a contract": [
          "From Advanced",
          "Contract for work",
        ],
        "Simple, a first job": [
          "From Advanced",
          "First permanent job, partial disability",
        ],
        "Simple, a shared child": [
          "From Advanced",
          "1 child shared",
        ],
        "Simple, months and a dependant": [
          "From Advanced",
          "1 other dependant, 1 month paid",
        ],
        "Simple, two shared children": [
          "From Advanced",
          "2 children shared",
        ],
        "Simple, with a second job": [
          "From Advanced",
          "Second job",
        ],
        "Simple, with all of it": [
          "From Advanced",
          "Second job, first pillar only and 5 more",
        ],
        "Simple, with three choices": [
          "From Advanced",
          "Children not counted, full disability and 1 more",
        ],
        "Simple, with two choices": [
          "From Advanced",
          "First pillar only, 2 other dependants",
        ],
      }
    `)
  })
  it('the salary that arrived, and the plan', async () => {
    const all = [...those(/untouched$/, /^Advanced/), ...those(/^a salary|^the plan/)]
    expect(await whatElseIsSaid(all, sentences)).toMatchInlineSnapshot(`
      {
        "a salary equal to the net": [
          "Your salary in November",
          "Income filed under Salary or Wages that month. Meals, travel and bonuses often arrive with the pay, so it can be more than the net.",
          "2 payments, equal to this net",
        ],
        "a salary to start from": [
          "€0.00 a year",
          "Start from November's salary, €1,500.00",
        ],
        "a salary, less than both nets": [
          "From Advanced",
          "Second job",
          "Your salary in November",
          "Income filed under Salary or Wages that month. Meals, travel and bonuses often arrive with the pay, so it can be more than the net.",
          "2 payments, €539.60 less than both nets",
        ],
        "a salary, more than the net": [
          "Your salary in November",
          "Income filed under Salary or Wages that month. Meals, travel and bonuses often arrive with the pay, so it can be more than the net.",
          "€130.50 more than this net",
        ],
        "the plan": [
          "Use this net in Retirement",
          "Monthly income there now: €1,200.00",
        ],
        "the plan changed": [
          "Use this net in Retirement",
          "Monthly income there now: €1,200.00",
        ],
        "the plan has it": [
          "Retirement has this net",
        ],
        "the plan, in its Simple": [
          "From Advanced",
          "Second job",
          "Use both nets in Retirement",
          "Monthly income in its Advanced now: €1,200.00",
        ],
        "the plan, in its Simple, has it": [
          "Retirement's Advanced has this net",
        ],
      }
    `)
  })
  it('the towns', async () => {
    const all = [...those(/untouched$/, /^Advanced/), ...those(/town/, /^the towns$/)]
    expect(await whatElseIsSaid(all, sentences)).toMatchInlineSnapshot(`
      {
        "no such town": [
          "Close",
          "Search towns",
          "Town or municipality",
          "No town called "Xyz".",
          "Towns",
        ],
        "one town with half the tax": [
          "Close",
          "Search towns",
          "Town or municipality",
          "Towns",
          "Vukovar",
          "Vukovar-Srijem County, half the monthly tax",
          "20% / 30%",
        ],
        "the towns, a year to come": [
          "No 2031 rules or town rates here yet. Counted with 2027's.",
          "Rates for Zagreb, 2027. For information, not tax advice.",
          "Close",
          "Search towns",
          "Town or municipality",
          "No 2031 town rates here yet. Counted with 2027's.",
          "Towns",
          "Rovinj – Rovigno",
          "Istria County",
          "20% / 30%",
        ],
      }
    `)
  })
  it('the sources', async () => {
    await play(SCENES, 'the sources, with Advanced, in a year whose cap is not out')
    const lines = [...byId('gross-net-sources').querySelectorAll('li')]
    expect(lines.map((line) => words(line).join(' | '))).toMatchInlineSnapshot(`
      [
        "Pension, first pillar | 15% | Contributions Act, article 13 | Tax administration",
        "Pension, second pillar | 5% | Contributions Act, article 17 | Tax administration",
        "Low-pay relief, gross under €1,300 | up to €300 less | Contributions Act, article 21.a | Official Gazette 114/23",
        "Highest monthly pension base, 2027 | €12,996 | Six average pays, worked out: the order is due in January | Official Gazette 136/26",
        "Untaxed allowance | €600 a month | Income Tax Act, article 14 | Official Gazette 152/24",
        "Higher tax rate | over €5,000 a month | Income Tax Act, article 24 | Official Gazette 152/24",
        "Tax rates, Zagreb, 2027 | 23% / 33% | Town decision, Official Gazette 28/25 | Tax administration",
        "Health, paid by the employer | 16.5% | Contributions Act, article 14 | Tax administration",
        "Minimum pay, full time, 2027 | €1,130 | Government decree | Official Gazette 124/26",
        "Contract for work | 7.5% and 2.5% off, 7.5% on top | Contributions Act, articles 13, 14 and 17 | Tax administration",
        "First pillar only | 20% | Contributions Act, article 13 | Tax administration",
        "First permanent job | no health on top | Contributions Act, article 20 | Official Gazette 152/24",
        "Other dependant | €300 a month | Income Tax Act, articles 14 and 17: earning up to €3,600 a year | Official Gazette 152/24",
        "Disability | €180 or €600 a month | Income Tax Act, article 14: partial or full | Official Gazette 152/24",
        "Tax back, to 25 and 26 to 30 | 100% and 50% | Income Tax Act, article 46: of the lower-rate tax | Official Gazette 152/24",
        "Tax back, moved back to Croatia | all, five years | Income Tax Act, article 46 | Official Gazette 152/24",
        "Untaxed extras | up to a limit each | Income tax rulebook, article 7 | Official Gazette 16/25",
        "",
      ]
    `)
  })

  it('the sources of a year whose cap is out, and the day they were read', async () => {
    await play(SCENES, 'the sources')
    const sheet = byId('gross-net-sources')
    expect(one('[role="dialog"]').getAttribute('aria-label') ?? words(sheet)[0]).toBe(
      'Rules and sources'
    )
    const said = [...sheet.querySelectorAll('li')].map((line) => line.textContent)
    const texts = [...sheet.querySelectorAll('li')].flatMap((line) => words(line))
    expect(texts).toContain('Order on the bases for 2026')
    expect(said.at(-1)).toBe(`Read on ${formatDate(SOURCES_READ)}.`)
  })

  it('a year with older rules, older town rates, or both', () => {
    expect(olderYearNote(2031, 2027, 2026)).toBe(
      'No 2031 rules or town rates here yet. Counted with the 2027 rules and 2026 town rates.'
    )
    expect(olderYearNote(2031, 2027, 2027)).toBe(
      "No 2031 rules or town rates here yet. Counted with 2027's."
    )
    expect(olderYearNote(2031, 2027, 2031)).toBe("No 2031 rules here yet. Counted with 2027's.")
    expect(olderYearNote(2031, 2031, 2027)).toBe(
      "No 2031 town rates here yet. Counted with 2027's."
    )
    expect(olderYearNote(2031, 2031, 2031)).toBe('')
  })

  it('what the plan answers', async () => {
    const change = `PATCH ${PLAN}`
    const said: string[] = []
    const last = () => {
      for (const { message, action } of toasts()) said.push([message, action?.label].join(' | '))
      for (const { id } of toasts()) removeToast(id)
    }
    await play(SCENES, 'the plan changed')
    const undo = toasts()[0].action!
    last()
    serverNowSays({ [change]: { ...plan(1200, 'advanced'), before: { monthlyIncome: 1370 } } })
    undo.onClick()
    await settle()
    last()
    serverNowSays({ [change]: 'breaks' })
    undo.onClick()
    await settle()
    last()
    await use()
    last()
    serverNowSays({ [change]: 'unread' })
    await use()
    last()
    strike()
    await play(SCENES, 'the plan, in its Simple')
    serverNowSays({ [change]: { ...plan(1822, 'simple'), before: { monthlyIncome: 1200 } } })
    await use()
    const back = toasts()[0].action!
    last()
    serverNowSays({ [change]: { ...plan(1200, 'simple'), before: { monthlyIncome: 1822 } } })
    back.onClick()
    await settle()
    last()
    expect(said).toMatchInlineSnapshot(`
      [
        "Monthly income in Retirement is now €1,370.00. | Undo",
        "Monthly income in Retirement is back to €1,200.00. | ",
        "Couldn't undo it. Change it in Retirement. | ",
        "Couldn't change the plan. Try again. | ",
        "Monthly income in Retirement is now €1,370.00. To undo it, open Retirement. | ",
        "Monthly income in Retirement's Advanced is now €1,739.60. | Undo",
        "Monthly income in Retirement's Advanced is back to €1,200.00. | ",
      ]
    `)
  })

  it('the list of a county', () => {
    const counties = new Set(HR_TOWNS.map(countyName))
    expect([...counties].sort()).toMatchInlineSnapshot(`
      [
        "Bjelovar-Bilogora County",
        "Brod-Posavina County",
        "City of Zagreb",
        "Dubrovnik-Neretva County",
        "Istria County",
        "Karlovac County",
        "Koprivnica-Križevci County",
        "Krapina-Zagorje County",
        "Lika-Senj County",
        "Međimurje County",
        "Osijek-Baranja County",
        "Požega-Slavonia County",
        "Primorje-Gorski Kotar County",
        "Sisak-Moslavina County",
        "Split-Dalmatia County",
        "Varaždin County",
        "Virovitica-Podravina County",
        "Vukovar-Srijem County",
        "Zadar County",
        "Zagreb County",
        "Šibenik-Knin County",
      ]
    `)
  })
})
