/**
 * Which charges near a bill's date Mark paid offers first (billCharges.ts): the ones whose payee
 * names the bill, by a word of its name or by the catalogue plan its name is. And the one it has
 * chosen before anybody says, or none. Invented payees.
 */
import { describe, expect, it } from 'vitest'
import { chargesForBill, likelyCharge, namesBill } from '../billCharges'
import type { BillCharge } from '../../../../shared/billPayments'

function charge(
  id: number,
  description: string,
  beneficiary: string | null = '',
  amount = 9.99
): BillCharge {
  return {
    id,
    date: '2026-11-14',
    description,
    beneficiary,
    payor: '',
    amount,
    currency: 'EUR',
    amount_local: amount,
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

describe('likelyCharge', () => {
  const bill = { name: 'Example Streaming', amount: 9.99 }
  const at = (id: number, text: string, amount: number) => charge(id, text, '', amount)
  const likely = (list: BillCharge[], of: Parameters<typeof likelyCharge>[0] = bill) =>
    likelyCharge(of, list)?.id ?? null

  it('is none where neither a name nor an amount fits', () => {
    expect(likely([at(1, 'CORNER GROCER', 126.1), at(2, 'PETROL STATION', 40)])).toBeNull()
    expect(likely([])).toBeNull()
  })

  it('is the nearest one that names the bill at its amount, then the nearest that names it', () => {
    const grocer = at(1, 'CORNER GROCER', 9.99)
    const dearer = at(2, 'EXAMPLE STREAMING', 29.99)
    const same = at(3, 'EXAMPLE STREAMING', 10.2)
    const later = at(4, 'EXAMPLE STREAMING', 9.99)
    expect(likely([grocer, dearer, same, later])).toBe(3)
    expect(likely([grocer, dearer])).toBe(2)
  })

  it('is the one the words the bill has saved find, before one that shares a word of its name', () => {
    const rent = { name: 'Rent', amount: 700, payee_pattern: 'example lettings' }
    expect(likely([at(1, 'Car rent Split', 700), at(2, 'Example Lettings', 700)], rent)).toBe(2)
    expect(likely([at(1, 'Car rent Split', 640), at(2, 'Example Lettings', 990)], rent)).toBe(2)
  })

  it('is none that shares only a word with the bill, at an amount that is nowhere near', () => {
    // The catalogue reads both as Amazon, and "insurance" and "pass" are what is paid for.
    const no = [
      ['Amazon Prime', 8.99, 'AMAZON EU SARL', 126.1],
      ['Contents insurance', 12, 'Health insurance', 80],
      ['Transport pass', 49, 'Xbox Game Pass', 12.99],
    ] as const
    for (const [name, amount, text, charged] of no)
      expect(likely([at(1, text, charged)], { name, amount }), name).toBeNull()
    // Nor for a bill that has saved the words its own payee is found by.
    const saved = [
      ['Amazon Prime', 8.99, 'amazon prime', 'AMAZON EU SARL', 126.1],
      ['Contents insurance', 12, 'example insurer', 'Health insurance', 80],
      ['City Gym', 30, 'city gym', 'City Bakery', 126.1],
      ['Rent', 700, 'example lettings', 'Car rent Split', 60],
      ['Transport pass', 49, 'example transit', 'Xbox Game Pass', 12.99],
    ] as const
    for (const [name, amount, payee_pattern, text, charged] of saved)
      expect(likely([at(1, text, charged)], { name, amount, payee_pattern }), name).toBeNull()
    const prime = { name: 'Amazon Prime', amount: 8.99, payee_pattern: 'amazon prime' }
    expect(likely([at(1, 'AMAZON EU SARL', 126.1), at(2, 'AMAZON PRIME*2K4', 9.99)], prime)).toBe(2)
    // The words found it, so it is the bill's at any amount.
    const rent = { name: 'Rent', amount: 700, payee_pattern: 'example lettings' }
    expect(likely([at(1, 'Example Lettings', 990)], rent)).toBe(1)
    // Its price went up a little: still its own.
    expect(likely([at(1, 'AMAZON PRIME', 9.99)], { name: 'Amazon Prime', amount: 8.99 })).toBe(1)
    expect(likely([at(1, 'CITY POWER CO', 95)], { name: 'City Power', amount: 60 })).toBe(1)
  })

  it('is one of another name when it alone has the amount, by the rule that links charges', () => {
    // 5% or 0.50, the larger (shared/billMatcher.ts).
    expect(likely([at(1, 'CORNER GROCER', 126.1), at(2, 'LANDLORD', 10.49)])).toBe(2)
    expect(likely([at(1, 'CORNER GROCER', 126.1), at(2, 'LANDLORD', 10.5)])).toBeNull()
  })

  it('is none of two other names at the amount: which one is for the person to say', () => {
    expect(likely([at(1, 'CORNER GROCER', 9.99), at(2, 'BAKERY', 10.1)])).toBeNull()
  })

  it('reads the range of a bill whose amount varies', () => {
    const varies = { name: 'Power', amount: 60, amount_min: 40, amount_max: 90 }
    expect(likely([at(1, 'CITY WORKS', 88)], varies)).toBe(1)
    expect(likely([at(1, 'CITY WORKS', 95)], varies)).toBeNull()
  })

  it('compares in the base currency', () => {
    const abroad = { ...at(1, 'KIOSK', 11.7), currency: 'USD', amount_local: 9.99 }
    expect(likely([abroad])).toBe(1)
    expect(likely([{ ...abroad, amount: 9.99, amount_local: 8.5 }])).toBeNull()
  })
})
