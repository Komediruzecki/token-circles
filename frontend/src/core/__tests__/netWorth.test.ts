/**
 * Net worth with loans and property (shared/netWorth.ts): money accounts + property - what each
 * counted loan owes that day. Every name and amount here is invented.
 */
/* eslint-disable sonarjs/no-floating-point-equality -- every figure here is an exact cent: a sum
   off by any fraction of one is the bug these tests are for, and a range would pass it. */
import { describe, expect, it } from 'vitest'
import { amortize } from '../../../../shared/loanSchedule'
import {
  isHousingLoanName,
  isMoneyAccount,
  isPropertyAccount,
  loanInNetWorth,
  loanOwedOn,
  moneyToday,
  monthPointDay,
  netWorthBook,
  payoutDayOf,
  propertyValueOn,
} from '../../../../shared/netWorth'
import type { LoanInput } from '../../../../shared/loanSchedule'
import type { NetWorthAccount, NetWorthLoan } from '../../../../shared/netWorth'

/** 200,000 at no interest over 40 months: each payment repays 5,000. */
const INTEREST_FREE: LoanInput = {
  principal: 200000,
  interest_rate: 0,
  start_date: '2025-01-31',
  term_months: 40,
}

const loan = (id: number, engine: LoanInput, extra: Partial<NetWorthLoan> = {}): NetWorthLoan => ({
  id,
  name: `Example loan ${id}`,
  in_net_worth: 1,
  property_account_id: null,
  engine,
  ...extra,
})

const home = (extra: Partial<NetWorthAccount> = {}): NetWorthAccount => ({
  id: 7,
  name: 'Example flat',
  type: 'property',
  balance: 200000,
  starting_balance: 200000,
  starting_date: '2024-06-01',
  ...extra,
})

describe('what a loan owes on a day', () => {
  it('owes nothing before a month ahead of its first payment when it names no payout', () => {
    expect(payoutDayOf(INTEREST_FREE)).toBe('2024-12-31')
    expect(loanOwedOn(INTEREST_FREE, '2024-12-30')).toBe(0)
    expect(loanOwedOn(INTEREST_FREE, '2024-12-31')).toBe(200000)
  })

  it('owes from its payout day when it has one', () => {
    const paidOut = { ...INTEREST_FREE, payout_date: '2025-01-15' }
    expect(loanOwedOn(paidOut, '2025-01-14')).toBe(0)
    expect(loanOwedOn(paidOut, '2025-01-15')).toBe(200000)
  })

  it('owes the principal until the first payment, then what is left after each due date', () => {
    expect(loanOwedOn(INTEREST_FREE, '2025-01-30')).toBe(200000)
    expect(loanOwedOn(INTEREST_FREE, '2025-01-31')).toBe(195000)
    // The 31st in a month without one: February's payment falls on the 28th.
    expect(loanOwedOn(INTEREST_FREE, '2025-02-27')).toBe(195000)
    expect(loanOwedOn(INTEREST_FREE, '2025-02-28')).toBe(190000)
    expect(loanOwedOn(INTEREST_FREE, '2025-03-30')).toBe(190000)
    expect(loanOwedOn(INTEREST_FREE, '2025-03-31')).toBe(185000)
  })

  it('owes nothing once it is paid off', () => {
    expect(loanOwedOn(INTEREST_FREE, '2028-04-30')).toBe(0)
    expect(loanOwedOn(INTEREST_FREE, '2040-01-01')).toBe(0)
  })
})

