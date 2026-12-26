/**
 * Every form that takes money or a rate, read through the one reader (core/typedNumber.ts).
 *
 * What a person types: "1.150" is a thousand one hundred and fifty in an amount, where most forms
 * read 1.15 before, and a quantity (a rate, shares, an exchange rate) keeps it a decimal.
 *
 * What a form opens on: a stored value is written into the field as text and read back on save. A
 * goal's monthly contribution, a loan's principal or a converted amount can hold more than two
 * decimals, and "123.456" in an amount field reads as 123456. So a form opens an amount to the cent
 * and a quantity with every decimal it has, and saved unchanged it sends the value to the cent (a
 * quantity: itself), never a thousand times it.
 */
import { createRoot } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toCents } from '../../../../shared/money'
import { firstAccountBody } from '../../components/onboarding/onboardingForms'
import { createAccountForm } from '../accountForm'
import { billBody, createBillForm } from '../billForm'
import { budgetBody, createBudgetForm } from '../budgetForm'
import { createGoalForm, goalBody } from '../goalForm'
import { parseAmount } from '../grossNet/payForm'
import { holdingBody } from '../holdingForm'
import { housingBody } from '../housingForm'
import { createFeeForm, createPolicyForm, feeBody, policyBody } from '../loans/costForms'
import { createExtraPaymentForm, extraPaymentBody } from '../loans/extraPaymentForm'
import { BLANK_LOAN, createLoanForm, loanBody, periodValues } from '../loans/loanForm'
import { createRecurringForm, recurringBody } from '../recurringForm'
import { createRetirementGoalForm, retirementGoalBody } from '../retirementGoalForm'
import { blankTransaction, transactionBody, transactionValues } from '../transactionForm'
import type { Transaction } from '../../types/models'

beforeEach(() => {
  localStorage.setItem('localCurrency', 'EUR')
})

let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  dispose = undefined
})

/** A form made inside a root, as a component would make it. */
function made<T>(make: () => T): T {
  return createRoot((done) => {
    dispose = done
    return make()
  })
}

const AMOUNTS: [string, number | string | null][] = [
  ['1.150', 1150],
  ['1,150', 1150],
  ['1 150', 1150],
  ['1.150,50', 1150.5],
  ['1,150.50', 1150.5],
  ['9,5', 9.5],
  ['0.500', 0.5],
  ['abc', 'abc'],
  ['12.34.56', '12.34.56'],
  ['', null],
]

const QUANTITIES: [string, number | string | null][] = [
  ['1.150', 1.15],
  ['1,150', 1.15],
  ['1 150', 1150],
  ['1.150,50', 1150.5],
  ['1,150.50', 1150.5],
  ['9,5', 9.5],
  ['0.500', 0.5],
  ['abc', 'abc'],
]

/** Each form's body for one typed field, by the form's own body function. */
const AMOUNT_FIELDS: [string, (text: string) => unknown][] = [
  ['a budget', (amount) => budgetBody({ category_id: '3', amount }).amount],
  [
    'a bill',
    (amount) =>
      billBody({
        name: 'Water',
        amount,
        due_date: '2026-12-01',
        category_id: '',
        frequency: 'monthly',
        type: 'bill',
        autopay: false,
      }).amount,
  ],
  [
    'housing',
    (monthly_amount) =>
      housingBody({
        type: 'rent',
        property_name: 'Flat',
        monthly_amount,
        due: '2026-01-01',
        autopay: false,
        notes: '',
      }).monthly_amount,
  ],
  [
    "a goal's target",
    (target_amount) =>
      goalBody({
        name: 'Boat',
        target_amount,
        deadline: '',
        monthly_contribution: '',
        category_id: '',
        tracking_start_date: '',
      }).target_amount,
  ],
  [
    'a recurring transaction',
    (amount) =>
      recurringBody({
        description: 'Rent',
        amount,
        type: 'expense',
        frequency: 'monthly',
        next_date: '2026-12-01',
        last_day: false,
        account_id: '',
        transfer_account_id: '',
        category_id: '',
        notes: '',
      }).amount,
  ],
  [
    "a retirement goal's target",
    (target_amount) =>
      retirementGoalBody({
        name: 'Sea view',
        target_amount,
        current_amount: '',
        deadline: '',
        monthly_contribution: '',
        expected_return_rate: '',
        current_age: '',
        retirement_age: '',
      }).target_amount,
  ],
  ["a loan's principal", (principal) => loanBody({ ...BLANK_LOAN, principal }).principal],
  ['an extra loan payment', (amount) => extraPaymentBody({ month: '3', amount, note: '' }).amount],
  [
    'an insurance policy',
    (yearly_amount) =>
      policyBody({ name: 'Home', yearly_amount, renewal_date: '', until_loan_end: true })
        .yearly_amount,
  ],
  ['a loan fee', (amount) => feeBody({ date: '2026-12-01', amount, note: '' }).amount],
  ['a transaction', (amount) => transactionBody({ ...blankTransaction(1), amount }).amount ?? null],
  [
    "a transaction's amount in the base currency",
    (amount_local) =>
      transactionBody({ ...blankTransaction(1), amount_local }).amount_local ?? null,
  ],
]

