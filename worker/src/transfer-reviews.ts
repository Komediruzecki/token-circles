// Transfers to check and linked transfers in D1 (migration 0046, shared/transferReviews.ts): the
// open review items, a decision on one item or a whole section, and unlinking a transfer. The
// routes (routes/transfer-reviews.ts) and the MCP tools (mcp/tools-transfers.ts) run these.
import * as db from './db';
import { CLEAR_FILED } from './filed-by';
import { recomputeBalancesForAccounts } from './recompute-balances';
import { GUARD_READ_COLUMNS, landed, rowsStillAsRead } from './row-guard';
import { notJoinedSource } from './joined-lines';
import type { Guard } from './recompute-balances';
import { loadProfileBankImportRules } from './bank-import-rules';
import { resolveProfileBaseCurrency } from './base-currency';
import { getCategoryIcon, NEW_CATEGORY_COLORS } from './routes/imports';
import { planImport } from '../../shared/importPlan';
import { importOptionsWithRules } from '../../shared/bankImport/rulesSpec';
import { SUB_ACCOUNT_CATEGORY } from '../../shared/bankImport/subAccounts';
import { filedColumns } from '../../shared/filedBy';
import type { FiledMark } from '../../shared/filedBy';
import { kindForName } from '../../shared/guidance/kinds';
import { calendarDateIn } from '../../shared/calendarDate';
import {
  categoryBeforeLink,
  decisionTargets,
  emptyDecisionResult,
  heldRowsOfDecidedPair,
  heldRowWaitingItem,
  planReviewLink,
  planStoredTransferScan,
  planUnlink,
  rebuiltRow,
  rebuiltRowCategory,
  suggestedReviews,
  transferReviewList,
  unlinkHeldRows,
} from '../../shared/transferReviews';
import type {
  HeldRow,
  PlanRefusal,
  ReviewLinkPlan,
  ReviewSource,
  ReviewTransaction,
  ScanLinkPlan,
  StoredCandidateCategory,
  StoredCandidatePerson,
  StoredCandidateReview,
  StoredCandidateSource,
  TransferDecisionResult,
  TransferReviewRow,
  TransferScanResult,
  UnlinkHeldRows,
  UnlinkPlan,
  UnlinkResult,
} from '../../shared/transferReviews';
import type { PlannedRow } from '../../shared/importPlan';
import { effectiveLinkSettings, TRANSFER_REVIEW_MESSAGES } from '../../shared/transferLinks';
import { CHECKED_PERIOD_KIND, CHECKED_PERIOD_MESSAGES } from '../../shared/checkedPeriod';
import { ROWS_CHANGED, rowAsRead } from '../../shared/rowGuard';
import type { RowAsRead } from '../../shared/rowGuard';
import type {
  LinkSettings,
  TransferDecision,
  TransferScanRequest,
  TransferSectionDecision,
} from '../../shared/transferLinks';

type Outcome<T> =
  { status: 200; body: T } | { status: 400 | 404 | 409 | 422; body: { error: string } };

/** D1 binds at most 100 values a statement: ids go in groups of this many. */
const IDS_PER_STATEMENT = 90;

const TRANSACTION_COLUMNS = `id, date, description, amount, currency, type, account_id,
  transfer_account_id, category_id, notes, transfer_date, import_id, reconciled, reconciled_at,
  transfer_reconciled, transfer_reconciled_at, filed_by, filed_category_id, filed_at,
  ${GUARD_READ_COLUMNS}`;

/** A stored row as a plan reads it: what the plan needs, and what its write's guard checks. */
type StoredTransaction = ReviewTransaction & {
  amount_local?: number | null;
  updated_at?: string | null;
};

async function transactionsById(
  DB: D1Database,
  pid: number,
  ids: Iterable<number | null>
): Promise<Map<number, StoredTransaction>> {
  const wanted = [...new Set([...ids].filter((id): id is number => id !== null))];
  const out = new Map<number, StoredTransaction>();
  for (let i = 0; i < wanted.length; i += IDS_PER_STATEMENT) {
    const group = db.inList(wanted.slice(i, i + IDS_PER_STATEMENT));
    for (const row of await db.all<StoredTransaction>(
      DB,
      `SELECT ${TRANSACTION_COLUMNS} FROM transactions
        WHERE profile_id = ? AND id ${group.sql}`,
      pid,
      group.param
    )) {
      out.set(row.id, row);
    }
  }
  return out;
}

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

async function openReviews(
  DB: D1Database,
  pid: number,
  kind?: string
): Promise<TransferReviewRow[]> {
  return kind
    ? db.all<TransferReviewRow>(
        DB,
        "SELECT * FROM transfer_reviews WHERE profile_id = ? AND status = 'open' AND kind = ?",
        pid,
        kind
      )
    : db.all<TransferReviewRow>(
        DB,
        "SELECT * FROM transfer_reviews WHERE profile_id = ? AND status = 'open'",
        pid
      );
}

/** The profile's open items, each with its two rows, and a count per section. */
export async function listTransferReviews(DB: D1Database, pid: number) {
  const open = await openReviews(DB, pid);
  const transactions = await transactionsById(
    DB,
    pid,
    open.flatMap((r) => [r.first_transaction_id, r.second_transaction_id])
  );
  return transferReviewList(open, transactions, await accountNames(DB, pid));
}

/**
 * One link, in one batch: the other row's sources and tags move onto the kept row, the item is
 * stored as linked, the other open items naming either row close (neither row can pair with
 * anything else now), the kept row becomes the transfer, and the other row is deleted. Every
 * statement checks that both rows are still as the plan read them (shared/rowGuard.ts); the two
 * that change the rows go last, and the delete, last of all, checks the item is now linked. When
 * the delete changed nothing, no statement did: another device changed a row in between.
 */
