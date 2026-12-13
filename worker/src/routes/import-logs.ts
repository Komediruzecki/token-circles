import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId, getProfileIds } from '../profile';
import * as db from '../db';
import { recomputeBalancesForAccounts } from '../recompute-balances';
import { storedBankFormats } from '../../../shared/bankFormats';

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
  const inClause = pids.map(() => '?').join(',');
  const rows = await db.all<ImportLogRow>(
    c.env.DB,
    `SELECT * FROM import_logs WHERE profile_id IN (${inClause}) ORDER BY id DESC LIMIT 50`,
    ...pids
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
 * as well, unlike any other delete (which keeps a deleted row's sources, so the row stays out of
 * the next import): an undo is a purge, and importing the file again brings the rows back. The
 * second result is the transactions' delete. The MCP's undo_import runs the same.
 */
export function importBatchDeletes(
  DB: D1Database,
  profileId: number,
  importId: string
): Promise<D1Result[]> {
  return DB.batch([
    DB.prepare('DELETE FROM transaction_sources WHERE profile_id = ? AND import_id = ?').bind(
      profileId,
      importId
    ),
    DB.prepare('DELETE FROM transactions WHERE profile_id = ? AND import_id = ?').bind(
      profileId,
      importId
    ),
  ]);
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
  if (!log) return c.json({ error: 'Import not found' }, 404);

  let deleted = 0;
  if (log.import_id) {
    const [, res] = await importBatchDeletes(c.env.DB, pid, log.import_id);
    deleted = res?.meta?.changes ?? 0;
    if (deleted > 0) {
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
  }
  await db.run(c.env.DB, 'DELETE FROM import_logs WHERE id = ? AND profile_id = ?', logId, pid);
  return c.json({ deleted, import_id: log.import_id ?? null });
});
