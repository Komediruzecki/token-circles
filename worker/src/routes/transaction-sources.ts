import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId } from '../profile';
import * as db from '../db';
import {
  deletedSourceItem,
  readDeletedSourcesPage,
  readRestoreRequest,
  restoreRefusal,
} from '../../../shared/transactionSources';
import type { DeletedSourceItem, RestoreRequest } from '../../../shared/transactionSources';

// The sources of deleted rows (migration 0045, shared/transactionSources.ts): each keeps its row
// out of the next import, and keeps only what that matching and this list read (migration 0047).
// Listing them shows what stays out; restoring one deletes it, with the transfer reviews and
// decisions that name it, so the next import of its row brings the row back with a fresh source.
// The MCP's list_deleted_sources and restore_deleted_sources run the same two functions.
export const transactionSourcesRoutes = new Hono<AppEnv>();

/** D1 binds at most 100 values a statement: the ids go in groups of this many. */
const IDS_PER_STATEMENT = 90;

function groups<T>(items: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += IDS_PER_STATEMENT) {
    out.push(items.slice(i, i + IDS_PER_STATEMENT));
  }
  return out;
}

/** One page of the profile's deleted sources, the most recently deleted first. */
export async function listDeletedSources(
  DB: D1Database,
  pid: number,
  page: { limit: number; offset: number }
): Promise<{ sources: DeletedSourceItem[]; total: number }> {
  const rows = await db.all<Record<string, unknown>>(
    DB,
    `SELECT id, kind, source_ref, external_id, posted_date, raw_amount, raw_currency,
            raw_description, raw_account, state, import_id, row_number, updated_at
       FROM transaction_sources
      WHERE profile_id = ? AND status = 'deleted'
      ORDER BY updated_at DESC, id DESC
      LIMIT ? OFFSET ?`,
    pid,
    page.limit,
    page.offset
  );
  const counted = await db.first<{ total: number }>(
    DB,
    "SELECT COUNT(*) AS total FROM transaction_sources WHERE profile_id = ? AND status = 'deleted'",
    pid
  );
  return { sources: rows.map(deletedSourceItem), total: Number(counted?.total ?? 0) };
}

/**
 * The transfer reviews and decisions that name any of the profile's deleted sources among `ids`,
 * or every deleted source when `ids` is null. Run before those sources go: the row's next source
 * is a new one, which no pair key names, so they would only keep the deleted row's text and amount.
 */
function reviewsOfDeletedSources(
  DB: D1Database,
  pid: number,
  ids: readonly number[] | null
): D1PreparedStatement {
  const list = ids === null ? null : db.inList(ids);
  const which = list === null ? '' : ` AND id ${list.sql}`;
  const listParam = list === null ? [] : [list.param];
  return DB.prepare(
    `DELETE FROM transfer_reviews
      WHERE profile_id = ?
        AND (first_source_id IN (SELECT id FROM transaction_sources
                                  WHERE profile_id = ? AND status = 'deleted'${which})
             OR second_source_id IN (SELECT id FROM transaction_sources
                                      WHERE profile_id = ? AND status = 'deleted'${which}))`
  ).bind(pid, pid, ...listParam, pid, ...listParam);
}

/**
 * Restore deleted sources of the profile: the ids named, all or none, or every one. A source of
 * another profile, or none at all, is refused as not found; one whose transaction is still there
 * is refused too. The reviews and decisions naming a restored source go with it.
 */
export async function restoreDeletedSources(
  DB: D1Database,
  pid: number,
  request: RestoreRequest
): Promise<{ status: 200 | 404 | 409; body: Record<string, unknown> }> {
  if ('all' in request) {
    const [, res] = await DB.batch([
      reviewsOfDeletedSources(DB, pid, null),
      DB.prepare(
        "DELETE FROM transaction_sources WHERE profile_id = ? AND status = 'deleted'"
      ).bind(pid),
    ]);
    return { status: 200, body: { restored: res?.meta?.changes ?? 0 } };
  }
  const found: Array<{ id: number; status: string }> = [];
  for (const ids of groups(request.ids)) {
    found.push(
      ...(await db.all<{ id: number; status: string }>(
        DB,
        `SELECT id, status FROM transaction_sources
          WHERE profile_id = ? AND id ${db.inList(ids).sql}`,
        pid,
        db.inList(ids).param
      ))
    );
  }
  const refused = restoreRefusal(request.ids, found);
  if (refused) return { status: refused.status, body: { error: refused.error } };
  // Half a group per review statement: it names the ids twice.
  const reviewGroups: number[][] = [];
  for (let i = 0; i < request.ids.length; i += IDS_PER_STATEMENT / 2) {
    reviewGroups.push(request.ids.slice(i, i + IDS_PER_STATEMENT / 2));
  }
  const sourceDeletes = groups(request.ids).map((ids) =>
    DB.prepare(
      `DELETE FROM transaction_sources
        WHERE profile_id = ? AND status = 'deleted' AND id ${db.inList(ids).sql}`
    ).bind(pid, db.inList(ids).param)
  );
  const results = await DB.batch([
    ...reviewGroups.map((ids) => reviewsOfDeletedSources(DB, pid, ids)),
    ...sourceDeletes,
  ]);
  const restored = results
    .slice(reviewGroups.length)
    .reduce((sum, r) => sum + (r.meta?.changes ?? 0), 0);
  return { status: 200, body: { restored } };
}

// ── GET /api/transaction-sources/deleted — the rows that stay out of the next import ──
transactionSourcesRoutes.get('/api/transaction-sources/deleted', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const page = readDeletedSourcesPage(c.req.query('limit'), c.req.query('offset'));
  return c.json(await listDeletedSources(c.env.DB, pid, page));
});

// ── POST /api/transaction-sources/restore — let deleted rows come back with the next import ──
// The write access deleting a transaction takes (getProfileId on a write method).
transactionSourcesRoutes.post('/api/transaction-sources/restore', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const request = readRestoreRequest(await c.req.json().catch(() => null));
  if ('error' in request) return c.json({ error: request.error }, 400);
  const { status, body } = await restoreDeletedSources(c.env.DB, pid, request);
  return c.json(body, status);
});
