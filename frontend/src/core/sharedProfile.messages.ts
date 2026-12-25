/** A profile its owner shares as Totals only or View only: why something is not there, and the way back to the person's own. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  totalsOnlyFor: 'Totals only for {name}',
  totalsOnlyForThis: 'Totals only for this profile',
  totalsOnly:
    'The owner shares totals only for this profile, so single transactions stay with them.',
  viewOnlyFor: 'View only for {name}',
  viewOnlyForThis: 'View only for this profile',
  viewOnly:
    'The owner shares this profile with you as View only, so you can see everything and change nothing.',
  importAdds: 'An import adds records, so it needs a profile you can change.',
  switchTo: 'Switch to {name}',
  totalsAreOn: 'Its totals and charts are on the Dashboard and in Analytics.',
  openDashboard: 'Open the Dashboard',
  openTransactions: 'Open Transactions',
} as const

export type SharedProfileMessages = typeof EN
export const SHARED_PROFILE = /* @__PURE__ */ defineCopy('i18n:shared-profile', EN)
