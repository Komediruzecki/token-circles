/**
 * The three calculators in words: Compound interest, Emergency fund and Rent vs buy. Each sentence in
 * English, and no plain word left in the test language. What they work out is held by
 * compoundMath.test.ts and rentBuyWealth.test.ts, and what they do by CalculatorsRedesign.test.tsx.
 * Invented figures.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  byId,
  click,
  draw,
  noPlainWordIsLeft,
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
import { showCurrency } from '../../../core/shownCurrency'
import CompoundRedesign from '../CompoundRedesign'
import EmergencyFundRedesign from '../EmergencyFundRedesign'
import RentBuyRedesign from '../RentBuyRedesign'
import type { JSX } from 'solid-js'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

/** How wide the page is: a phone's charts say less. */
let width = 1000

const scene = (
  name: string,
  page: readonly ['compound' | 'emergency' | 'rentBuy', () => JSX.Element],
  act: () => Promise<unknown> = async () => {},
  { currency = 'EUR', wide = true, answers = {} as Record<string, Answer> } = {}
): Scene => [
  name,
  answers,
  async () => {
    width = wide ? 1000 : 390
    showCurrency(currency)
    setCurrentProfile({ id: 1, name: 'Home', is_owner: true, role: 'owner' } as never)
    openProfile(1)
    setPage(page[0])
    await draw(page[1])
    await settle()
    await act()
  },
]

const Compound = ['compound', () => <CompoundRedesign />] as const
const Fund = ['emergency', () => <EmergencyFundRedesign />] as const
const RentBuy = ['rentBuy', () => <RentBuyRedesign />] as const
const fill = (id: string, value: string) => type(`[data-test-id="${id}"]`, value)
/** Puts the pointer on a year or a month of the chart, which opens its figures. */
const point = async (chart: string, at: number) => {
  const columns = document.querySelectorAll(`[data-test-id="${chart}"] [role="button"]`)
  columns[at].dispatchEvent(new FocusEvent('focus'))
  await settle()
}

const BASELINE = (avgMonthlyExpenses: number, totalEmergencyFund: number, monthsWithData = 8) => ({
  answers: {
    'GET /api/calculator/emergency-fund': {
      avgMonthlyExpenses,
      totalEmergencyFund,
      monthsWithData,
    },
  },
})

const COMPOUND: readonly Scene[] = [
  scene('a plan', Compound, () => point('compound-chart-svg', 3)),
  scene('millions, on a phone', Compound, () => fill('compound-principal-input', '2500000'), {
    wide: false,
  }),
  scene('advanced, with inflation taken off', Compound, async () => {
    await press('compound-mode-advanced')
    await fill('compound-inflation-input', '2.5')
    await press('compound-toggle-real')
    const often = byId('compound-freq-select') as HTMLSelectElement
    often.value = '4'
    often.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
  }),
  scene('compounded once a year', Compound, async () => {
    await press('compound-mode-advanced')
    const often = byId('compound-freq-select') as HTMLSelectElement
    often.value = '1'
    often.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
  }),
  scene('one year', Compound, () => fill('compound-years-input', '1')),
  scene('a loss', Compound, async () => {
    await fill('compound-rate-input', '-5')
    await point('compound-chart-svg', 5)
  }),
  scene('no return, without the bands', Compound, async () => {
    await fill('compound-rate-input', '0')
    await press('compound-toggle-bands')
  }),
  scene('millions', Compound, () => fill('compound-principal-input', '2500000')),
]

const FUND: readonly Scene[] = [
  scene(
    'a fund on its way',
    Fund,
    () => point('emergency-trajectory-svg', 1),
    BASELINE(2000, 9000)
  ),
  scene(
    'a fund on its way, further on',
    Fund,
    () => point('emergency-trajectory-svg', 4),
    BASELINE(2000, 9000)
  ),
  scene('today', Fund, () => point('emergency-trajectory-svg', 0), BASELINE(2000, 9000)),
  scene('one month away', Fund, undefined, BASELINE(2000, 11600)),
  scene('funded', Fund, undefined, BASELINE(1000, 9000)),
  scene('overdrawn', Fund, undefined, BASELINE(1000, -300)),
  scene(
    'overdrawn, a month from its target',
    Fund,
    async () => {
      await fill('emergency-topup-input', '20000')
    },
    BASELINE(1000, -300)
  ),
  scene(
    'overdrawn, with nothing saved',
    Fund,
    () => fill('emergency-topup-input', '0'),
    BASELINE(1000, -300)
  ),
  scene(
    'nothing saved a month',
    Fund,
    () => fill('emergency-topup-input', '0'),
    BASELINE(2000, 9000)
  ),
  scene('nothing spent', Fund, () => point('emergency-trajectory-svg', 1), BASELINE(0, 9000, 0)),
  scene('nothing at all', Fund, undefined, BASELINE(0, 0, 0)),
  scene('overdrawn, and nothing spent', Fund, undefined, BASELINE(0, -300, 1)),
  scene('one month of figures', Fund, undefined, BASELINE(2000, 9000, 1)),
  scene('nine months wanted', Fund, () => press('emergency-target-9'), BASELINE(2000, 9000)),
  scene(
    'three months wanted, and more than put by',
    Fund,
    () => press('emergency-target-3'),
    BASELINE(1000, 9000)
  ),
  scene('typed over', Fund, () => fill('emergency-spend-input', '2100'), BASELINE(2000, 9000)),
  scene(
    'a great deal to go',
    Fund,
    () => fill('emergency-spend-input', '150000'),
    BASELINE(2000, 9000)
  ),
  scene('not read', Fund, undefined, { answers: { 'GET /api/calculator/emergency-fund': 500 } }),
  scene('no connection', Fund, undefined, {
    answers: { 'GET /api/calculator/emergency-fund': 'offline' },
  }),
  scene('still being read', Fund, undefined, {
    answers: { 'GET /api/calculator/emergency-fund': 'waits' },
  }),
]

