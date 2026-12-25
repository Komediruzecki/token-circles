/**
 * The sentences of the Loans page that a scene of loanPagesTexts.test.tsx does not come to: each way a
 * comparison, a rate change, an extra payment and the costs can be put. The facts are written by hand,
 * so that each has the one that is asked for; which facts a loan has is held by loanCopy.test.ts,
 * loanBankCopy.test.ts and loanCostCopy.test.ts.
 */
import { describe, expect, it } from 'vitest'
import { LOAN_COMPARE } from '../loanCompare.messages'
import {
  bothModesSentence,
  choiceTitle,
  compareSentence,
  differenceLine,
  formatsFor,
  inMonthsLabel,
  modeName,
  movedBy,
  pointsLabel,
  roundUpAddsNothing,
  templateName,
  timelineDescription,
  timelineSentence,
} from '../loanCopy'
import { rateCopy, savingCopy, todayRateCopy, totalCopy, withoutExtrasCopy } from '../loanCostCopy'
import { eventCopy, interimCopy } from '../loanEventCopy'
import { LOAN_EXTRAS } from '../loanExtras.messages'
import { LOAN_PAYMENT } from '../loanPayment.messages'
import { LOAN_REVIEW } from '../loanReview.messages'
import { LOANS } from '../loans.messages'
import type { ExtraPaymentSaving, LoanCosts } from '../../../../../shared/loanCosts'
import type { ScenarioFacts, WhatIfChoice } from '../../../../../shared/loanScenarios'
import type { LoanEvent, ScheduleRow } from '../../../../../shared/loanSchedule'
import type { LoanTimeline } from '../loanTimeline'

const f = formatsFor('EUR')

/** The first of each month from January 2030 on. */
const dateOf = (month: number) => new Date(Date.UTC(2030, month - 1, 1)).toISOString().slice(0, 10)
const row = (month: number, payment: number): ScheduleRow =>
  ({ month, date: dateOf(month), payment }) as ScheduleRow

/** A schedule of `months` payments of 100 each, from what is given for the rest. */
const facts = (
  months: number,
  { payments = [], ...rest }: Partial<ScenarioFacts> & { payments?: number[] } = {}
): ScenarioFacts => ({
  rows: Array.from({ length: months }, (_, i) => row(i + 1, payments[i] ?? 100)),
  neverPaysOffFrom: null,
  payoffMonth: months,
  payoffDate: dateOf(months),
  totalInterest: 1000,
  totalPaid: 0,
  totalExtra: 0,
  installmentNow: 100,
  installmentChanges: [],
  ...rest,
})
const PLAN = facts(24)
const NEVER = facts(24, { neverPaysOffFrom: 13, payoffMonth: null, payoffDate: null })
const changes = (...at: [month: number, installment: number][]) =>
  at.map(([month, installment]) => ({ month, date: dateOf(month), installment }))
const compared = (b: ScenarioFacts, a = PLAN, rest: object = {}) =>
  compareSentence({ a, b, from: 1, aIsPlan: true, ...rest }, f)

describe('spans, and what a what-if is called', () => {
  it.each([
    [templateName('more-each-month'), 'A bit more each month'],
    [modeName('shorten'), 'Finish sooner'],
    [modeName('lower'), 'Pay less each month'],
    [modeName('both'), 'Compare both modes'],
    [movedBy(1), 'a month sooner'],
    [movedBy(14), '14 months sooner'],
    [movedBy(12), 'a year sooner'],
    [movedBy(24), '2 years sooner'],
    [movedBy(-1), 'a month later'],
    [movedBy(-14), '14 months later'],
    [movedBy(-12), 'a year later'],
    [movedBy(-24), '2 years later'],
    [inMonthsLabel(1), 'with the next payment'],
    [inMonthsLabel(6), 'in 6 months'],
    [inMonthsLabel(12), 'in a year'],
    [inMonthsLabel(24), 'in 2 years'],
    [pointsLabel(1), '1 point higher'],
    [pointsLabel(2), '2 points higher'],
    [pointsLabel(-1), '1 point lower'],
    [pointsLabel(-2), '2 points lower'],
  ])('%s', (said, sentence) => {
    expect(said).toBe(sentence)
  })

  it.each<[WhatIfChoice, string]>([
    [{ template: 'one-payment', amount: 5000, inMonths: 1 }, '€5,000 with the next payment'],
    [{ template: 'one-payment', amount: 5000, inMonths: 6 }, '€5,000 in 6 months'],
    [{ template: 'one-payment', amount: 5000, inMonths: 12 }, '€5,000 in a year'],
    [{ template: 'one-payment', amount: 5000, inMonths: 24 }, '€5,000 in 2 years'],
    [{ template: 'done-by', yearsEarlier: 1 }, 'Done a year sooner'],
    [{ template: 'done-by', yearsEarlier: 1 / 12 }, 'Done a month sooner'],
    [{ template: 'done-by', yearsEarlier: 2 }, 'Done 2 years sooner'],
    [{ template: 'rate-change', points: 2 }, 'Rate 2 points higher'],
    [{ template: 'rate-change', points: -2 }, 'Rate 2 points lower'],
  ])('%o', (choice, title) => {
    expect(choiceTitle(choice, f, 100)).toBe(title)
  })
})

