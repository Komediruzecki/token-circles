import { formatNumber } from '../../../../shared/i18n/format'
import { getLocalCurrency } from '../../core/api'
import { compactMoney, currencyPrefix } from '../calculatorsRedesign/calcHelpers'
import { wholeMoney } from './RecurringOrbit'

/**
 * A day's sum on the Bill Calendar, in as many characters as its cell holds. Whole while it fits, then
 * without its currency, which every other sum on the page names, and rounded only when it is too long
 * even so: "€1,650", "12,400", "€125k", "125k".
 */
export function dayMoney(sum: number, room: number): string {
  const currency = getLocalCurrency()
  const rounded = compactMoney(sum, currency)
  const texts = [
    wholeMoney(sum),
    formatNumber(Math.round(sum)),
    rounded,
    rounded.replace(currencyPrefix(currency), ''),
  ]
  return texts.find((text) => text.length <= room) ?? texts[3]!
}