describe('the parts of net worth', () => {
  it("adds up the audit's example: €45,756.40 in accounts less €2,333.73 owed", () => {
    const owed: LoanInput = {
      principal: 2333.73,
      interest_rate: 0,
      start_date: '2027-01-01',
      term_months: 12,
      payout_date: '2026-11-20',
    }
    const book = netWorthBook([], [loan(1, owed)])
    expect(book.on('2026-12-01', 45756.4)).toEqual({
      total: 43422.67,
      money: 45756.4,
      property: 0,
      loans: 2333.73,
      leftOut: 0,
    })
  })

  it("adds up the owner's example: 50,000 of 200,000 repaid, a home worth 200,000", () => {
    // Ten payments of 5,000 are due by 31 October 2025.
    const book = netWorthBook([home()], [loan(1, INTEREST_FREE, { property_account_id: 7 })])
    const parts = book.on('2025-10-31', 0)
    expect(parts).toMatchObject({ property: 200000, loans: 150000, total: 50000 })
    // Alone, the loan reads -150,000; beside its home, 50,000 of the home is the person's.
    expect(netWorthBook([], [loan(1, INTEREST_FREE)]).on('2025-10-31', 0).total).toBe(-150000)
    const [line] = book.lines('2025-10-31').properties
    expect(line).toMatchObject({ value: 200000, owed: 150000, yours: 50000 })
  })

  it('moves by the interest alone on the day an installment is paid', () => {
    const engine: LoanInput = {
      principal: 120000,
      interest_rate: 4.2,
      start_date: '2025-03-31',
      term_months: 240,
      bank_rounding: 1,
    }
    const row = amortize(engine)[4]
    expect(row.date).toBe('2025-07-31')
    const book = netWorthBook([], [loan(1, engine)])
    const money = 10000
    const before = book.on('2025-07-30', money).total
    const after = book.on('2025-07-31', money - row.payment).total
    expect(Math.round((after - before) * 100) / 100).toBe(-row.interest)
    expect(row.interest).toBeGreaterThan(0)
  })

  it('leaves out a loan not answered yet, and says what it owes', () => {
    const book = netWorthBook([], [loan(1, INTEREST_FREE, { in_net_worth: null })])
    expect(book.on('2025-10-31', 1000)).toEqual({
      total: 1000,
      money: 1000,
      property: 0,
      loans: 0,
      leftOut: 150000,
    })
    expect(book.lines('2025-10-31').loans[0].status).toBe('unanswered')
  })

  it('counts one of two loans when the other is left out', () => {
    const second: LoanInput = { ...INTEREST_FREE, principal: 40000, term_months: 8 }
    const book = netWorthBook([], [loan(1, INTEREST_FREE), loan(2, second, { in_net_worth: 0 })])
    // By 31 March 2025 three payments of each are due: 185,000 and 25,000 are left.
    expect(book.on('2025-03-31', 0)).toMatchObject({ loans: 185000, leftOut: 25000 })
  })

  it("takes a property's loans out with it, and back in", () => {
    const loans = [loan(1, INTEREST_FREE, { property_account_id: 7 })]
    const off = netWorthBook([home({ in_net_worth: 0 })], loans).on('2025-10-31', 0)
    expect(off).toMatchObject({ total: 0, property: 0, loans: 0, leftOut: 150000 })
    const on = netWorthBook([home({ in_net_worth: 1 })], loans).on('2025-10-31', 0)
    expect(on).toMatchObject({ total: 50000, property: 200000, loans: 150000 })
  })

  it('reads a link to an account that is not a property as none', () => {
    const giro: NetWorthAccount = { id: 3, type: 'giro', balance: 10 }
    const status = loanInNetWorth({ in_net_worth: 1, property_account_id: 3 }, new Map([[3, giro]]))
    expect(status).toBe('counted')
    expect(
      netWorthBook([giro], [loan(1, INTEREST_FREE, { property_account_id: 3 })]).lines('2025-10-31')
        .loans[0].property_account_id
    ).toBeNull()
  })
})

