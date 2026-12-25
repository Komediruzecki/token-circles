/**
 * What an import does with each row, decided once for both runtimes.
 *
 * The Worker (worker/src/routes/imports.ts executeImport) and local-first
 * (frontend/src/core/storage/handlers/importFlow.ts importExecute) each worked this out with their
 * own copy, and the copies drifted: the browser made a category for a transfer row, created
 * categories before it knew a row was a duplicate, and stored a date it could not read as the
 * date. Both adapters now ask this planner what to create and what each row becomes, and keep
 * only their storage: D1 statements and a balance recompute on the Worker, one IndexedDB
 * transaction and balance deltas in the browser.
 *
 * How a row is read, from its Type, Means of Payment and Category:
 *
 *   - Transfer, both columns name accounts: a transfer from Means of Payment to Category.
 *   - Transfer to a category (the destination is a category, not an account): an expense from the
 *     Means of Payment in that category. From a category into an account: income into the
 *     account in that category. Anything else that is not two accounts is held, naming the cell.
 *   - Expense whose Category is one of the person's accounts: a transfer into that account (an
 *     owner decision, 13 Dec 2026). An explicit Income or Expense type for the name in the
 *     mapping step keeps it a category.
 *   - Income whose Category is an account, with an account in Means of Payment: a transfer from
 *     the Category account into the Means of Payment (account beats Type, L2b). Every type reads a
 *     row between two of the person's accounts as a move.
 *   - A category in Means of Payment and an account in Category (the columns swapped, as a refund
 *     row often is): the row books to the account, in that category.
 *   - No Means of Payment: as each runtime always booked it (`noMeansOfPayment`).
 *   - A row whose description starts with a bank's wording for a move between its own pockets,
 *     vaults and wallets (shared/bankImport/subAccounts.ts) is a move inside the bank, never income
 *     or spending: a transfer to or from the sub-account's account when the profile has one, else
 *     the second leg of the move that funded it, else a row under SUB_ACCOUNT_CATEGORY, kept out of
 *     totals, waiting in the transfers to check.
 *   - A value set to Excluded from totals is a category whose rows keep their type: a category the
 *     import makes for it has "Exclude from totals & charts" on, and one the profile has with the
 *     switch off is named, with a way to turn it on, and never changed by the import.
 *
 * An account is created only for a name the mapping step sets to Account that some row books into
 * or from, and never for a name that is already a category the rows file expenses or income
 * under. A category is made only for a row that will be imported, and a transfer files under none.
 * The preview and the import run this same plan, so a preview lists exactly what the import
 * creates.
 *
 * Duplicates are matched by source first (shared/transactionSources.ts): a row is a repeat when its
 * external id matches a source of the same connection, or its raw fingerprint (every cell of the
 * row as the source gave it) and its occurrence among identical lines match a source, or its key
 * (date, description, currency and Means of Payment, with the amount within a cent) matches any
 * source of the profile, active or deleted, whatever the transaction looks like now. The key stays
 * the second matcher for every source: a backfilled source has nothing else, and a source that
 * adds or moves a column changes every raw fingerprint. So an imported row edited or deleted since
 * stays as it is. A source whose line is the row's own is the raw match's alone: a row that match
 * did not pair with it is one more identical line than were stored, so a new row. Transactions
 * without a source (rows typed in the app, and imported rows a runtime has no source for) are
 * matched as before: by the row as read now (date, description, account, type and currency),
 * then, for imported ones, by the cells the row came from. That second match is what keeps a
 * re-import from adding again the rows an older version of the importer read differently.
 *
 * A row can carry a state (pending, booked, reverted) and an external id. A booked row that
 * matches nothing but exactly one pending source of the same account books that source's
 * transaction instead of adding a second one; a reverted row flags the transaction its pending
 * source made, and deletes nothing.
 *
 * A ledger fed from several accounts' statements can hold one move between two of them twice,
 * once from each statement. The matcher (shared/transferLinks.ts) reads the incoming rows with the
 * profile's stored rows inside the review window: a pair that is each other's only candidate within
 * the link window becomes one transfer row with two source records, and the other candidates wait
 * for review, both rows imported as they are. `handling.mirroredMoves` `keep-both` imports both rows
 * of every pair and names the pairs, as before linking; `keep-one` is read as `link`.
 */
import { ACCOUNT_MESSAGES, DEFAULT_ACCOUNT_TYPE, readAccountType } from './accountSchema';
import { filedMarkOf } from './filedBy';
import type { FiledBy, FiledMark } from './filedBy';
import { choiceByName, planFiling } from './filing/planFiling';
import type { CategoryChoice, ImportFiling } from './filing/planFiling';
import type { StoredRemembered } from './filing/remembered';
import type { RememberedAction, RememberedMatch } from './filing/remembered';
import type { LedgerRow } from './lookAlikes';
import { categoryForImportRow } from './importCategories';
import { readImportDate, unreadableDateWarning } from './importDate';
import { addDays, dayNumber } from './calendarMonths';
import { parseImportNumber } from './importNumber';
import {
  checkImportRowNumbers,
  markedAccountUsedAsCategoryNote,
  MISSING_DATE_WARNING,
  unreadableNumbersReason,
} from './importRowChecks';
import { importRowLabel } from './importRowLabel';
import { LOOK_ALIKE_DAYS, lookAlikeCandidates, pairLookAlikes } from './lookAlikes';
import type { StoredLedgerRow } from './lookAlikes';
import {
  categorySpeaks,
  joinedRowIds,
  joinedSourceIds,
  namesSomeone,
  readJoinsRequest,
} from './joinedLines';
import { nameReader } from './filing/words';
import { heldRowTwins } from './waitingQuestion';
import { otherAccounts } from './otherAccount';
import { changedPart, editedRows, readEditsRequest } from './editedRows';
import type { EditedPair, EditedPart, SettledRow, StoredLine, UnknownRow } from './editedRows';
import { transactionInvariantError } from './transactionInvariant';
import { accountNamesBank } from './bankImport/accountResolver';
import {
  BANKS_WITH_SUB_ACCOUNT_PHRASES,
  DEFAULT_SUB_ACCOUNT_PHRASES,
  readBankId,
  SUB_ACCOUNT_CATEGORY,
  subAccountMatcher,
} from './bankImport/subAccounts';
import { isTransfer, resolveCounterpart } from './bankImport/transferRules';
import {
  DEFAULT_LINK_WINDOW_DAYS,
  DEFAULT_REVIEW_WINDOW_DAYS,
  effectiveLinkSettings,
  linkedDescription,
  linkedNoteLabel,
  linkedNoteLine,
  linkedNotes,
  linkDayNumber,
  matchTransfers,
  readAutoLinkFrom,
  readWindowDays,
  transferReviewReason,
} from './transferLinks';
import { storedLinkCandidates, storedPairDecisions } from './transferReviews';
import {
  bookedWithinPending,
  DEFAULT_SOURCE_CONNECTION,
  PENDING_BOOKING_DAYS,
  rawCellsOf,
  rawFingerprint,
  rawOccurrences,
  readExternalId,
  readSourceState,
  sourceAmountOf,
  sourceAmountsMatch,
  sourceConnectionKey,
  sourceCounterparty,
  sourceCurrencyOf,
  sourceKey,
  storedSourceState,
  TOMBSTONE_CLEARED,
} from './transactionSources';
import { DELETED_ROWS } from './transactionSources.messages';
import { checkChangeRefusal, checkOfEffect, rowEffects } from './balanceAnchors';
import {
  extractLoanPersonName,
  inferLoanRole,
  loanRowDelta,
  personNameKey,
  readLoanRole,
  validateTransactionLoanFields,
  type LoanRole,
} from './peopleLedger';
import type { AccountType } from './accountSchema';
import type { CheckLedgers } from './balanceAnchors';
import type { ImportNote, ImportRowWarning } from './importRowChecks';
import type { SourceConnection, SourceSide, SourceState } from './transactionSources';
import type { BankId, CategoryRuleSet, TransferRuleSet } from './bankImport/types';
import type { LinkCandidate, LinkMatch, TransferReviewReason } from './transferLinks';

/** One sheet row, by field. Cells keep the shape the sheet gave them. */
export type ImportRowFields = Partial<
  Record<
    | 'date'
    | 'description'
    | 'amount'
    | 'amount_local'
    | 'exchange_rate'
    | 'currency'
    | 'category'
    | 'means_of_payment'
    | 'type'
    | 'beneficiary'
    | 'payor'
    | 'notes'
    /** pending; booked or completed; reverted, declined or failed (readSourceState). */
    | 'state'
    /** The source's own id for the row: a bank's transaction id, a mail's id. */
    | 'external_id'
    /** Optional explicit person name for loan rows (API / MCP / CSV). */
    | 'person'
    /** Optional explicit loan role (`lent`, `borrowed`, `repaid`) for loan rows. */
    | 'loan_role',
    unknown
  >
>;

/** A transaction already in the profile, as duplicate matching reads it. */
export interface ExistingImportTransaction {
  /** Its id, so a source can name it. A transaction a source names is matched by that source. */
  id?: number | null;
  date: unknown;
  description: unknown;
  amount: unknown;
  /** In the profile's own currency, where it differs: what a balance check counts. */
  amount_local?: unknown;
  type: unknown;
  currency: unknown;
  account_id: number | null | undefined;
  /** Whether an import wrote it (it carries an import id). Only those match by source cells. */
  imported: boolean;
  /** The Means of Payment cell it was imported from, where the runtime stored it. */
  means_of_payment?: unknown;
  /** Linking reads these (shared/transferLinks.ts). A runtime that leaves them out links nothing. */
  transfer_account_id?: number | null;
  category_id?: number | null;
  /** Who filed it (shared/filedBy.ts). */
  filed_by?: unknown;
  filed_category_id?: unknown;
  filed_at?: unknown;
  /** Who was paid, and who paid: what files a new row by the ones like it (shared/filing). */
  beneficiary?: unknown;
  payor?: unknown;
  notes?: unknown;
  transfer_date?: unknown;
  /** One half of a transfer between profiles (migration 0043): never linked within a profile. */
  transfer_group_id?: unknown;
  /** The person a loan row names (migration 0050), for chronological role inference on import. */
  person_id?: number | null;
  loan_role?: string | null;
}

/** A source record already in the profile (shared/transactionSources.ts), as matching reads it. */
export interface ExistingImportSource {
  id: number;
  /** The transaction it became; null once that transaction is deleted. */
  transaction_id: number | null;
  kind: unknown;
  source_ref: unknown;
  external_id: unknown;
  posted_date: unknown;
  raw_amount: unknown;
  raw_currency: unknown;
  raw_description: unknown;
  raw_account: unknown;
  /** The row's raw fingerprint (rawFingerprint); none on a backfilled source. */
  raw_fingerprint?: unknown;
  /** Which copy of identical lines in its file the row was. */
  occurrence?: unknown;
  state: unknown;
  status: unknown;
  /** Which side of its transaction it records: `from`, `to` or `both`. */
  side?: unknown;
  /** The Type and Category cells the row gave (migration 0046); empty on older sources. */
  raw_type?: unknown;
  raw_category?: unknown;
  raw_counterparty?: unknown;
  /** The import that brought it in, and the row's place among those it sent, from 1. */
  import_id?: unknown;
  row_number?: unknown;
}

/** A stored decision or open item for a pair of rows (`transfer_reviews`), as linking reads it. */
export interface ExistingTransferReview {
  pair_key: unknown;
  status: unknown;
  /** A joined line's record (kind `join`, shared/joinedLines.ts) names its row and its source. */
  kind?: unknown;
  first_transaction_id?: unknown;
  second_source_id?: unknown;
  proposed_from_account_id?: unknown;
  proposed_to_account_id?: unknown;
  proposed_amount?: unknown;
  proposed_currency?: unknown;
  proposed_date?: unknown;
  proposed_transfer_date?: unknown;
}

export interface ImportCatalog {
  /**
   * The profile's accounts. `bank_name`, where a runtime gives it, says which bank an account is
   * at: that bank's sub-account wording applies to its rows (shared/bankImport/subAccounts.ts).
   */
  accounts: ReadonlyArray<{ id: number; name: string; bank_name?: unknown }>;
  categories: ReadonlyArray<{
    id: number;
    name: string;
    type?: string | null;
    /** "Exclude from totals & charts" (migration 0042): the same such category on both rows signals a move. */
    exclude_from_totals?: unknown;
    /** "Holds money lent or borrowed" (migration 0050): marks categories whose rows are tracked per person. */
    holds_loans?: unknown;
  }>;
  /** The profile's existing people (migration 0050), matched by `name_key`. */
  people?: ReadonlyArray<{ id: number; name: string; name_key: string }>;
  transactions: ReadonlyArray<ExistingImportTransaction>;
  /** The profile's source records. None: every stored transaction is matched as it reads now. */
  sources?: ReadonlyArray<ExistingImportSource>;
  /** The profile's transfers to check and decisions: a decided pair is never linked again. */
  reviews?: ReadonlyArray<ExistingTransferReview>;
  /** The profile's category_mappings rows: the words and payees it remembers (shared/filing/remembered.ts). */
  remembered?: ReadonlyArray<StoredRemembered>;
}

export interface ImportPlanOptions {
  /**
   * The profile's balance checks by account (shared/balanceAnchors.ts checkLedgers). A row with an
   * effect inside a checked period waits at that check instead of being imported (L4a,
   * shared/checkedPeriod.ts). Absent: no row waits, as when Import anyway plans a waiting row
   * again.
   */
  checks?: CheckLedgers | null;
  categoryTypes?: Readonly<Record<string, unknown>> | null;
  accountTypes?: Readonly<Record<string, unknown>> | null;
  accountBalances?: Readonly<Record<string, unknown>> | null;
  accountBalanceDates?: Readonly<Record<string, unknown>> | null;
  /** Names the person approved for creation. Absent: every new category is made. */
  approvedCategories?: unknown;
  /** Today on the importing person's calendar: a row's date when its cell gave none. */
  today: string;
  /**
   * The importing person's IANA zone, for a date cell that is an instant with an offset
   * (2026-12-19T23:30:00Z): the row is dated the day it falls on there (shared/importDate.ts). The
   * Worker passes it, its own clock being UTC; local-first leaves it out, and the device's zone is
   * the person's.
   */
  timeZone?: string;
  defaultCurrency: string;
  /** A dry run: messages say what will happen rather than what did. */
  preview: boolean;
  /** How the rows a Type column does not describe are read. Unset parts take the defaults. */
  handling?: Partial<ImportHandling> | null;
  /**
   * The roles the profile's rule set gives names (shared/bankImport/rulesSpec.ts nameRoles). A
   * name the rule set calls an account, and `categoryTypes` too, is one the person named, not a
   * guess: it is created even where the profile has a category of that name, and an expense
   * moving money into it counts as booking into it.
   */
  ruleRoles?: Readonly<Record<string, unknown>> | null;
  /**
   * The names whose type the person picked by hand in Map columns (its Category type pills). A
   * picked name's type in `categoryTypes` is their choice, as a role the rule set gives is: a name
   * picked as Account counts as one `ruleRoles` calls an account, and a name picked as Income as
   * one it sets to Income. A pill left as Map columns set it is a default. Absent: none was picked.
   */
  pickedCategoryTypes?: unknown;
  /**
   * A row with no Means of Payment whose Category names an account. The Worker records the
   * account as the destination (recompute credits it for an income); local-first books the row
   * into it, typed from that account's side when the value is set to Account. Kept as each
   * runtime always did it: which rule such a row should follow is a separate decision.
   */
  noMeansOfPayment: 'credit-destination' | 'book-into-account';
  /** The account a row with none of its own books to (a bank file imported into one account). */
  defaultAccountId?: number | null;
  /**
   * The connection the rows come from: an external id matches a source of this connection only,
   * and a statement's rows each record one side. Absent: a file from the Import page.
   */
  source?: SourceConnection | null;
  /** The rows as the caller received them, each kept as its source's `raw_row`, by index. */
  rawRows?: ReadonlyArray<unknown> | null;
  /**
   * The line each row was read from, by index, where it is not the row itself: a bank statement's
   * own line, which an adapter turned into the row. Its cells make the row's raw fingerprint and
   * its source's `raw_row`. Absent, or null for a row: the row as received.
   */
  sourceRows?: ReadonlyArray<unknown> | null;
  /**
   * Each row's occurrence among the identical lines of its file, by index, for a caller that left
   * rows of the file out before sending (the Import page sends only the rows picked), so a row left
   * out does not shift another's. Absent: counted over the rows sent.
   */
  occurrences?: ReadonlyArray<unknown> | null;
  /**
   * For a bank statement's rows (`source.statement`): the account each row's statement is of, by
   * name, by index. A statement's transfer row names both accounts, and only this says which side
   * of the move the statement records. Absent, or empty for a row: the one account every income
   * and expense row of the import books to, when there is exactly one.
   */
  statementAccounts?: ReadonlyArray<unknown> | null;
  /**
   * The profile's transfer rules (keywords, own accounts, card fragments): a pair of an outflow and
   * an inflow whose text names one is signalled as a move (shared/transferLinks.ts). Absent: no
   * row carries that signal. A sub-account row finds its sub-account's account through them too.
   */
  transferRules?: TransferRuleSet | null;
  /**
   * The rule set's own wording for a move between a bank's pockets, vaults and wallets
   * (shared/bankImport/rulesSpec.ts subAccountPhrases). It applies to every row. A bank's default
   * wording (shared/bankImport/subAccounts.ts) applies to the rows of its statements
   * (`statementBanks`) and to the rows whose account names that bank, by its bank name or its own.
   */
  subAccountPhrases?: readonly string[] | null;
  /**
   * For a bank statement's rows: the bank whose adapter read each row's statement, by id, by index
   * (shared/bankImport/process.ts statementBanks). Absent, or empty for a row: the bank its account
   * names, if any.
   */
  statementBanks?: ReadonlyArray<unknown> | null;
  /**
   * For bank statements read together: which of the files each row is from, by index
   * (shared/bankImport/process.ts statementFiles). Each is judged on its own rows when one goes
   * into the wrong account (shared/otherAccount.ts). Absent: one statement per account.
   */
  statementFiles?: ReadonlyArray<unknown> | null;
  /**
   * For a bank statement's rows: the category the keyword rules gave each row, by index
   * (shared/bankImport/process.ts categoryGuesses). A row that still names that category has
   * none of its own: the import works one out or leaves it open (shared/filing/planFiling.ts).
   * '' where no rule matched, null where the category is the file's own.
   */
  categoryGuesses?: ReadonlyArray<unknown> | null;
  /**
   * The categories the person picked on the preview, by index (shared/filing/planFiling.ts
   * CategoryChoice); null for a row they left as it was.
   */
  categoryChoices?: ReadonlyArray<unknown> | null;
  /**
   * What the person taught on the preview beside their picks: words, rows moved from the
   * catch-all, Ask me (shared/filing/teach.ts `readTeachRequest`). The import writes it after its
   * rows; a preview reads nothing of it.
   */
  teach?: unknown;
  /**
   * The profile's keyword rules, for a row that no statement's reader has read: a sheet's blank
   * category. Absent: only the rows already filed say anything about it.
   */
  categoryRules?: CategoryRuleSet | null;
  /**
   * Which rows that look like a transaction the person added join it instead of coming in
   * (shared/joinedLines.ts readJoinsRequest): the pairs named by row and transaction id, while each
   * still holds; `sure` for every pair nothing speaks against; absent, none.
   */
  joins?: unknown;
  /**
   * Which rows changed in the sheet since an import brought them in change the transaction that is
   * there instead of coming in again (shared/editedRows.ts readEditsRequest): `sure` for every one
   * the rows show, from a caller that sends the sheet whole; the pairs named by row and source id,
   * while each still holds; absent, none.
   */
  edits?: unknown;
}

/**
 * A value's role in a sheet: an account, a category whose type follows its rows, or a category
 * of that type. The mapping step, a saved sheet's types and a profile's rule set all give roles
 * by name (`categoryTypes`).
 */
export type ImportRole = 'account' | 'category' | 'income' | 'expense';

