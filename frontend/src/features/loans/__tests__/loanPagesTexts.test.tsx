/**
 * The Loans page, a loan's own page with its four tabs, the chart under a card and the form that adds
 * one: each sentence in English, and no plain word left in the test language. What a press does is held
 * by loansPage.test.tsx and the forms' own tests. Invented names and amounts.
 */
import { describe, expect, it, vi } from 'vitest'
import { runScenario, templateOptions } from '../../../../../shared/loanScenarios'
import { amortizeLoan } from '../../../../../shared/loanSchedule'
import { Refusal, serverNowSays } from '../../../__tests__/fakeServer'
import {
  agree,
  byId,
  click,
  draw,
  noPlainWordIsLeft,
  one,
  play,
  press,
  pressButton,
  setTheStage,
  settle,
  type,
  words,
} from '../../../__tests__/scenes'
import { give } from '../../../components/lineForm/testing'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { invalidateEntity } from '../../../core/dataVersions'
import { setOrbitAddFailed } from '../../../core/orbitAdd'
import { toasts } from '../../../core/toastStore'
import Loans from '../../Loans'
import LoanCompare from '../LoanCompare'
import { formatsFor, timelineDescription } from '../loanCopy'
import LoanCosts from '../LoanCosts'
import { toLoanRow } from '../loanData'
import LoanForm from '../LoanForm'
import LoanPayoffChart from '../LoanPayoffChart'
import LoanSchedule from '../LoanSchedule'
import { loanTimeline } from '../loanTimeline'
import type { LoanInput } from '../../../../../shared/loanSchedule'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'
import type { StoredLoan } from '../loanData'
import type { PaidCell } from '../loanReview'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

const NOW = new Date(2026, 11, 22, 12)

/** On its bank's plan: two rate periods, an extra payment on a day of its own and one to come. */
const HOME: StoredLoan = {
  id: 1,
  name: 'Home loan',
  profile_id: 1,
  principal: 100000,
  interest_rate: 3.45,
  term_months: 240,
  start_date: '2024-01-10',
  repayment_type: 'annuity',
  interest_method: 'proportional',
  bank_rounding: 1,
  payout_date: '2023-11-30',
  interest_only_months: null,
  residual_amount: null,
  in_net_worth: 1,
  property_account_id: 70,
  rate_periods: [
    { rate: 2.95, start_month: 13, end_month: 24 },
    { rate: 4.125, start_month: 61, end_month: null },
  ],
  prepayments: [
    { id: 11, month: 10, amount: 2000, note: 'NOTE-A', paid_on: '2024-10-18' },
    { id: 12, month: 40, amount: 1500, note: '', paid_on: null },
  ],
  insurances: [
    {
      id: 21,
      name: 'POLICY-A',
      yearly_amount: 180,
      renewal_date: '2024-02-01',
      until_loan_end: 1,
    },
    { id: 22, name: 'POLICY-B', yearly_amount: 96, renewal_date: '2024-06-15', until_loan_end: 0 },
  ],
  fees: [{ id: 31, date: '2024-01-10', amount: 50, note: 'NOTE-B' }],
}
/** The app's own estimate, and nothing on it. */
const CAR: StoredLoan = {
  id: 2,
  name: 'Car loan',
  profile_id: 1,
  principal: 9000,
  interest_rate: 6,
  term_months: 36,
  start_date: '2026-06-01',
  rate_periods: [],
  prepayments: [],
}
const PAID: StoredLoan = {
  ...CAR,
  id: 3,
  name: 'Paid loan',
  term_months: 6,
  start_date: '2025-01-15',
}
/** Paid off, by a server that names no day it ended on. */
const SETTLED: StoredLoan = {
  ...CAR,
  ...{ id: 7, name: 'Settled loan', start_date: '' },
  ...{ remaining_balance: 0, monthly_payment: 0, next_payment_date: null, payoff_date: null },
}
const UNDATED: StoredLoan = { ...CAR, id: 4, name: 'Undated loan', start_date: '' }
const THEIRS: StoredLoan = { ...HOME, id: 5, name: 'Their loan', profile_id: 2 }
const NOBODYS: StoredLoan = { ...CAR, id: 6, name: 'Lost loan', profile_id: 9 }
/** As the Worker's list has one: its rate periods and extra payments are in its own read. */
const { rate_periods: _periods, prepayments: _extras, ...LISTED } = HOME

const WORTH = {
  accounts: [{ id: 70, name: 'HOUSE-A', type: 'property', in_net_worth: 1 }],
  loanLines: [
    { id: 1, name: 'Home loan', property_account_id: 70, answer: 1 },
    { id: 8, name: 'LOAN-B', property_account_id: 70, answer: 1 },
  ],
}

/** Nothing on this device looks like one of the loan's payments. */
const HISTORY = {
  today: '2026-12-22',
  due: [],
  next: null,
  linked: [],
  found: [],
  questions: [],
  not_found: [],
  counts: { due: 0, linked: 0, found: 0, asked: 0, not_found: 0 },
}

const here = () => {
  // Written since the scene before: its loans are read again.
  invalidateEntity('loans')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  Element.prototype.scrollIntoView = () => {}
  window.scrollBy = () => {}
  const profiles = [
    { id: 1, name: 'Flat', is_owner: true },
    { id: 2, name: 'OWNER-B', is_owner: false },
  ]
  setProfiles(profiles as never)
  setCurrentProfile(profiles[0] as never)
  setPage('loans')
  setOrbitAddFailed(false)
}

/** The page at an address, with these loans, and what the presses in it do. */
const page = (
  name: string,
  hash: string,
  {
    loans = [HOME],
    says = {},
    act = async () => {},
  }: {
    loans?: StoredLoan[] | Answer
    says?: Readonly<Record<string, Answer>>
    act?: () => Promise<unknown>
  } = {}
): Scene => [
  name,
  {
    'GET /api/loans': loans,
    ...Object.fromEntries(
      (Array.isArray(loans) ? (loans as StoredLoan[]) : []).map((loan) => [
        `GET /api/loans/${loan.id}`,
        loan,
      ])
    ),
    'GET /api/bills': [],
    ...Object.fromEntries(
      [1, 2, 3, 4, 5].map((loan_id) => [
        `GET /api/loans/${loan_id}/history`,
        { ...HISTORY, loan_id },
      ])
    ),
    'GET /api/dashboard/net-worth?parts=1': WORTH,
    ...says,
  },
  async () => {
    here()
    window.location.hash = hash
    await draw(() => <Loans />)
    await act()
  },
]
/** Several presses and values typed, one after the other. */
const then =
  (...steps: (() => Promise<unknown>)[]) =>
  async () => {
    for (const step of steps) await step()
  }
const on =
  (id: string, at = 0) =>
  () =>
    press(id, at)
const typed = (id: string, value: string) => () => type(`[data-test-id="${id}"]`, value)
const send = (id: string) => async () => {
  one(`[data-test-id="${id}"] form`).dispatchEvent(
    new Event('submit', { bubbles: true, cancelable: true })
  )
  await settle()
}
const confirmed = async () => {
  await agree()
  await settle()
}
const menu = (item: string) => then(on('loans-item-menu'), on(`loans-item-${item}`))
const removeButton = (id: string) => () => click(`[data-test-id="${id}"] button`)
const REFUSED = new Refusal(400, { error: 'REFUSED-A' })

