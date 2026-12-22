import { checkChoicesStatement } from './importChoiceChecks';
import type { AppEnv } from './index';
import * as db from './db';
import { moveCategoryRows } from './filed-by';
import { planCategoryReset, resetKeepsIcon } from '../../shared/defaultCategories';
import type { Kind } from '../../shared/guidance/kinds';

/**
 * The categories a profile starts from, and what "Reset to defaults" sets it back to. Each expense
 * category carries its kind (shared/guidance/kinds.ts); income categories take none. Groceries and
 * Eating out replaced Food, which a reset renames to Groceries (shared/defaultCategories.ts).
 */
export const DEFAULT_CATEGORIES = [
  {
    type: 'income',
    name: 'Salary',
    color: '#22C55E',
    icon: 'briefcase',
    taxDeductible: 0,
    kind: null,
  },
  {
    type: 'income',
    name: 'Freelance',
    color: '#16A34A',
    icon: 'laptop',
    taxDeductible: 0,
    kind: null,
  },
  {
    type: 'income',
    name: 'Investments',
    color: '#15803D',
    icon: 'trending-up',
    taxDeductible: 0,
    kind: null,
  },
  { type: 'income', name: 'Gifts', color: '#86EFAC', icon: 'gift', taxDeductible: 0, kind: null },
  {
    type: 'expense',
    name: 'Housing',
    color: '#EF4444',
    icon: 'home',
    taxDeductible: 0,
    kind: 'housing',
  },
  {
    type: 'expense',
    name: 'Groceries',
    color: '#F97316',
    icon: 'shopping-cart',
    taxDeductible: 0,
    kind: 'groceries',
  },
  {
    type: 'expense',
    name: 'Eating out',
    color: '#84CC16',
    icon: 'utensils',
    taxDeductible: 0,
    kind: 'eating_out',
  },
  {
    type: 'expense',
    name: 'Transportation',
    color: '#EAB308',
    icon: 'car',
    taxDeductible: 0,
    kind: 'transport',
  },
  {
    type: 'expense',
    name: 'Utilities',
    color: '#8B5CF6',
    icon: 'zap',
    taxDeductible: 0,
    kind: 'utilities',
  },
  {
    type: 'expense',
    name: 'Healthcare',
    color: '#EC4899',
    icon: 'heart',
    taxDeductible: 1,
    kind: 'health',
  },
  {
    type: 'expense',
    name: 'Entertainment',
    color: '#06B6D4',
    icon: 'film',
    taxDeductible: 0,
    kind: 'leisure',
  },
  {
    type: 'expense',
    name: 'Insurance',
    color: '#3B82F6',
    icon: 'shield',
    taxDeductible: 0,
    kind: 'insurance',
  },
  {
    type: 'expense',
    name: 'Shopping',
    color: '#D946EF',
    icon: 'shopping-bag',
    taxDeductible: 0,
    kind: 'shopping',
  },
  {
    type: 'expense',
    name: 'Education',
    color: '#14B8A6',
    icon: 'book',
    taxDeductible: 1,
    kind: 'childcare',
  },
  {
    type: 'expense',
    name: 'Subscriptions',
    color: '#F43F5E',
    icon: 'repeat',
    taxDeductible: 0,
    kind: 'subscriptions',
  },
] as const satisfies readonly {
  type: string;
  name: string;
  color: string;
  icon: string;
  taxDeductible: 0 | 1;
  kind: Kind | null;
}[];

/**
 * The statements that give a new profile the default categories, for the batch that makes the
 * profile, so the profile and its categories are written together or not at all. Every path that
 * makes a profile runs them: sign-up, a Google sign-up, a new profile, and the one an account with
 * none is given (profile.ts). A restore brings its own categories and makes its profiles another
 * way.
 *
 * `profileSql` selects the new profile's id, with `params` for it: the profile is made in the same
 * batch, so its id is not known yet. Each category goes in only where the profile has none of that
 * name, so running them again, or two batches racing to make one profile, never gives a profile two
 * of the same name. A profile made before these ran stays as it is.
 */
export function defaultCategoryInserts(
  DB: D1Database,
  profileSql: string,
  ...params: unknown[]
): D1PreparedStatement[] {
  return DEFAULT_CATEGORIES.map((category) =>
    DB.prepare(
      `INSERT INTO categories (name, color, icon, type, tax_deductible, kind, profile_id)
       SELECT ?, ?, ?, ?, ?, ?, p.id FROM profiles p
       WHERE p.id = (${profileSql})
         AND NOT EXISTS (
           SELECT 1 FROM categories c WHERE c.profile_id = p.id AND lower(c.name) = lower(?)
         )`
    ).bind(
      category.name,
      category.color,
      category.icon,
      category.type,
      category.taxDeductible,
      category.kind,
      ...params,
      category.name
    )
  );
}