describe("a property's value", () => {
  it('counts from its first value on, and nothing is guessed before it', () => {
    expect(propertyValueOn(home(), '2024-05-31')).toBe(0)
    expect(propertyValueOn(home(), '2024-06-01')).toBe(200000)
  })

  it('is 0 from the day it is sold', () => {
    const sold = home({
      balance: 0,
      anchors: [
        { id: 1, account_id: 7, as_of_date: '2024-06-01', balance: 200000, source: 'migrated' },
        { id: 2, account_id: 7, as_of_date: '2025-09-15', balance: 0, source: 'you' },
      ],
      effects: [],
    })
    expect(propertyValueOn(sold, '2025-09-14')).toBe(200000)
    expect(propertyValueOn(sold, '2025-09-15')).toBe(0)
    expect(netWorthBook([sold], []).on('2025-12-31', 0).property).toBe(0)
  })

  it('reads its stored balance while it has no check, whatever starting balance it holds', () => {
    const typed = home({ starting_balance: null, anchors: [], effects: [] })
    expect(propertyValueOn(typed, '2025-01-01')).toBe(200000)
  })

  it('takes the day it was made when it has no starting date and no check', () => {
    const made = home({ starting_date: null, created_day: '2025-02-10' })
    expect(propertyValueOn(made, '2025-02-09')).toBe(0)
    expect(propertyValueOn(made, '2025-02-10')).toBe(200000)
  })
})

describe('which accounts hold money', () => {
  it('reads a property as no money account, and a type this build does not know as one', () => {
    expect(isPropertyAccount('property')).toBe(true)
    expect(isMoneyAccount('property')).toBe(false)
    expect(isMoneyAccount('giro')).toBe(true)
    expect(isMoneyAccount('sock_drawer')).toBe(true)
    expect(isMoneyAccount(null)).toBe(true)
  })

  it('sums the money accounts alone, to the cent', () => {
    expect(
      moneyToday([
        { type: 'giro', balance: 0.1 },
        { type: 'savings', balance: 0.2 },
        { type: 'property', balance: 250000 },
        { type: 'credit', balance: -50 },
      ])
    ).toBe(-49.7)
  })
})

describe('asking for the home', () => {
  it('asks while a counted housing loan has no property tied to it', () => {
    const mortgage = loan(1, INTEREST_FREE, { name: 'Example Mortgage' })
    expect(netWorthBook([], [mortgage]).lines('2025-10-31').asksForHome).toBe(true)
    // A car of one's own does not answer for the home its housing loan bought.
    const ownCar = home({ id: 8, name: 'Example car' })
    expect(netWorthBook([ownCar], [mortgage]).lines('2025-10-31').asksForHome).toBe(true)
    const tied = { ...mortgage, property_account_id: 7 }
    expect(netWorthBook([home()], [tied]).lines('2025-10-31').asksForHome).toBe(false)
    const car = loan(2, INTEREST_FREE, { name: 'Example car loan' })
    expect(netWorthBook([], [car]).lines('2025-10-31').asksForHome).toBe(false)
    const unanswered = { ...mortgage, in_net_worth: null }
    expect(netWorthBook([], [unanswered]).lines('2025-10-31').asksForHome).toBe(false)
  })

  it('reads a home loan in English and in Croatian, accents or not', () => {
    expect(isHousingLoanName('Stambeni kredit')).toBe(true)
    expect(isHousingLoanName('Kredit za kuću')).toBe(true)
    expect(isHousingLoanName('Home loan')).toBe(true)
    expect(isHousingLoanName('Gotovinski kredit')).toBe(false)
    expect(isHousingLoanName('Homework fund')).toBe(false)
  })
})

describe("a month's point", () => {
  it('stands on its last day, or on today while the month runs', () => {
    expect(monthPointDay('2025-01', '2025-03-31')).toBe('2025-01-31')
    expect(monthPointDay('2024-02', '2025-03-31')).toBe('2024-02-29')
    expect(monthPointDay('2025-02', '2025-03-01')).toBe('2025-02-28')
    expect(monthPointDay('2025-03', '2025-03-01')).toBe('2025-03-01')
    expect(monthPointDay('2025-12', '2025-12-31')).toBe('2025-12-31')
  })
})