const OVERVIEW: readonly Scene[] = [
  page('no loans', '#loans', { loans: [] }),
  page('the loans, not read yet', '#loans', { loans: 'waits' }),
  page('the loans, not read', '#loans', { loans: 'breaks' }),
  [
    'the loans, offline',
    { 'GET /api/loans': 'offline' },
    async () => {
      here()
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
      window.location.hash = '#loans'
      await draw(() => <Loans />)
    },
  ],
  page('the loans', '#loans', { loans: [HOME, CAR, PAID, UNDATED, THEIRS, NOBODYS] }),
  [
    'the loans, with no add button in the corner',
    { 'GET /api/loans': [CAR] },
    async () => {
      here()
      setOrbitAddFailed(true)
      window.location.hash = '#loans'
      await draw(() => <Loans />)
    },
  ],
  page('one loan left to pay', '#loans', { loans: [HOME, PAID] }),
  page('every loan paid off', '#loans', { loans: [PAID] }),
  page('no loan with a date', '#loans', { loans: [UNDATED] }),
  page('a loan paid off, on no known day', '#loans', { loans: [SETTLED] }),
  page("a card's menu", '#loans', { act: on('loans-item-menu') }),
  page('a loan to delete', '#loans', { act: menu('delete') }),
  page('a loan deleted', '#loans', { act: then(menu('delete'), confirmed) }),
  page('a loan deleted elsewhere', '#loans', {
    act: then(menu('delete'), confirmed),
    says: { 'DELETE /api/loans/1': 404 },
  }),
  page('a loan not deleted', '#loans', {
    act: then(menu('delete'), confirmed),
    says: { 'DELETE /api/loans/1': 'breaks' },
  }),
  page('the loans, not read again', '#loans', {
    act: async () => {
      serverNowSays({ 'GET /api/loans': 'breaks' })
      invalidateEntity('loans')
      await settle()
    },
  }),
  page('the chart under a card', '#loans', { act: on('loans-item-chart-toggle') }),
  page('the chart of a loan with no dates', '#loans', {
    loans: [UNDATED],
    act: on('loans-item-chart-toggle'),
  }),
  page('the chart, not read yet', '#loans', {
    loans: [LISTED as StoredLoan],
    says: { 'GET /api/loans/1': 'waits' },
    act: on('loans-item-chart-toggle'),
  }),
  page('the chart, not read', '#loans', {
    loans: [LISTED as StoredLoan],
    says: { 'GET /api/loans/1': 'breaks' },
    act: on('loans-item-chart-toggle'),
  }),
]

const DETAIL: readonly Scene[] = [
  page('a loan, not read yet', '#loans/1', { loans: 'waits' }),
  page('a loan that is not here', '#loans/99'),
  page("a loan's payments, not read yet", '#loans/1', {
    loans: [LISTED as StoredLoan],
    says: { 'GET /api/loans/1': 'waits' },
  }),
  page("a loan's payments, not read", '#loans/1', {
    loans: [LISTED as StoredLoan],
    says: { 'GET /api/loans/1': 'breaks' },
  }),
  page('a loan', '#loans/1'),
  page('a loan to delete, from its page', '#loans/1', { act: removeButton('loans-detail-delete') }),
  page('a loan paid off', '#loans/3', { loans: [PAID] }),
  page('a loan with no dates', '#loans/4', { loans: [UNDATED] }),
  page("someone else's loan", '#loans/5', { loans: [THEIRS] }),
]

/** Compare with these picks in the address. */
const compare = (name: string, picks: string, loans: StoredLoan[] = [HOME]) =>
  page(name, `#loans/${loans[0].id}/compare${picks && `?${picks}`}`, { loans })
const COMPARE: readonly Scene[] = [
  compare('nothing picked', ''),
  compare('nothing picked, one extra payment saved', '', [
    { ...CAR, prepayments: [{ id: 1, month: 12, amount: 500, note: '' }] },
  ]),
  compare('nothing picked, against another what-if', 'a=more-each-month.100.shorten'),
  compare('more each month', 'b=more-each-month.100.shorten'),
  compare('more each month, paying less each month', 'b=more-each-month.100.lower'),
  compare('more each month, in both modes', 'b=more-each-month.100.both'),
  compare('the installment rounded up', 'b=round-up.700.shorten'),
  compare('a one-off payment', 'b=one-payment.5000.13.shorten'),
  compare('a yearly bonus', 'b=yearly-bonus.1000.6.lower'),
  compare('one extra installment a year', 'b=extra-installment.12.shorten'),
  compare('done by a date', 'b=done-by.2'),
  compare('a higher rate', 'b=rate-change.1', [CAR]),
  compare('one what-if against another', 'b=one-payment.500.1.shorten&a=rate-change.-1', [CAR]),
  compare('only the last payment left', '', [{ ...CAR, term_months: 8 }]),
]

const addExtra = then(
  on('loans-extra-add'),
  typed('loans-extra-amount', '250'),
  send('loans-extra-form')
)
const EXTRAS: readonly Scene[] = [
  page('no extra payments', '#loans/2/extras', { loans: [CAR] }),
  page('extra payments and rate periods', '#loans/1/extras'),
  page('rate periods of a loan with no dates', '#loans/4/extras', {
    loans: [{ ...UNDATED, rate_periods: HOME.rate_periods, prepayments: HOME.prepayments }],
  }),
  page('a rate period today is in', '#loans/1/extras', {
    loans: [{ ...HOME, rate_periods: [{ rate: 2.95, start_month: 13, end_month: 48 }] }],
  }),
  page("someone else's extra payments", '#loans/5/extras', { loans: [THEIRS] }),
  page('a new extra payment', '#loans/2/extras', { loans: [CAR], act: on('loans-extra-add') }),
  page('a new extra payment, on the bank plan', '#loans/1/extras', { act: on('loans-extra-add') }),
  page('a new extra payment, its days open', '#loans/1/extras', {
    act: then(on('loans-extra-add'), on('loans-extra-paid-on')),
  }),
  page('a new extra payment on a loan with no dates', '#loans/4/extras', {
    loans: [UNDATED],
    act: on('loans-extra-add'),
  }),
  page('a new extra payment with no day', '#loans/2/extras', {
    loans: [CAR],
    act: then(
      on('loans-extra-add'),
      typed('loans-extra-paid-on', ''),
      typed('loans-extra-amount', '250'),
      send('loans-extra-form')
    ),
  }),
  page('an extra payment being changed', '#loans/1/extras', { act: on('loans-extra-edit') }),
  page('a day after a due date', '#loans/1/extras', {
    act: then(on('loans-extra-add'), typed('loans-extra-paid-on', '2027-01-15')),
  }),
  page('a due date', '#loans/1/extras', {
    act: then(on('loans-extra-add'), typed('loans-extra-paid-on', '2027-01-10')),
  }),
  page('an extra payment added on a day', '#loans/1/extras', {
    act: then(
      on('loans-extra-add'),
      typed('loans-extra-paid-on', '2027-01-15'),
      typed('loans-extra-amount', '250'),
      send('loans-extra-form')
    ),
  }),
  page('an extra payment added with a payment', '#loans/2/extras', {
    loans: [CAR],
    act: addExtra,
  }),
  page('an extra payment being added', '#loans/2/extras', {
    loans: [CAR],
    act: addExtra,
    says: { 'POST /api/loans/2/prepayments': 'waits' },
  }),
  page('an extra payment not added', '#loans/2/extras', {
    loans: [CAR],
    act: addExtra,
    says: { 'POST /api/loans/2/prepayments': 'breaks' },
  }),
  page('an extra payment on a day, changed', '#loans/1/extras', {
    act: then(on('loans-extra-edit'), send('loans-extra-form')),
  }),
  page('an extra payment with a payment, changed', '#loans/1/extras', {
    act: then(on('loans-extra-edit', 1), send('loans-extra-form')),
  }),
  page('an extra payment not changed', '#loans/1/extras', {
    act: then(on('loans-extra-edit', 1), send('loans-extra-form')),
    says: { 'PUT /api/loans/1/prepayments/12': 'breaks' },
  }),
  page('an extra payment on a day, to remove', '#loans/1/extras', {
    act: removeButton('loans-extra-delete'),
  }),
  page('an extra payment with a payment, to remove', '#loans/1/extras', {
    act: () => click('[data-test-id="loans-extra-delete"] button', 1),
  }),
  page('an extra payment removed', '#loans/1/extras', {
    act: then(removeButton('loans-extra-delete'), confirmed),
  }),
  page('an extra payment removed elsewhere', '#loans/1/extras', {
    act: then(removeButton('loans-extra-delete'), confirmed),
    says: { 'DELETE /api/loans/1/prepayments/11': 404 },
  }),
  page('an extra payment not removed', '#loans/1/extras', {
    act: then(removeButton('loans-extra-delete'), confirmed),
    says: { 'DELETE /api/loans/1/prepayments/11': 'breaks' },
  }),
]

