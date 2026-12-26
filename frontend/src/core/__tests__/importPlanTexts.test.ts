/**
 * What an import says of its rows (importPlan.ts, importRowChecks.ts): each finding before the import and
 * after it, for one row and for two, with one name, with several and with none. Which rows bring which
 * finding is held by importPlan.test.ts. Both runtimes say it from here.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { unreadableDateWarning } from '../../../../shared/importDate'
import {
  excludeCategoryAction,
  importIssueMessage,
  markLoanCategoryAction,
} from '../../../../shared/importPlan'
import {
  checkImportRowNumbers,
  markedAccountUsedAsCategoryNote,
  missingDateWarning,
  startingBalanceKeptNote,
  unreadableNumbersReason,
} from '../../../../shared/importRowChecks'
import { transactionInvariantError } from '../../../../shared/transactionInvariant'
import { unmovedTexts } from '../../__tests__/unmovedTexts'
import { openLanguage } from '../language'
import type { ImportIssueKind } from '../../../../shared/importPlan'

const NAMES = { none: [], one: ['Rent'], many: ['Rent', 'Food', 'Fun', 'Car', 'Pets'] }
type Names = keyof typeof NAMES

/** Each finding, with the lists of names that change its words. */
const FINDINGS: readonly (readonly [ImportIssueKind, ...Names[]])[] = [
  ['expense_in_income_category', 'one', 'many'],
  ['expense_into_account', 'one'],
  ['income_from_account', 'one'],
  ['transfer_to_category', 'one', 'many'],
  ['transfer_from_category', 'one', 'many'],
  ['refund_swapped', 'one'],
  ['swapped_columns', 'one'],
  ['resolution_changed', 'none'],
  ['deleted_before', 'none'],
  ['look_alike', 'none', 'one'],
  ['joined', 'none', 'one'],
  ['join_lost', 'none'],
  ['row_edited', 'none', 'one'],
  ['edit_checked', 'none', 'one'],
  ['edit_kept', 'none', 'one'],
  ['edit_transfer', 'none', 'one'],
  ['pending_booked', 'none'],
  ['reverted', 'none'],
  ['unknown_account', 'one', 'many'],
  ['sub_account_move', 'one', 'many'],
  ['sub_account_held', 'one'],
  ['excluded_counted', 'one'],
  ['loan_not_marked', 'one'],
  ['unnamed_loan_rows', 'none'],
]
const SOME = [1, 2]
const BEFORE_AND_AFTER = [true, false]

const once = (sentences: string[]) => [...new Set(sentences)]
const findings = () =>
  FINDINGS.flatMap(([kind, ...lists]) =>
    once(
      lists.flatMap((list) =>
        BEFORE_AND_AFTER.flatMap((preview) =>
          SOME.map((rows) => importIssueMessage(kind, rows, NAMES[list], preview))
        )
      )
    )
  )
const pairs = () =>
  once(
    (['mirrored_move', 'transfer_review'] as const).flatMap((kind) =>
      BEFORE_AND_AFTER.flatMap((linked) =>
        BEFORE_AND_AFTER.flatMap((preview) =>
          SOME.map((n) =>
            importIssueMessage(kind, 2 * n, ['Rent', 'Food'], preview, {
              pairs: n,
              linked,
              windowDays: n,
            })
          )
        )
      )
    )
  )
const otherAccount = () =>
  BEFORE_AND_AFTER.map((preview) =>
    importIssueMessage('other_account', 5, ['Rent', 'Food'], preview, undefined, 6)
  )

/** What the button beside a finding says, for a category the import set apart. */
const buttons = () => [excludeCategoryAction(1).label, markLoanCategoryAction(1).label]

const PAID = [[], ['Rent'], ['Rent', 'Food']]
const setToAccount = () =>
  once(
    [['expense'], ['income'], ['income', 'expense']].flatMap((types) =>
      PAID.flatMap((paidFrom) =>
        [[], ['Fun'], ['Fun', 'Car']]
          .filter((notAccounts) => paidFrom.length + notAccounts.length > 0)
          .flatMap((notAccounts) =>
            BEFORE_AND_AFTER.flatMap((preview) =>
              BEFORE_AND_AFTER.flatMap((categorised) =>
                SOME.map((rows) =>
                  markedAccountUsedAsCategoryNote({
                    ...{ name: 'Pets', rows, paidFrom, notAccounts },
                    ...{ categorised, types, preview },
                  })
                )
              )
            )
          )
      )
    )
  )
