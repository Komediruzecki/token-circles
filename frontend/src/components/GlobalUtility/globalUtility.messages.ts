/** The buttons at the top right of every page, and the panels they open (GlobalHeaderActions.tsx, GlobalUtilityHost.tsx). */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  panel: select({ search: 'Search', activity: 'Activity', profile: 'Profiles' }),
  closePanel: select({
    search: 'Close Search',
    activity: 'Close Activity',
    profile: 'Close Profiles',
  }),
  // {key} is the key that opens it: /.
  searchKey: 'Search ({key})',
  unread: plural({ one: 'Activity ({n} unread)', other: 'Activity ({n} unread)' }),
  tour: 'Tour this page',
  // {name} is the tour's: Budgets.
  tourNamed: 'Tour this page: {name}',
} as const

export type GlobalUtilityMessages = typeof EN
export const UTILITY = /* @__PURE__ */ defineCopy('i18n:global-utility', EN)
