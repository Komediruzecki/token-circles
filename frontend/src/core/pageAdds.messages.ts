/** What the add button offers on each page, by the id of the add (pageAdds.ts). */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  /** What an add is called: a verb and the thing. */
  label: select({
    bill: 'Add bill',
    subscription: 'Add subscription',
    account: 'Add account',
    category: 'Add category',
    goal: 'Add goal',
    loan: 'Add loan',
    'housing-cost': 'Add housing cost',
    holding: 'Add holding',
    'retirement-goal': 'Add retirement goal',
    tag: 'Add tag',
    allocation: 'Add allocation',
    person: 'Add person',
    transaction: 'Add transaction',
  }),
  /** The thing alone, under its icon in the menu: the button already says "Add". */
  thing: select({
    bill: 'Bill',
    subscription: 'Subscription',
    account: 'Account',
    category: 'Category',
    goal: 'Goal',
    loan: 'Loan',
    'housing-cost': 'Housing cost',
    holding: 'Holding',
    'retirement-goal': 'Retirement goal',
    tag: 'Tag',
    allocation: 'Allocation',
    person: 'Person',
    transaction: 'Transaction',
  }),
} as const

export type PageAddMessages = typeof EN
export const PAGE_ADD = /* @__PURE__ */ defineCopy('i18n:pageAdd', EN)
