/**
 * Pure unit tests for "Forgive the rest": the ledger rule for a forgive row (shared/peopleLedger.ts)
 * and the shared check, plan and edit guard (shared/peopleForgive.ts). Invented names and amounts.
 */
import { describe, expect, it } from 'vitest'
import {
  checkForgive,
  FORGIVE_MESSAGES,
  forgiveRowEditProblems,
  planForgive,
} from '../../../../../shared/peopleForgive'
import {
  assignChronologicalLoanRoles,
  computePeopleSummary,
  computePersonRowLedger,
} from '../../../../../shared/peopleLedger'
import { TRANSACTION_MESSAGES } from '../../../../../shared/transactionSchema'
import type { ForgiveContext } from '../../../../../shared/peopleForgive'
import type { PersonLedgerInputRow } from '../../../../../shared/peopleLedger'

const lent: PersonLedgerInputRow = {
  id: 1,
  date: '2026-05-01',
  description: 'Concert tickets',
  type: 'expense',
  amount: 100,
  currency: 'EUR',
  loan_role: 'lent',
}
const repaid: PersonLedgerInputRow = {
  id: 2,
  date: '2026-05-02',
  description: 'Ana paid back',
  type: 'income',
  amount: 60,
  currency: 'EUR',
  loan_role: 'repaid',
}
const forgiven: PersonLedgerInputRow = {
  id: 3,
  date: '2026-05-20',
  description: "Forgave the rest of Ana's loan",
  type: 'expense',
  amount: 40,
  currency: 'EUR',
  loan_role: null,
  category_name: 'Gifts',
  forgives_person_id: 7,
}

describe('ledger rule for a forgive row', () => {
  it('counts minus its amount, carries no role and no flag, and settles the person', () => {
    const ledger = computePersonRowLedger([forgiven, repaid, lent], 'Ana')
    expect(ledger.balances).toEqual([])
    expect(ledger.flag_count).toBe(0)
    expect(ledger.rows.map((r) => r.source)).toEqual(['loan', 'loan', 'forgiven'])
    expect(ledger.rows[2]).toMatchObject({
      open_before: 40,
      open_after: 0,
      loan_role: null,
      flag: null,
      category_name: 'Gifts',
    })
    expect(ledger.last_date).toBe('2026-05-20')
  })

  it('closes what is owed whatever the row type, and never takes a loan role from it', () => {
    const ledger = computePersonRowLedger(
      [lent, { ...forgiven, type: 'income', loan_role: 'repaid', amount: 30 }],
      'Ana'
    )
    expect(ledger.balances).toEqual([{ currency: 'EUR', open: 70, open_local: 70 }])
    expect(ledger.rows[1]).toMatchObject({ source: 'forgiven', loan_role: null, flag: null })
  })

  it('takes the base-currency value off open_local, by the row amount_local', () => {
    const ledger = computePersonRowLedger(
      [
        { ...lent, currency: 'USD', amount: 50, amount_local: 47.25 },
        { ...forgiven, currency: 'USD', amount: 20, amount_local: 18.5 },
      ],
      'Ana'
    )
    expect(ledger.balances).toEqual([{ currency: 'USD', open: 30, open_local: 28.75 }])
  })

  it('files a forgive row under its person in the summary, never under Not named yet', () => {
    const summary = computePeopleSummary({
      people: [
        { id: 7, profile_id: 1, name: 'Ana', name_key: 'ana', note: '', linked_profile_id: null },
      ],
      loanRows: [
        { ...lent, person_id: 7 },
        { ...repaid, person_id: 7 },
        { ...forgiven, person_id: null },
      ],
      householdLegs: [],
      profileNames: new Map(),
    })
    expect(summary.people[0]).toMatchObject({ is_open: false, balances: [], row_count: 3 })
    expect(summary.unnamed.count).toBe(0)
  })

  it('reads a forgive row as closing the loan when roles are inferred for new rows', () => {
    // 100 lent and 100 forgiven: nothing is open, so 30 in from Ana is borrowed, not repaid.
    const roles = assignChronologicalLoanRoles(
      [
        { ...lent, source: 'loan' },
        { ...forgiven, amount: 100, source: 'forgiven' },
      ],
      [{ id: 9, date: '2026-05-25', type: 'income', amount: 30, currency: 'EUR' }]
    )
    expect(roles.get(9)).toBe('borrowed')
  })
})

