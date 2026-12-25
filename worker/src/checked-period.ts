/**
 * Rows waiting at a balance check (L4a, shared/checkedPeriod.ts): the list, Import anyway and
 * Skip. The routes in routes/transfer-reviews.ts and the MCP's tools in mcp/tools-transfers.ts
 * run these. The local-first mirror is frontend/src/core/storage/handlers/checkedPeriod.ts.
 */
import * as db from './db';
import { executeImport } from './routes/imports';
import {
  ANCHOR_CHECK_CHANGES,
  CHECK_NOT_YOURS,
  checkChangeMessage,
  sumChanges,
  sumMoves,
} from '../../shared/balanceAnchors';
import type { AnchorChange, AnchorMove } from '../../shared/balanceAnchors';
import {
  CHECKED_PERIOD_MESSAGES,
  checkedPeriodList,
  chosenItems,
  countOutcomes,
  emptyCheckedPeriodResult,
  listForAccount,
  NOT_WAITING,
  readCheckedPeriodDetail,
  REPLAY_MAPPING,
  replayGroups,
  replayRows,
} from '../../shared/checkedPeriod';
import type {
  CheckedPeriodList,
  CheckedPeriodRequest,
  CheckedPeriodResult,
  HeldSource,
  ReplayItem,
} from '../../shared/checkedPeriod';
import { waitingLedger } from './waiting-ledger';
import { ROW_GUARD_MESSAGES } from '../../shared/rowGuard';
import type { SourceConnection } from '../../shared/transactionSources';
import type { TransferReviewRow } from '../../shared/transferReviews';

type Outcome<T> = { status: 200 | 400 | 404 | 409; body: T | { error: string } };

async function accountNames(
  DB: D1Database,
  pid: number
): Promise<(id: number | null) => string | null> {
  const names = new Map(
    (
      await db.all<{ id: number; name: string }>(
        DB,
        'SELECT id, name FROM accounts WHERE profile_id = ?',
        pid
      )
    ).map((a) => [a.id, a.name])
  );
  return (id) => (id === null ? null : (names.get(id) ?? null));
}

async function openItems(DB: D1Database, pid: number): Promise<TransferReviewRow[]> {
  return db.all<TransferReviewRow>(
    DB,
    `SELECT * FROM transfer_reviews
      WHERE profile_id = ? AND kind = 'checked_period' AND status = 'open' ORDER BY id`,
    pid
  );
}

/** The rows that wait, by check; only those at one account's checks when it is given. */
export async function listCheckedPeriod(
  DB: D1Database,
  pid: number,
  accountId: number | null
): Promise<CheckedPeriodList> {
  const items = await openItems(DB, pid);
  const list = checkedPeriodList(
    items,
    await accountNames(DB, pid),
    await waitingLedger(DB, pid, items)
  );
  return accountId === null ? list : listForAccount(list, accountId);
}

/** The items a request names, or the refusal for an id that names none. */
async function chosen(
  DB: D1Database,
  pid: number,
  request: CheckedPeriodRequest
): Promise<TransferReviewRow[] | { status: 404; error: string }> {
  const items = chosenItems(await openItems(DB, pid), request);
  const missing = request.ids?.find((id) => !items.some((item) => item.id === id));
  if (missing !== undefined) {
    return { status: 404, error: CHECKED_PERIOD_MESSAGES.notFound({ id: missing }) };
  }
  return items;
}

/** The held sources of `items`, by id. */
async function heldSources(
  DB: D1Database,
  pid: number,
  items: readonly TransferReviewRow[]
): Promise<Map<number, HeldSource>> {
  const ids = items.map((item) => item.first_source_id).filter((id): id is number => id !== null);
  if (ids.length === 0) return new Map();
  const rows = await db.all<HeldSource>(
    DB,
    `SELECT id, import_id, kind, source_ref, raw_row, occurrence FROM transaction_sources
      WHERE profile_id = ? AND status = 'held' AND id IN (SELECT value FROM json_each(?))`,
    pid,
    JSON.stringify(ids)
  );
  return new Map(rows.map((row) => [row.id, row]));
}

