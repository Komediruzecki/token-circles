/**
 * What the Budgets page says after a month is filled from the spending of the one before
 * (budgetToasts.ts), or from its budgets (copyLastMonth.ts). A month is written "April 2026".
 */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  noSpending: 'No spending in {before} to set budgets from.',
  allSet:
    'Every category you spent on in {before} already has a budget for {month}. Nothing changed.',
  set: plural({
    one: 'Set {n} budget for {month} from what you spent in {before}.',
    other: 'Set {n} budgets for {month} from what you spent in {before}.',
  }),
  /** After "Set 3 budgets …", as a sentence of its own. */
  kept: plural({
    one: '{n} category already had a budget and keeps it.',
    other: '{n} categories already had budgets and keep them.',
  }),

  noneCopied:
    'Nothing copied: every category budgeted in {before} already has a budget for {month}',
  copied: plural({
    one: 'Copied {n} budget from {before}',
    other: 'Copied {n} budgets from {before}',
  }),
  /** {copied} of the {n} there are. */
  copiedSome: plural({
    one: 'Copied {copied} of {n} budget from {before}.',
    other: 'Copied {copied} of {n} budgets from {before}.',
  }),
  /** After it, as a sentence of its own: the ones that were not copied. */
  others: plural({
    one: 'The other category already had a budget for {month} and keeps it.',
    other: 'The other {n} categories already had budgets for {month} and keep them.',
  }),
} as const

export type BudgetNoticesMessages = typeof EN
export const BUDGET_NOTICES = /* @__PURE__ */ defineCopy('i18n:budgetNotices', EN)
