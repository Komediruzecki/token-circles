/**
 * `GET /api/transactions?keyset=1`: the Transactions page's list, one page at a time, in SQL.
 *
 * shared/transactionPage.ts holds the contract: how the request reads, what a cursor is, how rows
 * are ordered and what the totals mean. Local-first answers the same request from IndexedDB rows
 * with its `selectTransactionPage`, and shared/contract/scenarios/transactionPages.ts walks both.
 *
 * The order is the sort key, then the id, so every row has exactly one place and a cursor (the key
 * and id of the last row a page showed) names the gap the next page starts in. `key <= ? AND
 * (key < ? OR id < ?)` is that gap in a form SQLite can also answer from the
 * (profile_id, date) index for the date order, which is the one the page opens on.
 *
 * Ids in filters are validated integers and are written into the SQL: D1 binds at most 100
 * values, and a long category or account list would spend them all.
 */
import type { Context } from 'hono';
import type { AppEnv } from './index';
import * as db from './db';
import { configuredBaseCurrency } from './base-currency';
import { internalTransferNettingSql } from './cross-profile-netting';
import { getProfileId, getProfileIds } from './profile';
import {
  cursorOf,
  dayOf,
  decodeCursor,
  estimateFactor,
  searchFolds,
  PageQueryError,
  readTransactionPageQuery,
  type DayTotal,
  type KeyedRow,
  type PageKey,
  type PageSort,
  type PageSummary,
  type TransactionPageAnswer,
  type TransactionPageQuery,
} from '../../shared/transactionPage';

/** Each order's key in SQL: the same value `pageKeyOf` reads from a row. */
const KEY_SQL: Record<PageSort, string> = {
  date: 't.date',
  description: "COALESCE(t.description, '') COLLATE NOCASE",
  category_name: "COALESCE(c.name, '') COLLATE NOCASE",
  amount_abs: 'ABS(COALESCE(t.amount_local, t.amount))',
};

/** `ABS(COALESCE(amount_local, amount))`: what the totals add up, before any estimate. */
const MAGNITUDE_SQL = 'ABS(COALESCE(t.amount_local, t.amount))';

/**
 * The currency a row's value has to be estimated from, or '' when it needs no estimate: it has an
 * `amount_local`, or its amount is already in the base currency (`baseValueOf`). Takes the base.
 */
const ESTIMATE_SQL =
  "CASE WHEN t.amount_local IS NOT NULL OR t.currency IS NULL OR t.currency = '' OR t.currency = ? THEN '' ELSE t.currency END";

/**
 * Uncategorised in one profile, as shared/uncategorised.ts and worker/src/weekOne.ts read it. The
 * profile's categories are listed once, not looked up again for every entry.
 */
function uncategorisedSql(pid: number): Clause {
  return {
    sql: "t.profile_id = ? AND t.type != 'transfer' AND (t.category_id IS NULL OR t.category_id NOT IN (SELECT id FROM categories WHERE profile_id = ?))",
    params: [pid, pid],
  };
}

const FROM_SQL = `FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id`;

function idList(ids: readonly number[]): string {
  return ids.filter((id) => Number.isSafeInteger(id) && id > 0).join(',') || '0';
}

interface Clause {
  sql: string;
  params: unknown[];
}

