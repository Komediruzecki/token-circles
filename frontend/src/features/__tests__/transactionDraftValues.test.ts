/**
 * The full form's values from the quick entry's draft (transactionForm.ts, draftValues): what the
 * person entered goes into the fields it belongs in, over the values a new entry opens with.
 */
import { describe, expect, it } from 'vitest'
import { draftValues } from '../transactionForm'
import type { TransactionDraft } from '../../core/transactionDraft'
import type { TransactionFormValues } from '../transactionForm'

const BLANK: TransactionFormValues = {
  type: 'expense',
  description: '',
  amount: '',
  currency: 'EUR',
  date: '2026-10-05',
  category_id: null,
  transfer_account_id: null,
  account_id: 1,
  beneficiary: '',
  payor: '',
  amount_local: '',
  exchange_rate: '1',
  notes: '',
  person_id: null,
  person_name: '',
  loan_role: null,
  means_of_payment: '',
}

const DRAFT: TransactionDraft = {
  type: 'income',
  amount: '1250.75',
  categoryId: 12,
  accountId: 2,
  date: '2026-10-03',
  note: 'October salary',
  profileId: 7,
}

describe('the full form opened from the quick entry', () => {
  it('takes the amount, type, category, account, date and note, the note as the description', () => {
    expect(draftValues(DRAFT, BLANK, 7)).toEqual({
      ...BLANK,
      type: 'income',
      amount: '1250.75',
      category_id: 12,
      account_id: 2,
      date: '2026-10-03',
      description: 'October salary',
    })
  })

  it('keeps what the quick entry does not ask: currency, rate, counterparties, notes', () => {
    const blank = { ...BLANK, currency: 'USD', beneficiary: 'x', notes: 'y', exchange_rate: '1' }
    const values = draftValues(DRAFT, blank, 7)
    expect(values).toMatchObject({ currency: 'USD', beneficiary: 'x', notes: 'y' })
    expect(values.transfer_account_id).toBeNull()
  })

  it('reads an amount the keypad left unfinished, and leaves nothing for none', () => {
    const amount = (typed: string) => draftValues({ ...DRAFT, amount: typed }, BLANK, 7).amount
    expect(amount('12.')).toBe('12')
    expect(amount('0.5')).toBe('0.5')
    expect(amount('0')).toBe('')
    expect(amount('0.')).toBe('')
    expect(amount('')).toBe('')
  })

  it("keeps the form's account when the quick entry had none", () => {
    expect(draftValues({ ...DRAFT, accountId: null }, BLANK, 7).account_id).toBe(1)
  })

  it("drops the category and account of another profile's draft, and keeps the rest", () => {
    const values = draftValues(DRAFT, BLANK, 8)
    expect(values).toMatchObject({ category_id: null, account_id: 1 })
    expect(values).toMatchObject({ amount: '1250.75', type: 'income', date: '2026-10-03' })
    expect(draftValues({ ...DRAFT, profileId: null }, BLANK, 7).category_id).toBeNull()
  })

  it('opens on the new entry date when the draft has none', () => {
    expect(draftValues({ ...DRAFT, date: '' }, BLANK, 7).date).toBe('2026-10-05')
  })
})
