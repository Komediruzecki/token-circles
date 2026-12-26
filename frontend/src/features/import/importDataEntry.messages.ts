/** The first step of an import: its four ways in, and what each asks for (ImportDataEntry.tsx). */
import { defineCopy, select } from '../../../../shared/i18n/copy'

const EN = {
  methods: 'Import methods',
  method: select({
    'google-sheets': 'Google Sheets',
    'bank-imports': 'Bank imports',
    'file-upload': 'File upload',
    'paste-csv': 'Paste CSV',
  }),
  toMapping: 'Continue to mapping',
  template: 'Download sample template',

  // A Google Sheet, by its link.
  sheetLink: 'Google Sheets link',
  pasteLink: 'Paste Google Sheets URL',
  fetch: 'Fetch',
  fetching: 'Fetching…',
  linkAbout: 'About the sheet link',
  linkInfo:
    'Share the sheet so anyone with the link can view it. It reads the tab your link opens on: for another tab, open that tab and copy its link.',

  // The columns a sheet can have. Their names are Map columns' own (shared/importMapping.messages.ts).
  // {sample} and {words} are cells as a sheet has them.
  expected: 'Expected columns',
  column: 'Column',
  required: 'Required',
  sample: 'Sample (default when missing)',
  yes: 'Yes',
  no: 'No',
  dateSample: '{sample} (a blank cell imports as today, and the row is flagged)',
  descriptionSample: 'Grocery Store Purchase (empty)',
  typeSample: "{words} (from the amount's sign)",
  categorySample: "Groceries (uncategorized; a transfer's destination account)",
  currencySample: '{sample} (your base currency from Settings)',
  meansOfPaymentSample: 'Main Card (the account the money left)',
  amountLocalSample: '{sample} (same as Amount)',
  beneficiarySample: 'Supermarket Inc.',
  payorSample: 'John Doe',
  notesSample: 'Weekly shopping',

  // A file.
  file: 'File to import',
  readingFile: 'Reading your file…',
  dropFile: 'Drop to upload',
  chooseFile: 'Click or drag and drop your file here',

  // Rows pasted in. {example} is a header row and two rows under it.
  separatedBy: 'Columns separated by',
  autoDetect: 'Auto-detect',
  comma: 'Comma (,)',
  tab: 'Tab',
  parse: 'Parse pasted data',
  parsing: 'Reading…',
  pastedRows: 'Pasted rows',
  pasteHere: 'Paste CSV or TSV data here (include header row)\nExample:\n{example}',

  // Bank statements. {accounts} is a list of names.
  readingStatements: 'Reading statements…',
  dropStatements: 'Drop to add your statements',
  chooseStatements: 'Click or drag bank statements here',
  noAccounts:
    'You have no accounts yet. Pick "New account…" in a statement\'s account dropdown to create one right here.',
  unknownBank: 'Unknown',
  accountsFromFile: 'Accounts from the file: {accounts}',
  chooseAccount: 'Choose an account for this statement',
  remove: 'Remove',
  process: 'Process & continue',
} as const

export type ImportEntryMessages = typeof EN
export const IMPORT_ENTRY = /* @__PURE__ */ defineCopy('i18n:import-entry', EN)
