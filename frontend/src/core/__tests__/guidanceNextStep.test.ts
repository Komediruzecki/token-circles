/**
 * Your next step (shared/guidance/nextStep.ts): Getting started's first step until a year is on
 * file, then the current circle's first check not met, with "Then:" the next two. A check not
 * known is asked or read again, never advised, and the free-money question waits while the
 * benchmarks gate is closed.
 */
import { describe, expect, it } from 'vitest'
import { factsAnswersOf, readAnswers } from '../../../../shared/guidance/answers'
import { regionName } from '../../../../shared/guidance/cards'
import { placeCircle } from '../../../../shared/guidance/circles'
import { EXPENSIVE_DEBT_NOTE, guidanceFacts } from '../../../../shared/guidance/facts'
import {
  nextStepOf,
  nextStepOnceHidden,
  stepCircleName,
  thenLine,
} from '../../../../shared/guidance/nextStep'
import { REGIONS } from '../../../../shared/guidance/region'
import { orientationSteps } from '../../../../shared/orientation'
import { BASE_FACTS as base, facts, words } from './guidanceFixtures'
import type { PlaceOptions } from '../../../../shared/guidance/circles'
import type { Debt, FactsEntry, GuidanceFacts } from '../../../../shared/guidance/facts'
import type { OrientationFacts } from '../../../../shared/orientation'

const debt = (over: Partial<Debt>): Debt => ({
  kind: 'card',
  id: 3,
  name: 'Visa',
  owed: 400,
  rate: 19.9,
  payment: 50,
  carried: true,
  expensive: true,
  ...over,
})

/** Getting started's steps for seven months on file, 30 of 200 entries unsorted, 15 days put by. */
const ORIENTATION: OrientationFacts = {
  today: '2026-10-15',
  trackedMonthsInYear: 7,
  subscriptionsSpotted: 0,
  billsSpotted: 0,
  entries: 200,
  uncategorised: 30,
  topUnbudgeted: null,
  heavyMonth: null,
  loans: 0,
  cushionMonths: 0.5,
  cushionAgainst: 'needs',
}

function step(f: GuidanceFacts, options: PlaceOptions = {}, orientation = null as never) {
  return nextStepOf({ placement: placeCircle(f, options), facts: f, orientation, words })
}

describe('before a year is on file', () => {
  it("takes Getting started's first step, and its next two as Then", () => {
    const seven = facts({ monthsInYear: 7, firm: false })
    const next = nextStepOf({
      placement: placeCircle(seven),
      facts: seven,
      orientation: orientationSteps(ORIENTATION),
      words,
    })
    expect(next).toEqual({
      id: 'import-year',
      circle: 1,
      title: 'Import the rest of your year',
      why: '7 of 12 months tracked. A month counts once it holds 3 entries.',
      // In Clear picture's view, the key figure says the months and the check how one counts.
      whyHere: '5 months to go.',
      // Getting started's link: the Bank Imports tab (review M4).
      action: { kind: 'open', hash: '#import/bank', label: 'Open Import' },
      meter: { kind: 'cells', on: 7, left: '7 of 12 months on file', right: 'A year' },
      then: 'After this: sort the 30 entries without a category and build a one-month cushion.',
      fine: null,
      article: 'bank-year',
    })
    expect(stepCircleName(next)).toBe('Clear picture')
  })

  // Review M14: Hide on Getting started put Your next step in its place, leading with the step the
  // hidden card had just led with.
  it("takes Getting started's next step once the card is hidden, while it has one", () => {
    const seven = facts({ monthsInYear: 7, firm: false })
    const input = { placement: placeCircle(seven), facts: seven, words }
    const hidden = nextStepOnceHidden({ ...input, orientation: orientationSteps(ORIENTATION) })
    expect(hidden).toMatchObject({
      id: 'sort-uncategorised',
      title: 'Sort the 30 entries without a category',
      then: 'After this: build a one-month cushion.',
    })
    // One step on the list: it is the step, since there is no other to take.
    const [year] = orientationSteps(ORIENTATION)
    expect(nextStepOnceHidden({ ...input, orientation: [year] }).id).toBe('import-year')
    // A year on file: Getting started is not shown, so nothing is skipped.
    const year12 = facts()
    expect(
      nextStepOnceHidden({
        placement: placeCircle(year12),
        facts: year12,
        words,
        orientation: null,
      })
    ).toEqual(
      nextStepOf({ placement: placeCircle(year12), facts: year12, words, orientation: null })
    )
  })

  it('reads the circles when Getting started has no steps to give', () => {
    const seven = facts({ monthsInYear: 7, firm: false })
    expect(step(seven)).toMatchObject({
      id: 'year-on-file',
      title: 'Import the rest of your year',
      whyHere: '5 months to go.',
      meter: { kind: 'cells', on: 7 },
    })
    expect(step(facts({ monthsInYear: 11, firm: false })).whyHere).toBe('1 month to go.')
    const none = facts({
      months: [],
      monthsInYear: 0,
      firm: false,
      averaged: false,
      sortedShare: null,
    })
    expect(step(none)).toMatchObject({
      id: 'year-on-file',
      title: 'Import a year of statements',
      why: '0 of 12 months tracked. A month counts once it holds 3 entries.',
    })
  })
})

