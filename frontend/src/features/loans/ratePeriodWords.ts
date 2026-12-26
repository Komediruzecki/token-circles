/**
 * A rate period in words, for the loan's page and its form: "From payment 61, interest from 1 Feb 2031".
 *
 * A bank's plan states a rate from the day its interest starts: a rate from 1 March is first paid with the
 * installment due 1 April. Payment k's interest runs from the day payment k - 1 is due.
 */
import { formatDate } from '../../../../shared/dateFormat'
import { addCalendarMonths } from '../../../../shared/loanSchedule'
import { LOAN_EXTRAS } from './loanExtras.messages'

/** `to` is null for a rate that stays to the end. */
export function ratePeriodWords(startDate: string, from: number, to: number | null): string {
  const since = addCalendarMonths(startDate, from - 2)
  if (!since) return to ? LOAN_EXTRAS.span({ from, to }) : LOAN_EXTRAS.spanOn({ from })
  const day = formatDate(since)
  return to ? LOAN_EXTRAS.spanSince({ from, to, day }) : LOAN_EXTRAS.spanOnSince({ from, day })
}