/** How rows that do not say what they are get read. A rule set can switch each part. */
export interface ImportHandling {
  /**
   * A row whose Category names an account, paid from an account. `transfer`: an expense moves the
   * money into that account, and an income moves it from that account into the Means of Payment
   * (account beats Type). `category`: the Category is a category of that name, as the importer read
   * it before.
   */
  accountInCategory: 'transfer' | 'category';
  /** A Transfer row with a category on one side: read as an expense or income in it, or held. */
  transferWithCategory: 'reread' | 'hold';
  /** A category in Means of Payment and an account in Category: booked to the account, in it. */
  swappedColumns: 'reread' | 'as-written';
  /**
   * Two rows that look like one move recorded twice, once from each account (shared/
   * transferLinks.ts). `link`: a pair that is each other's only candidate within `linkWindowDays`
   * becomes one transfer with two sources, and the other candidates wait for review. `keep-both`:
   * both rows of every pair import, and the pairs are named. `keep-one`, the setting before
   * linking, is read as `link`.
   */
  mirroredMoves: 'link' | 'keep-both' | 'keep-one';
  /** Two rows at most this many days apart may link on their own. */
  linkWindowDays: number;
  /** Two rows at most this many days apart are offered for review (never less than the above). */
  reviewWindowDays: number;
  /** Pairs dated before this day (YYYY-MM-DD) never link on their own. Null: every pair may. */
  autoLinkFrom: string | null;
}

export const DEFAULT_IMPORT_HANDLING: ImportHandling = {
  accountInCategory: 'transfer',
  transferWithCategory: 'reread',
  swappedColumns: 'reread',
  mirroredMoves: 'link',
  linkWindowDays: DEFAULT_LINK_WINDOW_DAYS,
  reviewWindowDays: DEFAULT_REVIEW_WINDOW_DAYS,
  autoLinkFrom: null,
};

/** The settings that take one of a few words. */
export type ImportHandlingChoice =
  'accountInCategory' | 'transferWithCategory' | 'swappedColumns' | 'mirroredMoves';

/** The choices each of those takes. */
export const IMPORT_HANDLING_CHOICES: {
  readonly [K in ImportHandlingChoice]: ReadonlyArray<ImportHandling[K]>;
} = {
  accountInCategory: ['transfer', 'category'],
  transferWithCategory: ['reread', 'hold'],
  swappedColumns: ['reread', 'as-written'],
  mirroredMoves: ['link', 'keep-both', 'keep-one'],
};

/** Every handling setting, the choices first, then the link windows and the link-from date. */
export const IMPORT_HANDLING_SETTINGS: ReadonlyArray<keyof ImportHandling> = [
  'accountInCategory',
  'transferWithCategory',
  'swappedColumns',
  'mirroredMoves',
  'linkWindowDays',
  'reviewWindowDays',
  'autoLinkFrom',
];

/**
 * One handling setting as a request or a rule set gives it, read, or undefined when the value is not
 * one it takes. A choice is matched without case; a window is a whole number of days; the link-from
 * date is a day, YYYY-MM-DD, or empty or null to unset it.
 */
export function readImportHandlingSetting(
  setting: string,
  value: unknown
): ImportHandling[keyof ImportHandling] | undefined {
  if (setting === 'linkWindowDays' || setting === 'reviewWindowDays') {
    return readWindowDays(value) ?? undefined;
  }
  if (setting === 'autoLinkFrom') return readAutoLinkFrom(value);
  if (!Object.prototype.hasOwnProperty.call(IMPORT_HANDLING_CHOICES, setting)) return undefined;
  const choices = IMPORT_HANDLING_CHOICES[setting as ImportHandlingChoice] as readonly string[];
  const choice = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return choices.includes(choice) ? (choice as ImportHandling[keyof ImportHandling]) : undefined;
}

/** The parts of a request's or a rule set's handling the planner knows. Anything else is dropped. */
export function readImportHandling(value: unknown): Partial<ImportHandling> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const given = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const setting of IMPORT_HANDLING_SETTINGS) {
    if (!Object.prototype.hasOwnProperty.call(given, setting)) continue;
    const read = readImportHandlingSetting(setting, given[setting]);
    if (read !== undefined) out[setting] = read;
  }
  return out as Partial<ImportHandling>;
}

export type AccountRef = { id: number } | { planned: string };
export type CategoryRef = { id: number } | { make: string };
export type PersonRef = { id: number } | { make: string };

export interface PlannedPerson {
  name: string;
  key: string;
}

export interface PlannedAccount {
  /** As the mapping step spells it. */
  name: string;
  /** Lower case, trimmed: how rows refer to it. */
  key: string;
  type: AccountType;
  balance: number;
  /** The date given for it, else the day before its first row in the import (`startDates`). */
  balanceDate: string;
}

export interface PlannedCategory {
  name: string;
  key: string;
  type: 'income' | 'expense';
  /**
   * Made with "Exclude from totals & charts" on: a value set to Excluded from totals, a loan
   * category, or SUB_ACCOUNT_CATEGORY.
   */
  excludeFromTotals: boolean;
  /** Made with "Holds money lent or borrowed" on: a value set to `loan`. */
  holdsLoans: boolean;
}

export interface PlannedRow {
  index: number;
  type: 'income' | 'expense' | 'transfer';
  date: string;
  description: string;
  amount: number;
  amountLocal: number;
  exchangeRate: number;
  currency: string;
  account: AccountRef | null;
  transferAccount: AccountRef | null;
  category: CategoryRef | null;
  /** What the app filed the row under `category` by; null when the person or their sheet did. */
  filedBy: FiledBy | null;
  /** The Means of Payment cell as the sheet gave it. Stored, so a later import can match it. */
  meansOfPayment: string;
  beneficiary: string;
  payor: string;
  notes: string;
  /**
   * The day the money reached `transferAccount`, when it differs from `date`: set on a row that
   * links with another row of this import (`links`). Null otherwise.
   */
  transferDate: string | null;
  /** The source record the row gets, written with its transaction. */
  source: PlannedSource;
  /** The person a loan row names (null for non-loan rows, linked transfers, or unnamed loans). */
  person: PersonRef | null;
  /** The loan role for a loan row (`lent`, `borrowed`, `repaid`), or null for non-loan rows. */
  loanRole: LoanRole | null;
}

/** A new row's source record, as both runtimes write it (shared/transactionSources.ts). */
export interface PlannedSource {
  side: SourceSide;
  externalId: string | null;
  state: SourceState | null;
  /** The date the row was read as: its key's date. */
  postedDate: string;
  /** The amount as the row gave it, sign included. */
  rawAmount: number;
  /** The currency the row was read in. */
  rawCurrency: string;
  rawDescription: string;
  /** The Means of Payment cell. */
  rawAccount: string;
  rawCounterparty: string;
  /** The Type and Category cells, as given: what unlink reads the row from again. */
  rawType: string;
  rawCategory: string;
  /** The row's cells as JSON. */
  rawRow: string;
  /** The raw fingerprint of those cells (rawFingerprint); null when the row came with none. */
  rawFingerprint: string | null;
  /** Which copy of identical lines in its file the row is, from 1. */
  occurrence: number | null;
  /** The row's place among the rows the import was sent, from 1. */
  rowNumber: number;
}

/**
 * A source an incoming row changes rather than adding a row: a pending row that booked, or one a
 * reverted row says never went through.
 */
export interface PlannedSourceUpdate {
  /** The incoming row, as an index into the rows. */
  index: number;
  sourceId: number;
  state: SourceState;
  /** Set when the source has none and the row's connection is the source's own. */
  externalId: string | null;
  postedDate: string;
  rawAmount: number;
  rawCurrency: string;
  rawDescription: string;
  rawAccount: string;
  rawCounterparty: string;
  rawType: string;
  rawCategory: string;
  /**
   * The row's cells as JSON. Null, with the other party, Type and Category empty, when the source
   * is a deleted row's tombstone: it keeps only what matching reads (TOMBSTONE_CLEARED).
   */
  rawRow: string | null;
  rawFingerprint: string | null;
  occurrence: number | null;
  /**
   * For a booked row whose source still has its transaction: that transaction's new date and
   * amounts. Null otherwise.
   */
  transaction: {
    id: number;
    date: string;
    amount: number;
    amountLocal: number;
    exchangeRate: number;
  } | null;
}

/** A transaction an incoming row says was reverted: listed for the person, never deleted. */
export interface ImportRevertedRow {
  /** The incoming row, as an index into the rows. */
  index: number;
  transactionId: number;
}

/** A row a link or a review names: an incoming row of this import, or a stored transaction. */
export type LinkRowRef = { index: number } | { transactionId: number; sourceId: number };

/** The move a link or a review proposes. Accounts this import creates are named by key. */
export interface PlannedTransferProposal {
  from: AccountRef | null;
  to: AccountRef | null;
  amount: number;
  currency: string;
  /** The day the money left `from`. */
  date: string;
  /** The day it reached `to`, when that differs; else null. */
  transferDate: string | null;
  description: string;
}

/** A FiledMark whose time is the import's own when `at` is null. */
export interface PlannedFiled {
  by: FiledBy;
  at: string | null;
}

/**
 * A stored row's values before linking changed them: undo and unlink put back each one that still
 * reads as linking left it.
 */
export interface LinkRestore {
  type: string;
  account: AccountRef | null;
  transferAccount: AccountRef | null;
  /** A stored row's category. */
  categoryId: number | null;
  /** This import's own row's category, by name: the runtime finds its id when it writes. */
  categoryName: string;
  /** What the app filed the row by under it, a row of this import `at` null: when it runs. */
  filed: PlannedFiled | null;
  date: string;
  transferDate: string | null;
  description: string;
  notes: string;
  /** The labelled line linking added to the notes, if it added one. */
  noteLine: string | null;
}

/**
 * An incoming row whose move is already recorded by the kept row: it is not inserted, and its source
 * record joins the kept transaction with its own side.
 */
export interface PlannedLink {
  /** The incoming row that is not inserted. */
  index: number;
  /** The row the pair becomes: one this import inserts, or a stored transaction. */
  kept: LinkRowRef;
  shape: 'a' | 'b';
  /** The incoming row's source, as it would have been written with its own row. */
  source: PlannedSource;
  proposal: PlannedTransferProposal;
  /**
   * A stored kept row's fields after linking. Null when the kept row is one of this import's, whose
   * planned row already reads as linked.
   */
  update: {
    id: number;
    type: 'transfer';
    account: AccountRef;
    transferAccount: AccountRef;
    date: string;
    transferDate: string | null;
    description: string;
    notes: string;
  } | null;
  /** The kept row's values before linking (for this import's own row: as it would have read). */
  restore: LinkRestore;
  /** The category the incoming row would have had, for unlinking to put back. */
  second: { categoryId: number | null; categoryName: string; filed: PlannedFiled | null };
  detail: PlannedPairDetail;
}

/**
 * What a review item or a linked pair records besides its proposal (shared/transferReviews.ts
 * TransferReviewDetail, with accounts this import creates named by key).
 */
export interface PlannedPairDetail {
  /** Why the pair waits, by code: none for a pair that linked. */
  reasons: TransferReviewReason[];
  /** Days between the two rows. */
  gap: number;
  shape: 'a' | 'b' | 'c';
  /** Both rows read the whole move (shape b, and every card top-up). */
  bothMoves: boolean;
  /** The leg the second row records: the money leaving, or arriving. */
  secondLeg: 'from' | 'to';
  /** The second row is a line of one account's statement: its note label says so. */
  secondStatement: boolean;
  /** For a card top-up: the account the first row names as the destination, then the second's. */
  destinations: Array<AccountRef | null>;
}

/**
 * A pair that may be one move: both rows import as they are, and the pair waits for a person. Or,
 * kind `waiting`, one sub-account row that found no move that funded it: it imports under
 * SUB_ACCOUNT_CATEGORY and waits for that move, or for an account for its sub-account.
 */
export interface PlannedReview {
  kind: 'pair' | 'card_wallet' | 'waiting';
  /** The row PR 2's order keeps, then the other. */
  first: LinkRowRef;
  /** Null for a `waiting` item: there is no other row yet. */
  second: LinkRowRef | null;
  /** Why it waits, in words. */
  reason: string;
  proposal: PlannedTransferProposal;
  detail: PlannedPairDetail;
}

export type ImportIssueKind =
  | 'expense_in_income_category'
  | 'expense_into_account'
  | 'income_from_account'
  | 'transfer_to_category'
  | 'transfer_from_category'
  | 'refund_swapped'
  | 'swapped_columns'
  | 'resolution_changed'
  | 'unknown_account'
  | 'mirrored_move'
  | 'transfer_review'
  | 'deleted_before'
  | 'pending_booked'
  | 'reverted'
  | 'look_alike'
  | 'joined'
  | 'join_lost'
  | 'row_edited'
  | 'edit_checked'
  | 'edit_kept'
  | 'edit_transfer'
  | 'other_account'
  | 'sub_account_move'
  | 'sub_account_held'
  | 'excluded_counted'
  | 'loan_not_marked'
  | 'unnamed_loan_rows';

/**
 * Rows read differently from what their Type column says, and notes about the import. Rows held
 * back stay in `skipped_items` and per-row changes in `warnings`, as before.
 */
export type ImportIssueGroup = 'read_differently' | 'mirrored' | 'notes';

export interface ImportIssue {
  kind: ImportIssueKind;
  group: ImportIssueGroup;
  /** The rows it is about, as indices into the request's rows. */
  rows: number[];
  /** The values it names, as the sheet spells them. */
  names: string[];
  message: string;
  /** For `mirrored_move`: each pair of rows, in the sheet's order. */
  pairs?: ImportMirrorPair[];
  /** For `excluded_counted`: the profile's category the rows file under, which counts in totals. */
  category?: { id: number; name: string };
  /** For `excluded_counted`: what turns the category's switch on, through the category route. */
  action?: ImportIssueAction;
}

/**
 * A change a finding offers, made through an existing route: the Import page's button sends it, and
 * an API or MCP caller can send the same request.
 */
export interface ImportIssueAction {
  /** The button's words. */
  label: string;
  method: 'PUT';
  path: string;
  body: Record<string, unknown>;
}

/** The words of the button that turns a category's "Exclude from totals & charts" on. */
export const TURN_EXCLUDED_ON = 'Turn it on';

/** The action that turns `categoryId`'s "Exclude from totals & charts" on (PUT /api/categories/:id). */
export function excludeCategoryAction(categoryId: number): ImportIssueAction {
  return {
    label: TURN_EXCLUDED_ON,
    method: 'PUT',
    path: `/api/categories/${categoryId}`,
    body: { exclude_from_totals: true },
  };
}

/** The action that turns `categoryId`'s "Holds money lent or borrowed" on (PUT /api/categories/:id). */
export function markLoanCategoryAction(categoryId: number): ImportIssueAction {
  return {
    label: TURN_EXCLUDED_ON,
    method: 'PUT',
    path: `/api/categories/${categoryId}`,
    body: { holds_loans: true, exclude_from_totals: true },
  };
}

/** Two rows that look like one move between two accounts, recorded once from each account. */
export interface ImportMirrorPair {
  /** The row the pair becomes, as an index into the rows; null when it is a stored transaction. */
  kept: number | null;
  /** The stored transaction the pair becomes, when the kept row is already in the app. */
  keptTransactionId: number | null;
  /** The other row: its source joins the kept row, which is all of it that is stored. */
  other: number;
  /** The kept row is already in the app, so the other row is a second record of a stored move. */
  keptInApp: boolean;
  /** The accounts the money moves from and to, as the profile or the mapping step names them. */
  from: string;
  to: string;
  amount: number;
  currency: string;
  /** Each row's date, YYYY-MM-DD. */
  keptDate: string;
  otherDate: string;
  /** The day the money reached `to`, when that differs from the day it left; else null. */
  transferDate: string | null;
}

/**
 * A row dated inside a checked period (L4a): not imported. Its source is written as `held`, with
 * no transaction, and it waits at the checks it would change for the person to import it anyway or
 * skip it (shared/checkedPeriod.ts).
 */
export interface PlannedCheckedRow {
  index: number;
  /** The row's source record, written as held. */
  source: PlannedSource;
  /** The anchor of each checked period one of its effects lands in, in the order of its effects. */
  checks: Array<{ account_id: number; as_of_date: string }>;
  /** The row's cells by field, as the mapping read them. */
  row: ImportRowFields;
  type: 'income' | 'expense' | 'transfer';
  accountId: number | null;
  transferAccountId: number | null;
  amount: number;
  currency: string;
  date: string;
  description: string;
  /** The category the person picked for it, by name (`categoryChoices`). */
  choice: CategoryChoice | null;
  /**
   * Its value in the base currency: null when it is in another currency and gave no Amount
   * (local), so its effect on the account's balance isn't known (shared/waitingQuestion.ts).
   */
  amountLocal: number | null;
  /** The id of a transaction already here that it may be (heldRowTwins), or null for none. */
  twin: number | null;
}

/** What a line of a sheet says, as a preview shows the line before and after a change. */
export interface EditedLine {
  date: string;
  description: string;
  amount: number;
  currency: string;
  account: string;
}

/** The columns an edited row can change in its transaction. */
export interface RowEditChange {
  date?: string;
  description?: string;
  amount?: number;
  amount_local?: number;
  exchange_rate?: number;
  account_id?: number;
  means_of_payment?: string | null;
}

/** Why a transaction keeps what it says though its row changed in the sheet. */
export type EditKept =
  /** A balance check covers its day, and the change would move the check. */
  | 'check'
  /** It says something else by now: the person changed it here. */
  | 'here'
  /** It is a transfer another row or another profile records as well. */
  | 'transfer';

/** A row changed in the sheet since an import brought it in (shared/editedRows.ts). */
export interface PlannedRowEdit {
  index: number;
  sourceId: number;
  transactionId: number;
  /** The one thing that changed. */
  changed: EditedPart;
  was: EditedLine;
  line: EditedLine;
  /** The row's own cells, which its source takes in place of the line it replaced. */
  source: PlannedSource;
  /** What the transaction takes. Null when it keeps what it says. */
  change: RowEditChange | null;
  /** Why it keeps it; null when it takes the change, or says the same already. */
  kept: EditKept | null;
}

/** A row that joins a transaction already here (shared/joinedLines.ts): not inserted. */
export interface PlannedJoin {
  index: number;
  transactionId: number;
  /** The row's source, written onto that transaction. */
  source: PlannedSource;
  /** The category the row would have had by itself, for Separate to give it back. */
  second: { categoryId: number | null; categoryName: string; filed: PlannedFiled | null };
  line: { date: string; description: string; amount: number; currency: string };
  /**
   * The category the joined row takes: the line's, when it says more than a keyword and the row's
   * own says nothing (none, the catch-all, the app's keyword guess), or when the person said the
   * line's and the app worked out the row's. Null when the row keeps its own.
   */
  fill: {
    categoryId: number;
    filed: PlannedFiled | null;
    /** What the row had: given back by Separate and undo while the row still has the new one. */
    before: { categoryId: number | null; filed: FiledMark | null };
  } | null;
}

/** A row and the transaction it looks like, as the preview offers them. */
export interface PlannedJoinPair {
  index: number;
  transactionId: number;
  /** Nothing speaks against joining them. */
  sure: boolean;
  joined: boolean;
  line: { date: string; description: string; amount: number; currency: string };
  transaction: {
    date: string;
    description: string;
    categoryId: number | null;
    category: string | null;
    /** The category the row takes from the line, when its own says nothing. */
    filled: { categoryId: number; category: string; filedBy: FiledBy | null } | null;
  };
}

export interface ImportAccountError {
  name: string;
  kind: 'balance' | 'type';
  field: string;
  reason: string;
}

