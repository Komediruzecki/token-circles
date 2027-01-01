/**
 * Every text of the example month, word for word, and none of them left in English when the page is in
 * another language: its steps, the ring while it turns, what the car answers, the offer with each
 * choice, and the button on the Dashboard that opens it. What it does is firstMonth.test.tsx's.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  click,
  draw,
  noPlainWordIsLeft,
  play,
  press,
  setTheStage,
  settle,
  stage,
  type,
  whatElseIsSaid,
  words,
} from '../../../__tests__/scenes'
import { setCurrentProfile, setLoading, setProfiles } from '../../../core/appStore'
import { DEMO_PROFILE_NAME } from '../../../core/demoMode'
import { toasts } from '../../../core/toastStore'
import FirstMonth from '../FirstMonth'
import { FIRST_MONTH } from '../firstMonth.messages'
import { CAR_PRICE, PAYMENTS } from '../month'
import MonthChip from '../MonthChip'
import { SHOP, STATEMENT } from '../statement'
import { OFFER, STEPS } from '../turn'
import type { Scene } from '../../../__tests__/scenes'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)
// The month's screens don't load, as without a connection.
vi.mock('../../../core/firstMonth', async (real) => ({
  ...(await real<Record<string, unknown>>()),
  openFirstMonth: () => Promise.reject(new TypeError('Failed to fetch')),
}))

setTheStage({ now: new Date('2027-01-01T09:00:00Z') })

const EXAMPLE = { id: 1, name: DEMO_PROFILE_NAME.mid, created_at: '2027-01-01 09:00:00' }
const stillness = (reduced: boolean) => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query.includes('reduced-motion'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}
beforeEach(() => {
  sessionStorage.clear()
  setProfiles([])
  setCurrentProfile(null)
  setLoading(false)
  // Every step is there at once.
  stillness(true)
})

const at = (id: (typeof STEPS)[number]['id']) => STEPS.findIndex((step) => step.id === id)
const month = async (step = 0) => {
  sessionStorage.clear()
  stillness(true)
  await draw(() => <FirstMonth selectProfiles={() => {}} />)
  for (let i = 0; i < step; i++) await press('first-month-next')
}
/** Presses Next, and holds the ring halfway to the next step. */
const turnHalfway = async () => {
  const frames = new Map<number, FrameRequestCallback>()
  let last = 0
  stillness(false)
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    frames.set(++last, run)
    return last
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  await press('first-month-next')
  for (const now of [0, 300]) {
    const due = [...frames.values()]
    frames.clear()
    for (const run of due) run(now)
  }
  await settle()
}
const car = (price: number) => async () => {
  await month(at('car'))
  await type('[data-test-id="first-month-car"]', String(price))
}
const basic = (interval: 'monthly' | 'annual') => async () => {
  await month(OFFER)
  await press('first-month-basic')
  await press(`first-month-${interval}`)
}
const chip = async () => {
  setProfiles([EXAMPLE])
  setCurrentProfile(EXAMPLE as never)
  await draw(() => <MonthChip />)
}

const STEP_SCENES = STEPS.map(({ id }, step): Scene => [id, {}, () => month(step)])
const SCENES: readonly Scene[] = [
  ...STEP_SCENES,
  [
    'the ring on its way to the bills',
    {},
    async () => {
      await month(at('statements'))
      await turnHalfway()
    },
  ],
  [
    'a bill picked',
    {},
    async () => {
      await month(at('bills'))
      await click('[data-test-id="first-month"] li button', 2)
    },
  ],
  ['a car that fits', {}, car(CAR_PRICE.least)],
  ['a car that just fits', {}, car(15_000)],
  ['a car that is too much', {}, car(CAR_PRICE.most)],
  ['Basic by the month', {}, basic('monthly')],
  ['Basic by the year', {}, basic('annual')],
  ...['mail', 'receipts', 'claude'].map((line): Scene => [
    `what Basic adds, opened: ${line}`,
    {},
    async () => {
      await month(OFFER)
      await press(`first-month-line-${line}`)
    },
  ]),
  [
    'an own month, opening',
    { 'GET /api/profiles?counts=0': 'waits' },
    async () => {
      await month(OFFER)
      await press('first-month-go')
    },
  ],
  [
    'an own month that did not open',
    { 'GET /api/profiles?counts=0': [EXAMPLE], 'POST /api/profiles': 500 },
    async () => {
      await month(OFFER)
      await press('first-month-go')
    },
  ],
  ['the button on the Dashboard', {}, chip],
  [
    'the button on the Dashboard, when the month does not load',
    {},
    async () => {
      await chip()
      await press('first-month-open')
    },
  ],
]

