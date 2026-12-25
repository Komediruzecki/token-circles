/** What each delete does to the record of where its rows came from (deleteDisclosure.ts says how). */
import { defineCopy, plural, select } from '../../../shared/i18n/copy'

const EN = {
  // Deleting transactions: ones typed in the app, imported ones, and some of each.
  // It says no number, so it is no plural: Croatian has one form for 1, 21 and 31.
  typed: select({
    one: 'It was typed in the app, so nothing about it is kept.',
    more: 'They were typed in the app, so nothing about them is kept.',
  }),
  imported: plural({
    one: 'The next import skips this row. To let it import again, use Import again under {list}, on the Import page.',
    other:
      'The next import skips these {n} rows. To let them import again, use Import again under {list}, on the Import page.',
  }),
  someImported: plural({
    one: 'The next import skips the imported one. To let it import again, use Import again under {list}, on the Import page.',
    other:
      'The next import skips the {n} imported ones. To let them import again, use Import again under {list}, on the Import page.',
  }),
  allTransactions:
    "This permanently removes every transaction. The next import brings imported rows back, but not your edits to them. Your balance checks stay, and the rows they counted come back without waiting at them. A Google Sheet's next import opens Map columns first, so you can check its choices.",
  undoImport: 'Importing the file again brings them back, rows you deleted from it included.',
  account:
    'Only an account with no transactions can be deleted, so move or delete its transactions first. Imported rows you deleted from it stay skipped on the next import; Import again on the Import page lets them back in.',
  clearProfile:
    "This permanently deletes every transaction, budget, category, account and saved sheet in this profile, with the records of deleted imported rows and every transfer decision, so the next import brings every row in again. The profile keeps its settings, its import rules and the import choices it remembers for each sheet. Each sheet's next import opens Map columns first, so you can check them. This cannot be undone.",
  profile:
    'This permanently deletes the profile with all of its transactions, accounts, saved sheets, import rules, remembered import choices and settings, the records of deleted imported rows and every transfer decision. This cannot be undone.',
  everything:
    'This permanently erases everything across all profiles, the records of deleted imported rows and every transfer decision included. There is no recovery.',
} as const

export type DeleteLinesMessages = typeof EN
export const DELETE_LINES = /* @__PURE__ */ defineCopy('i18n:delete-lines', EN)
