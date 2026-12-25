/**
 * Worth a look: what each piece of advice says (advice.ts), and the words around the list
 * (features/progress/Look.tsx). A figure is drawn bold, or in the colour of a mistake, inside its own
 * sentence: `{amount}` in a row and `{over}` under it are the places for it (core/richText.ts).
 */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  heading: 'Worth a look',
  restore: 'Restore dismissed',
  nothing: 'Nothing needs your attention this month.',
  countsToward: 'Counts toward {circle}',
  dismiss: 'Dismiss: {title}',
  fewer: 'Show fewer',
  more: 'Show {n} more',

  // Where a name goes and there is none.
  noCategory: 'an uncategorised category',
  noGoal: 'a savings goal',

  // A budget: spent past, or on the way there.
  overBudget: '{name} is over budget',
  overBudgetAbout: 'You have spent more on {name} this month than the budget allows.',
  runningHot: '{name} is running hot',
  runningHotAbout: '{name} is on course for {amount} by the month’s end, above its budget.',
  spentOf: '{amount} of {limit}',
  onCourse: 'On course for {amount}, {over}',
  over: '{amount} over',
  lastDay: 'The last day of {month}.',
  daysToGo: plural({ one: '{n} day of {month} to go.', other: '{n} days of {month} to go.' }),
  leftFor: plural({ one: '{amount} left for {n} day.', other: '{amount} left for {n} days.' }),

  // A goal that is put by too slowly.
  willMiss: '{name} will miss its date',
  willMissAbout: 'Reaching it by {month} needs more each month than you have been putting aside.',
  pace: '{needed} a month, {pace} so far',
  paceOf: '{amount} of {needed} a month',
  setToMiss: 'Set to miss {month}',
  toGoIn: plural({ one: '{amount} to go in {n} month.', other: '{amount} to go in {n} months.' }),

  // Last month, where more went out than came in.
  inTheRed: '{month} spent more than it earned',
  inTheRedAbout: 'A month in the red breaks a saving streak. Worth a look at where it went.',
  inTheRedShort: 'A month in the red breaks a saving streak.',
  moreOut: '{amount} more out than in',
  cameInAndWent: '{income} came in, {spent} was spent',

  // Entries without a category.
  oneUnsorted: 'One entry has no category',
  someUnsorted: 'Some entries have no category',
  sortOne: 'Categorise it and this month counts toward "{badge}".',
  sortSome: 'Categorise them and this month counts toward "{badge}".',
  toSort: plural({ one: '{n} entry to categorise', other: '{n} entries to categorise' }),
  unsorted: 'No category',
  entries: plural({ one: '{n} entry', other: '{n} entries' }),

  // The biggest category with no budget.
  noBudget: '{name} has no budget',
  noBudgetAbout: 'It is the biggest thing you spend on with nothing set aside for it.',
  noBudgetNext:
    'Not counting {category}, it is the biggest thing you spend on with nothing set aside for it.',
  noBudgetYet: 'No budget yet',
  biggest: 'Your biggest spending without a budget.',
  biggestNext: 'Not counting {category}, your biggest spending without a budget.',

  // A run of months about to end.
  streakNeeds: plural({ other: 'Your {n}-month streak needs this month' }),
  monthCounts: plural({
    other: 'A month counts once it holds {n} entries, and this one is nearly over.',
  }),
  entriesToGo: plural({ one: '{n} entry to go', other: '{n} entries to go' }),
  toGo: '{amount} to go',
  lastDayOfMonth: 'Last day of the month',
  daysLeft: plural({ one: '{n} day left this month', other: '{n} days left this month' }),
} as const

export type AdviceMessages = typeof EN
export const ADVICE = /* @__PURE__ */ defineCopy('i18n:advice', EN)