/** What is read and heard: the words, and after them what the ring and the car's price say they are at. */
const all = () => [
  ...words(),
  ...[...stage().querySelectorAll('[aria-valuetext]')].map((slider) =>
    slider.getAttribute('aria-valuetext')!
  ),
]

describe('the example month, word for word', () => {
  it('its first step', async () => {
    await play(SCENES, 'start')
    expect(all()).toMatchInlineSnapshot(`
      [
        "An example month",
        "Token Circles",
        "Token Circles",
        "Not now",
        "An example month",
        "Free",
        "See where the money goes.",
        "Day of the month",
        "€2,400",
        "came in",
        "Drag the dot",
        "Salary",
        "1 January",
        "+€2,400.00",
        "Rent",
        "1 January",
        "-€720.00",
        "A file from your bank",
        "Have an account?",
        "Sign in",
        "1 January. €2,400 came in, Drag the dot",
      ]
    `)
  })

  it('what each card of the offer is called, and costs', async () => {
    await play(SCENES, 'offer')
    expect(
      [...stage().querySelectorAll('section > label')].map((card) => words(card).join(' '))
    ).toEqual(['Free €0', 'Basic €3 a month'])
  })

  // Some of them are in the ring for the moment alone that it passes their day.
  it('what the month pays for, by its day', () => {
    expect(PAYMENTS.map(({ day, name }) => `${day} ${FIRST_MONTH.paidFor(name)}`))
      .toMatchInlineSnapshot(`
      [
        "1 Rent",
        "2 Groceries",
        "3 Bakery",
        "4 Fuel",
        "5 Groceries",
        "6 Dinner out",
        "8 Power",
        "9 Groceries",
        "10 Internet",
        "11 Pharmacy",
        "12 Phone",
        "13 Groceries",
        "14 Winter boots",
        "15 Car insurance",
        "16 Lunch out",
        "17 Groceries",
        "18 Tram pass",
        "20 Gym",
        "21 Groceries",
        "22 Music",
        "23 Fuel",
        "24 Films",
        "25 Groceries",
        "26 Dinner out",
        "27 Haircut",
        "28 Groceries",
        "29 Gift",
        "31 Groceries",
      ]
    `)
  })

  // The made-up month and the limits of Basic have more than one of each.
  it('one of each count', () => {
    expect([
      FIRST_MONTH.leftForDays(1),
      FIRST_MONTH.claudeLimit(1),
      FIRST_MONTH.claudeLimitShort(1),
      FIRST_MONTH.answer(1, { amount: '€8.00' }),
    ]).toEqual([
      'left for 1 day',
      'if you use Claude, 1 connection',
      '1 connection',
      '€8.00, in 1 visit.',
    ])
  })

  it("the car's price, in its label as one text", async () => {
    await car(9000)()
    const price = stage().querySelector<HTMLInputElement>('[data-test-id="first-month-car"]')!
    expect(price.labels![0]!.textContent).toBe('A car for €9,000')
  })

  it('in the corner, when the month does not load', async () => {
    await play(SCENES, 'the button on the Dashboard, when the month does not load')
    expect(toasts().map(({ message }) => message)).toEqual([
      "The example month didn't load. Check your connection and try again.",
    ])
  })

  it('what each other state says beside it', async () => {
    expect(await whatElseIsSaid(SCENES, all)).toMatchInlineSnapshot(`
      {
        "Basic by the month": [
          "Back",
          "Now your own month.",
          "€606 kept in January",
          "€606",
          "kept",
          "in January",
          "Plan",
          "€0",
          "Statements, sorted",
          "Every bill on its day",
          "What's left each day",
          "What a car costs",
          "Basic",
          "€3 a month",
          "Price on 10 September 2026: €3",
          "A mail before a bill",
          "up to 500 a month",
          "up to 500 a month",
          "Receipts, photo or PDF",
          "kept on your account, 500 a profile",
          "on your account, 500 a profile",
          "Ask Claude about your money",
          "if you use Claude, 2 connections",
          "2 connections",
          "How to pay",
          "Monthly",
          "Yearly, 2 months free",
          "Renews every month until you cancel.",
          "Everything in Free is in Basic too.",
          "Get Basic for €3 a month",
          "31 January. Now your own month.",
        ],
        "Basic by the year": [
          "Back",
          "Now your own month.",
          "€606 kept in January",
          "€606",
          "kept",
          "in January",
          "Plan",
          "€0",
          "Statements, sorted",
          "Every bill on its day",
          "What's left each day",
          "What a car costs",
          "Basic",
          "€30 a year",
          "Price on 10 September 2026: €30",
          "A mail before a bill",
          "up to 500 a month",
          "up to 500 a month",
          "Receipts, photo or PDF",
          "kept on your account, 500 a profile",
          "on your account, 500 a profile",
          "Ask Claude about your money",
          "if you use Claude, 2 connections",
          "2 connections",
          "How to pay",
          "Monthly",
          "Yearly, 2 months free",
          "Renews every year until you cancel.",
          "Everything in Free is in Basic too.",
          "Get Basic for €30 a year",
          "31 January. Now your own month.",
        ],
        "a bill picked": [
          "6 January",
          "Bills",
          "What do I pay every month?",
          "€32",
          "Internet",
          "on 10 January",
          "€720",
          "Power",
          "€64",
          "Internet",
          "€32",
          "Phone",
          "€18",
          "Car insurance",
          "€46",
          "Gym",
          "€29",
          "Music",
          "€11",
          "Films",
          "€14",
          "Back",
          "A mail before a bill",
          "6 January. Bills. What do I pay every month?",
          "6 January. €32 Internet, on 10 January",
        ],
        "a car that fits": [
          "23 January",
          "Car costs",
          "Can I afford this car?",
          "€250",
          "a month for it",
          "10.4% of your pay",
          "A car for",
          "€5,000",
          "10.4%",
          "15%",
          "20%",
          "The rule of thumb is at most 15 to 20%.",
          "Yes.",
          "With fuel, insurance, service and the value it loses.",
          "Back",
          "What stays",
          "23 January. Car costs. Can I afford this car?",
          "23 January. €250 a month for it, 10.4% of your pay",
          "€5,000",
        ],
        "a car that is too much": [
          "23 January",
          "Car costs",
          "Can I afford this car?",
          "€519",
          "a month for it",
          "21.6% of your pay",
          "A car for",
          "€25,000",
          "21.6%",
          "15%",
          "20%",
          "The rule of thumb is at most 15 to 20%.",
          "Too much.",
          "With fuel, insurance, service and the value it loses.",
          "Back",
          "What stays",
          "23 January. Car costs. Can I afford this car?",
          "23 January. €519 a month for it, 21.6% of your pay",
          "€25,000",
        ],
        "a car that just fits": [
          "23 January",
          "Car costs",
          "Can I afford this car?",
          "€385",
          "a month for it",
          "16.0% of your pay",
          "A car for",
          "€15,000",
          "16.0%",
          "15%",
          "20%",
          "The rule of thumb is at most 15 to 20%.",
          "Just about.",
          "With fuel, insurance, service and the value it loses.",
          "Back",
          "What stays",
          "23 January. Car costs. Can I afford this car?",
          "23 January. €385 a month for it, 16.0% of your pay",
          "€15,000",
        ],
        "an own month that did not open": [
          "Back",
          "Now your own month.",
          "€606 kept in January",
          "€606",
          "kept",
          "in January",
          "Plan",
          "€0",
          "Statements, sorted",
          "Every bill on its day",
          "What's left each day",
          "What a car costs",
          "Basic",
          "€3 a month",
          "Price on 10 September 2026: €3",
          "A mail before a bill",
          "up to 500 a month",
          "up to 500 a month",
          "Receipts, photo or PDF",
          "kept on your account, 500 a profile",
          "on your account, 500 a profile",
          "Ask Claude about your money",
          "if you use Claude, 2 connections",
          "2 connections",
          "How to pay",
          "Monthly",
          "Yearly, 2 months free",
          "No account needed.",
          "Your figures stay in this browser.",
          "Your own month didn't open. Try again.",
          "Start with no account",
          "31 January. Now your own month.",
        ],
        "an own month, opening": [
          "Back",
          "Now your own month.",
          "€606 kept in January",
          "€606",
          "kept",
          "in January",
          "Plan",
          "€0",
          "Statements, sorted",
          "Every bill on its day",
          "What's left each day",
          "What a car costs",
          "Basic",
          "€3 a month",
          "Price on 10 September 2026: €3",
          "A mail before a bill",
          "up to 500 a month",
          "up to 500 a month",
          "Receipts, photo or PDF",
          "kept on your account, 500 a profile",
          "on your account, 500 a profile",
          "Ask Claude about your money",
          "if you use Claude, 2 connections",
          "2 connections",
          "How to pay",
          "Monthly",
          "Yearly, 2 months free",
          "No account needed.",
          "Your figures stay in this browser.",
          "Opening your month…",
          "31 January. Now your own month.",
        ],
        "bills": [
          "6 January",
          "Bills",
          "What do I pay every month?",
          "€934",
          "every month",
          "€11,208 a year",
          "€720",
          "Power",
          "€64",
          "Internet",
          "€32",
          "Phone",
          "€18",
          "Car insurance",
          "€46",
          "Gym",
          "€29",
          "Music",
          "€11",
          "Films",
          "€14",
          "Back",
          "A mail before a bill",
          "6 January. Bills. What do I pay every month?",
          "6 January. €934 every month, €11,208 a year",
        ],
        "car": [
          "23 January",
          "Car costs",
          "Can I afford this car?",
          "€304",
          "a month for it",
          "12.7% of your pay",
          "A car for",
          "€9,000",
          "12.7%",
          "15%",
          "20%",
          "The rule of thumb is at most 15 to 20%.",
          "Yes.",
          "With fuel, insurance, service and the value it loses.",
          "Back",
          "What stays",
          "23 January. Car costs. Can I afford this car?",
          "23 January. €304 a month for it, 12.7% of your pay",
          "€9,000",
        ],
        "kept": [
          "31 January",
          "Kept each month",
          "This is yours.",
          "€606",
          "kept",
          "in January",
          "€310",
          "Aug",
          "€455",
          "Sep",
          "€120",
          "Oct",
          "€540",
          "Nov",
          "€265",
          "Dec",
          "€606",
          "Jan",
          "Back",
          "Your own month",
          "31 January. Kept each month. This is yours.",
          "31 January. €606 kept, in January",
        ],
        "left": [
          "18 January",
          "Budgets",
          "What's left?",
          "€1,024",
          "left for 13 days",
          "about €78 a day",
          "Bills",
          "€880 of €934",
          "Groceries",
          "€274 of €420",
          "Transport",
          "€66 of €130",
          "Eating out",
          "€54 of €120",
          "Back",
          "A car",
          "18 January. Budgets. What's left?",
          "18 January. €1,024 left for 13 days, about €78 a day",
        ],
        "mail": [
          "9 January",
          "Reminder mail",
          "Paid, in Basic",
          "Internet is due tomorrow.",
          "€1,364",
          "left of €2,400",
          "Day 9 of 31",
          "Token Circles, 9 January",
          "Internet: €32.00, due tomorrow.",
          "Internet",
          "10 January",
          "-€32.00",
          "Back",
          "What's left",
          "9 January. Reminder mail. Internet is due tomorrow.",
          "9 January. €1,364 left of €2,400, Day 9 of 31",
        ],
        "offer": [
          "Back",
          "Now your own month.",
          "€606 kept in January",
          "€606",
          "kept",
          "in January",
          "Plan",
          "€0",
          "Statements, sorted",
          "Every bill on its day",
          "What's left each day",
          "What a car costs",
          "Basic",
          "€3 a month",
          "Price on 10 September 2026: €3",
          "A mail before a bill",
          "up to 500 a month",
          "up to 500 a month",
          "Receipts, photo or PDF",
          "kept on your account, 500 a profile",
          "on your account, 500 a profile",
          "Ask Claude about your money",
          "if you use Claude, 2 connections",
          "2 connections",
          "How to pay",
          "Monthly",
          "Yearly, 2 months free",
          "No account needed.",
          "Your figures stay in this browser.",
          "Start with no account",
          "31 January. Now your own month.",
        ],
        "statements": [
          "4 January",
          "Statements",
          "A file from your bank, sorted.",
          "€1,571",
          "left of €2,400",
          "Day 4 of 31",
          "02.01 GREEN MARKET 0231    -54,20",
          "Groceries",
          "-€54.20",
          "03.01 CORNER BAKERY 12      -6,40",
          "Eating out",
          "-€6.40",
          "04.01 STATION 88 PUMP 3    -48,00",
          "Fuel",
          "-€48.00",
          "Export a CSV or Excel file from your bank's app: Revolut, Erste, PBZ, N26, Wise and more.",
          "Back",
          "Your bills",
          "4 January. Statements. A file from your bank, sorted.",
          "4 January. €1,571 left of €2,400, Day 4 of 31",
        ],
        "the button on the Dashboard": [
          "Show me a month",
          "Hide "Show me a month"",
        ],
        "the button on the Dashboard, when the month does not load": [
          "Show me a month",
          "Hide "Show me a month"",
        ],
        "the ring on its way to the bills": [
          "4 January",
          "Statements",
          "A file from your bank, sorted.",
          "€1,476",
          "left of €2,400",
          "Dinner out -€34.50",
          "02.01 GREEN MARKET 0231    -54,20",
          "Groceries",
          "-€54.20",
          "03.01 CORNER BAKERY 12      -6,40",
          "Eating out",
          "-€6.40",
          "04.01 STATION 88 PUMP 3    -48,00",
          "Fuel",
          "-€48.00",
          "Export a CSV or Excel file from your bank's app: Revolut, Erste, PBZ, N26, Wise and more.",
          "Back",
          "Your bills",
          "4 January. Statements. A file from your bank, sorted.",
          "6 January. €1,476 left of €2,400, Dinner out -€34.50",
        ],
        "what Basic adds, opened: claude": [
          "Back",
          "Now your own month.",
          "€606 kept in January",
          "€606",
          "kept",
          "in January",
          "Plan",
          "€0",
          "Statements, sorted",
          "Every bill on its day",
          "What's left each day",
          "What a car costs",
          "Basic",
          "€3 a month",
          "Price on 10 September 2026: €3",
          "A mail before a bill",
          "up to 500 a month",
          "up to 500 a month",
          "Receipts, photo or PDF",
          "kept on your account, 500 a profile",
          "on your account, 500 a profile",
          "Ask Claude about your money",
          "if you use Claude, 2 connections",
          "2 connections",
          "What did eating out cost me in January?",
          "€95.40, in 4 visits.",
          "From your own entries",
          "How to pay",
          "Monthly",
          "Yearly, 2 months free",
          "No account needed.",
          "Your figures stay in this browser.",
          "Start with no account",
          "31 January. Now your own month.",
        ],
        "what Basic adds, opened: mail": [
          "Back",
          "Now your own month.",
          "€606 kept in January",
          "€606",
          "kept",
          "in January",
          "Plan",
          "€0",
          "Statements, sorted",
          "Every bill on its day",
          "What's left each day",
          "What a car costs",
          "Basic",
          "€3 a month",
          "Price on 10 September 2026: €3",
          "A mail before a bill",
          "up to 500 a month",
          "up to 500 a month",
          "Token Circles, 9 January",
          "Internet: €32.00, due tomorrow.",
          "Receipts, photo or PDF",
          "kept on your account, 500 a profile",
          "on your account, 500 a profile",
          "Ask Claude about your money",
          "if you use Claude, 2 connections",
          "2 connections",
          "How to pay",
          "Monthly",
          "Yearly, 2 months free",
          "No account needed.",
          "Your figures stay in this browser.",
          "Start with no account",
          "31 January. Now your own month.",
        ],
        "what Basic adds, opened: receipts": [
          "Back",
          "Now your own month.",
          "€606 kept in January",
          "€606",
          "kept",
          "in January",
          "Plan",
          "€0",
          "Statements, sorted",
          "Every bill on its day",
          "What's left each day",
          "What a car costs",
          "Basic",
          "€3 a month",
          "Price on 10 September 2026: €3",
          "A mail before a bill",
          "up to 500 a month",
          "up to 500 a month",
          "Receipts, photo or PDF",
          "kept on your account, 500 a profile",
          "on your account, 500 a profile",
          "Winter boots",
          "14 January",
          "-€89.00",
          "Receipt",
          "NORTH SHOES",
          "Boots 42",
          "€89.00",
          "VAT 25%",
          "€17.80",
          "Total",
          "€89.00",
          "Ask Claude about your money",
          "if you use Claude, 2 connections",
          "2 connections",
          "How to pay",
          "Monthly",
          "Yearly, 2 months free",
          "No account needed.",
          "Your figures stay in this browser.",
          "Start with no account",
          "31 January. Now your own month.",
        ],
      }
    `)
  })
})

noPlainWordIsLeft(SCENES, ['Token Circles', SHOP, ...STATEMENT.map(({ raw }) => raw)])
