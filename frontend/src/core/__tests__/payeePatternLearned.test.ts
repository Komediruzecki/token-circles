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
})
