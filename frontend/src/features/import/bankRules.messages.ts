/** The editor of the bank import rules (BankRulesEditor.tsx), on Import and in setup. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  show: 'Edit categorization & transfer rules',
  hide: 'Hide categorization & transfer rules',

  // What is stored, in one line: the group, the mode, and `custom` or `builtIn`.
  group: select({ croatian: 'Croatian', worldwide: 'Worldwide' }),
  mode: select({ extend: 'Extend built-in', replace: 'Custom full set' }),
  // {keywords} is `activeKeywords`.
  custom: plural({
    one: '{n} custom rule ({keywords})',
    other: '{n} custom rules ({keywords})',
  }),
  activeKeywords: plural({ one: '{n} active keyword', other: '{n} active keywords' }),
  builtIn: plural({ one: '{n} built-in keyword', other: '{n} built-in keywords' }),

  // This browser has other rules than the ones stored: in the account, or with local storage in the profile.
  differAccount: plural({
    one: 'This browser has custom rules ({n} rule) that differ from your synced account rules. Merge them or switch to the account copy?',
    other:
      'This browser has custom rules ({n} rules) that differ from your synced account rules. Merge them or switch to the account copy?',
  }),
  differProfile: plural({
    one: 'This browser has cached rules ({n} rule) that differ from the stored profile rules. Merge them or use the stored copy?',
    other:
      'This browser has cached rules ({n} rules) that differ from the stored profile rules. Merge them or use the stored copy?',
  }),
  merge: 'Merge local rules',
  merged: 'Local rules merged.',
  useAccount: 'Use account rules',
  useProfile: 'Use stored rules',
  accountLoaded: 'Loaded account rules.',
  profileLoaded: 'Loaded stored rules.',

  // Rules from before they were stored with the rest.
  olderAccount:
    'Local browser rules found for this profile. Sync them to your account so they follow every device and API import.',
  olderProfile:
    'Older browser-cached rules found for this profile. Save them to profile storage so export and import include them.',
  syncToAccount: 'Sync to account',
  saveToProfile: 'Save to profile',
  syncedToAccount: 'Local rules synced to account.',
  savedToProfile: 'Local rules saved to profile.',

  // A file of rules, out and in.
  keptAccount: 'Rules sync per profile and apply to browser, API, and MCP statement imports.',
  keptProfile:
    'Rules are stored per profile in this browser and can be exported or imported as JSON or CSV.',
  importFile: 'Import JSON / CSV',
  exportJson: 'Export JSON',
  exportCsv: 'Export CSV',
  guide: 'How rules export & import work',
  // {title}, {extend}, {replace}, {columns} and {merge} are the texts after each, set apart.
  guideModes:
    '{title} By default ({extend}), only your added keywords and category overrides are saved on top of the selected built-in group, so future merchant updates keep arriving automatically. Removing built-in keywords switches to a standalone custom full set ({replace}).',
  guideModesTitle: 'Extend vs. Replace:',
  guideExtend: 'Extend built-in',
  guideReplace: 'Replace',
  guideFiles:
    '{title} Export JSON backs up the full profile rule set (mode, base group, category rules, transfer counterparts, and how a sheet import reads names, account types and rows). Export CSV creates a two-column {columns} sheet for quick spreadsheet editing.',
  guideFilesTitle: 'JSON vs. CSV:',
  guidePreview:
    '{title} Uploading a file always previews changes before saving. {merge} adds new keywords and moves reassigned ones without removing your other rules; {replace} replaces the entire saved set.',
  guidePreviewTitle: 'Import preview:',

  // What a file would change, before it is applied.
  previewOf: 'Preview import: {file}',
  strategy: 'Strategy',
  strategyMerge: 'Merge with existing',
  strategyReplace: 'Replace stored rules',
  addsKeywords: plural({ one: '+{n} keyword', other: '+{n} keywords' }),
  addsCategories: 'New categories: {names}',
  updates: 'Updated: {names}',
  addsCounterparts: plural({ one: '+{n} counterpart', other: '+{n} counterparts' }),
  namesTyped: plural({ one: 'Types for {n} name', other: 'Types for {n} names' }),
  accountsTyped: plural({
    one: 'Account types for {n} account',
    other: 'Account types for {n} accounts',
  }),
  handling: 'Handling: {settings}',
  phrases: plural({ other: 'Sub-account phrases: {n}' }),
  apply: 'Apply import',
  applied: 'Rules imported and synced.',

  // The base rules.
  mapping: 'Mapping',
  mappingInfo:
    'Choose the base rules: Croatian merchants, or a general Worldwide (English) set. Switching replaces the editable rules below with that set; refine them afterward.',
  mappingChoice: select({ croatian: 'Croatian', worldwide: 'Worldwide (English)' }),
  switchAsk:
    "Switching the mapping replaces your edited category rules with the selected group's defaults. Your edits will be lost. Continue?",

  // The rules that file a row by its text.
  rules: 'Category keyword rules',
  rulesInfo:
    'A transaction gets the category whose longest matching keyword appears in its description (most specific wins). Pick an existing category or type a new one; comma-separate keywords, and put one in [brackets] to match only the whole word.',
  category: 'Category',
  categoryHint: 'Category (pick or type)',
  keywords: 'Keywords',
  keywordsHint: 'keyword1, keyword2, ...',
  remove: 'Remove',
  addRule: 'Add category rule',

  // The rules that tell a transfer.
  transfers: 'Transfer rules',
  transfersInfo:
    "A movement is treated as a transfer when its text contains one of these keywords or one of your account names. Map a counterpart signature (a keyword or a card's last 4 digits) to the account it represents so both sides are linked.",
  transferKeywords: 'Transfer keywords',
  transferKeywordsHint: 'Transfer keywords: top-up, transfer, ibkr, ...',
  signature: 'Signature',
  signatureHint: 'Signature (e.g. 1111)',
  account: 'Account',
  accountHint: 'Account…',
  addCounterpart: 'Add counterpart',

  // Saving them.
  recalculate: 'Recalculate preview',
  save: 'Save rules',
  saved: 'Rules saved.',
  notSaved: "Couldn't save the rules. Try again.",
  reset: 'Reset to defaults',
  wasReset: 'Rules reset to defaults.',
} as const

export type BankRulesMessages = typeof EN
export const BANK_RULES = /* @__PURE__ */ defineCopy('i18n:bank-rules', EN)
