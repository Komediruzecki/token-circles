/**
 * What an import says of its rows (importPlan.ts), in both runtimes: before it, as the Import page and a
 * preview show it, and after it. The keys that end in Done are said after it, those with Many of several
 * names, and those with Named of rows that can be named.
 */
import { defineCopy, plural } from './i18n/copy';

const EN = {
  // The first names of a list, and how many follow.
  more: plural({ other: '{names} and {n} more' }),

  // Expense rows whose category holds income.
  expenseInIncome: plural({
    one: '{n} Expense row files under {names}, an income category. To give it an expense category instead, set {names} to Expense in the mapping step.',
    other:
      '{n} Expense rows file under {names}, an income category. To give them an expense category instead, set {names} to Expense in the mapping step.',
  }),
  expenseInIncomeDone: plural({
    one: '{n} Expense row was filed under {names}, an income category. To give it an expense category instead, delete this import under Recent imports and import again with {names} set to Expense in the mapping step.',
    other:
      '{n} Expense rows were filed under {names}, an income category. To give them an expense category instead, delete this import under Recent imports and import again with {names} set to Expense in the mapping step.',
  }),
  expenseInIncomeMany: plural({
    one: '{n} Expense row files under {names}, which are income categories. To give it expense categories instead, set {names} to Expense in the mapping step.',
    other:
      '{n} Expense rows file under {names}, which are income categories. To give them expense categories instead, set {names} to Expense in the mapping step.',
  }),
  expenseInIncomeManyDone: plural({
    one: '{n} Expense row was filed under {names}, which are income categories. To give it expense categories instead, delete this import under Recent imports and import again with {names} set to Expense in the mapping step.',
    other:
      '{n} Expense rows were filed under {names}, which are income categories. To give them expense categories instead, delete this import under Recent imports and import again with {names} set to Expense in the mapping step.',
  }),

  // Rows with an account where a category stands, and the other way round.
  expenseIntoAccount: plural({
    one: '{n} Expense row has an account as its Category ({names}), so it imports as a transfer from the Means of Payment into that account.',
    other:
      '{n} Expense rows have an account as their Category ({names}), so they import as transfers from the Means of Payment into that account.',
  }),
  expenseIntoAccountDone: plural({
    one: '{n} Expense row has an account as its Category ({names}), so it was imported as a transfer from the Means of Payment into that account.',
    other:
      '{n} Expense rows have an account as their Category ({names}), so they were imported as transfers from the Means of Payment into that account.',
  }),
  incomeFromAccount: plural({
    one: '{n} Income row has an account as its Category ({names}), so it imports as a transfer from that account into the Means of Payment.',
    other:
      '{n} Income rows have an account as their Category ({names}), so they import as transfers from that account into the Means of Payment.',
  }),
  incomeFromAccountDone: plural({
    one: '{n} Income row has an account as its Category ({names}), so it was imported as a transfer from that account into the Means of Payment.',
    other:
      '{n} Income rows have an account as their Category ({names}), so they were imported as transfers from that account into the Means of Payment.',
  }),
  transferToCategory: plural({
    one: '{n} Transfer row goes to {names}, which is a category, not an account, so it imports as an expense in that category.',
    other:
      '{n} Transfer rows go to {names}, which is a category, not an account, so they import as expenses in that category.',
  }),
  transferToCategoryDone: plural({
    one: '{n} Transfer row goes to {names}, which is a category, not an account, so it was imported as an expense in that category.',
    other:
      '{n} Transfer rows go to {names}, which is a category, not an account, so they were imported as expenses in that category.',
  }),
  transferToCategoryMany: plural({
    one: '{n} Transfer row goes to {names}, which are categories, not accounts, so it imports as an expense in that category.',
    other:
      '{n} Transfer rows go to {names}, which are categories, not accounts, so they import as expenses in that category.',
  }),
  transferToCategoryManyDone: plural({
    one: '{n} Transfer row goes to {names}, which are categories, not accounts, so it was imported as an expense in that category.',
    other:
      '{n} Transfer rows go to {names}, which are categories, not accounts, so they were imported as expenses in that category.',
  }),
  transferFromCategory: plural({
    one: '{n} Transfer row comes from {names}, which is a category, not an account, so it imports as income in that category.',
    other:
      '{n} Transfer rows come from {names}, which is a category, not an account, so they import as income in that category.',
  }),
  transferFromCategoryDone: plural({
    one: '{n} Transfer row comes from {names}, which is a category, not an account, so it was imported as income in that category.',
    other:
      '{n} Transfer rows come from {names}, which is a category, not an account, so they were imported as income in that category.',
  }),
  transferFromCategoryMany: plural({
    one: '{n} Transfer row comes from {names}, which are categories, not accounts, so it imports as income in that category.',
    other:
      '{n} Transfer rows come from {names}, which are categories, not accounts, so they import as income in that category.',
  }),
  transferFromCategoryManyDone: plural({
    one: '{n} Transfer row comes from {names}, which are categories, not accounts, so it was imported as income in that category.',
    other:
      '{n} Transfer rows come from {names}, which are categories, not accounts, so they were imported as income in that category.',
  }),
  refundSwapped: plural({
    one: '{n} Income row has a category in Means of Payment ({names}) and an account in Category, so it imports as income into that account, in that category.',
    other:
      '{n} Income rows have a category in Means of Payment ({names}) and an account in Category, so they import as income into that account, in that category.',
  }),
  refundSwappedDone: plural({
    one: '{n} Income row has a category in Means of Payment ({names}) and an account in Category, so it was imported as income into that account, in that category.',
    other:
      '{n} Income rows have a category in Means of Payment ({names}) and an account in Category, so they were imported as income into that account, in that category.',
  }),
  swappedColumns: plural({
    one: '{n} Expense row has a category in Means of Payment ({names}) and an account in Category, so it imports as an expense from that account, in that category.',
    other:
      '{n} Expense rows have a category in Means of Payment ({names}) and an account in Category, so they import as expenses from that account, in that category.',
  }),
  swappedColumnsDone: plural({
    one: '{n} Expense row has a category in Means of Payment ({names}) and an account in Category, so it was imported as an expense from that account, in that category.',
    other:
      '{n} Expense rows have a category in Means of Payment ({names}) and an account in Category, so they were imported as expenses from that account, in that category.',
  }),

  // Rows that are here already.
  readDifferently: plural({
    one: '{n} row is here already under another type or account than this import reads, and stays as it is. To change it, edit it in Transactions.',
    other:
      '{n} rows are here already under another type or account than this import reads, and stay as they are. To change them, edit them in Transactions.',
  }),
  deletedBefore: plural({
    one: '{n} row was imported before and then deleted, so it stays out. To bring it back, choose Import again under {list} on the Import page (restore_deleted_sources on the MCP server), or delete the import it came from under Recent imports, then import again.',
    other:
      '{n} rows were imported before and then deleted, so they stay out. To bring them back, choose Import again under {list} on the Import page (restore_deleted_sources on the MCP server), or delete the import they came from under Recent imports, then import again.',
  }),
  lookAlike: plural({
    one: '{n} row looks like a transaction you already have: same account and amount, at most {days} apart. Untick it if it is the same payment, or it counts twice.',
    other:
      '{n} rows look like transactions you already have: same account and amount, at most {days} apart. Untick the ones that are the same payment, or they count twice.',
  }),
  lookAlikeDone: plural({
    one: '{n} row looks like a transaction you already had: same account and amount, at most {days} apart. If it is the same payment, delete one of the two in Transactions, or it counts twice.',
    other:
      '{n} rows look like transactions you already had: same account and amount, at most {days} apart. If they are the same payments, delete one of each pair in Transactions, or they count twice.',
  }),
  lookAlikeNamed: plural({
    one: '{n} row looks like a transaction you already have ({names}): same account and amount, at most {days} apart. Untick it if it is the same payment, or it counts twice.',
    other:
      '{n} rows look like transactions you already have ({names}): same account and amount, at most {days} apart. Untick the ones that are the same payment, or they count twice.',
  }),
  lookAlikeNamedDone: plural({
    one: '{n} row looks like a transaction you already had ({names}): same account and amount, at most {days} apart. If it is the same payment, delete one of the two in Transactions, or it counts twice.',
    other:
      '{n} rows look like transactions you already had ({names}): same account and amount, at most {days} apart. If they are the same payments, delete one of each pair in Transactions, or they count twice.',
  }),
  joined: plural({
    one: '{n} row joins a payment you added.',
    other: '{n} rows join payments you added.',
  }),
  joinedDone: plural({
    one: '{n} row joined a payment you added.',
    other: '{n} rows joined payments you added.',
  }),
  joinedNamed: plural({
    one: '{n} row joins a payment you added ({names}).',
    other: '{n} rows join payments you added ({names}).',
  }),
  joinedNamedDone: plural({
    one: '{n} row joined a payment you added ({names}).',
    other: '{n} rows joined payments you added ({names}).',
  }),
  joinLost: plural({
    one: '{n} row comes in as its own: the payment it was to join changed or is gone.',
    other: '{n} rows come in as their own: the payments they were to join changed or are gone.',
  }),
  joinLostDone: plural({
    one: '{n} row came in as its own: the payment it was to join changed or is gone.',
    other: '{n} rows came in as their own: the payments they were to join changed or are gone.',
  }),

  // Rows changed in the person's sheet since they were imported.
  edited: plural({
    one: '{n} row changed in your sheet since it was imported: its transaction takes the change.',
    other:
      '{n} rows changed in your sheet since they were imported: their transactions take the change.',
  }),
  editedDone: plural({
    one: '{n} row changed in your sheet since it was imported: its transaction took the change.',
    other:
      '{n} rows changed in your sheet since they were imported: their transactions took the change.',
  }),
  editedNamed: plural({
    one: '{n} row changed in your sheet since it was imported ({names}): its transaction takes the change.',
    other:
      '{n} rows changed in your sheet since they were imported ({names}): their transactions take the change.',
  }),
  editedNamedDone: plural({
    one: '{n} row changed in your sheet since it was imported ({names}): its transaction took the change.',
    other:
      '{n} rows changed in your sheet since they were imported ({names}): their transactions took the change.',
  }),
  editChecked: plural({
    one: '{n} row changed in your sheet on days a balance check covers, so its transaction stays as it is. To change it, edit it in Transactions.',
    other:
      '{n} rows changed in your sheet on days a balance check covers, so their transactions stay as they are. To change them, edit them in Transactions.',
  }),
  editCheckedNamed: plural({
    one: '{n} row changed in your sheet ({names}) on days a balance check covers, so its transaction stays as it is. To change it, edit it in Transactions.',
    other:
      '{n} rows changed in your sheet ({names}) on days a balance check covers, so their transactions stay as they are. To change them, edit them in Transactions.',
  }),
  editKept: plural({
    one: '{n} row changed in your sheet, and its transaction here changed too: it stays as it is.',
    other:
      '{n} rows changed in your sheet, and their transactions here changed too: they stay as they are.',
  }),
  editKeptNamed: plural({
    one: '{n} row changed in your sheet ({names}), and its transaction here changed too: it stays as it is.',
    other:
      '{n} rows changed in your sheet ({names}), and their transactions here changed too: they stay as they are.',
  }),
  editTransfer: plural({
    one: '{n} row changed in your sheet, and is one side of a transfer, which stays as it is. To change it, edit it in Transactions.',
    other:
      '{n} rows changed in your sheet, and are sides of transfers, which stay as they are. To change them, edit them in Transactions.',
  }),
  editTransferNamed: plural({
    one: '{n} row changed in your sheet ({names}), and is one side of a transfer, which stays as it is. To change it, edit it in Transactions.',
    other:
      '{n} rows changed in your sheet ({names}), and are sides of transfers, which stay as they are. To change them, edit them in Transactions.',
  }),

  // A bank's pending payments.
  pendingBooked: plural({
    one: '{n} row books a pending payment already in the app, so that transaction takes its booked date and amount instead of a second copy.',
    other:
      '{n} rows book pending payments already in the app, so those transactions take their booked date and amount instead of a second copy.',
  }),
  pendingBookedDone: plural({
    one: '{n} row booked a pending payment already in the app, so that transaction took its booked date and amount instead of a second copy.',
    other:
      '{n} rows booked pending payments already in the app, so those transactions took their booked date and amount instead of a second copy.',
  }),
  reverted: plural({
    one: '{n} row says a pending payment was reverted. Its transaction is still in the app: delete it if the money never moved.',
    other:
      '{n} rows say pending payments were reverted. Their transactions are still in the app: delete them if the money never moved.',
  }),

  // Where the money goes.
  unknownAccount: plural({
    one: '{n} row has {names} as its Means of Payment, which is not an account, so it imports with no account. To create it, set {names} to Account in the mapping step.',
    other:
      '{n} rows have {names} as their Means of Payment, which is not an account, so they import with no account. To create it, set {names} to Account in the mapping step.',
  }),
  unknownAccountDone: plural({
    one: '{n} row has {names} as its Means of Payment, which is not an account, so it was imported with no account. To create it, set {names} to Account in the mapping step.',
    other:
      '{n} rows have {names} as their Means of Payment, which is not an account, so they were imported with no account. To create it, set {names} to Account in the mapping step.',
  }),
  unknownAccountMany: plural({
    one: '{n} row has {names} as its Means of Payment, which are not accounts, so it imports with no account. To create them, set {names} to Account in the mapping step.',
    other:
      '{n} rows have {names} as their Means of Payment, which are not accounts, so they import with no account. To create them, set {names} to Account in the mapping step.',
  }),
  unknownAccountManyDone: plural({
    one: '{n} row has {names} as its Means of Payment, which are not accounts, so it was imported with no account. To create them, set {names} to Account in the mapping step.',
    other:
      '{n} rows have {names} as their Means of Payment, which are not accounts, so they were imported with no account. To create them, set {names} to Account in the mapping step.',
  }),
  subAccountMove: plural({
    one: '{n} row moves money between a bank account and its sub-account ({names}), such as a pocket or a vault, so it imports as a transfer, not as income or spending.',
    other:
      '{n} rows move money between a bank account and its sub-account ({names}), such as a pocket or a vault, so they import as transfers, not as income or spending.',
  }),
  subAccountMoveDone: plural({
    one: '{n} row moves money between a bank account and its sub-account ({names}), such as a pocket or a vault, so it was imported as a transfer, not as income or spending.',
    other:
      '{n} rows move money between a bank account and its sub-account ({names}), such as a pocket or a vault, so they were imported as transfers, not as income or spending.',
  }),
  subAccountMoveMany: plural({
    one: '{n} row moves money between a bank account and its sub-accounts ({names}), such as a pocket or a vault, so it imports as a transfer, not as income or spending.',
    other:
      '{n} rows move money between a bank account and its sub-accounts ({names}), such as a pocket or a vault, so they import as transfers, not as income or spending.',
  }),
  subAccountMoveManyDone: plural({
    one: '{n} row moves money between a bank account and its sub-accounts ({names}), such as a pocket or a vault, so it was imported as a transfer, not as income or spending.',
    other:
      '{n} rows move money between a bank account and its sub-accounts ({names}), such as a pocket or a vault, so they were imported as transfers, not as income or spending.',
  }),
  subAccountHeld: plural({
    one: "{n} row moves money to or from a sub-account of {names}, such as a pocket or a vault, that you have no account for. It imports under {category}, kept out of your totals, and waits in the transfers to check for the move that funded it. To book it as a transfer, add an account for the sub-account with the name the row uses, or map the row's wording to an account under Transfer rules.",
    other:
      "{n} rows move money to or from a sub-account of {names}, such as a pocket or a vault, that you have no account for. They import under {category}, kept out of your totals, and wait in the transfers to check for the move that funded them. To book them as transfers, add an account for the sub-account with the name the row uses, or map the row's wording to an account under Transfer rules.",
  }),
  subAccountHeldDone: plural({
    one: "{n} row moves money to or from a sub-account of {names}, such as a pocket or a vault, that you have no account for. It was imported under {category}, kept out of your totals, and waits in the transfers to check for the move that funded it. To book it as a transfer, add an account for the sub-account with the name the row uses, or map the row's wording to an account under Transfer rules.",
    other:
      "{n} rows move money to or from a sub-account of {names}, such as a pocket or a vault, that you have no account for. They were imported under {category}, kept out of your totals, and wait in the transfers to check for the move that funded them. To book them as transfers, add an account for the sub-account with the name the row uses, or map the row's wording to an account under Transfer rules.",
  }),

  // A category whose switch is off.
  excludedCounted: plural({
    one: '{n} row files under {names}, which is set to Excluded from totals here, but that category counts in your totals and charts. The import does not change it: turn on Exclude from totals & charts for {names} to keep it out.',
    other:
      '{n} rows file under {names}, which is set to Excluded from totals here, but that category counts in your totals and charts. The import does not change it: turn on Exclude from totals & charts for {names} to keep them out.',
  }),
  excludedCountedDone: plural({
    one: '{n} row was filed under {names}, which was set to Excluded from totals, but that category counts in your totals and charts. The import did not change it: turn on Exclude from totals & charts for {names} to keep it out.',
    other:
      '{n} rows were filed under {names}, which was set to Excluded from totals, but that category counts in your totals and charts. The import did not change it: turn on Exclude from totals & charts for {names} to keep them out.',
  }),
  loanNotMarked: plural({
    one: '{n} row files under {names}, which is set to Money lent or borrowed here, but that category does not hold loans yet. The import does not change it: turn on Holds money lent or borrowed for {names} to track it in Who owes whom.',
    other:
      '{n} rows file under {names}, which is set to Money lent or borrowed here, but that category does not hold loans yet. The import does not change it: turn on Holds money lent or borrowed for {names} to track them in Who owes whom.',
  }),
  loanNotMarkedDone: plural({
    one: '{n} row was filed under {names}, which was set to Money lent or borrowed, but that category does not hold loans yet. The import did not change it: turn on Holds money lent or borrowed for {names} to track it in Who owes whom.',
    other:
      '{n} rows were filed under {names}, which was set to Money lent or borrowed, but that category does not hold loans yet. The import did not change it: turn on Holds money lent or borrowed for {names} to track them in Who owes whom.',
  }),
  unnamedLoans: plural({
    one: '{n} loan row has no name yet. Name it in Who owes whom.',
    other: '{n} loan rows have no name yet. Name them in Who owes whom.',
  }),

  // A move recorded twice, once from each account. {n} counts the moves.
  moveLinked: plural({
    one: '{n} move was recorded twice, once from each account ({names}): same accounts, same amount, dates at most {days} apart. The two rows import as one transfer, and both keep their source.',
    other:
      '{n} moves were recorded twice, once from each account ({names}): same accounts, same amount, dates at most {days} apart. Each pair imports as one transfer, and every row keeps its source.',
  }),
  moveLinkedDone: plural({
    one: '{n} move was recorded twice, once from each account ({names}): same accounts, same amount, dates at most {days} apart. The two rows were linked into one transfer, and both kept their source.',
    other:
      '{n} moves were recorded twice, once from each account ({names}): same accounts, same amount, dates at most {days} apart. Each pair was linked into one transfer, and every row kept its source.',
  }),
  moveTwice: plural({
    one: '{n} move was recorded twice, once from each account ({names}): same accounts, same amount, dates at most {days} apart. Both rows import, so the move counts twice. To count it once, link the pair.',
    other:
      '{n} moves were recorded twice, once from each account ({names}): same accounts, same amount, dates at most {days} apart. Both rows of each pair import, so each of these moves counts twice. To count each once, link the pairs.',
  }),
  moveTwiceDone: plural({
    one: '{n} move was recorded twice, once from each account ({names}): same accounts, same amount, dates at most {days} apart. Both rows were imported, so the move counts twice. To fix it, delete this import under Recent imports and import again linking the pair.',
    other:
      '{n} moves were recorded twice, once from each account ({names}): same accounts, same amount, dates at most {days} apart. Both rows of each pair were imported, so each of these moves counts twice. To fix it, delete this import under Recent imports and import again linking the pairs.',
  }),
  mayBeOneMove: plural({
    one: '{n} pair of rows may be one move recorded twice, but not surely enough to link on its own. The rows import as they are, and the pair waits in the transfers to check.',
    other:
      '{n} pairs of rows may be one move recorded twice, but not surely enough to link on their own. The rows import as they are, and the pairs wait in the transfers to check.',
  }),
  mayBeOneMoveDone: plural({
    one: '{n} pair of rows may be one move recorded twice, but not surely enough to link on its own. The rows were imported as they are, and the pair waits in the transfers to check.',
    other:
      '{n} pairs of rows may be one move recorded twice, but not surely enough to link on their own. The rows were imported as they are, and the pairs wait in the transfers to check.',
  }),
  days: plural({ one: '{n} day', other: '{n} days' }),

  // A statement whose rows are in another account already.
  otherAccount: plural({
    other:
      '{n} of the {of} rows in a statement for {picked} are in {other} already, with the same dates and amounts. If it belongs to {other}, import it there instead.',
  }),
  otherAccountDone: plural({
    other:
      '{n} of the {of} rows in a statement for {picked} were in {other} already, with the same dates and amounts. If it belongs to {other}, delete this import under Recent imports and import it there.',
  }),

  // The button that turns a category's switch on.
  turnOn: 'Turn it on',

  // Why a row, or an account of the import, is left out.
  nothingReverted:
    'This row says the payment was reverted, and the app has no pending payment it reverts, so it was not imported.',
  balance: 'Use an unambiguous number such as 1234.56 or 1.234,56.',
  balanceOf: 'Invalid or ambiguous starting balance for account "{name}"',
  balances: 'One or more account starting balances are invalid or ambiguous.',
  notWaiting: 'These rows no longer wait.',
  sameSides:
    'both sides resolve to "{account}" (source comes from Means of Payment, destination from Category)',
  noSource: 'no account named "{name}" (Means of Payment, the source)',
  emptySource: 'the Means of Payment cell is empty, so there is no source account',
  noDestination: 'no account named "{name}" (Category, the destination)',
  emptyDestination: 'the Category cell is empty, so there is no destination account',
  because: '{wrong}: {why}',
} as const;

export type ImportPlanMessages = typeof EN;
export const IMPORT_PLAN = /* @__PURE__ */ defineCopy('i18n:import-plan', EN);
