/** The test language: English made longer and marked, to see what a translation would meet. */
import { afterEach, describe, expect, it } from 'vitest'
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'
import { resetLanguageForTests, withLanguage } from '../../../../shared/i18n/testing'
import { testNumber, testText } from '../../../../shared/i18n/testLanguage'

const COPY = defineCopy('i18n:test-language', {
  title: 'Entries',
  from: 'Paid from {account}',
  count: plural({ one: '{n} entry', other: '{n} entries' }),
  keep: select({ phone: 'Keep it on this phone' }),
})

afterEach(resetLanguageForTests)

describe('the test language', () => {
  it('marks every kind of text, and leaves a value as it came', () => {
    withLanguage('en-XA', () => {
      expect(COPY.title).toBe('⟦Éñţŕîéš···⟧')
      expect(COPY.from({ account: 'Wallet' })).toMatch(/^⟦Þàîď ƒŕöɱ Wallet[· ]+⟧$/u)
      expect(COPY.count(3)).toMatch(/^⟦3 éñţŕîéš·+⟧$/u)
      expect(COPY.keep('phone')).toMatch(/^⟦Ķééþ îţ öñ ţĥîš þĥöñé[· ]+⟧$/u)
    })
  })

  it('makes a text a third longer, a short one by two at least, and can be wrapped', () => {
    expect(testText('Go')).toBe('⟦Ĝö··⟧')
    const long = 'Every entry of the last twelve months, by category'
    expect(testText(long).length).toBeGreaterThanOrEqual(Math.floor(long.length * 1.35))
    expect(testText(long)).not.toMatch(/·{6}/u)
    expect(testText('')).toBe('')
  })

  it('writes numbers in marks no code types, so one written past the formats shows', () => {
    const parts = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'EUR',
    }).formatToParts(1234.5)
    expect(testNumber(parts)).toBe('€1٬234٫50')
    expect(testText('About 4.5% of 10,000')).toContain('4٫5٪ öƒ 10٬000')
  })
})
