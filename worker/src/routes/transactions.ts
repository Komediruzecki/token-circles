import { Hono } from 'hono';
import type { Context } from 'hono';
import { transactionInvariantError } from '../../../shared/transactionInvariant';
import { fieldErrorsOf } from '../../../shared/refusal';
import {
  editedLocalAmount,
  checkTransactionCreate,
  checkTransactionEdit,
  checkTransactionFields,
  TRANSACTION_MESSAGES,
  transactionMoneyProblems,
} from '../../../shared/transactionSchema';
import type { FieldErrors } from '../../../shared/refusal';
import type { TransactionDefaults } from '../../../shared/transactionSchema';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId, getProfileIds, ownsProfile } from '../profile';
import { accept, HttpError, refuse } from '../http';
import { recalcGoalsByCategory } from '../recalc-goals';
import { reversibleTransferGroups, unlinkTransferGroups } from '../transfer-halves';
import { normalizedTransactionAmountSql } from '../transaction-amount';
import { autoApplyTagRules } from '../tag-rules';
import { excludeCategorySql } from '../category-exclusion';
import { tagFilterClause, tagIdFromRequest } from '../tag-filter';
import { internalTransferNettingSql } from '../cross-profile-netting';
import * as db from '../db';
import { localToday } from '../local-date';
import { configuredBaseCurrency } from '../base-currency';

// Port of backend/routes/transactions.js + backend/repositories/transactionsRepo.js.
// Table: transactions (snake_case columns), LEFT JOINed to categories. The backend's
// toCamelCase() is an identity function, so rows/objects are returned unchanged.
// Profile scoping: single ops use `id = ? AND profile_id = ?`; list/summary reads
// span getProfileIds(c) (the Express `profile_id IN (...)`, expanded to placeholders).
export const transactionsRoutes = new Hono<AppEnv>();

interface TxRow {
  id: number;
  account_id: number | null;
  transfer_account_id: number | null;
  category_id: number | null;
  type: string | null;
  amount: number;
  amount_local?: number | null;
  profile_id: number;
  reconciled?: number | null;
  transfer_group_id?: string | null;
  transfer_role?: string | null;
  [key: string]: unknown;
}

const CROSS_PROFILE_LEG_CONFLICT =
  'This transaction is one half of a transfer between two profiles. Reverse the transfer under Who owes whom in Settings (Exports tab), which removes both halves together.';

const CROSS_PROFILE_SAFE_EDIT_KEYS = new Set(['reconciled', 'notes']);

/**
 * Before these rows are edited (beyond notes and reconciled) or deleted: a 409 when one of them
 * is a transfer half that anyone can still reverse, and otherwise the groups whose link the write
 * drops. A half whose transfer nobody can reverse any more is its side's to change
 * (transfer-halves.ts).
 */
async function halvesToUnlink(c: Context<AppEnv>, rows: readonly TxRow[]): Promise<string[]> {
  const linked = rows.filter((row) => row.transfer_group_id);
  if (linked.length === 0) return [];
  const reversible = await reversibleTransferGroups(
    c.env.DB,
    linked.map((row) => ({ id: Number(row.id), transfer_group_id: row.transfer_group_id }))
  );
  if (reversible.size > 0) throw new HttpError(409, CROSS_PROFILE_LEG_CONFLICT);
  return [...new Set(linked.map((row) => String(row.transfer_group_id)))];
}

/** Base-currency value used for all account-balance math (amount_local first). */
export function baseAmount(tx: { amount: number; amount_local?: number | null }): number {
  return typeof tx.amount_local === 'number' ? tx.amount_local : tx.amount;
}

/**
 * How a transaction of a given `type` moves the base-currency value across accounts.
 * Mirrors the create/update/delete convention in this file (and the client's
 * computeBalanceDeltas). Returns a per-account delta map.
 */
export function balanceDeltasFor(
  row: { account_id: number | null; transfer_account_id: number | null },
  type: string | null,
  value: number
): Map<number, number> {
  const m = new Map<number, number>();
  const add = (acc: number | null, d: number) => {
    if (acc) m.set(acc, (m.get(acc) ?? 0) + d);
  };
  if (row.account_id) {
    if (type === 'transfer' && row.transfer_account_id) {
      add(row.account_id, -value);
      add(row.transfer_account_id, value);
    } else if (type === 'transfer') {
      add(row.account_id, -value);
    } else if (type === 'income') {
      add(row.account_id, value);
    } else if (type === 'expense') {
      add(row.account_id, -value);
    }
  } else if (row.transfer_account_id && (type === 'income' || type === 'transfer')) {
    add(row.transfer_account_id, value);
  }
  return m;
}

/**
 * Net balance-correction statements for changing a transaction's `type` while its amount and
 * accounts stay the same (the only balance-relevant field a bulk update can change). Emits
 * apply(newType) − apply(oldType) per affected account, so a bulk income→expense flip corrects
 * the denormalized balance instead of leaving it double-counted (audit D1).
 */
function typeChangeBalanceStmts(
  d1: D1Database,
  inClause: string,
  pids: number[],
  row: TxRow,
  newType: string
): D1PreparedStatement[] {
  const v = baseAmount(row);
  const oldD = balanceDeltasFor(row, row.type, v);
  const newD = balanceDeltasFor(row, newType, v);
  const net = new Map<number, number>();
  for (const [acc, d] of oldD) net.set(acc, (net.get(acc) ?? 0) - d);
  for (const [acc, d] of newD) net.set(acc, (net.get(acc) ?? 0) + d);
  const stmts: D1PreparedStatement[] = [];
  for (const [acc, d] of net) {
    if (d !== 0) {
      stmts.push(
        d1
          .prepare(
            `UPDATE accounts SET balance = balance + ? WHERE id = ? AND profile_id IN (${inClause})`
          )
          .bind(d, acc, ...pids)
      );
    }
  }
  return stmts;
}

/**
 * "This transaction is still exactly as I read it" — as SQL, for the balance-relevant fields only.
 *
 * Editing or deleting a transaction means reversing its OLD effect on the account and applying the
 * new one, and the old effect is computed in JS from a row read before the write. Two edits landing
 * together each read the same original, so each reversed it: a 100 expense edited to 50 on a laptop
 * and to 30 on a phone credited the account 200 and debited 80, and the balance was permanently
 * 50 out. The batch was atomic; what was not atomic was the decision.
 *
 * Every statement in those batches carries this, and the statement that changes the row goes LAST
 * so the ones before it still see the pre-state. A batch is one transaction, so the loser sees the
 * winner's committed row, matches nothing, and writes nothing — and says so with a 409 rather than
 * reporting a success that silently lost.
 *
 * The fields are exactly the ones the reversal arithmetic reads. An edit that only touches the
 * description does not collide with one that only touches the notes, because neither changes what
 * the other has to reverse.
 */