it('a round-up, with no installment to go over, and one that does not go over it', () => {
  const choice: WhatIfChoice = { template: 'round-up', target: 100 }
  expect(choiceTitle(choice, f, null)).toBe('€100 a month')
  expect(roundUpAddsNothing(choice, 120.5, f)).toBe(
    '€100 a month does not go over the €120.50 installment, so nothing extra goes to the loan.'
  )
})

describe('what a what-if changes', () => {
  it.each<[ScenarioFacts, string]>([
    [
      facts(24, { totalExtra: 50, totalInterest: 1000 }),
      'You pay €50 extra and about the same interest.',
    ],
    [
      facts(24, { totalExtra: 50, totalInterest: 900 }),
      'You pay €50 extra and €100 less interest.',
    ],
    [
      facts(24, { totalExtra: 50, totalInterest: 1100 }),
      'You pay €50 extra and €100 more interest.',
    ],
    [
      facts(24, { totalExtra: -50, totalInterest: 1000 }),
      'You pay €50 less in extra payments and about the same interest.',
    ],
    [
      facts(24, { totalExtra: -50, totalInterest: 900 }),
      'You pay €50 less in extra payments and €100 less interest.',
    ],
    [
      facts(24, { totalExtra: -50, totalInterest: 1100 }),
      'You pay €50 less in extra payments and €100 more interest.',
    ],
    [facts(23), 'You pay about the same interest. Done in November 2031, a month sooner.'],
    [facts(10), 'You pay about the same interest. Done in October 2030, 14 months sooner.'],
    [facts(12), 'You pay about the same interest. Done in December 2030, a year sooner.'],
    [facts(25), 'You pay about the same interest. Done in January 2032, a month later.'],
    [facts(38), 'You pay about the same interest. Done in February 2033, 14 months later.'],
    [facts(36), 'You pay about the same interest. Done in December 2032, a year later.'],
    [facts(48), 'You pay about the same interest. Done in December 2033, 2 years later.'],
    [facts(24), 'This changes nothing: the loan is repaid before it would make a difference.'],
    [
      facts(24, { payments: [100, 80, 80] }),
      'You pay about the same interest. From February 2030 the installment is €80.00 instead of €100.00.',
    ],
    [
      facts(24, { payments: [100, 80, 70], installmentChanges: changes([2, 80], [3, 70]) }),
      'You pay about the same interest. From February 2030 the installment falls with each extra payment, to €70.00 by March 2030.',
    ],
    [
      facts(24, { payments: [100, 120, 130], installmentChanges: changes([2, 120], [3, 130]) }),
      'You pay about the same interest. From February 2030 the installment rises with each extra payment, to €130.00 by March 2030.',
    ],
  ])('case %#', (b, sentence) => {
    expect(compared(b)).toBe(sentence)
  })

  it('names a month by its number when the loan has no dates', () => {
    expect(compared(facts(23, { payoffDate: null }))).toBe(
      'You pay about the same interest. Done in month 23, a month sooner.'
    )
  })

  it('two years sooner', () => {
    expect(compared(facts(24), facts(48))).toBe(
      'You pay about the same interest. Done in December 2031, 2 years sooner.'
    )
  })

  it('a loan that is never repaid', () => {
    expect(compared(NEVER)).toBe(
      'From month 13 the installment no longer covers the interest, so this loan would never be repaid.'
    )
    expect(compared(NEVER, PLAN, { never: { rate: 8.5, date: '2031-01-01' } })).toBe(
      'At 8.5% from January 2031 the installment no longer covers the interest, so this loan would never be repaid.'
    )
    expect(compared(PLAN, NEVER)).toBe(
      'As planned this loan is never repaid. With this change it is, in December 2031.'
    )
    expect(compared(PLAN, NEVER, { aIsPlan: false })).toBe(
      'As pinned this loan is never repaid. With this change it is, in December 2031.'
    )
  })

  it('in both modes', () => {
    const both = (sooner: ScenarioFacts, lower: ScenarioFacts) =>
      bothModesSentence(PLAN, sooner, lower, 1, f)
    expect(both(NEVER, PLAN)).toBe(
      'With this change the loan would never be repaid, in either mode.'
    )
    expect(both(PLAN, PLAN)).toBe(
      'Neither mode changes anything: the loan is repaid before the extra payments would.'
    )
    expect(both(facts(20, { totalInterest: 800 }), facts(24, { payments: [100, 80, 80] }))).toBe(
      'Finishing sooner saves €200 more interest and ends in August 2031. Paying less each month frees €20.00 a month from February 2030.'
    )
  })

  it('in both modes, for the same interest', () => {
    const lower = facts(24, { payments: [100, 80, 80] })
    expect(bothModesSentence(PLAN, facts(20), lower, 1, f)).toBe(
      'Finishing sooner ends in August 2031, for about the same interest. Paying less each month frees €20.00 a month from February 2030.'
    )
  })

  it.each<[ScenarioFacts, ScenarioFacts, string]>([
    [PLAN, NEVER, 'Never repaid'],
    [NEVER, PLAN, 'Repaid by December 2031'],
    [PLAN, PLAN, 'No change'],
    [
      PLAN,
      facts(24, { payments: [100, 80, 80], totalInterest: 1100 }),
      '€80.00 a month · €100 more interest',
    ],
    [PLAN, facts(12, { totalInterest: 900 }), 'a year sooner · €100 less interest'],
  ])('in one short line, case %#', (a, b, line) => {
    expect(differenceLine(a, b, 1, f)).toBe(line)
  })
})