const RENT: readonly Scene[] = [
  scene('buying ahead', RentBuy, async () => {
    await fill('rent-monthly-input', '2500')
    await point('rent-buy-chart-svg', 9)
  }),
  scene('renting ahead', RentBuy, async () => {
    await fill('rent-monthly-input', '700')
    await point('rent-buy-chart-svg', 9)
  }),
  scene('one year', RentBuy, () => fill('horizon-input', '1')),
  scene('buying ahead within a year', RentBuy, async () => {
    await fill('horizon-input', '1')
    await fill('rent-monthly-input', '9000')
  }),
  scene('renting ahead within a year', RentBuy, async () => {
    await fill('horizon-input', '1')
    await fill('rent-monthly-input', '100')
  }),
  scene('what was paid', RentBuy, async () => {
    await press('rent-buy-chart-paid')
    await point('rent-buy-chart-svg', 2)
  }),
  scene('what each owns', RentBuy, async () => {
    await press('rent-buy-chart-wealth')
    await point('rent-buy-chart-svg', 2)
  }),
  scene('advanced, on a phone', RentBuy, () => press('rent-buy-mode-advanced'), { wide: false }),
]

const SCENES: readonly Scene[] = [
  ...COMPOUND.map(([name, ...rest]) => [`Compound interest, ${name}`, ...rest] as const),
  ...FUND.map(([name, ...rest]) => [`Emergency fund, ${name}`, ...rest] as const),
  ...RENT.map(([name, ...rest]) => [`Rent vs buy, ${name}`, ...rest] as const),
]

setTheStage({ now: new Date('2026-03-20T09:00:00') })
beforeEach(() => {
  // jsdom lays nothing out: a chart takes the width it is given here.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(0, 0, width, 300)
  )
})

// The name of the tour a page's button starts moves with the tours.
noPlainWordIsLeft(SCENES, ['Home', 'EUR', 'Calculators'])

/** What a page says, with the first three years or months of its chart: the others say the same. */
const said = (): string[] => {
  const page = stage().cloneNode(true) as HTMLElement
  for (const column of [...page.querySelectorAll('svg [role="button"]')].slice(3)) column.remove()
  return words(page)
}
/** A figure alone, on a chart's axis or in its own place: compoundMath.test.ts holds what they are. */
const isFigure = (text: string) => /^[-+]?[€$]?[\d.,]+[kM%x]?$/.test(text)
const sentences = () => said().filter((text) => !isFigure(text))