// Every table a profile's rows live in, besides settings, PROFILE_SETUP_TABLES and the child tables
// below. Clearing a profile and deleting an account both delete from each one, through
// profileRowDeletes.
export const PROFILE_TABLES = [
  // The answers kept for a day in case a create is sent again (once.ts) hold rows of the profile.
  'once_keys',
  'receipts',
  'category_mappings',
  'budgets',
  'budgets_zero_based',
  'savings_goals',
  // A loan's history names the loan and the transaction that paid it (migration 0070): before both.
  'loan_payments',
  'loan_match_decisions',
  // A bill's payments name the bill and the transaction that paid it: they go before both.
  'bill_payments',
  'bill_match_decisions',
  'bills',
  'recurring_transactions',
  // Transfers to check and decisions name rows and their sources: they go first, with them.
  'transfer_reviews',
  // Balance anchors belong to accounts and go before them.
  'account_anchors',
  // A cleared profile's source records go with its rows, before them: kept, every row would read
  // as deleted, and importing again into the cleared profile would skip them all.
  'transaction_sources',
  'transactions',
  // People are referenced by transactions.person_id, so delete them after transactions.
  'people',
  'categories',
  'accounts',
  'loans',
  // tag_rules must be listed before tags: it holds an FK to tags, and D1 deployments with FK
  // enforcement on would reject deleting a tag that still has rules pointing at it.
  'tag_rules',
  'tags',
  'housings',
  'portfolio_holdings',
  'retirement_goals',
  'emergency_fund_config',
  'import_logs',
  // A saved source goes with the data it filled: one on the daily schedule would otherwise fill a
  // cleared profile again at its next sync.
  'import_sources',
] as const;

// How the profile's imports read their rows, set up by the person rather than imported: its import
// rule set, and the choices each sheet's import made (migration 0049). Clearing the profile keeps
// them (maff, 14 Dec), so the next import of the cleared profile reads its rows as the last one
// did. They go with the profile's settings: deleting the profile, deleting the sign-in account and
// resetting everything delete them (profileRowDeletes `includeSettings`).
export const PROFILE_SETUP_TABLES = ['bank_import_rules', 'import_choices'] as const;

// The keys of the profile's deleted transactions (migration 0064). Deleting rows writes them, and
// clearing the profile's data keeps them, so an entry waiting on a device since before the clear
// stays out. Deleting the profile, erasing everything and deleting the account take them, with the
// settings (profileRowDeletes `includeSettings`): nothing of the profile is left behind.
export const KEY_TOMBSTONES_TABLE = 'transaction_key_tombstones';

interface ClearProfileDataOptions {
  includeSettings?: boolean;
  deleteProfilesForUserId?: number;
  seedDefaults?: boolean;
}

async function receiptKeys(DB: D1Database, profileIds: number[]): Promise<string[]> {
  if (profileIds.length === 0) return [];
  const ph = db.inList(profileIds);
  const rows = await db.all<{ storage_path: string | null }>(
    DB,
    `SELECT storage_path FROM receipts WHERE profile_id ${ph.sql}`,
    ph.param
  );
  return rows.map((row) => row.storage_path).filter((key): key is string => Boolean(key));
}

async function deleteReceiptObjects(bucket: R2Bucket | undefined, keys: string[]): Promise<void> {
  if (!bucket) return;
  for (let offset = 0; offset < keys.length; offset += 1000) {
    await bucket.delete(keys.slice(offset, offset + 1000));
  }
}

/**
 * Before the given profiles' transactions are deleted: the other half of each transfer between
 * profiles that lives in a profile NOT being deleted becomes an ordinary transaction. Left linked,
 * it points at a group with one half, which no screen lists and the single-half guard refuses to
 * edit or delete. The paths that delete a profile's transactions wholesale run this first:
 * clearing or deleting a profile and deleting the whole sign-in account (profileRowDeletes), and
 * the cutover of a backup restore (backup.ts). DELETE /api/transactions does the same inline.
 *
 * The ids go in as one JSON array, bound twice. Binding each id twice put an account with more
 * than 50 profiles over D1's limit of 100 variables a statement, and its deletion or restore
 * failed.
 */
