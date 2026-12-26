import {
  syncTypes,
  type ImportTypeHints,
  type ImportValueType,
} from '../../shared/importCategoryTypes';
import { rememberedImport, sheetKeyOf } from '../../shared/importChoices';
import type { ImportChoicesRecord } from '../../shared/importChoices';
import { resolveHeaderMapping } from '../../shared/importMapping';
import { issueMessagesForLog, skippedRowsForLog } from '../../shared/importLogDetails';
import type { Env } from './index';
import { notWaitingForConfirmLinkSql } from './auth';
import { loadProfileBankImportRules } from './bank-import-rules';
import * as db from './db';
import { ownersZone } from './local-date';
import { loadImportChoices } from './routes/import-choices';
import { executeImport, fetchGoogleSheetRows, type ExecuteImportInput } from './routes/imports';

// Daily cron: auto-sync saved Google-Sheet sources flagged schedule='daily' (Ask 3). Each source
// is fetched server-side, its saved (by-header) mapping resolved against the current header row,
// and the SHARED executeImport is run with a FRESH importId — so the execute-side dedup lands only
// genuinely new rows, never duplicates, and never disturbs previously-imported transactions. Each
// row it adds gets a source record of kind 'sheet' naming the saved source, so a row edited or
// deleted in the app since stays as it is. This is the "no hardware, no credentials" runner for
// public sheets; private sheets are out of scope.

interface SourceRow {
  id: number;
  profile_id: number;
  kind: string;
  config: string | null;
  mapping: string | null;
  category_types: string | null;
}

