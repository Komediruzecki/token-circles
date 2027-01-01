/** The example's amounts and days in words. They are the example's own euros, whoever looks. */
import { formatDate } from '../../../../shared/dateFormat'
import { formatMoney, formatPercent } from '../../../../shared/i18n/format'
import { CURRENCY, dateOf } from './month'

/** To the whole euro, as in the ring: €1,680. */
export const whole = (cents: number): string =>
  formatMoney(cents / 100, CURRENCY, { minimumFractionDigits: 0, maximumFractionDigits: 0 })

/** To the cent, as in a row: €54.20. */
export const exact = (cents: number): string => formatMoney(cents / 100, CURRENCY)

/** A price in whole euros where it is one: €3, and €3.50. */
export const price = (euros: number): string =>
  Number.isInteger(euros) ? whole(euros * 100) : exact(euros * 100)

export const percent = (share: number, decimals = 0): string =>
  formatPercent(share, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })

/** "4 January". */
export const dayName = (day: number): string => formatDate(dateOf(day), 'dayMonthLong')
