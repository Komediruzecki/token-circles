/** The Tags page (Tags.tsx): the tags, what is tagged with one, and its rules. */
import { defineCopy, plural, select } from '../../../shared/i18n/copy'

const EN = {
  newTag: '+ New tag',

  // The figures on top, for the period on the page.
  tags: 'Tags',
  taggedIncome: 'Tagged income',
  taggedExpenses: 'Tagged expenses',
  taggedTransactions: 'Tagged transactions',

  yourTags: 'Your tags',
  count: plural({ one: '{n} tag', other: '{n} tags' }),
  loading: 'Loading tags...',
  notLoaded: "Couldn't load your tags.",
  retry: 'Retry',
  none: 'No tags yet',
  // The two rules quoted are examples.
  noneHelp:
    'Create a tag, give it a rule (for example “account is Business” or “description contains AWS”), then apply it to every transaction you already have.',

  // A tag's card.
  rules: plural({ one: '{n} rule', other: '{n} rules' }),
  noneInPeriod: 'none this period',
  in: 'In',
  out: 'Out',
  net: 'Net',
  // Short for "transactions": it stands over a count, beside In, Out and Net.
  transactions: 'Txs',
  addRule: 'Add rule',
  view: 'View',
  deleteQuestion: plural({
    one: 'Delete tag "{tag}"? It will be removed from {n} transaction(s); the transactions themselves are kept.',
    other:
      'Delete tag "{tag}"? It will be removed from {n} transaction(s); the transactions themselves are kept.',
  }),
  deleted: 'Tag "{tag}" deleted',
  notDeleted: "Couldn't delete the tag. Try again.",
  gone: 'That tag was already deleted.',

  // The tag that is open.
  detailNotLoaded: "Couldn't load the details for {tag}.",
  monthlyFlow: 'Monthly flow',
  nothingTagged: 'Nothing tagged in this period yet',
  nothingTaggedHelp: 'Add a rule below and apply it to your existing transactions.',
  // What a chart shows, for a screen reader: both ways, or the only one the tag has.
  bothByMonth: 'Income and expenses tagged {tag}, by month',
  oneByMonth: select({
    income: 'Income tagged {tag}, by month',
    expense: 'Expenses tagged {tag}, by month',
    transfer: 'Transfers tagged {tag}, by month',
  }),
  flow: select({ income: 'Income', expense: 'Expenses', transfer: 'Transfers' }),
  byCategory: 'By category',
  noCategories: 'No tagged transactions in this period.',
  // Beside a category's name.
  kind: select({
    income: 'income',
    expense: 'expense',
    transfer: 'transfer',
    deduction: 'deduction',
  }),

  // Its rules.
  rulesTitle: 'Rules',
  rulesInfo:
    'A rule is a saved filter. Apply it to tag every matching transaction you already have, and leave auto-apply on to tag matching ones you add later. A transaction gets the tag if it matches any of its rules, so a condition that must always hold goes in every rule.',
  rulesFor: 'Rules for {tag}',
  rulesNotLoaded: "Couldn't load the rules.",
  noRules: 'No rules yet for this tag.',
  untitled: 'Untitled rule',
  // A small mark on a rule that also tags what is added later.
  auto: 'auto',
  deleteRuleQuestion: 'Delete this rule? Transactions it already tagged keep the tag.',
  ruleDeleted: 'Rule deleted',
  ruleNotDeleted: "Couldn't delete the rule. Try again.",
  plusAddRule: '+ Add rule',
  applyAll: 'Apply all rules to existing transactions',
  applying: 'Applying…',
  applied: plural({
    one: 'Tagged {n} transaction ({matched} matched)',
    other: 'Tagged {n} transactions ({matched} matched)',
  }),
  nothingNew: plural({
    one: 'No new transactions to tag ({n} already matched)',
    other: 'No new transactions to tag ({n} already matched)',
  }),
  appliedToNewest: plural({ other: 'Only the most recent {n} transactions were scanned' }),
  notApplied: "Couldn't apply the rules. Try again.",

  // Writing a rule.
  nameThis: 'Name this rule',
  ruleName: 'Rule name',
  ruleNameExample: 'e.g. Business card spend',
  match: 'Match',
  matches: select({ all: 'All conditions (AND)', any: 'Any condition (OR)' }),
  autoApply: 'Auto-apply to new transactions',
  onText: 'Match on text',
  description: 'Description',
  counterparty: 'Counterparty (beneficiary or payor)',
  // Between the field's name and what is typed: "Description [contains] [any text]".
  how: select({
    contains: 'contains',
    equals: 'is exactly',
    starts_with: 'starts with',
    ends_with: 'ends with',
  }),
  anyText: 'any text',
  anyName: 'any name',
  more: 'Notes, payment method, amount and date',
  notes: 'Notes contain',
  payment: 'Payment method contains',
  paymentExample: 'e.g. card, SEPA',
  amount: 'Amount between',
  min: 'min',
  max: 'max',
  date: 'Date between',
  narrow: 'Narrow by type, category or account',
  types: 'Transaction types',
  type: select({
    income: 'Income',
    expense: 'Expense',
    transfer: 'Transfer',
    deduction: 'Deduction',
  }),
  categories: 'Categories',
  accounts: 'Accounts',
  preview: 'Preview matches',
  previewing: 'Checking…',
  notPreviewed: "Couldn't preview the rule. Try again.",
  apply: 'Apply to existing transactions',
  save: 'Save rule',
  update: 'Update rule',
  conditionToSave: 'Add at least one condition before saving',
  conditionToApply: 'Add at least one condition first',
  created: 'Rule created',
  updated: 'Rule updated',
  notSaved: "Couldn't save the rule. Try again.",

  // What a rule would tag: the two halves of one sentence, each with its number.
  found: '{matching}, {fresh}',
  matching: plural({ one: '{n} matching transaction', other: '{n} matching transactions' }),
  fresh: plural({ one: '{n} would be newly tagged', other: '{n} would be newly tagged' }),
  previewedNewest: plural({ other: 'Only the most recent {n} transactions were scanned.' }),
  eachAlone: 'Every condition must match (AND). On its own, each matched:',
  // Beside a condition that no transaction meets.
  blocks: '{n} ← blocks the rule',
} as const

export type TagsMessages = typeof EN
export const TAGS = /* @__PURE__ */ defineCopy('i18n:tags', EN)
