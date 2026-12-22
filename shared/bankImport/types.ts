import type { ParseDeps } from './xlsx';

/**
 * Bank statement import — shared types.
 *
 * The subsystem turns a bank's raw CSV/XLS statement into the app's canonical
 * import row shape (see `canonical.ts`), which the existing column-mapping →
 * preview → `/api/import/execute` pipeline consumes unchanged. Adding a bank is
 * a matter of implementing `BankAdapter` and registering it in `registry.ts`.
 */

/** Supported bank identifiers. Extend by adding an adapter + a registry entry. */
export type BankId =
  'revolut' | 'erste' | 'pbz' | 'ynab' | 'n26' | 'wise' | 'ing' | 'sparkasse' | 'dkb';

/**
 * Transaction type in the app's canonical vocabulary. `/api/import/execute`
 * lowercases these and matches 'income' | 'expense' | 'transfer'.
 */
export type CanonicalType = 'Expense' | 'Income' | 'Transfer';

/** One decoded-but-untransformed row from a statement (a matrix row of cells). */
export type RawRow = string[];

/**
 * A single normalized transaction in the app's canonical import shape. Field
 * names map 1:1 to the app's import FIELD_NAMES so the existing auto-detection
 * and execute pipeline consume them without changes.
 */
export interface CanonicalTxn {
  /** yyyy-mm-dd preferred (the app re-normalizes, but adapters emit ISO). */
  date: string;
  type: CanonicalType;
  /** Source/primary account name — links to an existing app account by name. */
  meansOfPayment: string;
  /** Category name, or the destination account name for a resolved transfer. */
  category: string;
  /**
   * What the keyword rules made of an income or expense row: the category the rule that matched
   * gives, or '' when none did and `category` is the fallback. Absent for a transfer, and where
   * the file's own category is used.
   */
  categoryGuess?: string;
  /** Absolute value; the app applies Math.abs and derives direction from `type`. */
  amount: number;
  currency: string;
  description: string;
  beneficiary?: string;
  payor?: string;
  notes?: string;
  /**
   * Signature of the source statement row (full timestamps/balance) used for
   * within-batch duplicate detection. Not serialized into the visible import row.
   */
  dedupKey?: string;
  /**
   * The line carries something no two bookings share: a running balance, an id or a time to the
   * second. The same line twice in one file is then one booking listed twice. Without it, two equal
   * lines are two payments, since a bank lists each booking once (process.ts copiesIn).
   */
  uniqueLine?: boolean;
  /**
   * The statement's own line the row was read from, cell by cell, as the adapter read it. The
   * row's source record keeps it (raw_row) and fingerprints it (shared/transactionSources.ts
   * rawFingerprint), so a statement read again is matched by its own lines, whatever the canonical
   * row makes of them. Not serialized into the visible import row either.
   */
  sourceLine?: string[];
}

/** Statement-level metadata sniffed during parsing (used for account routing). */
export interface StatementMeta {
  iban?: string;
  currency?: string;
  /** Last 4 digits of the account/card, when present in the statement. */
  accountLast4?: string;
  holder?: string;
  /**
   * The accounts a multi-account export assigns its rows to (YNAB's register names one per
   * row). When present, each row imports into its own account and the file needs no target
   * account chosen for it.
   */
  accounts?: string[];
  /**
   * Opening balances the export records as rows rather than as transactions (YNAB's
   * "Starting Balance"), by account name. They are not income: the import offers them as
   * the starting balance of each account it creates.
   */
  startingBalances?: Record<string, { amount: number; date: string }>;
  /**
   * What the adapter skipped or changed while reading the file, in words for the person
   * importing it. `processFiles` prefixes each with the file name.
   */
  warnings?: string[];
}

/** A parsed statement: the raw data rows plus sniffed metadata. */
export interface ParsedStatement {
  rows: RawRow[];
  meta: StatementMeta;
}

/** Input handed to `BankAdapter.detect()` for signature matching. */
export interface DetectInput {
  filename: string;
  /** First few KB decoded as UTF-8 (best-effort; empty/garbage for binary files). */
  textPreview: string;
  /** Raw bytes, for magic-number sniffing (e.g. the XLS OLE header). */
  bytes: Uint8Array;
}

/** A category keyword rule: match any keyword in the text → assign `category`. */
export interface CategoryRule {
  category: string;
  /**
   * The names this rule gave before `category`, oldest first. A space that has a category under
   * one of them keeps getting this rule's rows there (categoryRules.ts, `ruleCategory`). The
   * built-in rules list them, and a rule set the user saves keeps them until the user gives the
   * rule another category.
   */
  formerly?: string[];
  keywords: string[];
}
export type CategoryRuleSet = CategoryRule[];

/** Transfer-detection configuration. */
export interface TransferRuleSet {
  /** Account names the user owns — both endpoints of an internal transfer. */
  ownAccounts: string[];
  /** Description keywords that indicate a transfer (e.g. 'top-up', 'transfer'). */
  keywords: string[];
  /**
   * Map a counterpart signature (a lowercased keyword or a card's last 4 digits)
   * to a known account name, so a two-sided transfer can name its other endpoint.
   * E.g. { '1111': 'Erste Current', 'ibkr': 'IB' }.
   */
  counterparts: Record<string, string>;
}

/** Context passed to `BankAdapter.transform()`. */
export interface TransformContext {
  /** The app account this statement belongs to (auto-resolved or user-picked). */
  targetAccount: string;
  categoryRules: CategoryRuleSet;
  /**
   * The names of the categories the space being imported into has. A rule gives a name it gave
   * before (`CategoryRule.formerly`) where the space has a category under it. Left out, every
   * rule gives the name it gives now.
   */
  categoryNames?: readonly string[];
  /**
   * The space's categories with their types, as far as the caller has them. An expense row takes
   * no built-in keyword's category that only income goes under (classify.ts
   * `expenseKeywordFilter`); left out, the guess on the category's name decides.
   */
  categories?: ReadonlyArray<{ name: string; type?: string | null }>;
  transferRules: TransferRuleSet;
  /** The user's known account names — for counterpart resolution + account typing. */
  knownAccounts: string[];
}

/**
 * A pluggable bank adapter. Adding a bank = implement this and register it.
 * `parse` and `transform` are split so parsing (I/O-ish, format-specific) is
 * independently testable from the business transform.
 */
export interface BankAdapter {
  id: BankId;
  label: string;
  /** Accepted file extensions (lowercase, no dot), e.g. ['csv'] or ['xls']. */
  accept: string[];
  /**
   * The bank's own generic wording for a move between its accounts, pockets and wallets, such as
   * Revolut's "To pocket" (shared/bankImport/subAccounts.ts): a row of its statements that starts
   * with one is a move inside the bank, never income or spending. Empty for a bank whose exports
   * have no such rows the app knows of.
   */
  subAccountPhrases: readonly string[];
  /** Confidence in [0, 1] that this file belongs to this bank. */
  detect(input: DetectInput): number;
  /**
   * Decode + split the file into a raw table plus statement metadata.
   * `deps` carries capabilities the runtime must supply (currently only an
   * xlsx reader, for adapters whose statements are spreadsheets); adapters
   * parsing plain text ignore it.
   */
  parse(bytes: Uint8Array, filename: string, deps?: ParseDeps): Promise<ParsedStatement>;
  /** Transform raw rows into canonical transactions. */
  transform(parsed: ParsedStatement, ctx: TransformContext): CanonicalTxn[];
}