function linkStatements(
  DB: D1Database,
  pid: number,
  plan: ReviewLinkPlan,
  read: readonly RowAsRead[]
): D1PreparedStatement[] {
  const k = plan.kept;
  const r = plan.record;
  const guard = rowsStillAsRead(read, pid);
  const other = rowsStillAsRead(
    read.filter((row) => row.id === plan.otherId),
    pid
  );
  return [
    DB.prepare(
      `UPDATE transaction_sources SET transaction_id = ?, updated_at = datetime('now')
        WHERE transaction_id = ? AND profile_id = ? AND status = 'active' AND ${guard.sql}`
    ).bind(plan.keptId, plan.otherId, pid, ...guard.binds),
    DB.prepare(
      `INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id)
       SELECT ?, tag_id FROM transaction_tags WHERE transaction_id = ? AND ${guard.sql}`
    ).bind(plan.keptId, plan.otherId, ...guard.binds),
    DB.prepare(
      `UPDATE transfer_reviews
          SET status = 'linked', first_transaction_id = ?, second_transaction_id = ?,
              proposed_from_account_id = ?, proposed_to_account_id = ?, proposed_amount = ?,
              proposed_currency = ?, proposed_date = ?, proposed_transfer_date = ?,
              proposed_description = ?, detail = ?, decided_at = datetime('now')
        WHERE id = ? AND profile_id = ? AND ${guard.sql}`
    ).bind(
      r.first_transaction_id,
      r.second_transaction_id,
      r.proposed_from_account_id,
      r.proposed_to_account_id,
      r.proposed_amount,
      r.proposed_currency,
      r.proposed_date,
      r.proposed_transfer_date,
      r.proposed_description,
      r.detail,
      plan.reviewId,
      pid,
      ...guard.binds
    ),
    DB.prepare(
      `DELETE FROM transfer_reviews
        WHERE profile_id = ? AND status = 'open' AND id <> ?
          AND (first_transaction_id IN (?, ?) OR second_transaction_id IN (?, ?))
          AND ${guard.sql}`
    ).bind(
      pid,
      plan.reviewId,
      plan.keptId,
      plan.otherId,
      plan.keptId,
      plan.otherId,
      ...guard.binds
    ),
    DB.prepare(
      `UPDATE transactions
          SET type = 'transfer', account_id = ?, transfer_account_id = ?, category_id = NULL,
              ${CLEAR_FILED}, person_id = NULL, loan_role = NULL,
              date = ?, transfer_date = ?, description = ?, notes = ?, reconciled = ?,
              reconciled_at = ?, transfer_reconciled = ?, transfer_reconciled_at = ?,
              updated_at = datetime('now')
        WHERE id = ? AND profile_id = ? AND ${guard.sql}`
    ).bind(
      k.account_id,
      k.transfer_account_id,
      k.date,
      k.transfer_date,
      k.description,
      k.notes,
      k.reconciled,
      k.reconciled_at,
      k.transfer_reconciled,
      k.transfer_reconciled_at,
      plan.keptId,
      pid,
      ...guard.binds
    ),
    // The kept row no longer reads as it did, so this one checks the other row and the item the
    // statements above stored as linked.
    DB.prepare(
      `DELETE FROM transactions
        WHERE id = ? AND profile_id = ? AND ${other.sql}
          AND EXISTS (SELECT 1 FROM transfer_reviews
                       WHERE id = ? AND profile_id = ? AND status = 'linked')`
    ).bind(plan.otherId, pid, ...other.binds, plan.reviewId, pid),
  ];
}

/**
 * Decide the items `targets` names: link each (planned against its rows as they are now), keep
 * each apart, or dismiss each. The first target is the one asked about: a refusal for it refuses
 * the whole decision; one for another target (a same-route or section item) is reported as
 * skipped.
 */
async function decide(
  DB: D1Database,
  pid: number,
  targets: Array<{ review: TransferReviewRow; to: number | null }>,
  action: TransferDecision['action'],
  dryRun: boolean,
  strictFirst: boolean
): Promise<Outcome<TransferDecisionResult>> {
  const result = emptyDecisionResult(dryRun);
  if (action !== 'link') {
    const ids = targets.map((t) => t.review.id);
    if (!dryRun && ids.length > 0) {
      const statements: D1PreparedStatement[] = [];
      for (let i = 0; i < ids.length; i += IDS_PER_STATEMENT) {
        const group = db.inList(ids.slice(i, i + IDS_PER_STATEMENT));
        statements.push(
          DB.prepare(
            `UPDATE transfer_reviews SET status = ?, decided_at = datetime('now')
              WHERE profile_id = ? AND status = 'open'
                AND id ${group.sql}`
          ).bind(action === 'keep_apart' ? 'kept_apart' : 'dismissed', pid, group.param)
        );
      }
      // The held sub-account rows the pairs let go of wait again, in the same batch.
      statements.push(
        ...(await heldRowsWaitAgain(
          DB,
          pid,
          targets.map((t) => t.review)
        ))
      );
      await DB.batch(statements);
    }
    if (action === 'keep_apart') result.kept_apart = ids;
    else result.dismissed = ids;
    return { status: 200, body: result };
  }
  const name = await accountNames(DB, pid);
  const transactions = await transactionsById(
    DB,
    pid,
    targets.flatMap((t) => [t.review.first_transaction_id, t.review.second_transaction_id])
  );
  const plans: Array<{ plan: ReviewLinkPlan; read: RowAsRead[] }> = [];
  const used = new Set<number>();
  for (const [i, target] of targets.entries()) {
    const { review } = target;
    const plan = planReviewLink({
      review,
      first:
        review.first_transaction_id === null
          ? undefined
          : transactions.get(review.first_transaction_id),
      second:
        review.second_transaction_id === null
          ? undefined
          : transactions.get(review.second_transaction_id),
      to: target.to,
      accountName: name,
    });
    if ('error' in plan) {
      if (i === 0 && strictFirst) return { status: plan.status, body: { error: plan.error } };
      result.skipped.push({ review_id: review.id, error: plan.error });
      continue;
    }
    // A row links once: a later item naming a row an earlier one merged is left for the person.
    if (used.has(plan.keptId) || used.has(plan.otherId)) {
      result.skipped.push({
        review_id: review.id,
        error: TRANSFER_REVIEW_MESSAGES.rowsGone(review.id),
      });
      continue;
    }
    used.add(plan.keptId);
    used.add(plan.otherId);
    plans.push({
      plan,
      read: [plan.keptId, plan.otherId].map((id) => rowAsRead(transactions.get(id)!)),
    });
    result.linked.push({
      review_id: review.id,
      transaction_id: plan.keptId,
      removed_transaction_id: plan.otherId,
    });
  }
  if (!dryRun && plans.length > 0) {
    const applied: ReviewLinkPlan[] = [];
    for (const [i, { plan, read }] of plans.entries()) {
      const statements = linkStatements(DB, pid, plan, read);
      if (landed(await DB.batch(statements), statements.length - 1)) {
        applied.push(plan);
        continue;
      }
      // Another device changed a row since it was read: nothing of this link was written.
      if (i === 0 && strictFirst && plan.reviewId === targets[0]?.review.id) {
        return { status: 409, body: { error: ROWS_CHANGED } };
      }
      result.linked = result.linked.filter((link) => link.review_id !== plan.reviewId);
      result.skipped.push({ review_id: plan.reviewId, error: ROWS_CHANGED });
    }
    await recomputeBalancesForAccounts(
      DB,
      applied.flatMap((plan) => plan.accounts)
    );
  }
  return { status: 200, body: result };
}