const addPolicy = then(
  on('loans-policy-add'),
  typed('loans-policy-name', 'POLICY-C'),
  typed('loans-policy-amount', '240'),
  typed('loans-policy-renewal', '2027-03-01'),
  send('loans-policy-form')
)
const addFee = then(
  on('loans-fee-add'),
  typed('loans-fee-date', '2026-12-01'),
  typed('loans-fee-amount', '25'),
  send('loans-fee-form')
)
const COSTS: readonly Scene[] = [
  page('a loan with no costs added', '#loans/2/costs', { loans: [CAR] }),
  page('a loan with its costs', '#loans/1/costs'),
  page("someone else's costs", '#loans/5/costs', { loans: [THEIRS] }),
  page('a new policy', '#loans/1/costs', { act: on('loans-policy-add') }),
  page('a policy being changed', '#loans/1/costs', { act: on('loans-policy-change') }),
  page('a new fee', '#loans/1/costs', { act: on('loans-fee-add') }),
  page('a fee being changed', '#loans/1/costs', { act: on('loans-fee-change') }),
  page('a policy added', '#loans/1/costs', { act: addPolicy }),
  page('a policy not added', '#loans/1/costs', {
    act: addPolicy,
    says: { 'POST /api/loans/1/insurances': 'breaks' },
  }),
  page('a policy being added', '#loans/1/costs', {
    act: addPolicy,
    says: { 'POST /api/loans/1/insurances': 'waits' },
  }),
  page('a policy changed', '#loans/1/costs', {
    act: then(on('loans-policy-change'), send('loans-policy-form')),
  }),
  page('a policy to remove', '#loans/1/costs', { act: removeButton('loans-policy-remove') }),
  page('a policy removed', '#loans/1/costs', {
    act: then(removeButton('loans-policy-remove'), confirmed),
  }),
  page('a policy removed elsewhere', '#loans/1/costs', {
    act: then(removeButton('loans-policy-remove'), confirmed),
    says: { 'DELETE /api/loans/1/insurances/21': 404 },
  }),
  page('a policy not removed', '#loans/1/costs', {
    act: then(removeButton('loans-policy-remove'), confirmed),
    says: { 'DELETE /api/loans/1/insurances/21': 'breaks' },
  }),
  page('a fee added', '#loans/1/costs', { act: addFee }),
  page('a fee not added', '#loans/1/costs', {
    act: addFee,
    says: { 'POST /api/loans/1/fees': 'breaks' },
  }),
  page('a fee being added', '#loans/1/costs', {
    act: addFee,
    says: { 'POST /api/loans/1/fees': 'waits' },
  }),
  page('a fee changed', '#loans/1/costs', {
    act: then(on('loans-fee-change'), send('loans-fee-form')),
  }),
  page('a fee to remove', '#loans/1/costs', { act: removeButton('loans-fee-remove') }),
  page('a fee removed', '#loans/1/costs', {
    act: then(removeButton('loans-fee-remove'), confirmed),
  }),
  page('a fee removed elsewhere', '#loans/1/costs', {
    act: then(removeButton('loans-fee-remove'), confirmed),
    says: { 'DELETE /api/loans/1/fees/31': 404 },
  }),
  page('a fee not removed', '#loans/1/costs', {
    act: then(removeButton('loans-fee-remove'), confirmed),
    says: { 'DELETE /api/loans/1/fees/31': 'breaks' },
  }),
]

/** The form that adds a loan or changes one. */
const form = (
  name: string,
  loan: StoredLoan | null,
  act: () => Promise<unknown> = async () => {},
  says: Readonly<Record<string, Answer>> = {}
): Scene => [
  name,
  { 'GET /api/dashboard/net-worth?parts=1': WORTH, ...says },
  async () => {
    here()
    const row = loan && toLoanRow(loan, '2026-12-22', 1)
    await draw(() => <LoanForm loan={row} onClose={() => {}} />)
    await act()
  },
]
const filled = async () => {
  give(byId('loans-form-name'), 'LOAN-C')
  give(byId('loans-form-principal'), '9000')
  give(byId('loans-form-rate'), '4')
  give(byId('loans-form-term'), '48')
  give(byId('loans-form-start-date'), '2027-01-05')
  await settle()
}
const saved = async () => {
  one('[data-test-id="loans-modal"] form').dispatchEvent(
    new Event('submit', { bubbles: true, cancelable: true })
  )
  await settle()
}
const FORM: readonly Scene[] = [
  form('a new loan', null),
  form('a loan to change', HOME),
  form('a loan to change, its rate periods not read yet', LISTED as StoredLoan, undefined, {
    'GET /api/loans/1': 'waits',
  }),
  form('a loan to change, its rate periods not read', LISTED as StoredLoan, undefined, {
    'GET /api/loans/1': 'breaks',
  }),
  form('the bank section, with no type yet', null, on('line-add-repayment_type')),
  form('the bank section, for a residual value', HOME, async () => {
    give(byId('loans-form-type'), 'annuity_residual')
    await settle()
  }),
  form('a loan added', null, then(filled, saved)),
  form('a loan being added', null, then(filled, saved), { 'POST /api/loans': 'waits' }),
  form('a loan not added', null, then(filled, saved), { 'POST /api/loans': 'breaks' }),
  form('a loan refused', null, then(filled, saved), { 'POST /api/loans': REFUSED }),
  form('a loan changed', HOME, saved),
  form('the bank section, to tell us more', HOME, () =>
    pressButton('[data-test-id="loans-form-bank-ask"]')
  ),
  [
    'a loan added for a payment, its answer lost',
    {
      'GET /api/dashboard/net-worth?parts=1': WORTH,
      'POST /api/loans': 'unread',
      'GET /api/loans': [],
    },
    async () => {
      here()
      await draw(() => <LoanForm loan={null} onClose={() => {}} onCreated={async () => {}} />)
      await filled()
      await saved()
    },
  ],
  [
    'a new loan, from a payment',
    { 'GET /api/dashboard/net-worth?parts=1': { accounts: [], loanLines: [] } },
    async () => {
      here()
      await draw(() => (
        <LoanForm
          loan={null}
          prefill={{ name: 'LOAN-D', earliest: '2026-10-05', note: '' }}
          onClose={() => {}}
        />
      ))
    },
  ],
]

