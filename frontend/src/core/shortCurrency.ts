import { toCents } from '../../../shared/money'
import { formatCurrency, formatWholeCurrency, getLocalCurrency } from './api'
import type * as Models from '../types/models'

/**
 * Money with its cents only where it has any, for a button or a quiet line: "€400" and "€187.50".
 * Not in api.ts with the others: that is in the script every page waits for, and few need this one.
 */
export const formatShortCurrency = (
  amount: number,
  currency: Models.Currency = getLocalCurrency()
): string =>
  Number.isInteger(toCents(amount))
    ? formatWholeCurrency(toCents(amount), currency)
    : formatCurrency(amount, currency)