const timeline = (count: number, rest: Partial<LoanTimeline> = {}): LoanTimeline =>
  ({
    rows: Array.from({ length: count }, (_, i) => row(i + 1, 100)),
    neverPaysOffFrom: null,
    dated: true,
    paidOff: false,
    made: 0,
    payoffDate: dateOf(count),
    payoffMonth: count,
    principal: 2000,
    owed: 1500,
    extras: [],
    ...rest,
  }) as unknown as LoanTimeline
const EXTRA = { amount: 50, month: 2, date: '2030-02-01', made: true }

describe('the chart under a card', () => {
  it.each<[LoanTimeline, string]>([
    [timeline(0), 'This loan has no payments to show.'],
    [
      timeline(12, { neverPaysOffFrom: 13 }),
      'From payment 13 the installment no longer covers the interest, so this loan is never repaid. The chart stops there.',
    ],
    [
      timeline(1, { dated: false }),
      '1 payment as planned. The start date cannot be read, so the chart counts payments instead of months.',
    ],
    [
      timeline(12, { dated: false }),
      '12 payments as planned. The start date cannot be read, so the chart counts payments instead of months.',
    ],
    [timeline(1, { paidOff: true }), 'The one payment is made. Paid off in January 2030.'],
    [timeline(12, { paidOff: true }), 'All 12 payments made. Paid off in December 2030.'],
    [
      timeline(1, { paidOff: true, extras: [EXTRA] }),
      'The one payment is made, and €50 paid extra. Paid off in January 2030.',
    ],
    [
      timeline(12, { paidOff: true, extras: [EXTRA] }),
      'All 12 payments made, and €50 paid extra. Paid off in December 2030.',
    ],
    [timeline(1), 'The one payment is due in January 2030.'],
    [timeline(12), 'The first payment is due in January 2030 and the last in December 2030.'],
    [timeline(12, { made: 3 }), '3 of 12 payments made. The last is due in December 2030.'],
    [
      timeline(12, { made: 3, extras: [EXTRA] }),
      '3 of 12 payments made, and €50 paid extra. The last is due in December 2030.',
    ],
  ])('says above it, case %#', (t, sentence) => {
    expect(timelineSentence(t, f)).toBe(sentence)
  })

  it.each<[LoanTimeline, string]>([
    [timeline(0), 'No payments to show.'],
    [
      timeline(12, { neverPaysOffFrom: 13 }),
      'The balance starts at €2,000.00 and is never repaid at this rate: the line stops before payment 13. Today no payment is made yet, and €1,500.00 is owed.',
    ],
    [
      timeline(12, {
        made: 3,
        extras: [EXTRA, { ...EXTRA, month: 9, date: '2030-09-01', made: false }],
      }),
      'The balance falls from €2,000.00 to nothing with payment 12, in December 2030. Today, after payment 3, €1,500.00 is owed. An extra payment of €50.00 with payment 2, in February 2030. A planned extra payment of €50.00 with payment 9, in September 2030.',
    ],
  ])('says to a screen reader, case %#', (t, sentence) => {
    expect(timelineDescription(t, f)).toBe(sentence)
  })
})

