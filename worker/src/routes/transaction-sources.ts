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
// out of the next import. Listing them shows what stays out; restoring one deletes it, so the next
// import of its row brings the row back with a fresh source. The MCP's list_deleted_sources and
// restore_deleted_sources run the same two functions.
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
            raw_description, raw_account, raw_counterparty, state, import_id, row_number,
            updated_at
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
 * Restore deleted sources of the profile: the ids named, all or none, or every one. A source of
 * another profile, or none at all, is refused as not found; one whose transaction is still there
 * is refused too.
 */
export async function restoreDeletedSources(
  DB: D1Database,
  pid: number,
  request: RestoreRequest
): Promise<{ status: 200 | 404 | 409; body: Record<string, unknown> }> {
  if ('all' in request) {
    const res = await DB.prepare(
      "DELETE FROM transaction_sources WHERE profile_id = ? AND status = 'deleted'"
    )
      .bind(pid)
      .run();
    return { status: 200, body: { restored: res.meta.changes ?? 0 } };
  }
  const found: Array<{ id: number; status: string }> = [];
  for (const ids of groups(request.ids)) {
    found.push(
      ...(await db.all<{ id: number; status: string }>(
        DB,
        `SELECT id, status FROM transaction_sources
          WHERE profile_id = ? AND id IN (${ids.map(() => '?').join(', ')})`,
        pid,
        ...ids
      ))
    );
  }
  const refused = restoreRefusal(request.ids, found);
  if (refused) return { status: refused.status, body: { error: refused.error } };
  const results = await DB.batch(
    groups(request.ids).map((ids) =>
      DB.prepare(
        `DELETE FROM transaction_sources
          WHERE profile_id = ? AND status = 'deleted' AND id IN (${ids.map(() => '?').join(', ')})`
      ).bind(pid, ...ids)
    )
  );
  const restored = results.reduce((sum, r) => sum + (r.meta?.changes ?? 0), 0);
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