export function unchangedSince(row: TxRow, id: number | string, pid: number) {
  return {
    sql: `(SELECT COUNT(*) FROM transactions
            WHERE id = ? AND profile_id = ?
              AND type = ? AND amount = ?
              AND amount_local IS ? AND account_id IS ? AND transfer_account_id IS ?) = 1`,
    binds: [
      id,
      pid,
      row.type,
      row.amount,
      row.amount_local ?? null,
      row.account_id ?? null,
      row.transfer_account_id ?? null,
    ] as const,
  };
}

const CONCURRENT_EDIT = 'This transaction was changed on another device. Reload and try again.';

/** What a blank date or currency means in this request's body. */
async function transactionDefaults(c: Context<AppEnv>, pid: number): Promise<TransactionDefaults> {
  // An undated transaction happened today, on the person's calendar. A body without a currency is
  // in the profile's base currency, as local-first takes it (localTransactionDefaults): the
  // column's DEFAULT 'USD' made a euro profile's payment a dollar one, which the subscription scan
  // then priced in dollars beside a total in euros. Same source and default as a paid bill.
  return {
    today: localToday(c),
    currency: (await configuredBaseCurrency(c.env.DB, pid)) ?? 'EUR',
  };
}

/**
 * The 400 for a link to another profile's account or category, each at its field and in the
 * words local-first uses. It was a 403 with no field to put it under. Only the ids given are
 * checked: an edit passes the links it changes, so an unchanged link on a legacy row never blocks
 * an unrelated edit.
 */
async function refuseForeignLinks(
  d1: D1Database,
  pid: number,
  links: {
    account_id?: number | null;
    transfer_account_id?: number | null;
    category_id?: number | null;
  }
): Promise<void> {
  const fields: FieldErrors = {};
  if (links.account_id != null && !(await db.accountBelongsToProfile(d1, links.account_id, pid))) {
    fields.account_id = TRANSACTION_MESSAGES.account;
  }
  if (
    links.transfer_account_id != null &&
    !(await db.accountBelongsToProfile(d1, links.transfer_account_id, pid))
  ) {
    fields.transfer_account_id = TRANSACTION_MESSAGES.account;
  }
  if (
    links.category_id != null &&
    !(await db.categoryBelongsToProfile(d1, links.category_id, pid))
  ) {
    fields.category_id = TRANSACTION_MESSAGES.category;
  }
  if (Object.keys(fields).length > 0) throw refuse(fields);
}

interface TagRow {
  id: number;
  name: string;
  color: string | null;
}

// tagsRepo.getTagsForTransaction — tags joined through transaction_tags, scoped by profile.
async function getTagsForTransaction(
  d1: D1Database,
  transactionId: number | string,
  profileId: number
): Promise<TagRow[]> {
  return db.all<TagRow>(
    d1,
    `SELECT t.id, t.name, t.color
       FROM tags t
       JOIN transaction_tags tt ON t.id = tt.tag_id
       WHERE tt.transaction_id = ? AND t.profile_id = ?
       ORDER BY t.name`,
    transactionId,
    profileId
  );
}

// recalcGoalsByCategory now lives in ../recalc-goals (shared with the savings-goals route
// so linking/creating a category goal recomputes immediately, not only on the next
// transaction change). It counts base-currency value, dated from each goal's tracking start.