describe('in English', () => {
  it('Compound interest', async () => {
    await play(SCENES, 'Compound interest, a plan')
    expect(said()).toMatchInlineSnapshot(`
      [
        "Compound interest",
        "Compound calculator mode",
        "Simple",
        "Advanced",
        "Monthly compounding · Nominal",
        "Reset defaults",
        "Tour this page",
        "Search",
        "Activity",
        "Projected balance",
        "€186,971",
        "Interest earned",
        "+€86,971",
        "Projected balance",
        "€186,971",
        "15 yrs at 7.0%",
        "Total contributed",
        "€100,000",
        "€10k + €500/mo",
        "Interest earned",
        "+€86,971",
        "46.5% of balance",
        "Growth multiple",
        "1.87x",
        "Doubles ~10.3 yrs",
        "Assumptions",
        "Initial investment",
        "€",
        "Initial investment",
        "Initial investment slider",
        "Monthly contribution",
        "€",
        "Monthly contribution",
        "Monthly contribution slider",
        "Annual return",
        "Annual return",
        "%",
        "Annual return slider",
        "Time horizon",
        "Time horizon",
        "yrs",
        "Time horizon slider",
        "Horizon presets",
        "5y",
        "10y",
        "15y",
        "20y",
        "30y",
        "Growth projection",
        "Projection display options",
        "4% / 8% bands",
        "Today's money",
        "Projected balance reaches €186,971 after 15 years, with €100,000 contributed and +€86,971 in interest.",
        "Compound interest growth projection chart",
        "€0",
        "€60k",
        "€120k",
        "€180k",
        "€240k",
        "Yr 0",
        "Yr 2",
        "Yr 4",
        "Yr 6",
        "Yr 8",
        "Yr 9",
        "Yr 11",
        "Yr 13",
        "Yr 15",
        "8%",
        "4%",
        "€187k",
        "Yr 10 · €107k",
        "Year 0: balance €10,000, contributed €10,000",
        "Year 1: balance €16,919, contributed €16,000",
        "Year 2: balance €24,339, contributed €22,000",
        "Year 3",
        "Total balance",
        "€32,294",
        "Contributed",
        "€28,000",
        "Interest",
        "+€4,294",
        "Total balance",
        "Contributions",
        "Interest earned",
        "4% and 8% reference",
        "Return rate comparison",
        "About Return rate comparison",
        "Scenario",
        "Return",
        "Principal vs. growth",
        "Final balance",
        "Interest",
        "Conservative",
        "4.0% return",
        "4.0%",
        "€141,248",
        "+€41,248",
        "Moderate",
        "6.0% return",
        "6.0%",
        "€169,950",
        "+€69,950",
        "Your plan",
        "Active",
        "7.0% return",
        "7.0%",
        "€186,971",
        "+€86,971",
        "Optimistic",
        "8.0% return",
        "8.0%",
        "€206,088",
        "+€106,088",
      ]
    `)
  })
  it('Emergency fund', async () => {
    await play(SCENES, 'Emergency fund, a fund on its way')
    expect(said()).toMatchInlineSnapshot(`
      [
        "Emergency fund",
        "From profile · 8 mo expense avg",
        "Profile baseline",
        "Search",
        "Activity",
        "Current runway",
        "4.5 mo",
        "Gap to target",
        "€3,000 left",
        "Runway",
        "4.5 mo",
        "Target 6 mo",
        "Monthly spend",
        "€2,000",
        "8 mo avg",
        "Emergency cash",
        "€9,000",
        "€3,000 left",
        "Simulate runway",
        "About Simulate runway",
        "Monthly expenses",
        "€",
        "Monthly expenses",
        "Monthly expenses slider",
        "Emergency savings",
        "€",
        "Emergency savings",
        "Emergency savings slider",
        "Target coverage",
        "Target €12,000",
        "Target runway months",
        "3 mo",
        "6 mo",
        "9 mo",
        "12 mo",
        "Monthly top-up",
        "€",
        "Monthly top-up",
        "Monthly top-up slider",
        "Coverage runway",
        "Reaches 6 mo in 6 mo",
        "Current cash covers 4.5 months. Saving €500/mo closes the €3,000 gap in 6 months.",
        "Emergency runway covers 4.5 mo toward your 6-month target of €12,000.",
        "Emergency fund coverage runway gauge",
        "0m",
        "3m",
        "6m",
        "9m",
        "12m",
        "Target 6m (€12,000)",
        "Current cash covers 4.5 months. Saving €500/mo closes the €3,000 gap in 6 months.",
        "Emergency fund funding trajectory chart",
        "€0",
        "€5k",
        "€10k",
        "€15k",
        "€20k",
        "Now",
        "+3m",
        "+6m",
        "+9m",
        "+12m",
        "6m goal",
        "€15k",
        "Goal in 6 mo",
        "Today: balance €9,000",
        "In 1 month: balance €9,500",
        "In 2 months: balance €10,000",
        "In 1 month",
        "Fund balance",
        "€9,500",
        "Runway",
        "4.8 mo",
        "Projected fund balance",
        "Target threshold",
        "Target crossing",
        "Coverage tiers",
        "Starter",
        "3 months",
        "€6,000",
        "/ €6,000",
        "Funded",
        "Standard",
        "Target",
        "6 months",
        "€9,000",
        "/ €12,000",
        "75%",
        "Conservative",
        "12 months",
        "€9,000",
        "/ €24,000",
        "38%",
      ]
    `)
  })
  it('Rent vs buy', async () => {
    await play(SCENES, 'Rent vs buy, buying ahead')
    expect(said()).toMatchInlineSnapshot(`
      [
        "Rent vs buy",
        "Rent vs buy assumptions complexity",
        "Simple",
        "Advanced",
        "30-year horizon · Auto-saved",
        "Reset defaults",
        "Search",
        "Activity",
        "Verdict",
        "Buying",
        "Break-even",
        "Year 1",
        "Verdict",
        "Buying",
        "€1,954,570 ahead",
        "Break-even",
        "Year 1",
        "Buying turns cheaper",
        "Rent net cost",
        "€1,986,878",
        "€2,500/mo +3%/yr",
        "Buy net cost",
        "€32,308",
        "€1,146/mo mortgage",
        "Assumptions",
        "Rent scenario",
        "30 yrs",
        "Monthly rent",
        "€",
        "Monthly rent",
        "Monthly rent slider",
        "Rent increase (%/yr)",
        "Invest return (%/yr)",
        "Time horizon",
        "Time horizon",
        "yrs",
        "Time horizon slider",
        "Buy scenario",
        "20% down",
        "Home price",
        "€",
        "Home price",
        "Home price slider",
        "Down payment",
        "€",
        "Down payment",
        "Down payment slider",
        "Interest rate (%)",
        "Loan term (yrs)",
        "Home value growth (%/yr)",
        "Ownership costs (tax, insurance, maintenance, HOA)",
        "Cumulative net cost",
        "About Cumulative net cost",
        "Lower is better",
        "Rent vs buy chart metric",
        "Net cost",
        "Total cash paid",
        "Equity vs. invested",
        "Buying leaves you €1,954,570 ahead after 30 years. Break-even occurs at year 1.",
        "Rent versus buy comparison chart",
        "€0",
        "€600k",
        "€1.2M",
        "€1.8M",
        "€2.4M",
        "Yr 1",
        "Yr 5",
        "Yr 8",
        "Yr 12",
        "Yr 16",
        "Yr 19",
        "Yr 23",
        "Yr 26",
        "Yr 30",
        "Rent €1.99M",
        "Buy €32k",
        "Break-even · Yr 1",
        "Year 1: Buy €10,123, Rent €25,800",
        "Year 2: Buy €19,804, Rent €52,672",
        "Year 3: Buy €29,028, Rent €80,717",
        "Year 10",
        "Buy",
        "€79,402",
        "Rent",
        "€320,285",
        "Buying ahead",
        "€240,883",
        "Buying net cost",
        "Renting net cost",
        "Buying ahead",
        "Break-even year",
        "From year 1, buying becomes cheaper than renting.",
        "Home equity of €728,179 beats the renter's investments of -€1,226,391.",
        "Rent scenario (30 years)",
        "Total rent paid",
        "€1,427,262",
        "Investments at the end",
        "-€1,226,391",
        "Net cost",
        "€1,986,878",
        "Buy scenario (30 years)",
        "Mortgage + holding costs",
        "€700,487",
        "Home equity at the end",
        "€728,179",
        "Net cost",
        "€32,308",
      ]
    `)
  })

  it('Compound interest, as its plan changes', async () => {
    expect(await whatElseIsSaid(COMPOUND, sentences)).toMatchInlineSnapshot(`
      {
        "a loss": [
          "15 yrs at -5.0%",
          "-46.8% of balance",
          "Zero return",
          "Projected balance reaches €68,121 after 15 years, with €100,000 contributed and -€31,879 in interest.",
          "Yr 10 · €53k",
          "Year 1: balance €15,376, contributed €16,000",
          "Year 2: balance €20,489, contributed €22,000",
          "Year 5",
          "Loss",
          "-5.0% return",
        ],
        "advanced, with inflation taken off": [
          "Quarterly compounding · Real (2.5% inf)",
          "46.0% of balance",
          "Compounding",
          "Monthly (12/yr)",
          "Quarterly (4/yr)",
          "Annually (1/yr)",
          "Inflation (%)",
          "Projected balance reaches €127,965 after 15 years, with €69,047 contributed and +€58,918 in interest.",
          "Yr 10 · €83k",
          "Year 1: balance €16,466, contributed €15,610",
          "Year 2: balance €23,082, contributed €20,940",
        ],
        "compounded once a year": [
          "Annual compounding · Nominal",
          "43.9% of balance",
          "Compounding",
          "Monthly (12/yr)",
          "Quarterly (4/yr)",
          "Annually (1/yr)",
          "Inflation (%)",
          "Projected balance reaches €178,364 after 15 years, with €100,000 contributed and +€78,364 in interest.",
          "Yr 10 · €103k",
          "Year 1: balance €16,700, contributed €16,000",
          "Year 2: balance €23,869, contributed €22,000",
        ],
        "millions": [
          "€2.50M + €500/mo",
          "64.4% of balance",
          "Projected balance reaches €7,280,848 after 15 years, with €2,590,000 contributed and +€4,690,848 in interest.",
          "Yr 11 · Growth > paid",
          "Year 0: balance €2,500,000, contributed €2,500,000",
          "Year 1: balance €2,686,921, contributed €2,506,000",
          "Year 2: balance €2,887,356, contributed €2,512,000",
        ],
        "millions, on a phone": [
          "€2.50M + €500/mo",
          "64.4% of balance",
          "Projected balance reaches €7,280,848 after 15 years, with €2,590,000 contributed and +€4,690,848 in interest.",
          "Yr 5",
          "Yr 10",
          "Yr 11 · >50% growth",
          "Year 0: balance €2,500,000, contributed €2,500,000",
          "Year 1: balance €2,686,921, contributed €2,506,000",
          "Year 2: balance €2,887,356, contributed €2,512,000",
        ],
        "no return, without the bands": [
          "15 yrs at 0.0%",
          "0.0% of balance",
          "Zero return",
          "Projected balance reaches €100,000 after 15 years, with €100,000 contributed and €0 in interest.",
          "Yr 10 · €70k",
          "Year 1: balance €16,000, contributed €16,000",
          "Year 2: balance €22,000, contributed €22,000",
          "0.0% return",
        ],
        "one year": [
          "1 yr at 7.0%",
          "5.4% of balance",
          "yr",
          "Projected balance reaches €16,919 after 1 year, with €16,000 contributed and +€919 in interest.",
          "Yr 1",
        ],
      }
    `)
  })
  it('Emergency fund, as the money changes', async () => {
    expect(await whatElseIsSaid(FUND, sentences)).toMatchInlineSnapshot(`
      {
        "a fund on its way, further on": [
          "In 4 months",
          "5.5 mo",
        ],
        "a great deal to go": [
          "Simulated · Custom values",
          "0.1 mo",
          "€891k left",
          "0.1 mo",
          "Simulated",
          "€891k left",
          "Target €900,000",
          "Reaches 6 mo in 1782 mo",
          "Current cash covers 0.1 months. Saving €500/mo closes the €891,000 gap in 1782 months.",
          "Emergency runway covers 0.1 mo toward your 6-month target of €900,000.",
          "Target 6m (€900,000)",
          "Current cash covers 0.1 months. Saving €500/mo closes the €891,000 gap in 1782 months.",
          "+24m",
          "+36m",
          "/ €450,000",
          "/ €900,000",
          "/ €1,800,000",
        ],
        "funded": [
          "9.0 mo",
          "Target met",
          "9.0 mo",
          "Target met",
          "Target €6,000",
          "Fully funded",
          "Your €9,000 covers 9.0 months, clearing your 6-month target.",
          "Emergency runway covers 9.0 mo toward your 6-month target of €6,000.",
          "Target 6m (€6,000)",
          "Your €9,000 covers 9.0 months, clearing your 6-month target.",
          "/ €3,000",
        ],
        "nine months wanted": [
          "€9,000 left",
          "Target 9 mo",
          "€9,000 left",
          "Target €18,000",
          "Reaches 9 mo in 18 mo",
          "Current cash covers 4.5 months. Saving €500/mo closes the €9,000 gap in 18 months.",
          "Emergency runway covers 4.5 mo toward your 9-month target of €18,000.",
          "Target 9m (€18,000)",
          "Current cash covers 4.5 months. Saving €500/mo closes the €9,000 gap in 18 months.",
          "+18m",
          "+24m",
          "9m goal",
          "Goal in 18 mo",
        ],
        "no connection": [
          "From profile ·",
          "–",
          "Not loaded",
          "–",
          "–",
          "Your spending and savings didn't load. You're offline. Reconnect and try again.",
          "Retry",
          "–",
          "Not loaded",
          "–",
          "Not loaded",
          "–",
          "Not loaded",
          "Target €0",
          "Enter monthly expenses",
          "Enter your monthly expenses to measure emergency runway and funding targets.",
          "Emergency runway covers 0.0 mo toward your 6-month target of €0.",
          "Target 6m (€0)",
          "Enter your monthly expenses to measure emergency runway and funding targets.",
          "+18m",
          "Today: balance €0",
          "In 1 month: balance €500",
          "In 2 months: balance €1,000",
          "/ €0",
          "/ €0",
          "/ €0",
        ],
        "not read": [
          "From profile ·",
          "–",
          "Not loaded",
          "–",
          "–",
          "Your spending and savings didn't load. Try again in a moment.",
          "Retry",
          "–",
          "Not loaded",
          "–",
          "Not loaded",
          "–",
          "Not loaded",
          "Target €0",
          "Enter monthly expenses",
          "Enter your monthly expenses to measure emergency runway and funding targets.",
          "Emergency runway covers 0.0 mo toward your 6-month target of €0.",
          "Target 6m (€0)",
          "Enter your monthly expenses to measure emergency runway and funding targets.",
          "+18m",
          "Today: balance €0",
          "In 1 month: balance €500",
          "In 2 months: balance €1,000",
          "/ €0",
          "/ €0",
          "/ €0",
        ],
        "nothing at all": [
          "From profile · No full month yet",
          "0.0 mo",
          "Set monthly spend",
          "0.0 mo",
          "No full month yet",
          "Set monthly spend",
          "Target €0",
          "Enter monthly expenses",
          "Enter your monthly expenses to measure emergency runway and funding targets.",
          "Emergency runway covers 0.0 mo toward your 6-month target of €0.",
          "Target 6m (€0)",
          "Enter your monthly expenses to measure emergency runway and funding targets.",
          "+18m",
          "Today: balance €0",
          "In 1 month: balance €500",
          "In 2 months: balance €1,000",
          "/ €0",
          "/ €0",
          "/ €0",
        ],
        "nothing saved a month": [
          "Add top-up to project",
          "Current cash covers 4.5 months. Saving €0/mo closes the €3,000 gap.",
          "Current cash covers 4.5 months. Saving €0/mo closes the €3,000 gap.",
          "+18m",
          "In 1 month: balance €9,000",
          "In 2 months: balance €9,000",
        ],
        "nothing spent": [
          "From profile · No full month yet",
          "No spend",
          "Set monthly spend",
          "No spend",
          "No full month yet",
          "Set monthly spend",
          "Target €0",
          "Enter monthly expenses",
          "Enter your monthly expenses to measure emergency runway and funding targets.",
          "Emergency runway covers No spend toward your 6-month target of €0.",
          "Target 6m (€0)",
          "Enter your monthly expenses to measure emergency runway and funding targets.",
          "+18m",
          "No spend",
          "/ €0",
          "/ €0",
          "/ €0",
        ],
        "one month away": [
          "5.8 mo",
          "€400 left",
          "5.8 mo",
          "€400 left",
          "Reaches 6 mo in 1 mo",
          "Current cash covers 5.8 months. Saving €500/mo closes the €400 gap in 1 month.",
          "Emergency runway covers 5.8 mo toward your 6-month target of €12,000.",
          "Current cash covers 5.8 months. Saving €500/mo closes the €400 gap in 1 month.",
          "Goal in 1 mo",
          "Today: balance €11,600",
          "In 1 month: balance €12,100",
          "In 2 months: balance €12,600",
        ],
        "one month of figures": [
          "From profile · 1 mo expense avg",
          "1 mo avg",
        ],
        "overdrawn": [
          "-0.3 mo",
          "€6,300 left",
          "-0.3 mo",
          "€6,300 left",
          "Target €6,000",
          "Reaches 6 mo in 13 mo",
          "Your savings are overdrawn by €300. Saving €500/mo closes the €6,300 gap in 13 months.",
          "Emergency runway covers -0.3 mo toward your 6-month target of €6,000.",
          "Target 6m (€6,000)",
          "Your savings are overdrawn by €300. Saving €500/mo closes the €6,300 gap in 13 months.",
          "+18m",
          "Goal in 13 mo",
          "Today: balance -€300",
          "In 1 month: balance €200",
          "In 2 months: balance €700",
          "/ €3,000",
        ],
        "overdrawn, a month from its target": [
          "-0.3 mo",
          "€6,300 left",
          "-0.3 mo",
          "€6,300 left",
          "Target €6,000",
          "Reaches 6 mo in 1 mo",
          "Your savings are overdrawn by €300. Saving €20,000/mo closes the €6,300 gap in 1 month.",
          "Emergency runway covers -0.3 mo toward your 6-month target of €6,000.",
          "Target 6m (€6,000)",
          "Your savings are overdrawn by €300. Saving €20,000/mo closes the €6,300 gap in 1 month.",
          "Goal in 1 mo",
          "Today: balance -€300",
          "In 1 month: balance €19,700",
          "In 2 months: balance €39,700",
          "/ €3,000",
        ],
        "overdrawn, and nothing spent": [
          "From profile · 1 mo expense avg",
          "0.0 mo",
          "Set monthly spend",
          "0.0 mo",
          "1 mo avg",
          "Set monthly spend",
          "Target €0",
          "Enter monthly expenses",
          "Enter your monthly expenses to measure emergency runway and funding targets.",
          "Emergency runway covers 0.0 mo toward your 6-month target of €0.",
          "Target 6m (€0)",
          "Enter your monthly expenses to measure emergency runway and funding targets.",
          "+18m",
          "Today: balance -€300",
          "In 1 month: balance €200",
          "In 2 months: balance €700",
          "/ €0",
          "/ €0",
          "/ €0",
        ],
        "overdrawn, with nothing saved": [
          "-0.3 mo",
          "€6,300 left",
          "-0.3 mo",
          "€6,300 left",
          "Target €6,000",
          "Add top-up to project",
          "Your savings are overdrawn by €300. Saving €0/mo closes the €6,300 gap.",
          "Emergency runway covers -0.3 mo toward your 6-month target of €6,000.",
          "Target 6m (€6,000)",
          "Your savings are overdrawn by €300. Saving €0/mo closes the €6,300 gap.",
          "+18m",
          "Today: balance -€300",
          "In 1 month: balance -€300",
          "In 2 months: balance -€300",
          "/ €3,000",
        ],
        "still being read": [
          "From profile ·",
          "–",
          "–",
        ],
        "three months wanted, and more than put by": [
          "9.0 mo",
          "Target met",
          "9.0 mo",
          "Target 3 mo",
          "Target met",
          "Target €3,000",
          "Fully funded",
          "Your €9,000 covers 9.0 months, clearing your 3-month target.",
          "Emergency runway covers 9.0 mo toward your 3-month target of €3,000.",
          "Target 3m (€3,000)",
          "Your €9,000 covers 9.0 months, clearing your 3-month target.",
          "3m goal",
          "/ €3,000",
        ],
        "today": [
          "Today",
        ],
        "typed over": [
          "Simulated · Custom values",
          "4.3 mo",
          "€3,600 left",
          "4.3 mo",
          "Simulated",
          "€3,600 left",
          "Target €12,600",
          "Reaches 6 mo in 8 mo",
          "Current cash covers 4.3 months. Saving €500/mo closes the €3,600 gap in 8 months.",
          "Emergency runway covers 4.3 mo toward your 6-month target of €12,600.",
          "Target 6m (€12,600)",
          "Current cash covers 4.3 months. Saving €500/mo closes the €3,600 gap in 8 months.",
          "Goal in 8 mo",
          "/ €6,300",
          "/ €12,600",
          "/ €25,200",
        ],
      }
    `)
  })
  it('Rent vs buy, as its terms change', async () => {
    expect(await whatElseIsSaid(RENT, sentences)).toMatchInlineSnapshot(`
      {
        "advanced, on a phone": [
          "Renting",
          "Not reached",
          "Renting",
          "€67,577 ahead",
          "Not reached",
          "Over 30 years",
          "€1,200/mo +3%/yr",
          "Annual property tax",
          "Annual insurance",
          "Maintenance (%/yr)",
          "Monthly HOA",
          "Renting leaves you €67,577 ahead after 30 years. Break-even is not reached within 30 years.",
          "Yr 11",
          "Yr 20",
          "Rent -€35k",
          "Year 1: Buy €10,123, Rent €10,200",
          "Year 2: Buy €19,804, Rent €19,912",
          "Year 3: Buy €29,028, Rent €29,113",
          "Renting ahead",
          "Renting leaves you ahead at the end of this 30-year horizon.",
          "Why renting comes out ahead",
        ],
        "buying ahead within a year": [
          "1-year horizon · Auto-saved",
          "€93,677 ahead",
          "€9,000/mo +3%/yr",
          "1 yr",
          "yr",
          "Buying leaves you €93,677 ahead after 1 year. Break-even occurs at year 1.",
          "Rent €104k",
          "Buy €10k",
          "Year 1: Buy €10,123, Rent €103,800",
          "Home equity of €73,226 beats the renter's investments of -€20,450.",
          "Rent scenario (1 year)",
          "Buy scenario (1 year)",
        ],
        "one year": [
          "1-year horizon · Auto-saved",
          "€77 ahead",
          "€1,200/mo +3%/yr",
          "1 yr",
          "yr",
          "Buying leaves you €77 ahead after 1 year. Break-even occurs at year 1.",
          "Rent €10k",
          "Buy €10k",
          "Year 1: Buy €10,123, Rent €10,200",
          "Home equity of €73,226 beats the renter's investments of €73,150.",
          "Rent scenario (1 year)",
          "Buy scenario (1 year)",
        ],
        "renting ahead": [
          "Renting",
          "Not reached",
          "Renting",
          "€845,326 ahead",
          "Not reached",
          "Over 30 years",
          "€700/mo +3%/yr",
          "Renting leaves you €845,326 ahead after 30 years. Break-even is not reached within 30 years.",
          "Rent -€813k",
          "Year 1: Buy €10,123, Rent €4,200",
          "Year 2: Buy €19,804, Rent €7,312",
          "Year 3: Buy €29,028, Rent €9,266",
          "Renting ahead",
          "Renting ahead",
          "Renting leaves you ahead at the end of this 30-year horizon.",
          "Why renting comes out ahead",
        ],
        "renting ahead within a year": [
          "1-year horizon · Auto-saved",
          "Renting",
          "Not reached",
          "Renting",
          "€13,123 ahead",
          "Not reached",
          "Over 1 year",
          "€100/mo +3%/yr",
          "1 yr",
          "yr",
          "Renting leaves you €13,123 ahead after 1 year. Break-even is not reached within 1 year.",
          "Rent -€3k",
          "Buy €10k",
          "Year 1: Buy €10,123, Rent -€3,000",
          "Renting ahead",
          "Renting leaves you ahead at the end of this 1-year horizon.",
          "Why renting comes out ahead",
          "Rent scenario (1 year)",
          "Buy scenario (1 year)",
        ],
        "what each owns": [
          "Renting",
          "Not reached",
          "Renting",
          "€67,577 ahead",
          "Not reached",
          "Over 30 years",
          "€1,200/mo +3%/yr",
          "Higher is better",
          "Renting leaves you €67,577 ahead after 30 years. Break-even is not reached within 30 years.",
          "Invested €796k",
          "Equity €728k",
          "Year 1: Equity €73,226, Invested €73,150",
          "Year 2: Equity €86,895, Invested €86,788",
          "Year 3: Equity €101,021, Invested €100,935",
          "Year 3",
          "Equity",
          "Invested",
          "Home value minus loan owed",
          "Renter's investments",
          "Renting ahead",
          "Renting leaves you ahead at the end of this 30-year horizon.",
          "Why renting comes out ahead",
        ],
        "what was paid": [
          "Renting",
          "Not reached",
          "Renting",
          "€67,577 ahead",
          "Not reached",
          "Over 30 years",
          "€1,200/mo +3%/yr",
          "Renting leaves you €67,577 ahead after 30 years. Break-even is not reached within 30 years.",
          "Rent €685k",
          "Buy €700k",
          "Year 1: Buy paid €23,350, Rent paid €14,400",
          "Year 2: Buy paid €46,699, Rent paid €29,232",
          "Year 3: Buy paid €70,049, Rent paid €44,509",
          "Year 3",
          "Buy paid",
          "Rent paid",
          "Buying cash paid",
          "Renting cash paid",
          "Renting ahead",
          "Renting leaves you ahead at the end of this 30-year horizon.",
          "Why renting comes out ahead",
        ],
      }
    `)
  })

  it('what a slider reads aloud, and what a row of the comparison holds', async () => {
    await play(SCENES, 'Compound interest, a loss')
    const of = (name: string) =>
      [...stage().querySelectorAll(`[${name}]`)].map((element) => element.getAttribute(name))
    expect(of('aria-valuetext')).toMatchInlineSnapshot(`
      [
        "€10,000",
        "€500",
        "-5%",
        "15 yrs",
      ]
    `)
    await fill('compound-rate-input', '3.75')
    expect(of('aria-valuetext')[2]).toBe('3.75%')
    await fill('compound-rate-input', '-5')
    expect(of('title').slice(-4)).toMatchInlineSnapshot(`
      [
        "Contributions €100,000 / interest -€31,879",
        "Contributions €100,000 / interest +€41,248",
        "Contributions €100,000 / interest +€69,950",
        "Contributions €100,000 / interest +€106,088",
      ]
    `)
  })

  it('marks the year buying breaks even, and no year when it never does', async () => {
    const marks = () => byId('break-even-value').querySelectorAll('[aria-hidden]').length
    await play(SCENES, 'Rent vs buy, buying ahead')
    expect(marks()).toBe(1)
    strike()
    await play(SCENES, 'Rent vs buy, renting ahead within a year')
    expect(marks()).toBe(0)
    await fill('down-payment-input', '-300')
    expect(stage().textContent).toContain('0% down')
    expect(stage().textContent).not.toContain('-0% down')
  })

  it('what the tips say', async () => {
    const tips: string[] = []
    for (const [calculator, scene] of [
      ['Compound interest', 'a plan'],
      ['Emergency fund', 'a fund on its way'],
      ['Rent vs buy', 'buying ahead'],
      ['Rent vs buy', 'what was paid'],
      ['Rent vs buy', 'what each owns'],
      ['Rent vs buy', 'renting ahead'],
    ]) {
      strike()
      await play(SCENES, `${calculator}, ${scene}`)
      const about = scene === 'renting ahead' ? '[aria-label^="Why "]' : '[aria-label^="About "]'
      await click(about)
      tips.push(document.querySelector('[role="tooltip"]')!.textContent)
      await click(about)
    }
    expect(tips).toMatchInlineSnapshot(`
      [
        "Every row uses the same deposit and monthly saving. Only the return rate changes.",
        "Pre-filled from your savings accounts and what you spend in an average month, over up to 12 full months, as Progress counts it.",
        "Net cost is the cash paid minus what you own at the end, so it can drop below zero. Break-even marks the year buying moves ahead for good.",
        "Total cumulative cash outflow for ownership (mortgage, tax, insurance, maintenance, HOA) vs. rent.",
        "What each side owns: the home at its grown value minus the loan, against the down payment and each year's cost difference invested at your return rate. The higher line wins.",
        "Investing the down payment and the yearly cost difference grows to more than the home equity. A higher home value growth or a lower return changes that.",
      ]
    `)
  })
})
