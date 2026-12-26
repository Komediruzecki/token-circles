/**
 * What a bill asks about its payment, in words: a payment that hasn't shown up, a charge that almost
 * fits, payee words that find nothing, and what is said once it is paid or undone. Each sentence in
 * English, and no plain word left in the test language. When each is asked is held by
 * missedPayment.test.tsx and paymentsToCheck.test.tsx. Invented names and amounts.
 */
import { describe, expect, it, vi } from 'vitest'
import { missedQuestion, standingOrderAdvice } from '../../../../../shared/billMissedCopy'
import { Refusal } from '../../../__tests__/fakeServer'
import {
  draw,
  noPlainWordIsLeft,
  play,
  press,
  said,
  setTheStage,
  settle,
  strike,
  words,
} from '../../../__tests__/scenes'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { markBillPaid, paymentLine, undoBillPayment } from '../../billPayment'
import MissedPaymentPrompt from '../MissedPayment'
import PayeeWordsOff from '../PayeeWordsOff'
import PaymentsToCheck from '../PaymentsToCheck'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'
import type { MissedBill } from '../MissedPayment'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

const TODAY = '2027-01-14'
type Answers = Readonly<Record<string, Answer>>

/** Profile 1 is the person's own, and 2 is shared with them as View only. */
const open = () => {
  const mine = { id: 1, name: 'PROFILE-A' }
  setProfiles([
    mine,
    { id: 2, name: 'PROFILE-B', is_owner: false, visibility: 'household_view' },
  ] as never)
  setCurrentProfile(mine as never)
  setPage('bills')
}

const missedBill = (more: Partial<MissedBill> = {}): MissedBill =>
  ({
    ...{ id: 7, name: 'BILL-A', amount: 640, profile_id: 1, type: 'bill', frequency: 'monthly' },
    ...{ due_date: '2026-01-10', last_paid_date: '2026-12-10' },
    missed_payment: { state: 'missed', occurrence: '2027-01-10', misses: 2, imports: true },
    ...more,
  }) as MissedBill
const missed = (
  name: string,
  { bill = {}, answers = {}, compact = false }: MissedGiven = {},
  then?: () => Promise<unknown>
): Scene => [
  name,
  answers,
  async () => {
    open()
    await draw(() => (
      <MissedPaymentPrompt bill={missedBill(bill)} today={TODAY} compact={compact} />
    ))
    await then?.()
    await settle()
  },
]
interface MissedGiven {
  bill?: Partial<MissedBill>
  answers?: Answers
  compact?: boolean
}
const PLAN = { type: 'subscription', name: 'PLAN-A' }
const PAY = 'POST /api/bills/7/mark-paid'

const MISSED: readonly Scene[] = [
  missed('a bill, with the advice open', {}, () => press('missed-standing-order')),
  missed('a bill of a profile shared as View only', { bill: { profile_id: 2 } }),
  missed('a bill, paid outside the app', { answers: { [PAY]: { ok: true, paymentId: 91 } } }, () =>
    press('missed-paid-outside')
  ),
  missed('a bill that is gone', { answers: { [PAY]: 404 } }, () => press('missed-paid-outside')),
  missed(
    'a bill that is gone once its charge is looked for',
    { answers: { 'GET /api/bills/7/payments?occurrence=2027-01-10': 404 } },
    () => press('missed-link')
  ),
  missed('a bill, not marked', { answers: { [PAY]: 'breaks' } }, () =>
    press('missed-paid-outside')
  ),
  missed('a subscription', { bill: PLAN }),
  missed('a subscription, stopped', { bill: PLAN }, () => press('missed-stop-tracking')),
  missed(
    'a subscription, not stopped',
    { bill: PLAN, answers: { 'PUT /api/bills/7': 'breaks' } },
    () => press('missed-stop-tracking')
  ),
  missed('a subscription, still paid', { bill: PLAN }, () => press('missed-still-paying')),
  missed("a bill in Activity's row, its menu open", { compact: true }, () => press('missed-more')),
  missed("a subscription in Activity's row, its menu open", { bill: PLAN, compact: true }, () =>
    press('missed-more')
  ),
]