/** One replay group sent to the import executor, as the Import page would send its rows. */
function runGroup(
  DB: D1Database,
  pid: number,
  group: readonly ReplayItem[],
  dryRun: boolean,
  confirm: boolean,
  timeZone: string,
  check: CheckedPeriodRequest['check']
) {
  const rows = replayRows(group);
  const [first] = group;
  const { reading } = first!.detail;
  return executeImport(DB, pid, {
    // The rows are read again on the requester's calendar, as they were when they came in.
    timeZone,
    rows: rows.map((row) => row.cells),
    mapping: REPLAY_MAPPING,
    categoryTypes: reading.categoryTypes ?? {},
    pickedCategoryTypes: reading.pickedCategoryTypes ?? undefined,
    accountTypes: reading.accountTypes ?? undefined,
    approvedCategories: reading.approvedCategories ?? undefined,
    defaultCurrency: reading.defaultCurrency || undefined,
    handling: reading.handling,
    importId: first!.source.import_id,
    source: {
      kind: (first!.source.kind ?? 'csv') as SourceConnection['kind'],
      ref: first!.source.source_ref ?? '',
      statement: reading.statement,
    },
    sourceRows: rows.map((row) => row.sourceRow),
    occurrences: rows.map((row) => row.occurrence),
    statementAccounts: reading.statement ? rows.map((row) => row.statementAccount ?? '') : null,
    statementBanks: reading.statement ? rows.map((row) => row.statementBank ?? '') : null,
    categoryGuesses: reading.statement ? rows.map((row) => row.categoryGuess) : null,
    categoryChoices: rows.map((row) => row.categoryChoice),
    dryRun,
    release: { sourceIds: group.map((item) => item.source.id), confirm, check },
  });
}

const indicesOf = (value: unknown): Set<number> =>
  new Set(Array.isArray(value) ? value.map(Number) : []);

/**
 * Import anyway: each row planned again against the data of the day, links included, as its
 * import read it. A write that changes a checked period answers 409 in the soft lock's words until
 * the request confirms it; nothing is written before every group has been checked.
 */
export async function importCheckedPeriod(
  DB: D1Database,
  pid: number,
  request: CheckedPeriodRequest,
  /** The requester's IANA zone (local-date.ts requestTimeZone). */
  timeZone = 'UTC'
): Promise<Outcome<CheckedPeriodResult | Record<string, unknown>>> {
  const items = await chosen(DB, pid, request);
  if ('error' in items) return { status: items.status, body: { error: items.error } };
  const result = emptyCheckedPeriodResult(request.dryRun);
  const sources = await heldSources(DB, pid, items);
  const ready: ReplayItem[] = [];
  for (const review of items) {
    const source =
      review.first_source_id === null ? undefined : sources.get(review.first_source_id);
    if (!source) {
      result.refused.push({
        id: review.id,
        error: CHECKED_PERIOD_MESSAGES.notOpen({ id: review.id }),
      });
      continue;
    }
    ready.push({ review, source, detail: readCheckedPeriodDetail(review.detail) });
  }
  const groups = replayGroups(ready);
  // Moving the checks with the rows: refused as a whole, before anything is written, when a check
  // that would move is not the person's own.
  if (request.check === 'move') {
    for (const group of groups) {
      const preview = await runGroup(DB, pid, group, true, false, timeZone, 'move');
      if (preview.status === 409 && preview.body.code === CHECK_NOT_YOURS) {
        return { status: 409, body: { ...preview.body } };
      }
    }
  }
  // The soft lock over the whole request first: a dry run of every group, and one question about
  // what they change together.
  let confirmed = request.confirm;
  if (request.check !== 'move' && !request.dryRun && !request.confirm) {
    const changes: AnchorChange[] = [];
    const asks: AnchorChange[] = [];
    for (const group of groups) {
      const preview = await runGroup(DB, pid, group, true, false, timeZone, 'keep');
      if (preview.status !== 200) continue;
      changes.push(...((preview.body.check_changes as AnchorChange[] | undefined) ?? []));
      asks.push(...((preview.body.check_asks as AnchorChange[] | undefined) ?? []));
    }
    const asked = sumChanges(asks);
    if (asked.length > 0) {
      const error = checkChangeMessage(asked);
      return {
        status: 409,
        body: { error, code: ANCHOR_CHECK_CHANGES, changes: sumChanges(changes) },
      };
    }
    // Groups that cancel each other out change no check, so none of them asks alone below.
    confirmed = asks.length > 0;
  }
  const changes: AnchorChange[] = [];
  const moves: AnchorMove[] = [];
  for (const group of groups) {
    const ran = await runGroup(DB, pid, group, request.dryRun, confirmed, timeZone, request.check);
    if (ran.status === 409 && ran.body.code === NOT_WAITING) {
      // Another request ended their wait first: nothing of this group was written.
      for (const item of group) {
        result.refused.push({
          id: item.review.id,
          error: CHECKED_PERIOD_MESSAGES.notOpen({ id: item.review.id }),
        });
      }
      continue;
    }
    if (
      ran.status === 409 &&
      (ran.body.code === ANCHOR_CHECK_CHANGES || ran.body.code === CHECK_NOT_YOURS)
    ) {
      // The data changed since the check above: nothing of this group was written.
      for (const item of group)
        result.refused.push({ id: item.review.id, error: String(ran.body.error) });
      continue;
    }
    if (ran.status !== 200) {
      const error =
        ran.status === 409
          ? ROW_GUARD_MESSAGES.changed
          : String(ran.body.error ?? ROW_GUARD_MESSAGES.changed);
      for (const item of group) result.refused.push({ id: item.review.id, error });
      continue;
    }
    changes.push(...((ran.body.check_changes as AnchorChange[] | undefined) ?? []));
    moves.push(...((ran.body.check_moves as AnchorMove[] | undefined) ?? []));
    const imported = indicesOf(ran.body.imported_indices);
    const linked = indicesOf(ran.body.linked_indices);
    // A row the app holds already, or one that booked a pending row it holds: its wait ends.
    const duplicates = new Set([
      ...indicesOf(ran.body.duplicate_indices),
      ...indicesOf(ran.body.booked_indices),
    ]);
    const skipped = new Map(
      ((ran.body.skipped_items as Array<{ index: number; reason: string }> | undefined) ?? []).map(
        (s) => [s.index, s.reason]
      )
    );
    group.forEach((item, index) => {
      const outcome = imported.has(index)
        ? 'imported'
        : linked.has(index)
          ? 'linked'
          : duplicates.has(index)
            ? 'already_in'
            : null;
      if (outcome) result.items.push({ id: item.review.id, outcome });
      else {
        result.refused.push({
          id: item.review.id,
          error: skipped.get(index) ?? CHECKED_PERIOD_MESSAGES.notOpen({ id: item.review.id }),
        });
      }
    });
  }
  const body: CheckedPeriodResult & { check_changes?: AnchorChange[] } = countOutcomes(result);
  if (request.dryRun) body.check_changes = sumChanges(changes);
  if (request.check === 'move') body.check_moves = sumMoves(moves);
  body.balances = await balancesOf(DB, pid, items);
  return { status: 200, body };
}