// D1 caps bound variables at ~100 per statement. Split an id list into chunks small enough that
// `chunk.length + extra` placeholders stay under that ceiling (extra = profile-id + SET binds).
function chunkIds<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// ── GET /api/transactions — main list with filters + categories LEFT JOIN ─────
transactionsRoutes.get('/api/transactions', requireAuth, async (c) => {
  const pids = await getProfileIds(c);
  const inClause = pids.map(() => '?').join(',');

  const startDate = c.req.query('startDate');
  const endDate = c.req.query('endDate');
  const categoryIdsQ = c.req.query('category_ids');
  const type = c.req.query('type');
  const search = c.req.query('search');
  const reconciled = c.req.query('reconciled');
  const accountId = c.req.query('account_id');
  const sort = c.req.query('sort');
  const order = c.req.query('order');
  const limit = c.req.query('limit');
  const offset = c.req.query('offset');
  const tagId = tagIdFromRequest(c);
  const tagIdsQ = c.req.query('tag_ids');
  const excludeExcluded =
    c.req.query('exclude_excluded') === '1' || c.req.query('exclude_excluded') === 'true';
  const netTransfers =
    c.req.query('net_transfers') === '1' || c.req.query('net_transfers') === 'true';
  const uncategorised =
    c.req.query('uncategorised') === '1' || c.req.query('uncategorised') === 'true';

  // Build the shared WHERE fragment (used by both the row query and the count query).
  const where: string[] = [];
  const params: unknown[] = [];
  if (startDate) {
    where.push('t.date >= ?');
    params.push(startDate);
  }
  if (endDate) {
    where.push('t.date <= ?');
    params.push(endDate);
  }
  if (uncategorised) {
    where.push('t.category_id IS NULL');
  } else if (categoryIdsQ) {
    const ids = categoryIdsQ
      .split(',')
      .map((id) => parseInt(id, 10))
      .filter((id) => !isNaN(id))
      .slice(0, 80); // cap to stay under D1's ~100 bound-variable limit on the IN-list
    if (ids.length > 0) {
      where.push(`t.category_id IN (${ids.map(() => '?').join(',')})`);
      params.push(...ids);
    }
  }
  if (type) {
    where.push('t.type = ?');
    params.push(type);
  }
  // transactionsRepo.list also supports a single account_id filter (FROM or TO).
  if (accountId) {
    const aid = parseInt(accountId, 10);
    if (!isNaN(aid)) {
      where.push('(t.account_id = ? OR t.transfer_account_id = ?)');
      params.push(aid, aid);
    }
  }
  if (search) {
    where.push(
      '(t.description LIKE ? OR t.beneficiary LIKE ? OR t.payor LIKE ? OR t.notes LIKE ?)'
    );
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (reconciled !== undefined) {
    if (reconciled === '0' || reconciled === 'false') {
      where.push('COALESCE(t.reconciled, 0) = 0');
    } else if (reconciled === '1' || reconciled === 'true') {
      where.push('t.reconciled = 1');
    }
  }
  if (tagId !== null) {
    const tf = tagFilterClause(tagId, pids, 't');
    if (tf.sql) {
      where.push(tf.sql.replace(/^\s*AND\s+/i, ''));
      params.push(...tf.params);
    }
  } else if (tagIdsQ) {
    const ids = tagIdsQ
      .split(',')
      .map((id) => parseInt(id, 10))
      .filter((id) => Number.isInteger(id) && id > 0)
      .slice(0, 80);
    if (ids.length > 0) {
      where.push(
        `EXISTS (SELECT 1 FROM transaction_tags tt JOIN tags tg ON tg.id = tt.tag_id WHERE tt.transaction_id = t.id AND tt.tag_id IN (${ids.map(() => '?').join(',')}) AND tg.profile_id = t.profile_id)`
      );
      params.push(...ids);
    }
  }
  const exclSql = excludeExcluded ? excludeCategorySql(false, 'c') : '';
  const netT = netTransfers ? internalTransferNettingSql('t', pids) : { clause: '', params: [] };
  const whereSql = where.length ? ` AND ${where.join(' AND ')}` : '';

  // Receipt join: one receipt per transaction (upload replaces the previous one), so a
  // LEFT JOIN stays 1:1. Exposing receipt_id/receipt_name lets the table show the chip.
  let sql = `
    SELECT t.*, c.name as category_name, c.color as category_color, c.icon as category_icon,
           r.id as receipt_id, r.original_name as receipt_name
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
    LEFT JOIN receipts r ON r.transaction_id = t.id AND r.profile_id = t.profile_id
    WHERE t.profile_id IN (${inClause})${whereSql}${exclSql}${netT.clause}
  `;

  // ORDER BY (allowlisted columns; category_name maps to c.name; amount_abs sorts by base magnitude).
  const sortCols = [
    'date',
    'amount',
    'amount_abs',
    'description',
    'category_name',
    'type',
    'beneficiary',
    'payor',
  ];
  if (sort && sortCols.includes(sort)) {
    const sortCol =
      sort === 'category_name'
        ? 'c.name'
        : sort === 'amount_abs'
          ? 'ABS(COALESCE(t.amount_local, t.amount))'
          : `t.${sort}`;
    const sortOrder = order === 'asc' ? 'ASC' : 'DESC';
    sql += ` ORDER BY ${sortCol} ${sortOrder}, t.id ${sortOrder}`;
  } else {
    sql += ' ORDER BY t.date DESC, t.id DESC';
  }

  // SQLite only accepts OFFSET as a suffix of LIMIT — a bare `... ORDER BY x OFFSET 2` is a
  // syntax error, not a no-op, so `?offset=` alone used to 500 the whole request. `LIMIT -1` is
  // SQLite's own spelling of "no upper bound", which is what an offset without a limit means.
  const off = offset ? parseInt(offset, 10) : NaN;
  const hasOffset = !isNaN(off) && off > 0;
  if (limit) {
    const lim = parseInt(limit, 10);
    sql += ` LIMIT ${isNaN(lim) ? 50 : Math.min(lim, 1000)}`;
  } else if (hasOffset) {
    sql += ' LIMIT -1';
  }
  if (hasOffset) sql += ` OFFSET ${off}`;

  const rows = await db.all<TxRow>(c.env.DB, sql, ...pids, ...params, ...netT.params);

  // Attach tags in ONE query (was N+1 — a tag query per row, which made large pages time out:
  // ~4800 transactions = ~4800 sequential tag SELECTs).
  if (rows.length) {
    const profPh = pids.map(() => '?').join(',');
    // Profile-scoped (NOT a per-row IN list of every id) so we never exceed D1's bound-variable
    // limit. transaction_tags is small (only tagged rows exist), so this stays one cheap query.
    const tagRows = await db.all<TagRow & { transaction_id: number }>(
      c.env.DB,
      `SELECT tt.transaction_id, t.id, t.name, t.color
         FROM tags t
         JOIN transaction_tags tt ON t.id = tt.tag_id
         JOIN transactions tx ON tx.id = tt.transaction_id
         WHERE tx.profile_id IN (${profPh})
         ORDER BY t.name`,
      ...pids
    );
    const byTx = new Map<number, TagRow[]>();
    for (const tr of tagRows) {
      const list = byTx.get(tr.transaction_id) ?? [];
      list.push({ id: tr.id, name: tr.name, color: tr.color });
      byTx.set(tr.transaction_id, list);
    }
    for (const row of rows) (row as Record<string, unknown>).tags = byTx.get(row.id) ?? [];
  }

  // `total` is the size of the whole filtered set, which only differs from what we just returned
  // when a window was actually requested. Unwindowed, `rows` IS the whole set, so the COUNT is a
  // second full aggregate over the same rows for a number we are already holding.
  //
  // Worth skipping rather than tidying: the app's main list calls this with no window at all and
  // re-calls it after every write that changes what it shows (it follows the client's data
  // counters, frontend/src/core/dataVersions.ts), so this ran on every create, edit, delete and
  // bulk action — each time scanning the profile's entire transaction table to recount what the
  // row query had just counted.
  // The test mirrors the window construction above exactly — `!limit` matches its `if (limit)`,
  // and `hasOffset` is the same value that decided whether an OFFSET clause was emitted. So the
  // count runs whenever a window reached the SQL and never when one did not, including the edge
  // cases where a parameter was present but inert (`?limit=`, `?offset=0`, `?offset=abc`).
  let total: number;
  if (!limit && !hasOffset) {
    total = rows.length;
  } else {
    const countJoin = excludeExcluded
      ? ' LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id'
      : '';
    const countSql = `SELECT COUNT(*) as c FROM transactions t${countJoin} WHERE t.profile_id IN (${inClause})${whereSql}${exclSql}${netT.clause}`;
    const countRow = await db.first<{ c: number }>(
      c.env.DB,
      countSql,
      ...pids,
      ...params,
      ...netT.params
    );
    total = countRow?.c ?? 0;
  }

  return c.json({
    rows,
    total,
    limit: limit ? parseInt(limit, 10) : total,
    offset: offset ? parseInt(offset, 10) : 0,
  });
});

// ── GET /api/transactions/summary — income/expense totals ─────────────────────
// Registered before /api/transactions/:id so it isn't shadowed.
transactionsRoutes.get('/api/transactions/summary', requireAuth, async (c) => {
  const pids = await getProfileIds(c);
  const inClause = pids.map(() => '?').join(',');
  const amountSql = normalizedTransactionAmountSql('t');

  const startDate = c.req.query('startDate');
  const endDate = c.req.query('endDate');
  const categoryIdsQ = c.req.query('category_ids');
  const type = c.req.query('type');
  const search = c.req.query('search');

  let sql = `
    SELECT
      SUM(${amountSql}) as total_amount,
      SUM(CASE WHEN t.type = 'expense' THEN ${amountSql} ELSE 0 END) as total_expense,
      SUM(CASE WHEN t.type = 'income' THEN ${amountSql} ELSE 0 END) as total_income,
      COUNT(*) as count
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
    WHERE t.profile_id IN (${inClause})
  `;
  const params: unknown[] = [...pids];
  if (startDate) {
    sql += ' AND t.date >= ?';
    params.push(startDate);
  }
  if (endDate) {
    sql += ' AND t.date <= ?';
    params.push(endDate);
  }
  if (categoryIdsQ) {
    const ids = categoryIdsQ
      .split(',')
      .map((id) => parseInt(id, 10))
      .filter((id) => !isNaN(id))
      .slice(0, 80); // cap to stay under D1's ~100 bound-variable limit on the IN-list
    if (ids.length > 0) {
      sql += ` AND t.category_id IN (${ids.map(() => '?').join(',')})`;
      params.push(...ids);
    }
  }
  if (type) {
    sql += ' AND t.type = ?';
    params.push(type);
  }
  if (search) {
    sql +=
      ' AND (t.description LIKE ? OR t.beneficiary LIKE ? OR t.payor LIKE ? OR t.notes LIKE ?)';
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }

  const result = await db.first<{
    total_amount: number | null;
    total_expense: number | null;
    total_income: number | null;
    count: number | null;
  }>(c.env.DB, sql, ...params);

  return c.json({
    total_amount: result?.total_amount || 0,
    total_expense: result?.total_expense || 0,
    total_expenses: result?.total_expense || 0, // Support plural form
    total_income: result?.total_income || 0,
    net_balance: (result?.total_income || 0) - (result?.total_expense || 0),
    count: result?.count || 0,
  });
});

// ── PUT /api/transactions/bulk — bulk update/delete across many ids ───────────
// Registered before /api/transactions/:id so it isn't shadowed.
transactionsRoutes.put('/api/transactions/bulk', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const pids = [pid];
  const inClause = pids.map(() => '?').join(',');
  const b = (await c.req.json()) as Record<string, any>;
  // Support both 'ids' and 'transactionIds' field names.
  const ids: unknown[] = b.ids || b.transactionIds || [];
  const action: string = b.action || b._method || 'update';
  const data: Record<string, any> = b.data || b;

  if (!ids || !Array.isArray(ids) || ids.length === 0) {
    throw new HttpError(400, 'No transaction IDs provided');
  }
  if (ids.length > 1000) {
    throw new HttpError(400, 'Cannot update more than 1000 transactions at once');
  }

  // D1 allows ~100 bound variables per statement; chunk the id list (reserving room for the
  // profile-id binds and, on UPDATE, the SET binds) so large selections don't trip
  // "too many SQL variables".
  const idChunks = chunkIds(ids, Math.max(1, 90 - pids.length));

  if (typeof action === 'string' && action.toLowerCase() === 'delete') {
    // Pass 1: inspect every chunk before mutating so a single transfer half that anyone can still
    // reverse, in any chunk, rejects the entire bulk delete atomically with 409 Conflict.
    const chunkBatches: D1PreparedStatement[][] = [];
    const affectedCategories = new Set<number>();
    for (const chunk of idChunks) {
      const placeholders = chunk.map(() => '?').join(',');
      // Reverse account balance effects before deleting. Mirrors the single-DELETE handler so
      // transfer/income rows stored with account_id NULL (money credited only to
      // transfer_account_id) are reversed too — the old `if (!tx.account_id) continue` skipped them.
      const txRows = await db.all<TxRow>(
        c.env.DB,
        `SELECT id, category_id, account_id, transfer_account_id, type, amount, amount_local, transfer_group_id
           FROM transactions WHERE profile_id IN (${inClause}) AND id IN (${placeholders})`,
        ...pids,
        ...chunk
      );
      const unlink = await halvesToUnlink(c, txRows);
      const stmts: D1PreparedStatement[] = [];
      for (const tx of txRows) {
        if (tx.category_id) affectedCategories.add(tx.category_id);
        const v = baseAmount(tx);
        if (tx.account_id) {
          if (tx.type === 'transfer' && tx.transfer_account_id) {
            stmts.push(
              c.env.DB.prepare(
                `UPDATE accounts SET balance = balance + ? WHERE id = ? AND profile_id IN (${inClause})`
              ).bind(v, tx.account_id, ...pids),
              c.env.DB.prepare(
                `UPDATE accounts SET balance = balance - ? WHERE id = ? AND profile_id IN (${inClause})`
              ).bind(v, tx.transfer_account_id, ...pids)
            );
          } else if (tx.type === 'transfer') {
            stmts.push(
              c.env.DB.prepare(
                `UPDATE accounts SET balance = balance + ? WHERE id = ? AND profile_id IN (${inClause})`
              ).bind(v, tx.account_id, ...pids)
            );
          } else if (tx.type === 'income' || tx.type === 'expense') {
            const delta = tx.type === 'income' ? -v : v;
            stmts.push(
              c.env.DB.prepare(
                `UPDATE accounts SET balance = balance + ? WHERE id = ? AND profile_id IN (${inClause})`
              ).bind(delta, tx.account_id, ...pids)
            );
          }
        } else if (tx.transfer_account_id && tx.type === 'transfer') {
          stmts.push(
            c.env.DB.prepare(
              `UPDATE accounts SET balance = balance - ? WHERE id = ? AND profile_id IN (${inClause})`
            ).bind(v, tx.transfer_account_id, ...pids)
          );
        }
      }
      if (unlink.length > 0) stmts.push(unlinkTransferGroups(c.env.DB, unlink));
      // Reversals and the delete for this chunk commit atomically; the DELETE is pushed last so its
      // changes count is the final result in the batch.
      stmts.push(
        c.env.DB.prepare(
          `DELETE FROM transactions WHERE profile_id IN (${inClause}) AND id IN (${placeholders})`
        ).bind(...pids, ...chunk)
      );
      chunkBatches.push(stmts);
    }
    let deleted = 0;
    for (const stmts of chunkBatches) {
      const results = await c.env.DB.batch(stmts);
      deleted += results[results.length - 1].meta.changes ?? 0;
    }
    // Keep linked savings-goal progress in sync (the single-DELETE path does this too).
    for (const cat of affectedCategories) await recalcGoalsByCategory(c.env.DB, cat, pids);
    return c.json({ ok: true, deleted });
  }

  if (typeof action === 'string' && action.toLowerCase() === 'update') {
    if (!data || typeof data !== 'object') {
      throw new HttpError(400, 'No update data provided');
    }
    if (
      data.category_id != null &&
      !(await db.categoryBelongsToProfile(c.env.DB, Number(data.category_id), pid))
    ) {
      throw new HttpError(403, 'Category does not belong to this profile');
    }

    const allowedFields = [
      'category_id',
      'type',
      'description',
      'beneficiary',
      'payor',
      'notes',
      'reconciled',
    ];
    const updates: string[] = [];
    const setParams: unknown[] = [];

    for (const field of allowedFields) {
      if (Object.prototype.hasOwnProperty.call(data, field)) {
        if (field === 'category_id') {
          const catId =
            data.category_id === null || data.category_id === ''
              ? null
              : parseInt(data.category_id, 10);
          if (catId !== null && (!Number.isFinite(catId) || catId <= 0)) {
            throw new HttpError(400, 'Invalid category_id — must be a positive integer or null');
          }
          updates.push('category_id = ?');
          setParams.push(catId);
        } else if (field === 'reconciled') {
          // Convert boolean to integer for SQLite — coerce safely to avoid
          // string "false" being truthy in JS.
          updates.push('reconciled = ?');
          setParams.push(
            data.reconciled === true || data.reconciled === 1 || data.reconciled === '1' ? 1 : 0
          );
        } else if (field === 'type') {
          if (!['income', 'expense', 'transfer', 'deduction'].includes(data.type)) {
            throw new HttpError(
              400,
              'Invalid type. Must be income, expense, transfer, or deduction'
            );
          }
          if (data.type === 'transfer') {
            throw new HttpError(400, 'Bulk conversion to transfer requires choosing two accounts');
          }
          updates.push('type = ?');
          setParams.push(data.type);
        } else {
          updates.push(`${field} = ?`);
          setParams.push(data[field] || '');
        }
      }
    }

    if (updates.length === 0) {
      throw new HttpError(400, 'No valid fields to update');
    }

    updates.push("updated_at = datetime('now')");

    // A bulk `type` change alters balance semantics (e.g. income→expense), and a `category_id`
    // change moves goal contributions. We fetch the affected rows below to correct account
    // balances (audit D1), recompute the touched category goals, and enforce the invariant.
    const typeChanging = Object.prototype.hasOwnProperty.call(data, 'type');
    const categoryChanging = Object.prototype.hasOwnProperty.call(data, 'category_id');
    const newType = typeChanging ? String(data.type) : null;
    if (typeChanging) {
      updates.push('transfer_account_id = NULL');
    }
    const affectedCategories = new Set<number>();

    // Pass 1 — validate every affected row against the shared transaction invariant and stage
    // its per-chunk statements. The whole request is all-or-nothing across every chunk: if ANY
    // resulting row would violate the invariant (e.g. a legacy malformed row swept into a
    // notes/reconciled update), we throw here BEFORE executing a single batch, so we never
    // partially apply. This gives the Worker the same guarantee as the local bulk path and the
    // single-update handler, which validate the resulting row too (audit H-02). We always fetch
    // the rows — not just on type/category changes — so a benign metadata edit can't silently
    // pass over an invariant-violating row on the Worker while the client rejects it.
    const touchesCrossProfileField = allowedFields.some(
      (f) => !CROSS_PROFILE_SAFE_EDIT_KEYS.has(f) && Object.prototype.hasOwnProperty.call(data, f)
    );
    const chunkBatches: D1PreparedStatement[][] = [];
    for (const chunk of idChunks) {
      const placeholders = chunk.map(() => '?').join(',');
      const stmts: D1PreparedStatement[] = [];
      const rows = await db.all<TxRow>(
        c.env.DB,
        `SELECT id, category_id, account_id, transfer_account_id, type, amount, amount_local, transfer_group_id
           FROM transactions WHERE profile_id IN (${inClause}) AND id IN (${placeholders})`,
        ...pids,
        ...chunk
      );
      const unlink = touchesCrossProfileField ? await halvesToUnlink(c, rows) : [];
      for (const row of rows) {
        // Validate the row AS IT WILL BE after this update. Among invariant-relevant fields
        // only `type` is bulk-editable (amount/account ids are not), and a type change clears
        // transfer_account_id (the SET above), so the resulting state is derivable per row.
        const resultingType = typeChanging && newType ? newType : row.type;
        const resultingTransferAccountId = typeChanging ? null : row.transfer_account_id;
        const invariantError = transactionInvariantError({
          type: resultingType,
          amount: row.amount,
          amount_local: row.amount_local,
          account_id: row.account_id,
          transfer_account_id: resultingTransferAccountId,
        });
        if (invariantError) throw new HttpError(400, invariantError);
        if (row.category_id) affectedCategories.add(row.category_id);
        if (typeChanging && newType && row.type !== newType) {
          stmts.push(...typeChangeBalanceStmts(c.env.DB, inClause, pids, row, newType));
        }
      }
      if (unlink.length > 0) stmts.push(unlinkTransferGroups(c.env.DB, unlink));
      // Balance corrections and the row UPDATE for this chunk commit atomically; the UPDATE is
      // pushed last so its changes count is the final result in the batch.
      stmts.push(
        c.env.DB.prepare(
          `UPDATE transactions SET ${updates.join(', ')} WHERE profile_id IN (${inClause}) AND id IN (${placeholders})`
        ).bind(...setParams, ...pids, ...chunk)
      );
      chunkBatches.push(stmts);
    }

    // Pass 2 — every row across every chunk passed validation, so apply them.
    let updated = 0;
    for (const stmts of chunkBatches) {
      const results = await c.env.DB.batch(stmts);
      updated += results[results.length - 1].meta.changes ?? 0;
    }

    if (categoryChanging) {
      const newCat =
        data.category_id === null || data.category_id === ''
          ? null
          : parseInt(data.category_id, 10);
      if (newCat) affectedCategories.add(newCat);
    }
    for (const cat of affectedCategories) await recalcGoalsByCategory(c.env.DB, cat, pids);

    return c.json({ ok: true, updated });
  }

  throw new HttpError(400, "Invalid action. Must be 'delete' or 'update'");
});

