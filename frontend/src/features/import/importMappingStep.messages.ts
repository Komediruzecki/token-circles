/** Map columns: which column is what, and what each category is (ImportMappingStep.tsx). */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  title: 'Map columns',
  // {source} is a file, a sheet of it, or how many statements were read.
  from: 'From {source}',
  sheetOf: '{file}, sheet {sheet}',
  // Why the step opened before the import of a sheet imported before.
  check: select({
    deleted: 'Rows from this sheet were deleted. Check these choices before you import it again.',
    removed:
      'This sheet was removed from your saved sheets. Check these choices before you import it again.',
  }),
  remembered: 'Filled in from your last import of this sheet.',
  sheet: 'Sheet',
  sheets: plural({ other: 'This workbook has {n} sheets.' }),
  starred: 'Starred fields are required.',
  selectColumn: '-- Select column --',

  types: 'Category types',
  trackingStart: 'Tracking start date',
  trackingStartAbout: 'About the tracking start date',
  trackingStartInfo:
    'The day your accounts were opened, or when tracking began. It fills the start date of every account below. An account with none starts the day before its first row in this import.',
  noTypes:
    "Map a Category or Means of Payment column to choose, for each of its values, whether it's an expense, income, an account, excluded from totals, or money lent or borrowed.",
  category: 'Category',
  type: 'Type',
  accountSetup: 'Account setup',
  typeOf: select({
    expense: 'Expense',
    income: 'Income',
    account: 'Account',
    excluded: 'Excluded from totals',
    loan: 'Money lent or borrowed',
  }),
  accountType: 'Account type',
  startDate: 'Start date',
  // {currency} is a code, EUR.
  startingBalance: 'Starting balance ({currency})',
  notAnAccount: 'Not an account',

  // {mapped} is how many of the 12 columns have one.
  totals: plural({
    one: '{n} row · {mapped} of 12 columns mapped',
    other: '{n} rows · {mapped} of 12 columns mapped',
  }),
  toPreview: 'Continue to preview',
} as const

export type ImportMappingMessages = typeof EN
export const IMPORT_MAPPING = /* @__PURE__ */ defineCopy('i18n:import-mapping', EN)
