/**
 * Which charges near a bill's date Mark paid offers first (billCharges.ts): the ones whose payee
 * names the bill, by a word of its name or by the catalogue plan its name is. Invented payees.
 */
import { describe, expect, it } from 'vitest'
import { chargesForBill, namesBill } from '../billCharges'
import type { BillCharge } from '../../../../shared/billPayments'

function charge(id: number, description: string, beneficiary: string | null = ''): BillCharge {
  return {
    id,
    date: '2026-11-14',
    description,
    beneficiary,
    payor: '',
    amount: 9.99,
    currency: 'EUR',
    amount_local: 9.99,
    account_id: null,
  }
}

describe('namesBill', () => {
  it('matches a word of the bill name as a whole word, whatever its case and accents', () => {
    expect(namesBill({ name: 'Example Streaming' }, charge(1, 'EXAMPLE STREAMING 4411'))).toBe(true)
    expect(namesBill({ name: 'Water' }, charge(2, 'CITY WATER CO'))).toBe(true)
    expect(namesBill({ name: 'Électricité' }, charge(3, 'ELECTRICITE DU NORD'))).toBe(true)
    expect(namesBill({ name: 'Water' }, charge(4, 'WATERFRONT CAFE'))).toBe(false)
  })

  it('reads the payee the bank wrote as well as the description', () => {
    expect(
      namesBill({ name: 'Rent' }, charge(5, 'Standing order 12', 'Rent Example Lettings'))
    ).toBe(true)
  })

  it('takes no word every bill shares, nor a short one or a number', () => {
    expect(namesBill({ name: 'Monthly plan' }, charge(6, 'MONTHLY FEE PLAN'))).toBe(false)
    expect(namesBill({ name: 'TV 24' }, charge(7, 'TV SHOP 24'))).toBe(false)
  })

  it('matches the catalogue plan the bill name is, by its other names', () => {
    expect(namesBill({ name: 'Gym membership' }, charge(8, 'CITY FITNESS 22'))).toBe(true)
    expect(namesBill({ name: 'Gym membership' }, charge(9, 'CITY BAKERY 22'))).toBe(false)
  })

  it('finds nothing in a charge with no text', () => {
    expect(namesBill({ name: 'Water' }, charge(10, '', null))).toBe(false)
  })
})

describe('chargesForBill', () => {
  it('keeps the order the charges came in, nearest the date first, in both lists', () => {
    const list = [
      charge(1, 'EXAMPLE STREAMING'),
      charge(2, 'CORNER GROCER'),
      charge(3, 'Example Streaming Ltd'),
      charge(4, 'PETROL STATION'),
    ]
    const { named, others } = chargesForBill({ name: 'Example Streaming' }, list)
    expect(named.map((c) => c.id)).toEqual([1, 3])
    expect(others.map((c) => c.id)).toEqual([2, 4])
  })
})