const parseJson = (v: string | null): any => {
  if (!v) return null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

/**
 * The types this sync gives the sheet's values: the rule Connected sources' Sync follows
 * (shared/importCategoryTypes.ts), so a row comes in the same overnight as by hand. A sheet with
 * no saved types was saved by an earlier release, as no screen wrote them before the card's Save
 * sheet and Add a sheet did: its rows keep their Type column or their amount's sign, as this sync
 * has always typed them. Typing them as Sync does would retype a signed sheet's refunds and pay,
 * which is the owner's decision (worker/test/sheet-sync-types.test.ts pins both rules).
 */
async function categoryTypesFor(
  DB: D1Database,
  profileId: number,
  saved: unknown,
  rows: string[][],
  mapping: Record<string, number>
): Promise<Record<string, ImportValueType> | undefined> {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return undefined;
  return (
    syncTypes(
      rows,
      mapping,
      saved as Record<string, ImportValueType>,
      await typeHintsFor(DB, profileId)
    ) ?? undefined
  );
}

/**
 * What Sync knows on the page: the profile's accounts and categories, and the roles its rule set
 * gives names (ImportTypeHints).
 */
async function typeHintsFor(DB: D1Database, profileId: number): Promise<ImportTypeHints> {
  const accounts = await db.all<{ name: string }>(
    DB,
    'SELECT name FROM accounts WHERE profile_id = ?',
    profileId
  );
  const categories = await db.all<{
    name: string;
    type: string | null;
    holds_loans: number | null;
  }>(DB, 'SELECT name, type, holds_loans FROM categories WHERE profile_id = ?', profileId);
  const rules = await loadProfileBankImportRules(DB, profileId);
  return { accounts: accounts.map((a) => a.name), categories, roles: rules.spec.nameRoles };
}

/**
 * What the sync imports a sheet with, or null to leave it alone. The choices the last import of the
 * sheet made win (shared/importChoices.ts): its columns, its types and the ones picked by hand, the
 * accounts' types, starting balances and dates, and the handling picked on the preview, so a row
 * comes in overnight as the person last brought the sheet in. A sheet no import has remembered
 * yet syncs with its saved mapping and types, as before them. The sync only reads the choices:
 * the next import by hand writes them.
 */
async function syncOptionsFor(
  DB: D1Database,
  src: SourceRow,
  remembered: ImportChoicesRecord | null,
  headers: string[],
  rows: string[][]
): Promise<Pick<
  ExecuteImportInput,
  | 'mapping'
  | 'categoryTypes'
  | 'pickedCategoryTypes'
  | 'accountTypes'
  | 'accountBalances'
  | 'accountBalanceDates'
  | 'handling'
> | null> {
  if (remembered) {
    const start = rememberedImport(
      remembered,
      headers,
      rows,
      await typeHintsFor(DB, src.profile_id)
    );
    if (start.mapping.date === undefined || start.mapping.amount === undefined) return null;
    return {
      mapping: start.mapping,
      categoryTypes: start.categoryTypes ?? undefined,
      pickedCategoryTypes: start.pickedCategoryTypes,
      accountTypes: start.accountTypes,
      accountBalances: start.accountBalances,
      accountBalanceDates: start.accountBalanceDates,
      handling: start.handling,
    };
  }
  const mapping = resolveHeaderMapping(parseJson(src.mapping) || {}, headers);
  // If the essential columns didn't resolve (sheet renamed/removed them), skip rather than
  // import junk — a manual "Fetch & preview" will surface the mismatch to the user.
  if (mapping.date === undefined || mapping.amount === undefined) return null;
  return {
    mapping,
    categoryTypes: await categoryTypesFor(
      DB,
      src.profile_id,
      parseJson(src.category_types),
      rows,
      mapping
    ),
  };
}

// Best-effort per source: one failing sheet must not stop the rest. Runs only on the daily trigger
// (08:00 UTC), so the hourly mail triggers (mailHour.ts) never re-sync. The sources of an account waiting for its
// confirm link are left alone: until the address is confirmed the account reaches nothing, its
// imports included, and its sheets sync again from the first run after.
export async function runScheduledSheetSyncs(cron: string, env: Env): Promise<void> {
  if (cron !== '0 8 * * *') return;
  const sources = await db.all<SourceRow>(
    env.DB,
    `SELECT s.id, s.profile_id, s.kind, s.config, s.mapping, s.category_types
       FROM import_sources s
       LEFT JOIN profiles p ON p.id = s.profile_id
       LEFT JOIN users u ON u.id = p.user_id
      WHERE s.schedule = 'daily' AND s.kind = 'google_sheet' AND ${notWaitingForConfirmLinkSql('u')}`
  );
  for (const src of sources) {
    try {
      const config = parseJson(src.config) || {};
      if (!config.url) continue;
      // A sheet marked to check (its rows deleted, or its saved sheet removed and added again)
      // waits for an import the person runs from Map columns, which clears the mark: this sync
      // would bring the rows back unchecked (F4, importChoiceChecks.ts).
      const key = sheetKeyOf(config.url);
      const remembered =
        'error' in key ? null : await loadImportChoices(env.DB, src.profile_id, key.value);
      if (remembered?.check_reason) continue;
      const fetched = await fetchGoogleSheetRows(config.url);
      if (fetched.status !== 200) continue;
      const headers = (fetched.body.headers as string[]) || [];
      const rows = (fetched.body.rows as string[][]) || [];
      if (headers.length === 0 || rows.length === 0) continue;

      const options = await syncOptionsFor(env.DB, src, remembered, headers, rows);
      if (!options) continue;

      const importId = crypto.randomUUID();
      const outcome = await executeImport(env.DB, src.profile_id, {
        rows,
        ...options,
        importId,
        source: { kind: 'sheet', ref: String(src.id) },
        // A sync has no preview: a row that surely is a payment the person added joins it, and one
        // that may be another comes in (shared/joinedLines.ts).
        joins: 'sure',
        // It sends the sheet whole, so a row changed there changes the transaction it became
        // (shared/editedRows.ts) instead of coming in a second time.
        edits: 'sure',
        // On the sheet owner's calendar, as in the app: a row with no date is dated their today,
        // and a date cell that is an instant is the day it falls on in their zone.
        timeZone: await ownersZone(env.DB, src.profile_id),
      });

      const body = outcome.body as Record<string, unknown>;
      // executeImport rejects the whole batch on a validation error rather than importing part of
      // it. Nothing landed, so don't claim the source is synced — leaving last_synced_at alone is
      // what makes the next run (or a manual preview) retry it.
      if (outcome.status !== 200) {
        console.error('[sheet-sync] source', src.id, 'rejected:', body.error ?? outcome.status);
        continue;
      }

      const now = new Date().toISOString();
      await db.update(
        env.DB,
        'import_sources',
        { last_synced_at: now, updated_at: now },
        'id = ?',
        src.id
      );

      const imported = Number(body.imported ?? 0);
      const dupes = Number(body.duplicates ?? 0);
      // Rows the sheet lost (unreadable numbers) and rows that imported but guessed something
      // (missing date → today, odd decimals → rounded to cents). Nobody watches a cron run, so
      // these counts are the only trace the user ever gets — carry them into the session details
      // the Import page renders.
      const skipped = Array.isArray(body.skipped_items) ? body.skipped_items.length : 0;
      const warned = Array.isArray(body.warnings) ? body.warnings.length : 0;
      // Record the session so it shows in the Import page's Recent imports (and is undoable).
      // Only when something actually imported — a daily re-sync of an unchanged sheet imports 0
      // (every row already exists) and must not spam Recent imports with an entry every day. A row
      // linked into a transfer already in the app adds no transaction but a source, which undo
      // removes, so it counts. So does a row changed in the sheet, whether its transaction took the
      // change or keeps what it says: this entry is the only place that says so.
      const edits = (Array.isArray(body.edits) ? body.edits : []) as Array<{
        applies: boolean;
        kept: string | null;
      }>;
      if (
        imported > 0 ||
        edits.some(({ applies, kept }) => applies || kept !== null) ||
        Number(body.linked ?? 0) > 0 ||
        Number(body.joined ?? 0) > 0
      ) {
        await db.insert(env.DB, 'import_logs', {
          profile_id: src.profile_id,
          import_id: importId,
          source: 'Google Sheet (daily sync)',
          imported,
          duplicates_skipped: dupes,
          accounts_created: Number(body.accounts_created ?? 0),
          categories_created: Number(body.categories_created ?? 0),
          details: JSON.stringify({
            mode: 'daily-sync',
            source_id: src.id,
            rows_skipped_invalid: skipped,
            // Which rows, by their row in the sheet: a sync sends every row.
            skipped_rows: skippedRowsForLog(body.skipped_items),
            // Rows linked into a transfer another row records, and pairs left to check.
            rows_linked: Number(body.linked ?? 0),
            transfers_to_check: Number(body.to_check ?? 0),
            // Rows that joined a payment the person added: no row of their own.
            rows_joined: Number(body.joined ?? 0),
            // Transactions whose rows changed in the sheet: updated, none of them new.
            rows_edited: Number(body.edited ?? 0),
            rows_without_category: Number(body.without_category ?? 0),
            issues: issueMessagesForLog(body.issues),
            rows_with_warnings: warned,
          }),
          // A sheet is no bank's statement.
          bank_formats: null,
        });
      } else if (skipped > 0) {
        // A run where every changed row was unreadable writes no session (an entry a day for a
        // permanently broken sheet is worse than none), so the Worker log is where it shows.
        console.warn('[sheet-sync] source', src.id, 'skipped', skipped, 'unreadable rows');
      }
    } catch (err) {
      console.error(
        '[sheet-sync] source',
        src.id,
        'failed:',
        err instanceof Error ? err.message : err
      );
    }
  }
}
