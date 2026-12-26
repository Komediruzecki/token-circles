/** A tag rule in words: each condition, and how they go together (tagRules.ts). */
import { defineCopy, plural, select } from './i18n/copy';

const EN = {
  type: 'type is {types}',
  types: select({
    income: 'income',
    expense: 'expense',
    transfer: 'transfer',
    deduction: 'deduction',
  }),
  /** Two types a rule takes, or two and the ones before them. */
  or: '{first} or {second}',
  categories: plural({ one: '{n} category(s)', other: '{n} category(s)' }),
  accounts: plural({ one: '{n} account(s)', other: '{n} account(s)' }),
  // The same beside the rows each condition finds, while a rule is being written.
  categoriesPicked: plural({
    one: '{n} selected category(s)',
    other: '{n} selected category(s)',
  }),
  accountsPicked: plural({ one: '{n} selected account(s)', other: '{n} selected account(s)' }),
  description: select({
    contains: 'description contains "{text}"',
    equals: 'description is "{text}"',
    starts_with: 'description starts with "{text}"',
    ends_with: 'description ends with "{text}"',
  }),
  counterparty: select({
    contains: 'counterparty contains "{text}"',
    equals: 'counterparty is "{text}"',
    starts_with: 'counterparty starts with "{text}"',
    ends_with: 'counterparty ends with "{text}"',
  }),
  notes: select({
    contains: 'notes contains "{text}"',
    equals: 'notes is "{text}"',
    starts_with: 'notes starts with "{text}"',
    ends_with: 'notes ends with "{text}"',
  }),
  payment: select({
    contains: 'payment contains "{text}"',
    equals: 'payment is "{text}"',
    starts_with: 'payment starts with "{text}"',
    ends_with: 'payment ends with "{text}"',
  }),
  amountBetween: 'amount {min}–{max}',
  amountFrom: 'amount ≥ {min}',
  amountTo: 'amount ≤ {max}',
  dayFrom: 'from {day}',
  dayUntil: 'until {day}',
  none: 'No conditions, so it matches nothing',
  /** Two conditions of a rule, or two and the ones before them. */
  joined: select({ all: '{first} AND {second}', any: '{first} OR {second}' }),
} as const;

export type TagRuleMessages = typeof EN;
export const TAG_RULE = /* @__PURE__ */ defineCopy('i18n:tagRules', EN);