const QUANTITY_FIELDS: [string, (text: string) => unknown][] = [
  [
    'shares',
    (shares) =>
      holdingBody({
        ticker: 'ACME',
        name: '',
        shares,
        purchase_price: '1',
        purchase_date: '',
        notes: '',
      } as never).shares,
  ],
  [
    'a price per share',
    (purchase_price) =>
      holdingBody({
        ticker: 'ACME',
        name: '',
        shares: '1',
        purchase_price,
        purchase_date: '',
        notes: '',
      } as never).purchase_price,
  ],
  ["a loan's rate", (interest_rate) => loanBody({ ...BLANK_LOAN, interest_rate }).interest_rate],
  [
    'an exchange rate',
    (exchange_rate) => transactionBody({ ...blankTransaction(1), exchange_rate }).exchange_rate,
  ],
  [
    "a retirement goal's return",
    (expected_return_rate) =>
      retirementGoalBody({
        name: 'Sea view',
        target_amount: '1',
        current_amount: '',
        deadline: '',
        monthly_contribution: '',
        expected_return_rate,
        current_age: '',
        retirement_age: '',
      }).expected_return_rate,
  ],
]

describe.each(AMOUNT_FIELDS)('%s reads what is typed as an amount', (_form, body) => {
  it.each(AMOUNTS)('%j as %j', (text, value) => {
    expect(body(text) ?? null).toEqual(value === 'abc' || value === '12.34.56' ? text : value)
  })
})

describe.each(QUANTITY_FIELDS)('%s reads what is typed as a quantity', (_form, body) => {
  it.each(QUANTITIES)('%j as %j', (text, value) => {
    expect(body(text)).toEqual(value)
  })
})

describe('the forms with their own checks', () => {
  it.each(AMOUNTS.filter(([text]) => text !== ''))(
    'a first account in setup reads %j',
    (text, value) => {
      const { body, fields } = firstAccountBody({
        name: 'Everyday',
        type: 'giro',
        currency: 'EUR',
        balance: text,
        starting_date: '',
      })
      if (typeof value === 'number') expect(body.balance).toBe(value)
      else expect(fields.balance).toBeTruthy()
    }
  )

  it.each(AMOUNTS.filter(([text]) => text !== ''))(
    'Gross to Net reads %j, in cents',
    (text, value) => {
      expect(parseAmount(text)).toBe(typeof value === 'number' ? Math.round(value * 100) : null)
    }
  )
})

/** The values a stored row can hold: three decimals, a sum's float error, an exponent. */
const STORED = [1234.567, 0.125, 1000, 1234567.891, 1e-7, 123.456, 0.30000000000000004]
const NEGATIVE = [-1234.567, -123.456]