export interface ImportPlan {
  /** Starting balances or account types that cannot be used: nothing may be written. */
  accountErrors: ImportAccountError[];
  /** The accounts the import creates. */
  accounts: PlannedAccount[];
  /** The categories the import creates: the new ones the person approved. */
  categories: PlannedCategory[];
  /** Every category the import would make, approved or not: the preview asks about these. */
  newCategories: string[];
  /** The rows the import works out a category for, with its answer and offers (shared/filing). */
  filing: ImportFiling;
  /**
   * What the person taught on the preview, written after the rows (shared/filing/teach.ts): the
   * entries, each with the category its row is written under, and the stored rows a word moves
   * from the catch-all. Empty for a preview.
   */
  teaching: {
    entries: {
      match: RememberedMatch;
      pattern: string;
      direction: 'expense' | 'income';
      action: RememberedAction;
      category: CategoryRef | null;
      text: string;
    }[];
    moves: { word: string; category: CategoryRef; rows: { id: number; from: number }[] }[];
  };
  /** The income and expense rows that come in without a category. */
  withoutCategory: number;
  /** New people created by surviving loan rows (never created by duplicates or linked transfers). */
  people: PlannedPerson[];
  /** Count of surviving loan rows with no person name ("Not named yet"). */
  unnamedLoanRows: number;
  rows: PlannedRow[];
  skipped: Array<{ index: number; reason: string; label?: string }>;
  rowWarnings: ImportRowWarning[];
  notes: ImportNote[];
  duplicates: number[];
  /** Incoming rows that are a second record of a move: each joins its kept row (`links`). */
  linked: number[];
  /** What linking writes: each row in `linked`, its kept row and the source it adds. */
  links: PlannedLink[];
  /** Pairs that wait for a person. Both rows of each are imported or already stored. */
  reviews: PlannedReview[];
  /** Sources the rows change instead of adding rows: pending rows that booked, reverted ones. */
  sourceUpdates: PlannedSourceUpdate[];
  /**
   * Rows changed in the sheet since an import brought them in: each is the transaction it became.
   * One whose transaction keeps what it says is counted in `duplicates` too.
   */
  edits: PlannedRowEdit[];
  /** Rows that join a transaction the person added: each becomes one of its sources. */
  joins: PlannedJoin[];
  /** Every row that looks like a transaction here, with the one it looks like. */
  joinPairs: PlannedJoinPair[];
  /** Pairs the request named that no longer hold: those rows come in as their own. */
  joinLost: Array<{ index: number; transactionId: number }>;
  /** Rows dated inside a checked period: they wait at a balance check instead (L4a). */
  checkedPeriod: PlannedCheckedRow[];
  /**
   * Rows that match a row an earlier import left waiting at a balance check: they wait already,
   * once, and are counted in `duplicates` too.
   */
  alreadyWaiting: number[];
  /** Rows that booked a pending transaction already in the app, as indices. */
  booked: number[];
  /** Transactions a reverted row names, for the person to remove. Nothing deletes them. */
  reverted: ImportRevertedRow[];
  issues: ImportIssue[];
  /** The handling the rows were read with: the request's, the rule set's, then the defaults. */
  handling: ImportHandling;
  /** Every Category and Means of Payment value of a readable row, lower case. */
  namesInRows: Set<string>;
  /**
   * The start date an account takes when the import gives it none, by name in lower case: the day
   * before the first row that books into or from it (owner decision 6, 13 Dec 2026), so its
   * starting balance comes before its rows rather than on the import day after them. A name no row
   * books with is not here: its account starts on the import day. The accounts the import creates
   * take it, and both runtimes give it to an unused account they give a starting balance.
   */
  startDates: Map<string, string>;
}

const text = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
};

const keyOf = (value: unknown): string => text(value).trim().toLowerCase();

/** A category's "Exclude from totals & charts", as either runtime stores it. */
const excludedFlag = (flag: unknown): boolean => flag === true || flag === 1 || flag === '1';

/** The worker's and the browser's normalizeCurrencyCode, which are the same function. */
const currencyOf = sourceCurrencyOf;

/** Two amounts, the same to the cent. */
const sameCents = (a: number, b: number): boolean => Math.round(a * 100) === Math.round(b * 100);

const LEADING_DATE = /^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4})/;

/** The date a row's label quotes: the cell as the sheet shows it when it reads as a date there. */
function labelDate(raw: unknown, read: string): string {
  const cell = text(raw).trim();
  if (LEADING_DATE.test(cell)) return cell;
  return read || cell;
}

const MONEY_OUT = /expense|debit|spent/;
const MONEY_IN = /income|credit|received/;

/**
 * A row's type: its Type column; then a negative amount is money out, unless the Type column says
 * money came in or the rule set or the person chose the role of the row's category (`chosen`);
 * then the type its category is set to; then its amount's sign.
 *
 * Map columns sets a type for every name, most of them by default (shared/importCategoryTypes.ts),
 * and that default beat the sign: on a sheet with no Type column, a present of -30 under Gifts, a
 * default Income name, came in as income of 30. A positive amount still takes its category's type,
 * as an unsigned sheet needs: 12.00 under Pharmacy is an expense.
 */
function typeOfRow(
  rawType: string,
  categoryType: string | undefined,
  amount: number,
  chosen: boolean
): 'income' | 'expense' | 'transfer' {
  if (rawType === 'income' || rawType === 'expense' || rawType === 'transfer') return rawType;
  if (amount < 0 && !chosen && !MONEY_IN.test(rawType)) return 'expense';
  if (categoryType === 'income' || categoryType === 'expense') return categoryType;
  if (amount < 0 || MONEY_OUT.test(rawType)) return 'expense';
  if (amount > 0 || MONEY_IN.test(rawType)) return 'income';
  return 'expense';
}

const dedupKey = (...parts: string[]): string => parts.join('\x00');

/** The ISO date of the day before `iso`, or '' when there is no date to go by. */
function dayBefore(iso: string | undefined): string {
  return iso ? addDays(iso, -1) : '';
}

function listOf(names: readonly string[]): string {
  const shown = names.slice(0, 3);
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(', ')} and ${more} more`;
  if (shown.length <= 1) return shown[0] ?? '';
  return `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}

/** The sentence an issue shows. Counted rows, the values involved, and what the import does. */
export function importIssueMessage(
  kind: ImportIssueKind,
  rows: number,
  names: readonly string[],
  preview: boolean,
  /**
   * For `mirrored_move`: how many pairs, whether each became one transfer, and the link window.
   * For `transfer_review`: how many pairs wait.
   */
  pairing: { pairs: number; linked: boolean; windowDays: number } = {
    pairs: 0,
    linked: false,
    windowDays: DEFAULT_LINK_WINDOW_DAYS,
  },
  /** For `other_account`: how many rows its statement has. */
  of = rows
): string {
  const one = rows === 1;
  const list = listOf(names);
  const single = names.length === 1;
  const has = one ? 'has' : 'have';
  const its = one ? 'its' : 'their';
  const imports = preview
    ? one
      ? 'it imports'
      : 'they import'
    : one
      ? 'it was imported'
      : 'they were imported';
  const n = `${rows} ${one ? 'row' : 'rows'}`;
  switch (kind) {
    case 'expense_in_income_category': {
      const where = single ? `${list}, an income category` : `${list}, which are income categories`;
      const instead = `To give ${one ? 'it' : 'them'} ${single ? 'an expense category' : 'expense categories'} instead`;
      return preview
        ? `${rows} Expense ${one ? 'row files' : 'rows file'} under ${where}. ${instead}, set ${list} to Expense in the mapping step.`
        : `${rows} Expense ${one ? 'row was' : 'rows were'} filed under ${where}. ${instead}, delete this import under Recent imports and import again with ${list} set to Expense in the mapping step.`;
    }
    case 'expense_into_account':
      return `${rows} Expense ${one ? 'row' : 'rows'} ${has} an account as ${its} Category (${list}), so ${imports} as ${one ? 'a transfer' : 'transfers'} from the Means of Payment into that account.`;
    case 'income_from_account':
      return `${rows} Income ${one ? 'row' : 'rows'} ${has} an account as ${its} Category (${list}), so ${imports} as ${one ? 'a transfer' : 'transfers'} from that account into the Means of Payment.`;
    case 'transfer_to_category':
      return `${rows} Transfer ${one ? 'row goes' : 'rows go'} to ${list}, which ${single ? 'is a category' : 'are categories'}, not ${single ? 'an account' : 'accounts'}, so ${imports} as ${one ? 'an expense' : 'expenses'} in that category.`;
    case 'transfer_from_category':
      return `${rows} Transfer ${one ? 'row comes' : 'rows come'} from ${list}, which ${single ? 'is a category' : 'are categories'}, not ${single ? 'an account' : 'accounts'}, so ${imports} as income in that category.`;
    case 'refund_swapped':
      return `${rows} Income ${one ? 'row' : 'rows'} ${has} a category in Means of Payment (${list}) and an account in Category, so ${imports} as income into that account, in that category.`;
    case 'swapped_columns':
      return `${rows} Expense ${one ? 'row' : 'rows'} ${has} a category in Means of Payment (${list}) and an account in Category, so ${imports} as ${one ? 'an expense' : 'expenses'} from that account, in that category.`;
    case 'resolution_changed':
      // Edited by the person since, or read another way by an older importer. Deleting the import it
      // came from would undo every other row of it, so the way to change one is to edit it.
      return `${n} ${one ? 'is' : 'are'} here already under another type or account than this import reads, and ${one ? 'stays as it is' : 'stay as they are'}. To change ${one ? 'it, edit it' : 'them, edit them'} in Transactions.`;
    case 'deleted_before':
      // Deleted one at a time or with a selection: the sources stay, marked deleted, and Import
      // again on the Import page (restore_deleted_sources on the MCP server) is the way back that
      // keeps the rest of the import. Delete all transactions keeps none, so its rows come back.
      return `${n} ${one ? 'was' : 'were'} imported before and then deleted, so ${one ? 'it stays' : 'they stay'} out. To bring ${one ? 'it' : 'them'} back, choose Import again under ${DELETED_ROWS.list} on the Import page (restore_deleted_sources on the MCP server), or delete the import ${one ? 'it' : 'they'} came from under Recent imports, then import again.`;
    case 'look_alike': {
      const what = `${n} ${one ? 'looks like a transaction' : 'look like transactions'} you already ${preview ? 'have' : 'had'}${names.length > 0 ? ` (${list})` : ''}: same account and amount, at most ${LOOK_ALIKE_DAYS} days apart.`;
      const twice = `${one ? 'it counts' : 'they count'} twice`;
      if (preview)
        return `${what} Untick ${one ? 'it if it is' : 'the ones that are'} the same payment, or ${twice}.`;
      return `${what} If ${one ? 'it is the same payment, delete one of the two' : 'they are the same payments, delete one of each pair'} in Transactions, or ${twice}.`;
    }
    case 'joined':
      return preview
        ? `${n} ${one ? 'joins a payment' : 'join payments'} you added${names.length > 0 ? ` (${list})` : ''}.`
        : `${n} joined ${one ? 'a payment' : 'payments'} you added${names.length > 0 ? ` (${list})` : ''}.`;
    case 'join_lost':
      return `${n} ${preview ? (one ? 'comes' : 'come') : 'came'} in as ${its} own: the ${one ? 'payment it was' : 'payments they were'} to join changed or ${one ? 'is' : 'are'} gone.`;
    case 'row_edited':
      return `${n} changed in your sheet since ${one ? 'it was' : 'they were'} imported${names.length > 0 ? ` (${list})` : ''}: ${one ? 'its transaction' : 'their transactions'} ${preview ? (one ? 'takes' : 'take') : 'took'} the change.`;
    case 'edit_checked':
      return `${n} changed in your sheet${names.length > 0 ? ` (${list})` : ''} on days a balance check covers, so ${one ? 'its transaction stays' : 'their transactions stay'} as ${one ? 'it is' : 'they are'}. To change ${one ? 'it, edit it' : 'them, edit them'} in Transactions.`;
    case 'edit_kept':
      return `${n} changed in your sheet${names.length > 0 ? ` (${list})` : ''}, and ${one ? 'its transaction' : 'their transactions'} here changed too: ${one ? 'it stays as it is' : 'they stay as they are'}.`;
    case 'edit_transfer':
      return `${n} changed in your sheet${names.length > 0 ? ` (${list})` : ''}, and ${one ? 'is one side of a transfer, which stays as it is' : 'are sides of transfers, which stay as they are'}. To change ${one ? 'it, edit it' : 'them, edit them'} in Transactions.`;
    case 'other_account': {
      const [other, picked] = names;
      const what = `${rows} of the ${of} rows in a statement for ${picked} ${preview ? 'are' : 'were'} in ${other} already, with the same dates and amounts. If it belongs to ${other},`;
      return preview
        ? `${what} import it there instead.`
        : `${what} delete this import under Recent Imports and import it there.`;
    }
    case 'pending_booked':
      return preview
        ? `${n} ${one ? 'books a pending payment' : 'book pending payments'} already in the app, so ${one ? 'that transaction takes its' : 'those transactions take their'} booked date and amount instead of a second copy.`
        : `${n} booked ${one ? 'a pending payment' : 'pending payments'} already in the app, so ${one ? 'that transaction took its' : 'those transactions took their'} booked date and amount instead of a second copy.`;
    case 'reverted':
      return `${n} ${one ? 'says a pending payment was' : 'say pending payments were'} reverted. ${one ? 'Its transaction is' : 'Their transactions are'} still in the app: delete ${one ? 'it' : 'them'} if the money never moved.`;
    case 'unknown_account':
      return `${n} ${has} ${list} as ${its} Means of Payment, which ${single ? 'is not an account' : 'are not accounts'}, so ${imports} with no account. To create ${single ? 'it' : 'them'}, set ${list} to Account in the mapping step.`;
    case 'mirrored_move': {
      const onePair = pairing.pairs === 1;
      const days = `${pairing.windowDays} ${pairing.windowDays === 1 ? 'day' : 'days'}`;
      const found = `${pairing.pairs} ${onePair ? 'move was' : 'moves were'} recorded twice, once from each account (${list}): same accounts, same amount, dates at most ${days} apart.`;
      if (pairing.linked) {
        if (preview) {
          return onePair
            ? `${found} The two rows import as one transfer, and both keep their source.`
            : `${found} Each pair imports as one transfer, and every row keeps its source.`;
        }
        return onePair
          ? `${found} The two rows were linked into one transfer, and both kept their source.`
          : `${found} Each pair was linked into one transfer, and every row kept its source.`;
      }
      if (preview) {
        return onePair
          ? `${found} Both rows import, so the move counts twice. To count it once, link the pair.`
          : `${found} Both rows of each pair import, so each of these moves counts twice. To count each once, link the pairs.`;
      }
      return onePair
        ? `${found} Both rows were imported, so the move counts twice. To fix it, delete this import under Recent imports and import again linking the pair.`
        : `${found} Both rows of each pair were imported, so each of these moves counts twice. To fix it, delete this import under Recent imports and import again linking the pairs.`;
    }
    case 'sub_account_move':
      return `${rows} ${one ? 'row moves' : 'rows move'} money between a bank account and ${single ? 'its sub-account' : 'its sub-accounts'} (${list}), such as a pocket or a vault, so ${imports} as ${one ? 'a transfer' : 'transfers'}, not as income or spending.`;
    case 'sub_account_held': {
      const filed = preview
        ? `${one ? 'It imports' : 'They import'}`
        : `${one ? 'It was imported' : 'They were imported'}`;
      return `${rows} ${one ? 'row moves' : 'rows move'} money to or from a sub-account of ${list}, such as a pocket or a vault, that you have no account for. ${filed} under ${SUB_ACCOUNT_CATEGORY}, kept out of your totals, and ${one ? 'waits' : 'wait'} in the transfers to check for the move that funded ${one ? 'it' : 'them'}. To book ${one ? 'it as a transfer' : 'them as transfers'}, add an account for the sub-account with the name the row uses, or map the row's wording to an account under Transfer rules.`;
    }
    case 'excluded_counted':
      return preview
        ? `${n} ${one ? 'files' : 'file'} under ${list}, which is set to Excluded from totals here, but that category counts in your totals and charts. The import does not change it: turn on Exclude from totals & charts for ${list} to keep ${one ? 'it' : 'them'} out.`
        : `${n} ${one ? 'was' : 'were'} filed under ${list}, which was set to Excluded from totals, but that category counts in your totals and charts. The import did not change it: turn on Exclude from totals & charts for ${list} to keep ${one ? 'it' : 'them'} out.`;
    case 'loan_not_marked':
      return preview
        ? `${n} ${one ? 'files' : 'file'} under ${list}, which is set to Money lent or borrowed here, but that category does not hold loans yet. The import does not change it: turn on Holds money lent or borrowed for ${list} to track ${one ? 'it' : 'them'} in Who owes whom.`
        : `${n} ${one ? 'was' : 'were'} filed under ${list}, which was set to Money lent or borrowed, but that category does not hold loans yet. The import did not change it: turn on Holds money lent or borrowed for ${list} to track ${one ? 'it' : 'them'} in Who owes whom.`;
    case 'unnamed_loan_rows':
      return one
        ? '1 loan row has no name yet. Name it in Who owes whom.'
        : `${rows} loan rows have no name yet. Name them in Who owes whom.`;
    case 'transfer_review': {
      const onePair = pairing.pairs === 1;
      const what = `${pairing.pairs} ${onePair ? 'pair of rows' : 'pairs of rows'} may be one move recorded twice, but not surely enough to link on ${onePair ? 'its' : 'their'} own.`;
      return preview
        ? `${what} The rows import as they are, and ${onePair ? 'the pair waits' : 'the pairs wait'} in the transfers to check.`
        : `${what} The rows were imported as they are, and ${onePair ? 'the pair waits' : 'the pairs wait'} in the transfers to check.`;
    }
  }
}

/** What the person is told of a transaction that keeps what it says though its row changed. */
const KEPT_NOTE: Record<EditKept, ImportIssueKind> = {
  check: 'edit_checked',
  here: 'edit_kept',
  transfer: 'edit_transfer',
};

const ISSUE_GROUP: Record<ImportIssueKind, ImportIssueGroup> = {
  expense_in_income_category: 'notes',
  expense_into_account: 'read_differently',
  income_from_account: 'read_differently',
  transfer_to_category: 'read_differently',
  transfer_from_category: 'read_differently',
  refund_swapped: 'read_differently',
  swapped_columns: 'read_differently',
  resolution_changed: 'notes',
  unknown_account: 'notes',
  mirrored_move: 'mirrored',
  transfer_review: 'notes',
  deleted_before: 'notes',
  pending_booked: 'notes',
  reverted: 'notes',
  look_alike: 'notes',
  joined: 'notes',
  join_lost: 'notes',
  row_edited: 'notes',
  edit_checked: 'notes',
  edit_kept: 'notes',
  edit_transfer: 'notes',
  other_account: 'notes',
  sub_account_move: 'read_differently',
  sub_account_held: 'read_differently',
  excluded_counted: 'notes',
  loan_not_marked: 'notes',
  unnamed_loan_rows: 'notes',
};

interface ReadableRow {
  index: number;
  row: ImportRowFields;
  label: string;
  date: string;
  description: string;
  amountRaw: number;
  amount: number;
  amountLocal: number;
  exchangeRate: number;
  currency: string;
  rawType: string;
  mopRaw: string;
  catRaw: string;
  mop: string;
  cat: string;
  /** The row's External ID cell, or null. */
  externalId: string | null;
  /** The row's State cell as a state, or null when it gives none. */
  state: SourceState | null;
}

interface ResolvedRow extends ReadableRow {
  type: 'income' | 'expense' | 'transfer';
  account: string | null;
  transferAccount: string | null;
  accountId: number | null;
  transferAccountId: number | null;
  categoryName: string;
  /** Whether a missing category of that name may be made for the row. */
  mayCreate: boolean;
  issue: ImportIssueKind | null;
  issueName: string;
  /** Its Category is set to Account but names no account: the note about that applies. */
  markedCategory: boolean;
  unknownMop: string;
  /** The move between two accounts the row records, if it records one: account ids, from and to. */
  moveFrom: number | null;
  moveTo: number | null;
  /**
   * A sub-account row with no account for its sub-account: it files under SUB_ACCOUNT_CATEGORY and
   * goes to the matcher as one leg of a move.
   */
  held: boolean;
}

interface Entry {
  stored: ExistingImportTransaction;
  amount: number;
  used: boolean;
}

