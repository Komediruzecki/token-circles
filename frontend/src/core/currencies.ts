import { ISO_CURRENCY_CODES } from '../../../shared/currencyCodes'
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

const isCode = (code: string) => /^[A-Z]{3}$/.test(code)

/** What a list says for a currency: "USD - US Dollar". A code nobody knows is said as it is. */
const label = (code: string) => (isCode(code) ? `${code} - ${currencyName(code)}` : code)

/** The same with what a list of them says: "USD - US Dollar", read when it is drawn. */
export const CURRENCY_OPTIONS = CODES.map((code) => ({
  code,
  get name() {
    return label(code)
  },
}))

/**
 * The three-decimal currencies. An amount holds two decimals, and a "1.150" typed in one of these is read
 * as a thousand (core/typedNumber.ts), so none is offered. One already in use still stands in its list.
 */
const THREE_DECIMALS = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND'])

/**
 * Every currency to choose from where money came from abroad: `first` leads the list (the base currency,
 * then those in use), then the usual ones, then the rest of the world by code.
 */
export function currencyChoices(first: readonly string[]): { code: string; name: string }[] {
  const rest = ISO_CURRENCY_CODES.filter((code) => !THREE_DECIMALS.has(code))
  return [...new Set([...first, ...CODES, ...rest])].map((code) => ({ code, name: label(code) }))
}

export function normalizeCurrencyCode(value: unknown, fallback = 'EUR'): string {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : ''
  if (isCode(code)) return code

  const fallbackCode = fallback.trim().toUpperCase()
  return isCode(fallbackCode) ? fallbackCode : 'EUR'
}
