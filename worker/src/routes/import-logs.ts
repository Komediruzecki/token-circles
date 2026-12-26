import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId, getProfileIds } from '../profile';
import * as db from '../db';
import { recomputeBalancesForAccounts } from '../recompute-balances';
import { undoLinksOfImport } from '../transfer-reviews';
import { separateJoinsOfImport } from '../joined-lines';
import { storedBankFormats } from '../../../shared/bankFormats';
import { NOT_FOUND } from '../../../shared/notFound.messages';
import { ROW_GUARD_MESSAGES } from '../../../shared/rowGuard';

// Import session log (migration 0014). The Import page POSTs one row after a successful
// /api/import/execute and lists past sessions so users can audit what an import created.
export const importLogsRoutes = new Hono<AppEnv>();

interface ImportLogRow {
  id: number;
  profile_id: number;
  import_id: string | null;
  source: string;
  imported: number;
  duplicates_skipped: number;
  accounts_created: number;
  categories_created: number;
  details: string | null;
  /** The bank formats the session read (migration 0038, shared/bankFormats.ts), or null. */
  bank_formats: string | null;
  created_at: string;
}

// ── GET /api/import-logs — latest sessions across the selected profiles ───────
importLogsRoutes.get('/api/import-logs', requireAuth, async (c) => {
  const pids = await getProfileIds(c);
  const inClause = db.inList(pids);
  const rows = await db.all<ImportLogRow>(
    c.env.DB,
    `SELECT * FROM import_logs WHERE profile_id ${inClause.sql} ORDER BY id DESC LIMIT 50`,
    inClause.param
  );
  return c.json(rows);
});

// ── POST /api/import-logs — record one import session ─────────────────────────
importLogsRoutes.post('/api/import-logs', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : 0);
  const res = await db.insert(c.env.DB, 'import_logs', {
    profile_id: pid,
    import_id: typeof b.import_id === 'string' ? b.import_id.slice(0, 64) : null,
    source: typeof b.source === 'string' ? b.source.slice(0, 200) : '',
    imported: num(b.imported),
    duplicates_skipped: num(b.duplicates_skipped),
    accounts_created: num(b.accounts_created),
    categories_created: num(b.categories_created),
    // Cap the JSON blob so a hostile payload can't bloat the table
    details: typeof b.details === 'string' ? b.details.slice(0, 8000) : null,
    // The formats the app reads, from a list or comma-separated text; any other id is dropped.
    bank_formats: storedBankFormats(b.bank_formats),
  });
  const row = await db.first<ImportLogRow>(
    c.env.DB,
    'SELECT * FROM import_logs WHERE id = ?',
    res.meta.last_row_id
  );
  return c.json(row, 201);
});

/**
 * Undo one import batch: its source records, then its transactions, in one batch. The sources go
 * as well, deleted rows' records included, unlike a delete of one row or a selection (which keeps a
 * minimal record, so the row stays out of the next import): an undo is a purge, as Delete all
 * transactions is, and importing the file again brings the rows back. Before
 * that, every link the batch took part in comes apart and the review items and decisions naming
 * its sources go (transfer-reviews.ts undoLinksOfImport), so a row of another import stays as it
 * was before linking. `deleted` counts the transactions deleted; `changed` says whether any
 * balance may have moved. `changedElsewhere`: another device changed a linked row while the links
 * came apart, and nothing was deleted (the route answers 409). The MCP's undo_import runs the same.
 */
export async function importBatchDeletes(
  DB: D1Database,
  profileId: number,
  importId: string
): Promise<{ deleted: number; changed: boolean; changedElsewhere: boolean }> {
  // A line of another import joined to one of this import's rows gets its own row first
  // (shared/joinedLines.ts), as a row linked into one of them does just below.
  const separated = await separateJoinsOfImport(DB, profileId, importId);
  if (separated.changedElsewhere) {
    return { deleted: 0, changed: separated.accounts.length > 0, changedElsewhere: true };
  }
  const unlinked = await undoLinksOfImport(DB, profileId, importId);
  if (unlinked.changedElsewhere) {
    return {
      deleted: 0,
      changed: unlinked.accounts.length + separated.accounts.length > 0,
      changedElsewhere: true,
    };
  }
  const [, res] = await DB.batch([
    DB.prepare('DELETE FROM transaction_sources WHERE profile_id = ? AND import_id = ?').bind(
      profileId,
      importId
    ),
    DB.prepare('DELETE FROM transactions WHERE profile_id = ? AND import_id = ?').bind(
      profileId,
      importId
    ),
  ]);
  const deleted = res?.meta?.changes ?? 0;
  return {
    deleted,
    changed: deleted > 0 || unlinked.accounts.length > 0 || separated.accounts.length > 0,
    changedElsewhere: false,
  };
}

// ── DELETE /api/import-logs/:id — undo an import: delete its transactions + the log ──
// Only imports whose transactions carry an import_id can be undone (older imports predate
// batch stamping) — those delete 0 rows and just clear the log entry.
importLogsRoutes.delete('/api/import-logs/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const logId = Number(c.req.param('id'));
  if (!Number.isFinite(logId)) return c.json({ error: 'Invalid id' }, 400);
  const log = await db.first<ImportLogRow>(
    c.env.DB,
    'SELECT * FROM import_logs WHERE id = ? AND profile_id = ?',
    logId,
    pid
  );
  if (!log) return c.json({ error: NOT_FOUND.import }, 404);

  let deleted = 0;
  if (log.import_id) {
    const undone = await importBatchDeletes(c.env.DB, pid, log.import_id);
    deleted = undone.deleted;
    if (undone.changed) {
      const accts = await db.all<{ id: number }>(
        c.env.DB,
        'SELECT id FROM accounts WHERE profile_id = ?',
        pid
      );
      await recomputeBalancesForAccounts(
        c.env.DB,
        accts.map((r) => r.id)
      );
    }
    // The log stays, so the undo can run again once the person has reloaded.
    if (undone.changedElsewhere) return c.json({ error: ROW_GUARD_MESSAGES.changed }, 409);
  }
  await db.run(c.env.DB, 'DELETE FROM import_logs WHERE id = ? AND profile_id = ?', logId, pid);
  return c.json({ deleted, import_id: log.import_id ?? null });
});
