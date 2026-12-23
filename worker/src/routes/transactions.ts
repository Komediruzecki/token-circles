import { Hono } from 'hono';
import { joinedLineView } from '../../../shared/joinedLines';
import type { ReviewSource } from '../../../shared/transferReviews';
import { NOT_JOINED_SOURCE } from '../joined-lines';
import { checkChoicesStatement } from '../importChoiceChecks';
import type { Context } from 'hono';
import { transactionInvariantError } from '../../../shared/transactionInvariant';
import { fieldErrorsOf } from '../../../shared/refusal';
import { bodyFingerprint } from '../../../shared/bodyFingerprint';
import {
  CLIENT_KEY_MESSAGE,
  CLIENT_KEY_REUSED,
  CLIENT_KEY_REUSED_MESSAGE,
  readClientKey,
} from '../../../shared/clientKey';
import {
  CLIENT_KEY_DELETED,
  CLIENT_KEY_DELETED_MESSAGE,
  CLIENT_KEY_DELETED_STATUS,
} from '../../../shared/clientKeyDeleted';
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
import { canAccessProfile, getProfileId, getProfileIds, ownsProfile } from '../profile';
import { accept, HttpError, refuse } from '../http';
import { CLEAR_FILED } from '../filed-by';
import { stopWordsSoftly } from '../remembered';
import { recalcGoalsByCategory } from '../recalc-goals';
import { reversibleTransferGroups, unlinkTransferGroups } from '../transfer-halves';
import { normalizedTransactionAmountSql } from '../transaction-amount';
import { autoApplyTagRules } from '../tag-rules';
import { excludeCategorySql } from '../category-exclusion';
import { tagFilterClause, tagIdFromRequest } from '../tag-filter';
import { internalTransferNettingSql } from '../cross-profile-netting';
import { enrich, transactionPage } from '../transaction-page';
import * as db from '../db';
import { localToday } from '../local-date';
import { configuredBaseCurrency } from '../base-currency';
import {
  checkChangeRefusal,
  confirmsCheckChange,
  confirmsCheckChangeQuery,
} from '../../../shared/balanceAnchors';
import type { RowEffect } from '../../../shared/balanceAnchors';
import { ledgerRowOf, unchangedSince } from '../transaction-rows';
import { checksForAccounts } from '../anchors';
import {
  assignChronologicalLoanRoles,
  PERSON_MESSAGES,
  readLoanRole,
  validateTransactionLoanFields,
  type LoanRole,
} from '../../../shared/peopleLedger';
import { FORGIVE_MESSAGES, forgiveRowEditProblems } from '../../../shared/peopleForgive';
import { namesCategory } from '../../../shared/filedBy';
import { containsFolded } from '../../../shared/textSearch';
import { ensureLoanCategory } from './transfers';
import { findOrCreatePerson, loadPersonLedger } from './people';
import {
  balanceRefreshStatements,
  moveStatements,
  profileBalanceRefreshStatement,
  rowMoves,
  undoneMoves,
} from '../recompute-balances';

/** The texts the list's search reads, each matched as shared/textSearch.ts matches. */
const SEARCHED = ['t.description', 't.beneficiary', 't.payor', 't.notes'];
const searchedTexts = (search: string) =>
  SEARCHED.map((col) => containsFolded(col, search.toLowerCase())).join(' OR ');
const searchParams = (search: string) => SEARCHED.map(() => search.toLowerCase());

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
  person_id?: number | null;
  loan_role?: string | null;
  forgives_person_id?: number | null;
  currency?: string | null;
  date?: string | null;
  transfer_date?: string | null;
  /** What the app filed it by, when it did (shared/filedBy.ts). */
  filed_by?: string | null;
  /** The body its key was first sent with (shared/bodyFingerprint.ts); null before migration 0061. */
  client_key_fingerprint?: string | null;
  [key: string]: unknown;
}

const CROSS_PROFILE_LEG_CONFLICT =
  'This transaction is one half of a transfer between two profiles. Reverse the transfer under Who owes whom in Settings, Household, which removes both halves together.';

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

// ledgerRowOf and unchangedSince live in transaction-rows.ts, so the bill payment writes
// (billExpenses.ts) can use them without importing this file, which the reminder cron reaches
// through auth.ts.
export { ledgerRowOf, unchangedSince };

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
    person_id?: number | null;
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
  if (links.person_id != null && !(await db.personBelongsToProfile(d1, links.person_id, pid))) {
    fields.person_id = PERSON_MESSAGES.person;
  }
  if (Object.keys(fields).length > 0) throw refuse(fields);
}

