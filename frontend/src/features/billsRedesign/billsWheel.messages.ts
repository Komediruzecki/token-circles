/** The wheel of Bills: its circles, and what stands under it (RecurringOrbit.tsx). */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  name: 'Bills by category',
  category: plural({
    one: '{category}, {amount} per month across {n} item',
    other: '{category}, {amount} per month across {n} items',
  }),
  /** In the middle, with the second half small. */
  aMonth: '{amount}{perMonth}',
  perMonth: '/mo',
  colorOf: 'Color of {category}',
  open: 'Open {item}, {amount}',
  viewMore: plural({
    one: 'View {n} more item in {category}',
    other: 'View {n} more items in {category}',
  }),
  more: 'More',
  /** The bill that is due next, by its name. */
  next: 'Next: {item}',
} as const

export type BillsWheelMessages = typeof EN
export const BILLS_WHEEL = /* @__PURE__ */ defineCopy('i18n:billsWheel', EN)