// ── Reconciliation routes ─────────────────────────────────────────────────────
// Registered before /api/transactions/:id so they aren't shadowed.

// POST /api/transactions/reconcile/bulk — bulk reconcile by date range. The app sends the range as
// date_from/date_to (core/api.ts reconcileByDateRange, which local-first reads too); startDate and
// endDate, the names this route was ported with, still work.
transactionsRoutes.post('/api/transactions/reconcile/bulk', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const b = (await c.req.json()) as Record<string, any>;
  const startDate = b.date_from ?? b.startDate;
  const endDate = b.date_to ?? b.endDate;
  if (!startDate || !endDate) throw new HttpError(400, 'date_from and date_to are required');

  // Unreconciled as the summary counts it: a NULL is unreconciled too.
  const result = await db.run(
    c.env.DB,
    `UPDATE transactions SET reconciled = 1, reconciled_at = datetime('now')
     WHERE profile_id = ? AND date >= ? AND date <= ? AND COALESCE(reconciled, 0) = 0`,
    pid,
    startDate,
    endDate
  );
  return c.json({
    message: `${result.meta.changes} transactions reconciled`,
    count: result.meta.changes,
  });
});

// GET /api/transactions/reconcile/summary — reconciliation status summary.
transactionsRoutes.get('/api/transactions/reconcile/summary', requireAuth, async (c) => {
  const pids = await getProfileIds(c);
  const inClause = pids.map(() => '?').join(',');
  const amountSql = normalizedTransactionAmountSql();
  const summary = await db.first(
    c.env.DB,
    `SELECT
      COUNT(*) as total,
      SUM(CASE WHEN reconciled = 1 THEN 1 ELSE 0 END) as reconciled_count,
      SUM(CASE WHEN COALESCE(reconciled, 0) = 0 THEN 1 ELSE 0 END) as unreconciled_count,
      SUM(CASE WHEN COALESCE(reconciled, 0) = 0 THEN ${amountSql} ELSE 0 END) as unreconciled_total
     FROM transactions WHERE profile_id IN (${inClause})`,
    ...pids
  );
  return c.json(summary);
});

