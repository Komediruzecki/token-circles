import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resetLanguageForTests, withLanguage } from '../../../../shared/i18n/testing'
import { formatCurrency, formatWholeCurrency, getLocalCurrency } from '../api'
import { CURRENCY_OPTIONS, currencyChoices, normalizeCurrencyCode } from '../currencies'
import { formatShortCurrency } from '../shortCurrency'

beforeEach(() => {
  localStorage.clear()
})

describe('currency defaults', () => {
  it('normalizes a configured ISO currency code', () => {
    expect(normalizeCurrencyCode(' chf ')).toBe('CHF')
  })

  it('falls back to EUR for missing or malformed values', () => {
    expect(normalizeCurrencyCode(undefined)).toBe('EUR')
    expect(normalizeCurrencyCode('US dollars')).toBe('EUR')
  })

  it('reads the configured local currency and defaults to EUR', () => {
    expect(getLocalCurrency()).toBe('EUR')
    localStorage.setItem('localCurrency', ' chf ')
    expect(getLocalCurrency()).toBe('CHF')
  })

  it('keeps the settings and account selector list free of duplicate codes', () => {
    const codes = CURRENCY_OPTIONS.map((currency) => currency.code)
    expect(new Set(codes).size).toBe(codes.length)
    expect(codes).toContain('EUR')
    expect(codes).toContain('CHF')
  })
})

describe('the list a currency is picked from', () => {
  const codes = (first: string[]) => currencyChoices(first).map(({ code }) => code)

  it('begins with the ones given, then has the usual ones, then the rest of the world', () => {
    const list = codes(['EUR', 'RSD'])
    expect(list.slice(0, 5)).toEqual(['EUR', 'RSD', 'USD', 'GBP', 'JPY'])
    expect(list).toEqual(expect.arrayContaining(['HUF', 'THB', 'HRK']))
    expect(new Set(list).size).toBe(list.length)
  })

  it('names each, and keeps a code nobody knows as it is', () => {
    const [euro, own] = currencyChoices(['EUR', 'POINTS'])
    expect(euro).toEqual({ code: 'EUR', name: 'EUR - Euro' })
    expect(own).toEqual({ code: 'POINTS', name: 'POINTS' })
  })

  it('offers no currency of three decimals, unless it is in use', () => {
    expect(codes(['EUR'])).not.toContain('KWD')
    expect(codes(['EUR', 'KWD'])).toContain('KWD')
  })
})

describe('whole money, as the circles write it', () => {
  it('never prints "-€0": what rounds to nothing is €0', () => {
    expect(formatWholeCurrency(-0.4, 'EUR')).toBe('€0')
    expect(formatWholeCurrency(-0, 'EUR')).toBe('€0')
    expect(formatWholeCurrency(0.4, 'EUR')).toBe('€0')
    // Half and more still rounds away from zero, sign and all.
    expect(formatWholeCurrency(-0.5, 'EUR')).toBe('-€1')
    expect(formatWholeCurrency(-1234.5, 'EUR')).toBe('-€1,235')
    expect(formatWholeCurrency(1234.5, 'USD')).toBe('$1,235')
  })
})

describe('money on a button or a quiet line', () => {
  it('has its cents only where it has any', () => {
    expect(formatShortCurrency(400, 'EUR')).toBe('€400')
    expect(formatShortCurrency(1234.5, 'EUR')).toBe('€1,234.50')
    expect(formatShortCurrency(-20, 'EUR')).toBe('-€20')
    expect(formatShortCurrency(0, 'EUR')).toBe('€0')
    // Float noise from a sum is no cents.
    expect(formatShortCurrency(0.1 + 0.2 + 0.7, 'EUR')).toBe('€1')
    expect(formatShortCurrency(1000 - 100.1 - 899.9, 'EUR')).toBe('€0')
    expect(withLanguage('hr', () => formatShortCurrency(1234.5, 'EUR'))).toMatch(/^1\.234,50\s€$/)
  })
})

// Review M6: Accounts read "-€0.00" for an account whose entries net to nothing. Intl keeps the
// sign of a negative that rounds to zero cents, and of -0.
describe('money in cents', () => {
  it('writes what rounds to no cents as €0.00, never -€0.00', () => {
    expect(formatCurrency(-0, 'EUR')).toBe('€0.00')
    expect(formatCurrency(-0.004, 'EUR')).toBe('€0.00')
    expect(formatCurrency(0.004, 'EUR')).toBe('€0.00')
    // Float noise from sums that net to nothing: this one is -5.6e-17.
    expect(formatCurrency(0.3 - (0.1 + 0.2), 'EUR')).toBe('€0.00')
  })

  it('keeps the sign of anything that is a cent or more', () => {
    expect(formatCurrency(-0.005, 'EUR')).toBe('-€0.01')
    expect(formatCurrency(-2350, 'EUR')).toBe('-€2,350.00')
    expect(formatCurrency(1191, 'USD')).toBe('$1,191.00')
  })
})

describe('the currencies to choose from', () => {
  afterEach(resetLanguageForTests)

  it('read by code and name in English, as the list was written out', () => {
    expect(CURRENCY_OPTIONS.map((option) => option.name)).toEqual([
      'USD - US Dollar',
      'EUR - Euro',
      'GBP - British Pound',
      'JPY - Japanese Yen',
      'CAD - Canadian Dollar',
      'AUD - Australian Dollar',
      'CHF - Swiss Franc',
      'CNY - Chinese Yuan',
      'INR - Indian Rupee',
      'BRL - Brazilian Real',
      'MXN - Mexican Peso',
      'SGD - Singapore Dollar',
      'HKD - Hong Kong Dollar',
      'KRW - South Korean Won',
      'SEK - Swedish Krona',
      'NOK - Norwegian Krone',
      'DKK - Danish Krone',
      'NZD - New Zealand Dollar',
      'ZAR - South African Rand',
      'PLN - Polish Zloty',
      'CZK - Czech Koruna',
    ])
  })

  it('have their Croatian names in Croatian, and marked ones in the test language', () => {
    const names = () => CURRENCY_OPTIONS.slice(0, 2).map((option) => option.name)
    expect(withLanguage('hr', names)).toEqual(['USD - američki dolar', 'EUR - euro'])
    expect(withLanguage('en-XA', names)).toEqual(['USD - ⟦ÛŜ Ďöļļàŕ⟧', 'EUR - ⟦Éûŕö⟧'])
  })
})