/** Every write a form sends, as the API client is handed it. */
const sent: { method: string; url: string; body: Record<string, unknown> }[] = []
vi.mock('../../core/api', async (original) => {
  const actual: Record<string, unknown> = await original()
  const write = (method: string) => async (url: string, body: Record<string, unknown>) => {
    sent.push({ method, url, body })
    return { id: 1 }
  }
  return {
    ...actual,
    apiPost: write('POST'),
    apiPut: write('PUT'),
    showToast: () => {},
    api: {
      updateRecurring: async (id: number, body: Record<string, unknown>) => {
        sent.push({ method: 'PUT', url: `/api/recurring/${String(id)}`, body })
        return {}
      },
    },
  }
})
beforeEach(() => {
  sent.length = 0
})

/** What one field of the form's last write holds, or `undefined` when it sent none or left it out. */
const lastSent = (field: string) => sent.at(-1)?.body[field]

/**
 * Submits `form` untouched, then with "1" typed after the amount's text: the first sends the stored
 * value (or nothing for it), the second what was typed, read as an amount.
 */
async function untouchedThenTyped(
  form: {
    submit: () => Promise<void>
    values: Record<string, unknown>
    set: (k: never, v: never) => unknown
  },
  field: string,
  stored: number
) {
  await form.submit()
  const untouched = lastSent(field)
  if (untouched !== undefined) expect(untouched).toBe(stored)
  const typed = `${String(form.values[field])}1`
  form.set(field as never, typed as never)
  sent.length = 0
  await form.submit()
  const read = budgetBody({ category_id: '1', amount: typed }).amount
  if (sent.length > 0 && lastSent(field) !== undefined) expect(lastSent(field)).toBe(read)
}