const event = (rest: Partial<LoanEvent>): LoanEvent => ({
  kind: 'rate',
  month: 13,
  date: '2031-01-01',
  amount: 0,
  rateBefore: 3,
  rateAfter: 4.2,
  balanceBefore: 9000,
  balanceAfter: 9000,
  dayInterest: 0,
  days: 0,
  rule: 'keep-term',
  basis: 'installment',
  before: { amount: 100, endMonth: 24 },
  after: { amount: 110, endMonth: 24 },
  ...rest,
})
const EXTRA_PAID = { kind: 'extra', amount: 500, balanceAfter: 8500, rateAfter: 3 } as const
const said = (rest: Partial<LoanEvent>) => eventCopy(event(rest), '2030-01-01', f)

describe('the "i" beside a rate change or an extra payment', () => {
  it('one with no day', () => {
    expect(said({ date: '' }).title).toBe('Rate change with payment 13: 3% to 4.2%')
    expect(said({ ...EXTRA_PAID, date: '' }).title).toBe('Extra payment of €500.00 with payment 13')
  })

  it.each<[number, number, string]>([
    [
      1,
      8500,
      'Day interest: €0.70, for the 1 day since payment 13 (1 Jan 2031) at 3%, paid with the next installment.',
    ],
    [
      5,
      8500,
      'Day interest: €0.70, for the 5 days since payment 13 (1 Jan 2031) at 3%, paid with the next installment.',
    ],
    [1, 0, 'Day interest: €0.70, for the 1 day since payment 13 (1 Jan 2031) at 3%, paid with it.'],
    [
      5,
      0,
      'Day interest: €0.70, for the 5 days since payment 13 (1 Jan 2031) at 3%, paid with it.',
    ],
  ])('%i days of interest, with %i left', (days, balanceAfter, sentence) => {
    expect(said({ ...EXTRA_PAID, days, balanceAfter, dayInterest: 0.7 }).lines).toContain(sentence)
  })

  it.each<[string, Partial<LoanEvent>, string]>([
    [
      'the term kept, one payment left',
      { month: 24 },
      'The installment is worked out again at the new rate for the 1 payment left, so the last payment stays on 1 Dec 2031.',
    ],
    [
      'the installment kept',
      { rule: 'keep-installment' },
      'The installment stays €100.00, and the last payment moves to where the balance runs out at it.',
    ],
    [
      'the shortest term, of one payment',
      { rule: 'shortest-term', term: 1, shorter: null },
      'The installment may not rise: the shortest term whose installment is no higher than €100.00 is 1 payment, at €110.00.',
    ],
    [
      'the shortest term, of two',
      { rule: 'shortest-term', term: 2, shorter: 120 },
      'The installment may not rise: the shortest term whose installment is no higher than €100.00 is 2 payments, at €110.00. 1 payment would need €120.00, more than before.',
    ],
    [
      'the shortest term, of one payment, by the principal',
      { rule: 'shortest-term', term: 1, shorter: null, basis: 'principal' },
      'The installment may not rise: the shortest term whose principal is no higher than €100.00 is 1 payment, at €110.00.',
    ],
    [
      'the shortest term, by the principal',
      { rule: 'shortest-term', term: 3, shorter: 120, basis: 'principal' },
      'The installment may not rise: the shortest term whose principal is no higher than €100.00 is 3 payments, at €110.00. 2 payments would need €120.00, more than before.',
    ],
    [
      'finish sooner, to one payment',
      { ...EXTRA_PAID, rule: 'shortest-term', term: 1, shorter: null },
      'Finish sooner, as banks do it: the shortest term whose installment is no higher than €100.00 is 1 payment, at €110.00.',
    ],
    [
      'finish sooner, to one payment, by the principal',
      { ...EXTRA_PAID, rule: 'shortest-term', term: 1, shorter: null, basis: 'principal' },
      'Finish sooner, as banks do it: the shortest term whose principal is no higher than €100.00 is 1 payment, at €110.00.',
    ],
    [
      'finish sooner, by the principal',
      { ...EXTRA_PAID, rule: 'shortest-term', term: 3, shorter: null, basis: 'principal' },
      'Finish sooner, as banks do it: the shortest term whose principal is no higher than €100.00 is 3 payments, at €110.00.',
    ],
    [
      'pay less, one payment left',
      { ...EXTRA_PAID, rule: 'lower', month: 23 },
      'Pay less each month: the last payment stays on 1 Dec 2031, and the installment is worked out again for the 1 payment left.',
    ],
    [
      'a rate change in the interest-only months',
      { rule: 'interest-only' },
      'It comes in the interest-only months, so only the interest changes for now.',
    ],
    [
      'an extra payment in the interest-only months',
      { ...EXTRA_PAID, rule: 'interest-only' },
      'It comes in the interest-only months: the installments after them are worked out from the lower balance.',
    ],
    [
      'the principal moved',
      { basis: 'principal' },
      'Principal each month: €100.00 before, €110.00 after.',
    ],
    ['the first installment', { before: null }, 'Installment from then: €110.00.'],
    [
      'the first principal',
      { before: null, basis: 'principal' },
      'Principal each month from then: €110.00.',
    ],
    [
      'no last payment before',
      { before: { amount: 100, endMonth: Infinity } },
      'Last payment: none: the installment no longer covers the interest before, 1 Dec 2031 after.',
    ],
  ])('%s', (_name, rest, sentence) => {
    expect(said(rest).lines).toContain(sentence)
  })

  it('names a last payment by its number when the loan has no dates', () => {
    expect(eventCopy(event({}), '', f).lines).toContain('Last payment: payment 24, unchanged.')
  })

  it('the interim interest of one day', () => {
    const interim = { amount: 0.7, days: 1, from: '2030-01-01', to: '2030-01-02', principal: 9000 }
    expect(interimCopy({ ...interim, rate: 3 }, f).lines).toEqual([
      'For the 1 day from the payout on 1 Jan 2030 to 2 Jan 2030, when the first installment period starts.',
      '€9,000.00 at 3% a year, for 1 of a 360-day year. Paid once, on 2 Jan 2030.',
    ])
  })
})