export function unlinkTransferHalvesOutside(
  DB: D1Database,
  profileIds: readonly number[]
): D1PreparedStatement {
  const ids = JSON.stringify(profileIds);
  return DB.prepare(
    `UPDATE transactions
        SET transfer_group_id = NULL, transfer_role = NULL
      WHERE profile_id NOT IN (SELECT value FROM json_each(?))
        AND transfer_group_id IN (
          SELECT transfer_group_id
            FROM transactions
           WHERE profile_id IN (SELECT value FROM json_each(?)) AND transfer_group_id IS NOT NULL
        )`
  ).bind(ids, ids);
}

// The deletes that remove every row the given profiles own: child rows first, then each table in
// PROFILE_TABLES, then, when asked, the profiles' settings, PROFILE_SETUP_TABLES and the tombstones
// of their deleted transactions' keys (KEY_TOMBSTONES_TABLE). They do not
// depend on a foreign key's cascade to reach any of them.
export function profileRowDeletes(
  DB: D1Database,
  profileIds: readonly number[],
  options: { includeSettings?: boolean } = {}
): D1PreparedStatement[] {
  if (profileIds.length === 0) return [];
  const ph = db.inList(profileIds);
  const statements: D1PreparedStatement[] = [];
  const add = (sql: string, ...values: unknown[]) => {
    statements.push(DB.prepare(sql).bind(...values));
  };

  add(
    `DELETE FROM account_balance_history
     WHERE account_id IN (SELECT id FROM accounts WHERE profile_id ${ph.sql})`,
    ph.param
  );
  add(
    `DELETE FROM transaction_tags
     WHERE transaction_id IN (SELECT id FROM transactions WHERE profile_id ${ph.sql})`,
    ph.param
  );
  add(
    `DELETE FROM loan_rate_periods
     WHERE loan_id IN (SELECT id FROM loans WHERE profile_id ${ph.sql})`,
    ph.param
  );
  add(
    `DELETE FROM loan_prepayments
     WHERE loan_id IN (SELECT id FROM loans WHERE profile_id ${ph.sql})`,
    ph.param
  );
  add(
    `DELETE FROM loan_insurances
     WHERE loan_id IN (SELECT id FROM loans WHERE profile_id ${ph.sql})`,
    ph.param
  );
  add(
    `DELETE FROM loan_fees
     WHERE loan_id IN (SELECT id FROM loans WHERE profile_id ${ph.sql})`,
    ph.param
  );
  // Unlink any surviving counterpart transfer legs in other profiles before deleting transactions
  // so another profile is never left with an orphaned transfer_group_id.
  statements.push(unlinkTransferHalvesOutside(DB, profileIds));
  for (const table of PROFILE_TABLES) {
    add(`DELETE FROM ${table} WHERE profile_id ${ph.sql}`, ph.param);
  }
  // The bill matcher's last answer names the deleted bills, charges and transactions (migration
  // 0060). It goes, and the row stays with `inputs` moved on: a run that read the deleted rows and
  // ends after this matches no row, so it cannot store its answer again, and a later run starts
  // from a number no earlier run began on.
  add(
    `UPDATE bill_matcher_runs
        SET inputs = inputs + 1, watching = 0, ran_inputs = NULL, ran_on = NULL,
            ran_build = NULL, ran_start = NULL, answer = NULL
      WHERE profile_id ${ph.sql}`,
    ph.param
  );
  if (options.includeSettings) {
    for (const table of PROFILE_SETUP_TABLES) {
      add(`DELETE FROM ${table} WHERE profile_id ${ph.sql}`, ph.param);
    }
    add(`DELETE FROM settings WHERE profile_id ${ph.sql}`, ph.param);
    // After the rows: deleting them wrote a tombstone for each key.
    add(`DELETE FROM ${KEY_TOMBSTONES_TABLE} WHERE profile_id ${ph.sql}`, ph.param);
  }
  return statements;
}