/** Every filter the query names, over `t` and its own profile's category `c`. */
export function pageFilterSql(
  query: TransactionPageQuery,
  pids: readonly number[],
  activePid: number
): Clause {
  const inScope = db.inListOrOne(pids);
  const where = [`t.profile_id ${inScope.sql}`];
  const params: unknown[] = [inScope.param];
  if (query.from) {
    where.push('t.date >= ?');
    params.push(query.from);
  }
  if (query.to) {
    where.push('t.date <= ?');
    params.push(query.to);
  }
  if (query.type) {
    where.push('t.type = ?');
    params.push(query.type);
  }
  if (query.uncategorised) {
    const uncategorised = uncategorisedSql(activePid);
    where.push(uncategorised.sql);
    params.push(...uncategorised.params);
  }
  if (query.categoryIds) where.push(`t.category_id IN (${idList(query.categoryIds)})`);
  if (query.accountIds) {
    const list = idList(query.accountIds);
    where.push(`(t.account_id IN (${list}) OR t.transfer_account_id IN (${list}))`);
  }
  if (query.tagIds) {
    where.push(
      `EXISTS (SELECT 1 FROM transaction_tags tt JOIN tags tg ON tg.id = tt.tag_id WHERE tt.transaction_id = t.id AND tg.profile_id = t.profile_id AND tt.tag_id IN (${idList(query.tagIds)}))`
    );
  }
  if (query.reconciled === true) where.push('t.reconciled = 1');
  if (query.reconciled === false) where.push('COALESCE(t.reconciled, 0) = 0');
  if (query.excludeExcluded) where.push('COALESCE(c.exclude_from_totals, 0) = 0');
  if (query.ids) where.push(`t.id IN (${idList(query.ids)})`);
  if (query.q) {
    // The texts searchHaystack reads, each folded to lower case (searchFolds) and searched for the
    // lower-cased needle with instr(): no pattern, so no length limit and no wildcards to escape.
    // The folds are code points, so nothing but numbers enters the SQL.
    const folds = searchFolds(query.q);
    const has = (col: string) => {
      let folded = `lower(${col})`;
      for (const [capital, letter] of folds) {
        folded = `replace(${folded}, char(${String(capital)}), char(${String(letter)}))`;
      }
      return `instr(${folded}, ?) > 0`;
    };
    where.push(`(${has('t.description')} OR ${has('t.beneficiary')} OR ${has('t.payor')}
      OR ${has('t.notes')} OR ${has('t.means_of_payment')} OR ${has('c.name')}
      OR EXISTS (SELECT 1 FROM accounts sa WHERE sa.profile_id = t.profile_id
        AND (sa.id = t.account_id OR sa.id = t.transfer_account_id) AND ${has('sa.name')})
      OR EXISTS (SELECT 1 FROM transaction_tags st JOIN tags sg ON sg.id = st.tag_id
        WHERE st.transaction_id = t.id AND sg.profile_id = t.profile_id AND ${has('sg.name')}))`);
    for (let i = 0; i < 8; i++) params.push(query.q);
  }
  let sql = where.join(' AND ');
  if (query.netTransfers) {
    const netting = internalTransferNettingSql('t', pids);
    sql += netting.clause;
    params.push(...netting.params);
  }
  return { sql, params };
}

/**
 * The rows on one side of a key in the list's order: after it (exclusive), or up to it
 * (inclusive). Written as `key <= v AND (key < v OR id < i)` rather than an OR alone, so the first
 * half bounds an index range.
 */
function keyBoundSql(sort: PageSort, desc: boolean, key: PageKey, side: 'after' | 'until'): Clause {
  const k = KEY_SQL[sort];
  // After the key in a descending list means smaller; up to it means at least as large.
  const smaller = side === 'after' ? desc : !desc;
  const op = smaller ? '<' : '>';
  const idOp = side === 'after' ? op : `${op}=`;
  return {
    sql: `${k} ${op}= ? AND (${k} ${op} ? OR t.id ${idOp} ?)`,
    params: [key.v, key.v, key.id],
  };
}

interface TotalsRow {
  est: string;
  income: number | null;
  expense: number | null;
  income_count: number | null;
  expense_count: number | null;
  transfer_count: number | null;
  n: number | null;
}

interface DayRow {
  day: string;
  est: string;
  income: number | null;
  expense: number | null;
  flows: number | null;
  transfers: number | null;
}