/**
 * A pair kept apart or dismissed lets go of its held sub-account rows: each waits again for the
 * move that funded it, unless an item is stored for its source (shared/transferReviews.ts
 * heldRowsOfDecidedPair). The reason reads the profile's link settings, as an unlink's does.
 */
async function heldRowsWaitAgain(
  DB: D1Database,
  pid: number,
  reviews: readonly TransferReviewRow[]
): Promise<D1PreparedStatement[]> {
  const pairs = reviews.filter((review) => review.status === 'open' && review.kind !== 'waiting');
  if (pairs.length === 0) return [];
  const transactions = await transactionsById(
    DB,
    pid,
    pairs.flatMap((review) => [review.first_transaction_id, review.second_transaction_id])
  );
  const categories = new Map(
    (
      await db.all<{ id: number; name: string }>(
        DB,
        'SELECT id, name FROM categories WHERE profile_id = ?',
        pid
      )
    ).map((c) => [c.id, c.name])
  );
  const held = pairs.flatMap((review) =>
    heldRowsOfDecidedPair(review, transactions, (id) =>
      id === null ? '' : (categories.get(id) ?? '')
    )
  );
  if (held.length === 0) return [];
  const rules = await loadProfileBankImportRules(DB, pid);
  const fromRules = importOptionsWithRules(rules.spec, {
    handling: { mirroredMoves: 'keep-both' },
  });
  return waitingStatements(
    DB,
    pid,
    held,
    effectiveLinkSettings(fromRules.handling),
    rowsStillAsRead([], pid)
  );
}

