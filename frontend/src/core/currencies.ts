import { currencyName } from '../../../shared/i18n/format'

/** The currencies to choose from. */
const CODES = [
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'CAD',
  'AUD',
  'CHF',
  'CNY',
  'INR',
  'BRL',
  'MXN',
  'SGD',
  'HKD',
  'KRW',
  'SEK',
  'NOK',
  'DKK',
  'NZD',
  'ZAR',
  'PLN',
  'CZK',
] as const

/** The same with what a list of them says: "USD - US Dollar", read when it is drawn. */
export const CURRENCY_OPTIONS = CODES.map((code) => ({
  code,
  get name() {
    return `${code} - ${currencyName(code)}`
  },
}))

export function normalizeCurrencyCode(value: unknown, fallback = 'EUR'): string {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : ''
  if (/^[A-Z]{3}$/.test(code)) return code

  const fallbackCode = fallback.trim().toUpperCase()
  return /^[A-Z]{3}$/.test(fallbackCode) ? fallbackCode : 'EUR'
}
