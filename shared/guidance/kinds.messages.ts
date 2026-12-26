/** What each kind of spending is called (kinds.ts). */
import { defineCopy, select } from '../i18n/copy';

const EN = {
  kind: select({
    housing: 'Housing',
    utilities: 'Utilities',
    groceries: 'Groceries',
    eating_out: 'Eating out',
    transport: 'Transport',
    health: 'Health',
    insurance: 'Insurance',
    childcare: 'Childcare and education',
    debt: 'Debt payments',
    subscriptions: 'Subscriptions',
    shopping: 'Shopping',
    leisure: 'Leisure',
    gifts: 'Gifts and money to people',
    taxes: 'Taxes and fees',
    other: 'Other',
  }),
} as const;

export type KindsMessages = typeof EN;
export const KIND_WORDS = /* @__PURE__ */ defineCopy('i18n:kinds', EN);
