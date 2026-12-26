// A line joined to a payment the person added (shared/joinedLines.ts), on D1: Separate, and what
// undoing an import does to the lines joined to its rows. The import writes joins itself
// (routes/imports.ts executeImport).
import * as db from './db';
import { recomputeBalancesForAccounts } from './recompute-balances';
import { landed } from './row-guard';
import { SOURCE_COLUMNS, sourceReader } from './source-reader';
import type { SourceReader } from './source-reader';
import type { PlannedRow } from '../../shared/importPlan';
import { filedColumns } from '../../shared/filedBy';
import { JOIN_KIND, JOINED_STATUS, SEPARATED_STATUS } from '../../shared/joinedLines';
import { SEPARATE_MESSAGES } from '../../shared/joinedLines.messages';
import type { SeparateResult } from '../../shared/joinedLines';
import {
  readReviewDetail,
  rebuiltRowCategory,
  sourceRowFields,
} from '../../shared/transferReviews';
import type { ReviewSource, TransferReviewRow } from '../../shared/transferReviews';
import type { FiledMark } from '../../shared/filedBy';
import { ROW_GUARD_MESSAGES } from '../../shared/rowGuard';

/**
 * A condition on a `transaction_sources` row named `alias`: it is no line joined to a row. A
 * joined line's record has the key `join:<source id>`, which the unique (profile_id, pair_key)
 * index finds.
 */
export function notJoinedSource(alias: string): string {
  return `NOT EXISTS (SELECT 1 FROM transfer_reviews jr
    WHERE jr.profile_id = ${alias}.profile_id AND jr.pair_key = 'join:' || ${alias}.id
      AND jr.kind = '${JOIN_KIND}' AND jr.status = '${JOINED_STATUS}')`;
}

/** The same, for a query that reads the sources as `s`. */
export const NOT_JOINED_SOURCE = notJoinedSource('s');

type Outcome<T> = { status: 200; body: T } | { status: 404 | 409 | 422; body: { error: string } };

interface OwnRow {
  row: PlannedRow;
  categoryId: number | null;
  filed: FiledMark | null;
}

/**
 * The row a line makes by itself: read again (source-reader.ts), and filed as the import that
 * joined it would have filed it. Null for a line the rules of the day no longer read.
 */
function ownRow(
  reader: SourceReader,
  line: ReviewSource,
  record: TransferReviewRow,
  transactionId: number
): OwnRow | null {
  const row = reader.read(sourceRowFields(line), transactionId);
  if ('error' in row) return null;
  const second = readReviewDetail(record.detail).second ?? null;
  const category = rebuiltRowCategory({ second }, row, null, reader.categories);
  return { row, categoryId: category.category_id, filed: category.filed };
}

const accountOf = (ref: PlannedRow['account']): number | null =>
  ref !== null && 'id' in ref ? ref.id : null;

/**
 * The line's own row inserted and the line moved onto it, for one batch, each statement holding
 * only while the line is still on `transactionId` and its record still says joined: a second
 * Separate, or one after the row was deleted, changes nothing. The last statement says whether
 * all of them landed; `insertAt` is the place of the new row's insert.
 */
function separateStatements(
  DB: D1Database,
  pid: number,
  args: {
    transactionId: number;
    line: ReviewSource;
    record: TransferReviewRow;
    own: OwnRow;
    /** Undoing the row's import: the record goes, as the row does. */
    dropRecord: boolean;
  }
): { statements: D1PreparedStatement[]; insertAt: number } {
  const { transactionId, line, record } = args;
  const { row, categoryId } = args.own;
  const still = `EXISTS (SELECT 1 FROM transaction_sources WHERE id = ? AND profile_id = ?
      AND transaction_id = ? AND status = 'active')
    AND EXISTS (SELECT 1 FROM transfer_reviews WHERE id = ? AND status = '${JOINED_STATUS}')`;
  const stillBinds = [line.id, pid, transactionId, record.id];
  const filed = filedColumns(args.own.filed, categoryId);
  // The row's own category first: after the line has moved, `still` no longer holds.
  const givenBack = giveBackStatements(DB, pid, record, transactionId, still, stillBinds);
  const statements = [
    ...givenBack,
    DB.prepare(
      `INSERT INTO transactions (description, amount, date, beneficiary, payor, category_id,
          currency, amount_local, means_of_payment, exchange_rate, type, notes, profile_id,
          account_id, transfer_account_id, import_id, filed_by, filed_category_id, filed_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${still}`
    ).bind(
      row.description,
      row.amount,
      row.date,
      row.beneficiary,
      row.payor,
      categoryId,
      row.currency,
      row.amountLocal,
      row.meansOfPayment,
      row.exchangeRate,
      row.type,
      row.notes,
      pid,
      accountOf(row.account),
      accountOf(row.transferAccount),
      line.import_id ?? null,
      filed.filed_by,
      filed.filed_category_id,
      filed.filed_at,
      ...stillBinds
    ),
    DB.prepare(
      `UPDATE transaction_sources SET transaction_id = last_insert_rowid(), updated_at = datetime('now')
        WHERE id = ? AND profile_id = ? AND transaction_id = ? AND status = 'active'
          AND EXISTS (SELECT 1 FROM transfer_reviews WHERE id = ? AND status = '${JOINED_STATUS}')`
    ).bind(line.id, pid, transactionId, record.id),
    args.dropRecord
      ? DB.prepare(
          `DELETE FROM transfer_reviews WHERE id = ? AND profile_id = ? AND status = '${JOINED_STATUS}'
            AND EXISTS (SELECT 1 FROM transaction_sources WHERE id = ? AND transaction_id != ?)`
        ).bind(record.id, pid, line.id, transactionId)
      : DB.prepare(
          `UPDATE transfer_reviews
              SET status = '${SEPARATED_STATUS}',
                  second_transaction_id = (SELECT transaction_id FROM transaction_sources WHERE id = ?),
                  decided_at = datetime('now')
            WHERE id = ? AND profile_id = ? AND status = '${JOINED_STATUS}'
              AND EXISTS (SELECT 1 FROM transaction_sources WHERE id = ? AND transaction_id != ?)`
        ).bind(line.id, record.id, pid, line.id, transactionId),
  ];
  return { statements, insertAt: givenBack.length };
}

