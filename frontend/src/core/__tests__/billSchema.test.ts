/**
 * The bill rules both runtimes run (shared/billSchema.ts). The route and handler tests prove each
 * runtime uses them; these pin the rules and the words themselves.
 */
import { describe, expect, it } from 'vitest'
import { BILL_MESSAGES as M, checkBillCreate, checkBillEdit } from '../../../../shared/billSchema'
import { refusalOf } from '../../../../shared/refusal'
import type { Checked } from '../../../../shared/refusal'

const refused = (checked: Checked<unknown>) => (checked.ok ? {} : checked.fields)
const BILL = { name: 'Power', amount: 60, dueDate: '2026-10-15' }

describe('a new bill', () => {
  it('needs a name, an amount and a due date; the rest take their defaults', () => {
    expect(checkBillCreate(BILL)).toEqual({
      ok: true,
      value: {
        name: 'Power',
        amount: 60,
        due_date: '2026-10-15',
        frequency: 'monthly',
        day_of_month: null,
        category_id: null,
        account_id: null,
        notes: '',
        type: 'bill',
        autopay: false,
        payee_pattern: null,
        loan_id: null,
        amount_min: null,
        amount_max: null,
      },
    })
  })

  it('reads what the Bills form and the subscription dialogs send, and drops the rest', () => {
    expect(
      checkBillCreate({
        name: ' Streaming ',
        amount: '12.99',
        dueDate: '2026-10-03',
        category_id: '7',
        account_id: 2,
        frequency: 'Yearly',
        autopay: true,
        type: 'subscription',
        day_of_month: '3',
        notes: ' family plan ',
        paid: true,
        profile_id: 99,
      })
    ).toEqual({
      ok: true,
      value: {
        name: 'Streaming',
        amount: 12.99,
        due_date: '2026-10-03',
        frequency: 'yearly',
        day_of_month: 3,
        category_id: 7,
        account_id: 2,
        notes: 'family plan',
        type: 'subscription',
        autopay: true,
        payee_pattern: null,
        loan_id: null,
        amount_min: null,
        amount_max: null,
      },
    })
  })

  it('reads `due_date` before `dueDate`', () => {
    const checked = checkBillCreate({ ...BILL, due_date: '2026-11-01' })
    expect(checked.ok && checked.value.due_date).toBe('2026-11-01')
  })

  it('says what is wrong with the name', () => {
    expect(refused(checkBillCreate({ ...BILL, name: '' }))).toEqual({ name: M.name })
    expect(refused(checkBillCreate({ ...BILL, name: 'b'.repeat(101) }))).toEqual({
      name: M.nameLength,
    })
  })

  it('says what is wrong with the amount', () => {
    const amount = (value: unknown) => refused(checkBillCreate({ ...BILL, amount: value })).amount
    expect(amount(undefined)).toBe(M.amount)
    expect(amount('ten')).toBe(M.amountNumber)
    expect(amount(0)).toBe(M.amountPositive)
    expect(amount(-3)).toBe(M.amountPositive)
    expect(amount(9.999)).toBe(M.amountCents)
    expect(amount(1e12)).toBe(M.amountMax)
  })

  it('says what is wrong with the due date', () => {
    const due = (value: unknown) => refused(checkBillCreate({ ...BILL, dueDate: value })).due_date
    expect(due(undefined)).toBe(M.dueDate)
    expect(due('')).toBe(M.dueDate)
    expect(due('2026-02-30')).toBe(M.dueDateReal)
    expect(due('15/10/2026')).toBe(M.dueDateReal)
  })

  it('takes the four frequencies the form offers', () => {
    for (const frequency of ['weekly', 'biweekly', 'monthly', 'yearly']) {
      expect(checkBillCreate({ ...BILL, frequency }).ok).toBe(true)
    }
    for (const frequency of ['daily', 'quarterly', 7]) {
      expect(refused(checkBillCreate({ ...BILL, frequency }))).toEqual({ frequency: M.frequency })
    }
  })

  it('says what is wrong with the other fields', () => {
    expect(
      refused(
        checkBillCreate({
          ...BILL,
          day_of_month: 32,
          category_id: 'rent',
          account_id: -1,
          type: 'loan',
          autopay: 'sometimes',
          notes: ['a'],
        })
      )
    ).toEqual({
      day_of_month: M.dayOfMonth,
      category_id: M.category,
      account_id: M.account,
      type: M.type,
      autopay: M.autopay,
      notes: M.notes,
    })
  })

  it('sums every message up for a client that cannot place them', () => {
    expect(refusalOf(refused(checkBillCreate({})))).toEqual({
      error: `${M.name} ${M.amount} ${M.dueDate}`,
      fields: { name: M.name, amount: M.amount, due_date: M.dueDate },
    })
  })
})