/** The balance of each account the items touch, as it is now. */
async function balancesOf(
  DB: D1Database,
  pid: number,
  items: readonly TransferReviewRow[]
): Promise<NonNullable<CheckedPeriodResult['balances']>> {
  const ids = [
    ...new Set(
      items.flatMap((item) =>
        [item.proposed_from_account_id, item.proposed_to_account_id].filter(
          (id): id is number => typeof id === 'number'
        )
      )
    ),
  ];
  if (ids.length === 0) return [];
  const rows = await db.all<{ id: number; name: string; balance: number }>(
    DB,
    `SELECT id, name, balance FROM accounts
      WHERE profile_id = ? AND id IN (SELECT value FROM json_each(?)) ORDER BY id`,
    pid,
    JSON.stringify(ids)
  );
  return rows.map((row) => ({
    account_id: row.id,
    account: row.name,
    balance: Math.round((Number(row.balance) || 0) * 100) / 100,
  }));
}

/**
 * Skip: each row's held source becomes a deleted row's tombstone, so later imports skip it and
 * "Deleted rows your imports skip" lists it, and its item goes. The counts are of the sources the
 * write changed.
 */
export async function skipCheckedPeriod(
  DB: D1Database,
  pid: number,
  request: CheckedPeriodRequest
): Promise<Outcome<CheckedPeriodResult>> {
  const items = await chosen(DB, pid, request);
  if ('error' in items) return { status: items.status, body: { error: items.error } };
  const result = emptyCheckedPeriodResult(request.dryRun);
  const sources = await heldSources(DB, pid, items);
  const ready = items.filter(
    (item) => item.first_source_id !== null && sources.has(item.first_source_id)
  );
  for (const item of items) {
    if (!ready.includes(item)) {
      result.refused.push({ id: item.id, error: CHECKED_PERIOD_MESSAGES.notOpen({ id: item.id }) });
    }
  }
  if (request.dryRun || ready.length === 0) {
    for (const item of ready) result.items.push({ id: item.id, outcome: 'skipped' });
    return { status: 200, body: countOutcomes(result) };
  }
  const ids = JSON.stringify(ready.map((item) => item.first_source_id));
  const [tombstoned] = await DB.batch([
    DB.prepare(
      `UPDATE transaction_sources
          SET status = 'deleted', raw_row = NULL, raw_type = '', raw_category = '',
              raw_counterparty = '', updated_at = datetime('now')
        WHERE profile_id = ? AND status = 'held' AND id IN (SELECT value FROM json_each(?))
        RETURNING id`
    ).bind(pid, ids),
    DB.prepare(
      `DELETE FROM transfer_reviews
        WHERE profile_id = ? AND kind = 'checked_period' AND status = 'open'
          AND first_source_id IN (SELECT value FROM json_each(?))
          AND first_source_id IN (SELECT id FROM transaction_sources WHERE status = 'deleted')`
    ).bind(pid, ids),
  ]);
  const done = new Set(
    ((tombstoned?.results ?? []) as Array<{ id: number }>).map((row) => Number(row.id))
  );
  for (const item of ready) {
    if (done.has(item.first_source_id!)) result.items.push({ id: item.id, outcome: 'skipped' });
    else
      result.refused.push({ id: item.id, error: CHECKED_PERIOD_MESSAGES.notOpen({ id: item.id }) });
  }
  return { status: 200, body: countOutcomes(result) };
}
