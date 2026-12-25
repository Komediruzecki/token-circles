/**
 * The three-dot menu of Transactions, the name of its filters and of the figure it was opened from, and the
 * questions before entries are marked as reconciled (TransactionTools.tsx, TransactionFilterSheet.tsx,
 * reconcile.ts).
 */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  more: 'More for Transactions',
  autoCategorize: 'Auto-categorize',
  autoCategorizeSome: 'Auto-categorize ({n})',
  select: 'Select multiple',
  stopSelecting: 'Exit selection',
  markAll: 'Mark all as reconciled',

  /**
   * Over the entries behind a figure, which its drawer on the Dashboard or in Analytics opened. It says
   * where they were opened from, not what is shown: the filters may have been changed since.
   */
  openedFrom: 'Opened from: {figure}',

  filters: 'Filters',
  openFilters: 'Open filters',

  // Before entries are marked.
  sure: plural({
    one: 'Mark {n} entry as reconciled?',
    other: 'Mark {n} entries as reconciled?',
  }),
  mark: 'Mark as reconciled',
  everyOne: 'Every entry not marked yet, from any date and whatever the filters show.',
  profile: 'Profile: {name}',
  /** Entries "all" does not go over, said only where there are some. */
  outside: plural({
    one: '{n} entry dated before 2000 or after 2099 stays as it is.',
    other: '{n} entries dated before 2000 or after 2099 stay as they are.',
  }),
  already: plural({
    one: '{n} entry is marked already.',
    other: '{n} entries are marked already.',
  }),
  marking: plural({ one: 'Marking {n} entry…', other: 'Marking {n} entries…' }),

  // After.
  marked: plural({
    one: '{n} entry marked as reconciled',
    other: '{n} entries marked as reconciled',
  }),
  /** Saved with its answer lost: there is no count to say. */
  markedAll: 'Marked as reconciled',
  notMarked: "Couldn't mark them as reconciled. Try again.",
  noneLeft: 'Every entry is reconciled already',
  notCounted: "Couldn't count the entries. Try again.",
} as const

export type TransactionToolsMessages = typeof EN
export const TOOLS = /* @__PURE__ */ defineCopy('i18n:transaction-tools', EN)
