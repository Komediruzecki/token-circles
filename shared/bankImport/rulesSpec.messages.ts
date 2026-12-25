/**
 * Why a set of bank import rules is refused, and what an import of rules warns of, in both runtimes
 * (rulesSpec.ts). The names in English of a body or a file (categoryRules, handling, role) are what a
 * person or a tool writes there, so they stay as they are in every language.
 */
import { defineCopy, plural } from '../i18n/copy';

const EN = {
  body: 'Send the bank import rules as a JSON object.',
  version: 'Only rules version 1 is supported.',
  mode: 'Choose mode "extend" or "replace".',
  baseGroup: 'Choose a supported base group: {groups}.',
  // MAX_NOTES_LEN.
  notes: 'Keep notes to 1000 characters or fewer.',
  // What one looks like, as it is written: `{ category, keywords }`.
  categoryRules: 'Send categoryRules as a list of {rule} rules.',
  // MAX_CATEGORY_RULES.
  tooManyRules: 'Keep categoryRules to 500 rules or fewer.',
  // MAX_CATEGORY_NAME_LEN.
  category: 'Give each rule a category name (1 to 120 characters).',
  formerly: 'Send formerly as a list of previous category names.',
  // MAX_KEYWORDS_PER_RULE and MAX_KEYWORD_LEN.
  keywords: 'Give each rule 1 to 300 non-empty keywords.',
  keyword: 'Keep each keyword between 1 and 200 characters.',
  transferRules: 'Send transferRules as an object with ownAccounts, keywords, and counterparts.',
  // MAX_OWN_ACCOUNTS, MAX_TRANSFER_KEYWORDS and MAX_COUNTERPARTS.
  ownAccounts: 'Send up to 100 non-empty account names in transferRules.ownAccounts.',
  transferKeywords: 'Send up to 200 non-empty keywords in transferRules.keywords.',
  counterparts: 'Send up to 300 signature-to-account mappings in transferRules.counterparts.',
  strategy: 'Choose strategy "merge" or "replace".',
  csvEmpty: 'Provide at least one category,keyword row in the CSV.',
  csvRow:
    'Each CSV row needs a category and a keyword (category,keyword), or a category and a role (category,,role).',
  csvRole:
    'Set the role column to "account", "income", "expense", "excluded" or "loan", or leave it empty.',
  // MAX_NAME_ROLES.
  nameRoles:
    'Send nameRoles as an object of up to 500 names, each set to "account", "income", "expense", "excluded" or "loan".',
  nameRole: 'Set each name in nameRoles to "account", "income", "expense", "excluded" or "loan".',
  // MAX_ACCOUNT_TYPES.
  accountTypes:
    'Send accountTypes as an object of up to 100 account names, each set to an account type.',
  accountType: 'Set each account in accountTypes to one of: {types}.',
  handling: 'Send handling as an object with any of: {settings}.',
  // A setting of the handling that takes one of two words.
  handlingChoice: 'Choose "{first}" or "{second}" for handling.{setting}.',
  // MAX_LINK_WINDOW_DAYS.
  windowDays: 'Set handling.{setting} to a whole number of days from 0 to 14.',
  autoLinkFrom:
    'Set handling.autoLinkFrom to a day as YYYY-MM-DD, or to an empty value so every pair may link on its own.',
  // MAX_SUB_ACCOUNT_PHRASES and MAX_SUB_ACCOUNT_PHRASE_LEN.
  subAccountPhrases: 'Send subAccountPhrases as a list of up to 100 phrases.',
  subAccountPhrase:
    'Write each phrase as the start of the bank\'s own wording, such as "To pocket", in 120 characters or fewer: some words of it, with <CCY> for a currency code and <name> for a sub-account\'s name (twice at most).',

  // What an import of rules warns of.
  shortKeyword: plural({
    other: 'Short keyword "{keyword}" ({n} chars) may match inside unrelated descriptions.',
  }),
  inSeveral:
    'Keyword "{keyword}" appears in multiple categories ({categories}); earlier rule wins.',
  removesCounterparts: plural({
    one: 'Replacing stored rules will remove {n} existing transfer counterpart mapping.',
    other: 'Replacing stored rules will remove {n} existing transfer counterpart mappings.',
  }),
  removesKeywords: plural({
    one: 'Replacing stored rules will remove {n} existing transfer keyword.',
    other: 'Replacing stored rules will remove {n} existing transfer keywords.',
  }),
} as const;

export type BankImportRulesMessages = typeof EN;
export const BANK_IMPORT_RULES_MESSAGES = /* @__PURE__ */ defineCopy('i18n:bank-rules-spec', EN);
