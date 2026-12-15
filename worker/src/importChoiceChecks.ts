// The mark that says to check a remembered sheet's choices before its next import (F4,
// shared/importChoices.ts `check_reason`, migration 0049). Delete all transactions and Clear Profile
// Data mark every sheet the profile remembers; removing a saved sheet marks that sheet's tab only.
// An import of the sheet clears it (routes/import-choices.ts), and the daily sync leaves a marked
// sheet alone until then (import-sync.ts). Local-first keeps the same marks (frontend idb.ts).
import * as db from './db';
import { importCheckReasonOf, sheetKeyOf } from '../../shared/importChoices';
import type { ImportCheckReason, SheetKey } from '../../shared/importChoices';

/**
 * Marks the profiles' remembered sheets with `reason`, or only `key`'s tab. A profile that
 * remembers no sheet has nothing to mark. `profileIds` must name at least one profile.
 */
export function checkChoicesStatement(
  DB: D1Database,
  profileIds: readonly number[],
  reason: ImportCheckReason,
  key?: SheetKey
): D1PreparedStatement {
  const ph = profileIds.map(() => '?').join(',');
  const now = new Date().toISOString();
  return key
    ? DB.prepare(
        `UPDATE import_choices SET check_reason = ?, updated_at = ?
          WHERE profile_id IN (${ph}) AND sheet_id = ? AND tab = ?`
      ).bind(reason, now, ...profileIds, key.sheet_id, key.tab)
    : DB.prepare(
        `UPDATE import_choices SET check_reason = ?, updated_at = ? WHERE profile_id IN (${ph})`
      ).bind(reason, now, ...profileIds);
}

/** Where a mark is found: a profile's sheet tab. */
function checkKey(profileId: number, key: SheetKey): string {
  return `${profileId}\u0001${key.sheet_id}\u0001${key.tab}`;
}

/** The marks the profiles' remembered sheets carry, by profile and tab. */
export async function choiceChecks(
  DB: D1Database,
  profileIds: readonly number[]
): Promise<Map<string, ImportCheckReason>> {
  const out = new Map<string, ImportCheckReason>();
  if (profileIds.length === 0) return out;
  const rows = await db.all<{
    profile_id: number;
    sheet_id: string;
    tab: string;
    check_reason: unknown;
  }>(
    DB,
    `SELECT profile_id, sheet_id, tab, check_reason FROM import_choices
      WHERE profile_id IN (${profileIds.map(() => '?').join(',')}) AND check_reason IS NOT NULL`,
    ...profileIds
  );
  for (const row of rows) {
    const reason = importCheckReasonOf(row.check_reason);
    const key = { sheet_id: String(row.sheet_id), tab: String(row.tab) };
    if (reason) out.set(checkKey(Number(row.profile_id), key), reason);
  }
  return out;
}

/**
 * A saved sheet as the API answers it, with the mark its sheet's choices carry, or null: the
 * Import page says at the sheet's row that its next import opens Map columns first.
 */
export function withCheck<T extends { profile_id: number; config: unknown }>(
  source: T,
  checks: Map<string, ImportCheckReason>
): T & { check_reason: ImportCheckReason | null } {
  const key = sheetKeyOf((source.config as { url?: unknown } | null)?.url);
  const reason = 'error' in key ? undefined : checks.get(checkKey(source.profile_id, key.value));
  return { ...source, check_reason: reason ?? null };
}