// PUT /api/transactions/reconcile-batch — batch mark reconciled by id list.
transactionsRoutes.put('/api/transactions/reconcile-batch', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const b = (await c.req.json()) as Record<string, any>;
  const transaction_ids: unknown[] = b.transaction_ids;
  if (!Array.isArray(transaction_ids) || transaction_ids.length === 0) {
    throw new HttpError(400, 'transaction_ids array is required');
  }
  const placeholders = transaction_ids.map(() => '?').join(',');
  const result = await db.run(
    c.env.DB,
    `UPDATE transactions SET reconciled = 1, reconciled_at = datetime('now')
     WHERE id IN (${placeholders}) AND profile_id = ?`,
    ...transaction_ids,
    pid
  );
  return c.json({
    message: `${result.meta.changes} transactions reconciled`,
    updated: result.meta.changes,
  });
});

// ── POST /api/transactions — create ───────────────────────────────────────────
// The body is checked with the rules local-first and the Transactions form run
// (shared/transactionSchema.ts): a refused body answers 400 naming each field, in their words.
transactionsRoutes.post('/api/transactions', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  // `pids` (the full selected set) still scopes the multi-profile goal recalc below, matching
  // local's getCurrentProfileIds(); balance mutations, by contrast, are scoped to the single
  // write profile `pid` (see below).
  const pids = await getProfileIds(c);
  const body: unknown = await c.req.json();
  const defaults = await transactionDefaults(c, pid);
  const checked = checkTransactionFields(body, defaults);
  // A body refused for its own fields gets the answer local-first gives it, a transfer's missing
  // accounts included, so a client can fix everything in one go. Accounts named rather than given
  // by id are resolved below, once the body is otherwise fine.
  if (!checked.ok) throw refuse(fieldErrorsOf(checkTransactionCreate(body, defaults)));
  const input = checked.value;
  const {
    description,
    amount,
    date,
    beneficiary,
    payor,
    category_id,
    currency,
    amount_local,
    means_of_payment,
    exchange_rate,
    type,
    notes,
  } = input;

  // Validate account and category ownership before accepting ids from client input.
  await refuseForeignLinks(c.env.DB, pid, input);

  // Resolve account_id from means_of_payment (FROM) if not explicitly provided.
  let resolvedAccountId: number | null = input.account_id;
  let resolvedTransferAccountId: number | null = input.transfer_account_id;
  if (!resolvedAccountId && means_of_payment) {
    const matched = await db.first<{ id: number }>(
      c.env.DB,
      'SELECT id FROM accounts WHERE LOWER(name) = LOWER(?) AND profile_id = ?',
      means_of_payment,
      pid
    );
    if (matched) resolvedAccountId = matched.id;
  }
  // Resolve transfer_account_id from category if the category name matches an account.
  if (!resolvedTransferAccountId && category_id) {
    const cat = await db.first<{ name: string }>(
      c.env.DB,
      'SELECT name FROM categories WHERE id = ? AND profile_id = ?',
      category_id,
      pid
    );
    if (cat) {
      const matched = await db.first<{ id: number }>(
        c.env.DB,
        'SELECT id FROM accounts WHERE LOWER(name) = LOWER(?) AND profile_id = ?',
        String(cat.name).trim(),
        pid
      );
      if (matched) resolvedTransferAccountId = matched.id;
    }
  }

  // A transfer needs the account the money leaves and a different one it goes to: checked on the
  // row as it will be stored, once the names above have been resolved.
  const problems = transactionMoneyProblems({
    type,
    amount,
    amount_local,
    account_id: resolvedAccountId,
    transfer_account_id: resolvedTransferAccountId,
  });
  if (Object.keys(problems).length > 0) throw refuse(problems);

  // Persist the row and its balance side effects atomically. The INSERT is first in the batch so
  // its generated id can be read back from the batch result.
  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO transactions (description, amount, date, beneficiary, payor, category_id, currency, amount_local, means_of_payment, exchange_rate, type, notes, profile_id, account_id, transfer_account_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      description,
      amount,
      date,
      beneficiary,
      payor,
      category_id,
      currency,
      amount_local ?? amount,
      means_of_payment,
      exchange_rate,
      type,
      notes,
      pid,
      resolvedAccountId,
      resolvedTransferAccountId
    ),
  ];

  // Auto-update linked account balances using the base-currency value so balances
  // stay in one currency even for foreign-currency transactions.
  const balanceValue = amount_local ?? amount;
  // Scope balance mutations to the single active write profile (`pid`), NOT the full selected
  // set — the row itself is written to `pid`, its account was validated to belong to `pid`, and
  // the local/IndexedDB runtime scopes its balance deltas the same way. Using `IN (pids)` let a
  // household selection move a DIFFERENT profile's account balance on legacy cross-linked data
  // (audit #3 / H-03), diverging from local.
  if (resolvedAccountId && type === 'transfer' && resolvedTransferAccountId) {
    stmts.push(
      c.env.DB.prepare(
        `UPDATE accounts SET balance = balance - ? WHERE id = ? AND profile_id = ?`
      ).bind(balanceValue, resolvedAccountId, pid),
      c.env.DB.prepare(
        `UPDATE accounts SET balance = balance + ? WHERE id = ? AND profile_id = ?`
      ).bind(balanceValue, resolvedTransferAccountId, pid)
    );
  } else if (resolvedAccountId && type === 'transfer') {
    stmts.push(
      c.env.DB.prepare(
        `UPDATE accounts SET balance = balance - ? WHERE id = ? AND profile_id = ?`
      ).bind(balanceValue, resolvedAccountId, pid)
    );
  } else if (resolvedAccountId && (type === 'income' || type === 'expense')) {
    const delta = type === 'income' ? balanceValue : -balanceValue;
    stmts.push(
      c.env.DB.prepare(
        `UPDATE accounts SET balance = balance + ? WHERE id = ? AND profile_id = ?`
      ).bind(delta, resolvedAccountId, pid)
    );
  }
  // If account_id is null but transfer_account_id is set, money flows TO that account.
  if (
    !resolvedAccountId &&
    resolvedTransferAccountId &&
    (type === 'income' || type === 'transfer')
  ) {
    stmts.push(
      c.env.DB.prepare(
        `UPDATE accounts SET balance = balance + ? WHERE id = ? AND profile_id = ?`
      ).bind(balanceValue, resolvedTransferAccountId, pid)
    );
  }
  const [insertResult] = await c.env.DB.batch(stmts);

  // Return the created transaction with all fields including timestamps.
  const created = await db.first<TxRow>(
    c.env.DB,
    'SELECT * FROM transactions WHERE id = ? AND profile_id = ?',
    insertResult.meta.last_row_id,
    pid
  );

  // Apply auto-apply tag rules to the new row. Deliberately after the balance batch has
  // committed and fail-soft inside autoApplyTagRules — a tagging problem must never fail or
  // roll back a transaction the user successfully saved.
  if (created) {
    await autoApplyTagRules(c.env.DB, pid, created.id as number, created);
  }

  // Recalculate linked goal progress.
  if (category_id) await recalcGoalsByCategory(c.env.DB, category_id, pids);

  return c.json(created);
});

