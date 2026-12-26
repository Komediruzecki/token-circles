/**
 * Bank statement import — orchestration.
 *
 * Takes one or more uploaded files, detects the bank (unless forced), parses +
 * transforms each into canonical transactions, and concatenates them into a
 * single `{ headers, rows }` table ready for the app's existing mapping →
 * preview → execute flow. Per-file results and warnings are returned so the UI
 * can show what was detected and where it needs the user's input.
 */
import { rawOccurrencesOf } from '../transactionSources';
import { txnsToTable } from './canonical';
import { DEFAULT_CATEGORY_RULES } from './categoryRules';
import { decodeText } from './parse';
import { detectBank, getAdapter } from './registry';
import { STATEMENT } from './statement.messages';
import { DEFAULT_TRANSFER_RULES } from './transferRules';
import type {
  BankId,
  CategoryRuleSet,
  StatementMeta,
  TransferRuleSet,
  TransformContext,
} from './types';
import type { XlsxLoader } from './xlsx';

export interface BankFileInput {
  filename: string;
  bytes: Uint8Array;
  /** Force a specific bank (user override); otherwise auto-detected. */
  bankId?: BankId;
  /** Target app account for this file (auto-resolved or user-picked). */
  targetAccount?: string;
}

export interface ProcessOptions {
  categoryRules?: CategoryRuleSet;
  /**
   * The names of the categories the space being imported into has, so a built-in rule gives a
   * name it gave before where the space has it (TransformContext.categoryNames). Every caller
   * that categorizes a statement for a space passes them: the Bank imports tab and the Worker's
   * /api/v1/import.
   */
  categoryNames?: readonly string[];
  /**
   * The space's categories with their types (TransformContext.categories), so an expense row is
   * never given a category only income goes under. Both callers that pass categoryNames pass
   * these too; without them the names come from here.
   */
  categories?: ReadonlyArray<{ name: string; type?: string | null }>;
  transferRules?: TransferRuleSet;
  /** The user's known account names — for transfer counterpart typing. */
  knownAccounts?: string[];
  /** Supplies a spreadsheet reader for adapters whose statements are .xls/.xlsx. */
  xlsx?: XlsxLoader;
}

export interface FileResult {
  filename: string;
  bankId: BankId | null;
  confidence: number;
  targetAccount: string;
  count: number;
  meta: StatementMeta;
  error?: string;
}

export interface ProcessResult {
  headers: string[];
  rows: string[][];
  perFile: FileResult[];
  warnings: string[];
  /** Indices of `rows` that are copies of an earlier one: the same booking, given twice. */
  duplicateIndices: number[];
  /**
   * The statement line each row of `rows` was read from (CanonicalTxn.sourceLine), or the row
   * itself where the adapter kept none. A row's source record keeps it and fingerprints it.
   */
  sourceRows: string[][];
  /**
   * Each row's occurrence among the identical lines of its own file, 1, 2, 3 in file order,
   * counted over every row the file gave before any is left out (planImport `occurrences`).
   */
  occurrences: (number | null)[];
  /**
   * The account each row's statement is of, by name: the file's target account. '' for the rows of
   * a file that names each row's account (YNAB's register), which is no one account's statement.
   * A statement's transfer row names both accounts, and only this says which side it records
   * (planImport `statementAccounts`).
   */
  statementAccounts: string[];
  /**
   * The bank whose adapter read each row's statement, by id: the bank's own sub-account wording
   * (BankAdapter.subAccountPhrases) applies to its rows (planImport `statementBanks`).
   */
  statementBanks: string[];
  /** Which of the files given each row is from, counted from 0 (planImport `statementFiles`). */
  statementFiles: number[];
  /**
   * What the keyword rules made of each row's category (CanonicalTxn.categoryGuess): the category
   * they gave, '' where no rule matched and the row went to the fallback, null for a transfer and
   * where the file gave its own category (planImport `categoryGuesses`).
   */
  categoryGuesses: (string | null)[];
}

/** Build the signature-matching input for detection from raw bytes. */
export function toDetectInput(filename: string, bytes: Uint8Array) {
  return { filename, bytes, textPreview: decodeText(bytes.slice(0, 4096), 'utf-8') };
}

/** Fallback key when an adapter didn't supply a dedupKey: the canonical row itself. */
function rowKey(row: string[]): string {
  return row.map((c) => (c ?? '').trim()).join('\x01');
}

/** A row's dedup key, and whether no two bookings can share it (CanonicalTxn.uniqueLine). */
interface LineKey {
  key: string;
  unique: boolean;
}

/**
 * The rows that are copies, over the files in order. Two exports of one account that overlap both
 * give the shared days, so a line is a copy as many times as an earlier file gave it, and what a
 * later file has more of is kept. Inside one file a bank lists each booking once: the same line
 * twice is two payments (two tram tickets on one day), unless no two bookings can share that line.
 */
function copiesIn(files: LineKey[][]): number[] {
  const given = new Map<string, number>();
  const copies: number[] = [];
  let index = 0;
  for (const lines of files) {
    const here = new Map<string, number>();
    for (const { key, unique } of lines) {
      const times = (here.get(key) ?? 0) + 1;
      here.set(key, times);
      if (times <= (given.get(key) ?? 0) || (unique && times > 1)) copies.push(index);
      index++;
    }
    for (const [key, times] of here) given.set(key, Math.max(times, given.get(key) ?? 0));
  }
  return copies;
}

/**
 * A starting balance an adapter recorded for the file's own account (key '': a file that does
 * not name its accounts) belongs to the account the file is imported into.
 */
function withTargetAccount(meta: StatementMeta, targetAccount: string): StatementMeta {
  const own = meta.startingBalances?.[''];
  if (!own) return meta;
  const { '': _own, ...named } = meta.startingBalances!;
  return { ...meta, startingBalances: { ...named, [targetAccount]: own } };
}

