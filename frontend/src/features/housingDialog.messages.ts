/** Adding a housing expense (HousingDialog.tsx, housingForm.ts), and what its kinds are called there and on its card. */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  add: 'Add housing expense',
  close: 'Close housing expense dialog',
  name: 'Name',
  type: 'Expense type',
  kind: select({
    rent: 'Rent',
    mortgage: 'Mortgage',
    hoa: 'HOA fees',
    property_tax: 'Property tax',
    insurance: 'Insurance',
    other: 'Other',
  }),
  amount: 'Monthly amount',
  due: 'Due date',
  // {day} is a day as people write one: "5 Dec".
  dueUnread: 'Enter a real date, like {day}.',
  autopay: 'Autopay',
  notes: 'Notes',
  // {name} is what the person called the expense.
  added: 'Added "{name}" to your housing costs.',
  failure: "Couldn't save the housing expense. Try again.",
} as const

export type HousingDialogMessages = typeof EN
export const HOUSING_DIALOG = /* @__PURE__ */ defineCopy('i18n:housingDialog', EN)