describe('once a year is on file', () => {
  it('names the first check not met, and the next two as Then', () => {
    expect(step(base)).toEqual({
      id: 'solid-cushion',
      circle: 4,
      title: 'Grow your cushion to three months',
      why: '€2,000 to go: €4,000 you can reach, against €2,000 needed a month.',
      // In Solid ground's view, Your numbers has the inputs: the step keeps the gap.
      whyHere: '€2,000 to go.',
      action: { kind: 'open', hash: '#goals', label: 'Open Goals' },
      meter: { kind: 'bar', share: 2 / 3, left: '2 months', right: '3 months' },
      then: 'After this: grow your cushion to six months and keep €30 more a month.',
      fine: null,
    })
  })

  it('sorts the entries without a category, short of 90%', () => {
    const next = step(facts({ sortedShare: 89.96 }))
    expect(next).toMatchObject({
      id: 'sorted',
      circle: 1,
      title: 'Sort the entries without a category',
      why: '89% of your spending has a category; Clear picture needs 90%.',
      whyHere: 'Another 1% of your spending to sort.',
      action: { kind: 'open', hash: '#transactions?uncategorised=1', label: 'Open Transactions' },
      meter: { kind: 'bar', left: '89% sorted', right: '90%' },
    })
    // Never drawn full while the check is not met.
    const meter = next.meter
    expect(meter?.kind === 'bar' ? meter.share : null).toBeLessThan(1)
  })

  /**
   * A year of an income and three transfers a month between a current and a savings account, and
   * no expense: nothing to sort, so the sorted check is not known.
   */
  function yearWithNoSpending(): GuidanceFacts {
    const transactions: FactsEntry[] = []
    for (let i = 1; i <= 13; i++) {
      const date = new Date(Date.UTC(2026, 10 - i, 10)).toISOString().slice(0, 10)
      transactions.push({ date, type: 'income', amount: 2000, account_id: 1, category_id: null })
      for (let k = 0; k < 3; k++) {
        transactions.push({
          date,
          type: 'transfer',
          amount: 100,
          account_id: 1,
          transfer_account_id: 2,
        })
      }
    }
    const year = guidanceFacts({
      today: '2026-11-15',
      region: 'EU27',
      transactions,
      categories: [],
      accounts: [
        { id: 1, type: 'giro', balance: 5000 },
        { id: 2, type: 'savings', balance: 3000 },
      ],
      loans: [],
      bills: [],
      answers: {},
    })
    expect(year.firm).toBe(true)
    expect(year.sortedShare).toBeNull()
    return year
  }

  it('asks for the account the spending is paid from, for a year with no spending in it', () => {
    const next = step(yearWithNoSpending(), { freeMoney: false })
    expect(next).toMatchObject({
      id: 'sorted',
      circle: 1,
      title: 'Import your main spending account',
      why: "There's no spending on file yet, so Clear picture has nothing to sort. Import the statements of the account you pay from.",
      whyHere: "There's no spending on file yet, so there's nothing to sort.",
      action: { kind: 'open', hash: '#import', label: 'Open Import' },
      meter: null,
      fine: null,
    })
    // Never a share of nothing.
    expect(`${next.title} ${next.why}`).not.toMatch(/%/)
  })

  it('never says every circle is reached while one is not', () => {
    // Clear picture met, and Paying your way's income check not known with no words of its own:
    // no check from the current circle out has a step.
    const f = facts({ income: null, ownIncome: null, spending: null })
    const placed = placeCircle(f)
    const placement = {
      ...placed,
      current: 2 as const,
      circles: placed.circles.map((place) => ({
        ...place,
        reached: place.circle < 2,
        checks: place.checks.map((check) =>
          place.circle === 2
            ? { ...check, met: null, unknown: 'not-on-file' as const, value: null, target: null }
            : { ...check, met: true }
        ),
      })),
      next: { circle: 2 as const, check: 'own-income' as const, unknown: 'not-on-file' as const },
    }
    const next = nextStepOf({ placement, facts: f, orientation: null, words })
    expect(next.id).not.toBe('all-reached')
    expect(next.title).not.toMatch(/reached all seven/)
    expect(next).toMatchObject({
      id: 'own-income',
      circle: 2,
      title: 'See what Paying your way still needs',
      action: { kind: 'circles', hash: '#progress/2', label: 'Open Paying your way' },
    })
  })

  it('closes the gap own income leaves, and says when support is left out', () => {
    expect(step(facts({ income: 2400.2, ownIncome: 2400.2 }))).toMatchObject({
      id: 'own-income',
      circle: 2,
      title: 'Close the €100 a month gap',
      why: 'Over your last 12 finished months, €100 a month more went out than came in.',
      // The title says the gap.
      whyHere: 'Over your last 12 finished months, more went out than came in.',
      action: { kind: 'open', hash: '#budgets', label: 'Open Budgets' },
      meter: { kind: 'bar', left: '€2,400 in', right: '€2,500 out' },
    })
    expect(step(facts({ ownIncome: 2400 })).why).toBe(
      'Over your last 12 finished months, €100 a month more went out than your own income brought in.'
    )
    expect(step(facts({ ownIncome: 2400 })).whyHere).toBe(
      'Over your last 12 finished months, more went out than your own income brought in.'
    )
  })

  it('builds a first cushion, in days', () => {
    expect(step(facts({ cushionMonths: 0.5, liquid: 1000 }))).toMatchObject({
      id: 'first-cushion',
      circle: 3,
      title: 'Build a one-month cushion',
      why: 'The money you can reach covers 15 days of what you need.',
      // The days are Breathing room's key figure.
      whyHere: '€1,000 to go.',
      meter: { kind: 'bar', share: 0.5, left: '15 days', right: '1 month' },
    })
    expect(step(facts({ cushionMonths: 0.01, liquid: 20 })).why).toBe(
      "The money you can reach doesn't cover a day of what you need."
    )
    const spentOnly = facts({
      cushionMonths: 0.5,
      liquid: 1250,
      unsure: { categories: 3, uncategorised: 0, all: true },
    })
    expect(step(spentOnly).why).toBe('The money you can reach covers 15 days of what you spend.')
  })

  it('asks for an account to count, once, before the cushion checks', () => {
    expect(step(facts({ liquid: null, cushionMonths: null }))).toMatchObject({
      id: 'first-cushion',
      title: 'Add your cash or savings accounts',
      action: { kind: 'open', hash: '#accounts', label: 'Open Accounts' },
      // The withdrawal rate is Work optional's to raise (review M15), not a then three circles off.
      then: 'After this: keep €30 more a month.',
    })
  })

  it('reads the accounts again when they did not load, and says it once', () => {
    const unread = facts({ accountsKnown: false, liquid: null, cushionMonths: null })
    expect(step(unread)).toMatchObject({
      id: 'first-cushion',
      title: 'Reload your accounts',
      why: "They didn't load, so the cushion check is waiting.",
      action: { kind: 'reload', label: 'Reload' },
      then: null,
    })
  })

  it('reads the accounts again before advising on income they might cover', () => {
    // Own income 500 short, and the accounts that might hold investments to cover it didn't load:
    // the check is waiting on them, not lost, so the step is to read them, not to cut 500.
    const unread = facts({
      ownIncome: 2000,
      spending: 2500,
      accountsKnown: false,
      liquid: null,
      cushionMonths: null,
    })
    expect(placeCircle(unread).circles[1].checks[0]).toMatchObject({ met: null, unknown: 'unread' })
    expect(step(unread)).toMatchObject({
      id: 'own-income',
      circle: 2,
      title: 'Reload your accounts',
      why: "They didn't load, so the income check is waiting.",
      action: { kind: 'reload', label: 'Reload' },
      meter: null,
    })
    // With the accounts read and nothing invested, the gap is the step.
    expect(step(facts({ ownIncome: 2000, spending: 2500 })).title).toBe(
      'Close the €500 a month gap'
    )
  })

  it('reads the portfolio again when it did not load, instead of counting it as nothing', () => {
    const unread = facts({ holdingsKnown: false, liquid: 12000, cushionMonths: 6 })
    expect(step(unread)).toMatchObject({
      id: 'two-years',
      title: 'Reload your portfolio',
      why: "It didn't load, so this check is waiting.",
      action: { kind: 'reload', label: 'Reload' },
      meter: null,
      then: null,
    })
    // Short on own income, and what might be invested to cover it is not known.
    expect(step(facts({ ownIncome: 2000, spending: 2500, holdingsKnown: false }))).toMatchObject({
      id: 'own-income',
      title: 'Reload your portfolio',
      why: "It didn't load, so the income check is waiting.",
    })
  })

  it('asks the free-money question for its region, and only while the gate is open', () => {
    const de = facts({ region: 'DE' })
    expect(step(de)).toMatchObject({
      id: 'free-money',
      circle: 4,
      title: 'Check your employer pension top-up',
      action: { kind: 'question', question: 'free-money' },
      fine: null,
    })
    expect(step(de).why).toContain('salary conversion')
    expect(step(de, { freeMoney: false }).id).toBe('solid-cushion')
    expect(step(facts({ region: 'US' })).title).toBe('Check your employer retirement match')
    expect(step(facts({ region: 'HR' })).title).toBe('Check the 3rd pillar pension bonus')
    expect(step(facts({ region: 'UK' })).title).toBe('Check your workplace pension')
    // Taken: the step moves on.
    expect(step(facts({ region: 'DE', freeMoney: 'taken' })).id).toBe('solid-cushion')
  })

  it('advances past free money once answered not-taken, partly, or not-sure, and omits it from After this', () => {
    const regions = [
      ['HR', 'not-taken'],
      ['HR', 'not-sure'],
      ['DE', 'not-taken'],
      ['UK', 'not-taken'],
      ['US', 'partly'],
      ['US', 'not-sure'],
    ] as const
    for (const [region, answer] of regions) {
      const next = step(facts({ region, freeMoney: answer }))
      expect(next.id, `${region}:${answer}`).toBe('solid-cushion')
      expect(next.circle, `${region}:${answer}`).toBe(4)
      expect(next.action, `${region}:${answer}`).toEqual({
        kind: 'open',
        hash: '#goals',
        label: 'Open Goals',
      })
      expect(next.then, `${region}:${answer}`).toBe(
        'After this: grow your cushion to six months and keep €30 more a month.'
      )
    }

    // Required debt check and yearly bills are never trapped behind a declined free-money answer.
    const withDebt = step(facts({ region: 'HR', freeMoney: 'not-taken', debts: [debt({})] }))
    expect(withDebt).toMatchObject({
      id: 'no-expensive-debt',
      circle: 4,
      title: 'Visa costs 19.9% a year',
      then: 'After this: grow your cushion to three months, then to six months.',
    })

    const withYearly = step(
      facts({
        region: 'HR',
        freeMoney: 'not-taken',
        yearlyBills: { count: 1, perYear: 600, perMonth: 50 },
      })
    )
    expect(withYearly).toMatchObject({
      id: 'yearly-bills',
      circle: 4,
      action: { kind: 'question', question: 'yearly-bills' },
      then: 'After this: grow your cushion to three months, then to six months.',
    })

    // From an earlier circle, unanswered free-money still shows in After this, while answered
    // free-money is omitted.
    const unansweredAhead = step(
      facts({ region: 'HR', freeMoney: null, cushionMonths: 0.5, liquid: 1000 })
    )
    expect(unansweredAhead.id).toBe('first-cushion')
    expect(unansweredAhead.then).toBe(
      'After this: check the 3rd pillar pension bonus and grow your cushion to three months.'
    )
    for (const answer of ['not-taken', 'partly', 'not-sure'] as const) {
      const answeredAhead = step(
        facts({ region: 'HR', freeMoney: answer, cushionMonths: 0.5, liquid: 1000 })
      )
      expect(answeredAhead.id, answer).toBe('first-cushion')
      expect(answeredAhead.then, answer).toBe(
        'After this: grow your cushion to three months, then to six months.'
      )
    }

    // Required expensive debt also stays ahead of optional yearly bills, whatever the answer.
    for (const setsAsideYearly of [null, false, true] as const) {
      const debtFirst = step(
        facts({
          region: 'HR',
          freeMoney: 'not-taken',
          debts: [debt({})],
          yearlyBills: { count: 1, perYear: 600, perMonth: 50 },
          setsAsideYearly,
        })
      )
      expect(debtFirst.id, String(setsAsideYearly)).toBe('no-expensive-debt')
    }
  })

  describe('the debt check', () => {
    // Guard: the card question was dropped on 16 Nov 2026. Whatever was stored for it before, no
    // step asks it: a card too new to show it cleared counts as carried debt instead.
    it('never asks the card question, whatever the stored answers', () => {
      const months = Array.from({ length: 12 }, (_, i) =>
        new Date(Date.UTC(2025, 9 + i, 1)).toISOString().slice(0, 7)
      )
      const transactions: FactsEntry[] = [
        ...months.flatMap((month): FactsEntry[] => [
          { date: `${month}-01`, type: 'income', amount: 2500, category_id: 9, account_id: 1 },
          { date: `${month}-02`, type: 'expense', amount: 900, category_id: 1, account_id: 1 },
          { date: `${month}-03`, type: 'expense', amount: 600, category_id: 1, account_id: 1 },
        ]),
        // Opened in September: too new for its entries to show whether it is cleared each month.
        { date: '2026-09-10', type: 'expense', amount: 300, category_id: 1, account_id: 3 },
      ]
      const stored = [
        '{"freeMoney":{"region":"DE","answer":"taken"}}',
        '{"freeMoney":{"region":"DE","answer":"taken"},"carriesCardBalance":false}',
        '{"freeMoney":{"region":"DE","answer":"taken"},"carriesCardBalance":true}',
      ]
      for (const record of stored) {
        const f = guidanceFacts({
          today: '2026-10-11',
          region: 'DE',
          transactions,
          categories: [
            { id: 1, name: 'Groceries', type: 'expense', kind: 'groceries' },
            { id: 9, name: 'Salary', type: 'income' },
          ],
          accounts: [
            { id: 1, type: 'giro', balance: 2000 },
            { id: 2, type: 'savings', balance: 30000 },
            { id: 3, type: 'credit', balance: -300, name: 'Travel card' },
            { id: 4, type: 'giro', balance: -150, name: 'Old current' },
          ],
          answers: factsAnswersOf(readAnswers(record), { region: 'DE', currency: 'EUR' }),
        })
        const next = nextStepOf({ placement: placeCircle(f), facts: f, orientation: null, words })
        expect(next, record).toMatchObject({
          id: 'no-expensive-debt',
          circle: 4,
          title: 'Travel card carries €300',
          action: { kind: 'open', hash: '#accounts', label: 'Open Accounts' },
        })
        expect(JSON.stringify(next), record).not.toContain('carry a balance')
      }
    })

    it('asks nothing for a debt not known to be expensive, and moves on to the next check', () => {
      const unknown = debt({ rate: null, payment: null, carried: null, expensive: null })
      const next = step(facts({ debts: [unknown] }))
      expect(next.action?.kind).not.toBe('question')
      expect(next).toMatchObject({ id: 'solid-cushion', circle: 4 })
    })

    it('compares paying an expensive loan off faster', () => {
      const loan = debt({
        kind: 'loan',
        id: 2,
        name: 'Car loan',
        owed: 9000,
        rate: 11.5,
        payment: 300,
      })
      expect(step(facts({ debts: [loan] }))).toMatchObject({
        title: 'Compare paying Car loan off faster',
        why: 'Costs 11.5% a year. Solid ground asks for no debt at 10% or more.',
        // The rate is on Your numbers' debts; the circle's line says the 10%.
        whyHere: null,
        action: { kind: 'open', hash: '#loans/2/compare', label: 'Open Loans' },
      })
    })

    it('names a card and its rate, or asks for the rate', () => {
      expect(step(facts({ debts: [debt({})] }))).toMatchObject({
        title: 'Visa costs 19.9% a year',
        why: 'Balance of €400. Solid ground asks for no debt at 10% or more.',
        whyHere: null,
        action: { kind: 'open', hash: '#accounts', label: 'Open Accounts' },
      })
      const noRate = debt({ kind: 'overdraft', name: null, owed: 90.4, rate: null })
      expect(step(facts({ debts: [noRate] }))).toMatchObject({
        title: 'An overdraft carries €90',
        why: 'No interest rate is set yet, so this counts as debt at 10% or more. Add its rate in Accounts.',
        whyHere:
          'No interest rate is set yet, so this counts as debt at 10% or more. Add its rate in Accounts.',
      })
    })

    it('says under every debt step that 10% is a rule of thumb', () => {
      expect(EXPENSIVE_DEBT_NOTE).toBe(
        '10% is a rule of thumb from personal-finance guides, not an official line.'
      )
      const loan = debt({ kind: 'loan', id: 2, name: 'Car loan', owed: 9000, rate: 11.5 })
      const noRate = debt({ kind: 'overdraft', name: null, owed: 90.4, rate: null })
      for (const one of [loan, debt({}), noRate]) {
        expect(step(facts({ debts: [one] }))?.fine).toBe(EXPENSIVE_DEBT_NOTE)
      }
    })
  })

  describe('the yearly bills', () => {
    const two = { count: 2, perYear: 770, perMonth: 770 / 12 }

    it('asks whether they are set aside', () => {
      expect(step(facts({ yearlyBills: two }))).toMatchObject({
        id: 'yearly-bills',
        title: 'Do you set aside money for yearly bills each month?',
        why: '2 yearly bills on Bills come to €770 a year: about €65 a month.',
        action: { kind: 'question', question: 'yearly-bills' },
        fine: null,
        then: 'After this: grow your cushion to three months, then to six months.',
      })
      expect(step(facts({ yearlyBills: { count: 1, perYear: 600, perMonth: 50 } })).why).toBe(
        'One yearly bill on Bills comes to €600 a year: about €50 a month.'
      )
    })

    it('sets the monthly share aside once the answer is not yet, and moves on at yes', () => {
      expect(step(facts({ yearlyBills: two, setsAsideYearly: false }))).toMatchObject({
        title: 'Set aside €65 a month for yearly bills',
        action: { kind: 'open', hash: '#goals', label: 'Open Goals' },
        fine: null,
      })
      expect(step(facts({ yearlyBills: two, setsAsideYearly: true })).id).toBe('solid-cushion')
    })
  })

  it('keeps 1% more of what comes in towards two years of spending', () => {
    expect(step(facts({ cushionMonths: 4, liquid: 8000, invested: 10000 }))).toMatchObject({
      id: 'two-years',
      circle: 5,
      title: 'Keep €30 more a month',
      why: '1% of what comes in, toward Room to choose.',
      whyHere: '€50,000 to two years of spending.',
      meter: { kind: 'bar', left: '€10,000', right: '€60,000' },
      // Review M15: "After this: check the withdrawal rate you plan with." a circle before Work optional.
      then: null,
    })
  })

  it('checks the withdrawal rate on the way to Work optional', () => {
    expect(step(facts({ cushionMonths: 4, liquid: 8000, invested: 70000 }))).toMatchObject({
      id: 'work-optional',
      circle: 6,
      title: 'Check the withdrawal rate you plan with',
      why: "At 4% a year, €750,000 would cover what you spend. You're at €70,000.",
      // Both figures are Work optional's key figure, the rate Your numbers'.
      whyHere: 'A lower rate needs more invested; a higher one, less.',
      action: { kind: 'open', hash: '#retirement', label: 'Open Retirement' },
    })
  })

  it('asks for the own number in More than enough, then reads it', () => {
    const seventh = facts({ cushionMonths: 7, liquid: 14000, invested: 800000 })
    expect(step(seventh)).toMatchObject({
      id: 'enough',
      circle: 7,
      title: 'What would a year of more than enough cost?',
      why: 'Work optional is reached. Your own number decides the last circle; there is no default.',
      action: { kind: 'question', question: 'enough' },
      fine: null,
    })
    expect(step({ ...seventh, enoughPerYear: 40000 })).toMatchObject({
      title: 'Your own number: €1,000,000',
      why: "You're at €800,000. At 4% a year, €1,000,000 pays for a year of more than enough.",
      whyHere: '€200,000 to go.',
    })
  })

  it('says every circle is reached', () => {
    const all = facts({ cushionMonths: 7, liquid: 14000, invested: 2000000, enoughPerYear: 40000 })
    expect(step(all)).toEqual({
      id: 'all-reached',
      circle: null,
      title: "You've reached all seven circles.",
      why: 'Every check the circles hold is met, from a year on file to your own number.',
      whyHere: 'Every check the circles hold is met, from a year on file to your own number.',
      action: { kind: 'circles', hash: '#progress', label: 'See all seven circles' },
      meter: null,
      then: null,
      fine: null,
    })
    expect(stepCircleName(step(all))).toBeNull()
  })

  it('never quotes a regional figure in the why', () => {
    const cases = [
      base,
      facts({ sortedShare: 50 }),
      facts({ ownIncome: 2000 }),
      facts({ ownIncome: 2000, income: 2000 }),
      facts({ region: 'US' }),
      facts({ region: 'UK' }),
      facts({ cushionMonths: 0.5, liquid: 1000 }),
      facts({ cushionMonths: 4, liquid: 8000, invested: 10000 }),
    ]
    // The why is the person's own numbers: How you compare carries the comparisons. So no region
    // is named in it, and none of the words a comparison is made of.
    const places = [
      ...REGIONS,
      ...REGIONS.map((region) => regionName(region).replace(/^the /, '')),
      ...['German', 'Croatian', 'European', 'British', 'American', 'England'],
    ]
    const comparing = /\b(typical|average|median|households?|adults|people in)\b/i
    const whys = cases.map((f) => step(f).why)
    expect(new Set(whys).size).toBe(cases.length)
    for (const why of whys) {
      // Whole words only, so "US" is not found inside another word.
      const said = ` ${(why.match(/\w+/g) ?? []).join(' ')} `
      for (const place of places) expect(said, place).not.toContain(` ${place} `)
      expect(why).not.toMatch(comparing)
    }
  })
})