const charge = (id: number, more = {}) => ({
  ...{ id, date: '2026-11-17', amount: -14.99, currency: 'EUR', type: 'expense' },
  ...{ beneficiary: 'PAYEE-A', payor: null, description: null, account_id: 1 },
  ...more,
})
const check = (id: number, reason: string, more = {}) => ({
  ...{ bill_id: 7, bill_name: 'BILL-A', profile_id: 1, occurrence: '2026-11-15' },
  ...{ transaction_id: id, reason, amount: 14.99, expected: 9.99, charge: charge(id) },
  ...more,
})
const ask = (id: number, occurrence: string, more = {}) => ({
  ...{ bill_id: id, bill_name: `BILL-${id}`, profile_id: 1, occurrence, amount: 25 },
  ...more,
})
const LIST = 'GET /api/bills/payments-to-check'
const checks = (name: string, answers: Answers, then?: () => Promise<unknown>): Scene => [
  name,
  answers,
  async () => {
    open()
    await draw(() => <PaymentsToCheck />)
    await settle()
    await then?.()
    await settle()
  },
]
const autopaid = { payment_id: 5, payment_kind: 'autopay' }
const CHECKS: readonly Scene[] = [
  checks('every question', {
    [LIST]: {
      checks: [
        check(1, 'amount'),
        check(2, 'account', { charge: charge(2, { beneficiary: null }) }),
        check(3, 'tie'),
        check(4, 'replaces', { payment_id: 4, payment_kind: 'recorded', paid_date: '2026-11-14' }),
        check(5, 'replaces', autopaid),
        check(6, 'replaces', { ...autopaid, expected: 14.99 }),
      ],
      autopay: [
        ask(11, '2026-11-20', { more: 1 }),
        ask(12, '2026-11-21', { more: 3 }),
        ask(12, '2026-10-21'),
      ],
    },
  }),
  checks('of a profile shared as View only', {
    [LIST]: { checks: [check(1, 'amount', { profile_id: 2 })] },
  }),
  checks(
    "a charge that replaces a payment, and it's done",
    {
      [LIST]: { checks: [check(4, 'replaces', { payment_id: 4, payment_kind: 'recorded' })] },
      [PAY]: { ok: true, paymentId: 91, transactionId: 4 },
    },
    () => press('payment-check-pay')
  ),
  checks('a charge, not marked', { [LIST]: { checks: [check(1, 'tie')] }, [PAY]: 'breaks' }, () =>
    press('payment-check-pay')
  ),
  checks(
    'a no that was not saved',
    {
      [LIST]: { checks: [check(1, 'tie')] },
      'POST /api/bills/7/not-this-one': 'breaks',
    },
    () => press('payment-check-decline')
  ),
  checks(
    'a payment that was not added',
    {
      [LIST]: { autopay: [ask(11, '2026-11-20')] },
      'POST /api/bills/11/autopay': 'breaks',
    },
    () => press('payment-check-pay')
  ),
  checks(
    'a date that was not saved as unpaid',
    {
      [LIST]: { autopay: [ask(11, '2026-11-20')] },
      'POST /api/bills/11/autopay': 'breaks',
    },
    () => press('payment-check-decline')
  ),
]

const FORGET = 'POST /api/bills/7/forget-payee'
const wordsOff = (name: string, answers: Answers = {}, forgets = false): Scene => [
  name,
  answers,
  async () => {
    open()
    const bill = { id: 7, profile_id: 1, payee_pattern: ' WORDS-A ', payee_words_inert: 1 }
    await draw(() => <PayeeWordsOff bill={bill} />)
    if (forgets) await press('bill-payee-off-forget')
    await settle()
  },
]
const WORDS_OFF: readonly Scene[] = [
  wordsOff('payee words that find nothing'),
  wordsOff('payee words, being forgotten', { [FORGET]: 'waits' }, true),
  wordsOff('payee words, not forgotten', { [FORGET]: 'breaks' }, true),
  wordsOff('payee words, the server failed', { [FORGET]: 500 }, true),
  wordsOff('payee words, asked too often', { [FORGET]: 429 }, true),
  wordsOff('payee words, refused', { [FORGET]: new Refusal(409, { error: 'REFUSED-A' }) }, true),
]

