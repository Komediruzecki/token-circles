import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId } from '../profile';
import * as db from '../db';
import { accept, refuse } from '../http';
import {
  checkImportChoices,
  IMPORT_CHOICE_FIELDS,
  noImportChoices,
  sheetKeyOf,
  storedImportChoices,
} from '../../../shared/importChoices';
import type {
  ImportCheckReason,
  ImportChoices,
  ImportChoicesRecord,
  SheetKey,
} from '../../../shared/importChoices';

// The choices an import of a Google Sheet made, remembered per sheet tab (F4, migration 0049). The
// Import page writes them after every import of a sheet and reads them before the next one; the
// daily sync reads them too (import-sync.ts). The checks and words are shared with local-first
// (shared/importChoices.ts). Each choice is stored as JSON text and answered parsed.
export const importChoicesRoutes = new Hono<AppEnv>();

/** The choices a profile keeps for a sheet tab, as the API answers them, or null for none. */
export async function loadImportChoices(
  DB: D1Database,
  profileId: number,
  key: SheetKey
): Promise<ImportChoicesRecord | null> {
  const row = await db.first<Record<string, unknown>>(
    DB,
    'SELECT * FROM import_choices WHERE profile_id = ? AND sheet_id = ? AND tab = ?',
    profileId,
    key.sheet_id,
    key.tab
  );
  return row ? storedImportChoices(row) : null;
}

// ── GET /api/import-choices?url=<a link to the sheet> ─────────────────────────
importChoicesRoutes.get('/api/import-choices', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const key = sheetKeyOf(c.req.query('url'));
  if ('error' in key) throw refuse({ url: key.error });
  return c.json({ choices: await loadImportChoices(c.env.DB, pid, key.value) });
});

/**
 * Keeps `choices` for a sheet tab: each one given replaces the one kept; one left out stays, or
 * starts empty for a tab with none. `check` sets the mark that says to check them before the next
 * import, null clearing it, as an import does; left out, the mark stays as it is. Answers the
 * choices as kept now.
 */
export async function rememberImportChoices(
  DB: D1Database,
  profileId: number,
  key: SheetKey,
  choices: Partial<ImportChoices>,
  check?: ImportCheckReason | null
): Promise<ImportChoicesRecord> {
  const kept = await loadImportChoices(DB, profileId, key);
  const next: ImportChoices = { ...noImportChoices(), ...(kept ?? {}), ...choices };
  const checkReason = check !== undefined ? check : (kept?.check_reason ?? null);
  const values = IMPORT_CHOICE_FIELDS.map((field) => {
    const value = next[field];
    return typeof value === 'string' ? value : JSON.stringify(value);
  });
  const now = new Date().toISOString();
  const columns = IMPORT_CHOICE_FIELDS.join(', ');
  const updates = IMPORT_CHOICE_FIELDS.map((field) => `${field} = excluded.${field}`).join(', ');
  await DB.prepare(
    `INSERT INTO import_choices
       (profile_id, sheet_id, tab, ${columns}, check_reason, created_at, updated_at)
     VALUES (?, ?, ?, ${IMPORT_CHOICE_FIELDS.map(() => '?').join(', ')}, ?, ?, ?)
     ON CONFLICT (profile_id, sheet_id, tab) DO UPDATE SET ${updates},
       check_reason = excluded.check_reason, updated_at = excluded.updated_at`
  )
    .bind(profileId, key.sheet_id, key.tab, ...values, checkReason, now, now)
    .run();
  return { ...key, ...pickChoices(next), check_reason: checkReason };
}

// ── PUT /api/import-choices — what an import of the sheet chose ───────────────
// Each choice the body sends replaces the one kept; one it leaves out stays, or starts empty. An
// import sends check_reason: null, which clears the mark a delete left (importChoiceChecks.ts).
importChoicesRoutes.put('/api/import-choices', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const { key, choices, check } = accept(checkImportChoices(await c.req.json().catch(() => null)));
  return c.json({ choices: await rememberImportChoices(c.env.DB, pid, key, choices, check) });
});

/** Only the choices, without a kept row's sheet and tab. */
function pickChoices(value: ImportChoices): ImportChoices {
  const out = noImportChoices() as unknown as Record<string, unknown>;
  for (const field of IMPORT_CHOICE_FIELDS) out[field] = value[field];
  return out as unknown as ImportChoices;
}