// ── GET /api/transactions/:id ─────────────────────────────────────────────────
transactionsRoutes.get('/api/transactions/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');

  const tx = await db.first<Record<string, unknown>>(
    c.env.DB,
    `
    SELECT t.*, c.name as category_name, c.color as category_color,
           r.id as receipt_id, r.original_name as receipt_name
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
    LEFT JOIN receipts r ON r.transaction_id = t.id AND r.profile_id = t.profile_id
    WHERE t.id = ? AND t.profile_id = ?
    `,
    id,
    pid
  );
  if (!tx) throw new HttpError(404, 'Transaction not found');

  tx.tags = await getTagsForTransaction(c.env.DB, id, pid);

  // Express remaps category_name -> category, then drops category_name.
  tx.category = (tx.category_name as string | null) || null;
  delete tx.category_name;
  return c.json(tx);
});

// ── PUT /api/transactions/:id — update ────────────────────────────────────────
// Only the fields the body changes are checked and written, with the rules local-first and the
// Transactions form run (shared/transactionSchema.ts). The form sends every field on every save:
// a field sent back with the value the row holds is neither checked nor written, so a row saved
// under older rules can still be edited (decision 2 of docs/plans/2026-10-07-form-errors.md).
transactionsRoutes.put('/api/transactions/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  // `pids` still scopes the multi-profile goal recalc below (matches local's
  // getCurrentProfileIds()); balance mutations are scoped to the single write profile `pid`.
  const pids = await getProfileIds(c);
  const id = c.req.param('id');
  const body: unknown = await c.req.json();

  // The row as stored: what the edit is compared with, and what the balance reversal undoes.
  const oldTx = await db.first<TxRow>(
    c.env.DB,
    'SELECT * FROM transactions WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!oldTx) throw new HttpError(404, 'Not found');

  const patch = accept(checkTransactionEdit(body, oldTx, await transactionDefaults(c, pid)));
  const unlink = Object.entries(patch).some(
    ([k, v]) => v !== undefined && !CROSS_PROFILE_SAFE_EDIT_KEYS.has(k)
  )
    ? await halvesToUnlink(c, [oldTx])
    : [];
  // Only the links the edit changes: an unchanged link on a legacy row must not block it.
  await refuseForeignLinks(c.env.DB, pid, patch);

  // A new amount without a local amount of its own moves the local amount with it, as local-first
  // does (shared/transactionSchema.ts, editedLocalAmount): a 100 USD hotel worth 92 EUR, edited to
  // 110 USD, is worth 101.20 EUR, and its account moves by that. The route used to clear the local
  // amount, so the balance moved by 110. A local amount that is a copy of the amount follows it,
  // and a row that never had one keeps none.
  const local = editedLocalAmount(oldTx, patch);
  if (local !== undefined) patch.amount_local = local;

  const updates: string[] = [];
  const params: unknown[] = [];
  const COLUMNS = [
    'description',
    'amount',
    'date',
    'beneficiary',
    'payor',
    'category_id',
    'currency',
    'amount_local',
    'means_of_payment',
    'exchange_rate',
    'type',
    'notes',
    'account_id',
    'transfer_account_id',
  ] as const;
  for (const column of COLUMNS) {
    if (patch[column] === undefined) continue;
    updates.push(`${column} = ?`);
    params.push(patch[column]);
  }
  if (patch.reconciled !== undefined) {
    updates.push('reconciled = ?');
    updates.push("reconciled_at = CASE WHEN ? = 1 THEN datetime('now') ELSE reconciled_at END");
    params.push(patch.reconciled, patch.reconciled);
  }

  // Nothing to change. The form sends every field on every save, and a save that changed only
  // the tags (which go in a request of their own) changes nothing here. It used to answer 400.
  if (updates.length === 0) return c.json({ ok: true });

  // The pre-fetched oldTx shares the UPDATE's WHERE clause, so a missing row means 404 — check it
  // up front so the reverse / row-update / re-apply run as one atomic batch. Previously these were
  // separate awaited writes with a hand-rolled "undo on 0 changes" compensation; a failure or
  // eviction between them permanently drifted account balances.
  // Use base-currency value for all balance math (matches create + delete paths).
  const oldV = baseAmount(oldTx);

  updates.push("updated_at = datetime('now')");
  params.push(id, pid);

  const stmts: D1PreparedStatement[] = [];

  // Guarded on the row still being what the reversal below was computed from — see unchangedSince.
  const guard = unchangedSince(oldTx, id, pid);
  const bal = (delta: number, accId: number) =>
    c.env.DB.prepare(
      `UPDATE accounts SET balance = balance + ? WHERE id = ? AND profile_id = ? AND ${guard.sql}`
    ).bind(delta, accId, pid, ...guard.binds);

  // Reverse old transaction effect on old account(s). Balance mutations are scoped to the single
  // write profile `pid` (the row lives in `pid`; local scopes deltas the same way) — NOT the full
  // selected set, which on legacy cross-linked data could move another profile's balance (#3).
  if (oldTx.account_id) {
    if (oldTx.type === 'transfer' && oldTx.transfer_account_id) {
      stmts.push(bal(oldV, oldTx.account_id), bal(-oldV, oldTx.transfer_account_id));
    } else if (oldTx.type === 'transfer') {
      stmts.push(bal(oldV, oldTx.account_id));
    } else if (oldTx.type === 'income' || oldTx.type === 'expense') {
      stmts.push(bal(oldTx.type === 'income' ? -oldV : oldV, oldTx.account_id));
    }
  }
  // Reverse old transfer TO effect (money added to transfer_account_id).
  if (oldTx.transfer_account_id && oldTx.type === 'transfer' && !oldTx.account_id) {
    stmts.push(bal(-oldV, oldTx.transfer_account_id));
  }

  // Apply new transaction effect on account(s).
  const newAccountId = patch.account_id !== undefined ? patch.account_id : oldTx.account_id;
  const newTransferAccountId =
    patch.transfer_account_id !== undefined ? patch.transfer_account_id : oldTx.transfer_account_id;
  const newType = patch.type ?? oldTx.type;
  const newAmount = patch.amount ?? oldTx.amount;
  // Compute the base-currency amount for the new balance effect, matching the reversal
  // logic: the local amount the edit writes (given, or moved with the amount above); the new raw
  // amount when there is none; otherwise the old base-currency value.
  const newAmountLocal =
    patch.amount_local !== undefined
      ? (patch.amount_local ?? newAmount)
      : patch.amount !== undefined
        ? newAmount
        : baseAmount(oldTx);
  // No invariant check here: the edit check judged the row the edit leaves behind whenever the
  // edit changed how it moves money (shared/transactionSchema.ts).
  if (newAccountId) {
    if (newType === 'transfer' && newTransferAccountId) {
      stmts.push(bal(-newAmountLocal, newAccountId), bal(newAmountLocal, newTransferAccountId));
    } else if (newType === 'transfer') {
      stmts.push(bal(-newAmountLocal, newAccountId));
    } else if (newType === 'income' || newType === 'expense') {
      stmts.push(bal(newType === 'income' ? newAmountLocal : -newAmountLocal, newAccountId));
    }
  }
  if (!newAccountId && newTransferAccountId && newType === 'transfer') {
    stmts.push(bal(newAmountLocal, newTransferAccountId));
  }
  // A half whose transfer can no longer be reversed: the edit drops the link on both halves.
  if (unlink.length > 0) stmts.push(unlinkTransferGroups(c.env.DB, unlink, guard));

  // The row itself goes LAST, so every balance statement above still matched the pre-state.
  stmts.push(
    c.env.DB.prepare(
      `UPDATE transactions SET ${updates.join(', ')} WHERE id = ? AND profile_id = ? AND ${guard.sql}`
    ).bind(...params, ...guard.binds)
  );

  const results = await c.env.DB.batch(stmts);
  if ((results[results.length - 1]?.meta?.changes ?? 0) === 0) {
    throw new HttpError(409, CONCURRENT_EDIT);
  }

  // Recalculate linked goal progress: the goal of the category the row was in, and of the one it
  // is in now. Any edit can change what it counts toward (its amount, its date, its type), and
  // one that moves it to another category takes it off the first goal.
  const categoryBefore = oldTx.category_id ?? null;
  const categoryAfter = patch.category_id !== undefined ? patch.category_id : categoryBefore;
  await recalcGoalsByCategory(c.env.DB, categoryBefore, pids);
  if (categoryAfter !== categoryBefore) {
    await recalcGoalsByCategory(c.env.DB, categoryAfter, pids);
  }

  return c.json({ ok: true });
});