async function summaryOf(
  c: Context<AppEnv>,
  query: TransactionPageQuery,
  filter: Clause,
  pids: readonly number[],
  activePid: number,
  base: string
): Promise<PageSummary> {
  const range: string[] = [];
  const rangeParams: unknown[] = [];
  if (query.from) {
    range.push('t.date >= ?');
    rangeParams.push(query.from);
  }
  if (query.to) {
    range.push('t.date <= ?');
    rangeParams.push(query.to);
  }
  const inRange = range.length
    ? `SUM(CASE WHEN ${range.join(' AND ')} THEN 1 ELSE 0 END)`
    : 'COUNT(*)';
  const without = uncategorisedSql(activePid);
  const inScope = db.inListOrOne(pids);
  const [totals, uncategorised, scope] = await Promise.all([
    db.all<TotalsRow>(
      c.env.DB,
      `SELECT ${ESTIMATE_SQL} AS est, COUNT(*) AS n,
         SUM(CASE WHEN t.type = 'income' THEN ${MAGNITUDE_SQL} ELSE 0 END) AS income,
         SUM(CASE WHEN t.type = 'expense' THEN ${MAGNITUDE_SQL} ELSE 0 END) AS expense,
         SUM(CASE WHEN t.type = 'income' THEN 1 ELSE 0 END) AS income_count,
         SUM(CASE WHEN t.type = 'expense' THEN 1 ELSE 0 END) AS expense_count,
         SUM(CASE WHEN t.type = 'transfer' THEN 1 ELSE 0 END) AS transfer_count
       ${FROM_SQL}
       WHERE ${filter.sql}
       GROUP BY est`,
      base,
      ...filter.params
    ),
    db.first<{ all_n: number | null; in_range: number | null }>(
      c.env.DB,
      `SELECT COUNT(*) AS all_n, ${inRange} AS in_range FROM transactions t WHERE ${without.sql}`,
      ...rangeParams,
      ...without.params
    ),
    db.first<{ n: number | null; reconciled: number | null }>(
      c.env.DB,
      `SELECT COUNT(*) AS n, SUM(CASE WHEN t.reconciled = 1 THEN 1 ELSE 0 END) AS reconciled
         FROM transactions t WHERE t.profile_id ${inScope.sql}`,
      inScope.param
    ),
  ]);
  const summary: PageSummary = {
    count: 0,
    income: 0,
    expense: 0,
    income_count: 0,
    expense_count: 0,
    transfer_count: 0,
    uncategorised: Number(uncategorised?.in_range ?? 0),
    uncategorised_all: Number(uncategorised?.all_n ?? 0),
    reconciled: Number(scope?.reconciled ?? 0),
    scope_count: Number(scope?.n ?? 0),
  };
  for (const row of totals) {
    const factor = estimateFactor(row.est, base);
    summary.count += Number(row.n ?? 0);
    summary.income += Number(row.income ?? 0) * factor;
    summary.expense += Number(row.expense ?? 0) * factor;
    summary.income_count += Number(row.income_count ?? 0);
    summary.expense_count += Number(row.expense_count ?? 0);
    summary.transfer_count += Number(row.transfer_count ?? 0);
  }
  return summary;
}

/** The page's days, each over every row of that day the filters keep (`dayTotalsFor`). */
async function dayTotalsOf(
  c: Context<AppEnv>,
  rows: ReadonlyArray<Record<string, unknown>>,
  filter: Clause,
  base: string
): Promise<Record<string, DayTotal>> {
  const days = new Set(rows.map((row) => dayOf(row.date)));
  const out: Record<string, DayTotal> = {};
  if (days.size === 0) return out;
  for (const day of days) out[day] = { net: 0, flow: false, transfers: 0 };
  const sorted = [...days].sort();
  // Every stored date that starts with one of these days sorts between the first day and the last
  // day followed by U+FFFF, whatever time it may carry.
  const dayRows = await db.all<DayRow>(
    c.env.DB,
    `SELECT substr(t.date, 1, 10) AS day, ${ESTIMATE_SQL} AS est,
       SUM(CASE WHEN t.type = 'income' THEN ${MAGNITUDE_SQL} ELSE 0 END) AS income,
       SUM(CASE WHEN t.type = 'expense' THEN ${MAGNITUDE_SQL} ELSE 0 END) AS expense,
       SUM(CASE WHEN t.type IN ('income', 'expense') THEN 1 ELSE 0 END) AS flows,
       SUM(CASE WHEN t.type = 'transfer' THEN 1 ELSE 0 END) AS transfers
     ${FROM_SQL}
     WHERE ${filter.sql} AND t.date >= ? AND t.date <= ?
     GROUP BY day, est`,
    base,
    ...filter.params,
    sorted[0],
    `${sorted[sorted.length - 1]}￿`
  );
  for (const row of dayRows) {
    const total = out[row.day];
    if (!total) continue;
    const factor = estimateFactor(row.est, base);
    total.net += (Number(row.income ?? 0) - Number(row.expense ?? 0)) * factor;
    if (Number(row.flows ?? 0) > 0) total.flow = true;
    total.transfers += Number(row.transfers ?? 0);
  }
  return out;
}

interface PageRow extends Record<string, unknown> {
  id: number;
}