/** A stored source, as duplicate matching reads it. */
interface SourceEntry {
  id: number;
  stored: ExistingImportSource;
  /** The transaction it names; null once deleted. */
  transactionId: number | null;
  /** That transaction, while it is in the app. */
  transaction: ExistingImportTransaction | null;
  /** A deleted row's tombstone: an update keeps it minimal (TOMBSTONE_CLEARED). */
  deleted: boolean;
  /** A row waiting at a balance check (L4a): matched once, never imported or updated here. */
  held: boolean;
  connection: string;
  externalId: string | null;
  /** The raw fingerprint and occurrence, both or neither. */
  fingerprint: string | null;
  occurrence: number | null;
  state: SourceState | null;
  key: string;
  amount: number;
  date: string;
  description: string;
  currency: string;
  mop: string;
  used: boolean;
}

/** A stored source's raw fingerprint and occurrence, both or neither. */
function storedRaw(source: ExistingImportSource): {
  fingerprint: string | null;
  occurrence: number | null;
} {
  const fingerprint =
    typeof source.raw_fingerprint === 'string' && source.raw_fingerprint !== ''
      ? source.raw_fingerprint
      : null;
  const occurrence = Number(source.occurrence);
  return fingerprint !== null && Number.isSafeInteger(occurrence) && occurrence > 0
    ? { fingerprint, occurrence }
    : { fingerprint: null, occurrence: null };
}

/** Why a reverted row is not imported when the app holds nothing it reverts. */
export const REVERTED_WITHOUT_PENDING =
  'This row says the payment was reverted, and the app has no pending payment it reverts, so it was not imported.';