describe('an edit of a bill', () => {
  const STORED = {
    id: 5,
    name: 'Power',
    amount: 60,
    frequency: 'monthly',
    day_of_month: null,
    category_id: 7,
    account_id: null,
    due_date: '2026-10-15',
    is_active: 1,
    notes: '',
    type: 'bill',
    autopay: 0,
  }

  it('changes only what it sends', () => {
    expect(checkBillEdit({ amount: '65.50' }, STORED)).toEqual({
      ok: true,
      value: { amount: 65.5 },
    })
  })

  it('writes nothing the Bills form sends back unchanged', () => {
    expect(
      checkBillEdit(
        {
          name: 'Power',
          amount: 60,
          dueDate: '2026-10-15',
          category_id: 7,
          frequency: 'monthly',
          autopay: false,
          type: 'bill',
        },
        STORED
      )
    ).toEqual({ ok: true, value: {} })
  })

  it('pauses and resumes a bill', () => {
    expect(checkBillEdit({ is_active: false }, STORED)).toEqual({
      ok: true,
      value: { is_active: false },
    })
    expect(checkBillEdit({ is_active: 1 }, STORED)).toEqual({ ok: true, value: {} })
  })

  it('leaves alone what an older version stored, while it is sent back as it was', () => {
    const old = { ...STORED, amount: 0, frequency: 'daily', day_of_month: 1 }
    expect(checkBillEdit({ amount: 0, frequency: 'daily', name: 'Electricity' }, old)).toEqual({
      ok: true,
      value: { name: 'Electricity' },
    })
    expect(refused(checkBillEdit({ amount: -1 }, old))).toEqual({ amount: M.amountPositive })
  })

  it('cannot blank the name, the amount or the due date', () => {
    expect(refused(checkBillEdit({ name: ' ', amount: null, dueDate: '' }, STORED))).toEqual({
      name: M.name,
      amount: M.amount,
      due_date: M.dueDate,
    })
  })

  it('takes the category and the account away when sent blank', () => {
    expect(checkBillEdit({ category_id: null, account_id: '' }, STORED)).toEqual({
      ok: true,
      value: { category_id: null },
    })
  })
})

// What the payments matcher reads (shared/billMatcher.ts): the payee's words its charges carry, and
// the range an amount that varies stays in.
describe("a bill's payee pattern and amount range", () => {
  const created = (fields: Record<string, unknown>) => checkBillCreate({ ...BILL, ...fields })
  const value = (checked: ReturnType<typeof checkBillCreate>) => (checked.ok ? checked.value : null)

  it('keeps the payee as the matcher reads it, and a blank as none', () => {
    expect(value(created({ payee_pattern: '  Bramble-Lettings Ltd. 0042 ' }))?.payee_pattern).toBe(
      'bramble lettings ltd'
    )
    expect(value(created({ payee_pattern: '   ' }))?.payee_pattern).toBeNull()
    expect(value(created({ payee_pattern: null }))?.payee_pattern).toBeNull()
  })

  it('refuses a payee that is not text, or too long', () => {
    expect(refused(created({ payee_pattern: 42 }))).toEqual({ payee_pattern: M.payeePattern })
    expect(refused(created({ payee_pattern: 'b'.repeat(61) }))).toEqual({
      payee_pattern: M.payeePatternLength,
    })
    expect(value(created({ payee_pattern: 'b'.repeat(60) }))?.payee_pattern).toHaveLength(60)
  })

  it('keeps a range with both ends, the lowest no more than the highest', () => {
    expect(value(created({ amount_min: '40', amount_max: 60 }))).toMatchObject({
      amount_min: 40,
      amount_max: 60,
    })
    expect(value(created({ amount_min: 0, amount_max: 0 }))).toMatchObject({
      amount_min: 0,
      amount_max: 0,
    })
    expect(refused(created({ amount_min: 40 }))).toEqual({ amount_max: M.rangeBoth })
    expect(refused(created({ amount_max: 60 }))).toEqual({ amount_min: M.rangeBoth })
    expect(refused(created({ amount_min: 70, amount_max: 60 }))).toEqual({
      amount_max: M.rangeOrder,
    })
    expect(refused(created({ amount_min: -1, amount_max: 60 }))).toEqual({
      amount_min: M.rangeMin,
    })
    expect(refused(created({ amount_min: 40, amount_max: 'lots' }))).toEqual({
      amount_max: M.rangeMax,
    })
  })

  it('checks an edited range against the end it leaves alone', () => {
    const stored = { ...BILL, amount_min: 40, amount_max: 60, payee_pattern: 'example energy' }
    expect(checkBillEdit({ amount_max: 80 }, stored)).toEqual({
      ok: true,
      value: { amount_max: 80 },
    })
    expect(refused(checkBillEdit({ amount_max: 30 }, stored))).toEqual({
      amount_max: M.rangeOrder,
    })
    expect(refused(checkBillEdit({ amount_min: null }, stored))).toEqual({
      amount_min: M.rangeBoth,
    })
    expect(checkBillEdit({ amount_min: null, amount_max: '' }, stored)).toEqual({
      ok: true,
      value: { amount_min: null, amount_max: null },
    })
    // The pattern sent back as the person typed it is the one stored.
    expect(checkBillEdit({ payee_pattern: 'Example Energy' }, stored)).toEqual({
      ok: true,
      value: {},
    })
  })
})

// Loan payments (shared/loanPayments.ts): a bill names the loan it pays. Whether the loan is the
// bill's profile's is the runtime's to check (contract scenario loanPayments).
describe('the loan a bill pays', () => {
  const created = (fields: Record<string, unknown>) => checkBillCreate({ ...BILL, ...fields })
  const value = (checked: ReturnType<typeof checkBillCreate>) => (checked.ok ? checked.value : null)

  it('is a loan id, or none', () => {
    expect(value(created({ loan_id: '3' }))?.loan_id).toBe(3)
    expect(value(created({ loan_id: '' }))?.loan_id).toBeNull()
    expect(value(created({}))?.loan_id).toBeNull()
  })

  it('refuses anything else, at loan_id', () => {
    expect(refused(created({ loan_id: 'car' }))).toEqual({ loan_id: M.loan })
    expect(refused(created({ loan_id: -2 }))).toEqual({ loan_id: M.loan })
  })

  it('is changed by an edit that sends it, and cleared by one that sends none', () => {
    const stored = { id: 5, name: 'Power', amount: 60, due_date: '2026-10-15', loan_id: null }
    expect(checkBillEdit({ loan_id: 3 }, stored)).toEqual({ ok: true, value: { loan_id: 3 } })
    expect(checkBillEdit({ loan_id: null }, { ...stored, loan_id: 3 })).toEqual({
      ok: true,
      value: { loan_id: null },
    })
  })
})