/** Tags and source counts for these rows only, as the full list attaches them for every row. */
export async function enrich(
  c: Context<AppEnv>,
  rows: { id: number; tags?: unknown; source_count?: unknown }[],
  pids: readonly number[]
): Promise<void> {
  if (rows.length === 0) return;
  const ids = idList(rows.map((row) => Number(row.id)));
  const inScope = db.inListOrOne(pids);
  const [tagRows, sourceRows] = await Promise.all([
    db.all<{ transaction_id: number; id: number; name: string; color: string | null }>(
      c.env.DB,
      `SELECT tt.transaction_id, tg.id, tg.name, tg.color
         FROM transaction_tags tt
         JOIN tags tg ON tg.id = tt.tag_id
         JOIN transactions tx ON tx.id = tt.transaction_id
        WHERE tt.transaction_id IN (${ids}) AND tx.profile_id ${inScope.sql}
        ORDER BY tg.name`,
      inScope.param
    ),
    db.all<{ transaction_id: number; n: number }>(
      c.env.DB,
      `SELECT transaction_id, COUNT(*) AS n
         FROM transaction_sources
        WHERE transaction_id IN (${ids}) AND profile_id ${inScope.sql} AND status = 'active'
        GROUP BY transaction_id`,
      inScope.param
    ),
  ]);
  const tagsByRow = new Map<number, Array<{ id: number; name: string; color: string | null }>>();
  for (const tag of tagRows) {
    const list = tagsByRow.get(tag.transaction_id) ?? [];
    list.push({ id: tag.id, name: tag.name, color: tag.color });
    tagsByRow.set(tag.transaction_id, list);
  }
  const sourcesByRow = new Map(sourceRows.map((row) => [row.transaction_id, Number(row.n) || 0]));
  for (const row of rows) {
    row.tags = tagsByRow.get(row.id) ?? [];
    row.source_count = sourcesByRow.get(row.id) ?? 0;
  }
}

/** The answer to `GET /api/transactions?keyset=1`. */
export async function transactionPage(c: Context<AppEnv>): Promise<Response> {
  let query: TransactionPageQuery;
  try {
    query = readTransactionPageQuery(new URL(c.req.url).searchParams);
  } catch (err) {
    if (err instanceof PageQueryError) return c.json({ error: err.message }, 400);
    throw err;
  }
  const pids = await getProfileIds(c);
  const activePid = await getProfileId(c);
  const base = query.base ?? (await configuredBaseCurrency(c.env.DB, activePid)) ?? 'EUR';
  const { sort, order } = query;
  const desc = order === 'desc';
  const filter = pageFilterSql(query, pids, activePid);

  const where = [filter.sql];
  const params = [...filter.params];
  for (const [raw, side] of [
    [query.cursor, 'after'],
    [query.until, 'until'],
  ] as const) {
    const key = raw ? decodeCursor(raw, sort, order) : null;
    if (!key) continue;
    const bound = keyBoundSql(sort, desc, key, side);
    where.push(bound.sql);
    params.push(...bound.params);
  }
  const dir = desc ? 'DESC' : 'ASC';
  const fetched = await db.all<PageRow>(
    c.env.DB,
    `SELECT t.*, c.name AS category_name, c.color AS category_color, c.icon AS category_icon,
            COALESCE(c.holds_loans, 0) AS category_holds_loans,
            p.name AS person_name,
            r.id AS receipt_id, r.original_name AS receipt_name
       ${FROM_SQL}
       LEFT JOIN people p ON t.person_id = p.id AND p.profile_id = t.profile_id
       LEFT JOIN receipts r ON r.transaction_id = t.id AND r.profile_id = t.profile_id
      WHERE ${where.join(' AND ')}
      ORDER BY ${KEY_SQL[sort]} ${dir}, t.id ${dir}
      LIMIT ${query.limit + 1}`,
    ...params
  );
  const more = fetched.length > query.limit;
  const rows = more ? fetched.slice(0, query.limit) : fetched;
  const last = rows[rows.length - 1];

  const [, dayTotals, summary] = await Promise.all([
    enrich(c, rows, pids),
    sort === 'date' ? dayTotalsOf(c, rows, filter, base) : Promise.resolve(undefined),
    query.withSummary
      ? summaryOf(c, query, filter, pids, activePid, base)
      : Promise.resolve(undefined),
  ]);

  const answer: TransactionPageAnswer<PageRow> = {
    keyset: true,
    rows,
    // The key SQL ordered the last row by, read from the row the way local-first reads it.
    next_cursor: more && last ? cursorOf(last as unknown as KeyedRow, sort, order) : null,
  };
  if (dayTotals) answer.day_totals = dayTotals;
  if (summary) answer.summary = summary;
  return c.json(answer);
}
