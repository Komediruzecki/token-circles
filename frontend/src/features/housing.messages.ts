/** The Housing page (Housing.tsx): what a home costs a month, and the subscriptions beside it. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  addExpense: 'Add expense',

  // The figures on top.
  total: 'Monthly total',
  active: 'Active expenses',
  onAutopay: 'Autopay enabled',

  // The subscriptions.
  subscriptions: 'Subscription tracker',
  aMonth: '{amount}/mo',
  // Under a subscription's name: how often it is paid ("Yearly"), and the day.
  oftenAndDue: '{often} · Due {day}',

  loading: 'Loading housing expenses...',
  notLoaded: "Your housing expenses didn't load.",
  notLoadedToast: "Couldn't load your housing costs. Try again.",
  none: 'No housing expenses yet',
  noneHelp: 'Add your first housing expense to start tracking your housing costs.',

  // An expense's card.
  unnamed: 'Unknown',
  autopay: 'Autopay',
  // The opposite of Autopay: a person pays it.
  manual: 'Manual',
  monthlyCost: 'Monthly cost',
  due: 'Due',
  notSet: 'Not set',
  notes: 'Notes',
  delete: 'Delete housing entry',
  deleteQuestion: 'Delete this housing entry? This can’t be undone.',
  deleted: 'Housing expense deleted',
  gone: 'That housing expense was already deleted.',
  notDeleted: "Couldn't delete the housing expense. Try again.",
} as const

export type HousingMessages = typeof EN
export const HOUSING = /* @__PURE__ */ defineCopy('i18n:housing', EN)