// ── DELETE /api/transactions/:id ──────────────────────────────────────────────
transactionsRoutes.delete('/api/transactions/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  // `pids` still scopes the multi-profile goal recalc below (matches local's
  // getCurrentProfileIds()); the balance reversal is scoped to the single write profile `pid`.
  const pids = await getProfileIds(c);
  const id = c.req.param('id');

  // Fetch full tx before delete for account reversal and goal recalc.
  const tx = await db.first<TxRow>(
    c.env.DB,
    'SELECT category_id, account_id, transfer_account_id, type, amount, amount_local, transfer_group_id FROM transactions WHERE id = ? AND profile_id = ?',
    id,
    pid
  );

  // The pre-fetched row shares the DELETE's WHERE clause, so a missing row means 404 — check it
  // up front so the balance reversal and the delete can commit as one atomic batch.
  if (!tx) throw new HttpError(404, 'Not found');
  const unlink = await halvesToUnlink(c, [{ ...tx, id: Number(id) }]);

  const v = baseAmount(tx);
  // Same guard as the edit path: the reversal below is computed from a row read before the write,
  // so a delete racing an edit would reverse an amount the row no longer has. See unchangedSince.
  const guard = unchangedSince(tx, id, pid);
  const bal = (delta: number, accId: number) =>
    c.env.DB.prepare(
      `UPDATE accounts SET balance = balance + ? WHERE id = ? AND profile_id = ? AND ${guard.sql}`
    ).bind(delta, accId, pid, ...guard.binds);

  const stmts: D1PreparedStatement[] = [];
  // Reverse transaction effect on linked account(s). Scoped to the single write profile `pid`
  // (the row was fetched WHERE profile_id = pid; local reverses deltas the same way) — NOT the
  // full selected set, which on legacy cross-linked data could move another profile's balance (#3).
  if (tx.account_id) {
    if (tx.type === 'transfer' && tx.transfer_account_id) {
      stmts.push(bal(v, tx.account_id), bal(-v, tx.transfer_account_id));
    } else if (tx.type === 'transfer') {
      stmts.push(bal(v, tx.account_id));
    } else if (tx.type === 'income' || tx.type === 'expense') {
      stmts.push(bal(tx.type === 'income' ? -v : v, tx.account_id));
    }
  }
  // Reverse transfer TO effect (remove money added to transfer_account_id).
  if (tx.transfer_account_id && tx.type === 'transfer' && !tx.account_id) {
    stmts.push(bal(-v, tx.transfer_account_id));
  }
  // A half whose transfer can no longer be reversed: the other half stays, without its link.
  if (unlink.length > 0) stmts.push(unlinkTransferGroups(c.env.DB, unlink, guard));

  // The DELETE goes last, so the reversals above still saw the row they were computed from.
  stmts.push(
    c.env.DB.prepare(
      `DELETE FROM transactions WHERE id = ? AND profile_id = ? AND ${guard.sql}`
    ).bind(id, pid, ...guard.binds)
  );

  const results = await c.env.DB.batch(stmts);
  if ((results[results.length - 1]?.meta?.changes ?? 0) === 0) {
    throw new HttpError(409, CONCURRENT_EDIT);
  }

  if (tx.category_id) await recalcGoalsByCategory(c.env.DB, tx.category_id, pids);

  return c.json({ ok: true });
});