export async function processFiles(
  files: BankFileInput[],
  options: ProcessOptions = {}
): Promise<ProcessResult> {
  const categoryRules = options.categoryRules ?? DEFAULT_CATEGORY_RULES;
  const categories = options.categories ?? [];
  const categoryNames = options.categoryNames ?? categories.map((category) => category.name);
  const transferRules = options.transferRules ?? DEFAULT_TRANSFER_RULES;
  const knownAccounts = options.knownAccounts ?? [];

  const allRows: string[][] = [];
  const keysByFile: LineKey[][] = []; // per-row dedup keys, file by file, in allRows' order
  const allLines: string[][] = []; // the statement line of each row, aligned with allRows
  const allOccurrences: (number | null)[] = [];
  const allStatementAccounts: string[] = [];
  const allStatementBanks: string[] = [];
  const allStatementFiles: number[] = [];
  const allCategoryGuesses: (string | null)[] = [];
  const perFile: FileResult[] = [];
  const warnings: string[] = [];
  let headers: string[] = [];

  for (const [fileNumber, file] of files.entries()) {
    const detected = file.bankId
      ? { adapter: getAdapter(file.bankId), confidence: 1 }
      : detectBank(toDetectInput(file.filename, file.bytes));
    const adapter = detected?.adapter;

    if (!adapter) {
      perFile.push({
        filename: file.filename,
        bankId: null,
        confidence: 0,
        targetAccount: file.targetAccount || '',
        count: 0,
        meta: {},
        error: STATEMENT.noBank,
      });
      warnings.push(STATEMENT.unknownBank({ file: file.filename }));
      continue;
    }

    try {
      const parsed = await adapter.parse(file.bytes, file.filename, {
        xlsx: options.xlsx,
        knownAccounts,
      });
      // Without a target account we can't set means_of_payment; fall back to the
      // bank label and warn so the row still imports (the user can remap it).
      const targetAccount = file.targetAccount || adapter.label;
      // A file that names each row's account (YNAB's register) needs no target account.
      if (!file.targetAccount && !parsed.meta.accounts?.length) {
        warnings.push(STATEMENT.noTarget({ file: file.filename, account: adapter.label }));
      }
      const ctx: TransformContext = {
        targetAccount,
        categoryRules,
        categoryNames,
        categories,
        transferRules,
        knownAccounts,
      };
      const txns = adapter.transform(parsed, ctx);
      for (const note of parsed.meta.warnings ?? [])
        warnings.push(STATEMENT.noteOnFile({ file: file.filename, note }));
      // Transfer ends that are not accounts yet. The mapping step lists every Means of Payment
      // and every transfer destination as an account, and the import creates the ones that do
      // not exist, so both ends land. Said up front so a name the rules got wrong can be caught.
      // A file that names its accounts (YNAB's register) creates them by design: nothing to say.
      // Only checked when a known-accounts list was supplied (otherwise we can't tell).
      if (knownAccounts.length > 0 && !parsed.meta.accounts?.length) {
        const known = new Set(knownAccounts.map((a) => a.toLowerCase()));
        const unknown = new Set<string>();
        for (const t of txns) {
          if (t.type !== 'Transfer') continue;
          for (const name of [t.meansOfPayment, t.category]) {
            if (name && !known.has(name.toLowerCase())) unknown.add(name);
          }
        }
        if (unknown.size > 0) {
          warnings.push(
            STATEMENT.newAccounts({ file: file.filename, names: [...unknown].join(', ') })
          );
        }
      }
      const table = txnsToTable(txns);
      headers = table.headers;
      allRows.push(...table.rows);
      // Per-row dedup key: the adapter's raw-row signature (keeps timestamps and
      // balance), or the canonical row as a fallback.
      keysByFile.push(
        txns.map((t, i) => ({
          key: t.dedupKey ?? rowKey(table.rows[i]),
          unique: t.uniqueLine === true,
        }))
      );
      const lines = txns.map((t, i) => t.sourceLine ?? table.rows[i]);
      allLines.push(...lines);
      allOccurrences.push(...rawOccurrencesOf(lines));
      const statementAccount = parsed.meta.accounts?.length ? '' : targetAccount;
      allStatementAccounts.push(...txns.map(() => statementAccount));
      allStatementBanks.push(...txns.map(() => adapter.id));
      allStatementFiles.push(...txns.map(() => fileNumber));
      allCategoryGuesses.push(...txns.map((t) => t.categoryGuess ?? null));
      perFile.push({
        filename: file.filename,
        bankId: adapter.id,
        confidence: detected?.confidence ?? 1,
        targetAccount,
        count: txns.length,
        meta: withTargetAccount(parsed.meta, targetAccount),
      });
    } catch (err) {
      perFile.push({
        filename: file.filename,
        bankId: adapter.id,
        confidence: detected?.confidence ?? 1,
        targetAccount: file.targetAccount || '',
        count: 0,
        meta: {},
        error: (err as Error).message,
      });
      warnings.push(STATEMENT.noteOnFile({ file: file.filename, note: (err as Error).message }));
    }
  }

  // If nothing produced rows, still return canonical headers for a stable UI.
  if (headers.length === 0) headers = txnsToTable([]).headers;
  return {
    headers,
    rows: allRows,
    perFile,
    warnings,
    duplicateIndices: copiesIn(keysByFile),
    sourceRows: allLines,
    occurrences: allOccurrences,
    statementAccounts: allStatementAccounts,
    statementBanks: allStatementBanks,
    statementFiles: allStatementFiles,
    categoryGuesses: allCategoryGuesses,
  };
}