/**
 * The person's row gets back the category it had before the line gave it one (shared/
 * joinedLines.ts categoryGivenBack), while it still has the one given: a later change wins. Held to
 * `still`, so it lands with the rest of the batch or not at all.
 */
function giveBackStatements(
  DB: D1Database,
  pid: number,
  record: TransferReviewRow,
  transactionId: number,
  still: string,
  stillBinds: unknown[]
): D1PreparedStatement[] {
  const fill = readReviewDetail(record.detail).fill;
  if (!fill || fill.given.category_id === null) return [];
  const filed = filedColumns(fill.before.filed ?? null, fill.before.category_id);
  return [
    DB.prepare(
      `UPDATE transactions
          SET category_id = ?, filed_by = ?, filed_category_id = ?, filed_at = ?,
              updated_at = datetime('now')
        WHERE id = ? AND profile_id = ? AND category_id = ? AND ${still}`
    ).bind(
      fill.before.category_id,
      filed.filed_by,
      filed.filed_category_id,
      filed.filed_at,
      transactionId,
      pid,
      fill.given.category_id,
      ...stillBinds
    ),
  ];
}

/** The active lines `sourceIds` names, by id. */
async function linesOf(
  DB: D1Database,
  pid: number,
  sourceIds: ReadonlyArray<number | null>
): Promise<Map<number, ReviewSource>> {
  if (sourceIds.length === 0) return new Map();
  const list = db.inList(sourceIds);
  const lines = await db.all<ReviewSource>(
    DB,
    `SELECT ${SOURCE_COLUMNS} FROM transaction_sources
      WHERE id ${list.sql} AND profile_id = ? AND status = 'active'`,
    list.param,
    pid
  );
  return new Map(lines.map((line) => [line.id, line]));
}

/** The line a joined record names, while it is on the record's row. */
const lineOn = (
  lines: ReadonlyMap<number, ReviewSource>,
  record: TransferReviewRow
): ReviewSource | null => {
  const line = record.second_source_id === null ? undefined : lines.get(record.second_source_id);
  return line && line.transaction_id === record.first_transaction_id ? line : null;
};

/**
 * Separate: the line `sourceId` (else the newest line) joined to `transactionId` becomes a row of
 * its own, filed as the import would have filed it, and the two are kept apart from then on.
 */