/** The sentences of those notes, each once: every note is made of three to five. */
const sentencesOf = (notes: string[]) => once(notes.flatMap((note) => note.split(/(?<=\.) /)))

const cells = () => [
  startingBalanceKeptNote('Rent', 1234.5),
  missingDateWarning(),
  unreadableDateWarning(' 31/31 '),
  unreadableNumbersReason(['amount', 'exchange_rate']),
  ...['1.234', '1.2345'].flatMap(
    (amount) => checkImportRowNumbers({ amount, amountLocal: '', exchangeRate: '' }).warnings
  ),
]
const invariants = () =>
  [
    { type: 'other' },
    { amount: 0 },
    { amount_local: 0 },
    { account_id: 'x' },
    { transfer_account_id: 'x' },
    { type: 'transfer', account_id: 1 },
    { type: 'transfer', account_id: 1, transfer_account_id: 1 },
  ].map((wrong) => transactionInvariantError({ type: 'expense', amount: 5, ...wrong }) ?? 'fine')

afterEach(() => openLanguage('en'))

describe('what an import says, in English', () => {
  it('of its rows', () => {
    expect(findings()).toMatchInlineSnapshot(`
      [
        "1 Expense row files under Rent, an income category. To give it an expense category instead, set Rent to Expense in the mapping step.",
        "2 Expense rows file under Rent, an income category. To give them an expense category instead, set Rent to Expense in the mapping step.",
        "1 Expense row was filed under Rent, an income category. To give it an expense category instead, delete this import under Recent imports and import again with Rent set to Expense in the mapping step.",
        "2 Expense rows were filed under Rent, an income category. To give them an expense category instead, delete this import under Recent imports and import again with Rent set to Expense in the mapping step.",
        "1 Expense row files under Rent, Food, Fun and 2 more, which are income categories. To give it expense categories instead, set Rent, Food, Fun and 2 more to Expense in the mapping step.",
        "2 Expense rows file under Rent, Food, Fun and 2 more, which are income categories. To give them expense categories instead, set Rent, Food, Fun and 2 more to Expense in the mapping step.",
        "1 Expense row was filed under Rent, Food, Fun and 2 more, which are income categories. To give it expense categories instead, delete this import under Recent imports and import again with Rent, Food, Fun and 2 more set to Expense in the mapping step.",
        "2 Expense rows were filed under Rent, Food, Fun and 2 more, which are income categories. To give them expense categories instead, delete this import under Recent imports and import again with Rent, Food, Fun and 2 more set to Expense in the mapping step.",
        "1 Expense row has an account as its Category (Rent), so it imports as a transfer from the Means of Payment into that account.",
        "2 Expense rows have an account as their Category (Rent), so they import as transfers from the Means of Payment into that account.",
        "1 Expense row has an account as its Category (Rent), so it was imported as a transfer from the Means of Payment into that account.",
        "2 Expense rows have an account as their Category (Rent), so they were imported as transfers from the Means of Payment into that account.",
        "1 Income row has an account as its Category (Rent), so it imports as a transfer from that account into the Means of Payment.",
        "2 Income rows have an account as their Category (Rent), so they import as transfers from that account into the Means of Payment.",
        "1 Income row has an account as its Category (Rent), so it was imported as a transfer from that account into the Means of Payment.",
        "2 Income rows have an account as their Category (Rent), so they were imported as transfers from that account into the Means of Payment.",
        "1 Transfer row goes to Rent, which is a category, not an account, so it imports as an expense in that category.",
        "2 Transfer rows go to Rent, which is a category, not an account, so they import as expenses in that category.",
        "1 Transfer row goes to Rent, which is a category, not an account, so it was imported as an expense in that category.",
        "2 Transfer rows go to Rent, which is a category, not an account, so they were imported as expenses in that category.",
        "1 Transfer row goes to Rent, Food, Fun and 2 more, which are categories, not accounts, so it imports as an expense in that category.",
        "2 Transfer rows go to Rent, Food, Fun and 2 more, which are categories, not accounts, so they import as expenses in that category.",
        "1 Transfer row goes to Rent, Food, Fun and 2 more, which are categories, not accounts, so it was imported as an expense in that category.",
        "2 Transfer rows go to Rent, Food, Fun and 2 more, which are categories, not accounts, so they were imported as expenses in that category.",
        "1 Transfer row comes from Rent, which is a category, not an account, so it imports as income in that category.",
        "2 Transfer rows come from Rent, which is a category, not an account, so they import as income in that category.",
        "1 Transfer row comes from Rent, which is a category, not an account, so it was imported as income in that category.",
        "2 Transfer rows come from Rent, which is a category, not an account, so they were imported as income in that category.",
        "1 Transfer row comes from Rent, Food, Fun and 2 more, which are categories, not accounts, so it imports as income in that category.",
        "2 Transfer rows come from Rent, Food, Fun and 2 more, which are categories, not accounts, so they import as income in that category.",
        "1 Transfer row comes from Rent, Food, Fun and 2 more, which are categories, not accounts, so it was imported as income in that category.",
        "2 Transfer rows come from Rent, Food, Fun and 2 more, which are categories, not accounts, so they were imported as income in that category.",
        "1 Income row has a category in Means of Payment (Rent) and an account in Category, so it imports as income into that account, in that category.",
        "2 Income rows have a category in Means of Payment (Rent) and an account in Category, so they import as income into that account, in that category.",
        "1 Income row has a category in Means of Payment (Rent) and an account in Category, so it was imported as income into that account, in that category.",
        "2 Income rows have a category in Means of Payment (Rent) and an account in Category, so they were imported as income into that account, in that category.",
        "1 Expense row has a category in Means of Payment (Rent) and an account in Category, so it imports as an expense from that account, in that category.",
        "2 Expense rows have a category in Means of Payment (Rent) and an account in Category, so they import as expenses from that account, in that category.",
        "1 Expense row has a category in Means of Payment (Rent) and an account in Category, so it was imported as an expense from that account, in that category.",
        "2 Expense rows have a category in Means of Payment (Rent) and an account in Category, so they were imported as expenses from that account, in that category.",
        "1 row is here already under another type or account than this import reads, and stays as it is. To change it, edit it in Transactions.",
        "2 rows are here already under another type or account than this import reads, and stay as they are. To change them, edit them in Transactions.",
        "1 row was imported before and then deleted, so it stays out. To bring it back, choose Import again under Deleted rows your imports skip on the Import page (restore_deleted_sources on the MCP server), or delete the import it came from under Recent imports, then import again.",
        "2 rows were imported before and then deleted, so they stay out. To bring them back, choose Import again under Deleted rows your imports skip on the Import page (restore_deleted_sources on the MCP server), or delete the import they came from under Recent imports, then import again.",
        "1 row looks like a transaction you already have: same account and amount, at most 5 days apart. Untick it if it is the same payment, or it counts twice.",
        "2 rows look like transactions you already have: same account and amount, at most 5 days apart. Untick the ones that are the same payment, or they count twice.",
        "1 row looks like a transaction you already had: same account and amount, at most 5 days apart. If it is the same payment, delete one of the two in Transactions, or it counts twice.",
        "2 rows look like transactions you already had: same account and amount, at most 5 days apart. If they are the same payments, delete one of each pair in Transactions, or they count twice.",
        "1 row looks like a transaction you already have (Rent): same account and amount, at most 5 days apart. Untick it if it is the same payment, or it counts twice.",
        "2 rows look like transactions you already have (Rent): same account and amount, at most 5 days apart. Untick the ones that are the same payment, or they count twice.",
        "1 row looks like a transaction you already had (Rent): same account and amount, at most 5 days apart. If it is the same payment, delete one of the two in Transactions, or it counts twice.",
        "2 rows look like transactions you already had (Rent): same account and amount, at most 5 days apart. If they are the same payments, delete one of each pair in Transactions, or they count twice.",
        "1 row joins a payment you added.",
        "2 rows join payments you added.",
        "1 row joined a payment you added.",
        "2 rows joined payments you added.",
        "1 row joins a payment you added (Rent).",
        "2 rows join payments you added (Rent).",
        "1 row joined a payment you added (Rent).",
        "2 rows joined payments you added (Rent).",
        "1 row comes in as its own: the payment it was to join changed or is gone.",
        "2 rows come in as their own: the payments they were to join changed or are gone.",
        "1 row came in as its own: the payment it was to join changed or is gone.",
        "2 rows came in as their own: the payments they were to join changed or are gone.",
        "1 row changed in your sheet since it was imported: its transaction takes the change.",
        "2 rows changed in your sheet since they were imported: their transactions take the change.",
        "1 row changed in your sheet since it was imported: its transaction took the change.",
        "2 rows changed in your sheet since they were imported: their transactions took the change.",
        "1 row changed in your sheet since it was imported (Rent): its transaction takes the change.",
        "2 rows changed in your sheet since they were imported (Rent): their transactions take the change.",
        "1 row changed in your sheet since it was imported (Rent): its transaction took the change.",
        "2 rows changed in your sheet since they were imported (Rent): their transactions took the change.",
        "1 row changed in your sheet on days a balance check covers, so its transaction stays as it is. To change it, edit it in Transactions.",
        "2 rows changed in your sheet on days a balance check covers, so their transactions stay as they are. To change them, edit them in Transactions.",
        "1 row changed in your sheet (Rent) on days a balance check covers, so its transaction stays as it is. To change it, edit it in Transactions.",
        "2 rows changed in your sheet (Rent) on days a balance check covers, so their transactions stay as they are. To change them, edit them in Transactions.",
        "1 row changed in your sheet, and its transaction here changed too: it stays as it is.",
        "2 rows changed in your sheet, and their transactions here changed too: they stay as they are.",
        "1 row changed in your sheet (Rent), and its transaction here changed too: it stays as it is.",
        "2 rows changed in your sheet (Rent), and their transactions here changed too: they stay as they are.",
        "1 row changed in your sheet, and is one side of a transfer, which stays as it is. To change it, edit it in Transactions.",
        "2 rows changed in your sheet, and are sides of transfers, which stay as they are. To change them, edit them in Transactions.",
        "1 row changed in your sheet (Rent), and is one side of a transfer, which stays as it is. To change it, edit it in Transactions.",
        "2 rows changed in your sheet (Rent), and are sides of transfers, which stay as they are. To change them, edit them in Transactions.",
        "1 row books a pending payment already in the app, so that transaction takes its booked date and amount instead of a second copy.",
        "2 rows book pending payments already in the app, so those transactions take their booked date and amount instead of a second copy.",
        "1 row booked a pending payment already in the app, so that transaction took its booked date and amount instead of a second copy.",
        "2 rows booked pending payments already in the app, so those transactions took their booked date and amount instead of a second copy.",
        "1 row says a pending payment was reverted. Its transaction is still in the app: delete it if the money never moved.",
        "2 rows say pending payments were reverted. Their transactions are still in the app: delete them if the money never moved.",
        "1 row has Rent as its Means of Payment, which is not an account, so it imports with no account. To create it, set Rent to Account in the mapping step.",
        "2 rows have Rent as their Means of Payment, which is not an account, so they import with no account. To create it, set Rent to Account in the mapping step.",
        "1 row has Rent as its Means of Payment, which is not an account, so it was imported with no account. To create it, set Rent to Account in the mapping step.",
        "2 rows have Rent as their Means of Payment, which is not an account, so they were imported with no account. To create it, set Rent to Account in the mapping step.",
        "1 row has Rent, Food, Fun and 2 more as its Means of Payment, which are not accounts, so it imports with no account. To create them, set Rent, Food, Fun and 2 more to Account in the mapping step.",
        "2 rows have Rent, Food, Fun and 2 more as their Means of Payment, which are not accounts, so they import with no account. To create them, set Rent, Food, Fun and 2 more to Account in the mapping step.",
        "1 row has Rent, Food, Fun and 2 more as its Means of Payment, which are not accounts, so it was imported with no account. To create them, set Rent, Food, Fun and 2 more to Account in the mapping step.",
        "2 rows have Rent, Food, Fun and 2 more as their Means of Payment, which are not accounts, so they were imported with no account. To create them, set Rent, Food, Fun and 2 more to Account in the mapping step.",
        "1 row moves money between a bank account and its sub-account (Rent), such as a pocket or a vault, so it imports as a transfer, not as income or spending.",
        "2 rows move money between a bank account and its sub-account (Rent), such as a pocket or a vault, so they import as transfers, not as income or spending.",
        "1 row moves money between a bank account and its sub-account (Rent), such as a pocket or a vault, so it was imported as a transfer, not as income or spending.",
        "2 rows move money between a bank account and its sub-account (Rent), such as a pocket or a vault, so they were imported as transfers, not as income or spending.",
        "1 row moves money between a bank account and its sub-accounts (Rent, Food, Fun and 2 more), such as a pocket or a vault, so it imports as a transfer, not as income or spending.",
        "2 rows move money between a bank account and its sub-accounts (Rent, Food, Fun and 2 more), such as a pocket or a vault, so they import as transfers, not as income or spending.",
        "1 row moves money between a bank account and its sub-accounts (Rent, Food, Fun and 2 more), such as a pocket or a vault, so it was imported as a transfer, not as income or spending.",
        "2 rows move money between a bank account and its sub-accounts (Rent, Food, Fun and 2 more), such as a pocket or a vault, so they were imported as transfers, not as income or spending.",
        "1 row moves money to or from a sub-account of Rent, such as a pocket or a vault, that you have no account for. It imports under Sub-account moves, kept out of your totals, and waits in the transfers to check for the move that funded it. To book it as a transfer, add an account for the sub-account with the name the row uses, or map the row's wording to an account under Transfer rules.",
        "2 rows move money to or from a sub-account of Rent, such as a pocket or a vault, that you have no account for. They import under Sub-account moves, kept out of your totals, and wait in the transfers to check for the move that funded them. To book them as transfers, add an account for the sub-account with the name the row uses, or map the row's wording to an account under Transfer rules.",
        "1 row moves money to or from a sub-account of Rent, such as a pocket or a vault, that you have no account for. It was imported under Sub-account moves, kept out of your totals, and waits in the transfers to check for the move that funded it. To book it as a transfer, add an account for the sub-account with the name the row uses, or map the row's wording to an account under Transfer rules.",
        "2 rows move money to or from a sub-account of Rent, such as a pocket or a vault, that you have no account for. They were imported under Sub-account moves, kept out of your totals, and wait in the transfers to check for the move that funded them. To book them as transfers, add an account for the sub-account with the name the row uses, or map the row's wording to an account under Transfer rules.",
        "1 row files under Rent, which is set to Excluded from totals here, but that category counts in your totals and charts. The import does not change it: turn on Exclude from totals & charts for Rent to keep it out.",
        "2 rows file under Rent, which is set to Excluded from totals here, but that category counts in your totals and charts. The import does not change it: turn on Exclude from totals & charts for Rent to keep them out.",
        "1 row was filed under Rent, which was set to Excluded from totals, but that category counts in your totals and charts. The import did not change it: turn on Exclude from totals & charts for Rent to keep it out.",
        "2 rows were filed under Rent, which was set to Excluded from totals, but that category counts in your totals and charts. The import did not change it: turn on Exclude from totals & charts for Rent to keep them out.",
        "1 row files under Rent, which is set to Money lent or borrowed here, but that category does not hold loans yet. The import does not change it: turn on Holds money lent or borrowed for Rent to track it in Who owes whom.",
        "2 rows file under Rent, which is set to Money lent or borrowed here, but that category does not hold loans yet. The import does not change it: turn on Holds money lent or borrowed for Rent to track them in Who owes whom.",
        "1 row was filed under Rent, which was set to Money lent or borrowed, but that category does not hold loans yet. The import did not change it: turn on Holds money lent or borrowed for Rent to track it in Who owes whom.",
        "2 rows were filed under Rent, which was set to Money lent or borrowed, but that category does not hold loans yet. The import did not change it: turn on Holds money lent or borrowed for Rent to track them in Who owes whom.",
        "1 loan row has no name yet. Name it in Who owes whom.",
        "2 loan rows have no name yet. Name them in Who owes whom.",
      ]
    `)
  })
  it('of rows that are two records of one move', () => {
    expect(pairs()).toMatchInlineSnapshot(`
      [
        "1 move was recorded twice, once from each account (Rent and Food): same accounts, same amount, dates at most 1 day apart. The two rows import as one transfer, and both keep their source.",
        "2 moves were recorded twice, once from each account (Rent and Food): same accounts, same amount, dates at most 2 days apart. Each pair imports as one transfer, and every row keeps its source.",
        "1 move was recorded twice, once from each account (Rent and Food): same accounts, same amount, dates at most 1 day apart. The two rows were linked into one transfer, and both kept their source.",
        "2 moves were recorded twice, once from each account (Rent and Food): same accounts, same amount, dates at most 2 days apart. Each pair was linked into one transfer, and every row kept its source.",
        "1 move was recorded twice, once from each account (Rent and Food): same accounts, same amount, dates at most 1 day apart. Both rows import, so the move counts twice. To count it once, link the pair.",
        "2 moves were recorded twice, once from each account (Rent and Food): same accounts, same amount, dates at most 2 days apart. Both rows of each pair import, so each of these moves counts twice. To count each once, link the pairs.",
        "1 move was recorded twice, once from each account (Rent and Food): same accounts, same amount, dates at most 1 day apart. Both rows were imported, so the move counts twice. To fix it, delete this import under Recent imports and import again linking the pair.",
        "2 moves were recorded twice, once from each account (Rent and Food): same accounts, same amount, dates at most 2 days apart. Both rows of each pair were imported, so each of these moves counts twice. To fix it, delete this import under Recent imports and import again linking the pairs.",
        "1 pair of rows may be one move recorded twice, but not surely enough to link on its own. The rows import as they are, and the pair waits in the transfers to check.",
        "2 pairs of rows may be one move recorded twice, but not surely enough to link on their own. The rows import as they are, and the pairs wait in the transfers to check.",
        "1 pair of rows may be one move recorded twice, but not surely enough to link on its own. The rows were imported as they are, and the pair waits in the transfers to check.",
        "2 pairs of rows may be one move recorded twice, but not surely enough to link on their own. The rows were imported as they are, and the pairs wait in the transfers to check.",
      ]
    `)
  })
  it('of a statement that belongs to another account', () => {
    expect(otherAccount()).toMatchInlineSnapshot(`
      [
        "5 of the 6 rows in a statement for Food are in Rent already, with the same dates and amounts. If it belongs to Rent, import it there instead.",
        "5 of the 6 rows in a statement for Food were in Rent already, with the same dates and amounts. If it belongs to Rent, delete this import under Recent imports and import it there.",
      ]
    `)
  })
  it('of what a finding offers to do', () => {
    expect(buttons()).toEqual(['Turn it on', 'Turn it on'])
  })
  it('of a value set to Account that names a category', () => {
    expect(sentencesOf(setToAccount())).toMatchInlineSnapshot(`
      [
        ""Pets" is set to Account in the mapping step, but its row has Fun as its Means of Payment.",
        "Fun is not an account, so it will be left with no account, in the Pets category.",
        "Set Pets to Expense.",
        "To move the money into Pets instead, change this row's Type to Transfer before you import.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Fun as their Means of Payment.",
        "Fun is not an account, so they will be left with no account, in the Pets category.",
        "To move the money into Pets instead, change these rows' Type to Transfer before you import.",
        "Fun is not an account, so it will be left with no account and no category.",
        "Fun is not an account, so they will be left with no account and no category.",
        "Fun is not an account, so it was left with no account, in the Pets category.",
        "To move the money into Pets instead, delete this import under Recent imports, change this row's Type to Transfer, and import again.",
        "Fun is not an account, so they were left with no account, in the Pets category.",
        "To move the money into Pets instead, delete this import under Recent imports, change these rows' Type to Transfer, and import again.",
        "Fun is not an account, so it was left with no account and no category.",
        "Fun is not an account, so they were left with no account and no category.",
        ""Pets" is set to Account in the mapping step, but its row has Fun and Car as its Means of Payment.",
        "Fun and Car are not accounts, so it will be left with no account, in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Fun and Car as their Means of Payment.",
        "Fun and Car are not accounts, so they will be left with no account, in the Pets category.",
        "Fun and Car are not accounts, so it will be left with no account and no category.",
        "Fun and Car are not accounts, so they will be left with no account and no category.",
        "Fun and Car are not accounts, so it was left with no account, in the Pets category.",
        "Fun and Car are not accounts, so they were left with no account, in the Pets category.",
        "Fun and Car are not accounts, so it was left with no account and no category.",
        "Fun and Car are not accounts, so they were left with no account and no category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent as its Means of Payment, so it will come off Rent in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent as their Means of Payment, so they will come off Rent in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent as its Means of Payment, so it will come off Rent with no category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent as their Means of Payment, so they will come off Rent with no category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent as its Means of Payment, so it came off Rent in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent as their Means of Payment, so they came off Rent in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent as its Means of Payment, so it came off Rent with no category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent as their Means of Payment, so they came off Rent with no category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent and Fun as its Means of Payment.",
        "The rows with Rent will be booked to it, and the rest will be left with no account because Fun is not an account.",
        "All of them will be in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent and Fun as their Means of Payment.",
        "None of them has a category.",
        "The rows with Rent were booked to it, and the rest were left with no account because Fun is not an account.",
        "All of them are in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent, Fun and Car as its Means of Payment.",
        "The rows with Rent will be booked to it, and the rest will be left with no account because Fun and Car are not accounts.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent, Fun and Car as their Means of Payment.",
        "The rows with Rent were booked to it, and the rest were left with no account because Fun and Car are not accounts.",
        ""Pets" is set to Account in the mapping step, but its row has Rent and Food as its Means of Payment, so it will come off Rent and Food in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent and Food as their Means of Payment, so they will come off Rent and Food in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent and Food as its Means of Payment, so it will come off Rent and Food with no category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent and Food as their Means of Payment, so they will come off Rent and Food with no category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent and Food as its Means of Payment, so it came off Rent and Food in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent and Food as their Means of Payment, so they came off Rent and Food in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent and Food as its Means of Payment, so it came off Rent and Food with no category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent and Food as their Means of Payment, so they came off Rent and Food with no category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent, Food and Fun as its Means of Payment.",
        "The rows with Rent and Food will be booked to those accounts, and the rest will be left with no account because Fun is not an account.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent, Food and Fun as their Means of Payment.",
        "The rows with Rent and Food were booked to those accounts, and the rest were left with no account because Fun is not an account.",
        ""Pets" is set to Account in the mapping step, but its row has Rent, Food, Fun and Car as its Means of Payment.",
        "The rows with Rent and Food will be booked to those accounts, and the rest will be left with no account because Fun and Car are not accounts.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent, Food, Fun and Car as their Means of Payment.",
        "The rows with Rent and Food were booked to those accounts, and the rest were left with no account because Fun and Car are not accounts.",
        "Set Pets to Income.",
        ""Pets" is set to Account in the mapping step, but its row has Rent as its Means of Payment, so it will go into Rent in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent as their Means of Payment, so they will go into Rent in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent as its Means of Payment, so it will go into Rent with no category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent as their Means of Payment, so they will go into Rent with no category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent as its Means of Payment, so it went into Rent in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent as their Means of Payment, so they went into Rent in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent as its Means of Payment, so it went into Rent with no category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent as their Means of Payment, so they went into Rent with no category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent and Food as its Means of Payment, so it will go into Rent and Food in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent and Food as their Means of Payment, so they will go into Rent and Food in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent and Food as its Means of Payment, so it will go into Rent and Food with no category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent and Food as their Means of Payment, so they will go into Rent and Food with no category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent and Food as its Means of Payment, so it went into Rent and Food in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent and Food as their Means of Payment, so they went into Rent and Food in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent and Food as its Means of Payment, so it went into Rent and Food with no category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent and Food as their Means of Payment, so they went into Rent and Food with no category.",
        "Set Pets to Expense or Income.",
        ""Pets" is set to Account in the mapping step, but its row has Rent as its Means of Payment, so it will be booked to Rent in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent as their Means of Payment, so they will be booked to Rent in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent as its Means of Payment, so it will be booked to Rent with no category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent as their Means of Payment, so they will be booked to Rent with no category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent as its Means of Payment, so it was booked to Rent in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent as their Means of Payment, so they were booked to Rent in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent as its Means of Payment, so it was booked to Rent with no category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent as their Means of Payment, so they were booked to Rent with no category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent and Food as its Means of Payment, so it will be booked to Rent and Food in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent and Food as their Means of Payment, so they will be booked to Rent and Food in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent and Food as its Means of Payment, so it will be booked to Rent and Food with no category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent and Food as their Means of Payment, so they will be booked to Rent and Food with no category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent and Food as its Means of Payment, so it was booked to Rent and Food in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent and Food as their Means of Payment, so they were booked to Rent and Food in the Pets category.",
        ""Pets" is set to Account in the mapping step, but its row has Rent and Food as its Means of Payment, so it was booked to Rent and Food with no category.",
        ""Pets" is set to Account in the mapping step, but its 2 rows have Rent and Food as their Means of Payment, so they were booked to Rent and Food with no category.",
      ]
    `)
  })
  it('of a cell it cannot take as it is', () => {
    expect(cells()).toMatchInlineSnapshot(`
      [
        "Rent already has a starting balance or transactions, so the starting balance of 1234.50 in this import was not applied to it.",
        "No date in this row, so it was imported with today's date. Open the transaction to set the real one.",
        "Could not read the date "31/31", so the row imports with today's date. Fix the date in the sheet, or open the transaction to set it.",
        "Could not read amount, exchange_rate. Check the number format.",
        "amount "1.234" has three digits after the separator, so it was read as a decimal. If your sheet meant thousands, fix the row before importing.",
        "amount "1.2345" has more than two decimals, so it was rounded to cents.",
      ]
    `)
  })
  it('of a transaction that is wrong as a whole', () => {
    expect(invariants()).toMatchInlineSnapshot(`
      [
        "Invalid transaction type",
        "Transaction amount must be a positive number",
        "Transaction local amount must be a positive number",
        "Source account must be a positive integer",
        "Destination account must be a positive integer",
        "A transfer must have both source and destination accounts",
        "Transfer source and destination accounts must be different",
      ]
    `)
  })
  it('puts the sentences on a value in this order', () => {
    const note = (paidFrom: string[], notAccounts: string[], types = ['expense']) =>
      markedAccountUsedAsCategoryNote({
        ...{ name: 'Pets', rows: 3, paidFrom, notAccounts },
        ...{ categorised: true, types, preview: true },
      })
    // Only what was spent can be a transfer into it.
    expect([
      ...[note(['Rent'], []), note(['Rent'], ['Fun'])],
      ...[note(['Rent'], [], ['income']), note(['Rent'], [], ['income', 'expense'])],
    ]).toMatchInlineSnapshot(`
      [
        ""Pets" is set to Account in the mapping step, but its 3 rows have Rent as their Means of Payment, so they will come off Rent in the Pets category. Set Pets to Expense. To move the money into Pets instead, change these rows' Type to Transfer before you import.",
        ""Pets" is set to Account in the mapping step, but its 3 rows have Rent and Fun as their Means of Payment. The rows with Rent will be booked to it, and the rest will be left with no account because Fun is not an account. All of them will be in the Pets category. Set Pets to Expense. To move the money into Pets instead, change these rows' Type to Transfer before you import.",
        ""Pets" is set to Account in the mapping step, but its 3 rows have Rent as their Means of Payment, so they will go into Rent in the Pets category. Set Pets to Income.",
        ""Pets" is set to Account in the mapping step, but its 3 rows have Rent as their Means of Payment, so they will be booked to Rent in the Pets category. Set Pets to Expense or Income.",
      ]
    `)
  })
})

it('says all of it in the language of the moment', async () => {
  const all = () => [
    ...[...findings(), ...pairs(), ...otherAccount(), ...buttons(), ...setToAccount()],
    ...[...cells(), ...invariants()],
  ]
  all()
  await openLanguage('en-XA')
  const page = document.createElement('div')
  page.replaceChildren(
    ...all().map((textContent) => Object.assign(document.createElement('p'), { textContent }))
  )
  // The names, the kept category's own, the columns as the API has them, and what a cell says.
  expect(
    unmovedTexts(page, [
      ...NAMES.many,
      'Sub-account moves',
      'amount',
      'exchange_rate',
      'restore_deleted_sources',
    ])
  ).toEqual([])
})