async function categoryHoldsLoans(
  d1: D1Database,
  categoryId: number | null | undefined,
  profileId: number
): Promise<boolean> {
  if (categoryId == null) return false;
  const row = await db.first<{ holds_loans: number | null }>(
    d1,
    'SELECT holds_loans FROM categories WHERE id = ? AND profile_id = ?',
    categoryId,
    profileId
  );
  return Boolean(row?.holds_loans);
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

// Split an id list into chunks. The chunks date from when each id took its own bound parameter and
// D1's cap of 100 a statement set their size; each chunk is one parameter now (db.inList).
function chunkIds<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// ── GET /api/transactions — main list with filters + categories LEFT JOIN ─────
transactionsRoutes.get('/api/transactions', requireAuth, async (c) => {
  // `keyset=1` is the Transactions page reading one page at a time by cursor
  // (worker/src/transaction-page.ts). Without it the route answers as it always has, so /api/v1
  // clients and every caller of `limit` and `offset` see no change.
  if (c.req.query('keyset') === '1' || c.req.query('keyset') === 'true') {
    return transactionPage(c);
  }
  const pids = await getProfileIds(c);
  const inClause = db.inListOrOne(pids);

  const startDate = c.req.query('startDate');
  const endDate = c.req.query('endDate');
  const categoryIdsQ = c.req.query('category_ids');
  const type = c.req.query('type');
  const search = c.req.query('search');
  const reconciled = c.req.query('reconciled');
  const accountId = c.req.query('account_id');
  const personIdQ = c.req.query('person_id');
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
      .filter((id) => !isNaN(id));
    if (ids.length > 0) {
      const idList = db.inList(ids);
      where.push(`t.category_id ${idList.sql}`);
      params.push(idList.param);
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
  if (personIdQ) {
    const peid = parseInt(personIdQ, 10);
    if (!isNaN(peid)) {
      where.push('t.person_id = ?');
      params.push(peid);
    }
  }
  if (search) {
    // The words as typed, at any length, whatever their case (shared/textSearch.ts).
    where.push(`(${searchedTexts(search)})`);
    params.push(...searchParams(search));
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
      .filter((id) => Number.isInteger(id) && id > 0);
    if (ids.length > 0) {
      const idList = db.inList(ids);
      where.push(
        `EXISTS (SELECT 1 FROM transaction_tags tt JOIN tags tg ON tg.id = tt.tag_id WHERE tt.transaction_id = t.id AND tt.tag_id ${idList.sql} AND tg.profile_id = t.profile_id)`
      );
      params.push(idList.param);
    }
  }
  const exclSql = excludeExcluded ? excludeCategorySql(false, 'c') : '';
  const netT = netTransfers ? internalTransferNettingSql('t', pids) : { clause: '', params: [] };
  const whereSql = where.length ? ` AND ${where.join(' AND ')}` : '';

  // Receipt join: one receipt per transaction (upload replaces the previous one), so a
  // LEFT JOIN stays 1:1. Exposing receipt_id/receipt_name lets the table show the chip.
  let sql = `
    SELECT t.*, c.name as category_name, c.color as category_color, c.icon as category_icon,
           COALESCE(c.holds_loans, 0) as category_holds_loans,
           p.name as person_name,
           r.id as receipt_id, r.original_name as receipt_name
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
    LEFT JOIN people p ON t.person_id = p.id AND p.profile_id = t.profile_id
    LEFT JOIN receipts r ON r.transaction_id = t.id AND r.profile_id = t.profile_id
    WHERE t.profile_id ${inClause.sql}${whereSql}${exclSql}${netT.clause}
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

  const rows = await db.all<TxRow>(c.env.DB, sql, inClause.param, ...params, ...netT.params);

  // Attach tags in ONE query (was N+1 — a tag query per row, which made large pages time out:
  // ~4800 transactions = ~4800 sequential tag SELECTs). A window of the list asks for its own rows'
  // tags and sources; the whole list for the profile's.
  if (rows.length && limit) {
    await enrich(c, rows, pids);
  } else if (rows.length) {
    // Profile-scoped (NOT a per-row IN list of every id) so we never exceed D1's bound-variable
    // limit. transaction_tags is small (only tagged rows exist), so this stays one cheap query.
    const tagRows = await db.all<TagRow & { transaction_id: number }>(
      c.env.DB,
      `SELECT tt.transaction_id, t.id, t.name, t.color
         FROM tags t
         JOIN transaction_tags tt ON t.id = tt.tag_id
         JOIN transactions tx ON tx.id = tt.transaction_id
         WHERE tx.profile_id ${inClause.sql}
         ORDER BY t.name`,
      inClause.param
    );
    const byTx = new Map<number, TagRow[]>();
    for (const tr of tagRows) {
      const list = byTx.get(tr.transaction_id) ?? [];
      list.push({ id: tr.id, name: tr.name, color: tr.color });
      byTx.set(tr.transaction_id, list);
    }
    const sourceCountRows = await db.all<{ transaction_id: number; n: number }>(
      c.env.DB,
      `SELECT transaction_id, COUNT(*) AS n
         FROM transaction_sources
         WHERE profile_id ${inClause.sql} AND status = 'active' AND transaction_id IS NOT NULL
         GROUP BY transaction_id`,
      inClause.param
    );
    const sourcesByTx = new Map<number, number>();
    for (const sr of sourceCountRows) {
      sourcesByTx.set(sr.transaction_id, Number(sr.n) || 0);
    }
    // The lines joined to a row the person added (shared/joinedLines.ts), which its details show
    // and its source count leaves out. Read from the few records rather than from every source.
    const joinedRows = await db.all<ReviewSource & { transaction_id: number }>(
      c.env.DB,
      `SELECT s.id, s.transaction_id, s.side, s.posted_date, s.raw_description, s.raw_amount,
              s.raw_currency
         FROM transfer_reviews jr
        CROSS JOIN transaction_sources s ON s.id = jr.second_source_id
        WHERE jr.profile_id ${inClause.sql} AND jr.status = 'joined' AND jr.kind = 'join'
          AND s.status = 'active' AND s.transaction_id IS NOT NULL
        ORDER BY s.id`,
      inClause.param
    );
    const joinedByTx = new Map<number, ReturnType<typeof joinedLineView>[]>();
    for (const source of joinedRows) {
      const list = joinedByTx.get(source.transaction_id) ?? [];
      list.push(joinedLineView(source));
      joinedByTx.set(source.transaction_id, list);
    }
    for (const row of rows) {
      (row as Record<string, unknown>).tags = byTx.get(row.id) ?? [];
      const joined = joinedByTx.get(row.id) ?? [];
      (row as Record<string, unknown>).source_count =
        (sourcesByTx.get(row.id) ?? 0) - joined.length;
      (row as Record<string, unknown>).joined_lines = joined;
    }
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
    const countSql = `SELECT COUNT(*) as c FROM transactions t${countJoin} WHERE t.profile_id ${inClause.sql}${whereSql}${exclSql}${netT.clause}`;
    const countRow = await db.first<{ c: number }>(
      c.env.DB,
      countSql,
      inClause.param,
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
// GET /api/transactions/essentials — every entry of the active profile with what the badges, the
// circles and Getting started read of it (frontend/src/core/achievementsStore.ts): its date, type,
// amounts and currency, category, accounts, whether it is reconciled, and the words the
// subscription scan matches on. Not the names, tags and the rest the full list joins in, about 770
// bytes an entry, which the badges read again after every write: 7.7 MB at 10,000 entries.
// Registered before /api/transactions/:id so it isn't shadowed.
transactionsRoutes.get('/api/transactions/essentials', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const rows = await db.all<{
    id: number;
    profile_id: number;
    date: string;
    type: string;
    amount: number;
    amount_local: number | null;
    category_id: number | null;
    account_id: number | null;
    transfer_account_id: number | null;
    reconciled: number | null;
    currency: string;
    description: string | null;
    beneficiary: string | null;
    payor: string | null;
    notes: string | null;
  }>(
    c.env.DB,
    `SELECT id, profile_id, date, type, amount, amount_local, currency, category_id, account_id,
            transfer_account_id, reconciled, description, beneficiary, payor, notes
     FROM transactions WHERE profile_id = ? ORDER BY date, id`,
    pid
  );
  return c.json(rows.map((row) => ({ ...row, reconciled: row.reconciled === 1 })));
});

// Registered before /api/transactions/:id so it isn't shadowed.
transactionsRoutes.get('/api/transactions/summary', requireAuth, async (c) => {
  const pids = await getProfileIds(c);
  const inClause = db.inList(pids);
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
    WHERE t.profile_id ${inClause.sql}
  `;
  const params: unknown[] = [inClause.param];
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
      .filter((id) => !isNaN(id));
    if (ids.length > 0) {
      const idList = db.inList(ids);
      sql += ` AND t.category_id ${idList.sql}`;
      params.push(idList.param);
    }
  }
  if (type) {
    sql += ' AND t.type = ?';
    params.push(type);
  }
  if (search) {
    sql += ` AND (${searchedTexts(search)})`;
    params.push(...searchParams(search));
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
  const inClause = db.inList(pids);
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

  // Chunked from when each id took its own bound parameter (D1 allows 100 a statement). A chunk is
  // one parameter now (db.inList); the chunking stays as it was.
  const idChunks = chunkIds(ids, Math.max(1, 90 - pids.length));

  if (typeof action === 'string' && action.toLowerCase() === 'delete') {
    // Pass 1: inspect every chunk before mutating so a single transfer half that anyone can still
    // reverse, in any chunk, rejects the entire bulk delete atomically with 409 Conflict.
    const chunkBatches: Array<{ stmts: D1PreparedStatement[]; deleteAt: number }> = [];
    const affectedCategories = new Set<number>();
    const deletedRows: TxRow[] = [];
    for (const chunk of idChunks) {
      const placeholders = db.inList(chunk);
      // Reverse account balance effects before deleting. Mirrors the single-DELETE handler so
      // transfer/income rows stored with account_id NULL (money credited only to
      // transfer_account_id) are reversed too — the old `if (!tx.account_id) continue` skipped them.
      const txRows = await db.all<TxRow>(
        c.env.DB,
        `SELECT id, category_id, account_id, transfer_account_id, type, amount, amount_local,
                transfer_group_id, date, transfer_date
           FROM transactions WHERE profile_id ${inClause.sql} AND id ${placeholders.sql}`,
        inClause.param,
        placeholders.param
      );
      const unlink = await halvesToUnlink(c, txRows);
      const stmts: D1PreparedStatement[] = [];
      for (const tx of txRows) {
        if (tx.category_id) affectedCategories.add(tx.category_id);
      }
      deletedRows.push(...txRows);
      if (unlink.length > 0) stmts.push(unlinkTransferGroups(c.env.DB, unlink));
      // The delete for this chunk, then the balances of the accounts its rows moved, worked out
      // again from anchors and rows in the same batch (recompute-balances.ts). It returns the ids
      // it deleted: D1's change count adds the rows its triggers change (each row's source kept
      // as a tombstone, migration 0047), so it would count an imported row twice.
      stmts.push(
        c.env.DB.prepare(
          `DELETE FROM transactions WHERE profile_id ${inClause.sql} AND id ${placeholders.sql}
           RETURNING id`
        ).bind(inClause.param, placeholders.param)
      );
      const deleteAt = stmts.length - 1;
      stmts.push(
        ...balanceRefreshStatements(
          c.env.DB,
          txRows.flatMap((tx) => [tx.account_id, tx.transfer_account_id]),
          pid
        )
      );
      chunkBatches.push({ stmts, deleteAt });
    }
    // The soft lock (decision 4), over the whole selection before anything is written.
    const deletedMoves = deletedRows.flatMap((tx) => rowMoves(ledgerRowOf(tx)));
    const lockedDelete = checkChangeRefusal(
      await checksForAccounts(
        c.env.DB,
        deletedMoves.map((move) => move.accountId)
      ),
      deletedMoves,
      [],
      confirmsCheckChange(b)
    );
    if (lockedDelete) return c.json(lockedDelete, 409);
    let deleted = 0;
    for (const { stmts, deleteAt } of chunkBatches) {
      const results = await c.env.DB.batch(stmts);
      deleted += results[deleteAt].results?.length ?? 0;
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
          // The person's from now on, the app's own choice picked again included.
          updates.push('category_id = ?', CLEAR_FILED);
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
    let clearedPersonAndRole = false;
    let targetHoldsLoans = false;
    if (typeChanging) {
      updates.push('transfer_account_id = NULL');
    }
    if (categoryChanging) {
      const targetCatId =
        data.category_id === null || data.category_id === ''
          ? null
          : parseInt(data.category_id, 10);
      targetHoldsLoans = await categoryHoldsLoans(c.env.DB, targetCatId, pid);
      if (!targetHoldsLoans) {
        updates.push('person_id = NULL', 'loan_role = NULL');
        clearedPersonAndRole = true;
      }
    }
    if (typeChanging && newType && !clearedPersonAndRole) {
      if (newType === 'transfer' || newType === 'deduction') {
        updates.push('person_id = NULL', 'loan_role = NULL');
        clearedPersonAndRole = true;
      } else if (newType === 'income') {
        updates.push("loan_role = CASE WHEN loan_role = 'lent' THEN NULL ELSE loan_role END");
      } else if (newType === 'expense') {
        updates.push("loan_role = CASE WHEN loan_role = 'borrowed' THEN NULL ELSE loan_role END");
      }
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
    const chunkBatches: Array<{ stmts: D1PreparedStatement[]; updateAt: number }> = [];
    // Each row's category before the edit: one the person moves stops a word it contradicts.
    const categoryBefore = new Map<number, number | null>();
    const movesBefore: RowEffect[] = [];
    const movesAfter: RowEffect[] = [];
    for (const chunk of idChunks) {
      const placeholders = db.inList(chunk);
      const stmts: D1PreparedStatement[] = [];
      const rows = await db.all<TxRow>(
        c.env.DB,
        `SELECT id, category_id, account_id, transfer_account_id, type, amount, amount_local,
                transfer_group_id, date, transfer_date, forgives_person_id
           FROM transactions WHERE profile_id ${inClause.sql} AND id ${placeholders.sql}`,
        inClause.param,
        placeholders.param
      );
      const unlink = touchesCrossProfileField ? await halvesToUnlink(c, rows) : [];
      for (const row of rows) {
        // A forgive row stays ordinary spending (shared/peopleForgive.ts), as on a single edit.
        const forgiveProblems = forgiveRowEditProblems({
          forgivesPersonId: row.forgives_person_id,
          type: typeChanging && newType ? newType : row.type,
          categoryHoldsLoans: targetHoldsLoans,
        });
        if (Object.keys(forgiveProblems).length > 0) throw refuse(forgiveProblems);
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
        categoryBefore.set(row.id, row.category_id ?? null);
        if (typeChanging && newType && row.type !== newType) {
          const stored = ledgerRowOf(row);
          movesBefore.push(...rowMoves(stored));
          movesAfter.push(...rowMoves({ ...stored, type: newType, transfer_account_id: null }));
        }
      }
      if (unlink.length > 0) stmts.push(unlinkTransferGroups(c.env.DB, unlink));
      // The row UPDATE for this chunk, then, when it changes how rows move money (a type change,
      // audit D1), the balances of their accounts worked out again in the same batch.
      stmts.push(
        c.env.DB.prepare(
          `UPDATE transactions SET ${updates.join(', ')} WHERE profile_id ${inClause.sql} AND id ${placeholders.sql}`
        ).bind(...setParams, inClause.param, placeholders.param)
      );
      const updateAt = stmts.length - 1;
      if (typeChanging && newType && rows.some((row) => row.type !== newType)) {
        stmts.push(
          ...balanceRefreshStatements(
            c.env.DB,
            rows.flatMap((row) => [row.account_id, row.transfer_account_id]),
            pid
          )
        );
      }
      chunkBatches.push({ stmts, updateAt });
    }

    // The soft lock (decision 4), over the whole selection before anything is written.
    const lockedUpdate = checkChangeRefusal(
      await checksForAccounts(
        c.env.DB,
        [...movesBefore, ...movesAfter].map((move) => move.accountId)
      ),
      movesBefore,
      movesAfter,
      confirmsCheckChange(b)
    );
    if (lockedUpdate) return c.json(lockedUpdate, 409);

    // Pass 2 — every row across every chunk passed validation, so apply them.
    let updated = 0;
    for (const { stmts, updateAt } of chunkBatches) {
      const results = await c.env.DB.batch(stmts);
      updated += results[updateAt].meta.changes ?? 0;
    }

    if (categoryChanging) {
      const newCat =
        data.category_id === null || data.category_id === ''
          ? null
          : parseInt(data.category_id, 10);
      if (newCat) affectedCategories.add(newCat);
      if (newCat) await stopWordsSoftly(c.env.DB, pid, [...categoryBefore]);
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
  const inClause = db.inList(pids);
  const amountSql = normalizedTransactionAmountSql();
  const summary = await db.first(
    c.env.DB,
    `SELECT
      COUNT(*) as total,
      SUM(CASE WHEN reconciled = 1 THEN 1 ELSE 0 END) as reconciled_count,
      SUM(CASE WHEN COALESCE(reconciled, 0) = 0 THEN 1 ELSE 0 END) as unreconciled_count,
      SUM(CASE WHEN COALESCE(reconciled, 0) = 0 THEN ${amountSql} ELSE 0 END) as unreconciled_total
     FROM transactions WHERE profile_id ${inClause.sql}`,
    inClause.param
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
  const placeholders = db.inList(transaction_ids);
  const result = await db.run(
    c.env.DB,
    `UPDATE transactions SET reconciled = 1, reconciled_at = datetime('now')
     WHERE id ${placeholders.sql} AND profile_id = ?`,
    placeholders.param,
    pid
  );
  return c.json({
    message: `${result.meta.changes} transactions reconciled`,
    updated: result.meta.changes,
  });
});

// ── POST /api/transactions/mark-loan — move rows into a loan category & name a person ──
// Registered before /api/transactions/:id so it isn't shadowed.
transactionsRoutes.post('/api/transactions/mark-loan', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const pids = await getProfileIds(c);
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const rawIds = b.ids ?? b.transactionIds;
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    throw new HttpError(400, 'No transaction IDs provided');
  }
  if (rawIds.length > 1000) {
    throw new HttpError(400, 'Cannot update more than 1000 transactions at once');
  }
  const uniqueIds = [
    ...new Set(
      rawIds
        .map((x) => (typeof x === 'number' ? x : parseInt(String(x), 10)))
        .filter((n) => Number.isInteger(n) && n > 0)
    ),
  ];
  if (uniqueIds.length === 0) {
    throw new HttpError(400, 'No valid transaction IDs provided');
  }

  const roleRead = readLoanRole(b.loan_role);
  if ('error' in roleRead) throw refuse({ loan_role: roleRead.error });
  const explicitRole: LoanRole | null = roleRead.value;

  // Fetch all owned rows in chunks.
  const rows: (TxRow & { category_holds_loans?: number | null })[] = [];
  for (const chunk of chunkIds(uniqueIds, 80)) {
    const ph = db.inList(chunk);
    const batchRows = await db.all<TxRow & { category_holds_loans?: number | null }>(
      c.env.DB,
      `SELECT t.id, t.date, t.type, t.amount, t.amount_local, t.currency, t.category_id,
              t.account_id, t.transfer_account_id, t.transfer_group_id, t.transfer_role,
              t.person_id, t.loan_role, t.forgives_person_id,
              COALESCE(c.holds_loans, 0) AS category_holds_loans
         FROM transactions t
         LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
        WHERE t.profile_id = ? AND t.id ${ph.sql}`,
      pid,
      ph.param
    );
    rows.push(...batchRows);
  }
  if (rows.length === 0) {
    throw new HttpError(404, 'No matching transactions found');
  }

  for (const row of rows) {
    // A forgive row stays spending: moving it into loans would count it twice.
    if (row.forgives_person_id != null) throw refuse({ ids: FORGIVE_MESSAGES.rowForgives });
    if (row.type !== 'expense' && row.type !== 'income') {
      throw new HttpError(
        400,
        'Only money out (expense) and money in (income) transactions can be marked as loans.'
      );
    }
    if (explicitRole) {
      const errs = validateTransactionLoanFields({
        type: row.type,
        categoryHoldsLoans: true,
        personId: null,
        loanRole: explicitRole,
      });
      if (Object.keys(errs).length > 0) throw refuse(errs);
    }
  }

  const unlink = await halvesToUnlink(c, rows);

  // Resolve target person (by id, by name, or leave unnamed).
  let resolvedPerson: {
    id: number;
    profile_id: number;
    name: string;
    name_key: string;
    note: string;
    linked_profile_id: number | null;
  } | null = null;
  if (b.person_id !== undefined && b.person_id !== null && b.person_id !== '') {
    const personId =
      typeof b.person_id === 'number' ? b.person_id : Number(String(b.person_id).trim());
    if (!Number.isInteger(personId) || personId <= 0) {
      throw refuse({ person_id: PERSON_MESSAGES.person });
    }
    const found = await db.first<{
      id: number;
      profile_id: number;
      name: string;
      name_key: string;
      note: string;
      linked_profile_id: number | null;
    }>(
      c.env.DB,
      'SELECT id, profile_id, name, name_key, note, linked_profile_id FROM people WHERE id = ? AND profile_id = ?',
      personId,
      pid
    );
    if (!found) throw refuse({ person_id: PERSON_MESSAGES.person });
    resolvedPerson = found;
  } else if (typeof b.person_name === 'string' && b.person_name.trim() !== '') {
    resolvedPerson = await findOrCreatePerson(c.env.DB, pid, b.person_name);
  }

  // Ensure default loan categories sequentially so creating both expense and income loan categories
  // on a profile with none picks distinct non-clashing names instead of racing on 'Borrowed'.
  const needsExpenseCat = rows.some((r) => r.type === 'expense' && !r.category_holds_loans);
  const needsIncomeCat = rows.some((r) => r.type === 'income' && !r.category_holds_loans);
  const expenseLoanCatId = needsExpenseCat
    ? await ensureLoanCategory(c.env.DB, pid, 'expense')
    : null;
  const incomeLoanCatId = needsIncomeCat ? await ensureLoanCategory(c.env.DB, pid, 'income') : null;
  const baseCurrency = await configuredBaseCurrency(c.env.DB, pid);
  const fallbackCurrency = baseCurrency ?? 'EUR';

  // Determine roles chronologically against existing rows for the resolved person.
  let inferredRoles: Map<number, LoanRole> | null = null;
  if (!explicitRole && resolvedPerson) {
    const existingLedger = await loadPersonLedger(
      c.env.DB,
      c.get('userId'),
      pid,
      resolvedPerson.id
    );
    inferredRoles = assignChronologicalLoanRoles(
      existingLedger?.rows ?? [],
      rows.map((r) => ({
        id: r.id,
        date: String(r.date ?? ''),
        type: String(r.type ?? 'expense'),
        amount: Number(r.amount) || 0,
        currency: r.currency ?? fallbackCurrency,
      })),
      fallbackCurrency
    );
  }

  const affectedCategories = new Set<number>();
  const updatesOut: Array<{
    id: number;
    category_id: number;
    person_id: number | null;
    loan_role: LoanRole;
  }> = [];
  const stmts: D1PreparedStatement[] = [];
  if (unlink.length > 0) stmts.push(unlinkTransferGroups(c.env.DB, unlink));

  for (const row of rows) {
    const targetCatId = row.category_holds_loans
      ? (row.category_id as number)
      : row.type === 'expense'
        ? (expenseLoanCatId as number)
        : (incomeLoanCatId as number);
    const role: LoanRole =
      explicitRole ?? inferredRoles?.get(row.id) ?? (row.type === 'expense' ? 'lent' : 'borrowed');

    if (row.category_id != null) affectedCategories.add(row.category_id);
    affectedCategories.add(targetCatId);
    updatesOut.push({
      id: row.id,
      category_id: targetCatId,
      person_id: resolvedPerson?.id ?? null,
      loan_role: role,
    });
    stmts.push(
      c.env.DB.prepare(
        `UPDATE transactions SET category_id = ?, ${CLEAR_FILED}, person_id = ?, loan_role = ?, updated_at = datetime('now') WHERE id = ? AND profile_id = ?`
      ).bind(targetCatId, resolvedPerson?.id ?? null, role, row.id, pid)
    );
  }

  // Execute in atomic chunks if large; single batch for normal selections.
  for (const chunk of chunkIds(stmts, 100)) {
    await c.env.DB.batch(chunk);
  }
  for (const catId of affectedCategories) {
    await recalcGoalsByCategory(c.env.DB, catId, pids);
  }

  return c.json({
    ok: true,
    updated: updatesOut.length,
    person: resolvedPerson,
    person_id: resolvedPerson?.id ?? null,
    person_name: resolvedPerson?.name ?? null,
    rows: updatesOut,
  });
});

// ── POST /api/transactions — create ───────────────────────────────────────────
// The body is checked with the rules local-first and the Transactions form run
// (shared/transactionSchema.ts): a refused body answers 400 naming each field, in their words.
/** The profile the request names (X-Profile-Id) when this account may read it, else null. */
async function readableHeaderProfile(c: Context<AppEnv>): Promise<number | null> {
  const header = (c.req.header('X-Profile-Id') ?? '').trim();
  if (!/^\d+$/.test(header)) return null;
  const id = parseInt(header, 10);
  return (await canAccessProfile(c.env.DB, c.get('userId'), id, 'read')) ? id : null;
}

/** Keep `work` running once the answer is gone; without an execution context, it simply runs. */
function keepAlive(c: Context<AppEnv>, work: Promise<unknown>): void {
  try {
    c.executionCtx.waitUntil(work);
  } catch {
    /* no ExecutionContext (the app called directly): awaited by the caller as before */
  }
}

/** The row `profileId` already stored under a quick entry's key, if any. */
function savedWithKey(DB: D1Database, profileId: number, key: string): Promise<TxRow | null> {
  return db.first<TxRow>(
    DB,
    'SELECT * FROM transactions WHERE profile_id = ? AND client_key = ?',
    profileId,
    key
  );
}

/**
 * The answer to a key the profile holds already (shared/bodyFingerprint.ts). The same body sent
 * again is that entry, answered with its row as a resend is, and so is any body for a row stored
 * before the fingerprint (migration 0061). Another body is not that entry: a 422 with the stored
 * row's id and CLIENT_KEY_REUSED, so the app puts the new values on that row instead of having them
 * dropped.
 */
function answerForKey(c: Context<AppEnv>, saved: TxRow, fingerprint: string): Response {
  const stored = saved.client_key_fingerprint;
  if (stored === null || stored === undefined || stored === fingerprint) return c.json(saved);
  return c.json({ error: CLIENT_KEY_REUSED_MESSAGE, code: CLIENT_KEY_REUSED, id: saved.id }, 422);
}

/** Whether `profileId` stored a row under `key` and deleted it since: its tombstone (0064). */
async function keyDeleted(DB: D1Database, profileId: number, key: string): Promise<boolean> {
  const tombstone = await db.first<{ yes: number }>(
    DB,
    'SELECT 1 AS yes FROM transaction_key_tombstones WHERE profile_id = ? AND client_key = ?',
    profileId,
    key
  );
  return tombstone !== null;
}

/** The answer to a key whose row was deleted (shared/clientKeyDeleted.ts): gone, and nothing stored. */
function keyDeletedAnswer(c: Context<AppEnv>): Response {
  return c.json(
    { error: CLIENT_KEY_DELETED_MESSAGE, code: CLIENT_KEY_DELETED },
    CLIENT_KEY_DELETED_STATUS
  );
}

/** Whether a D1 error is migration 0064's trigger refusing a row under a deleted key. */
function clientKeyDeletedRefusal(err: unknown): boolean {
  const message = err instanceof Error ? `${err.message} ${String(err.cause ?? '')}` : String(err);
  return message.includes(CLIENT_KEY_DELETED);
}

/** Whether a D1 error is the key's unique index refusing a second row (migration 0059). */
function clientKeyTaken(err: unknown): boolean {
  const message = err instanceof Error ? `${err.message} ${String(err.cause ?? '')}` : String(err);
  return /UNIQUE constraint failed/i.test(message) && /client_key/.test(message);
}

transactionsRoutes.post('/api/transactions', requireAuth, async (c) => {
  const body: unknown = await c.req.json();
  // A quick entry that waited on the device for a connection carries a key of its own, the same on
  // every resend (shared/clientKey.ts). One the named profile already holds is that entry, saved by
  // a send whose answer was lost: it is answered with that row, before anything about the body is
  // checked (the category it names may have been deleted since), and with read access only, before
  // the write check (the profile may have become View only since). A key whose row was deleted
  // since, on another device or here, is refused the same way, and nothing is stored: the entry
  // stays deleted (migration 0064).
  const keyRead = readClientKey(body);
  if (!keyRead.ok) throw refuse({ client_key: CLIENT_KEY_MESSAGE });
  const clientKey = keyRead.key;
  // The body the key is bound to: the same body again is a resend, another one is refused.
  const fingerprint = clientKey === null ? null : bodyFingerprint(body);
  if (clientKey !== null && fingerprint !== null) {
    const readable = await readableHeaderProfile(c);
    if (readable !== null) {
      const saved = await savedWithKey(c.env.DB, readable, clientKey);
      if (saved) return answerForKey(c, saved, fingerprint);
      if (await keyDeleted(c.env.DB, readable, clientKey)) return keyDeletedAnswer(c);
    }
  }
  const pid = await getProfileId(c);
  // `pids` (the full selected set) still scopes the multi-profile goal recalc below, matching
  // local's getCurrentProfileIds(); balance mutations, by contrast, are scoped to the single
  // write profile `pid` (see below).
  const pids = await getProfileIds(c);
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
    person_id,
    loan_role,
  } = input;

  // Validate account, category, and person ownership before accepting ids from client input.
  await refuseForeignLinks(c.env.DB, pid, input);

  // Enforce loan fields against the chosen category and transaction type.
  const holdsLoans = await categoryHoldsLoans(c.env.DB, category_id, pid);
  const loanProblems = validateTransactionLoanFields({
    type,
    categoryHoldsLoans: holdsLoans,
    personId: person_id,
    loanRole: loan_role,
  });
  if (Object.keys(loanProblems).length > 0) throw refuse(loanProblems);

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
      `INSERT INTO transactions (description, amount, date, beneficiary, payor, category_id, currency, amount_local, means_of_payment, exchange_rate, type, notes, profile_id, account_id, transfer_account_id, person_id, loan_role, client_key, client_key_fingerprint)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
      resolvedTransferAccountId,
      person_id,
      loan_role,
      clientKey,
      fingerprint
    ),
  ];

  // What the row moves, in base currency so balances stay in one currency even for
  // foreign-currency transactions (recompute-balances.ts): a move dated after its account's latest
  // anchor moves the balance, one on or before it changes that anchor's drift instead. Scoped to
  // the single active write profile (`pid`), NOT the full selected set: the row is written to
  // `pid`, its accounts were checked to belong to it, and local-first scopes its balance moves the
  // same way (audit #3 / H-03).
  stmts.push(
    ...moveStatements(
      c.env.DB,
      rowMoves({
        type,
        amount,
        amount_local: amount_local ?? amount,
        account_id: resolvedAccountId,
        transfer_account_id: resolvedTransferAccountId,
        date,
      }),
      pid
    )
  );
  let insertResult: D1Result;
  try {
    [insertResult] = await c.env.DB.batch(stmts);
  } catch (error) {
    // Two sends of one key at once (two tabs): the other stored it, and the batch, balance moves
    // and all, was rolled back. That row is the answer.
    if (clientKey !== null && fingerprint !== null && clientKeyTaken(error)) {
      const saved = await savedWithKey(c.env.DB, pid, clientKey);
      if (saved) return answerForKey(c, saved, fingerprint);
    }
    // Deleted between the check above and this write: the trigger refused it, nothing was stored.
    if (clientKey !== null && clientKeyDeletedRefusal(error)) return keyDeletedAnswer(c);
    throw error;
  }

  // Return the created transaction with all fields including timestamps.
  const created = await db.first<TxRow>(
    c.env.DB,
    'SELECT * FROM transactions WHERE id = ? AND profile_id = ?',
    insertResult.meta.last_row_id,
    pid
  );

  // Apply auto-apply tag rules to the new row. Deliberately after the balance batch has
  // committed and fail-soft inside autoApplyTagRules — a tagging problem must never fail or
  // roll back a transaction the user successfully saved. Then recalculate linked goal progress.
  // Both are kept alive past the answer (waitUntil): a send whose answer is lost on the way can
  // end the request after the commit, and its resend finds the row by its key and runs neither.
  const afterInsert = (async () => {
    if (created) await autoApplyTagRules(c.env.DB, pid, created.id as number, created);
    if (category_id) await recalcGoalsByCategory(c.env.DB, category_id, pids);
    // A row typed in under another category than a remembered word it holds stops that word.
    if (created && category_id)
      await stopWordsSoftly(c.env.DB, pid, [[created.id as number, null]]);
  })();
  keepAlive(c, afterInsert);
  await afterInsert;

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
           COALESCE(c.holds_loans, 0) as category_holds_loans,
           p.name as person_name,
           r.id as receipt_id, r.original_name as receipt_name
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
    LEFT JOIN people p ON t.person_id = p.id AND p.profile_id = t.profile_id
    LEFT JOIN receipts r ON r.transaction_id = t.id AND r.profile_id = t.profile_id
    WHERE t.id = ? AND t.profile_id = ?
    `,
    id,
    pid
  );
  if (!tx) throw new HttpError(404, 'Transaction not found');

  tx.tags = await getTagsForTransaction(c.env.DB, id, pid);
  // A line joined to the row (shared/joinedLines.ts) is listed apart: it is no row the transaction
  // was built from, and no leg of a linked transfer.
  const sources = await db.all<ReviewSource & { joined: number }>(
    c.env.DB,
    `SELECT id, side, posted_date, raw_description, raw_amount, raw_currency,
            CASE WHEN ${NOT_JOINED_SOURCE} THEN 0 ELSE 1 END AS joined
       FROM transaction_sources s
       WHERE profile_id = ? AND transaction_id = ? AND status = 'active'
       ORDER BY id`,
    pid,
    id
  );
  tx.source_count = sources.filter((source) => !source.joined).length;
  tx.joined_lines = sources.filter((source) => source.joined).map(joinedLineView);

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

  // Enforce loan fields against the resulting category and type; moving a loan row to a
  // non-loan category clears person_id and loan_role unless the edit explicitly tried to set them.
  const resultingCatId = patch.category_id !== undefined ? patch.category_id : oldTx.category_id;
  const resultingType = patch.type ?? oldTx.type;
  const resultingHoldsLoans = await categoryHoldsLoans(c.env.DB, resultingCatId, pid);
  // A forgive row keeps its link (the body never sets it) and stays ordinary spending.
  const forgiveProblems = forgiveRowEditProblems({
    forgivesPersonId: oldTx.forgives_person_id,
    type: resultingType,
    categoryHoldsLoans: resultingHoldsLoans,
    accountId: patch.account_id !== undefined ? patch.account_id : oldTx.account_id,
  });
  if (Object.keys(forgiveProblems).length > 0) throw refuse(forgiveProblems);
  if (!resultingHoldsLoans) {
    if (patch.person_id != null || patch.loan_role != null) {
      const errs = validateTransactionLoanFields({
        type: resultingType,
        categoryHoldsLoans: false,
        personId: patch.person_id ?? null,
        loanRole: patch.loan_role ?? null,
      });
      if (Object.keys(errs).length > 0) throw refuse(errs);
    }
    if (oldTx.person_id != null && patch.person_id === undefined) patch.person_id = null;
    if (oldTx.loan_role != null && patch.loan_role === undefined) patch.loan_role = null;
  } else {
    const resultingPersonId =
      patch.person_id !== undefined ? patch.person_id : (oldTx.person_id ?? null);
    const resultingLoanRole =
      patch.loan_role !== undefined
        ? patch.loan_role
        : ((oldTx.loan_role as LoanRole | null) ?? null);
    const errs = validateTransactionLoanFields({
      type: resultingType,
      categoryHoldsLoans: true,
      personId: resultingPersonId,
      loanRole: resultingLoanRole,
    });
    if (Object.keys(errs).length > 0) throw refuse(errs);
  }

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
    'person_id',
    'loan_role',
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

  // An edit that names the category makes it the person's, one that names the category the app
  // chose included: they saw it and kept it (shared/filedBy.ts).
  if (oldTx.filed_by && namesCategory(body)) updates.push(CLEAR_FILED);

  // Nothing to change. The form sends every field on every save, and a save that changed only
  // the tags (which go in a request of their own) changes nothing here. It used to answer 400.
  if (updates.length === 0) return c.json({ ok: true });

  // The pre-fetched oldTx shares the UPDATE's WHERE clause, so a missing row means 404 — check it
  // up front so the row update and the balances it moves run as one atomic batch. Previously
  // these were separate awaited writes with a hand-rolled "undo on 0 changes" compensation; a
  // failure or eviction between them permanently drifted account balances.
  updates.push("updated_at = datetime('now')");
  params.push(id, pid);

  const stmts: D1PreparedStatement[] = [];

  // Guarded on the row still being what the moves below were worked out from — see unchangedSince.
  const guard = unchangedSince(oldTx, id, pid);

  // Undo what the row moved, then apply what it moves once edited, in base currency, each move
  // only when it is dated after its account's latest anchor (recompute-balances.ts). Scoped to the
  // single write profile `pid` (the row lives in `pid`; local scopes deltas the same way) — NOT
  // the full selected set, which on legacy cross-linked data could move another profile's balance
  // (#3). No invariant check here: the edit check judged the row the edit leaves behind whenever
  // the edit changed how it moves money (shared/transactionSchema.ts).
  const before = ledgerRowOf(oldTx);
  const after = {
    ...before,
    type: patch.type ?? before.type,
    amount: patch.amount ?? before.amount,
    amount_local: patch.amount_local !== undefined ? patch.amount_local : before.amount_local,
    account_id: patch.account_id !== undefined ? patch.account_id : before.account_id,
    transfer_account_id:
      patch.transfer_account_id !== undefined
        ? patch.transfer_account_id
        : before.transfer_account_id,
    date: patch.date ?? before.date,
  };
  // The soft lock (decision 4): an edit that changes a checked period asks first.
  const locked = checkChangeRefusal(
    await checksForAccounts(c.env.DB, [
      before.account_id,
      before.transfer_account_id,
      after.account_id,
      after.transfer_account_id,
    ]),
    rowMoves(before),
    rowMoves(after),
    confirmsCheckChange(body)
  );
  if (locked) return c.json(locked, 409);
  stmts.push(...moveStatements(c.env.DB, [...undoneMoves(before), ...rowMoves(after)], pid, guard));
  // A half whose transfer can no longer be reversed: the edit drops the link on both halves.
  if (unlink.length > 0) stmts.push(unlinkTransferGroups(c.env.DB, unlink, guard));

  // The row itself goes LAST, so every balance statement above still matched the pre-state.
  stmts.push(
    c.env.DB.prepare(
      `UPDATE transactions SET ${updates.join(', ')} WHERE id = ? AND profile_id = ? AND ${guard.sql}`
    ).bind(...params, ...guard.binds)
  );
  const rowAt = stmts.length - 1;

  const results = await c.env.DB.batch(stmts);
  if ((results[rowAt]?.meta?.changes ?? 0) === 0) {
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
    // Moved by the person: a remembered word it holds that says otherwise stops.
    if (categoryAfter) await stopWordsSoftly(c.env.DB, pid, [[Number(id), categoryBefore]]);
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
    `SELECT category_id, account_id, transfer_account_id, type, amount, amount_local,
            transfer_group_id, date, transfer_date
       FROM transactions WHERE id = ? AND profile_id = ?`,
    id,
    pid
  );

  // The pre-fetched row shares the DELETE's WHERE clause, so a missing row means 404 — check it
  // up front so the balance reversal and the delete can commit as one atomic batch.
  if (!tx) throw new HttpError(404, 'Not found');
  const unlink = await halvesToUnlink(c, [{ ...tx, id: Number(id) }]);

  // The soft lock (decision 4): a delete that changes a checked period asks first. The
  // confirmation comes as ?confirmCheckChange=true, or in a body.
  const body: unknown = await c.req.json().catch(() => null);
  const locked = checkChangeRefusal(
    await checksForAccounts(c.env.DB, [tx.account_id, tx.transfer_account_id]),
    rowMoves(ledgerRowOf(tx)),
    [],
    confirmsCheckChangeQuery(c.req.query('confirmCheckChange')) || confirmsCheckChange(body)
  );
  if (locked) return c.json(locked, 409);

  // Same guard as the edit path: the moves below are worked out from a row read before the write,
  // so a delete racing an edit would undo an amount the row no longer has. See unchangedSince.
  const guard = unchangedSince(tx, id, pid);

  // Undo what the row moved, each move only when it is dated after its account's latest anchor
  // (recompute-balances.ts). Scoped to the single write profile `pid` (the row was fetched WHERE
  // profile_id = pid; local reverses deltas the same way) — NOT the full selected set, which on
  // legacy cross-linked data could move another profile's balance (#3).
  const stmts: D1PreparedStatement[] = moveStatements(
    c.env.DB,
    undoneMoves(ledgerRowOf(tx)),
    pid,
    guard
  );
  // A half whose transfer can no longer be reversed: the other half stays, without its link.
  if (unlink.length > 0) stmts.push(unlinkTransferGroups(c.env.DB, unlink, guard));

  // The DELETE goes last, so the moves above still saw the row they were worked out from.
  stmts.push(
    c.env.DB.prepare(
      `DELETE FROM transactions WHERE id = ? AND profile_id = ? AND ${guard.sql}`
    ).bind(id, pid, ...guard.binds)
  );
  const rowAt = stmts.length - 1;

  const results = await c.env.DB.batch(stmts);
  if ((results[rowAt]?.meta?.changes ?? 0) === 0) {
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
    // Autopay's payments go with every transaction rather than coming back to write a new expense
    // (migration 0056's trigger puts one back for a single deleted charge): the ones the bank's
    // charge took the place of, and any put back already with no expense. A payment made outside
    // the app that a charge took over still goes back to that payment, as the trigger does it.
    c.env.DB.prepare(
      `DELETE FROM bill_payments
        WHERE profile_id = ?
          AND (replaced_kind = 'autopay' OR (kind = 'autopay' AND transaction_id IS NULL))`
    ).bind(pid),
    c.env.DB.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(pid),
    // Only the active write profile's balances, worked out again with no rows left: each account's
    // latest balance anchor, or its starting balance when it has none. The anchors stay: they are
    // balances the person saw, not rows.
    profileBalanceRefreshStatement(c.env.DB, pid),
    // Each sheet the profile remembers opens Map columns at its next import, and the daily sync
    // leaves it alone until then: it would bring every deleted row back unchecked (F4).
    checkChoicesStatement(c.env.DB, [pid], 'deleted'),
  ]);
  return c.json({ ok: true, message: 'All transactions deleted' });
});

// ── PATCH /api/transactions/:id/reconcile — set reconciled + reconciled_at ─
// The app sends the state it wants, `{ reconciled: true | false }`, so a second send after an
// answer that never came changes nothing: a flip sent twice undid itself. With no body it flips,
// as older apps and scripts send it.
transactionsRoutes.patch('/api/transactions/:id/reconcile', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const asked: unknown = ((await c.req.json().catch(() => null)) as { reconciled?: unknown } | null)
    ?.reconciled;
  if (asked !== undefined && asked !== null && ![true, false, 0, 1].includes(asked as never)) {
    throw refuse({ reconciled: 'Send reconciled as true or false.' });
  }
  const existing = await db.first<{
    id: number;
    reconciled: number | null;
    reconciled_at: string | null;
  }>(
    c.env.DB,
    'SELECT id, reconciled, reconciled_at FROM transactions WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!existing) throw new HttpError(404, 'Transaction not found');

  const was = existing.reconciled ? 1 : 0;
  const newStatus =
    asked === undefined || asked === null ? 1 - was : asked === true || asked === 1 ? 1 : 0;
  // Already so: nothing to write, and the time it was reconciled stays the first one.
  if (newStatus === was) {
    return c.json({
      id: parseInt(id, 10),
      reconciled: newStatus,
      reconciled_at: newStatus ? existing.reconciled_at : null,
    });
  }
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