const BILL = { id: 7, name: 'BILL-A', profile_id: 1 }
const UNDO = 'POST /api/bills/7/mark-unpaid'
const paid = (name: string, answers: Answers, act: () => Promise<unknown>): Scene => [
  name,
  answers,
  async () => {
    open()
    await draw(() => null)
    await act()
    await settle()
  },
]
const outside = { kind: 'outside' } as const
const PAID: readonly Scene[] = [
  paid('marked paid', { [PAY]: { ok: true, paymentId: 91 } }, () => markBillPaid(BILL, outside)),
  paid('marked paid, the answer lost', { [PAY]: 'unread' }, () => markBillPaid(BILL, outside)),
  paid('undone', {}, () => undoBillPayment(BILL)),
  paid('undone twice', { [UNDO]: 409 }, () => undoBillPayment(BILL)),
  paid('undone once the bill is gone', { [UNDO]: 404 }, () => undoBillPayment(BILL)),
  paid('not undone', { [UNDO]: 'breaks' }, () => undoBillPayment(BILL)),
]

const SCENES = [...MISSED, ...CHECKS, ...WORDS_OFF, ...PAID]

setTheStage({ now: new Date(2027, 0, 14, 12) })

describe('in English', () => {
  it.each(SCENES.map(([name]) => name))('%s', async (name) => {
    await play(SCENES, name)
    expect(words(await said())).toMatchSnapshot()
    strike()
  })

  const DAY = '2027-01-14'
  const since = '2026-12-08'
  it.each([
    ['this week', { frequency: 'weekly' }, '2027-01-10'],
    ['last week', { frequency: 'weekly' }, '2027-01-05'],
    ['two weeks ago', { frequency: 'weekly' }, '2026-12-28'],
    ['this month', { frequency: 'monthly' }, '2027-01-10'],
    ['last month', { frequency: 'monthly' }, '2026-12-30'],
    ['two months ago', { frequency: 'monthly' }, '2026-11-30'],
    ['this year', { frequency: 'yearly' }, '2027-01-10'],
    ['last year', { frequency: 'yearly' }, '2026-12-30'],
    ['two years ago', { frequency: 'yearly' }, '2025-12-30'],
    ['every two weeks', { frequency: 'biweekly' }, '2027-01-10'],
  ] as const)('asks whether it was paid: %s', (_when, { frequency }, occurrence) => {
    expect(
      missedQuestion(missedBill({ frequency }), { occurrence, since: null }, DAY)
    ).toMatchSnapshot()
  })
  it('asks whether a subscription was cancelled', () => {
    const plan = missedBill(PLAN)
    expect([
      missedQuestion(plan, { occurrence: '2027-01-08', since }, DAY),
      missedQuestion(plan, { occurrence: '2027-01-08', since: null }, DAY),
    ]).toMatchSnapshot()
  })
  it('says when to ask the bank for a standing order, and what it does', () => {
    const advice = (frequency: string, days: readonly number[], imports?: boolean) =>
      days.map((day) =>
        standingOrderAdvice(
          missedBill({ frequency }),
          `2027-01-${String(day).padStart(2, '0')}`,
          imports
        )
      )
    const week = [10, 11, 12, 13, 14, 15, 16]
    expect({
      weekly: advice('weekly', week),
      biweekly: advice('biweekly', week),
      monthly: advice('monthly', [3, 4, 5, 6, 13, 14, 15, 23, 24, 25, 26, 31]),
      yearly: advice('yearly', [10]),
      withoutImports: ['weekly', 'biweekly', 'monthly', 'yearly'].map(
        (frequency) => advice(frequency, [10], false)[0]
      ),
      daily: advice('daily', [10]),
    }).toMatchSnapshot()
  })
  it('says how a payment was made', () => {
    const kinds = ['outside', 'recorded', 'autopay', 'matched', 'confirmed'] as const
    expect(kinds.map((kind) => paymentLine({ kind, paid_date: '2027-01-10' }))).toMatchSnapshot()
  })
})

noPlainWordIsLeft(SCENES, [
  ...[
    'PROFILE-A',
    'PROFILE-B',
    'BILL-A',
    'BILL-11',
    'BILL-12',
    'PLAN-A',
    'PAYEE-A',
    'WORDS-A',
    'REFUSED-A',
  ],
])
