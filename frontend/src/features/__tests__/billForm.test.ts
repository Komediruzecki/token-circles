import { describe, expect, it } from 'vitest'
import { checkBillEdit } from '../../../../shared/billSchema'
import { billBody, billEditBody } from '../billForm'

const values = {
  name: 'Electricity',
  amount: '42.50',
  due_date: '2026-08-15',
  category_id: '7',
  frequency: 'monthly',
  autopay: true,
  type: 'bill' as const,
}

describe('billBody', () => {
  it('sends the category by its id, the due date as dueDate, and the autopay value', () => {
    expect(billBody(values)).toEqual({
      name: 'Electricity',
      amount: 42.5,
      dueDate: '2026-08-15',
      category_id: 7,
      frequency: 'monthly',
      autopay: true,
      type: 'bill',
    })
  })

  it('preserves an explicit disabled Autopay value', () => {
    expect(billBody({ ...values, autopay: false, type: 'subscription' }).autopay).toBe(false)
  })

  it('sends no category as null, so an edit can clear one', () => {
    expect(billBody({ ...values, category_id: '' }).category_id).toBeNull()
  })

  it('reads a comma for the cents, and sends what it cannot read as typed, for the check to name', () => {
    expect(billBody({ ...values, amount: '12,50' }).amount).toBe(12.5)
    expect(billBody({ ...values, amount: 'twelve' }).amount).toBe('twelve')
    expect(billBody({ ...values, amount: ' ' }).amount).toBeNull()
  })
})

describe('billEditBody', () => {
  it('sends only the amount when only the amount changed', () => {
    expect(billEditBody(values, { ...values, amount: '45' })).toEqual({ amount: 45 })
  })

  it('sends nothing when nothing changed, however the amount is written', () => {
    expect(billEditBody(values, { ...values })).toEqual({})
    expect(billEditBody(values, { ...values, amount: '42,5' })).toEqual({})
  })

  it('sends each changed field under the name billBody gives it', () => {
    expect(
      billEditBody(values, { ...values, due_date: '2026-09-01', category_id: '', autopay: false })
    ).toEqual({ dueDate: '2026-09-01', category_id: null, autopay: false })
  })

  it("leaves a newer due date alone when a stale tab's editor changes only the amount", () => {
    // The row as another tab saved it after this tab's editor opened.
    const stored = {
      name: 'Electricity',
      amount: 42.5,
      due_date: '2026-12-15',
      category_id: 7,
      frequency: 'monthly',
      autopay: 1,
      type: 'bill',
    }
    const body = billEditBody(values, { ...values, amount: '45' })
    expect(checkBillEdit(body, stored)).toEqual({ ok: true, value: { amount: 45 } })
    // What sending every field did: the old due date went back too.
    expect(checkBillEdit(billBody({ ...values, amount: '45' }), stored)).toEqual({
      ok: true,
      value: { amount: 45, due_date: '2026-08-15' },
    })
  })
})