const COSTS: LoanCosts = {
  from: '2030-01-01',
  to: '2030-01-01',
  plannedTo: '2030-01-01',
  installments: 100,
  payments: 1,
  extraPayments: 0,
  interim: 0,
  premiums: [],
  insurance: 0,
  fees: 0,
  totalPaid: 100,
  principal: 90,
  costOfCredit: 10,
  effectiveRate: null,
  todayRate: null,
  today: null,
  owedToday: null,
  withoutExtrasRate: null,
  neverRepaid: false,
}
const SAVING: ExtraPaymentSaving = {
  index: 0,
  date: '2030-03-01',
  amount: 500,
  endWith: '2031-11-01',
  endWithout: '2031-12-01',
  monthsEarlier: 1,
  interestWith: 80,
  interestWithout: 100,
  interestSaved: 20,
  premiumsSaved: [],
  insuranceSaved: 0,
  fees: [],
  feesPaid: 0,
  net: 20,
}
const premium = (date: string) => ({ policy: 'POLICY-A', amount: 30, date })

describe("the Costs tab's sentences", () => {
  it('a total of one installment, with nothing added', () => {
    expect(totalCopy(COSTS, f).lines).toEqual([
      'Installments: €100.00, 1 payment up to 1 Jan 2030, interest included.',
      'Insurance: none added.',
      'Fees: none added.',
      'Less the €90.00 borrowed, the loan costs €10.00.',
    ])
  })

  it('one premium', () => {
    const paid = { ...COSTS, premiums: [premium('2030-01-01')], insurance: 30 }
    expect(totalCopy(paid as LoanCosts, f).lines).toContain(
      'Insurance: €30.00, 1 premium: POLICY-A 1 × €30.00.'
    )
  })

  it('no rate', () => {
    expect(rateCopy(COSTS, f)).toEqual({
      title: 'Effective rate from the payout: none',
      lines: [
        'The yearly rate at which the €90.00 paid out on 1 Jan 2030 equals all that is paid back, each amount counted on its date: installments, extra payments, interim interest, insurance and fees.',
        'Time is counted in years: a month is 1/12 of one, and the days of a part month count at 30.42 to the month, as EU Directive 2014/17/EU sets it.',
      ],
    })
    expect(todayRateCopy(COSTS, f)).toEqual({
      title: 'Effective rate from today: none',
      lines: ['Nothing is left to pay on this loan, so there is no rate from today.'],
    })
    expect(withoutExtrasCopy(COSTS).title).toBe('Rate without extra payments: none')
  })

  it.each<[string, Partial<ExtraPaymentSaving>, string]>([
    [
      'the same month',
      { monthsEarlier: 0 },
      'Without it the last payment would be on 1 Dec 2031, with €100.00 of interest. With it, 1 Nov 2031 and €80.00: the same month, €20.00 less interest.',
    ],
    [
      'a month sooner',
      {},
      'Without it the last payment would be on 1 Dec 2031, with €100.00 of interest. With it, 1 Nov 2031 and €80.00: 1 month sooner, €20.00 less interest.',
    ],
    [
      'no premium saved',
      {},
      'No insurance premium is saved: none stops with the loan before its old last payment.',
    ],
    [
      'one premium saved',
      { premiumsSaved: [premium('2031-12-01')] as never },
      'Insurance that stops with the loan: 1 premium no longer paid (POLICY-A €30.00, 1 Dec 2031).',
    ],
    [
      'two premiums saved',
      { premiumsSaved: [premium('2030-12-01'), premium('2031-12-01')] as never },
      'Insurance that stops with the loan: 2 premiums no longer paid (POLICY-A €30.00, 1 Dec 2030; POLICY-A €30.00, 1 Dec 2031).',
    ],
    ['no fee', {}, 'Fees for it: none in its installment period.'],
    [
      'two fees',
      {
        feesPaid: 15,
        fees: [
          { date: '2030-03-01', amount: 10, note: 'NOTE-A' },
          { date: '2030-03-02', amount: 5, note: '' },
        ] as never,
      },
      'Fees for it: €15.00 (NOTE-A, 1 Mar 2030; 2 Mar 2030).',
    ],
  ])('what an extra payment saves: %s', (_name, rest, sentence) => {
    expect(savingCopy({ ...SAVING, ...rest }, f).lines).toContain(sentence)
  })

  it('an extra payment on a loan that is never repaid', () => {
    const never = { ...SAVING, endWith: null, interestSaved: null, monthsEarlier: null, net: null }
    expect(savingCopy(never, f)).toEqual({
      title: 'Extra payment of €500.00 on 1 Mar 2030',
      lines: ['The loan is never repaid, with or without it, so nothing can be said to be saved.'],
    })
  })
})

