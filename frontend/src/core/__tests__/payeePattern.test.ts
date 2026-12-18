/**
 * The payee words a bill keeps (shared/payeeText.ts): payeePatternOf makes them from charges' texts,
 * as Mark paid and the subscription scan learn them, and matchesPayeePattern finds them in the next
 * charge. A pattern has to find the charge it was made from, and next month's, whose reference
 * changed. Invented payees.
 */
import { describe, expect, it } from 'vitest'
import { matchesPayeePattern, payeePatternOf } from '../../../../shared/payeeText'

const learned = (text: string) => payeePatternOf([text])
const finds = (pattern: string, description: string) =>
  matchesPayeePattern(pattern, { description })

describe('payee patterns', () => {
  it("leaves out a reference code, whose letters aren't the payee's", () => {
    expect(learned('TUNEWAVE P0FF8B1C34')).toBe('tunewave')
  })

  it("finds next month's charge, whose reference changed", () => {
    expect(finds(learned('TUNEWAVE P0FF8B1C34')!, 'TUNEWAVE Q1AB2C3D4')).toBe(true)
  })

  it('finds the charge it was made from, with a word it left out between its words', () => {
    for (const text of ['EXAMPLEPAY PAYMENT TUNEWAVE', 'TUNEWAVE P0FF8B1C34 PREMIUM']) {
      expect(finds(learned(text)!, text)).toBe(true)
    }
  })

  it('keeps a name that starts with a digit, and a typed pattern word for word', () => {
    expect(learned('1PASSKEY.COM 2231')).toBe('passkey com')
    expect(finds('direct line', 'DIRECT LINE INSURANCE 0042')).toBe(true)
    expect(finds('direct line', 'LINE INSURANCE 0042')).toBe(false)
  })

  it('still wants the words side by side', () => {
    expect(finds('bramble lettings', 'BRAMBLE HOMES LETTINGS')).toBe(false)
  })
})