/** What no saved loan can be: its rate rises, its installment stays, and it's never repaid. */
const NEVER: LoanInput = {
  principal: 9000,
  interest_rate: 6,
  term_months: 60,
  start_date: '2026-06-01',
  rate_periods: [{ rate: 60, start_month: 13, end_month: null }],
  prepayments: [{ id: 1, month: 3, amount: 100, note: '', paid_on: null }],
  on_rate_change: 'keep-installment',
}
const f = formatsFor('EUR')
const card = (name: string, draws: () => Parameters<typeof draw>[0]): Scene => [
  name,
  {},
  async () => {
    here()
    await draw(draws())
  },
]
const schedule = amortizeLoan(NEVER)
const PAID_CELLS = new Map<string, PaidCell>([
  ['2026-06-01', { kind: 'paid', day: '2026-06-02', amounts: [100, 74], payments: [] }],
  ['2026-07-01', { kind: 'outside', payments: [] }],
  ['2026-08-01', { kind: 'open' }],
])
const CARDS: readonly Scene[] = [
  card('Compare, for a loan never repaid', () => () => (
    <LoanCompare
      loan={NEVER}
      from={7}
      options={templateOptions(NEVER, 7)}
      b={null}
      a={null}
      onPick={() => {}}
      formats={f}
      axisMoney={f.wholeMoney}
    />
  )),
  card('the costs of a loan never repaid', () => () => (
    <LoanCosts
      loanId={2}
      loanName="Car loan"
      input={NEVER}
      policies={[]}
      fees={[]}
      canWrite
      ownerName=""
      formats={f}
      today="2026-12-22"
    />
  )),
  card('the schedule of a loan never repaid', () => () => (
    <LoanSchedule
      rows={schedule.rows}
      events={schedule.events}
      startDate={NEVER.start_date}
      loanName="Car loan"
      neverPaysOffFrom={runScenario(NEVER, 1).neverPaysOffFrom}
      formats={f}
      paid={PAID_CELLS}
      interim={{
        amount: 25.5,
        days: 17,
        from: '2026-04-14',
        to: '2026-05-01',
        principal: 9000,
        rate: 6,
      }}
      interimPaid={{ kind: 'outside', payments: [] }}
    />
  )),
  card('the interim interest, paid', () => () => (
    <LoanSchedule
      rows={schedule.rows}
      loanName="Car loan"
      neverPaysOffFrom={null}
      formats={f}
      paid={PAID_CELLS}
      interim={{
        ...{ amount: 25.5, days: 17, principal: 9000, rate: 6 },
        ...{ from: '2026-04-14', to: '2026-05-01' },
      }}
      interimPaid={{ kind: 'paid', day: '2026-05-02', amounts: [25.5], payments: [] }}
    />
  )),
  card('a schedule with nothing in it', () => () => (
    <LoanSchedule rows={[]} loanName="Car loan" neverPaysOffFrom={null} formats={f} />
  )),
  card('the chart of a loan never repaid', () => () => (
    <LoanPayoffChart
      id="chart"
      timeline={loanTimeline(NEVER, '2026-12-22')}
      today="2026-12-22"
      description={timelineDescription(loanTimeline(NEVER, '2026-12-22'), f)}
      formats={f}
      axisMoney={f.wholeMoney}
    />
  )),
]
const SCHEDULE: readonly Scene[] = [
  page('Month by month, on the bank plan', '#loans/1/schedule'),
  page('Month by month', '#loans/2/schedule', { loans: [CAR] }),
]

const SCENES: readonly Scene[] = [
  ...OVERVIEW,
  ...DETAIL,
  ...COMPARE,
  ...SCHEDULE,
  ...EXTRAS,
  ...COSTS,
  ...FORM,
  ...CARDS,
]

setTheStage({ now: NOW })

/** What a part of the page says: without the payments to pick from, one for each month. */
const says = async (name: string, part?: string) => {
  await play(SCENES, name)
  const shown = (part ? one(part) : document.body).cloneNode(true) as HTMLElement
  for (const menu of shown.querySelectorAll('select[data-test-id$="-month"]'))
    menu.replaceChildren()
  // The amounts on a chart's axis: Node 22 writes "€25.0K", and Node 25 "€25K".
  return words(shown).map((text) => text.replace(/^(€\d+)\.0(?=K?$)/, '$1'))
}
const at = (id: string) => `[data-test-id="${id}"]`