/** Read from the texts themselves: a date or a server of its own would bring each of them. */
describe('the forms of a sentence that few loans need', () => {
  it('one day of interest after a payment', () => {
    expect(LOAN_EXTRAS.dayInterest(1, { payment: 37, due: '10 Jan 2027' })).toBe(
      'After payment 37 (10 Jan 2027): 1 day of interest on it goes with the next installment.'
    )
  })

  it('an installment that moves', () => {
    const to = { amount: '€210.00', when: 'May 2031' }
    expect(LOAN_COMPARE.installmentMoves('rises', to)).toBe('rises to €210.00 by May 2031')
    expect(LOAN_COMPARE.installmentMoves('falls', to)).toBe('falls to €210.00 by May 2031')
  })

  it('a loan that its installment never repays', () => {
    expect(LOANS.neverAtThisRate).toBe('Never at this rate')
  })

  it('the day the payments moved to', () => {
    expect([1, 2, 3, 4, 11, 22].map((day) => LOAN_PAYMENT.dayMoved(day))).toEqual([
      "The schedule's payments are on the 1st now.",
      "The schedule's payments are on the 2nd now.",
      "The schedule's payments are on the 3rd now.",
      "The schedule's payments are on the 4th now.",
      "The schedule's payments are on the 11th now.",
      "The schedule's payments are on the 22nd now.",
    ])
  })

  it('what was taken back, by what it was', () => {
    const roles = ['installment', 'extra', 'fee', 'interim', 'insurance', 'payout'] as const
    expect(roles.map((role) => LOAN_REVIEW.roleTakenBack(role))).toEqual([
      'Installment taken back.',
      'Extra payment taken back.',
      'Fee taken back.',
      'Interim interest taken back.',
      'Insurance taken back.',
      'Money paid out taken back.',
    ])
    expect(LOAN_REVIEW.undone).toBe('Undone.')
  })
})