describe('a form opened on a stored amount and saved untouched sends it as stored, never a thousand times it', () => {
  it.each(STORED)('a budget of %s writes nothing until it is changed', async (stored) => {
    const form = made(() =>
      createBudgetForm({ month: () => '2026-12', nameOf: () => 'Food', onSaved: () => {} })
    )
    form.open({ category_id: 3, id: 9, amount: stored, rollover_enabled: false })
    await form.submit()
    expect(sent).toEqual([])
    form.set('amount', '250,5')
    await form.submit()
    expect(lastSent('amount')).toBe(250.5)
  })

  it.each(STORED)('a bill of %s', async (stored) => {
    const form = made(() => createBillForm({ onSaved: () => {} }))
    form.open({ id: 1, name: 'Water', amount: stored, frequency: 'monthly' } as never)
    await form.submit()
    // An edit sends what changed: nothing.
    expect(sent.flatMap((w) => Object.keys(w.body))).not.toContain('amount')
    expect(billBody(form.values, { amount: stored }).amount).toBe(stored)
  })

  it.each(STORED)("a goal's target and monthly contribution of %s", async (stored) => {
    const form = made(() => createGoalForm({ onSaved: () => {} }))
    const goal = { id: 1, name: 'Boat', target_amount: stored, monthly_contribution: stored }
    form.open(goal as never)
    await form.submit()
    expect(sent.flatMap((w) => Object.keys(w.body))).not.toContain('target_amount')
    const body = goalBody(form.values, goal)
    expect(body.target_amount).toBe(stored)
    expect(body.monthly_contribution).toBe(stored)
  })

  it.each([...STORED, ...NEGATIVE])('a recurring transaction of %s', async (stored) => {
    const form = made(() => createRecurringForm())
    form.openEdit({
      id: 1,
      description: 'Rent',
      amount: stored,
      type: 'expense',
      frequency: 'monthly',
      next_date: '2026-12-01',
    } as never)
    await untouchedThenTyped(form as never, 'amount', stored)
  })

  it.each(STORED)("a retirement goal's amounts of %s, its return as stored", async (stored) => {
    const form = made(() => createRetirementGoalForm({ onSaved: () => {} }))
    const goal = {
      id: 1,
      name: 'Sea view',
      target_amount: stored,
      current_amount: stored,
      monthly_contribution: stored,
      expected_return_rate: stored,
    }
    form.open(goal as never)
    const body = retirementGoalBody(form.values, goal)
    expect(body.target_amount).toBe(stored)
    expect(body.current_amount).toBe(stored)
    expect(body.monthly_contribution).toBe(stored)
    expect(body.expected_return_rate).toBe(stored)
    await untouchedThenTyped(form as never, 'current_amount', stored)
  })

  it.each(STORED)("a loan's principal and residual of %s, its rates as stored", (stored) => {
    const form = made(() => createLoanForm({ onSaved: () => {} }))
    const loan = {
      id: 1,
      name: 'Flat',
      principal: stored,
      interest_rate: stored,
      term_months: 120,
      start_date: '2026-01-15',
      rate_periods: [{ id: 1, rate: stored, start_month: 1, end_month: 12 }],
      bank: { repayment_type: 'annuity_residual', residual_amount: stored },
    }
    form.open(loan as never)
    const body = loanBody(form.values, true, true, { ...loan, ...loan.bank })
    expect(body.principal).toBe(stored)
    expect(body.interest_rate).toBe(stored)
    expect((body.rate_periods as { rate: unknown }[])[0]!.rate).toBe(stored)
    expect(body.residual_amount).toBe(stored)
    expect(periodValues({ rate: stored, start_month: 1, end_month: 0 } as never).rate).not.toMatch(
      /e/
    )
    const typed = `${form.values.principal}1`
    expect(loanBody({ ...form.values, principal: typed }, true, true, loan).principal).toBe(
      budgetBody({ category_id: '1', amount: typed }).amount
    )
  })

  it.each(STORED)('an extra loan payment of %s', (stored) => {
    const form = made(() =>
      createExtraPaymentForm({
        mode: 'change',
        loan: () => ({ id: 1, profile_id: 1 }) as never,
        money: String,
        onSaved: () => {},
      })
    )
    form.open({ id: 1, month: 3, amount: stored, note: '', paidOn: null } as never)
    expect(extraPaymentBody(form.values, false, { amount: stored }).amount).toBe(stored)
  })

  it.each(STORED)('an insurance policy and a fee of %s', async (stored) => {
    const options = { loanId: () => 1, loanName: () => 'Flat', money: String, onSaved: () => {} }
    const policy = made(() => createPolicyForm(options))
    policy.open({ id: 1, name: 'Home', yearly_amount: stored, renewal_date: '', until_loan_end: 1 })
    expect(policyBody(policy.values, { yearly_amount: stored }).yearly_amount).toBe(stored)
    dispose?.()
    const fee = made(() => createFeeForm(options))
    fee.open({ id: 1, date: '2026-12-01', amount: stored, note: null } as never)
    expect(feeBody(fee.values, { amount: stored }).amount).toBe(stored)
    await untouchedThenTyped(fee as never, 'amount', stored)
  })

  it.each([...STORED, ...NEGATIVE])("an account's balance and limit of %s", async (stored) => {
    const form = made(() => createAccountForm({ onSaved: () => {} } as never))
    form.open({
      id: 1,
      name: 'Everyday',
      type: 'credit',
      balance: stored,
      starting_balance: stored,
      credit_limit: Math.abs(stored),
      credit_rate: Math.abs(stored),
    } as never)
    await form.submit()
    const body = sent.at(-1)?.body ?? {}
    // The balance was not changed, so it is not sent; the limit goes back as stored.
    expect(body).not.toHaveProperty('balance')
    expect(body).not.toHaveProperty('starting_balance')
    expect(body.credit_limit).toBe(Math.abs(stored))
    expect(body.credit_rate).toBe(Math.abs(stored))
  })

  it.each([...STORED, ...NEGATIVE])(
    'a transaction of %s, its exchange rate as stored',
    (stored) => {
      const row = {
        id: 1,
        type: 'expense',
        description: 'Fuel',
        amount: stored,
        exchange_rate: Math.abs(stored),
        currency: 'EUR',
        date: '2026-12-01',
      } as unknown as Transaction
      const values = transactionValues(row)
      const body = transactionBody(values, row)
      expect(body.amount).toBe(stored)
      expect(body.exchange_rate).toBe(Math.abs(stored))
      // A duplicate is a new entry: it sends the amount to the cent it shows.
      expect(transactionBody(values).amount).toBe(toCents(stored) || 0)
    }
  )
})