// ── DELETE /api/transactions — delete all for the active profile ──────────────
transactionsRoutes.delete('/api/transactions', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  // Owner-only, as resetting all of a profile's data is: a household member with write access
  // edits and deletes one transaction at a time, but does not empty the owner's profile.
  if (!(await ownsProfile(c.env.DB, c.get('userId'), pid))) {
    throw new HttpError(403, 'Only the profile owner can delete all transactions in this profile');
  }

  // Unlink counterpart legs in other profiles, delete this profile's rows, and reset ONLY this
  // profile's account balances atomically (never touch other profiles selected in X-Profile-Ids).
  // The rows' source records go too, deleted rows' tombstones included, and with them the transfer
  // reviews and decisions keyed by those sources: unlike a delete of some rows, deleting them all
  // forgets where they came from, as clearing the profile does, so the next import brings them
  // back. Both go before the rows, so the delete triggers (migrations 0046 and 0047) find nothing
  // to keep.
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE transactions
          SET transfer_group_id = NULL, transfer_role = NULL
        WHERE profile_id != ?
          AND transfer_group_id IN (
            SELECT DISTINCT transfer_group_id FROM transactions
             WHERE profile_id = ? AND transfer_group_id IS NOT NULL
          )`
    ).bind(pid, pid),
    c.env.DB.prepare('DELETE FROM transfer_reviews WHERE profile_id = ?').bind(pid),
    c.env.DB.prepare('DELETE FROM transaction_sources WHERE profile_id = ?').bind(pid),
    c.env.DB.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(pid),
    // Reset only the active write profile's account balances to starting_balance.
    c.env.DB.prepare(
      'UPDATE accounts SET balance = COALESCE(starting_balance, 0) WHERE profile_id = ?'
    ).bind(pid),
  ]);
  return c.json({ ok: true, message: 'All transactions deleted' });
});

// ── PATCH /api/transactions/:id/reconcile — toggle reconciled + reconciled_at ─
transactionsRoutes.patch('/api/transactions/:id/reconcile', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const existing = await db.first<{ id: number; reconciled: number | null }>(
    c.env.DB,
    'SELECT id, reconciled FROM transactions WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!existing) throw new HttpError(404, 'Transaction not found');

  const newStatus = existing.reconciled ? 0 : 1;
  await db.run(
    c.env.DB,
    "UPDATE transactions SET reconciled = ?, reconciled_at = CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END WHERE id = ? AND profile_id = ?",
    newStatus,
    newStatus,
    id,
    pid
  );
  return c.json({
    id: parseInt(id, 10),
    reconciled: newStatus,
    reconciled_at: newStatus ? new Date().toISOString() : null,
  });
});
