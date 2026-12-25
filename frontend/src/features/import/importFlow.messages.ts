/**
 * What an import says while a file, a sheet or a statement is read, sent and summed up
 * (importFlow.ts). Its result in a line is in importResult.messages.ts, and what it says of the rows
 * themselves in shared/importPlan.messages.ts.
 */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  // Rows and sheets that could not be read.
  sheetUnread:
    "Couldn't read that sheet. Check it is shared so anyone with the link can view it, and try again.",
  fileUnread: "Couldn't read that file. Try again, or upload it as a CSV file.",
  pasteShort: 'Need at least a header row and one data row',
  pasteUnread: 'Failed to parse pasted data',

  // Bank statements. {files} is a list of names.
  filesUnread: plural({
    one: 'Could not read {files}. Try dropping the file again.',
    other: 'Could not read {files}. Try dropping the files again.',
  }),
  dropUnread: 'Could not read the dropped files',
  noneRecognized: 'None of the files were recognized as a supported bank statement',
  chooseAccounts: 'Choose a target account for every recognized file',
  categoriesUnread:
    "Couldn't read your categories, which the rules need to file each row. Try again.",
  noTransactions: 'No transactions were found in the selected files',
  statementsFailed: 'Failed to process bank files',
  recalculated: 'Preview recalculated from your rules.',
  recalculatedEmpty: 'No transactions after recalculation. Check your rules.',
  recalculateFailed: 'Failed to recalculate the preview',

  // Cells of the preview.
  noCategory: 'No category',
  noDescription: 'No description',
  noAccount: 'No account',
  joins: 'Joins {payment}, {day}',

  // What an import that ran could not say, or did beside its rows.
  summaryLost:
    "Imported, but Token Circles didn't send the summary back, so this import isn't in History to undo. Your transactions list shows what came in.",
  importFailed: 'Import failed',
  importFailedAsk: 'The import failed. Try again.',
  budgetsSet: plural({
    one: 'Set budgets for {n} month from spending',
    other: 'Set budgets for {n} months from spending',
  }),
  unnamedLoans: plural({
    one: '{n} loan row has no name yet. Name it in Who owes whom.',
    other: '{n} loan rows have no name yet. Name them in Who owes whom.',
  }),
  // Heads a message about the work of a profile that is no longer open and has no name any more.
  anotherProfile: 'Another profile',

  // One move that came in twice. {accounts} is a list of names.
  linked: plural({
    one: '{n} move between your accounts came in twice, once from each account ({accounts}). The two rows were linked into one transfer, so it counts once.',
    other:
      '{n} moves between your accounts came in twice, once from each account ({accounts}). Each pair was linked into one transfer, so each move counts once.',
  }),
  recordedTwice: plural({
    one: '{n} move between your accounts looks like it came in twice, once from each account ({accounts}). If so, it counts twice in your balances. To fix it, delete this import under Recent imports, import again and choose Link each pair into one transfer in the preview, or list the move once in the sheet.',
    other:
      '{n} moves between your accounts look like they came in twice, once from each account ({accounts}). If so, they count twice in your balances. To fix it, delete this import under Recent imports, import again and choose Link each pair into one transfer in the preview, or list each move once in the sheet.',
  }),
  toCheck: plural({
    one: '{n} pair of rows may be one move recorded twice, but not surely enough to link on its own. Both rows came in as they are, and the pair waits in the transfers to check.',
    other:
      '{n} pairs of rows may each be one move recorded twice, but not surely enough to link on their own. The rows came in as they are, and the pairs wait in the transfers to check.',
  }),
  // The same, after a sentence about moves.
  moreToCheck: plural({
    one: '{n} more pair of rows may be one move recorded twice, but not surely enough to link on its own. Both rows came in as they are, and the pair waits in the transfers to check.',
    other:
      '{n} more pairs of rows may each be one move recorded twice, but not surely enough to link on their own. The rows came in as they are, and the pairs wait in the transfers to check.',
  }),

  // The change a finding offers.
  actionRefused:
    'Nothing was changed: the Import page only turns on Exclude from totals & charts for a category.',
  categoryUnchanged: 'The category was not changed. Try again.',

  // The bank rules, kept on this device and in the account.
  rulesKeptHere: 'Rules were saved locally, but syncing failed. Try again.',
  rulesUnchecked: 'Rules could not be validated.',
  rulesDiffer: 'Other rules are stored for this profile. Choose above which to keep.',
  rulesResetHere: 'Rules reset locally, but syncing the reset failed.',
  rulesNotExported: 'Could not export bank rules. Try again.',
  rulesNotJson: 'Could not parse JSON. Check the file syntax and try again.',
  rulesNotSentBack:
    "The rules were imported, but Token Circles didn't send them back. They're read again below.",
  rulesNotImported: 'Could not import those rules. Check the format and try again.',
  rulesNotImportedNow: 'Could not import rules right now.',
} as const

export type ImportFlowMessages = typeof EN
export const IMPORT_FLOW = /* @__PURE__ */ defineCopy('i18n:import-flow', EN)