export async function clearProfileData(
  env: AppEnv['Bindings'],
  profileIds: number[],
  options: ClearProfileDataOptions = {}
): Promise<void> {
  const pids = [...new Set(profileIds.filter((id) => Number.isInteger(id) && id > 0))];
  if (pids.length === 0) return;

  const keys = await receiptKeys(env.DB, pids);
  await deleteReceiptObjects(env.RECEIPTS, keys);

  const ph = db.inList(pids);
  const statements = profileRowDeletes(env.DB, pids, options);
  const add = (sql: string, ...values: unknown[]) => {
    statements.push(env.DB.prepare(sql).bind(...values));
  };

  if (options.seedDefaults) {
    for (const pid of pids) {
      for (const category of DEFAULT_CATEGORIES) {
        add(
          `INSERT INTO categories
             (name, color, icon, type, tax_deductible, kind, profile_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          category.name,
          category.color,
          category.icon,
          category.type,
          category.taxDeductible,
          category.kind,
          pid
        );
      }
    }
  }
  if (options.deleteProfilesForUserId !== undefined) {
    add(
      `DELETE FROM profiles
       WHERE id ${ph.sql} AND user_id = ?`,
      ph.param,
      options.deleteProfilesForUserId
    );
  }
  // A clear keeps the sheets' choices (PROFILE_SETUP_TABLES) and marks each sheet to check: its
  // next import opens Map columns filled in from them (F4, importChoiceChecks.ts).
  if (!options.includeSettings) statements.push(checkChoicesStatement(env.DB, pids, 'deleted'));

  await env.DB.batch(statements);
}

const NULLABLE_CATEGORY_TABLES = [
  'transactions',
  'savings_goals',
  'bills',
  'recurring_transactions',
] as const;

const REQUIRED_CATEGORY_TABLES = ['budgets', 'budgets_zero_based'] as const;

interface CategoryRow {
  id: number;
  name: string;
  icon?: string | null;
}

/**
 * Before a category's budgets move to the category that replaces it (a reset that keeps Food as
 * Groceries and folds in a Groceries the person made): a moved budget for the same period and start
 * as one the kept category already has is added to that one and removed, so the kept category has
 * one budget for the month, not two. Of two kept budgets that match, the first takes it.
 */
function budgetMergeStatements(
  DB: D1Database,
  profileId: number,
  movedId: number,
  keptId: number
): D1PreparedStatement[] {
  const sameSlot = (alias: string, outer: string) =>
    `${alias}.profile_id = ? AND ${alias}.category_id = ?
     AND ${alias}.period = ${outer}.period AND ${alias}.start_date = ${outer}.start_date`;
  return [
    DB.prepare(
      `UPDATE budgets
       SET amount = amount + (SELECT SUM(m.amount) FROM budgets m WHERE ${sameSlot('m', 'budgets')})
       WHERE profile_id = ? AND category_id = ?
         AND EXISTS (SELECT 1 FROM budgets m WHERE ${sameSlot('m', 'budgets')})
         AND id = (SELECT MIN(k.id) FROM budgets k WHERE ${sameSlot('k', 'budgets')})`
    ).bind(profileId, movedId, profileId, keptId, profileId, movedId, profileId, keptId),
    DB.prepare(
      `DELETE FROM budgets
       WHERE profile_id = ? AND category_id = ?
         AND EXISTS (SELECT 1 FROM budgets k WHERE ${sameSlot('k', 'budgets')})`
    ).bind(profileId, movedId, profileId, keptId),
  ];
}

function categoryReferenceStatements(
  DB: D1Database,
  profileId: number,
  categoryId: number,
  replacementId: number | null
): D1PreparedStatement[] {
  const statements: D1PreparedStatement[] = [];
  for (const table of NULLABLE_CATEGORY_TABLES) {
    if (table === 'transactions') {
      // Leaving a deleted or replaced category clears any loan person/role attached to it.
      statements.push(...moveCategoryRows(DB, profileId, categoryId, replacementId));
    } else {
      statements.push(
        DB.prepare(
          `UPDATE ${table} SET category_id = ? WHERE profile_id = ? AND category_id = ?`
        ).bind(replacementId, profileId, categoryId)
      );
    }
  }
  if (replacementId === null) {
    for (const table of REQUIRED_CATEGORY_TABLES) {
      statements.push(
        DB.prepare(`DELETE FROM ${table} WHERE profile_id = ? AND category_id = ?`).bind(
          profileId,
          categoryId
        )
      );
    }
    statements.push(
      DB.prepare('DELETE FROM category_mappings WHERE profile_id = ? AND category_id = ?').bind(
        profileId,
        categoryId
      )
    );
  } else {
    // A word or payee goes into the category it moved into. One entry per word and direction
    // (migration 0073), whatever its category, so a merge never makes two of one.
    statements.push(...budgetMergeStatements(DB, profileId, categoryId, replacementId));
    for (const table of REQUIRED_CATEGORY_TABLES) {
      statements.push(
        DB.prepare(
          `UPDATE ${table} SET category_id = ? WHERE profile_id = ? AND category_id = ?`
        ).bind(replacementId, profileId, categoryId)
      );
    }
    statements.push(
      DB.prepare(
        'UPDATE category_mappings SET category_id = ? WHERE profile_id = ? AND category_id = ?'
      ).bind(replacementId, profileId, categoryId)
    );
  }
  // Where a stopped word's contradiction went follows the category, or is forgotten with it.
  statements.push(
    DB.prepare(
      'UPDATE category_mappings SET stopped_category_id = ? WHERE profile_id = ? AND stopped_category_id = ?'
    ).bind(replacementId, profileId, categoryId)
  );
  // A fold that brings a stopped word and the category its contradiction went to together settles
  // the contradiction: the word files again.
  if (replacementId !== null) {
    statements.push(
      DB.prepare(
        `UPDATE category_mappings SET stopped_at = NULL, stopped_by = NULL, stopped_category_id = NULL
          WHERE profile_id = ? AND match = 'word' AND stopped_category_id = category_id`
      ).bind(profileId)
    );
  }
  return statements;
}

/**
 * Delete a single category and repoint its dependents so nothing is orphaned
 * (audit M-07). Uses the same reference policy as the bulk reset: nullable
 * references (transactions, savings goals, bills, recurring rules) become
 * uncategorized; category-required rows (budgets, zero-based budgets) and
 * mappings are removed; child categories are re-parented to the top level.
 * Runs as one atomic D1 batch.
 */
export async function deleteProfileCategory(
  DB: D1Database,
  profileId: number,
  categoryId: number
): Promise<void> {
  const statements: D1PreparedStatement[] = [
    ...categoryReferenceStatements(DB, profileId, categoryId, null),
    DB.prepare(
      'UPDATE categories SET parent_id = NULL WHERE profile_id = ? AND parent_id = ?'
    ).bind(profileId, categoryId),
    DB.prepare('DELETE FROM categories WHERE id = ? AND profile_id = ?').bind(
      categoryId,
      profileId
    ),
  ];
  await DB.batch(statements);
}

export async function resetProfileCategories(DB: D1Database, profileId: number): Promise<void> {
  const existing = await db.all<CategoryRow & { type: string | null }>(
    DB,
    'SELECT id, name, icon, type FROM categories WHERE profile_id = ? ORDER BY id',
    profileId
  );
  const defaultsByName = new Map(
    DEFAULT_CATEGORIES.map((category) => [category.name.toLocaleLowerCase(), category])
  );
  // Matched by name and type (shared/defaultCategories.ts `planCategoryReset`). A replaced default
  // (Food) is matched to the default that replaced it (Groceries), and so is renamed to it with
  // its entries instead of being deleted.
  const { kept: canonicalIds, removed } = planCategoryReset(existing, DEFAULT_CATEGORIES);
  const statements: D1PreparedStatement[] = [];

  for (const [key, id] of canonicalIds) {
    const category = existing.find((row) => row.id === id)!;
    const defaultCategory = defaultsByName.get(key)!;
    statements.push(
      DB.prepare(
        `UPDATE categories
         SET name = ?, color = ?, icon = ?, type = ?, tax_deductible = ?, kind = ?,
             essential = NULL, parent_id = NULL, holds_loans = 0
         WHERE id = ? AND profile_id = ?`
      ).bind(
        defaultCategory.name,
        defaultCategory.color,
        resetKeepsIcon(category.name, category.icon) ? category.icon : defaultCategory.icon,
        defaultCategory.type,
        defaultCategory.taxDeductible,
        defaultCategory.kind,
        category.id,
        profileId
      ),
      DB.prepare(
        `UPDATE transactions
         SET person_id = NULL, loan_role = NULL
         WHERE profile_id = ? AND category_id = ? AND (person_id IS NOT NULL OR loan_role IS NOT NULL)`
      ).bind(profileId, category.id)
    );
  }

  for (const [id, into] of removed) {
    statements.push(...categoryReferenceStatements(DB, profileId, id, into));
    statements.push(
      DB.prepare('DELETE FROM categories WHERE id = ? AND profile_id = ?').bind(id, profileId)
    );
  }

  for (const category of DEFAULT_CATEGORIES) {
    if (canonicalIds.has(category.name.toLocaleLowerCase())) continue;
    statements.push(
      DB.prepare(
        `INSERT INTO categories
           (name, color, icon, type, tax_deductible, kind, profile_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        category.name,
        category.color,
        category.icon,
        category.type,
        category.taxDeductible,
        category.kind,
        profileId
      )
    );
  }

  if (statements.length > 0) await DB.batch(statements);
}
