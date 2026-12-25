/** Activity, the panel under the bell: its entries, and what is done to them. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  filter: 'Filter activity',
  all: 'All',
  badges: 'Badges',
  bills: 'Bills',
  system: 'System',
  markAllRead: 'Mark all read',
  /** What the dot before an entry says to a screen reader. */
  unread: 'Unread',

  householdInvites: 'Household invites',
  needsYou: 'Needs you',
  dueSoon: 'Due soon',
  budgetsAndImports: 'Budgets & imports',
  clear: 'Clear',
  clearBadges: 'Clear badges',
  earlierBadges: plural({
    one: 'Show {n} earlier badge',
    other: 'Show {n} earlier badges',
  }),
  remove: 'Remove {entry}',
  /** The three dots of an entry with more to do than its row has room for. */
  more: 'More for {entry}',
  /** On a touch screen: shows a cross on every entry, and puts them away again. */
  editList: 'Edit list',
  done: 'Done',
  seeAllBadges: 'See all badges',
  restoreRemoved: plural({ one: 'Restore {n} removed', other: 'Restore {n} removed' }),

  emptyTitle: 'All clear here.',
  emptyText: 'Bills that come due, budget alerts, finished imports and new badges are listed here.',
  loading: 'Loading your activity...',
  notRead: "Your activity didn't load.",
  partNotRead: "Some of your activity didn't load.",

  invitedBy: select({
    admin: 'Invited by {who} · Admin',
    member: 'Invited by {who} · Member',
  }),
  accept: 'Accept',
  decline: 'Decline',
  acceptInvite: 'Accept invite to {household}',
  declineInvite: 'Decline invite to {household}',
  joinedHousehold: 'Joined {household}',
  declinedInvite: 'Declined invite to {household}',
  notAccepted: 'Could not accept household invite',
  notDeclined: 'Could not decline household invite',

  joined: '{who} joined {household}',
  joinedYourInvite: select({
    admin: 'Admin · You sent the invite',
    member: 'Member · You sent the invite',
  }),
  standingOrder: 'A standing order for {bill}',
  overBudget: '{category} is over budget',
  nearBudget: '{category} is at {percent} of budget',
  spentOf: '{spent} of {budget}',
  spentOver: '{spent} of {budget} ({over} over)',
  importFinished: 'Import finished',
  importAdded: plural({
    one: 'Import finished: {n} entry added',
    other: 'Import finished: {n} entries added',
  }),
  importedFrom: 'Imported from {file}',
  imported: 'Transactions updated from import',
} as const

export type ActivityMessages = typeof EN
export const ACTIVITY = /* @__PURE__ */ defineCopy('i18n:activity', EN)
