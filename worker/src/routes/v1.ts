import { Hono } from 'hono';
import type { Context } from 'hono';
import { autoDetectMapping, sourceColumnsOf } from '../../../shared/importMapping';
import { detectBank, getAdapter, processFiles, toDetectInput } from '../../../shared/bankImport';
import type { BankId } from '../../../shared/bankImport';
import { storedBankFormats } from '../../../shared/bankFormats';
import { issueMessagesForLog, skippedRowsForLog } from '../../../shared/importLogDetails';
import type { AppEnv } from '../index';
import { EMAIL_UNCONFIRMED, emailUnconfirmed } from '../auth';
import { HttpError } from '../http';
import { verifyCapability } from '../signed-url';
import type { Capability } from '../signed-url';
import { assessImport } from '../import-gate';
import { parseAttachment } from '../import-email';
import { fallBackToStoredZone, localToday, requestTimeZone } from '../local-date';
import { executeImport, IMPORT_MAX_BYTES } from './imports';
import { loadProfileBankImportRules } from '../bank-import-rules';
import { enforce } from '../ratelimit';
import * as db from '../db';

// The ingest surface. Authenticated by a short-lived signed capability rather than the bearer
// token itself, so the model that runs the curl never holds a long-lived credential -- and,
// more importantly, the file bytes never travel through an MCP tool argument.
export const v1Routes = new Hono<AppEnv>();

/**
 * Whether a capability still holds, read in one query when it is used, since it was signed up to
 * 15 minutes before:
 * - its profile still belongs to the user it was minted for: a profile can be deleted or
 *   reassigned inside the window (403);
 * - the API token it was minted from is live: revoking the token ends the links it handed out,
 *   and `expired` is said, as for a link past its time (401);
 * - the account is not waiting for its confirm link, which requireToken answers for the token
 *   itself (403 EMAIL_UNCONFIRMED).
 * Null when it holds, and then a request that sent no X-Time-Zone reads the account's stored zone;
 * otherwise the answer.
 */
async function capabilityRefused(
  c: Context<AppEnv>,
  cap: Capability,
  expired: string
): Promise<Response | null> {
  const account = await db.first<{
    auth_provider: string;
    email_verified: number;
    live: number;
    time_zone: string | null;
  }>(
    c.env.DB,
    `SELECT u.auth_provider, u.email_verified, u.time_zone,
            EXISTS (SELECT 1 FROM api_tokens t
                     WHERE t.id = ? AND t.user_id = u.id AND t.revoked_at IS NULL) AS live
       FROM profiles p JOIN users u ON u.id = p.user_id
      WHERE p.id = ? AND p.user_id = ?`,
    cap.tokenId,
    cap.profileId,
    cap.userId
  );
  if (!account) throw new HttpError(403, 'That profile does not belong to this user.');
  if (!account.live) return c.json({ error: expired }, 401);
  if (emailUnconfirmed(account)) return c.json(EMAIL_UNCONFIRMED, 403);
  // An upload that sends no X-Time-Zone (a curl usually does not) is on the calendar of the zone
  // the person's app last sent.
  fallBackToStoredZone(c, account.time_zone);
  return null;
}

