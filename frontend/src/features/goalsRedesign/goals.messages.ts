/** The Goals page (GoalsRedesign.tsx), and the sentence over its chart of what comes (goalsMath.ts). */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  // A tablist's name, for a screen reader, and its tabs.
  filter: 'Filter goals',
  show: select({ all: 'All', active: 'Active', reached: 'Reached' }),
  add: 'Add goal',

  notLoaded: "Couldn't load your savings goals. Try again.",
  retry: 'Retry',
  none: 'No savings goals yet',
  noneHelp:
    'Create your first savings goal to track progress rings and project when each target is reached.',
  addFirst: 'Create your first goal',
  noneMatch: 'No savings goals match the selected filter.',

  // The figures on top.
  summary: 'Savings goals summary',
  totalSaved: 'Total saved',
  // {percent} is "38%", {amount} "€36,000".
  ofTarget: '{percent} of {amount} target',
  remaining: 'Remaining to save',
  activeGoals: plural({ one: 'Across {n} active goal', other: 'Across {n} active goals' }),
  contributions: 'Monthly contributions',
  planned: 'Planned monthly pace',
  reachedLabel: 'Reached',
  reachedOf: '{n} of {all}',
  complete: '{goal} complete',
  noneReached: 'None reached yet',

  yourGoals: 'Your goals',
  // A goal's card. The first one is its ring, for a screen reader.
  percentSaved: '{percent} saved',
  // {saved} and {target} are amounts, drawn in bold and plain.
  savedOf: '{saved} of {target}',
  edit: 'Edit {goal}',
  delete: 'Delete {goal}',
  due: 'Due {day}',
  targetReached: 'Target reached',
  // {amount} is what goes in each month, {month} when the goal is reached at that: "Sep 2042".
  projected: '{amount} / mo · Projected {month}',
  noPaceSet: 'No monthly pace set',
  // A goal that counts the entries of a category.
  linked: 'Linked: {category}',
  linkedToOne: 'Category linked',
  completed: 'Completed',
  addFunds: 'Add funds',

  // {goal} is its name.
  deleted: 'Deleted "{goal}".',
  gone: '"{goal}" was already deleted.',
  notDeleted: "Couldn't delete that goal.",

  lookingAhead: 'Looking ahead',
  projections: 'Goal projections',
  projectionsChart: 'Savings goal balance projections from zero baseline',
  allDone: 'All savings goals have reached their target.',
  // A point of the chart, for a screen reader, and what stands under the pointer.
  point: '{goal} in {month}: {amount}',
  projectedLabel: 'Projected',
  target: 'Target',
  monthlyPace: 'Monthly pace',
  // Worked out from the target date or two years, where the goal has no pace of its own.
  impliedPace: 'Implied pace',
  aMonth: '{amount} / mo',

  allReached: 'Every goal in this profile has reached its target amount.',
  noPace: 'No monthly pace set yet. Showing an illustrative 24-month path.',
  /** {goals} is one or two of the next: "Laptop reaches €2,000 in Jun 2027". */
  pace: 'At {amount} a month, {goals}.',
  reaches: '{goal} reaches {amount} in {month}',
} as const

export type GoalsMessages = typeof EN
export const GOALS = /* @__PURE__ */ defineCopy('i18n:goals', EN)