describe('in English', () => {
  it.each([
    [
      'no loans',
      [
        'No loans yet',
        'Add one to see what is left to pay, when it ends and what it costs in interest.',
        'Add a loan',
      ],
    ],
    ['the loans, with no add button in the corner', ['Add loan']],
    ['the loans, not read yet', ['Your loans', 'Loading your loans']],
    ['the loans, not read', ['Your loans did not load. Try again in a moment.', 'Try again']],
    [
      'the loans, offline',
      ['You are offline, so your loans cannot load. They will once you reconnect.'],
    ],
    ['one loan left to pay', ['for 1 loan']],
    ['every loan paid off', ['All paid off', 'Every loan here is paid off.']],
    ['no loan with a date', ['No due dates']],
    ["a card's menu", ['Add an extra payment', 'See every payment', 'Edit', 'Delete']],
    ['the chart of a loan with no dates', ['Hide chart: Undated loan']],
    ['the chart, not read yet', ["Loading the loan's payments", 'Home loan: payments over time']],
    ['the chart, not read', ["This loan's payments did not load. Try again in a moment."]],
    ['the chart of a loan never repaid', ['Never repaid at this rate']],
    ['a loan, not read yet', ['Loading the loan']],
    [
      'a loan that is not here',
      [
        'This loan is not here',
        'It may have been deleted, or it belongs to a profile that is not selected. Your other loans are on the overview.',
        'Back to all loans',
      ],
    ],
    ["a loan's payments, not read yet", ["Loading the loan's payments"]],
    ["a loan's payments, not read", ["This loan's payments did not load. Try again in a moment."]],
    [
      'a loan paid off',
      ['Paid off', 'This loan is paid off, so there is nothing left to compare.'],
    ],
    ['a loan with no dates', ['No due dates: the start date cannot be read']],
    ["someone else's loan", ['This loan belongs to OWNER-B. Switch to OWNER-B to change it.']],
    [
      "someone else's extra payments",
      ['This loan belongs to OWNER-B. Switch to OWNER-B to add, change or remove extra payments.'],
    ],
    [
      "someone else's costs",
      ['This loan belongs to OWNER-B. Switch to OWNER-B to change its insurance and fees.'],
    ],
  ])('says so: %s', async (name, sentences) => {
    expect(await says(name)).toEqual(expect.arrayContaining(sentences))
  })

  it('the loans, each on its card', async () => {
    expect(await says('the loans', at('loans-summary'))).toMatchInlineSnapshot(`
      [
        "Owed in total",
        "€197,194.49",
        "Paid each month",
        "€1,971.47",
        "across 5 loans",
        "Next to finish",
        "Car loan",
        "in May 2029",
      ]
    `)
    const cards = [...document.querySelectorAll(at('loans-item'))].map((card) => words(card))
    expect(cards[0]).toMatchInlineSnapshot(`
      [
        "Home loan",
        "Done in February 2043",
        "More actions for Home loan",
        "Owed",
        "€86,723.05",
        "Installment",
        "€575.04",
        "Rate",
        "3.45%",
        ":  of",
        "13% repaid",
        "€13,276.95",
        "€100,000.00",
        "What if",
        "Show chart: Home loan",
      ]
    `)
    expect(byId('loans-item-progress-percent').parentElement!.textContent).toBe(
      '13% repaid: €13,276.95 of €100,000.00'
    )
    expect(cards.map((card) => card[1])).toMatchInlineSnapshot(`
      [
        "Done in February 2043",
        "Done in May 2029",
        "Paid off in June 2025",
        "No due dates: the start date cannot be read",
        "Done in February 2043",
        "Done in May 2029",
      ]
    `)
    expect([cards[4][2], cards[5][2]]).toEqual(['Belongs to OWNER-B', 'Belongs to another profile'])
  })

  it('the chart under a card', async () => {
    expect(await says('the chart under a card', at('loans-item-chart'))).toMatchInlineSnapshot(`
      [
        "36 of 230 payments made, and €2,000 paid extra. The last is due in February 2043.",
        "Close",
        "Repaid so far",
        "€13,276.95",
        "Still owed",
        "€86,723.05",
        "Months left",
        "194",
        "Last payment",
        "Feb 2043",
        "What is owed, from the first payment to the last",
        "The balance falls from €100,000.00 to nothing with payment 230, in February 2043. Today, after payment 36, €86,723.05 is owed. An extra payment of €2,000.00 with payment 10, in October 2024. A planned extra payment of €1,500.00 with payment 40, in April 2027.",
        "€0",
        "€25K",
        "€50K",
        "€75K",
        "€100K",
        "2024",
        "2026",
        "2028",
        "2030",
        "2032",
        "2034",
        "2036",
        "2038",
        "2040",
        "Extra payment of €2,000.00 with payment 10, Oct 2024",
        "+€2,000",
        "Planned extra payment of €1,500.00 with payment 40, Apr 2027",
        "+€1,500",
        "Feb 2043",
        "Today",
      ]
    `)
  })

  it("a loan's own page", async () => {
    await play(SCENES, 'a loan')
    expect(byId('loans-detail-facts').textContent).toBe(
      '€86,723.05 owed€575.04 a month3.45% rateNext payment 10 Jan 2027Done in February 2043'
    )
    expect(words(one('[role="tablist"]'))).toEqual([
      'Compare',
      'Month by month',
      'Extra payments',
      'Costs',
    ])
  })

  it.each([
    [
      'nothing picked',
      [
        'As planned the loan is done in February 2043, with €39,645 paid in interest.',
        'A: As planned, With your 2 saved extra payments',
        'Pick a what-if above to compare it with your loan as planned.',
        'What is still owed each month, as planned.',
        'Balance owed over time',
        'A, As planned: repaid in February 2043.',
        'A: Feb 2043',
      ],
    ],
    ['nothing picked, one extra payment saved', ['With your saved extra payment']],
    ['nothing picked, against another what-if', ['Pick a what-if above to compare it with A.']],
    [
      'only the last payment left',
      ['Only the last payment is left, so there is nothing left to compare.'],
    ],
    [
      'Compare, for a loan never repaid',
      [
        'As planned this loan is never repaid: the installment no longer covers the interest.',
        'Never',
        'A, As planned: never repaid.',
        'A: never repaid',
      ],
    ],
    ['a yearly bonus', ['Amount', 'Every']],
    ['a one-off payment', ['Amount', 'When']],
    ['one extra installment a year', ['Every']],
    ['the installment rounded up', ['Pay each month']],
    [
      'done by a date',
      ['Done', 'B: Done 2 years sooner, Finish sooner, by paying more each month'],
    ],
    [
      'a higher rate',
      [
        'Rate from the next payment',
        'B: Rate 1 point higher, The installment changes with the rate',
        'A: As planned, Your loan as it stands',
        'same end date',
        'Extra interest',
      ],
    ],
    [
      'one what-if against another',
      [
        'Back to as planned',
        'What is still owed each month: A (Rate 1 point lower) against B (€500 with the next payment).',
      ],
    ],
  ])('Compare says: %s', async (name, sentences) => {
    expect(await says(name)).toEqual(expect.arrayContaining(sentences))
  })

  it('Compare, with a what-if', async () => {
    expect(await says('more each month', at('loans-compare'))).toMatchInlineSnapshot(`
      [
        "What if",
        "A bit more each month",
        "Round the installment up",
        "One-off payment",
        "Yearly bonus",
        "One extra installment a year",
        "Done by a date",
        "Rate change",
        "More each month",
        "More each month",
        "Lower by €25",
        "−25",
        "Suggested amounts",
        "Suggested amounts",
        "€25",
        "€50",
        "€100",
        "Raise by €25",
        "+25",
        "What the extra payments do",
        "Finish sooner",
        "Pay less each month",
        "Compare both modes",
        "Use as A",
        "You pay €19,279 extra and €3,470 less interest. Done in January 2043, a month sooner.",
        "A: As planned, With your 2 saved extra payments",
        "A",
        "As planned",
        "With your 2 saved extra payments",
        "Done in",
        "Feb 2043",
        "Installment now",
        "€575.04",
        "then €573.83 from May 2027",
        "Total interest",
        "€39,645.49",
        "Interest saved",
        "–",
        "Paid extra",
        "€3,500.00",
        "B: €100 more each month, Finish sooner",
        "B",
        "€100 more each month",
        "Finish sooner",
        "Done in",
        "Jan 2043",
        "a month sooner",
        "Installment now",
        "€575.04",
        "plus €100.00 extra a month",
        "falls to €129.85 by Dec 2042",
        "Total interest",
        "€36,175.56",
        "Interest saved",
        "€3,469.93",
        "Paid extra",
        "€22,779.32",
        "What is still owed each month: A (as planned) against B (€100 more each month).",
        "Balance owed over time",
        "A, As planned: repaid in February 2043. B, €100 more each month: repaid in January 2043.",
        "€0",
        "€25K",
        "€50K",
        "€75K",
        "€100K",
        "2028",
        "2031",
        "2034",
        "2037",
        "2040",
        "2043",
        "A: Feb 2043",
        "B: Jan 2043",
        "a month sooner · €3,470 less interest",
      ]
    `)
  })

  it('Compare, in both modes', async () => {
    const all = await says('more each month, in both modes', at('loans-compare'))
    expect(all.slice(all.indexOf('Back to as planned') + 1)).toMatchInlineSnapshot(`
      [
        "What if",
        "A bit more each month",
        "Round the installment up",
        "One-off payment",
        "Yearly bonus",
        "One extra installment a year",
        "Done by a date",
        "Rate change",
        "More each month",
        "More each month",
        "Lower by €25",
        "−25",
        "Suggested amounts",
        "Suggested amounts",
        "€25",
        "€50",
        "€100",
        "Raise by €25",
        "+25",
        "What the extra payments do",
        "Finish sooner",
        "Pay less each month",
        "Compare both modes",
        "Finishing sooner ends in January 2043, for about the same interest. Paying less each month frees a little more with each extra payment, €445.19 a month by December 2042.",
        "Finish sooner, €100 more each month",
        "Finish sooner",
        "€100 more each month",
        "Done in",
        "Jan 2043",
        "a month sooner",
        "Installment now",
        "€575.04",
        "plus €100.00 extra a month",
        "falls to €129.85 by Dec 2042",
        "Total interest",
        "€36,175.56",
        "Interest saved",
        "€3,469.93",
        "Paid extra",
        "€22,779.32",
        "Pay less each month, €100 more each month",
        "Pay less each month",
        "€100 more each month",
        "Done in",
        "Jan 2043",
        "a month sooner",
        "Installment now",
        "€575.04",
        "plus €100.00 extra a month",
        "falls to €129.85 by Dec 2042",
        "Total interest",
        "€36,175.56",
        "Interest saved",
        "€3,469.93",
        "Paid extra",
        "€22,779.32",
        "What is still owed each month, finishing sooner against paying less each month.",
        "Balance owed over time",
        "Finish sooner: repaid in January 2043. Pay less each month: repaid in January 2043.",
        "€0",
        "€25K",
        "€50K",
        "€75K",
        "€100K",
        "2028",
        "2031",
        "2034",
        "2037",
        "2040",
        "2043",
        "Finish sooner: Jan 2043",
        "Pay less each month: Jan 2043",
        "Finish sooner: a month sooner · €3,470 less interest",
        "Pay less each month: a month sooner · €3,470 less interest",
      ]
    `)
  })

  it('Compare, paying less each month', async () => {
    const side = await says('more each month, paying less each month', at('loans-compare-side-b'))
    expect(side).toMatchInlineSnapshot(`
      [
        "B",
        "€100 more each month",
        "Pay less each month",
        "Done in",
        "Jan 2043",
        "a month sooner",
        "Installment now",
        "€575.04",
        "plus €100.00 extra a month",
        "falls to €129.85 by Dec 2042",
        "Total interest",
        "€36,175.56",
        "Interest saved",
        "€3,469.93",
        "Paid extra",
        "€22,779.32",
      ]
    `)
  })

  it('Month by month', async () => {
    const all = await says('the schedule of a loan never repaid')
    expect(all.slice(0, all.indexOf('4'))).toMatchInlineSnapshot(`
      [
        "Payments",
        "12",
        "Last payment",
        "1 May 2027",
        "Interest in all",
        "€517.62",
        "€25.50 of it interim",
        "Download CSV",
        "From payment 13 the installment no longer covers the interest, so this loan is never repaid. The table stops there.",
        "Schedule for Car loan",
        "#",
        "Due",
        "Paid",
        "Installment",
        "Interest",
        "Principal",
        "Extra",
        "Balance",
        "Rate",
        "Note",
        "–",
        "1 May 2026",
        "Interim interest, paid another way",
        "Another way",
        "25.50",
        "25.50",
        "What the interim interest is",
        "–",
        "–",
        "9,000.00",
        "6%",
        "Interim interest",
        "1",
        "1 Jun 2026",
        "Paid on 2 Jun 2026, due 1 Jun 2026",
        "2 Jun",
        "100.00",
        "74.00",
        "174.00",
        "45.00",
        "129.00",
        "–",
        "8,871.00",
        "6%",
        "2",
        "1 Jul 2026",
        "Paid another way, due 1 Jul 2026",
        "Another way",
        "174.00",
        "44.36",
        "129.64",
        "–",
        "8,741.36",
        "6%",
        "3",
        "1 Aug 2026",
        "No payment linked",
        "174.00",
        "43.71",
        "130.29",
        "100.00",
        "What the extra payment with payment 3 did",
        "8,511.08",
        "6%",
      ]
    `)
    expect(await says('a schedule with nothing in it')).toContain(
      'This loan has no payments to show.'
    )
  })

  it('Extra payments', async () => {
    expect(await says('extra payments and rate periods', at('loans-extras')))
      .toMatchInlineSnapshot(`
      [
        "Extra payments",
        "What a saved extra payment does",
        "Paid 18 Oct 2024, after payment 10",
        "NOTE-A",
        "€2,000.00",
        "Change the extra payment with payment 10",
        "Remove the extra payment paid on 18 Oct 2024",
        "Payment 40, 10 Apr 2027",
        "€1,500.00",
        "Change the extra payment with payment 40",
        "Remove the extra payment with payment 40",
        "Add extra payment",
        "Rates",
        "How rate periods are charged",
        "The loan's own rate",
        "Now",
        "3.45%",
        "Payments 13 to 24, interest from 10 Dec 2024",
        "2.95%",
        "From payment 61, interest from 10 Dec 2028",
        "4.125%",
        "Edit rates",
      ]
    `)
  })

  it.each([
    ['no extra payments', ['No extra payments saved on this loan.']],
    ['a new extra payment', ['Goes with payment 8, due 1 Jan 2027.']],
    ['a new extra payment, on the bank plan', ['The day the bank booked it.']],
    ['a new extra payment on a loan with no dates', ['When', 'Payment 1']],
    [
      'rate periods of a loan with no dates',
      ['Payment 40', 'Payments 13 to 24', 'From payment 61'],
    ],
    [
      'a day after a due date',
      ['After payment 37 (10 Jan 2027): 5 days of interest on it go with the next installment.'],
    ],
    ['a due date', ["Payment 37's due date: no day interest."]],
    ['a new extra payment with no day', ['Choose the day it is paid.']],
    ['a new extra payment, its days open', ['Today', '10 Jan', '10 Feb', '10 Mar']],
    ['an extra payment being changed', ['Save', 'Cancel']],
    ['an extra payment being added', ['Adding…']],
    ['an extra payment not added', ["Couldn't save the extra payment. Try again."]],
    ['an extra payment not changed', ["Couldn't update the extra payment. Try again."]],
    ['a policy being added', ['Adding…']],
    ['a policy not added', ["Couldn't save the insurance policy. Try again."]],
    ['a fee being added', ['Adding…']],
    ['a fee not added', ["Couldn't save the fee. Try again."]],
    [
      'the costs of a loan never repaid',
      ['This loan is never repaid as it stands, so it has no total and no effective rate.'],
    ],
    ['a loan with no costs added', ['No extra payments saved on this loan.']],
    ['a policy being changed', ['Edit policy', 'Save', 'Cancel']],
    ['a fee being changed', ['Edit fee', 'Save', 'Cancel']],
    ['a new policy', ['Add policy', 'Add', 'Stops when the loan is repaid']],
    ['a new fee', ['Add fee', 'Add', 'Note']],
    ['a new loan', ['Add a loan', 'Add']],
    ['a loan to change, its rate periods not read yet', ['Loading its rate changes…']],
    [
      'a loan to change, its rate periods not read',
      ["This loan's rate changes did not load. Saving keeps them as they are."],
    ],
    ['a loan being added', ['Adding…']],
    ['a loan not added', ["Couldn't save the loan. Try again."]],
    ['a loan refused', ['REFUSED-A']],
    [
      'the bank section, to tell us more',
      [
        "Tell us what your bank calls the loan, and what its plan shows that this form can't take or where its figures differ from these. We'll write back to your email.",
      ],
    ],
    [
      'a loan added for a payment, its answer lost',
      [
        'The loan "LOAN-C" was saved, but Token Circles didn\'t send it back, so this screen can\'t show it yet. Reload to see it.',
      ],
    ],
    ['a new loan, from a payment', ['The earliest payment found is 5 Oct 2026.']],
  ])('says so in a form: %s', async (name, sentences) => {
    const shown = await says(name)
    await settle()
    expect([...shown, ...words(document.body)]).toEqual(expect.arrayContaining(sentences))
  })

  it('Costs', async () => {
    expect(await says('a loan with its costs', at('loans-costs'))).toMatchInlineSnapshot(`
      [
        "What the loan costs",
        "Installments",
        "€136,145.49",
        "Extra payments",
        "€3,500.00",
        "Interim interest",
        "€95.83",
        "Insurance",
        "€5,520.00",
        "Fees",
        "€50.00",
        "Total paid",
        "What the total is made of",
        "€145,311.32",
        "Cost of credit",
        "€45,311.32",
        "Effective rate from the payout",
        "How the effective rate from the payout is worked out",
        "4.29%",
        "Effective rate from today",
        "What the effective rate from today counts",
        "4.62%",
        "Rate without extra payments",
        "What the rate without extra payments counts",
        "4.28%",
        "What each extra payment saves",
        "€2,000.00 on 18 Oct 2024",
        "What the extra payment on 18 Oct 2024 saves",
        "Ends",
        "6 months sooner",
        "Interest saved",
        "€1,993.24",
        "Insurance saved",
        "€0.00",
        "Fees",
        "€0.00",
        "Net saving",
        "€1,993.24",
        "€1,500.00 on 10 Apr 2027",
        "What the extra payment on 10 Apr 2027 saves",
        "Ends",
        "4 months sooner",
        "Interest saved",
        "€1,237.55",
        "Insurance saved",
        "€0.00",
        "Fees",
        "€0.00",
        "Net saving",
        "€1,237.55",
        "Insurance",
        "POLICY-A",
        "Renews 1 Feb. Stops when the loan is repaid.",
        "€180.00 a year",
        "Change POLICY-A",
        "Remove POLICY-A",
        "POLICY-B",
        "Renews 15 Jun. Runs to the loan's planned end.",
        "€96.00 a year",
        "Change POLICY-B",
        "Remove POLICY-B",
        "Add policy",
        "Fees",
        "10 Jan 2024",
        "NOTE-B",
        "€50.00",
        "Change the fee of €50.00 on 10 Jan 2024",
        "Remove the fee of €50.00 on 10 Jan 2024",
        "Add fee",
      ]
    `)
  })

  it('the form, with the bank section', async () => {
    expect(await says('the bank section, for a residual value', at('loans-modal')))
      .toMatchInlineSnapshot(`
        [
          "Edit Home loan",
          "Close",
          "Name",
          "€",
          "Amount borrowed",
          "Interest rate",
          "%",
          "New rate",
          "%",
          "A different rate for some of the payments, such as a fixed rate that ends. Leave the last payment empty to keep the rate to the end. A rate from 1 Mar is charged on the interest from that day, so the first installment at the new rate is the one due 1 Apr.",
          "Payments 13 to 24, interest from 10 Dec 2024",
          "New rate",
          "%",
          "From payment 61, interest from 10 Dec 2028",
          "Term",
          "months (20 years)",
          "First payment due",
          "Counts in net worth",
          "HOUSE-A and LOAN-B with it",
          "Property",
          "HOUSE-A",
          "Loan type",
          "Annuity with a residual value",
          "Named at the top of your bank's repayment plan: annuity, annuity with a residual value, or equal principal. Equal principal repays the same principal each month, so its installments fall.",
          "Not set: the app's own estimate",
          "Annuity: equal installments",
          "Annuity with a residual value",
          "Equal principal",
          "€",
          "Residual value",
          "What the last installment repays on top. The plan lists it as the residual value.",
          "Payout date",
          "The day the bank paid the loan out. Interest up to the first installment period is charged once, as interim interest.",
          "Interest only at first",
          "months",
          "Months at the start when you pay only interest. The plan shows them with no principal.",
          "Monthly rate",
          "Proportional: yearly rate / 12",
          "The plan names its monthly rate proportional or conformal. Most are proportional: the yearly rate divided by 12, cut to 8 decimals.",
          "Round each month to the cent",
          "Interest, on all you owe with the residual, and each installment are rounded before the next month is worked out. Leave it on to match a bank's plan.",
          "Another type, or a plan that differs?",
          "Tell us",
          "Where your plan can still differ: fees the bank adds to an installment, a variable rate that resets on dates the app doesn't know, or a payment made late. Equal principal and the conformal rate follow the textbook rule and haven't been checked against a bank's plan yet.",
          "Rate change",
          "Cancel",
          "Save",
        ]
      `)
  })

  it.each([
    [
      'extra payments and rate periods',
      'loans-extras-tip',
      'A saved extra payment finishes the loan sooner, as banks do it: the loan takes the shortest term whose installment is no higher than before, so the installment drops a little too. Paid on a day of its own, it owes interest for the days since the payment before. Compare shows what paying less each month would do instead.',
    ],
    [
      'no extra payments',
      'loans-extras-tip',
      'A saved extra payment finishes the loan sooner: the installment stays the same and the last payment comes earlier. Compare shows what paying less each month would do instead.',
    ],
    [
      'no extra payments',
      'loans-rates-tip',
      "A rate period charges its own rate for the payments it covers, and the installment is worked out again from there. The loan's own rate is charged on every other payment.",
    ],
    [
      'Month by month, on the bank plan',
      'loans-schedule-bank-tip',
      'Worked out as the bank\'s plan is: the rate cut to 8 decimals, every amount to the cent. The "i" beside a rate change or an extra payment shows how the rest was worked out again.',
    ],
  ])('explains it: %s, %s', async (name, tip, sentence) => {
    await play(SCENES, name)
    await press(tip)
    expect(one('[role="tooltip"]').textContent).toBe(sentence)
  })

  it('names what an "i" in Month by month is about', async () => {
    const shown = await says('Month by month, on the bank plan', at('loans-schedule-table'))
    expect(shown.filter((line) => line.startsWith('What the'))).toEqual([
      'What the interim interest is',
      'What the extra payment with payment 10 did',
      'What the rate change with payment 13 did',
      'What the rate change with payment 25 did',
      'What the extra payment with payment 40 did',
      'What the rate change with payment 61 did',
    ])
  })

  it.each([
    ['the loans', 'loans-header', ['Loans']],
    ['the chart, not read yet', 'loans-item-chart', ['Home loan: payments over time', 'Close']],
    [
      'the chart, not read',
      'loans-chart-error',
      ["This loan's payments did not load. Try again in a moment.", 'Try again'],
    ],
    [
      "a loan's payments, not read",
      'loans-detail-error',
      ["This loan's payments did not load. Try again in a moment.", 'Try again'],
    ],
    ['a loan', 'loans-detail-edit', ['Edit']],
    ['a loan', 'loans-detail-delete', ['Delete']],
    ['a rate period today is in', 'loans-rate-period', ['Now']],
    [
      'Month by month, on the bank plan',
      'loans-schedule-bank',
      ['Rounded as the bank does', "How the bank's rounding is followed"],
    ],
    [
      'the interim interest, paid',
      'loans-schedule-table',
      ['Interim interest, paid on 2 May 2026'],
    ],
    ['a loan paid off, on no known day', 'loans-item', ['Paid off']],
  ])('in its own part: %s, %s', async (name, part, sentences) => {
    await play(SCENES, name)
    const own = byId(part).cloneNode(true) as HTMLElement
    const said = document.createElement('div')
    said.append(own)
    expect(words(said)).toEqual(expect.arrayContaining(sentences))
  })

  it.each([
    ['a loan with its costs', 'loans-policy-change'],
    ['a loan with its costs', 'loans-fee-change'],
    ['extra payments and rate periods', 'loans-extra-edit'],
  ])('says "Change" over the pencil: %s, %s', async (name, button) => {
    await play(SCENES, name)
    expect(byId(button).title).toBe('Change')
  })

  it.each([
    ['policy', 1],
    ['fee', 0],
  ])('leaves a %s as it was, and gives the focus back', async (what, row) => {
    await play(SCENES, 'a loan with its costs')
    await press(`loans-${what}-change`, row)
    await press(`loans-${what}-cancel`)
    expect(document.querySelector(`[data-test-id="loans-${what}-form"]`)).toBeNull()
    const openers = document.querySelectorAll(`[data-test-id="loans-${what}-change"]`)
    expect(document.activeElement).toBe(openers[row])
  })

  it('links back to every loan from the page of one', async () => {
    expect((await says('a loan'))[0]).toBe('All loans')
  })

  it('names what has no words of its own', async () => {
    await play(SCENES, 'the loans')
    expect(byId('loans-summary').getAttribute('aria-label')).toBe('All loans')
  })

  it('names the chart, and says so until it is read', async () => {
    const shown = await says('the chart, not read yet')
    expect(shown.filter((line) => line === 'Home loan: payments over time')).toHaveLength(2)
    expect(byId('loans-chart-close').title).toBe('Close')
  })

  it.each([
    ['a new extra payment', 'loans-extra-form', 'Add extra payment'],
    ['an extra payment being changed', 'loans-extra-form', 'Edit extra payment'],
    ['a new policy', 'loans-policy-form', 'Add policy'],
    ['a policy being changed', 'loans-policy-form', 'Edit policy'],
    ['a new fee', 'loans-fee-form', 'Add fee'],
    ['a fee being changed', 'loans-fee-form', 'Edit fee'],
  ])('names the dialog: %s', async (name, dialog, title) => {
    await play(SCENES, name)
    const by = byId(dialog).getAttribute('aria-labelledby')!
    expect(document.getElementById(by)!.textContent).toBe(title)
  })

  it.each([
    [
      'a loan to delete',
      'Delete Home loan? Its extra payments and rate periods go with it. This cannot be undone.',
      'Delete',
    ],
    [
      'a loan to delete, from its page',
      'Delete Home loan? Its extra payments and rate periods go with it. This cannot be undone.',
      'Delete',
    ],
    [
      'an extra payment on a day, to remove',
      'Remove the extra payment of €2,000.00 paid on 18 Oct 2024?',
      'Remove',
    ],
    [
      'an extra payment with a payment, to remove',
      'Remove the extra payment of €1,500.00 with payment 40?',
      'Remove',
    ],
    ['a policy to remove', 'Remove POLICY-A, €180.00 a year?', 'Remove'],
    ['a fee to remove', 'Remove the fee of €50.00 on 10 Jan 2024?', 'Remove'],
  ])('asks: %s', async (name, question, yes) => {
    await play(SCENES, name)
    expect(words(document.body)).toContain(question)
    expect(byId('confirm-accept').textContent).toBe(yes)
  })

  it.each([
    ['a loan deleted', 'Loan deleted'],
    ['a loan deleted elsewhere', 'That loan was already deleted.'],
    ['a loan not deleted', "Couldn't delete the loan. Try again."],
    ['an extra payment added on a day', 'Added €250.00 paid on 15 Jan 2027 to "Home loan".'],
    ['an extra payment added with a payment', 'Added €250.00 with payment 8 to "Car loan".'],
    [
      'an extra payment on a day, changed',
      'Saved your changes to the extra payment paid on 18 Oct 2024.',
    ],
    [
      'an extra payment with a payment, changed',
      'Saved your changes to the extra payment with payment 40.',
    ],
    ['an extra payment removed', 'Extra payment removed'],
    ['an extra payment removed elsewhere', 'That extra payment was already removed.'],
    ['an extra payment not removed', "Couldn't remove the extra payment. Try again."],
    ['a policy added', 'Added "POLICY-C" to "Home loan".'],
    ['a policy changed', 'Saved your changes to "POLICY-A".'],
    ['a policy removed', 'Insurance policy removed'],
    ['a policy removed elsewhere', 'That policy was already removed.'],
    ['a policy not removed', "Couldn't remove the insurance policy. Try again."],
    ['a fee added', 'Added a fee of €25.00 to "Home loan".'],
    ['a fee changed', 'Saved your changes to the fee.'],
    ['a fee removed', 'Fee removed'],
    ['a fee removed elsewhere', 'That fee was already removed.'],
    ['a fee not removed', "Couldn't remove the fee. Try again."],
    ['a loan added', 'Added "LOAN-C" to your loans.'],
    ['a loan changed', 'Saved your changes to "Home loan".'],
    [
      'the loans, not read again',
      'Your loans did not refresh. The figures shown may be out of date.',
    ],
  ])('says it in the corner: %s', async (name, sentence) => {
    await play(SCENES, name)
    expect(toasts().at(-1)!.message).toBe(sentence)
  })
})

noPlainWordIsLeft(SCENES, [
  ...[HOME, CAR, PAID, UNDATED, THEIRS, NOBODYS, SETTLED].map(({ name }) => name),
  ...['HOUSE-A', 'LOAN-B', 'LOAN-C', 'LOAN-D', 'OWNER-B', 'NOTE-A', 'NOTE-B', 'REFUSED-A'],
  ...['POLICY-A', 'POLICY-B', 'POLICY-C'],
  // The two sides of Compare, and the thousands on a chart's axis: "5K".
  ...['A', 'B', 'K'],
])