export async function separateLine(
  DB: D1Database,
  pid: number,
  transactionId: number,
  sourceId: number | null,
  dryRun: boolean
): Promise<Outcome<SeparateResult>> {
  const exists = await db.first<{ id: number }>(
    DB,
    'SELECT id FROM transactions WHERE id = ? AND profile_id = ?',
    transactionId,
    pid
  );
  if (!exists)
    return { status: 404, body: { error: SEPARATE_MESSAGES.notFound({ id: transactionId }) } };
  const record = await db.first<TransferReviewRow>(
    DB,
    `SELECT * FROM transfer_reviews
      WHERE profile_id = ? AND kind = '${JOIN_KIND}' AND status = '${JOINED_STATUS}'
        AND first_transaction_id = ? ${sourceId === null ? '' : 'AND second_source_id = ?'}
      ORDER BY id DESC LIMIT 1`,
    ...(sourceId === null ? [pid, transactionId] : [pid, transactionId, sourceId])
  );
  const line = record && lineOn(await linesOf(DB, pid, [record.second_source_id]), record);
  if (!record || !line) {
    return { status: 409, body: { error: SEPARATE_MESSAGES.notJoined({ id: transactionId }) } };
  }
  const own = ownRow(await sourceReader(DB, pid)(), line, record, transactionId);
  if (!own)
    return { status: 422, body: { error: SEPARATE_MESSAGES.unreadable({ id: transactionId }) } };
  const { row, categoryId } = own;
  const result: SeparateResult = {
    dry_run: dryRun,
    transaction_id: transactionId,
    separated_transaction_id: null,
    source_id: line.id,
    row: {
      type: row.type,
      date: row.date,
      description: row.description,
      amount: row.amount,
      currency: row.currency,
      account_id: accountOf(row.account),
      transfer_account_id: accountOf(row.transferAccount),
      category_id: categoryId,
    },
  };
  if (dryRun) return { status: 200, body: result };
  const { statements, insertAt } = separateStatements(DB, pid, {
    transactionId,
    line,
    record,
    own,
    dropRecord: false,
  });
  const results = await DB.batch(statements);
  if (!landed(results, statements.length - 1)) {
    return { status: 409, body: { error: ROW_GUARD_MESSAGES.changed } };
  }
  result.separated_transaction_id = Number(results[insertAt]?.meta?.last_row_id) || null;
  await recomputeBalancesForAccounts(
    DB,
    [result.row.account_id, result.row.transfer_account_id].filter(
      (id): id is number => id !== null
    )
  );
  return { status: 200, body: result };
}

/**
 * Before an import is undone: each line of another import joined to one of its rows gets its own
 * row, filed as its import filed it, and keeps that import; the record goes with the row. Each line
 * of this import on another row gives that row back the category it had before the line gave it
 * one, then goes with its sources (transfer-reviews.ts undoLinksOfImport removes the records).
 * Returns the accounts whose balance changed, or that another device changed one in between.
 */
export async function separateJoinsOfImport(
  DB: D1Database,
  pid: number,
  importId: string
): Promise<{ accounts: number[]; changedElsewhere: boolean }> {
  // The rows of this import that hold a line, and the lines of this import on other rows.
  const records = await db.all<TransferReviewRow & { row_import_id: string | null }>(
    DB,
    `SELECT r.*, t.import_id AS row_import_id FROM transfer_reviews r
       JOIN transactions t ON t.id = r.first_transaction_id AND t.profile_id = r.profile_id
      WHERE r.profile_id = ? AND r.kind = '${JOIN_KIND}' AND r.status = '${JOINED_STATUS}'
        AND (t.import_id = ? OR EXISTS (SELECT 1 FROM transaction_sources ls
              WHERE ls.id = r.second_source_id AND ls.import_id = ?))`,
    pid,
    importId,
    importId
  );
  const lines = await linesOf(
    DB,
    pid,
    records.map((record) => record.second_source_id)
  );
  const reader = sourceReader(DB, pid);
  const apart: D1PreparedStatement[][] = [];
  const givenBack: D1PreparedStatement[][] = [];
  const accounts = new Set<number>();
  for (const record of records) {
    const transactionId = record.first_transaction_id!;
    const line = lineOn(lines, record);
    if (!line) continue;
    if (line.import_id === importId) {
      // Both of this import: both go. Else the line goes with its import, and the row gets its
      // category back while the line is still on it (undoLinksOfImport then removes the record).
      if (record.row_import_id === importId) continue;
      const still = `EXISTS (SELECT 1 FROM transaction_sources WHERE id = ? AND profile_id = ?
          AND transaction_id = ? AND status = 'active')`;
      givenBack.push(
        giveBackStatements(DB, pid, record, transactionId, still, [line.id, pid, transactionId])
      );
      continue;
    }
    const own = ownRow(await reader(), line, record, transactionId);
    // A line that no longer reads stays out with the row, as its tombstone.
    if (!own) continue;
    const args = { transactionId, line, record, own, dropRecord: true };
    apart.push(separateStatements(DB, pid, args).statements);
    for (const ref of [own.row.account, own.row.transferAccount]) {
      const id = accountOf(ref);
      if (id !== null) accounts.add(id);
    }
  }
  // Each line comes apart whole or not at all. When another device moved one meanwhile the undo
  // stops before it deletes anything, and a second try finds the rest.
  const results = await db.batchInGroups(DB, apart);
  let last = -1;
  const lost = apart.some((statements) => !landed(results, (last += statements.length)));
  if (!lost) await db.batchInGroups(DB, givenBack);
  return { accounts: [...accounts], changedElsewhere: lost };
}