/** A decision on one open item; for a card top-up, on the others of its route too when asked. */
export async function decideTransferReview(
  DB: D1Database,
  pid: number,
  id: number,
  decision: TransferDecision
): Promise<Outcome<TransferDecisionResult>> {
  const review = await db.first<TransferReviewRow>(
    DB,
    'SELECT * FROM transfer_reviews WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!review) return { status: 404, body: { error: TRANSFER_REVIEW_MESSAGES.notFound(id) } };
  // A row waiting at a balance check is decided with Import anyway or Skip (checked-period.ts).
  if (review.kind === CHECKED_PERIOD_KIND) {
    return { status: 409, body: { error: CHECKED_PERIOD_MESSAGES.decideHere } };
  }
  if (review.status !== 'open') {
    return { status: 409, body: { error: TRANSFER_REVIEW_MESSAGES.notOpen(id) } };
  }
  const open = decision.sameRoute ? await openReviews(DB, pid, review.kind) : [review];
  return decide(
    DB,
    pid,
    decisionTargets(open, review, decision),
    decision.action,
    decision.dryRun,
    true
  );
}

/**
 * Every open item of one section "as suggested": linking takes, for pairs, each row's nearest
 * candidate, every row once, and for card top-ups each item with a suggested account; keeping
 * apart and dismissing take them all.
 */
export async function decideTransferSection(
  DB: D1Database,
  pid: number,
  request: TransferSectionDecision
): Promise<Outcome<TransferDecisionResult>> {
  const open = await openReviews(DB, pid, request.kind);
  const chosen =
    request.action !== 'link'
      ? open
      : request.kind === 'pair'
        ? suggestedReviews(open)
        : open.filter((review) => review.proposed_to_account_id !== null);
  return decide(
    DB,
    pid,
    chosen.map((review) => ({ review, to: null })),
    request.action,
    request.dryRun,
    false
  );
}

/**
 * One auto-link from the stored-row cleanup scan, guarded like `linkStatements` so a concurrent
 * edit to either row OR a concurrent `transfer_reviews` insert for the pair writes nothing.
 * Statement 0 inserts the `'linked'` review only when both rows still match AND no review record
 * exists yet for `(profile_id, pair_key)`; every subsequent statement checks `status = 'linked'`
 * alongside the row guards so a conflict turns the entire batch into a 0-row no-op.
 */
function scanLinkStatements(
  DB: D1Database,
  pid: number,
  plan: ScanLinkPlan,
  read: readonly RowAsRead[]
): D1PreparedStatement[] {
  const k = plan.kept;
  const r = plan.record;
  const guard = rowsStillAsRead(read, pid);
  const other = rowsStillAsRead(
    read.filter((row) => row.id === plan.otherId),
    pid
  );
  const noReview =
    'NOT EXISTS (SELECT 1 FROM transfer_reviews WHERE profile_id = ? AND pair_key = ?)';
  const linkedReview =
    "EXISTS (SELECT 1 FROM transfer_reviews WHERE profile_id = ? AND pair_key = ? AND status = 'linked')";
  return [
    DB.prepare(
      `INSERT INTO transfer_reviews (profile_id, kind, status, first_transaction_id,
          first_source_id, second_transaction_id, second_source_id, pair_key,
          proposed_from_account_id, proposed_to_account_id, proposed_amount,
          proposed_currency, proposed_date, proposed_transfer_date, proposed_description,
          reason, detail, decided_at)
        SELECT ?, 'pair', 'linked', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, datetime('now')
         WHERE ${guard.sql} AND ${noReview}
        ON CONFLICT(profile_id, pair_key) DO NOTHING`
    ).bind(
      pid,
      r.first_transaction_id,
      r.first_source_id,
      r.second_transaction_id,
      r.second_source_id,
      r.pair_key,
      r.proposed_from_account_id,
      r.proposed_to_account_id,
      r.proposed_amount,
      r.proposed_currency,
      r.proposed_date,
      r.proposed_transfer_date,
      r.proposed_description,
      r.detail,
      ...guard.binds,
      pid,
      plan.pairKey
    ),
    DB.prepare(
      `UPDATE transaction_sources SET transaction_id = ?, updated_at = datetime('now')
        WHERE transaction_id = ? AND profile_id = ? AND status = 'active'
          AND ${guard.sql} AND ${linkedReview}`
    ).bind(plan.keptId, plan.otherId, pid, ...guard.binds, pid, plan.pairKey),
    DB.prepare(
      `INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id)
       SELECT ?, tag_id FROM transaction_tags
        WHERE transaction_id = ? AND ${guard.sql} AND ${linkedReview}`
    ).bind(plan.keptId, plan.otherId, ...guard.binds, pid, plan.pairKey),
    DB.prepare(
      `DELETE FROM transfer_reviews
        WHERE profile_id = ? AND status = 'open' AND pair_key <> ?
          AND (first_transaction_id IN (?, ?) OR second_transaction_id IN (?, ?))
          AND ${guard.sql} AND ${linkedReview}`
    ).bind(
      pid,
      plan.pairKey,
      plan.keptId,
      plan.otherId,
      plan.keptId,
      plan.otherId,
      ...guard.binds,
      pid,
      plan.pairKey
    ),
    DB.prepare(
      `UPDATE transactions
          SET type = 'transfer', account_id = ?, transfer_account_id = ?, category_id = NULL,
              ${CLEAR_FILED}, person_id = NULL, loan_role = NULL,
              date = ?, transfer_date = ?, description = ?, notes = ?, reconciled = ?,
              reconciled_at = ?, transfer_reconciled = ?, transfer_reconciled_at = ?,
              updated_at = datetime('now')
        WHERE id = ? AND profile_id = ? AND ${guard.sql} AND ${linkedReview}`
    ).bind(
      k.account_id,
      k.transfer_account_id,
      k.date,
      k.transfer_date,
      k.description,
      k.notes,
      k.reconciled,
      k.reconciled_at,
      k.transfer_reconciled,
      k.transfer_reconciled_at,
      plan.keptId,
      pid,
      ...guard.binds,
      pid,
      plan.pairKey
    ),
    DB.prepare(
      `DELETE FROM transactions
        WHERE id = ? AND profile_id = ? AND ${other.sql} AND ${linkedReview}`
    ).bind(plan.otherId, pid, ...other.binds, pid, plan.pairKey),
  ];
}

/**
 * Cleanup pass over stored rows (`POST /api/transfer-reviews/scan`): links clear unique pairs
 * under row guards (when `link` is true), opens review pairs, resurfaces dismissed pairs whose
 * proposal changed, and never re-proposes kept_apart pairs.
 */
export async function scanTransferReviews(
  DB: D1Database,
  pid: number,
  request: TransferScanRequest
): Promise<Outcome<TransferScanResult>> {
  const transactions = await db.all<
    StoredTransaction & { transfer_group_id?: string | null; person_id?: number | null }
  >(
    DB,
    `SELECT ${TRANSACTION_COLUMNS}, transfer_group_id, person_id FROM transactions WHERE profile_id = ?`,
    pid
  );
  const sources = await db.all<StoredCandidateSource>(
    DB,
    `SELECT id, transaction_id, side, status, raw_type, raw_category, raw_account, raw_description,
            raw_counterparty, raw_fingerprint, occurrence
       FROM transaction_sources
      WHERE profile_id = ? AND status = 'active' AND transaction_id IS NOT NULL`,
    pid
  );
  const categories = await db.all<StoredCandidateCategory>(
    DB,
    'SELECT id, name, exclude_from_totals, holds_loans FROM categories WHERE profile_id = ?',
    pid
  );
  const people = await db.all<StoredCandidatePerson>(
    DB,
    'SELECT id, name, name_key FROM people WHERE profile_id = ?',
    pid
  );
  const reviews = await db.all<StoredCandidateReview>(
    DB,
    `SELECT pair_key, status, kind, first_transaction_id, second_source_id,
            proposed_from_account_id, proposed_to_account_id,
            proposed_amount, proposed_currency, proposed_date, proposed_transfer_date
       FROM transfer_reviews WHERE profile_id = ?`,
    pid
  );
  const name = await accountNames(DB, pid);
  const rules = await loadProfileBankImportRules(DB, pid);
  const fromRules = importOptionsWithRules(rules.spec, {});
  const settings = effectiveLinkSettings(fromRules.handling);
  const defaultCurrency = await resolveProfileBaseCurrency(DB, pid, undefined, false);

  const plan = planStoredTransferScan({
    transactions,
    sources,
    categories,
    people,
    reviews,
    settings,
    transferRules: rules.effective.transferRules,
    defaultCurrency,
    accountName: name,
    link: request.link,
  });

  if (request.dryRun) {
    return {
      status: 200,
      body: {
        dry_run: true,
        linked: plan.links.length,
        opened: plan.reviews.length,
        skipped: 0,
        items_preview: plan.preview,
      },
    };
  }

  const txById = new Map(transactions.map((t) => [t.id, t]));
  const appliedAccounts: number[] = [];
  let linked = 0;
  let opened = 0;
  let skipped = 0;

  for (const link of plan.links) {
    const first = txById.get(link.keptId);
    const second = txById.get(link.otherId);
    if (!first || !second) {
      skipped += 1;
      continue;
    }
    const read = [rowAsRead(first), rowAsRead(second)];
    const statements = scanLinkStatements(DB, pid, link, read);
    if (!landed(await DB.batch(statements), statements.length - 1)) {
      if (linked === 0) {
        return { status: 409, body: { error: ROWS_CHANGED } };
      }
      skipped += 1;
      continue;
    }
    linked += 1;
    appliedAccounts.push(...link.accounts);
  }

  const reviewStatements: D1PreparedStatement[] = [];
  for (const review of plan.reviews) {
    const first = txById.get(review.first_transaction_id);
    const second = txById.get(review.second_transaction_id);
    if (!first || !second) {
      skipped += 1;
      continue;
    }
    const guard = rowsStillAsRead([rowAsRead(first), rowAsRead(second)], pid);
    reviewStatements.push(
      DB.prepare(
        `INSERT INTO transfer_reviews (profile_id, kind, status, first_transaction_id,
            first_source_id, second_transaction_id, second_source_id, pair_key,
            proposed_from_account_id, proposed_to_account_id, proposed_amount,
            proposed_currency, proposed_date, proposed_transfer_date, proposed_description,
            reason, detail)
          SELECT ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
           WHERE ${guard.sql}
          ON CONFLICT(profile_id, pair_key) DO UPDATE SET
            kind = excluded.kind,
            status = 'open',
            first_transaction_id = excluded.first_transaction_id,
            first_source_id = excluded.first_source_id,
            second_transaction_id = excluded.second_transaction_id,
            second_source_id = excluded.second_source_id,
            proposed_from_account_id = excluded.proposed_from_account_id,
            proposed_to_account_id = excluded.proposed_to_account_id,
            proposed_amount = excluded.proposed_amount,
            proposed_currency = excluded.proposed_currency,
            proposed_date = excluded.proposed_date,
            proposed_transfer_date = excluded.proposed_transfer_date,
            proposed_description = excluded.proposed_description,
            reason = excluded.reason,
            detail = excluded.detail,
            decided_at = NULL
           WHERE transfer_reviews.status = 'dismissed'`
      ).bind(
        pid,
        review.kind,
        review.first_transaction_id,
        review.first_source_id,
        review.second_transaction_id,
        review.second_source_id,
        review.pair_key,
        review.proposed_from_account_id,
        review.proposed_to_account_id,
        review.proposed_amount,
        review.proposed_currency,
        review.proposed_date,
        review.proposed_transfer_date,
        review.proposed_description,
        review.reason,
        review.detail,
        ...guard.binds
      )
    );
  }
  const REVIEW_BATCH_SIZE = 25;
  for (let i = 0; i < reviewStatements.length; i += REVIEW_BATCH_SIZE) {
    const results = await DB.batch(reviewStatements.slice(i, i + REVIEW_BATCH_SIZE));
    for (const res of results) {
      if ((res.meta?.changes ?? 0) > 0) opened += 1;
      else skipped += 1;
    }
  }

  if (appliedAccounts.length > 0) await recomputeBalancesForAccounts(DB, appliedAccounts);

  return {
    status: 200,
    body: {
      dry_run: false,
      linked,
      opened,
      skipped,
      items_preview: plan.preview,
    },
  };
}

interface UnlinkContext {
  transaction: ReviewTransaction;
  plan: UnlinkPlan;
  row: PlannedRow;
  kept: UnlinkResult['kept'];
  rebuilt: UnlinkResult['rebuilt'];
  /** Who filed the second row under the category it comes back with; null: the person. */
  rebuiltFiled: FiledMark | null;
  /** The rows that come back as held sub-account rows, to wait again. */
  held: UnlinkHeldRows;
  linkSettings: LinkSettings;
}

/**
 * What unlinking `transaction` would write: the kept row's values, and its second row read again
 * from its source with the profile's rules as an import would read it, with nothing stored to
 * match, nothing to link and no category made but the held sub-account rows' own.
 */
async function unlinkContext(
  DB: D1Database,
  pid: number,
  transaction: ReviewTransaction,
  sources: ReviewSource[],
  record: TransferReviewRow | null
): Promise<UnlinkContext | PlanRefusal> {
  const plan = planUnlink({ transaction, sources, record });
  if ('error' in plan) return plan;
  const accounts = await db.all<{ id: number; name: string; bank_name: string | null }>(
    DB,
    'SELECT id, name, bank_name FROM accounts WHERE profile_id = ?',
    pid
  );
  const categories = await db.all<{ id: number; name: string; type: string | null }>(
    DB,
    'SELECT id, name, type FROM categories WHERE profile_id = ?',
    pid
  );
  const rules = await loadProfileBankImportRules(DB, pid);
  const fromRules = importOptionsWithRules(rules.spec, {
    handling: { mirroredMoves: 'keep-both' },
  });
  const defaultCurrency = await resolveProfileBaseCurrency(DB, pid, undefined, false);
  const reread = planImport(
    [plan.row],
    { accounts, categories, transactions: [] },
    {
      accountTypes: fromRules.accountTypes,
      approvedCategories: [],
      today: calendarDateIn('UTC'),
      defaultCurrency,
      preview: false,
      noMeansOfPayment: 'credit-destination',
      handling: { ...fromRules.handling, mirroredMoves: 'keep-both' },
      ruleRoles: fromRules.ruleRoles,
      // The rule set's transfer rules and sub-account wording, as an import reads the row.
      transferRules: rules.effective.transferRules,
      subAccountPhrases: fromRules.subAccountPhrases,
    }
  );
  const row = rebuiltRow(reread, transaction.id);
  if ('error' in row) return row;
  const accountOf = (ref: PlannedRow['account']): number | null =>
    ref !== null && 'id' in ref ? ref.id : null;
  const k = plan.kept;
  const keptCategory = categoryBeforeLink(k, k.type, categories);
  const held = unlinkHeldRows({
    plan,
    transaction,
    keptCategoryId: keptCategory,
    row,
    categories,
  });
  const before = rebuiltRowCategory(plan, row, held.rebuilt, categories);
  return {
    transaction,
    plan,
    row,
    kept: { ...k, category_id: keptCategory },
    rebuilt: {
      type: row.type,
      date: row.date,
      description: row.description,
      amount: row.amount,
      currency: row.currency,
      account_id: accountOf(row.account),
      transfer_account_id: accountOf(row.transferAccount),
      // A held row's category not made yet is made on the real run (heldCategoryStatement).
      category_id: before.category_id,
    },
    rebuiltFiled: before.filed,
    held,
    linkSettings: effectiveLinkSettings(fromRules.handling),
  };
}

/**
 * The second row's category when it comes back as a held sub-account row the profile has no
 * category for yet: SUB_ACCOUNT_CATEGORY, made as an import makes it, out of totals. Without it
 * the row would count as income or spending. It goes first in the guarded batch, so a write the
 * guard refuses makes no category; the rebuilt row reads its id in the same batch
 * (rebuiltCategory).
 */
function heldCategoryStatement(
  DB: D1Database,
  pid: number,
  ctx: UnlinkContext,
  guard: Guard
): D1PreparedStatement | null {
  const held = ctx.held.rebuilt;
  if (!held || !ctx.held.makeHeldCategory) return null;
  return DB.prepare(
    `INSERT INTO categories (name, type, color, icon, kind, profile_id, exclude_from_totals)
      SELECT ?, ?, ?, ?, ?, ?, 1 WHERE ${guard.sql}`
  ).bind(
    SUB_ACCOUNT_CATEGORY,
    held.type,
    NEW_CATEGORY_COLORS[0],
    getCategoryIcon(SUB_ACCOUNT_CATEGORY),
    held.type === 'expense' ? kindForName(SUB_ACCOUNT_CATEGORY) : null,
    pid,
    ...guard.binds
  );
}

/**
 * The rebuilt row's category in its insert: the one heldCategoryStatement made earlier in the
 * same batch, or the one planned.
 */
function rebuiltCategory(pid: number, ctx: UnlinkContext): { sql: string; binds: unknown[] } {
  const held = ctx.held.rebuilt;
  if (!held || !ctx.held.makeHeldCategory) return { sql: '?', binds: [ctx.rebuilt.category_id] };
  return {
    sql: `(SELECT id FROM categories WHERE profile_id = ? AND name = ? AND type = ?
            ORDER BY id DESC LIMIT 1)`,
    binds: [pid, SUB_ACCOUNT_CATEGORY, held.type],
  };
}

/**
 * A held sub-account row a link let go of waits again for the move that funded it: its waiting
 * item, unless one is stored for its source (an item someone decided stays as they left it). The
 * row's transaction is read from its source, so a second row inserted in the same batch is found.
 */
function waitingStatements(
  DB: D1Database,
  pid: number,
  rows: ReadonlyArray<HeldRow | null>,
  settings: LinkSettings,
  guard: Guard
): D1PreparedStatement[] {
  return rows
    .filter((row): row is HeldRow => row !== null)
    .map((row) => {
      const item = heldRowWaitingItem(row, settings);
      return DB.prepare(
        `INSERT INTO transfer_reviews (profile_id, kind, status, first_transaction_id,
              first_source_id, pair_key, proposed_from_account_id, proposed_to_account_id,
              proposed_amount, proposed_currency, proposed_date, proposed_transfer_date,
              proposed_description, reason, detail)
            SELECT ?, 'waiting', 'open',
              (SELECT transaction_id FROM transaction_sources WHERE id = ? AND profile_id = ?),
              ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
             WHERE ${guard.sql}
            ON CONFLICT(profile_id, pair_key) DO NOTHING`
      ).bind(
        pid,
        row.sourceId,
        pid,
        item.first_source_id,
        item.pair_key,
        item.proposed_from_account_id,
        item.proposed_to_account_id,
        item.proposed_amount,
        item.proposed_currency,
        item.proposed_date,
        item.proposed_transfer_date,
        item.proposed_description,
        item.reason,
        item.detail,
        ...guard.binds
      );
    });
}

/**
 * The kept row put back as it was before linking. It changes the row the guard reads, so it goes
 * last in its batch.
 */
function keptRowStatement(
  DB: D1Database,
  pid: number,
  ctx: UnlinkContext,
  guard: Guard
): D1PreparedStatement {
  const kept = ctx.kept;
  const filed = filedColumns(ctx.plan.keptFiled, kept.category_id);
  return DB.prepare(
    `UPDATE transactions
        SET type = ?, account_id = ?, transfer_account_id = ?, category_id = ?,
            filed_by = ?, filed_category_id = ?, filed_at = ?, date = ?,
            transfer_date = ?, description = ?, notes = ?, reconciled = ?, reconciled_at = ?,
            transfer_reconciled = ?, transfer_reconciled_at = ?, updated_at = datetime('now')
      WHERE id = ? AND profile_id = ? AND ${guard.sql}`
  ).bind(
    kept.type,
    kept.account_id,
    kept.transfer_account_id,
    kept.category_id,
    filed.filed_by,
    filed.filed_category_id,
    filed.filed_at,
    kept.date,
    kept.transfer_date,
    kept.description,
    kept.notes,
    kept.reconciled,
    kept.reconciled_at,
    kept.transfer_reconciled,
    kept.transfer_reconciled_at,
    ctx.transaction.id,
    pid,
    ...guard.binds
  );
}

/**
 * The second row inserted as its own transaction, its source moved onto it (with
 * last_insert_rowid(), so the two go in one batch). The row keeps its source's import, so undoing
 * that import removes it.
 */
function rebuiltRowStatements(
  DB: D1Database,
  pid: number,
  ctx: UnlinkContext,
  guard: Guard
): D1PreparedStatement[] {
  const { row, rebuilt, plan } = ctx;
  const category = rebuiltCategory(pid, ctx);
  // A held row's category is made in this batch and never the app's guess: rebuilt.category_id is
  // null for it.
  const filed = filedColumns(ctx.rebuiltFiled, rebuilt.category_id);
  return [
    DB.prepare(
      `INSERT INTO transactions (description, amount, date, beneficiary, payor, category_id,
          currency, amount_local, means_of_payment, exchange_rate, type, notes, profile_id,
          account_id, transfer_account_id, import_id, reconciled, reconciled_at,
          filed_by, filed_category_id, filed_at)
        SELECT ?, ?, ?, ?, ?, ${category.sql}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         WHERE ${guard.sql}`
    ).bind(
      row.description,
      row.amount,
      row.date,
      row.beneficiary,
      row.payor,
      ...category.binds,
      row.currency,
      row.amountLocal,
      row.meansOfPayment,
      row.exchangeRate,
      row.type,
      row.notes,
      pid,
      rebuilt.account_id,
      rebuilt.transfer_account_id,
      plan.secondSource.import_id ?? null,
      plan.secondCleared.reconciled,
      plan.secondCleared.reconciled_at,
      filed.filed_by,
      filed.filed_category_id,
      filed.filed_at,
      ...guard.binds
    ),
    // Only off the linked row, and only after the insert above: a source never lands on a row
    // that is not there.
    DB.prepare(
      `UPDATE transaction_sources SET transaction_id = last_insert_rowid(), updated_at = datetime('now')
        WHERE id = ? AND profile_id = ? AND transaction_id = ? AND status = 'active'
          AND ${guard.sql}`
    ).bind(plan.secondSource.id, pid, ctx.transaction.id, ...guard.binds),
  ];
}

function contextAccounts(ctx: UnlinkContext): number[] {
  return [
    ctx.transaction.account_id,
    ctx.transaction.transfer_account_id,
    ctx.kept.account_id,
    ctx.kept.transfer_account_id,
    ctx.rebuilt.account_id,
    ctx.rebuilt.transfer_account_id,
  ].filter((id): id is number => id !== null);
}

const SOURCE_COLUMNS = `id, transaction_id, side, status, posted_date, raw_amount, raw_currency,
  raw_description, raw_account, raw_counterparty, raw_type, raw_category, import_id`;

async function activeSources(
  DB: D1Database,
  pid: number,
  transactionId: number
): Promise<ReviewSource[]> {
  return db.all<ReviewSource>(
    DB,
    `SELECT ${SOURCE_COLUMNS} FROM transaction_sources
      WHERE profile_id = ? AND transaction_id = ? AND status = 'active'
        AND ${notJoinedSource('transaction_sources')}`,
    pid,
    transactionId
  );
}

/**
 * Split a linked transfer back into two rows: the kept row as it was before linking (where it
 * still reads as linking left it), and the second row read again from its source with the rules
 * of the day. The pair is kept apart from then on.
 */
export async function unlinkTransfer(
  DB: D1Database,
  pid: number,
  transactionId: number,
  dryRun: boolean
): Promise<Outcome<UnlinkResult>> {
  const transaction = (await transactionsById(DB, pid, [transactionId])).get(transactionId);
  if (!transaction) {
    return {
      status: 404,
      body: { error: TRANSFER_REVIEW_MESSAGES.transactionNotFound(transactionId) },
    };
  }
  const record = await db.first<TransferReviewRow>(
    DB,
    `SELECT * FROM transfer_reviews
      WHERE profile_id = ? AND status = 'linked'
        AND (first_transaction_id = ? OR second_transaction_id = ?)
      ORDER BY id DESC LIMIT 1`,
    pid,
    transactionId,
    transactionId
  );
  const ctx = await unlinkContext(
    DB,
    pid,
    transaction,
    await activeSources(DB, pid, transactionId),
    record ?? null
  );
  if ('error' in ctx) return { status: ctx.status, body: { error: ctx.error } };
  const { plan } = ctx;
  if (dryRun) {
    return {
      status: 200,
      body: {
        dry_run: true,
        transaction_id: transactionId,
        rebuilt_transaction_id: null,
        review_id: plan.recordId,
        kept: ctx.kept,
        rebuilt: ctx.rebuilt,
      },
    };
  }
  // Every statement checks the linked row is still as it was read (shared/rowGuard.ts); the kept
  // row's update, which changes it, goes last. When that one changed nothing, nothing did: not
  // even the held row's category, made first.
  const guard = rowsStillAsRead([rowAsRead(transaction)], pid);
  const category = heldCategoryStatement(DB, pid, ctx, guard);
  const statements = [
    ...(category ? [category] : []),
    ...rebuiltRowStatements(DB, pid, ctx, guard),
    plan.recordId !== null
      ? DB.prepare(
          `UPDATE transfer_reviews
              SET status = 'kept_apart', first_transaction_id = ?, first_source_id = ?,
                  second_transaction_id = (SELECT transaction_id FROM transaction_sources WHERE id = ?),
                  second_source_id = ?, decided_at = datetime('now')
            WHERE id = ? AND profile_id = ? AND ${guard.sql}`
        ).bind(
          transactionId,
          plan.firstSource.id,
          plan.secondSource.id,
          plan.secondSource.id,
          plan.recordId,
          pid,
          ...guard.binds
        )
      : DB.prepare(
          `INSERT INTO transfer_reviews (profile_id, kind, status, first_transaction_id,
              first_source_id, second_transaction_id, second_source_id, pair_key,
              proposed_amount, proposed_currency, proposed_date, decided_at)
            SELECT ?, 'pair', 'kept_apart', ?, ?,
              (SELECT transaction_id FROM transaction_sources WHERE id = ?), ?, ?, ?, ?, ?,
              datetime('now')
             WHERE ${guard.sql}
            ON CONFLICT(profile_id, pair_key) DO UPDATE SET status = 'kept_apart',
              decided_at = datetime('now')`
        ).bind(
          pid,
          transactionId,
          plan.firstSource.id,
          plan.secondSource.id,
          plan.secondSource.id,
          plan.pairKey,
          Math.abs(Number(transaction.amount) || 0),
          transaction.currency ?? '',
          transaction.date,
          ...guard.binds
        ),
    // A row that comes back as a held sub-account row waits again for the move that funded it.
    ...waitingStatements(DB, pid, [ctx.held.kept, ctx.held.rebuilt], ctx.linkSettings, guard),
    keptRowStatement(DB, pid, ctx, guard),
  ];
  const results = await DB.batch(statements);
  if (!landed(results, statements.length - 1)) {
    return { status: 409, body: { error: ROWS_CHANGED } };
  }
  if (category) ctx.rebuilt.category_id = Number(results[0]?.meta?.last_row_id) || null;
  const rebuiltId = Number(results[category ? 1 : 0]?.meta?.last_row_id) || null;
  const reviewId =
    plan.recordId ??
    (
      await db.first<{ id: number }>(
        DB,
        'SELECT id FROM transfer_reviews WHERE profile_id = ? AND pair_key = ?',
        pid,
        plan.pairKey
      )
    )?.id ??
    null;
  await recomputeBalancesForAccounts(DB, contextAccounts(ctx));
  return {
    status: 200,
    body: {
      dry_run: false,
      transaction_id: transactionId,
      rebuilt_transaction_id: rebuiltId,
      review_id: reviewId,
      kept: ctx.kept,
      rebuilt: ctx.rebuilt,
    },
  };
}

/**
 * Before an import is undone: every link it took part in comes apart, and every review item and
 * decision naming one of its sources goes. A row of another import that this one's row was linked
 * into gets its values from before back; a row of another import linked into one of this import's
 * rows is read again from its source and stays, as its own transaction. Returns the accounts whose
 * balance changed; the undo's own deletes follow (routes/import-logs.ts importBatchDeletes).
 */
export async function undoLinksOfImport(
  DB: D1Database,
  pid: number,
  importId: string
): Promise<{ accounts: number[]; changedElsewhere: boolean }> {
  const own = new Set(
    (
      await db.all<{ id: number }>(
        DB,
        'SELECT id FROM transaction_sources WHERE profile_id = ? AND import_id = ?',
        pid,
        importId
      )
    ).map((s) => s.id)
  );
  if (own.size === 0) return { accounts: [], changedElsewhere: false };
  const linked = await db.all<TransferReviewRow>(
    DB,
    "SELECT * FROM transfer_reviews WHERE profile_id = ? AND status = 'linked'",
    pid
  );
  const touched: number[] = [];
  for (const record of linked) {
    if (record.first_transaction_id === null) continue;
    const firstOwn = record.first_source_id !== null && own.has(record.first_source_id);
    const secondOwn = record.second_source_id !== null && own.has(record.second_source_id);
    if (firstOwn === secondOwn) continue;
    const transaction = (await transactionsById(DB, pid, [record.first_transaction_id])).get(
      record.first_transaction_id
    );
    if (!transaction) continue;
    const ctx = await unlinkContext(
      DB,
      pid,
      transaction,
      await activeSources(DB, pid, transaction.id),
      record
    );
    if ('error' in ctx) continue;
    // The kept row stays when it is another import's; the second row stays when it is. The one
    // that stays waits again when it comes back as a held sub-account row. Each statement checks
    // the linked row is still as it was read: the kept row's update, which changes it, goes last,
    // and the source's move is what the other way round lands. When it changed nothing, another
    // device changed the row, and the undo stops before deleting anything.
    const guard = rowsStillAsRead([rowAsRead(transaction)], pid);
    let moved: boolean;
    if (secondOwn) {
      const statements = [
        ...waitingStatements(DB, pid, [ctx.held.kept], ctx.linkSettings, guard),
        keptRowStatement(DB, pid, ctx, guard),
      ];
      moved = landed(await DB.batch(statements), statements.length - 1);
    } else {
      // The held row's category first, when it needs one; the source's move lands after the row.
      const category = heldCategoryStatement(DB, pid, ctx, guard);
      const statements = [
        ...(category ? [category] : []),
        ...rebuiltRowStatements(DB, pid, ctx, guard),
        ...waitingStatements(DB, pid, [ctx.held.rebuilt], ctx.linkSettings, guard),
      ];
      moved = landed(await DB.batch(statements), category ? 2 : 1);
    }
    if (!moved) return { accounts: touched, changedElsewhere: true };
    touched.push(...contextAccounts(ctx));
  }
  const ids = [...own];
  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < ids.length; i += IDS_PER_STATEMENT / 2) {
    const group = ids.slice(i, i + IDS_PER_STATEMENT / 2);
    const marks = db.inList(group);
    statements.push(
      DB.prepare(
        `DELETE FROM transfer_reviews
          WHERE profile_id = ? AND (first_source_id ${marks.sql} OR second_source_id ${marks.sql})`
      ).bind(pid, marks.param, marks.param)
    );
  }
  await DB.batch(statements);
  return { accounts: touched, changedElsewhere: false };
}
