/**
 * The payee pattern a bill learns from the first charge linked to it (shared/billMatcher.ts
 * patternToLearn) has to find that payee's next charge, written the same way: a word the pattern
 * leaves out (a single letter, how the money moved) can sit between the words it keeps. Invented
 * payees.
 */
import { describe, expect, it } from 'vitest'
import { patternToLearn } from '../../../../shared/billMatcher'
import { payeeFits } from '../../../../shared/payeeText'

/** The pattern Rent learns from `description`, and whether it finds next month's same charge. */
function learnedFrom(description: string) {
  const pattern = patternToLearn({ name: 'Rent' }, { description })
  return {
    pattern,
    findsNext: payeeFits({ name: 'Rent', payee_pattern: pattern }, { description }),
  }
}

describe('a pattern learned from a charge', () => {
  it('finds the next charge from a payee with a middle initial', () => {
    expect(learnedFrom('JOHN A SMITH')).toEqual({ pattern: 'john smith', findsNext: true })
  })

  it('finds the next charge with how the money moved between its words', () => {
    expect(learnedFrom('ACME CARD SERVICES 0042')).toEqual({
      pattern: 'acme services',
      findsNext: true,
    })
  })

  it("leaves out a short reference with two digits, so next month's charge still pays", () => {
    const pattern = patternToLearn({ name: 'Rent' }, { description: 'LANDLORD AB12CD' })
    expect(pattern).toBe('landlord')
    expect(
      payeeFits({ name: 'Rent', payee_pattern: pattern }, { description: 'LANDLORD QZ88RT' })
    ).toBe(true)
  })

  // A payee whose name carries one digit is a name, not a reference: its pattern keeps it, so
  // another payee's charge for the same service does not pay the bill.
  it.each([
    ['GO2BANK MONTHLY FEE', 'gobank monthly', 'EXAMPLE BANK MONTHLY FEE'],
    ['W3SCHOOLS PLUS SUBSCRIPTION', 'wschools plus', 'EXAMPLE TUTORS PLUS SUBSCRIPTION'],
    ['GLS2GO PARCEL SERVICE', 'glsgo parcel', 'EXAMPLE COURIER PARCEL SERVICE'],
  ])('keeps the name in %s, and leaves another payee out', (description, pattern, other) => {
    expect(learnedFrom(description)).toEqual({ pattern, findsNext: true })
    expect(payeeFits({ name: 'Rent', payee_pattern: pattern }, { description: other })).toBe(false)
  })
})