describe('checkForgive', () => {
  const categories = new Map([
    [30, { id: 30, type: 'expense', holds_loans: false }],
    [20, { id: 20, type: 'expense', holds_loans: true }],
    [31, { id: 31, type: 'income', holds_loans: false }],
  ])
  const ctx: ForgiveContext = {
    today: '2026-05-20',
    balances: [
      { currency: 'EUR', open: 40, open_local: 40 },
      { currency: 'USD', open: 50, open_local: 46.25 },
      { currency: 'GBP', open: -15, open_local: -17.5 },
    ],
    categoryOf: (id) => categories.get(id) ?? null,
  }

  it('answers what is open in that currency, dated today when no date is sent', () => {
    expect(checkForgive({ currency: 'eur', category_id: 30 }, ctx)).toEqual({
      ok: true,
      value: { currency: 'EUR', category_id: 30, date: '2026-05-20', amount: 40, amount_local: 40 },
    })
    expect(checkForgive({ currency: 'USD', category_id: '30', date: '2026-05-21' }, ctx)).toEqual({
      ok: true,
      value: {
        currency: 'USD',
        category_id: 30,
        date: '2026-05-21',
        amount: 50,
        amount_local: 46.25,
      },
    })
  })

  it('refuses each field in words the form can show', () => {
    expect(checkForgive({ currency: 'GBP', category_id: 30 }, ctx)).toEqual({
      ok: false,
      fields: { currency: 'Nothing is owed to you in GBP.' },
    })
    expect(checkForgive({ currency: 'CHF', category_id: 30 }, ctx)).toEqual({
      ok: false,
      fields: { currency: FORGIVE_MESSAGES.nothingOwed({ currency: 'CHF' }) },
    })
    expect(checkForgive({ category_id: 30 }, ctx)).toEqual({
      ok: false,
      fields: { currency: FORGIVE_MESSAGES.currency },
    })
    for (const category_id of [20, 31, 99, undefined, 'x']) {
      expect(checkForgive({ currency: 'EUR', category_id }, ctx)).toEqual({
        ok: false,
        fields: { category_id: 'Pick a spending category, not a loan category.' },
      })
    }
    for (const date of ['2026-02-30', '20/05/2026', 20260520]) {
      expect(checkForgive({ currency: 'EUR', category_id: 30, date }, ctx)).toEqual({
        ok: false,
        fields: { date: TRANSACTION_MESSAGES.date },
      })
    }
    expect(checkForgive(null, ctx)).toEqual({
      ok: false,
      fields: { currency: FORGIVE_MESSAGES.currency, category_id: FORGIVE_MESSAGES.category },
    })
  })
})

describe('planForgive', () => {
  it('stores spending of what is open, on no account, naming the person in its own column', () => {
    expect(
      planForgive({
        input: {
          currency: 'EUR',
          category_id: 30,
          date: '2026-05-20',
          amount: 40,
          amount_local: 40,
        },
        person: { id: 7, name: 'Ana' },
        baseCurrency: 'eur',
      })
    ).toEqual({
      type: 'expense',
      description: "Forgave the rest of Ana's loan",
      amount: 40,
      currency: 'EUR',
      amount_local: 40,
      exchange_rate: 1,
      date: '2026-05-20',
      category_id: 30,
      account_id: null,
      transfer_account_id: null,
      beneficiary: '',
      payor: '',
      notes: '',
      means_of_payment: '',
      person_id: null,
      loan_role: null,
      forgives_person_id: 7,
    })
  })

  it('carries the base-currency value the ledger had for a foreign currency', () => {
    const row = planForgive({
      input: {
        currency: 'USD',
        category_id: 30,
        date: '2026-05-20',
        amount: 50,
        amount_local: 46.25,
      },
      person: { id: 7, name: 'Ana' },
      baseCurrency: 'EUR',
    })
    expect(row).toMatchObject({ amount: 50, currency: 'USD', amount_local: 46.25 })
    expect(row.exchange_rate).toBeCloseTo(0.925, 6)
  })
})

describe('forgiveRowEditProblems', () => {
  it('refuses a loan category or a type other than spending on a forgive row only', () => {
    const msg = 'This row forgives a loan. Delete it to open the loan again.'
    expect(
      forgiveRowEditProblems({ forgivesPersonId: 7, type: 'expense', categoryHoldsLoans: true })
    ).toEqual({ category_id: msg })
    expect(
      forgiveRowEditProblems({ forgivesPersonId: 7, type: 'income', categoryHoldsLoans: false })
    ).toEqual({ type: msg })
    expect(
      forgiveRowEditProblems({ forgivesPersonId: 7, type: 'expense', categoryHoldsLoans: false })
    ).toEqual({})
    expect(
      forgiveRowEditProblems({ forgivesPersonId: null, type: 'income', categoryHoldsLoans: true })
    ).toEqual({})
  })

  it('keeps a forgive row off every account', () => {
    const base = { forgivesPersonId: 7, type: 'expense', categoryHoldsLoans: false }
    expect(forgiveRowEditProblems({ ...base, accountId: 3 })).toEqual({
      account_id: FORGIVE_MESSAGES.rowOffAccounts,
    })
    expect(forgiveRowEditProblems({ ...base, accountId: null })).toEqual({})
    expect(forgiveRowEditProblems({ ...base })).toEqual({})
    expect(forgiveRowEditProblems({ ...base, forgivesPersonId: null, accountId: 3 })).toEqual({})
  })
})
