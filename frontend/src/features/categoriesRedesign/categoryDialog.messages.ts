/** Adding a category, and changing one (CategoryDialog.tsx). */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  add: 'Add category',
  edit: 'Edit category',
  close: 'Close category dialog',
  submit: 'Add',
  adding: 'Adding…',
  type: 'Type',
  expense: 'Expense',
  income: 'Income',
  name: 'Name',
  icon: 'Icon',
  // The icon follows the name until one is picked.
  iconFromName: 'From its name',
  // An older one, which is not offered any more.
  iconItHas: 'The one it has',
  color: 'Color',
  kind: 'Kind',
  // {kind} is a kind of spending: "Housing". It is what the app goes by until one is picked.
  kindFromName: '{kind}, from its name',
  kindFromParent: '{kind}, from its parent',
  noKind: 'None yet',
  kindInfo: 'What this category holds.',
  kindInfoName: "What this category holds. Until you pick one, it's guessed from the name.",
  kindInfoParent: 'What this category holds. Until you pick one, it follows the parent category.',
  kindInfoNone: "What this category holds. The name doesn't suggest one, so pick the closest.",
  needed: 'Needed every month',
  neededInfo: "Spending you'd have whatever happens, like rent or groceries.",
  neededNoKind:
    "Spending you'd have whatever happens, like rent or groceries. On while it has no kind. Turn it off if this one isn't needed every month.",
  neededOn:
    "Spending you'd have whatever happens, like rent or groceries. On to match its kind, {kind}. Turn it off if this one isn't needed every month.",
  neededOff:
    "Spending you'd have whatever happens, like rent or groceries. Off to match its kind, {kind}. Turn it on if this one is needed every month.",
  loans: 'Holds money lent or borrowed',
  loansInfo:
    'Rows in this category can name a person and appear in Who owes whom. They stay out of income, expense, budget and chart totals. Turning this off clears the person and loan role on its rows.',
  excluded: 'Exclude from totals & charts',
  excludedInfo:
    'Leave transactions in this category out of income, expense, and chart totals. Account balances stay unchanged.',
  // The two above, on the buttons that put them in the form.
  addLoans: 'Money lent or borrowed',
  addExcluded: 'Not in totals',
  more: 'More actions for {name}',
  delete: 'Delete',
  deleteThis: 'Delete "{name}"?',
  deleteInfo: 'Its transactions and bills stay, without a category. Its budget goes with it.',
  deleteInfoLoans:
    'Its transactions stay, without a category and without the person each one names. Its budget goes with it.',
} as const

export type CategoryDialogMessages = typeof EN
export const CATEGORY_DIALOG = /* @__PURE__ */ defineCopy('i18n:categoryDialog', EN)