v1Routes.post('/api/v1/import', async (c) => {
  const secret = c.env.JWT_SECRET;
  if (!secret) throw new HttpError(503, 'Server is not configured for signed uploads.');

  const cap = await verifyCapability(c.req.query('sig') ?? '', 'import', secret);
  if (!cap) return c.json({ error: 'Invalid or expired upload link.' }, 401);
  const refused = await capabilityRefused(c, cap, 'Invalid or expired upload link.');
  if (refused) return refused;

  // Its own bucket: sharing `import:` with the three cookie-authed UI import routes let an
  // agent's batch upload spend the quota a person needs to import a file by hand.
  const limited = await enforce(c, `apiimport:${cap.userId}`, 30, 300);
  if (limited) return limited;

  const form = await c.req.parseBody();
  const file = form['file'];
  if (!(file instanceof File)) throw new HttpError(400, 'No file uploaded (field name: file).');
  if (file.size > IMPORT_MAX_BYTES) {
    throw new HttpError(
      413,
      `File too large (max ${Math.round(IMPORT_MAX_BYTES / 1024 / 1024)}MB)`
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());

  // Bank adapters first, generic CSV only as a fallback. The generic path guesses a column
  // mapping from row 1's headers, which assumes a file that is already app-shaped: header on
  // the first line, one signed amount column, UTF-8, comma-separated. Real exports usually
  // aren't -- an ERSTE statement is CP1250, semicolon-delimited, carries a bank preamble line
  // above its header, and splits debit and credit into `Isplate`/`Uplate`. The adapters encode
  // exactly those per-bank quirks, so trying them first is what makes the API accept the same
  // files the Bank imports tab accepts. See shared/bankImport/registry.ts for the adapter list.
  const parsed =
    (await parseViaBank(c, file.name, bytes, cap.profileId)) ?? parseViaGenericCsv(file, bytes);

  // A file may also carry State and External ID columns: a pending row that books later stays one
  // transaction, and an id matches only rows uploaded with this API token (shared/importPlan.ts).
  const mapping = { ...autoDetectMapping(parsed.headers), ...sourceColumnsOf(parsed.headers) };
  const table = { headers: parsed.headers, rows: parsed.rows };
  const gate = assessImport(table.rows, mapping);
  if (!gate.ok) {
    return c.json(
      {
        error: gate.reason,
        mapping,
        headers: table.headers,
        parsedBy: parsed.parsedBy,
        bank: parsed.bank ?? null,
        warnings: parsed.warnings,
        dateParseRate: gate.dateParseRate,
        amountParseRate: gate.amountParseRate,
        sample: gate.failing,
      },
      422
    );
  }

  const mode = c.req.query('mode') === 'preview' ? 'preview' : 'commit';
  // Fresh by default. Either way the duplicate check adds only rows not already in the app: a
  // retry under a stable importId finds the rows its first attempt landed through their source
  // records and leaves them, and their categorization, as they are. The id names the batch an
  // undo removes.
  const importId = c.req.query('importId') ?? crypto.randomUUID();
  const autoCreateCategories = c.req.query('autoCreateCategories') === 'true';

  // executeImport creates an account only for a name the caller marks as one -- in the app, from
  // the tick-boxes in the import preview. An API caller has no preview to tick, so marking
  // nothing meant every row landed with account_id NULL: 94 transactions belonging to no
  // account, reported as a clean import. Mark the account the rows were actually booked
  // against, which on the bank path is the one ?account= named (or the adapter label we warned
  // about falling back to).
  const accountNames = new Set<string>();
  if (parsed.targetAccount) accountNames.add(parsed.targetAccount);
  // The generic path's means-of-payment values are whatever the file says, so minting accounts
  // from them stays opt-in -- the same reasoning that gates category creation.
  if (c.req.query('autoCreateAccounts') === 'true' && mapping.means_of_payment !== undefined) {
    for (const row of table.rows) {
      const name = String(row[mapping.means_of_payment] ?? '').trim();
      if (name) accountNames.add(name);
    }
  }
  // A file that names its accounts (a YNAB register) says which values are accounts: every
  // Account it lists, and the other end of every transfer, which a one-account selection may
  // name without listing. The import preview in the app marks the same ones.
  if (parsed.accounts) {
    for (const name of parsed.accounts) accountNames.add(name);
    const typeIdx = mapping.type;
    if (typeIdx !== undefined) {
      for (const row of table.rows) {
        if (String(row[typeIdx] ?? '').toLowerCase() !== 'transfer') continue;
        // Both ends: an incoming half has the other account as its source.
        for (const idx of [mapping.category, mapping.means_of_payment]) {
          const name = idx === undefined ? '' : String(row[idx] ?? '').trim();
          if (name) accountNames.add(name);
        }
      }
    }
  }
  const categoryTypes = Object.fromEntries([...accountNames].map((n) => [n, 'account']));
  // Its starting balances become the starting balances of the accounts this import creates, or
  // of an existing account nobody has used yet (executeImport decides, and says when it doesn't).
  const opening = Object.entries(parsed.startingBalances ?? {});
  const accountBalances = Object.fromEntries(opening.map(([n, b]) => [n, b.amount.toFixed(2)]));
  const accountBalanceDates = Object.fromEntries(opening.map(([n, b]) => [n, b.date]));

  const outcome = await executeImport(c.env.DB, cap.profileId, {
    rows: table.rows,
    ...(parsed.sourceRows
      ? { sourceRows: parsed.sourceRows, occurrences: parsed.occurrences }
      : {}),
    mapping,
    importId,
    // The API token the upload link came from is the connection: an External ID matches only rows
    // it uploaded. A file a bank's adapter read is one account's statement.
    source: {
      kind: 'v1',
      ref: `token:${cap.tokenId}`,
      statement: parsed.parsedBy.startsWith('bank:'),
    },
    // Which account's statement each row is a line of: the account the file was read for, none
    // for a file that names each row's account (processFiles).
    ...(parsed.statementAccounts ? { statementAccounts: parsed.statementAccounts } : {}),
    // Which bank read each row's statement: its sub-account wording applies to the row.
    ...(parsed.statementBanks ? { statementBanks: parsed.statementBanks } : {}),
    // What the keyword rules made of each row's category: a guess the import weighs, not the file's
    // own word.
    ...(parsed.categoryGuesses ? { categoryGuesses: parsed.categoryGuesses } : {}),
    dryRun: mode === 'preview',
    // joins=sure: a line that surely is a payment already in the app joins it (shared/joinedLines.ts).
    ...(c.req.query('joins') === 'sure' ? { joins: 'sure' } : {}),
    ...(accountNames.size ? { categoryTypes } : {}),
    ...(opening.length ? { accountBalances, accountBalanceDates } : {}),
    // An empty approved list is not "no opinion" -- it is the gate that imports rows
    // uncategorized instead of minting a taxonomy out of a bank's memo column.
    ...(autoCreateCategories ? {} : { approvedCategories: [] }),
    // The uploader's calendar: X-Time-Zone, else the zone their app last sent, else UTC's.
    today: localToday(c),
    timeZone: requestTimeZone(c),
  });
  if (outcome.status >= 400) return c.json(outcome.body, outcome.status as 400);

  const body = outcome.body as Record<string, unknown>;
  const imported = Number(body.imported ?? 0);
  const duplicates = Number(body.duplicates ?? 0);

  // Logged even when nothing landed: "the routine ran and found nothing new" and "the routine
  // never ran" are different answers, and only the log can tell them apart.
  if (mode === 'commit') {
    await db.insert(c.env.DB, 'import_logs', {
      profile_id: cap.profileId,
      import_id: importId,
      source: `API import (${file.name.slice(0, 120)})`,
      imported,
      duplicates_skipped: duplicates,
      accounts_created: Number(body.accounts_created ?? 0),
      categories_created: Number(body.categories_created ?? 0),
      details: JSON.stringify({
        mode: 'api-v1',
        tokenId: cap.tokenId,
        parsedBy: parsed.parsedBy,
        ...(parsed.bank ? { bank: parsed.bank.id } : {}),
        rows_skipped_invalid: Array.isArray(body.skipped_items) ? body.skipped_items.length : 0,
        skipped_rows: skippedRowsForLog(body.skipped_items),
        issues: issueMessagesForLog(body.issues),
      }),
      // The adapter that read the file, or none for the generic CSV path.
      bank_formats: storedBankFormats(parsed.bank ? [parsed.bank.id] : []),
    });
  }

  return c.json({
    importId,
    mode,
    imported,
    duplicates,
    // Rows that booked a pending transaction already in the app, and transactions a reverted row
    // names: listed for the person to remove, never deleted.
    booked: Number(body.booked ?? 0),
    revertedTransactions: Array.isArray(body.reverted_transactions)
      ? body.reverted_transactions
      : [],
    accountsCreated: Number(body.accounts_created ?? 0),
    categoriesCreated: Number(body.categories_created ?? 0),
    peopleCreated: Number(body.people_created ?? 0),
    unnamedLoanRows: Number(body.unnamed_loan_rows ?? 0),
    // executeImport calls these "skipped": rows it could not turn into a transaction.
    skipped: Number(body.skipped ?? 0),
    skippedItems: Array.isArray(body.skipped_items) ? body.skipped_items : [],
    // What the import read differently from the file's Type column, moves it found recorded twice
    // (once from each account), and notes (shared/importPlan.ts ImportIssue).
    issues: Array.isArray(body.issues) ? body.issues : [],
    // Rows not inserted because another row records the same move: each one's source joined that
    // row's transfer (shared/transferLinks.ts). Pairs the import was not sure of wait in the
    // transfers to check, both rows imported.
    mirrorsLeftOut: Array.isArray(body.linked_indices) ? body.linked_indices : [],
    linked: Number(body.linked ?? 0),
    toCheck: Number(body.to_check ?? 0),
    newAccounts: Array.isArray(body.new_accounts) ? body.new_accounts : [],
    newCategories: Array.isArray(body.new_categories) ? body.new_categories : [],
    // The rows that came with no category of their own and got none, and for a preview what each
    // such row is filed under or could be, with the reasons (shared/filing/planFiling.ts).
    withoutCategory: Number(body.without_category ?? 0),
    ...(body.filing ? { filing: body.filing } : {}),
    mapping,
    headers: table.headers,
    dateParseRate: gate.dateParseRate,
    amountParseRate: gate.amountParseRate,
    warnings: [...(Array.isArray(body.warnings) ? body.warnings : []), ...parsed.warnings],
    sample: gate.failing,
    parsedBy: parsed.parsedBy,
    bank: parsed.bank ?? null,
    targetAccount: parsed.targetAccount ?? null,
    // Source rows the adapter saw twice in this one file (overlapping export ranges). Reported,
    // not dropped: executeImport stays the single authority on what actually gets inserted.
    withinBatchDuplicates: parsed.withinBatchDuplicates,
  });
});

/** A file turned into an app-shaped table, plus how that was achieved. */
interface ParsedUpload {
  headers: string[];
  rows: string[][];
  /** 'bank:<id>' when an adapter handled it, 'generic-csv' for the header-guessing path. */
  parsedBy: string;
  bank?: { id: BankId; label: string; confidence: number };
  targetAccount?: string;
  /** Accounts the file itself names, one per row (a YNAB register). Each is an account. */
  accounts?: string[];
  /** Opening balances the file records as rows (YNAB's "Starting Balance"), by account. */
  startingBalances?: Record<string, { amount: number; date: string }>;
  withinBatchDuplicates: number;
  warnings: string[];
  /**
   * On the bank path, the statement line each row was read from and its occurrence among the
   * file's identical lines (processFiles): the row's source record keeps and fingerprints the
   * bank's own line, not the canonical row made of it.
   */
  sourceRows?: string[][];
  occurrences?: (number | null)[];
  /** A bank file's rows: the account each row's statement is of ('' for none). */
  statementAccounts?: string[];
  /** A bank file's rows: the bank whose adapter read each row's statement. */
  statementBanks?: string[];
  /** A bank file's rows: what the keyword rules made of each row's category. */
  categoryGuesses?: (string | null)[];
}

/**
 * Run the file through the matching bank adapter, or return null to fall back.
 *
 * Null means "the adapters can't do this one" -- either none recognized the file, or the one
 * that did failed to produce rows. Both fall through to the generic CSV path rather than
 * failing the request, so a plain app-shaped CSV still imports and a bank export that an
 * adapter half-recognizes isn't worse off than before this path existed.
 */
async function parseViaBank(
  c: Context<AppEnv>,
  filename: string,
  bytes: Uint8Array,
  profileId: number
): Promise<ParsedUpload | null> {
  const forced = c.req.query('bank') as BankId | undefined;
  const adapter = forced ? getAdapter(forced) : undefined;
  if (forced && !adapter) throw new HttpError(400, `Unknown bank '${forced}'.`);

  const detected = adapter ? null : detectBank(toDetectInput(filename, bytes));
  if (!adapter && !detected) return null;

  const bankId = adapter?.id ?? detected!.adapter.id;
  const label = adapter?.label ?? detected!.adapter.label;
  const confidence = adapter ? 1 : detected!.confidence;

  // Transfer counterpart resolution needs the profile's account names: an adapter can only
  // name the other end of an internal transfer if it can recognize it as an account.
  const accounts = await db.all<{ name: string }>(
    c.env.DB,
    'SELECT name FROM accounts WHERE profile_id = ?',
    profileId
  );
  const knownAccounts = accounts.map((a) => a.name);
  // A built-in rule gives a name it gave before where the profile has a category under it
  // (shared/bankImport/categoryRules.ts), so the rules run against this profile's categories. Their
  // types keep an expense out of a category only income goes under (shared/bankImport/classify.ts).
  const categories = await db.all<{ name: string; type: string | null }>(
    c.env.DB,
    'SELECT name, type FROM categories WHERE profile_id = ?',
    profileId
  );
  const categoryNames = categories.map((cat) => cat.name);

  // Load the profile's account-synced bank-import rules (defaulting cleanly to the built-in seed
  // when none are saved yet) so API/MCP uploads match the browser's categorization + transfer logic.
  const savedRules = await loadProfileBankImportRules(c.env.DB, profileId);
  const transferRules = {
    ...savedRules.effective.transferRules,
    ownAccounts: [
      ...new Set([...savedRules.effective.transferRules.ownAccounts, ...knownAccounts]),
    ],
  };

  // Without a target account the adapter falls back to its own label, which imports the rows
  // against an account named e.g. "Erste" instead of the caller's real one. Let the caller say.
  const targetAccount = c.req.query('account') ?? undefined;

  const result = await processFiles([{ filename, bytes, bankId, targetAccount }], {
    knownAccounts,
    categoryNames,
    categories,
    categoryRules: savedRules.effective.categoryRules,
    transferRules,
    xlsx: () => import('xlsx'),
  });

  const failed = result.perFile.find((f) => f.error);
  if (failed || result.rows.length === 0) return null;

  // A file that names each row's account books nothing against a target account, so the
  // adapter-label fallback must not become an empty account of its own.
  const meta = result.perFile[0]?.meta ?? {};
  const namesItsAccounts = (meta.accounts?.length ?? 0) > 0;

  return {
    headers: result.headers,
    rows: result.rows,
    parsedBy: `bank:${bankId}`,
    bank: { id: bankId, label, confidence },
    targetAccount: namesItsAccounts ? targetAccount : result.perFile[0]?.targetAccount,
    ...(namesItsAccounts ? { accounts: meta.accounts } : {}),
    ...(meta.startingBalances ? { startingBalances: meta.startingBalances } : {}),
    withinBatchDuplicates: result.duplicateIndices.length,
    warnings: result.warnings,
    sourceRows: result.sourceRows,
    occurrences: result.occurrences,
    statementAccounts: result.statementAccounts,
    statementBanks: result.statementBanks,
    categoryGuesses: result.categoryGuesses,
  };
}

/** The original path: read the file as a table and guess the mapping from its header row. */
function parseViaGenericCsv(file: File, bytes: Uint8Array): ParsedUpload {
  const table = parseAttachment(file.name, file.type, bytes);
  if (!table || table.headers.length === 0) {
    throw new HttpError(422, 'Could not read the file as CSV or XLSX.');
  }
  return {
    headers: table.headers,
    rows: table.rows,
    parsedBy: 'generic-csv',
    withinBatchDuplicates: 0,
    warnings: [],
  };
}

import { exportBackup } from '../backup';

// The download half of the byte-transport rule: export_snapshot hands the agent this URL
// instead of returning a whole account inline through a tool result.
v1Routes.get('/api/v1/snapshot', async (c) => {
  const secret = c.env.JWT_SECRET;
  if (!secret) throw new HttpError(503, 'Server is not configured for signed downloads.');

  const cap = await verifyCapability(c.req.query('sig') ?? '', 'snapshot', secret);
  if (!cap) return c.json({ error: 'Invalid or expired download link.' }, 401);
  const refused = await capabilityRefused(c, cap, 'Invalid or expired download link.');
  if (refused) return refused;

  const limited = await enforce(c, `snapshot:${cap.userId}`, 10, 300);
  if (limited) return limited;

  const data = await exportBackup(c.env, cap.userId, [cap.profileId]);

  // exportBackup base64-embeds every receipt file, which is correct for a backup and wrong
  // here: an agent pulling the ledger to analyse spending gets scans that dwarf the data and
  // answer none of its questions. Default to the numbers; make the bytes opt-in.
  const includeReceiptFiles = c.req.query('includeReceiptFiles') === 'true';
  const body = includeReceiptFiles
    ? { ...data, receiptFilesOmitted: false }
    : { ...data, receiptFiles: [], receiptFilesOmitted: true };

  c.header('Content-Disposition', 'attachment; filename="tokencircles-snapshot.json"');
  return c.json(body);
});