describe('the After this line', () => {
  it('joins one, two, or three+ distinct items, and is empty with none', () => {
    expect(thenLine([])).toBeNull()
    expect(thenLine(['grow your cushion'])).toBe('After this: grow your cushion.')
    expect(thenLine(['a', 'b'])).toBe('After this: a and b.')
    expect(thenLine(['a', 'b', 'c'])).toBe('After this: a, b and c.')
    expect(thenLine(['a', 'b', 'c', 'd'])).toBe('After this: a, b, c and d.')
    expect(
      thenLine(['a', 'grow your cushion to three months', 'grow your cushion to six months'])
    ).toBe('After this: a and grow your cushion to three months, then to six months.')
  })

  it('says a head two steps share once', () => {
    expect(thenLine(['grow your cushion to three months', 'grow your cushion to six months'])).toBe(
      'After this: grow your cushion to three months, then to six months.'
    )
    expect(thenLine(['set a budget for Groceries', 'set a budget for Eating out'])).toBe(
      'After this: set a budget for Groceries, then for Eating out.'
    )
    expect(thenLine(['look at the 19% Visa costs', 'look at the 12% Car loan costs'])).toBe(
      'After this: look at the 19% Visa costs, then at the 12% Car loan costs.'
    )
  })

  it('keeps both steps whole when their heads differ', () => {
    expect(thenLine(['grow your cushion to six months', 'lift your savings rate by 1%'])).toBe(
      'After this: grow your cushion to six months and lift your savings rate by 1%.'
    )
    expect(
      thenLine([
        'add an interest rate for Revolut Joint',
        'confirm whether you save for yearly bills',
      ])
    ).toBe(
      'After this: add an interest rate for Revolut Joint and confirm whether you save for yearly bills.'
    )
    expect(thenLine(['import a year of statements', 'import the rest of your year'])).toBe(
      'After this: import a year of statements and import the rest of your year.'
    )
  })
})