export function planImport(
  rows: ReadonlyArray<ImportRowFields>,
  catalog: ImportCatalog,
  options: ImportPlanOptions
): ImportPlan {
  const { today, defaultCurrency, preview } = options;
  const handling: ImportHandling = { ...DEFAULT_IMPORT_HANDLING, ...(options.handling ?? {}) };
  // Keeping one row of each pair, the setting before linking, is linking now: the other row's
  // source joins the kept row instead of being dropped with its text, date and identity.
  if (handling.mirroredMoves === 'keep-one') handling.mirroredMoves = 'link';

  // Names match without case or surrounding spaces. The first spelling of a name is its name.
  const typing = new Map<string, { name: string; type: string }>();
  for (const [name, type] of Object.entries(options.categoryTypes ?? {})) {
    const key = keyOf(name);
    if (key && !typing.has(key)) typing.set(key, { name: name.trim(), type: text(type) });
  }
  // A name the rule set calls excluded or loan keeps that role wherever the request does not type
  // it: the Import page and a Sync type every value, so their choice stands, and an import that
  // sends no types for it (the v1 API, the MCP's statement import) keeps the rule set's.
  for (const [name, role] of Object.entries(options.ruleRoles ?? {})) {
    const key = keyOf(name);
    const r = keyOf(role);
    if (key && (r === 'excluded' || r === 'loan') && !typing.has(key)) {
      typing.set(key, { name: name.trim(), type: r });
    }
  }
  const typeOf = (key: string): string | undefined => typing.get(key)?.type;
  const byName = (map: Readonly<Record<string, unknown>> | null | undefined) => {
    const out = new Map<string, unknown>();
    for (const [name, value] of Object.entries(map ?? {})) {
      const key = keyOf(name);
      if (key && !out.has(key)) out.set(key, value);
    }
    return out;
  };
  const accountTypes = byName(options.accountTypes);
  const balances = byName(options.accountBalances);
  const balanceDates = byName(options.accountBalanceDates);

  const accountByKey = new Map<string, { id: number; name: string }>();
  for (const account of catalog.accounts) {
    const key = keyOf(account.name);
    if (key && !accountByKey.has(key)) accountByKey.set(key, account);
  }
  const categoryKeys = new Set(catalog.categories.map((category) => keyOf(category.name)));

  // 1. Read every row's numbers and date. A row whose numbers cannot be read is held back.
  const skipped: ImportPlan['skipped'] = [];
  const rowWarnings: ImportRowWarning[] = [];
  const readable: ReadableRow[] = [];
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index] ?? {};
    const description = text(row.description);
    const date = readImportDate(row.date, options.timeZone);
    const label = importRowLabel(labelDate(row.date, date), description);
    const checked = checkImportRowNumbers({
      amount: row.amount,
      amountLocal: row.amount_local,
      exchangeRate: row.exchange_rate,
    });
    const { amount, amountLocal, exchangeRate } = checked;
    if (
      checked.invalidFields.length > 0 ||
      amount === null ||
      amountLocal === null ||
      exchangeRate === null
    ) {
      skipped.push({ index, reason: unreadableNumbersReason(checked.invalidFields), label });
      continue;
    }
    for (const reason of checked.warnings) rowWarnings.push({ index, reason, label });
    if (!date) {
      const blank = text(row.date).trim() === '';
      rowWarnings.push({
        index,
        reason: blank ? MISSING_DATE_WARNING : unreadableDateWarning(row.date),
        label,
      });
    }
    const mopRaw = text(row.means_of_payment).trim();
    const catRaw = text(row.category).trim();
    readable.push({
      index,
      row,
      label,
      date: date || today,
      description,
      amountRaw: amount,
      amount: Math.abs(amount),
      amountLocal: Math.abs(amountLocal),
      exchangeRate,
      currency: currencyOf(row.currency, defaultCurrency),
      rawType: keyOf(row.type),
      mopRaw,
      catRaw,
      mop: mopRaw.toLowerCase(),
      cat: catRaw.toLowerCase(),
      externalId: readExternalId(row.external_id),
      state: readSourceState(row.state),
    });
  }

  // 2. The accounts to create: names set to Account that some row books into or from (a Means of
  // Payment, a transfer's destination, the Category of a row with no Means of Payment), that no
  // account has, and that are not a category the rows file expenses or income under. Both limits
  // guard against a guessed type; a name the rule set calls an account (`ruleRoles`), or the person
  // picked as Account (`pickedCategoryTypes`), is not a guess, so an expense into it books into it,
  // an income from it books from it, and a category of the same name does not stop it.
  const ruleAccounts = new Set<string>();
  const ruleIncome = new Set<string>();
  for (const [name, role] of Object.entries(options.ruleRoles ?? {})) {
    if (keyOf(role) === 'account' && keyOf(name)) ruleAccounts.add(keyOf(name));
    if (keyOf(role) === 'income' && keyOf(name)) ruleIncome.add(keyOf(name));
  }
  // A pill the person picked by hand in Map columns is their choice too, of the type it shows. One
  // left as Map columns set it is a default, whatever its type.
  const picked = new Set(
    (Array.isArray(options.pickedCategoryTypes) ? options.pickedCategoryTypes : [])
      .map((name: unknown) => keyOf(name))
      .filter(Boolean)
  );
  const namedAccount = (key: string): boolean =>
    (ruleAccounts.has(key) || picked.has(key)) && typeOf(key) === 'account';
  // Income the rule set gives a name, or the person picked, and the mapping step still does, is
  // the person's choice (see section 6).
  const namedIncome = (key: string): boolean =>
    (ruleIncome.has(key) || picked.has(key)) && typeOf(key) === 'income';
  const rowTypeOf = (row: ReadableRow) =>
    typeOfRow(row.rawType, typeOf(row.cat), row.amountRaw, namedIncome(row.cat));
  const usedAsAccount = new Set<string>();
  // The first row each name books into or from: an account given no start date starts the day
  // before it (`startDates`).
  const firstRows = new Map<string, string>();
  const useAsAccount = (key: string, date: string) => {
    usedAsAccount.add(key);
    const first = firstRows.get(key);
    if (first === undefined || date < first) firstRows.set(key, date);
  };
  const categoryOfPaidRows = new Set<string>();
  const namesInRows = new Set<string>();
  for (const row of readable) {
    if (row.mop) {
      useAsAccount(row.mop, row.date);
      namesInRows.add(row.mop);
    }
    if (row.cat) {
      namesInRows.add(row.cat);
      if (row.rawType === 'transfer' || !row.mop) useAsAccount(row.cat, row.date);
      else if (
        namedAccount(row.cat) &&
        handling.accountInCategory === 'transfer' &&
        rowTypeOf(row) !== 'transfer'
      ) {
        useAsAccount(row.cat, row.date);
      }
      if (row.mop && row.rawType !== 'transfer') categoryOfPaidRows.add(row.cat);
    }
  }
  const startDates = new Map<string, string>();
  for (const [key, first] of firstRows) {
    const start = dayBefore(first);
    if (start) startDates.set(key, start);
  }
  const accountErrors: ImportAccountError[] = [];
  const accounts: PlannedAccount[] = [];
  const plannedByKey = new Map<string, PlannedAccount>();
  for (const [key, { name, type }] of typing) {
    if (type !== 'account' || accountByKey.has(key) || plannedByKey.has(key)) continue;
    if (rows.length > 0 && !usedAsAccount.has(key)) continue;
    if (!namedAccount(key) && categoryKeys.has(key) && categoryOfPaidRows.has(key)) continue;
    const rawBalance = text(balances.get(key)).trim();
    const balance = rawBalance === '' ? 0 : parseImportNumber(rawBalance);
    if (balance === null) {
      accountErrors.push({
        name,
        kind: 'balance',
        field: `accountBalances.${name}`,
        reason: 'Use an unambiguous number such as 1234.56 or 1.234,56.',
      });
    }
    // The type the Import page chose, read as the Accounts form reads it: none is a giro account,
    // and a type the app does not have is refused at the account, before anything is written.
    const accountType = readAccountType(accountTypes.get(key));
    if (accountType === null) {
      accountErrors.push({
        name,
        kind: 'type',
        field: `accountTypes.${name}`,
        reason: ACCOUNT_MESSAGES.type,
      });
    }
    const planned: PlannedAccount = {
      name,
      key,
      type: accountType ?? DEFAULT_ACCOUNT_TYPE,
      balance: balance ?? 0,
      balanceDate: text(balanceDates.get(key)).trim() || startDates.get(key) || today,
    };
    accounts.push(planned);
    plannedByKey.set(key, planned);
  }

  // Accounts this import creates have no id yet. Placeholders stand in for them so the invariant
  // and duplicate matching can run: they count down from MAX_SAFE_INTEGER, so they are distinct,
  // positive and never an id a stored transaction carries.
  const idByKey = new Map<string, number>();
  const nameById = new Map<number, string>();
  for (const [key, account] of accountByKey) {
    idByKey.set(key, account.id);
    nameById.set(account.id, account.name);
  }
  let placeholder = Number.MAX_SAFE_INTEGER;
  for (const account of accounts) {
    idByKey.set(account.key, placeholder);
    nameById.set(placeholder, account.name);
    placeholder--;
  }
  const isAccount = (key: string): boolean => key !== '' && idByKey.has(key);
  const setAsCategory = (key: string): boolean => {
    const role = typeOf(key);
    return (
      role === 'income' ||
      role === 'expense' ||
      role === 'category' ||
      role === 'excluded' ||
      role === 'loan'
    );
  };
  const isCategoryName = (key: string): boolean =>
    key !== '' && (categoryKeys.has(key) || setAsCategory(key));
  const accountName = (key: string): string =>
    accountByKey.get(key)?.name ?? plannedByKey.get(key)?.name ?? key;
  const keyOfId = (id: number): string => keyOf(nameById.get(id));

  // Sub-account wording (shared/bankImport/subAccounts.ts): the rule set's phrases for every row,
  // and a bank's defaults for the rows of its statements and of accounts that name it.
  const rulePhrases = subAccountMatcher(options.subAccountPhrases ?? []);
  const bankPhrases = new Map<BankId, ReturnType<typeof subAccountMatcher>>();
  const phrasesOfBank = (bank: BankId) => {
    let matcher = bankPhrases.get(bank);
    if (!matcher) {
      matcher = subAccountMatcher(DEFAULT_SUB_ACCOUNT_PHRASES[bank]);
      bankPhrases.set(bank, matcher);
    }
    return matcher;
  };
  const bankNameById = new Map<number, string>();
  for (const account of catalog.accounts) bankNameById.set(account.id, text(account.bank_name));
  const banksOfAccount = new Map<number, BankId[]>();
  const banksOf = (id: number): BankId[] => {
    let banks = banksOfAccount.get(id);
    if (!banks) {
      const named = { name: nameById.get(id) ?? '', bank_name: bankNameById.get(id) ?? '' };
      banks = BANKS_WITH_SUB_ACCOUNT_PHRASES.filter((bank) => accountNamesBank(named, bank));
      banksOfAccount.set(id, banks);
    }
    return banks;
  };
  const subAccountPhraseOf = (row: ReadableRow, accountId: number): string | null => {
    const fromRules = rulePhrases(row.description);
    if (fromRules !== null) return fromRules;
    const banks = new Set<BankId>(banksOf(accountId));
    const statementBank = readBankId(options.statementBanks?.[row.index]);
    if (statementBank !== null) banks.add(statementBank);
    for (const bank of banks) {
      const phrase = phrasesOfBank(bank)(row.description);
      if (phrase !== null) return phrase;
    }
    return null;
  };
  // The sub-account's own account, found as a transfer's other account is: a card fragment or a
  // keyword the transfer rules map to an account, else an account named in the description.
  const subAccountRules: TransferRuleSet = {
    ownAccounts: [
      ...(options.transferRules?.ownAccounts ?? []),
      ...catalog.accounts.map((account) => account.name),
      ...accounts.map((account) => account.name),
    ],
    keywords: [],
    counterparts: options.transferRules?.counterparts ?? {},
  };
  const subAccountTargetOf = (row: ReadableRow, accountId: number): number | null => {
    const name = resolveCounterpart(row.description, subAccountRules);
    const id = name === null ? undefined : idByKey.get(keyOf(name));
    return id !== undefined && id !== accountId ? id : null;
  };

  // 3. What each row becomes.
  const resolved: ResolvedRow[] = [];
  for (const row of readable) {
    let type = rowTypeOf(row);
    let account: string | null = null;
    let transferAccount: string | null = null;
    let categoryName = '';
    let mayCreate = true;
    let issue: ImportIssueKind | null = null;
    let issueName = '';
    let markedCategory = false;
    let unknownMop = '';

    if (type === 'transfer') {
      const source = isAccount(row.mop);
      const destination = isAccount(row.cat);
      const reread = handling.transferWithCategory === 'reread';
      if (reread && source && !destination && isCategoryName(row.cat)) {
        type = 'expense';
        account = row.mop;
        categoryName = row.catRaw;
        issue = 'transfer_to_category';
        issueName = row.catRaw;
      } else if (reread && !source && destination && isCategoryName(row.mop)) {
        type = 'income';
        account = row.cat;
        categoryName = row.mopRaw;
        issue = 'transfer_from_category';
        issueName = row.mopRaw;
      } else {
        account = source ? row.mop : null;
        transferAccount = destination ? row.cat : null;
      }
    } else if (row.mop) {
      const paidFromAccount = isAccount(row.mop);
      const intoAccount = !setAsCategory(row.cat) && isAccount(row.cat);
      if (paidFromAccount && intoAccount && handling.accountInCategory === 'category') {
        // Read as before: the Category is a category of that name, made if need be.
        account = row.mop;
        categoryName = row.catRaw;
      } else if (paidFromAccount && intoAccount) {
        issueName = accountName(row.cat);
        if (type === 'expense') {
          type = 'transfer';
          account = row.mop;
          transferAccount = row.cat;
          issue = 'expense_into_account';
        } else {
          // Account beats Type: the money moves from the Category account into the Means of
          // Payment, as an Expense or Transfer row moves it the other way.
          type = 'transfer';
          account = row.cat;
          transferAccount = row.mop;
          issue = 'income_from_account';
        }
      } else if (paidFromAccount) {
        account = row.mop;
        categoryName = row.catRaw;
        markedCategory = row.cat !== '' && typeOf(row.cat) === 'account';
      } else if (intoAccount && isCategoryName(row.mop) && handling.swappedColumns === 'reread') {
        account = row.cat;
        categoryName = row.mopRaw;
        issue = type === 'income' ? 'refund_swapped' : 'swapped_columns';
        issueName = row.mopRaw;
      } else {
        // The Means of Payment names no account: the row comes in with none, as it always did.
        categoryName = row.catRaw;
        mayCreate = !intoAccount;
        markedCategory = row.cat !== '' && typeOf(row.cat) === 'account';
        if (!markedCategory && !isCategoryName(row.mop)) unknownMop = row.mopRaw;
      }
    } else if (isAccount(row.cat)) {
      categoryName = row.catRaw;
      mayCreate = false;
      if (options.noMeansOfPayment === 'book-into-account') {
        account = row.cat;
        if (typeOf(row.cat) === 'account') type = row.amountRaw > 0 ? 'income' : 'expense';
      } else {
        transferAccount = row.cat;
      }
    } else {
      categoryName = row.catRaw;
    }

    let accountId =
      (account !== null ? (idByKey.get(account) ?? null) : null) ??
      (options.defaultAccountId ? Number(options.defaultAccountId) : null);
    let transferAccountId =
      transferAccount !== null ? (idByKey.get(transferAccount) ?? null) : null;
    // A move between a bank's own pockets, vaults or wallets is never income or spending: a
    // transfer to or from the sub-account's account when the profile has one, else a held row the
    // matcher pairs with the move that funded it (step 5).
    let held = false;
    if ((type === 'income' || type === 'expense') && accountId !== null) {
      if (subAccountPhraseOf(row, accountId) !== null) {
        const target = subAccountTargetOf(row, accountId);
        markedCategory = false;
        unknownMop = '';
        if (target !== null) {
          const own = keyOfId(accountId);
          const other = keyOfId(target);
          if (type === 'expense') {
            account = own;
            transferAccount = other;
            transferAccountId = target;
          } else {
            account = other;
            transferAccount = own;
            transferAccountId = accountId;
            accountId = target;
          }
          type = 'transfer';
          categoryName = '';
          issue = 'sub_account_move';
          issueName = nameById.get(target) ?? '';
        } else {
          held = true;
          categoryName = SUB_ACCOUNT_CATEGORY;
          mayCreate = true;
          issue = 'sub_account_held';
          issueName = nameById.get(accountId) ?? '';
        }
      }
    }
    const invariantError = transactionInvariantError({
      type,
      amount: row.amount,
      amount_local: row.amountLocal,
      account_id: accountId,
      transfer_account_id: transferAccountId,
    });
    if (invariantError) {
      // The invariant only sees ids. Say which side failed and quote the cell that did not
      // resolve, or a few hundred identical lines leave nothing to act on.
      let detail: string | undefined;
      if (type === 'transfer') {
        if (accountId !== null && accountId === transferAccountId) {
          detail = `both sides resolve to "${nameById.get(accountId) ?? row.mopRaw}" (source comes from Means of Payment, destination from Category)`;
        } else {
          const missing: string[] = [];
          if (accountId === null) {
            missing.push(
              row.mopRaw
                ? `no account named "${row.mopRaw}" (Means of Payment, the source)`
                : 'the Means of Payment cell is empty, so there is no source account'
            );
          }
          if (transferAccountId === null) {
            missing.push(
              row.catRaw
                ? `no account named "${row.catRaw}" (Category, the destination)`
                : 'the Category cell is empty, so there is no destination account'
            );
          }
          if (missing.length) detail = missing.join('; ');
        }
      }
      skipped.push({
        index: row.index,
        reason: detail ? `${invariantError}: ${detail}` : invariantError,
        label: row.label,
      });
      continue;
    }
    // A transfer moves money between its two accounts.
    const moveFrom = type === 'transfer' ? accountId : null;
    const moveTo = type === 'transfer' ? transferAccountId : null;
    resolved.push({
      ...row,
      type,
      account,
      transferAccount,
      accountId,
      transferAccountId,
      categoryName: type === 'transfer' ? '' : categoryName,
      mayCreate,
      issue,
      issueName,
      markedCategory,
      unknownMop,
      moveFrom,
      moveTo,
      held,
    });
  }

  // What a row's source record holds: the row as it came (shared/transactionSources.ts).
  const connection = options.source ?? DEFAULT_SOURCE_CONNECTION;
  const ownConnection = sourceConnectionKey(connection.kind, connection.ref);
  // The line a row was read from: a bank statement's own line where the caller sent one, else the
  // row as received.
  const lineOf = (index: number): unknown => {
    const line = options.sourceRows?.[index];
    return rawCellsOf(line) ? line : options.rawRows?.[index];
  };
  const fingerprints = rows.map((_, index) => rawFingerprint(rawCellsOf(lineOf(index))));
  const counted = rawOccurrences(fingerprints);
  const sentOccurrences =
    Array.isArray(options.occurrences) && options.occurrences.length === rows.length
      ? options.occurrences
      : null;
  const occurrenceOf = (index: number): number | null => {
    if (fingerprints[index] === null) return null;
    const sent = sentOccurrences?.[index];
    return typeof sent === 'number' && Number.isSafeInteger(sent) && sent > 0
      ? sent
      : counted[index];
  };
  const rawRowOf = (row: ReadableRow): string => {
    const given = lineOf(row.index);
    try {
      return JSON.stringify(given === undefined ? row.row : given) ?? 'null';
    } catch {
      return JSON.stringify(row.row) ?? 'null';
    }
  };
  const rawOf = (row: ResolvedRow) => ({
    postedDate: row.date,
    rawAmount: row.amountRaw,
    rawCurrency: row.currency,
    rawDescription: row.description,
    rawAccount: text(row.row.means_of_payment),
    rawCounterparty: sourceCounterparty(row.type, row.row.beneficiary, row.row.payor),
    rawType: text(row.row.type).trim(),
    rawCategory: text(row.row.category).trim(),
    rawRow: rawRowOf(row),
    rawFingerprint: fingerprints[row.index] ?? null,
    occurrence: occurrenceOf(row.index),
  });

  // The account a statement row's statement is of: the one the caller names for the row, else the
  // one account every income and expense row of the import books to. A statement's transfer row
  // names both accounts, so only this says which side it records. A bank's canonical row carries
  // its amount unsigned, so the sign says nothing for a transfer.
  const namedStatementAccount = (index: number): number | null => {
    const key = keyOf(options.statementAccounts?.[index]);
    return key ? (idByKey.get(key) ?? null) : null;
  };
  let soleStatementAccount: number | null | undefined;
  for (const row of resolved) {
    if (row.type === 'transfer' || row.accountId === null) continue;
    if (soleStatementAccount === undefined) soleStatementAccount = row.accountId;
    else if (soleStatementAccount !== row.accountId) {
      soleStatementAccount = null;
      break;
    }
  }
  const statementAccountOf = (row: ResolvedRow): number | null =>
    namedStatementAccount(row.index) ?? soleStatementAccount ?? null;
  // A statement row records one side: an outflow from the account, an inflow to it.
  const statementSideOf = (row: ResolvedRow): 'from' | 'to' => {
    const own = statementAccountOf(row);
    if (row.type === 'transfer' && own !== null) {
      if (own === row.accountId) return 'from';
      if (own === row.transferAccountId) return 'to';
    }
    return row.amountRaw < 0 || row.type === 'expense' ? 'from' : 'to';
  };
  const sourceFor = (row: ResolvedRow): PlannedSource => ({
    side: connection.statement ? statementSideOf(row) : 'both',
    externalId: row.externalId,
    state: row.state,
    ...rawOf(row),
    rowNumber: row.index + 1,
  });

  // 4. Duplicates. Matches are consumed one for one, so repeats within the sheet all import and a
  // re-import still finds each stored copy once.
  //
  // Sources first. A row's external id finds a source of the same connection; then its raw
  // fingerprint and occurrence find a source with the same, exactly; then its key finds any source
  // of the profile, active or deleted. In the key match every row tries a source whose
  // transaction reads as the row does before any row takes one that reads differently, and one with
  // its own amount before one a cent apart, so a loose match never takes a source another row
  // matches exactly. A booked or reverted row that matches
  // no source tries the profile's pending sources last. Neither of those two takes a source whose
  // line is the row's own: only the raw match pairs those (sameLine).
  const transactionById = new Map<number, ExistingImportTransaction>();
  for (const stored of catalog.transactions) {
    if (typeof stored.id === 'number') transactionById.set(stored.id, stored);
  }
  const bucketPush = <K, T>(map: Map<K, T[]>, key: K, item: T) => {
    const bucket = map.get(key);
    if (bucket) bucket.push(item);
    else map.set(key, [item]);
  };
  const sourced = new Set<number>();
  const byExternalId = new Map<string, SourceEntry[]>();
  const byRaw = new Map<string, SourceEntry[]>();
  const byKey = new Map<string, SourceEntry[]>();
  const pendingSources: SourceEntry[] = [];
  const entries: SourceEntry[] = [];
  /** How many lines of its own each transaction has. */
  const linesOf = new Map<number, number>();
  // A line joined to a row the person added is no source of the row itself: the row is still
  // matched as it reads now, as before the line joined it (shared/joinedLines.ts).
  const joinedSources = joinedSourceIds(catalog.reviews ?? []);
  for (const source of catalog.sources ?? []) {
    const transactionId =
      source.status !== 'deleted' && typeof source.transaction_id === 'number'
        ? source.transaction_id
        : null;
    if (transactionId !== null && !joinedSources.has(source.id)) {
      sourced.add(transactionId);
      linesOf.set(transactionId, (linesOf.get(transactionId) ?? 0) + 1);
    }
    const entry: SourceEntry = {
      id: source.id,
      stored: source,
      transactionId,
      transaction: transactionId === null ? null : (transactionById.get(transactionId) ?? null),
      deleted: source.status === 'deleted',
      held: source.status === 'held',
      connection: sourceConnectionKey(source.kind, source.source_ref),
      externalId: readExternalId(source.external_id),
      ...storedRaw(source),
      state: storedSourceState(source.state),
      key: sourceKey(
        {
          date: source.posted_date,
          description: source.raw_description,
          currency: source.raw_currency,
          meansOfPayment: source.raw_account,
        },
        defaultCurrency
      ),
      amount: sourceAmountOf(source.raw_amount),
      date: readImportDate(source.posted_date) || text(source.posted_date),
      description: keyOf(source.raw_description),
      currency: currencyOf(source.raw_currency, defaultCurrency),
      mop: keyOf(source.raw_account),
      used: false,
    };
    if (entry.externalId !== null) {
      bucketPush(byExternalId, `${entry.connection}\x00${entry.externalId}`, entry);
    }
    if (entry.fingerprint !== null) {
      bucketPush(byRaw, `${entry.fingerprint}\x00${entry.occurrence}`, entry);
    }
    bucketPush(byKey, entry.key, entry);
    entries.push(entry);
    if (entry.state === 'pending') pendingSources.push(entry);
  }
  const rowKey = (row: ResolvedRow, meansOfPayment: string) =>
    sourceKey(
      { date: row.date, description: row.description, currency: row.currency, meansOfPayment },
      defaultCurrency
    );
  // Two different ids from one connection are two transactions, whatever their keys say.
  const idsAgree = (entry: SourceEntry, row: ResolvedRow) =>
    row.externalId === null ||
    entry.externalId === null ||
    entry.connection !== ownConnection ||
    entry.externalId === row.externalId;
  // Whether a stored transaction is what the row reads as. A transfer is one transaction that two
  // statements list, each its own side: money out of the one account, money into the other.
  const readsAs = (stored: ExistingImportTransaction, row: ResolvedRow): boolean => {
    const type = text(stored.type);
    const from = stored.account_id ?? null;
    if (type === row.type && from === row.accountId) return true;
    if (type !== 'transfer' || row.accountId === null) return false;
    return row.type === 'expense'
      ? row.accountId === from
      : row.type === 'income' && row.accountId === (stored.transfer_account_id ?? null);
  };
  const readsAsStored = (entry: SourceEntry, row: ResolvedRow) =>
    entry.transaction !== null && readsAs(entry.transaction, row);
  // Identical lines differ only by their occurrence, so a row the raw match left unpaired with a
  // source of its own line is one more such line than were stored: a new row, not that source.
  const sameLine = (entry: SourceEntry, row: ResolvedRow) =>
    entry.fingerprint !== null && entry.fingerprint === fingerprints[row.index];

  const matched = new Map<number, SourceEntry>();
  // A second row with an id already seen in this file is the same row twice: one source per id.
  const repeatsInFile = new Set<number>();
  const seenIds = new Set<string>();
  for (const row of resolved) {
    if (row.externalId === null) continue;
    if (seenIds.has(row.externalId)) {
      repeatsInFile.add(row.index);
      continue;
    }
    seenIds.add(row.externalId);
    const entry = byExternalId.get(`${ownConnection}\x00${row.externalId}`)?.find((e) => !e.used);
    if (entry) {
      entry.used = true;
      matched.set(row.index, entry);
    }
  }
  const open = (row: ResolvedRow) => !matched.has(row.index) && !repeatsInFile.has(row.index);
  // The row as the source gave it: its raw fingerprint and its occurrence, exactly. A statement's
  // line does not name the account it is a statement of, and two accounts at one bank can have the
  // same line (the same fee on the same day), so a statement row matches only a source of its own
  // account (its Means of Payment), as the adapters' own duplicate key is scoped to it.
  for (const row of resolved) {
    if (!open(row)) continue;
    const fingerprint = fingerprints[row.index];
    if (fingerprint === null) continue;
    const entry = byRaw
      .get(`${fingerprint}\x00${occurrenceOf(row.index)}`)
      ?.find((e) => !e.used && idsAgree(e, row) && (!connection.statement || e.mop === row.mop));
    if (entry) {
      entry.used = true;
      matched.set(row.index, entry);
    }
  }
  for (const [toTheCent, exact] of [
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ]) {
    for (const row of resolved) {
      if (!open(row)) continue;
      // A source stored with no Means of Payment matches a row that has one, as before sources.
      const keys = row.mop === '' ? [rowKey(row, '')] : [rowKey(row, row.mopRaw), rowKey(row, '')];
      let found: SourceEntry | undefined;
      for (const key of keys) {
        found = byKey
          .get(key)
          ?.find(
            (e) =>
              !e.used &&
              !sameLine(e, row) &&
              (toTheCent
                ? sameCents(e.amount, row.amount)
                : sourceAmountsMatch(e.amount, row.amount)) &&
              idsAgree(e, row) &&
              (!exact || readsAsStored(e, row))
          );
        if (found) break;
      }
      if (found) {
        found.used = true;
        matched.set(row.index, found);
      }
    }
  }
  // A booked row with no match books the one pending source of the same account it can be: the
  // same description and currency, an amount within bookedWithinPending, dated from the pending
  // date up to PENDING_BOOKING_DAYS later. Two candidates or none: no match.
  for (const row of resolved) {
    if (!open(row) || (row.state !== 'booked' && row.state !== 'reverted')) continue;
    const day = dayNumber(row.date);
    const description = keyOf(row.description);
    const candidates = pendingSources.filter((e) => {
      if (e.used || e.mop !== row.mop || e.currency !== row.currency) return false;
      if (e.description !== description || !idsAgree(e, row) || sameLine(e, row)) return false;
      if (!bookedWithinPending(e.amount, row.amount)) return false;
      const days = day - dayNumber(e.date);
      return days >= 0 && days <= PENDING_BOOKING_DAYS;
    });
    const [only] = candidates;
    if (only && candidates.length === 1) {
      only.used = true;
      matched.set(row.index, only);
    }
  }

  const duplicates: number[] = [];
  const resolutionChanged: number[] = [];
  const deletedBefore: number[] = [];
  const alreadyWaiting: number[] = [];
  const booked: number[] = [];
  const reverted: ImportRevertedRow[] = [];
  const sourceUpdates: PlannedSourceUpdate[] = [];
  const updateOf = (
    row: ResolvedRow,
    entry: SourceEntry,
    state: SourceState,
    transaction: PlannedSourceUpdate['transaction']
  ): PlannedSourceUpdate => {
    // A deleted row's pending source that books stays a tombstone: it takes the booked line's
    // date, amount and fingerprint, which the next import matches, and none of the cells it
    // no longer keeps.
    const raw = rawOf(row);
    return {
      index: row.index,
      sourceId: entry.id,
      state,
      externalId:
        entry.externalId === null && row.externalId !== null && entry.connection === ownConnection
          ? row.externalId
          : null,
      ...raw,
      ...(entry.deleted
        ? {
            rawRow: TOMBSTONE_CLEARED.raw_row,
            rawType: TOMBSTONE_CLEARED.raw_type,
            rawCategory: TOMBSTONE_CLEARED.raw_category,
            rawCounterparty: TOMBSTONE_CLEARED.raw_counterparty,
          }
        : {}),
      transaction,
    };
  };
  for (const row of resolved) {
    const entry = matched.get(row.index);
    if (!entry) continue;
    // A row an earlier import left waiting at a balance check waits once: the person decides it
    // there, and nothing about it changes until they do.
    if (entry.held) {
      duplicates.push(row.index);
      alreadyWaiting.push(row.index);
      continue;
    }
    const live = entry.transaction !== null ? entry.transactionId : null;
    if (row.state === 'booked' && entry.state === 'pending') {
      // The pending row booked: its source and its transaction take the booked date and amount. A
      // line joined to a row the person added gives it the amount the bank took, and the row keeps
      // its own date.
      const keptDate = joinedSources.has(entry.id)
        ? readImportDate(entry.transaction?.date) || text(entry.transaction?.date)
        : '';
      sourceUpdates.push(
        updateOf(
          row,
          entry,
          'booked',
          live === null
            ? null
            : {
                id: live,
                date: keptDate || row.date,
                amount: row.amount,
                amountLocal: row.amountLocal,
                exchangeRate: row.exchangeRate,
              }
        )
      );
      if (live !== null) {
        booked.push(row.index);
      } else {
        duplicates.push(row.index);
        deletedBefore.push(row.index);
      }
      continue;
    }
    duplicates.push(row.index);
    if (row.state === 'reverted' && entry.state !== 'reverted') {
      // Nothing is deleted without the person: the source says reverted, and the result lists
      // the transaction.
      sourceUpdates.push(updateOf(row, entry, 'reverted', null));
      if (live !== null) reverted.push({ index: row.index, transactionId: live });
      else deletedBefore.push(row.index);
      continue;
    }
    if (live === null) deletedBefore.push(row.index);
    else if (!readsAsStored(entry, row)) resolutionChanged.push(row.index);
  }

  // Then the transactions no source names (rows typed in the app, and imported rows a runtime
  // has no source for): by the row as read now, then, for imported ones, by the cells the row
  // came from. Every row tries the reading-based match before any row tries the cells, so a loose
  // match never takes a stored row that another incoming row matches exactly.
  const byReading = new Map<string, Entry[]>();
  const bySource = new Map<string, Entry[]>();
  for (const stored of catalog.transactions) {
    if (typeof stored.id === 'number' && sourced.has(stored.id)) continue;
    const entry: Entry = { stored, amount: Math.abs(Number(stored.amount)), used: false };
    const date = readImportDate(stored.date) || text(stored.date);
    const description = keyOf(stored.description);
    const currency = currencyOf(stored.currency, defaultCurrency);
    const accountId = stored.account_id ?? null;
    bucketPush(
      byReading,
      dedupKey(
        date,
        description,
        accountId === null ? '' : String(accountId),
        text(stored.type),
        currency
      ),
      entry
    );
    if (stored.imported) {
      bucketPush(
        bySource,
        sourceKey(
          {
            date: stored.date,
            description: stored.description,
            currency: stored.currency,
            meansOfPayment: stored.means_of_payment,
          },
          defaultCurrency
        ),
        entry
      );
    }
  }
  const take = (bucket: Entry[] | undefined, amount: number): Entry | null => {
    const entry = bucket?.find((e) => !e.used && sourceAmountsMatch(e.amount, amount));
    if (!entry) return null;
    entry.used = true;
    return entry;
  };
  /** The rows recognised as a transaction no source names, by index. */
  const unsourcedMatch = new Map<number, ExistingImportTransaction>();
  const unmatched: ResolvedRow[] = [];
  for (const row of resolved) {
    if (matched.has(row.index)) continue;
    if (repeatsInFile.has(row.index)) {
      duplicates.push(row.index);
      continue;
    }
    if (row.state === 'reverted') {
      // A reversal of nothing the app holds: the money never moved, so nothing is imported.
      skipped.push({ index: row.index, reason: REVERTED_WITHOUT_PENDING, label: row.label });
      continue;
    }
    const key = dedupKey(
      row.date,
      row.description.toLowerCase().trim(),
      row.accountId === null ? '' : String(row.accountId),
      row.type,
      row.currency
    );
    const found = take(byReading.get(key), row.amount);
    if (found) {
      duplicates.push(row.index);
      unsourcedMatch.set(row.index, found.stored);
    } else {
      unmatched.push(row);
    }
  }
  const survivors: ResolvedRow[] = [];
  for (const row of unmatched) {
    const found =
      take(bySource.get(rowKey(row, row.mopRaw)), row.amount) ??
      (row.mop === '' ? null : take(bySource.get(rowKey(row, '')), row.amount));
    if (found) {
      duplicates.push(row.index);
      unsourcedMatch.set(row.index, found.stored);
      if (!readsAs(found.stored, row)) resolutionChanged.push(row.index);
    } else {
      survivors.push(row);
    }
  }

  // 4a. Rows changed in the sheet since an import brought them in (shared/editedRows.ts). The line
  // each replaced takes its cells, and its transaction the one thing that changed, while it still
  // says what the line said. A change that would move a balance check, as the same edit in the app
  // would, stays out of the transaction, and so does one of a transfer that another row or another
  // profile records as well: the person is told. None of these rows comes in.
  const editing = new Set<number>();
  const editOf = (
    row: ResolvedRow,
    entry: SourceEntry,
    id: number,
    stored: ExistingImportTransaction,
    changed: EditedPart
  ): Pick<PlannedRowEdit, 'change' | 'kept'> => {
    const unchanged = { change: null, kept: null };
    // A line joined to a row the person added never gave it its day, nor its words.
    const joinedLine = joinedSources.has(entry.id);
    let change: RowEditChange;
    let asLine: boolean;
    if (changed === 'date') {
      const date = readImportDate(stored.date) || text(stored.date);
      if (joinedLine || date === row.date) return unchanged;
      change = { date: row.date };
      asLine = date === entry.date && text(stored.transfer_date) === '';
    } else if (changed === 'description') {
      if (joinedLine || keyOf(stored.description) === keyOf(row.description)) return unchanged;
      change = { description: row.description };
      asLine = keyOf(stored.description) === entry.description;
    } else if (changed === 'amount') {
      const amount = Math.abs(Number(stored.amount));
      if (sameCents(amount, row.amount)) return unchanged;
      // A rate the person gave it here stays: the row names no amount in the profile's currency.
      const local =
        typeof stored.amount_local === 'number' ? Math.abs(stored.amount_local) : amount;
      const theirRate = !sameCents(local, amount) && row.amountLocal === row.amount;
      change = theirRate
        ? {
            amount: row.amount,
            amount_local: Math.round((row.amount * local * 100) / amount) / 100,
          }
        : { amount: row.amount, amount_local: row.amountLocal, exchange_rate: row.exchangeRate };
      asLine =
        sameCents(amount, entry.amount) &&
        currencyOf(stored.currency, defaultCurrency) === row.currency;
    } else {
      const accountId = stored.account_id ?? null;
      if (accountId === row.accountId) return unchanged;
      change = {
        account_id: row.accountId as number,
        means_of_payment: text(row.row.means_of_payment) || null,
      };
      asLine = accountId !== null && accountId === (idByKey.get(entry.mop) ?? null);
    }
    // Two rows made it, or its other half is another profile's; or a further line of it changed.
    if ((linesOf.get(id) ?? 0) > 1 || text(stored.transfer_group_id) || editing.has(id)) {
      return { change: null, kept: 'transfer' };
    }
    if (!asLine) return { change: null, kept: 'here' };
    const reads = (now: ExistingImportTransaction) =>
      rowEffects({
        type: text(now.type),
        amount: Number(now.amount),
        amount_local: typeof now.amount_local === 'number' ? now.amount_local : null,
        account_id: now.account_id ?? null,
        transfer_account_id: now.transfer_account_id ?? null,
        date: readImportDate(now.date) || text(now.date),
        transfer_date: text(now.transfer_date) || null,
      });
    const moves =
      options.checks &&
      checkChangeRefusal(options.checks, reads(stored), reads({ ...stored, ...change }), false);
    if (moves) return { change: null, kept: 'check' };
    editing.add(id);
    return { change, kept: null };
  };
  const edits: PlannedRowEdit[] = [];
  const wantedEdits = readEditsRequest(options.edits);
  if (wantedEdits !== null && connection.kind === 'sheet') {
    const takes = (
      row: ResolvedRow,
      entry: SourceEntry,
      changed: EditedPart
    ): PlannedRowEdit | null => {
      const { transactionId, transaction } = entry;
      if (transactionId === null || transaction === null) return null;
      const edit: PlannedRowEdit = {
        index: row.index,
        sourceId: entry.id,
        transactionId,
        changed,
        was: {
          date: entry.date,
          description: text(entry.stored.raw_description).trim(),
          amount: entry.amount,
          currency: entry.currency,
          account: text(entry.stored.raw_account).trim(),
        },
        line: {
          date: row.date,
          description: row.description,
          amount: row.amount,
          currency: row.currency,
          account: text(row.row.means_of_payment).trim(),
        },
        source: sourceFor(row),
        ...editOf(row, entry, transactionId, transaction, changed),
      };
      edits.push(edit);
      return edit;
    };
    // A row a cent from its line is known as that line: the cent is a change like any other.
    const known = new Set(duplicates);
    for (const row of resolved) {
      const entry = matched.get(row.index);
      if (!entry || !known.has(row.index) || entry.held || entry.stored.kind !== 'sheet') continue;
      if (sameCents(entry.amount, row.amount)) continue;
      const named =
        wantedEdits === 'sure' ||
        wantedEdits.some(({ index, sourceId }) => index === row.index && sourceId === entry.id);
      if (named && takes(row, entry, 'amount')?.change) known.delete(row.index);
    }
    duplicates.splice(0, duplicates.length, ...known);

    const accountIds = new Set<number | null>(catalog.accounts.map(({ id }) => id));
    const rowByIndex = new Map(survivors.map((row) => [row.index, row]));
    const cellsOf = (row: ResolvedRow): UnknownRow => ({
      index: row.index,
      place: row.index + 1,
      date: row.date,
      description: keyOf(row.description),
      currency: row.currency,
      amount: row.amountRaw,
      account: row.mop,
      type: keyOf(row.row.type),
      category: keyOf(row.row.category),
      move: row.type === 'transfer',
    });
    const unknown = survivors.map(cellsOf);
    const settled = resolved.flatMap((row): SettledRow[] => {
      const entry = matched.get(row.index);
      return entry && (entry.deleted || entry.held)
        ? [{ ...cellsOf(row), id: entry.id, read: text(entry.stored.import_id) }]
        : [];
    });
    const lineOfEntry = new Map<number, SourceEntry>();
    const lines = entries.flatMap((entry): StoredLine[] => {
      const { kind, source_ref, import_id, row_number, raw_amount, raw_type, raw_category } =
        entry.stored;
      const live =
        entry.transaction !== null &&
        !entry.held &&
        entry.state !== 'pending' &&
        entry.state !== 'reverted';
      if (kind !== 'sheet' || (!entry.used && !live)) return [];
      const group = text(source_ref) ? `sheet:${text(source_ref)}` : text(import_id);
      if (group === '') return [];
      lineOfEntry.set(entry.id, entry);
      return [
        {
          id: entry.id,
          group,
          read: text(import_id),
          place: typeof row_number === 'number' ? row_number : null,
          seen: entry.used,
          date: entry.date,
          description: entry.description,
          currency: entry.currency,
          amount: Number(raw_amount),
          account: entry.mop,
          type: keyOf(raw_type),
          category: keyOf(raw_category),
          move: text(entry.transaction?.type) === 'transfer',
        },
      ];
    });
    const lineById = new Map(lines.map((line) => [line.id, line]));
    const unknownByIndex = new Map(unknown.map((row) => [row.index, row]));
    const pairs =
      wantedEdits === 'sure'
        ? editedRows(lines, unknown, settled)
        : wantedEdits.flatMap(({ index, sourceId }): EditedPair[] => {
            const line = lineById.get(sourceId);
            const row = unknownByIndex.get(index);
            const changed = line && !line.seen && row ? changedPart(line, row) : null;
            return changed ? [{ id: sourceId, index, changed }] : [];
          });
    for (const { id, index, changed } of pairs) {
      const row = rowByIndex.get(index);
      const entry = lineOfEntry.get(id);
      if (!row || !entry || entry.used || !idsAgree(entry, row)) continue;
      // The row names no account, or one the import would make: nothing to move the payment to.
      if (changed === 'account' && !accountIds.has(row.accountId)) continue;
      const edit = takes(row, entry, changed);
      if (!edit) continue;
      rowByIndex.delete(index);
      entry.used = true;
      matched.set(index, entry);
      if (edit.change === null) duplicates.push(index);
    }
    const left = survivors.filter((row) => rowByIndex.has(row.index));
    survivors.splice(0, survivors.length, ...left);
  }
  duplicates.sort((a, b) => a - b);
  // From here on the changed transactions read as they will. None of the edited ones takes part in
  // linking: the write of an edit and one that links its transaction would each find the row
  // changed by the other.
  const editedHere = new Set(edits.map(({ transactionId }) => transactionId));
  const changedHere = new Map(
    edits.flatMap(({ transactionId, change }) => (change ? [[transactionId, change]] : []))
  );
  const storedNow =
    changedHere.size === 0
      ? catalog.transactions
      : catalog.transactions.map((stored) => {
          const change = changedHere.get(stored.id ?? NaN);
          return change ? { ...stored, ...change } : stored;
        });
  if (changedHere.size > 0) {
    const byId = new Map(storedNow.map((stored) => [stored.id, stored]));
    for (const { index, transactionId } of edits) {
      const entry = matched.get(index);
      if (entry) entry.transaction = byId.get(transactionId) ?? entry.transaction;
    }
  }

  // Rows that look like a transaction already here, added in the app or listed by another kind of
  // source in other words (shared/lookAlikes.ts): each may join it (step 4d), or come in and be
  // named (6b).
  const ledgerRowOf = (row: ResolvedRow): LedgerRow => ({
    type: row.type,
    account: row.accountId,
    transferAccount: row.transferAccountId,
    currency: row.currency,
    amount: row.amount,
    date: row.date,
  });
  const ledgerRowOfStored = (stored: ExistingImportTransaction): LedgerRow => ({
    type: text(stored.type),
    account: stored.account_id ?? null,
    transferAccount: stored.transfer_account_id ?? null,
    currency: currencyOf(stored.currency, defaultCurrency),
    amount: Number(stored.amount),
    date: readImportDate(stored.date) || text(stored.date),
  });
  const recognisedAs = new Map<ExistingImportTransaction, LedgerRow[]>();
  for (const row of resolved) {
    const stored = matched.get(row.index)?.transaction ?? unsourcedMatch.get(row.index);
    if (stored) bucketPush(recognisedAs, stored, ledgerRowOf(row));
  }
  const sourcesOf = new Map<number, ExistingImportSource[]>();
  for (const source of catalog.sources ?? []) {
    if (source.status !== 'deleted' && typeof source.transaction_id === 'number') {
      bucketPush(sourcesOf, source.transaction_id, source);
    }
  }
  const storedLedger: StoredLedgerRow<ExistingImportTransaction>[] = storedNow.flatMap((stored) => {
    const sources = sourcesOf.get(stored.id ?? NaN) ?? [];
    // Imported, by a runtime that has no source for it: where it came from is not known.
    if (stored.imported && sources.length === 0) return [];
    return {
      ...ledgerRowOfStored(stored),
      item: stored,
      sources,
      recognised: recognisedAs.get(stored) ?? [],
    };
  });
  // A held sub-account row is one leg of a move, never a payment someone added.
  const lookAlikeRows = survivors.filter((row) => !row.held);
  const lookAlikeFound = lookAlikeCandidates(
    lookAlikeRows.map(ledgerRowOf),
    storedLedger,
    connection.statement ? 'statement' : 'ledger',
    (at) => lookAlikeRows[at]!.index
  );
  const mayJoin = new Set(lookAlikeFound.map((candidate) => candidate.at));

  // 4b. Rows dated inside a checked period (L4a). A row with an effect on or before its account's
  // last check, in an anchor's period, would change that check as an edit there would: it is not
  // imported, and waits at the check for the person (shared/checkedPeriod.ts). It takes no part
  // in linking and makes no category. A row of an account the import creates, or dated on or
  // before an account's first anchor, changes no check. A row that may join a transaction here
  // changes no balance when it does: it waits only once step 4d has kept it out of a join.
  const checkedPeriod: PlannedCheckedRow[] = [];
  const heldRowOf = new Map<number, ResolvedRow>();
  const waitsUnlessJoined = new Map<number, PlannedCheckedRow>();
  if (options.checks) {
    const ledgers = options.checks;
    for (let i = survivors.length - 1; i >= 0; i--) {
      const row = survivors[i]!;
      const checks = rowEffects({
        type: row.type,
        amount: row.amount,
        amount_local: row.amountLocal,
        account_id: row.accountId,
        transfer_account_id: row.transferAccountId,
        date: row.date,
      }).flatMap((effect) => {
        const anchor = checkOfEffect(ledgers, effect);
        return anchor === null
          ? []
          : [{ account_id: anchor.account_id, as_of_date: anchor.as_of_date }];
      });
      if (checks.length === 0) continue;
      const held: PlannedCheckedRow = {
        index: row.index,
        source: sourceFor(row),
        checks,
        row: row.row,
        type: row.type,
        accountId: row.accountId,
        transferAccountId: row.transferAccountId,
        amount: row.amount,
        currency: row.currency,
        date: row.date,
        description: row.description,
        choice: choiceByName(options.categoryChoices?.[row.index], catalog.categories),
        amountLocal:
          row.currency === defaultCurrency || text(row.row.amount_local).trim() !== ''
            ? row.amountLocal
            : null,
        twin: null,
      };
      heldRowOf.set(row.index, row);
      if (mayJoin.has(row.index)) {
        waitsUnlessJoined.set(row.index, held);
        continue;
      }
      checkedPeriod.unshift(held);
      survivors.splice(i, 1);
    }
  }

  // 5. Moves recorded twice (shared/transferLinks.ts). The rows that will be imported, and the
  // profile's stored rows inside the review window that have exactly one source and are no half of
  // a transfer between profiles, go to the matcher. A stored row with two sources is linked
  // already; a row typed in the app has no source to name in a pair key; neither takes part. A
  // pair that is each other's only candidate within the link window becomes one transfer: the
  // stored row when one is, else the row PR 2's order keeps (booking both accounts, then typed
  // Transfer, then the earlier date). The other row is not inserted, and its source joins the kept
  // row with its own side. Every other candidate pair waits for review, its rows imported as they
  // are. With `keep-both` nothing links and nothing waits: the pairs are only named.
  const linkSettings = effectiveLinkSettings(handling);
  // Each row's source as it reads now, before linking changes the row it records.
  const sourceByIndex = new Map<number, PlannedSource>();
  for (const row of survivors) sourceByIndex.set(row.index, sourceFor(row));
  const linkedPlans = new Map<number, { transferDate: string | null; notes: string }>();
  const linking = handling.mirroredMoves !== 'keep-both';
  const rules = options.transferRules ?? null;
  const signalled = (...values: unknown[]): boolean =>
    rules !== null &&
    values.some((value) => {
      const said = text(value).trim();
      return said !== '' && (isTransfer(said, rules) || resolveCounterpart(said, rules) !== null);
    });
  const categoryById = new Map(catalog.categories.map((category) => [category.id, category]));
  const excludedNames = new Set<string>();
  const loanNames = new Set<string>();
  for (const category of catalog.categories) {
    if (excludedFlag(category.exclude_from_totals)) excludedNames.add(keyOf(category.name));
    if (excludedFlag(category.holds_loans)) loanNames.add(keyOf(category.name));
  }
  // A category the import makes for a value set to Excluded from totals or Loan, or for held
  // sub-account rows, is made excluded, so its rows are already rows of an excluded category.
  const heldKey = keyOf(SUB_ACCOUNT_CATEGORY);
  const excludedCategory = (key: string): boolean =>
    categoryKeys.has(key)
      ? excludedNames.has(key)
      : typeOf(key) === 'excluded' || typeOf(key) === 'loan' || key === heldKey;
  const loanCategory = (key: string): boolean =>
    categoryKeys.has(key) ? loanNames.has(key) : typeOf(key) === 'loan';
  // 4c. The category of a row that came without one of its own (shared/filing/planFiling.ts): the
  // person's pick on the preview, what their earlier rows or a proven keyword say, or none. Here,
  // after the duplicates are out, so a row already in the app keeps what it has.
  const spentUnder = new Set<unknown>();
  for (const { type, category_id: id } of storedNow) {
    if (type === 'expense') spentUnder.add(id);
  }
  const categories = catalog.categories.map((category) => ({
    ...category,
    hasExpenses: spentUnder.has(category.id),
  }));
  const existingOf = (key: string, type: string) =>
    categories.find((category) => keyOf(category.name) === key && category.type === type);
  /** The category of the profile a row that names `key` files under, if it has one for it. */
  const heldCategoryOf = (key: string, type: 'income' | 'expense') =>
    categoryForImportRow(categories, key, type) ??
    (namedIncome(key) ? existingOf(key, 'income') : undefined);
  const accountNames = new Map<number | null, string>(
    catalog.accounts.map(({ id, name }) => [id, name])
  );
  const {
    byIndex: filings,
    filing,
    teaching: taught,
  } = planFiling({
    rows: survivors
      .filter((row) => !row.held)
      .map((row) => ({
        index: row.index,
        type: row.type,
        date: row.date,
        description: row.description,
        beneficiary: text(row.row.beneficiary),
        payor: text(row.row.payor),
        amount: row.amount,
        currency: row.currency,
        account: accountNames.get(row.accountId) ?? row.mopRaw,
        categoryName: row.categoryName,
      })),
    stored: storedNow,
    categories,
    rules: options.categoryRules ?? [],
    guesses: options.categoryGuesses ?? null,
    choices: options.categoryChoices ?? null,
    givenCategory: ({ categoryName }, type) => {
      const held = heldCategoryOf(keyOf(categoryName), type);
      return held ? `#${held.id}` : `=${keyOf(categoryName)}`;
    },
    isAppCategory: (name) => keyOf(name) === heldKey,
    remembered: catalog.remembered ?? [],
    teach: options.teach,
    preview,
  });
  // A move is matched by the category a row has or was filed under. One left open is matched by
  // the word in its cell, the rules' guess or Other: nobody looked at it yet, so two such rows are
  // no sign of a move, as two rows a person left blank are (shared/transferLinks.ts).
  const categoryKeyOf = (row: ResolvedRow): string | null =>
    keyOf(filings.get(row.index)?.name) || keyOf(row.categoryName) || null;
  const candidateOfRow = (row: ResolvedRow): LinkCandidate | null => {
    const move = row.moveFrom !== null && row.moveTo !== null && row.moveFrom !== row.moveTo;
    const kind = move
      ? 'move'
      : row.accountId === null
        ? null
        : row.type === 'expense'
          ? 'out'
          : row.type === 'income'
            ? 'in'
            : null;
    if (kind === null) return null;
    const side = connection.statement
      ? statementSideOf(row)
      : row.rawType === 'expense'
        ? 'from'
        : row.rawType === 'income'
          ? 'to'
          : null;
    const category = kind === 'move' ? null : categoryKeyOf(row);
    const isLoan = category !== null && loanCategory(category);
    const extractedPerson =
      isLoan && (row.type === 'expense' || row.type === 'income')
        ? extractLoanPersonName({
            type: row.type,
            person: row.row.person,
            beneficiary: row.row.beneficiary,
            payor: row.row.payor,
          })
        : null;
    return {
      ref: `i${row.index}`,
      incoming: true,
      kind,
      from: kind === 'move' ? row.moveFrom : kind === 'out' ? row.accountId : null,
      to: kind === 'move' ? row.moveTo : kind === 'in' ? row.accountId : null,
      amount: row.amount,
      currency: row.currency,
      date: row.date,
      side,
      statementAccount: connection.statement
        ? (statementAccountOf(row) ??
          (kind === 'move' ? (side === 'from' ? row.moveFrom : row.moveTo) : row.accountId))
        : null,
      fingerprint: fingerprints[row.index] ?? null,
      mop: row.mop,
      text: keyOf(row.description),
      category,
      // A held sub-account row is one leg of a move by its wording, whatever its category counts.
      categoryExcluded: row.held || (category !== null && excludedCategory(category)),
      categoryLoan: isLoan,
      personKey: extractedPerson ? personNameKey(extractedPerson) : null,
      transferSignal: row.held || signalled(row.description, row.row.beneficiary, row.row.payor),
      rank: [
        1,
        row.type === 'transfer' ? 0 : 1,
        row.rawType === 'transfer' ? 0 : 1,
        dayNumber(row.date),
        row.index,
      ],
      sourceId: null,
    };
  };
  // The category a row would have by itself, for the record of a link that takes it away.
  const categoryBefore = (row: ResolvedRow): PlannedLink['second'] => {
    if (row.type === 'transfer') return { categoryId: null, categoryName: '', filed: null };
    const filing = filings.get(row.index);
    if (!filing) {
      const held = heldCategoryOf(keyOf(row.categoryName), row.type);
      return { categoryId: held?.id ?? null, categoryName: row.categoryName, filed: null };
    }
    return {
      categoryId: filing.id,
      categoryName: filing.name,
      filed: filing.by && { by: filing.by, at: null },
    };
  };
  // 4d. Rows that join a transaction the person added (shared/joinedLines.ts). Each look-alike is
  // paired one for one, the pairs the request names first while each still holds; then, for a
  // row or a stored side with several, the one that shares a payee word with it, or has the
  // category the import would file it under, before a nearer date, and a move between accounts
  // with a payment, or with a move between other accounts, last. shared/joinedLines.ts says what
  // makes a pair sure. Which join is the request's: the pairs it names, every sure one, or none.
  const joinRequest = readJoinsRequest(options.joins);
  const readWords = nameReader();
  const wordsOf = (...texts: unknown[]): Set<string> =>
    new Set(texts.flatMap((value) => readWords(text(value)).words).filter(namesSomeone));
  const resolvedByIndex = new Map(resolved.map((row) => [row.index, row]));
  /**
   * The category the import would give a row by itself: whether it says more than a keyword, and
   * whether the person said it, in their file or on the preview.
   */
  const fileOf = (
    row: ResolvedRow
  ): { id: number | null; name: string; speaks: boolean; said: boolean } | null => {
    if (row.type === 'transfer') return null;
    const filing = filings.get(row.index);
    if (filing) {
      if (!filing.name) return null;
      const speaks = filing.chosen || (filing.by !== null && filing.by !== 'keyword');
      return { id: filing.id, name: filing.name, speaks, said: filing.chosen };
    }
    if (!categorySpeaks(row.categoryName)) return null;
    const held = heldCategoryOf(keyOf(row.categoryName), row.type);
    return { id: held?.id ?? null, name: row.categoryName, speaks: true, said: true };
  };
  /** A stored row's category, and what the app filed it by while it is still the app's choice. */
  const storedCategoryOf = (stored: ExistingImportTransaction) => {
    const id = typeof stored.category_id === 'number' ? stored.category_id : null;
    const name = id === null ? null : (categoryById.get(id)?.name ?? null);
    const mark = filedMarkOf(stored);
    return { id, name, mark, said: mark === null || mark.by === 'accepted' };
  };
  const sameCategory = (
    filed: { id: number | null; name: string },
    stored: { id: number | null; name: string | null }
  ) =>
    filed.id !== null && stored.id !== null
      ? filed.id === stored.id
      : keyOf(filed.name) === keyOf(stored.name);
  // Each row's and each stored row's words and category read once: a busy ledger has hundreds of
  // candidates per line.
  const rowWords = new Map<number, Set<string>>();
  const storedWords = new Map<ExistingImportTransaction, Set<string>>();
  const rowFiled = new Map<number, ReturnType<typeof fileOf>>();
  const filedOf = (index: number) => {
    if (!rowFiled.has(index)) rowFiled.set(index, fileOf(resolvedByIndex.get(index)!));
    return rowFiled.get(index)!;
  };
  const sharesWord = (index: number, stored: ExistingImportTransaction): boolean => {
    let mine = rowWords.get(index);
    if (!mine) {
      const row = resolvedByIndex.get(index)!;
      mine = wordsOf(row.description, row.row.beneficiary, row.row.payor);
      rowWords.set(index, mine);
    }
    let theirs = storedWords.get(stored);
    if (!theirs) {
      theirs = wordsOf(stored.description, stored.beneficiary, stored.payor);
      storedWords.set(stored, theirs);
    }
    for (const word of mine) if (theirs.has(word)) return true;
    return false;
  };
  const movesMoney = (stored: ExistingImportTransaction) => text(stored.type) === 'transfer';
  /** Two moves between accounts, and not the same ones. */
  const otherMoves = (index: number, stored: ExistingImportTransaction): boolean => {
    const row = resolvedByIndex.get(index)!;
    if (row.type !== 'transfer' || !movesMoney(stored)) return false;
    const differ = (mine: number | null, theirs: number | null | undefined) =>
      mine !== null && typeof theirs === 'number' && mine !== theirs;
    return (
      differ(row.accountId, stored.account_id) ||
      differ(row.transferAccountId, stored.transfer_account_id)
    );
  };
  /**
   * A line read as a move between accounts, and a payment: a cash withdrawal is no grocery bill of
   * the same amount. The other way round says nothing: a statement lists its side of a typed move
   * as a plain payment.
   */
  const moveOnPayment = (index: number, stored: ExistingImportTransaction): boolean =>
    resolvedByIndex.get(index)!.type === 'transfer' && !movesMoney(stored);
  const rankOf = (index: number, stored: ExistingImportTransaction): number => {
    if (otherMoves(index, stored)) return 2;
    const shares = sharesWord(index, stored);
    if (moveOnPayment(index, stored)) return shares ? 1 : 2;
    if (shares || resolvedByIndex.get(index)!.type === 'transfer') return 0;
    const filed = filedOf(index);
    return filed !== null && sameCategory(filed, storedCategoryOf(stored)) ? 0 : 1;
  };
  const sureOf = (index: number, stored: ExistingImportTransaction): boolean => {
    if (otherMoves(index, stored)) return false;
    if (moveOnPayment(index, stored)) return sharesWord(index, stored);
    const filed = filedOf(index);
    if (!filed || !filed.speaks || !categorySpeaks(filed.name)) return true;
    const theirs = storedCategoryOf(stored);
    // Filed as a payment, against a typed move; or under another category than the row has, which
    // the app's own keyword guess does not count as.
    if (!movesMoney(stored)) {
      if (!categorySpeaks(theirs.name) || theirs.mark?.by === 'keyword') return true;
      if (sameCategory(filed, theirs)) return true;
    }
    return !(filed.said && (movesMoney(stored) || theirs.said)) && sharesWord(index, stored);
  };
  // A row whose category says nothing (none, the catch-all, the app's keyword guess) takes the one
  // the import files the line under, when that says more than a keyword. So does one the app filed
  // by anything else, when the person's own file or pick says another. A category the person gave
  // is never touched, and a transfer has none.
  const fillOf = (index: number, stored: ExistingImportTransaction): PlannedJoin['fill'] => {
    const row = resolvedByIndex.get(index)!;
    if (row.type === 'transfer' || text(stored.type) === 'transfer') return null;
    const filed = filedOf(index);
    if (!filed || !filed.speaks || !categorySpeaks(filed.name) || filed.id === null) return null;
    const theirs = storedCategoryOf(stored);
    if (categorySpeaks(theirs.name) && theirs.mark?.by !== 'keyword') {
      if (theirs.said || !filed.said) return null;
    }
    if (filed.id === theirs.id) return null;
    const category = categoryById.get(filed.id);
    if (!category) return null;
    return {
      categoryId: filed.id,
      filed: categoryBefore(row).filed,
      before: { categoryId: theirs.id, filed: theirs.mark },
    };
  };
  const storedById = new Map<number, ExistingImportTransaction>();
  for (const stored of storedNow) {
    if (typeof stored.id === 'number') storedById.set(stored.id, stored);
  }
  const asked = Array.isArray(joinRequest) ? joinRequest : [];
  const askedPairs = new Set(asked.map(({ index, transactionId }) => `${index}:${transactionId}`));
  const lookAlikePairs = pairLookAlikes(lookAlikeFound, {
    rank: rankOf,
    first: asked.flatMap(({ index, transactionId }) => {
      const item = storedById.get(transactionId);
      return item ? [{ at: index, item }] : [];
    }),
  });
  const joins: PlannedJoin[] = [];
  const joinPairs: PlannedJoinPair[] = [];
  const joinedIndex = new Set<number>();
  for (const [index, stored] of [...lookAlikePairs].sort(([a], [b]) => a - b)) {
    const row = resolvedByIndex.get(index)!;
    const transactionId = stored.id as number;
    const sure = sureOf(index, stored);
    const joined = joinRequest === 'sure' ? sure : askedPairs.has(`${index}:${transactionId}`);
    const line = {
      date: row.date,
      description: row.description,
      amount: row.amount,
      currency: row.currency,
    };
    const category = storedCategoryOf(stored);
    const fill = fillOf(index, stored);
    joinPairs.push({
      index,
      transactionId,
      sure,
      joined,
      line,
      transaction: {
        date: readImportDate(stored.date) || text(stored.date),
        description: text(stored.description),
        categoryId: category.id,
        category: category.name,
        filled: fill && {
          categoryId: fill.categoryId,
          category: categoryById.get(fill.categoryId)?.name ?? '',
          filedBy: fill.filed?.by ?? null,
        },
      },
    });
    if (!joined) continue;
    joinedIndex.add(index);
    joins.push({
      index,
      transactionId,
      source: sourceByIndex.get(index) ?? sourceFor(row),
      second: categoryBefore(row),
      line,
      fill,
    });
  }
  // A pair the request named that no longer holds: its row comes in as its own, and is named.
  const survivorIndex = new Set(survivors.map((row) => row.index));
  const joinLost = asked.filter(
    ({ index }, at) =>
      survivorIndex.has(index) &&
      !joinedIndex.has(index) &&
      asked.findIndex((pair) => pair.index === index) === at
  );
  if (joinedIndex.size > 0) {
    for (let i = survivors.length - 1; i >= 0; i--) {
      if (joinedIndex.has(survivors[i]!.index)) survivors.splice(i, 1);
    }
  }
  // A row in a checked period that did not join waits at its check after all.
  for (const [index, held] of waitsUnlessJoined) {
    if (joinedIndex.has(index)) continue;
    checkedPeriod.push(held);
    const at = survivors.findIndex((row) => row.index === index);
    if (at >= 0) survivors.splice(at, 1);
  }
  checkedPeriod.sort((a, b) => a.index - b.index);
  // Each waiting row's twin: a transaction here that it may be, so the person can say whether it
  // is the same payment (shared/waitingQuestion.ts). Not one a line joins or changes here.
  if (checkedPeriod.length > 0) {
    const spoken = new Set<number>([
      ...joins.map(({ transactionId }) => transactionId),
      ...editedHere,
    ]);
    const free = (stored: ExistingImportTransaction) =>
      typeof stored.id === 'number' && !spoken.has(stored.id);
    const recognisedHere = new Set(recognisedAs.keys());
    const lines =
      connection.kind === 'sheet'
        ? entries.flatMap((entry) => {
            const stored = entry.transaction;
            if (
              stored === null ||
              entry.used ||
              entry.held ||
              entry.deleted ||
              entry.connection !== ownConnection ||
              entry.stored.kind !== 'sheet' ||
              entry.state === 'pending' ||
              entry.state === 'reverted' ||
              recognisedHere.has(stored) ||
              !free(stored)
            ) {
              return [];
            }
            return [
              {
                item: stored,
                row: ledgerRowOfStored(stored),
                texts: [text(entry.stored.raw_description), text(stored.description)],
              },
            ];
          })
        : [];
    const twins = heldRowTwins(
      checkedPeriod.flatMap((held) => {
        const row = heldRowOf.get(held.index);
        return row
          ? [{ index: held.index, row: ledgerRowOf(row), description: row.description }]
          : [];
      }),
      storedLedger.filter((entry) => free(entry.item)),
      connection.statement ? 'statement' : 'ledger',
      lines
    );
    for (const held of checkedPeriod) held.twin = twins.get(held.index)?.id ?? null;
  }
  // The rows the person added that a line joins now, or before, take no part in linking moves.
  const joinedRows = joinedRowIds(catalog.reviews ?? []);
  for (const { transactionId } of joins) joinedRows.add(transactionId);

  const incoming = new Map<string, ResolvedRow>();
  const candidates: LinkCandidate[] = [];
  for (const row of survivors) {
    const candidate = candidateOfRow(row);
    if (!candidate) continue;
    candidates.push(candidate);
    incoming.set(candidate.ref, row);
  }
  let storedByRef = new Map<
    string,
    { transaction: ExistingImportTransaction; source: ExistingImportSource }
  >();
  if (candidates.length > 0) {
    const windowDays = linkSettings.reviewWindowDays;
    const incomingDays = candidates.map((candidate) => dayNumber(candidate.date));
    const storedSet = storedLinkCandidates({
      transactions: storedNow.filter(
        ({ id }) => typeof id !== 'number' || !(joinedRows.has(id) || editedHere.has(id))
      ),
      sources: catalog.sources ?? [],
      categories: catalog.categories,
      people: catalog.people ?? [],
      transferRules: rules,
      defaultCurrency,
      dayRange: {
        first: Math.min(...incomingDays) - windowDays,
        last: Math.max(...incomingDays) + windowDays,
      },
    });
    candidates.push(...storedSet.candidates);
    storedByRef = storedSet.byRef;
  }
  const decisions = storedPairDecisions(catalog.reviews ?? []);
  const matches = matchTransfers(candidates, linkSettings, { needsIncoming: true, decisions });
  const linkMatches = matches.filter((match) => match.outcome === 'link');
  const reviewMatches = linking ? matches.filter((match) => match.outcome === 'review') : [];

  const refOfAccount = (id: number | null): AccountRef | null => {
    if (id === null) return null;
    const name = nameById.get(id);
    const key = name === undefined ? '' : keyOf(name);
    return key && plannedByKey.has(key) ? { planned: key } : { id };
  };
  const keyOfAccount = (id: number | null): string | null => {
    if (id === null) return null;
    const name = nameById.get(id);
    return name === undefined ? null : keyOf(name);
  };
  const descriptionOf = (candidate: LinkCandidate): string => {
    const row = incoming.get(candidate.ref);
    if (row) return row.description;
    return text(storedByRef.get(candidate.ref)?.transaction.description);
  };
  const notesOf = (candidate: LinkCandidate): string => {
    const row = incoming.get(candidate.ref);
    if (row) return text(row.row.notes);
    return text(storedByRef.get(candidate.ref)?.transaction.notes);
  };
  const legLabel = (match: LinkMatch): string => {
    const leg = match.other === match.fromLeg ? 'from' : 'to';
    const account = leg === 'from' ? match.from : match.to;
    return linkedNoteLabel(
      account === null ? 'Other' : (nameById.get(account) ?? 'Other'),
      match.other.statementAccount !== null
    );
  };
  const proposalOf = (match: LinkMatch, description: string): PlannedTransferProposal => ({
    from: refOfAccount(match.from),
    to: refOfAccount(match.to),
    amount: match.kept.amount,
    currency: match.kept.currency,
    date: match.date,
    transferDate: match.transferDate,
    description,
  });
  const detailOf = (match: LinkMatch): PlannedPairDetail => ({
    reasons: match.outcome === 'review' ? [...match.reasons] : [],
    gap: match.gap,
    shape: match.shape,
    bothMoves: match.kept.kind === 'move' && match.other.kind === 'move',
    secondLeg: match.other === match.fromLeg ? 'from' : 'to',
    secondStatement: match.other.statementAccount !== null,
    destinations: (match.destinations ?? []).map((id) => refOfAccount(id)),
  });
  const rowRefOf = (candidate: LinkCandidate): LinkRowRef => {
    const row = incoming.get(candidate.ref);
    if (row) return { index: row.index };
    const stored = storedByRef.get(candidate.ref)!;
    return { transactionId: stored.transaction.id as number, sourceId: stored.source.id };
  };

  const links: PlannedLink[] = [];
  const linkedRows = new Set<number>();
  const mirrorPairs: LinkMatch[] = [];
  for (const match of linkMatches) {
    mirrorPairs.push(match);
    if (!linking) continue;
    const otherRow = incoming.get(match.other.ref);
    if (!otherRow) continue;
    const keptRow = incoming.get(match.kept.ref);
    const keptDescription = descriptionOf(match.kept);
    const otherDescription = descriptionOf(match.other);
    const description = linkedDescription(keptDescription, otherDescription);
    const label = legLabel(match);
    const keptNotes = notesOf(match.kept);
    const notes = linkedNotes(keptNotes, description, label, otherDescription);
    const noteLine =
      notes === keptNotes ? null : linkedNoteLine(description, label, otherDescription);
    let restore: LinkRestore;
    let update: PlannedLink['update'] = null;
    if (keptRow) {
      restore = {
        type: keptRow.type,
        account: refOfAccount(keptRow.accountId),
        transferAccount: refOfAccount(keptRow.transferAccountId),
        ...categoryBefore(keptRow),
        date: keptRow.date,
        transferDate: null,
        description: keptRow.description,
        notes: keptNotes,
        noteLine,
      };
      // The kept row is this import's own: it is planned as the linked transfer.
      keptRow.type = 'transfer';
      keptRow.account = keyOfAccount(match.from);
      keptRow.transferAccount = keyOfAccount(match.to);
      keptRow.accountId = match.from;
      keptRow.transferAccountId = match.to;
      keptRow.categoryName = '';
      keptRow.markedCategory = false;
      // A held sub-account row that links is the transfer it was waiting for.
      if (keptRow.held) {
        keptRow.held = false;
        keptRow.issue = null;
      }
      keptRow.date = match.date;
      keptRow.description = description;
      linkedPlans.set(keptRow.index, { transferDate: match.transferDate, notes });
    } else {
      const stored = storedByRef.get(match.kept.ref)!.transaction;
      restore = {
        type: text(stored.type),
        account: refOfAccount(stored.account_id ?? null),
        transferAccount: refOfAccount(stored.transfer_account_id ?? null),
        categoryId: typeof stored.category_id === 'number' ? stored.category_id : null,
        categoryName: '',
        filed: filedMarkOf(stored),
        date: readImportDate(stored.date) || text(stored.date),
        transferDate: text(stored.transfer_date) || null,
        description: keptDescription,
        notes: keptNotes,
        noteLine,
      };
      update = {
        id: stored.id as number,
        type: 'transfer',
        account: refOfAccount(match.from) as AccountRef,
        transferAccount: refOfAccount(match.to) as AccountRef,
        date: match.date,
        transferDate: match.transferDate,
        description,
        notes,
      };
    }
    links.push({
      index: otherRow.index,
      kept: rowRefOf(match.kept),
      shape: match.shape === 'a' ? 'a' : 'b',
      source: sourceByIndex.get(otherRow.index) ?? sourceFor(otherRow),
      proposal: proposalOf(match, description),
      update,
      restore,
      second: categoryBefore(otherRow),
      detail: detailOf(match),
    });
    linkedRows.add(otherRow.index);
  }
  if (linkedRows.size > 0) {
    for (let i = survivors.length - 1; i >= 0; i--) {
      if (linkedRows.has(survivors[i]!.index)) survivors.splice(i, 1);
    }
  }
  const reviews: PlannedReview[] = reviewMatches.map((match) => {
    const description = linkedDescription(descriptionOf(match.kept), descriptionOf(match.other));
    return {
      kind: match.shape === 'c' ? 'card_wallet' : 'pair',
      first: rowRefOf(match.kept),
      second: rowRefOf(match.other),
      reason: transferReviewReason(match.reasons, linkSettings),
      proposal: proposalOf(match, description),
      detail: detailOf(match),
    };
  });
  // A held sub-account row that pairs with nothing waits on its own: for the move that funded it to
  // come in with a later import, or for an account for its sub-account.
  if (linking) {
    const paired = new Set(matches.flatMap((match) => [match.kept.ref, match.other.ref]));
    for (const row of survivors) {
      if (!row.held || paired.has(`i${row.index}`)) continue;
      const leaving = row.type === 'expense';
      reviews.push({
        kind: 'waiting',
        first: { index: row.index },
        second: null,
        reason: transferReviewReason(['sub_account'], linkSettings),
        proposal: {
          from: leaving ? refOfAccount(row.accountId) : null,
          to: leaving ? null : refOfAccount(row.accountId),
          amount: row.amount,
          currency: row.currency,
          date: row.date,
          transferDate: null,
          description: row.description,
        },
        detail: {
          reasons: ['sub_account'],
          gap: 0,
          shape: 'a',
          bothMoves: false,
          secondLeg: leaving ? 'to' : 'from',
          secondStatement: false,
          destinations: [],
        },
      });
    }
  }

  // 6. Categories, for the rows that will be imported. A row files under the category of its name
  // and type; an income row with none files under the expense category of its name, as money
  // back. An expense row with none gets an expense category of its name, even beside an income
  // category of that name (shared/importCategories.ts): every profile starts with income Gifts,
  // and a present bought is not one. Map columns types such a name Income by default, so Income in
  // `categoryTypes` is no sign the person chose it. A name the rule set sets to Income, or the
  // person picked as Income in Map columns (`pickedCategoryTypes`), and the mapping step still
  // does, is their choice, as `ruleRoles` names an account: its income category
  // keeps the expense rows too (Reimbursements: money paid out that comes back), one category, not
  // two. A name no category has gets one, of the type the mapping step sets, or with none set, the
  // rows' type (Expense when they use it both ways).
  const approvedRaw = options.approvedCategories;
  const gated = approvedRaw !== undefined;
  const approved = new Set(
    (Array.isArray(approvedRaw) ? approvedRaw : []).map((name: unknown) => keyOf(name))
  );
  for (const row of survivors) {
    const own = filings.get(row.index);
    if (!own || row.type === 'transfer') continue;
    row.categoryName = own.name;
    // Picking a category that is not there yet is a yes to making it.
    if (own.chosen && own.id === null) approved.add(keyOf(own.name));
  }
  const usage = new Map<string, { name: string; kinds: Set<string> }>();
  for (const row of survivors) {
    if (typeof filings.get(row.index)?.id === 'number') continue;
    if (!row.categoryName || !row.mayCreate) continue;
    const key = keyOf(row.categoryName);
    const seen = usage.get(key) ?? { name: row.categoryName, kinds: new Set<string>() };
    seen.kinds.add(row.type);
    usage.set(key, seen);
  }
  const toMake: PlannedCategory[] = [];
  const madeKeys = new Set<string>();
  // Held sub-account rows file under SUB_ACCOUNT_CATEGORY whatever the approved list says: it is
  // how they are read, not a name from the sheet, and without it they would count as income or
  // spending. So it is made unasked, and the preview names it in the held rows' issue instead.
  const heldUsed = survivors.some((row) => row.held);
  const unasked = (key: string): boolean => heldUsed && key === heldKey;
  const categoryOf = (row: ResolvedRow): CategoryRef | null => {
    const key = keyOf(row.categoryName);
    if (!key || row.type === 'transfer') return null;
    const settled = filings.get(row.index)?.id;
    if (typeof settled === 'number') return { id: settled };
    if (!row.mayCreate) {
      const found = categoryForImportRow(categories, row.categoryName, row.type);
      return found ? { id: found.id } : null;
    }
    const held = heldCategoryOf(key, row.type);
    if (held) return { id: held.id };
    const kinds = usage.get(key)?.kinds ?? new Set<string>();
    const role = typeOf(key);
    if (!madeKeys.has(key)) {
      const bothWays = kinds.has('income') && kinds.has('expense');
      // Beside an income category of the name, the one made is for its expense rows.
      const type = existingOf(key, 'income')
        ? 'expense'
        : role === 'income' || role === 'expense'
          ? role
          : bothWays
            ? 'expense'
            : row.type;
      toMake.push({
        name: usage.get(key)?.name ?? row.categoryName,
        key,
        type,
        excludeFromTotals: role === 'excluded' || role === 'loan' || unasked(key),
        holdsLoans: role === 'loan',
      });
      madeKeys.add(key);
    }
    return !gated || approved.has(key) || unasked(key) ? { make: key } : null;
  };
  // Expense rows first, so the list of new categories reads expense names before income ones.
  const categoryByIndex = new Map<number, CategoryRef | null>();
  for (const pass of ['expense', 'income'] as const) {
    for (const row of survivors) {
      if (row.type === pass) categoryByIndex.set(row.index, categoryOf(row));
    }
  }
  // Expense rows that still file under an income category: a name typed Income that the import
  // makes a category for, or one the rule set keeps in its income category. Named in section 7,
  // as Income is often a default nobody chose.
  const expenseInIncome = { rows: [] as number[], names: [] as string[] };
  for (const row of survivors) {
    const ref = row.type === 'expense' ? (categoryByIndex.get(row.index) ?? null) : null;
    // One the person picked, or filed expenses under before, is no default to point out.
    if (ref === null || filings.has(row.index)) continue;
    if ('id' in ref && spentUnder.has(ref.id)) continue;
    const filed =
      'id' in ref
        ? catalog.categories.find((category) => category.id === ref.id)
        : toMake.find((made) => made.key === ref.make);
    if (filed?.type !== 'income') continue;
    expenseInIncome.rows.push(row.index);
    if (!expenseInIncome.names.includes(filed.name)) expenseInIncome.names.push(filed.name);
  }

  // Rows of a value set to Excluded from totals, or held sub-account rows, that file under a
  // category the profile has with "Exclude from totals & charts" off still count. The import never
  // switches it: it names the category, per category, with the route that turns it on.
  // Likewise for a value set to Money lent or borrowed (`loan`) filing under an existing category
  // that has `holds_loans` off.
  const countedExcluded = new Map<number, { name: string; rows: number[] }>();
  const unmarkedLoan = new Map<number, { name: string; rows: number[] }>();
  for (const row of survivors) {
    if (row.type === 'transfer') continue;
    const catKey = keyOf(row.categoryName);
    const role = typeOf(catKey);
    const ref = categoryByIndex.get(row.index) ?? null;
    if (ref === null || !('id' in ref)) continue;
    const filed = categoryById.get(ref.id);
    if (!filed) continue;
    if (role === 'loan') {
      if (!excludedFlag(filed.holds_loans)) {
        const seen = unmarkedLoan.get(ref.id) ?? { name: filed.name, rows: [] };
        seen.rows.push(row.index);
        unmarkedLoan.set(ref.id, seen);
      }
      continue;
    }
    if (!row.held && role !== 'excluded') continue;
    if (excludedFlag(filed.exclude_from_totals)) continue;
    const seen = countedExcluded.get(ref.id) ?? { name: filed.name, rows: [] };
    seen.rows.push(row.index);
    countedExcluded.set(ref.id, seen);
  }

  // 6b. People & loan roles for surviving non-transfer loan rows (after dedup & transfer linking).
  const existingPersonByKey = new Map<string, { id: number; name: string }>();
  const existingPersonKeyById = new Map<number, string>();
  for (const p of catalog.people ?? []) {
    const pKey = p.name_key || personNameKey(p.name);
    if (pKey && !existingPersonByKey.has(pKey)) existingPersonByKey.set(pKey, p);
    if (pKey) existingPersonKeyById.set(p.id, pKey);
  }
  const plannedPeople: PlannedPerson[] = [];
  const plannedPeopleByKey = new Map<string, PlannedPerson>();

  // Index existing stored loan rows by (personKey, currency) with dates so importing historical
  // statements interleaves chronologically rather than treating every older row as occurring after
  // later repayments.
  type LoanTimelineEntry = {
    date: string;
    isIncoming: boolean;
    orderId: number;
    type: 'expense' | 'income';
    amount: number;
    explicitRole: LoanRole | null;
  };
  const storedLoanTimeline = new Map<string, LoanTimelineEntry[]>();
  for (const stored of storedNow) {
    if (typeof stored.transfer_group_id === 'string' && stored.transfer_group_id !== '') continue;
    if (typeof stored.person_id !== 'number') continue;
    if (typeof stored.category_id !== 'number') continue;
    const cat = categoryById.get(stored.category_id);
    if (!cat || !excludedFlag(cat.holds_loans)) continue;
    const pKey = existingPersonKeyById.get(stored.person_id);
    if (!pKey) continue;
    const sType = text(stored.type);
    if (sType !== 'expense' && sType !== 'income') continue;
    const curr = currencyOf(stored.currency, defaultCurrency);
    const openKey = `${pKey}\x00${curr}`;
    const entry: LoanTimelineEntry = {
      date: readImportDate(stored.date) || text(stored.date),
      isIncoming: false,
      orderId: typeof stored.id === 'number' ? stored.id : 0,
      type: sType,
      amount: Math.abs(Number(stored.amount) || 0),
      explicitRole: null,
    };
    const list = storedLoanTimeline.get(openKey);
    if (list) list.push(entry);
    else storedLoanTimeline.set(openKey, [entry]);
  }

  const madeByKey = new Map(toMake.map((c) => [c.key, c]));
  const isLoanRow = (row: ResolvedRow): boolean => {
    if (row.type !== 'expense' && row.type !== 'income') return false;
    const ref = categoryByIndex.get(row.index) ?? null;
    if (ref === null) return false;
    if ('id' in ref) return excludedFlag(categoryById.get(ref.id)?.holds_loans);
    return Boolean(madeByKey.get(ref.make)?.holdsLoans);
  };

  const personByIndex = new Map<number, PersonRef | null>();
  const loanRoleByIndex = new Map<number, LoanRole | null>();
  const unnamedLoanIndices: number[] = [];
  const survivingLoanRows = survivors
    .filter(isLoanRow)
    .sort((a, b) => a.date.localeCompare(b.date) || a.index - b.index);

  const incomingByBucket = new Map<string, LoanTimelineEntry[]>();
  for (const row of survivingLoanRows) {
    const flowType = row.type as 'expense' | 'income';
    const rawName = extractLoanPersonName({
      type: flowType,
      person: row.row.person,
      beneficiary: row.row.beneficiary,
      payor: row.row.payor,
    });
    const parsedRole = readLoanRole(row.row.loan_role);
    let explicitRole: LoanRole | null = 'value' in parsedRole ? parsedRole.value : null;
    if (explicitRole !== null) {
      const roleErrs = validateTransactionLoanFields({
        type: flowType,
        categoryHoldsLoans: true,
        personId: null,
        loanRole: explicitRole,
      });
      if (Object.keys(roleErrs).length > 0) explicitRole = null;
    }

    if (rawName === null) {
      personByIndex.set(row.index, null);
      loanRoleByIndex.set(
        row.index,
        explicitRole ?? (flowType === 'expense' ? 'lent' : 'borrowed')
      );
      unnamedLoanIndices.push(row.index);
      continue;
    }

    const pKey = personNameKey(rawName);
    const existing = existingPersonByKey.get(pKey);
    if (existing) {
      personByIndex.set(row.index, { id: existing.id });
    } else {
      if (!plannedPeopleByKey.has(pKey)) {
        const planned: PlannedPerson = { name: rawName, key: pKey };
        plannedPeople.push(planned);
        plannedPeopleByKey.set(pKey, planned);
      }
      personByIndex.set(row.index, { make: pKey });
    }

    const openKey = `${pKey}\x00${row.currency}`;
    const entry: LoanTimelineEntry = {
      date: row.date,
      isIncoming: true,
      orderId: row.index,
      type: flowType,
      amount: row.amount,
      explicitRole,
    };
    const bucket = incomingByBucket.get(openKey);
    if (bucket) bucket.push(entry);
    else incomingByBucket.set(openKey, [entry]);
  }

  for (const [openKey, incomingEntries] of incomingByBucket) {
    const combined: LoanTimelineEntry[] = [
      ...(storedLoanTimeline.get(openKey) ?? []),
      ...incomingEntries,
    ].sort((a, b) => {
      const cmp = a.date.localeCompare(b.date);
      if (cmp !== 0) return cmp;
      if (a.isIncoming !== b.isIncoming) return a.isIncoming ? 1 : -1;
      return a.orderId - b.orderId;
    });
    let open = 0;
    for (const item of combined) {
      if (item.isIncoming) {
        const role = item.explicitRole ?? inferLoanRole(item.type, open);
        loanRoleByIndex.set(item.orderId, role);
      }
      open += loanRowDelta(item.type, item.amount);
    }
  }
  unnamedLoanIndices.sort((a, b) => a - b);

  const refOf = (key: string | null, id: number | null): AccountRef | null => {
    if (key !== null && plannedByKey.has(key)) return { planned: key };
    return id === null ? null : { id };
  };
  const plannedRows: PlannedRow[] = survivors.map((row) => ({
    index: row.index,
    type: row.type,
    date: row.date,
    description: row.description,
    amount: row.amount,
    amountLocal: row.amountLocal,
    exchangeRate: row.exchangeRate,
    currency: row.currency,
    account: refOf(row.account, row.accountId),
    transferAccount: refOf(row.transferAccount, row.transferAccountId),
    category: categoryByIndex.get(row.index) ?? null,
    filedBy: categoryByIndex.get(row.index) ? (filings.get(row.index)?.by ?? null) : null,
    meansOfPayment: text(row.row.means_of_payment),
    beneficiary: text(row.row.beneficiary),
    payor: text(row.row.payor),
    notes: linkedPlans.get(row.index)?.notes ?? text(row.row.notes),
    transferDate: linkedPlans.get(row.index)?.transferDate ?? null,
    source: sourceByIndex.get(row.index) ?? sourceFor(row),
    person: personByIndex.get(row.index) ?? null,
    loanRole: loanRoleByIndex.get(row.index) ?? null,
  }));

  // 6b. Rows that look like a transaction already here and did not join it: imported, and named.
  const imported = new Set(plannedRows.map((row) => row.index));
  const likeStored = [...lookAlikePairs].filter(
    ([index]) => imported.has(index) && !joinedIndex.has(index)
  );

  // 6c. A statement read into the wrong account: another one has most of its rows already
  // (shared/otherAccount.ts). A row that waits at a balance check of the picked account is one of
  // them as much as a row that would be added there.
  const notHere = new Set([...plannedRows, ...checkedPeriod].map((row) => row.index));
  const statementFileOf = (row: ResolvedRow): number | null => {
    const file = options.statementFiles?.[row.index];
    return typeof file === 'number' ? file : null;
  };
  const elsewhere = connection.statement
    ? otherAccounts(
        resolved.map((row) => ({
          account: statementAccountOf(row),
          file: statementFileOf(row),
          way: statementSideOf(row) === 'from' ? 'out' : 'in',
          currency: row.currency,
          amount: row.amount,
          date: row.date,
          here: !notHere.has(row.index),
        })),
        storedNow.map(ledgerRowOfStored)
      ).map((found) => ({ ...found, rows: found.rows.map((at) => resolved[at]!.index) }))
    : [];

  // 7. What the person should know. One issue per kind of reading, counted over the rows that
  // will be imported, one for the moves recorded twice, and one note per value set to Account
  // that rows use as their category.
  const grouped = new Map<ImportIssueKind, { rows: number[]; names: string[] }>();
  const note = (kind: ImportIssueKind, index: number, name: string) => {
    const seen = grouped.get(kind) ?? { rows: [], names: [] };
    seen.rows.push(index);
    if (name && !seen.names.includes(name)) seen.names.push(name);
    grouped.set(kind, seen);
  };
  for (const row of survivors) {
    if (row.issue) note(row.issue, row.index, row.issueName);
    if (row.unknownMop) note('unknown_account', row.index, row.unknownMop);
  }
  for (const index of resolutionChanged) note('resolution_changed', index, '');
  for (const index of deletedBefore) note('deleted_before', index, '');
  for (const index of booked) note('pending_booked', index, '');
  for (const { index } of reverted) note('reverted', index, '');
  for (const [index, stored] of likeStored) {
    note('look_alike', index, text(stored.description).trim());
  }
  for (const { index, transactionId } of joins) {
    note('joined', index, text(storedById.get(transactionId)?.description).trim());
  }
  for (const { index } of joinLost) note('join_lost', index, '');
  for (const { index, line, change, kept } of edits) {
    if (change) note('row_edited', index, line.description);
    else if (kept) note(KEPT_NOTE[kept], index, line.description);
  }
  const issues: ImportIssue[] = [];
  // First, a statement whose rows are in another account: everything below is about its rows.
  for (const { picked, other, rows: indices, of } of elsewhere) {
    const names = [nameById.get(other) ?? '', nameById.get(picked) ?? ''];
    issues.push({
      kind: 'other_account',
      group: ISSUE_GROUP.other_account,
      rows: indices,
      names,
      message: importIssueMessage('other_account', indices.length, names, preview, undefined, of),
    });
  }
  for (const [kind, { rows: indices, names }] of grouped) {
    issues.push({
      kind,
      group: ISSUE_GROUP[kind],
      rows: indices,
      names,
      message: importIssueMessage(kind, indices.length, names, preview),
    });
  }
  // The pairs that link (or, with keep-both, would), and the pairs that wait for review.
  const indexOf = (candidate: LinkCandidate): number | null =>
    incoming.get(candidate.ref)?.index ?? null;
  if (mirrorPairs.length > 0) {
    const inPairs = [
      ...new Set(
        mirrorPairs.flatMap((match) =>
          [indexOf(match.kept), indexOf(match.other)].filter((i): i is number => i !== null)
        )
      ),
    ].sort((a, b) => a - b);
    const names: string[] = [];
    for (const match of mirrorPairs) {
      for (const id of [match.from, match.to]) {
        const name = id === null ? undefined : nameById.get(id);
        if (name !== undefined && !names.includes(name)) names.push(name);
      }
    }
    issues.push({
      kind: 'mirrored_move',
      group: ISSUE_GROUP.mirrored_move,
      rows: inPairs,
      names,
      message: importIssueMessage('mirrored_move', inPairs.length, names, preview, {
        pairs: mirrorPairs.length,
        linked: linking,
        windowDays: linkSettings.linkWindowDays,
      }),
      pairs: mirrorPairs.map((match) => {
        const stored = storedByRef.get(match.kept.ref);
        return {
          kept: indexOf(match.kept),
          keptTransactionId: stored ? (stored.transaction.id as number) : null,
          other: indexOf(match.other) as number,
          keptInApp: !match.kept.incoming,
          from: nameById.get(match.from) ?? '',
          to: match.to === null ? '' : (nameById.get(match.to) ?? ''),
          amount: match.kept.amount,
          currency: match.kept.currency,
          keptDate: match.kept.date,
          otherDate: match.other.date,
          transferDate: match.transferDate,
        };
      }),
    });
  }
  // The pairs that wait: a held row waiting alone is no pair, and its own finding names it.
  if (reviewMatches.length > 0) {
    const inReview = [
      ...new Set(
        reviewMatches.flatMap((match) =>
          [indexOf(match.kept), indexOf(match.other)].filter((i): i is number => i !== null)
        )
      ),
    ].sort((a, b) => a - b);
    issues.push({
      kind: 'transfer_review',
      group: ISSUE_GROUP.transfer_review,
      rows: inReview,
      names: [],
      message: importIssueMessage('transfer_review', inReview.length, [], preview, {
        pairs: reviewMatches.length,
        linked: false,
        windowDays: linkSettings.linkWindowDays,
      }),
    });
  }
  for (const [id, { name, rows: indices }] of countedExcluded) {
    issues.push({
      kind: 'excluded_counted',
      group: ISSUE_GROUP.excluded_counted,
      rows: indices,
      names: [name],
      message: importIssueMessage('excluded_counted', indices.length, [name], preview),
      category: { id, name },
      action: excludeCategoryAction(id),
    });
  }
  for (const [id, { name, rows: indices }] of unmarkedLoan) {
    issues.push({
      kind: 'loan_not_marked',
      group: ISSUE_GROUP.loan_not_marked,
      rows: indices,
      names: [name],
      message: importIssueMessage('loan_not_marked', indices.length, [name], preview),
      category: { id, name },
      action: markLoanCategoryAction(id),
    });
  }
  if (unnamedLoanIndices.length > 0) {
    issues.push({
      kind: 'unnamed_loan_rows',
      group: ISSUE_GROUP.unnamed_loan_rows,
      rows: unnamedLoanIndices,
      names: [],
      message: importIssueMessage('unnamed_loan_rows', unnamedLoanIndices.length, [], preview),
    });
  }
  if (expenseInIncome.rows.length > 0) {
    issues.push({
      kind: 'expense_in_income_category',
      group: ISSUE_GROUP.expense_in_income_category,
      rows: expenseInIncome.rows,
      names: expenseInIncome.names,
      message: importIssueMessage(
        'expense_in_income_category',
        expenseInIncome.rows.length,
        expenseInIncome.names,
        preview
      ),
    });
  }

  const marked = new Map<
    string,
    {
      name: string;
      rows: number;
      paidFrom: string[];
      notAccounts: string[];
      categorised: boolean;
      types: string[];
    }
  >();
  for (const row of survivors) {
    if (!row.markedCategory) continue;
    const seen = marked.get(row.cat) ?? {
      name: row.catRaw,
      rows: 0,
      paidFrom: [] as string[],
      notAccounts: [] as string[],
      categorised: (categoryByIndex.get(row.index) ?? null) !== null,
      types: [] as string[],
    };
    const paidFrom = row.accountId !== null ? nameById.get(row.accountId) : undefined;
    const list = paidFrom !== undefined ? seen.paidFrom : seen.notAccounts;
    const from = paidFrom ?? row.mopRaw;
    seen.rows++;
    if (!list.includes(from)) list.push(from);
    if (!seen.types.includes(row.type)) seen.types.push(row.type);
    marked.set(row.cat, seen);
  }
  const notes: ImportNote[] = [...marked.values()].map((found) => ({
    reason: markedAccountUsedAsCategoryNote({
      ...found,
      // A preview offers the category for the import to make.
      categorised: found.categorised || preview,
      preview,
    }),
  }));

  return {
    accountErrors,
    accounts,
    categories: toMake.filter(({ key }) => !gated || approved.has(key) || unasked(key)),
    newCategories: toMake.filter(({ key }) => !unasked(key)).map(({ name }) => name),
    // A row that linked is a transfer now, and has no category to work out.
    filing: {
      ...filing,
      rows: filing.rows.filter(({ index }) => categoryByIndex.has(index)),
    },
    // Each with the category its row is written under; one whose row has none is not taught.
    teaching: {
      entries: taught.entries.flatMap(({ categoryOf, ...entry }) => {
        const category = categoryOf === null ? null : (categoryByIndex.get(categoryOf) ?? null);
        return categoryOf !== null && category === null ? [] : [{ ...entry, category }];
      }),
      moves: taught.moves.flatMap(({ categoryOf, word, rows }) => {
        const category = categoryByIndex.get(categoryOf) ?? null;
        return category === null ? [] : [{ word, category, rows }];
      }),
    },
    withoutCategory: [...categoryByIndex.values()].filter((category) => category === null).length,
    people: plannedPeople,
    unnamedLoanRows: unnamedLoanIndices.length,
    rows: plannedRows,
    skipped,
    rowWarnings,
    notes,
    duplicates,
    linked: links.map((link) => link.index).sort((a, b) => a - b),
    links,
    reviews,
    sourceUpdates,
    edits,
    joins,
    joinPairs,
    joinLost,
    checkedPeriod,
    alreadyWaiting,
    booked,
    reverted,
    issues,
    handling,
    namesInRows,
    startDates,
  };
}
