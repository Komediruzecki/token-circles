/**
 * The types an import gives the values in a sheet's category and account columns, on both
 * runtimes: the Import page's Map columns, a saved sheet's Sync and the daily cron's sync
 * (worker/src/import-sync.ts). One rule, so a row comes in the same however its sheet is synced.
 */
import { classifyCategory } from './categoryClassifier';

/**
 * What a value is: an income or an expense category, an account, a category kept out of totals
 * (`excluded`), or a category holding money lent or borrowed (`loan`). Both `excluded` and `loan`
 * rows keep their type, Expense or Income from the Type column or the amount's sign, and file
 * under that category, which counts in no total or chart (`categories.exclude_from_totals`,
 * migration 0042); balances move as usual. `loan` also sets `categories.holds_loans` (migration
 * 0050) and tracks per-person open balances in Who owes whom.
 */
export type ImportValueType = 'income' | 'expense' | 'account' | 'excluded' | 'loan';

/** Every type, in the order Map columns offers them. */
export const IMPORT_VALUE_TYPES: readonly ImportValueType[] = [
  'expense',
  'income',
  'account',
  'excluded',
  'loan',
];

/**
 * What the import knows before it reads a row: the profile's accounts and categories, and the
 * roles a rule set gives by name. Each is optional; without them the rows and the keyword guess
 * decide.
 */
export interface ImportTypeHints {
  /** The names of the profile's accounts: each is an account. */
  accounts?: readonly string[];
  /** The profile's categories: a name only one type has takes that type; a loan category takes `loan`. */
  categories?: ReadonlyArray<{
    name: string;
    type?: string | null;
    holds_loans?: boolean | number | null;
  }>;
  /** Roles a rule set gives by name. They win over everything but a saved sheet's own types. */
  roles?: Readonly<Record<string, ImportValueType>>;
}

/** Rows as read from the sheet, and the column each field was matched to. */
type Rows = readonly (readonly (string | undefined)[])[];
type Mapping = Readonly<Record<string, number | undefined>>;

const cell = (row: readonly (string | undefined)[], index: number | undefined): string =>
  index === undefined ? '' : String(row[index] ?? '').trim();

/** Every distinct value of the category column, in the order the rows bring them. */
export function categoryValues(rows: Rows, mapping: Mapping): string[] {
  const values = new Set<string>();
  for (const row of rows) {
    const name = cell(row, mapping.category);
    if (name) values.add(name);
  }
  return [...values];
}

/**
 * Every distinct Means of Payment value, and the Category value of every row the sheet calls a
 * transfer: the values the rows use where an account goes. Most name accounts, but not all: a
 * refund row often carries the category it refunds in Means of Payment (freshImportTypes).
 */
export function accountValues(rows: Rows, mapping: Mapping): string[] {
  const names = new Set<string>();
  for (const row of rows) {
    const means = cell(row, mapping.means_of_payment);
    if (means) names.add(means);
    const destination = cell(row, mapping.category);
    if (destination && cell(row, mapping.type).toLowerCase() === 'transfer') {
      names.add(destination);
    }
  }
  return [...names];
}

/**
 * The types a fresh import gives the rows' values, first rule that applies:
 *   1. the role a rule set gives the name (the only way a value starts as `excluded`);
 *   2. an account the profile has is an account;
 *   3. a category the profile has under one type keeps that type;
 *   4. a value the keyword guess reads as an account is one;
 *   5. a value the rows use more often as an account (a Means of Payment, a transfer's
 *      destination) than as the Category of an expense or income is an account;
 *   6. every other value takes the keyword guess.
 *
 * Being a Means of Payment somewhere is not enough on its own. A refund row often carries the
 * category it refunds in Means of Payment and the account in Category, and typing every Means of
 * Payment value as an account made an account of each category that had a refund.
 */
export function freshImportTypes(
  rows: Rows,
  mapping: Mapping,
  hints: ImportTypeHints = {}
): Record<string, ImportValueType> {
  const fold = (name: string) => name.trim().toLowerCase();
  const roles = new Map<string, ImportValueType>();
  for (const [name, role] of Object.entries(hints.roles ?? {})) {
    if (!roles.has(fold(name))) roles.set(fold(name), role);
  }
  const accounts = new Set((hints.accounts ?? []).map(fold));
  const categoryTypes = new Map<string, Set<string>>();
  const loanCategoryKeys = new Set<string>();
  for (const { name, type, holds_loans } of hints.categories ?? []) {
    if (type !== 'income' && type !== 'expense') continue;
    const folded = fold(name);
    const types = categoryTypes.get(folded) ?? new Set<string>();
    types.add(type);
    categoryTypes.set(folded, types);
    if (holds_loans === true || holds_loans === 1) loanCategoryKeys.add(folded);
  }
  const asAccount = new Map<string, number>();
  const asCategory = new Map<string, number>();
  const count = (uses: Map<string, number>, name: string) =>
    uses.set(name, (uses.get(name) ?? 0) + 1);
  for (const row of rows) {
    const means = cell(row, mapping.means_of_payment);
    const category = cell(row, mapping.category);
    if (means) count(asAccount, means);
    if (category) {
      const transfer = cell(row, mapping.type).toLowerCase() === 'transfer';
      count(transfer ? asAccount : asCategory, category);
    }
  }
  const types: Record<string, ImportValueType> = {};
  for (const name of [...categoryValues(rows, mapping), ...accountValues(rows, mapping)]) {
    if (name in types) continue;
    const key = fold(name);
    const role = roles.get(key);
    const known = categoryTypes.get(key);
    const guess = classifyCategory(name);
    types[name] =
      role ??
      (accounts.has(key)
        ? 'account'
        : loanCategoryKeys.has(key)
          ? 'loan'
          : known?.size === 1
            ? ([...known][0] as ImportValueType)
            : guess === 'account' || (asAccount.get(name) ?? 0) > (asCategory.get(name) ?? 0)
              ? 'account'
              : guess);
  }
  return types;
}

/**
 * The types a saved sheet's sync gives its rows' values. The saved types win for the values they
 * name; every other value is typed exactly as a fresh import types it, so a category the sheet
 * gained after it was saved does not fall to its amount's sign (an unsigned 12.00 in a new
 * Pharmacy is an expense, as Map columns would have it). Null when there is nothing to type: no
 * saved types and no category column, where each row keeps its Type column or its amount's sign.
 * The daily cron takes it for every sheet saved with types (worker/src/import-sync.ts).
 */
export function syncTypes(
  rows: Rows,
  mapping: Mapping,
  saved: Readonly<Record<string, ImportValueType>> | null | undefined,
  hints: ImportTypeHints = {}
): Record<string, ImportValueType> | null {
  if (saved && Object.keys(saved).length > 0) {
    return { ...freshImportTypes(rows, mapping, hints), ...saved };
  }
  return mapping.category !== undefined ? freshImportTypes(rows, mapping, hints) : null;
}
