/** What a bank import rule half filled in is marked with, at the part that is missing (rulesCheck.ts). */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  category: 'Name the category these keywords file into, or remove the rule.',
  keywords: 'Add a keyword to match, like "konzum", or remove the rule.',
  account: 'Choose the account this signature stands for, or remove it.',
  signature: "Add the text that marks this account, like a card's last 4 digits, or remove it.",
} as const

export type BankRuleMessages = typeof EN
export const BANK_RULE_MESSAGES = /* @__PURE__ */ defineCopy('i18n:bank-rule-check', EN)
