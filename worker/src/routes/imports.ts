import { Hono } from 'hono';
import * as XLSX from 'xlsx';
import { calendarDateIn, isTimeZone } from '../../../shared/calendarDate';
import { parseImportCsv } from '../../../shared/importCsv';
import { kindForName } from '../../../shared/guidance/kinds';
import { planImport, readImportHandling } from '../../../shared/importPlan';
import { importOptionsWithRules } from '../../../shared/bankImport/rulesSpec';
import { DEFAULT_SOURCE_CONNECTION, importPageSourceOf } from '../../../shared/transactionSources';
import { loadProfileBankImportRules } from '../bank-import-rules';
import { recordStopsSoftly, rememberedRows } from '../remembered';
import { teachAfterImport } from '../teach';
import { teachBody } from '../../../shared/rememberedSchema';
import { chosenRow } from '../../../shared/filing/remembered';
import { keptLegOf, writeReviewDetail } from '../../../shared/transferReviews';
import { filledMark, joinOutcome, joinRecordFields } from '../../../shared/joinedLines';
import { changedColumns, editOutcome } from '../../../shared/editedRows';
import { transferPairKey, waitingPairKey } from '../../../shared/transferLinks';
import type {
  AccountRef,
  CategoryRef,
  ExistingImportSource,
  ExistingTransferReview,
  ImportHandling,
  ImportRowFields,
  LinkRowRef,
  PersonRef,
  PlannedPairDetail,
  PlannedFiled,
  PlannedLink,
  PlannedRow,
} from '../../../shared/importPlan';
import { IMPORT_PLAN } from '../../../shared/importPlan.messages';
import type { SourceConnection } from '../../../shared/transactionSources';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId } from '../profile';
import { accept, HttpError } from '../http';
import { refusalOf, summarizeFields } from '../../../shared/refusal';
import { readSheetUrl } from '../../../shared/importSourceSchema';
import { IMPORT_SOURCE_MESSAGES } from '../../../shared/importSourceSchema.messages';
import {
  IMPORT_UPLOAD_MAX_BYTES,
  readUploadedSheet,
  uploadRefusal,
} from '../../../shared/importUpload';
import { IMPORT_UPLOAD_MESSAGES } from '../../../shared/importUpload.messages';
import { parseImportNumber } from '../import-number';
import { importedAccountTypeError } from '../../../shared/accountSchema';
import {
  existingAccountStart,
  startingBalanceKeptNote,
  startingBalancesGiven,
} from '../../../shared/importRowChecks';
import type { ImportNote, ImportRowWarning } from '../../../shared/importRowChecks';
import { enforce } from '../ratelimit';
import * as db from '../db';
import { resolveProfileBaseCurrency } from '../base-currency';
import { recomputeBalancesForAccounts } from '../recompute-balances';
import { waitingLedger } from '../waiting-ledger';
import {
  changesToAskAbout,
  checkChangeRefusal,
  defaultDriftCheck,
  planCheckMove,
} from '../../../shared/balanceAnchors';
import type { AnchorMove } from '../../../shared/balanceAnchors';
import {
  checkedPeriodItemFields,
  checkedPeriodList,
  NOT_WAITING,
  planEffects,
  previewWaitingList,
  readingOf,
} from '../../../shared/checkedPeriod';
import type { StoredLinkRestore, TransferReviewRow } from '../../../shared/transferReviews';
import { filedColumns } from '../../../shared/filedBy';
import type { FiledBy } from '../../../shared/filedBy';
import { checksForAccounts } from '../anchors';
import { CLEAR_FILED } from '../filed-by';
import { GUARD_READ_COLUMNS, landed, rowsStillAsRead } from '../row-guard';
import type { Guard } from '../recompute-balances';
import { ROW_GUARD_MESSAGES, rowAsRead } from '../../../shared/rowGuard';
import { localToday, requestTimeZone } from '../local-date';

// Parse CSV text into headers + data rows. The implementation moved to shared/ so this and the
// frontend's copy stop drifting; re-exported under the old name so existing call sites and tests
// keep working.
export function parseCsv(text: string): { headers: string[]; rows: string[][] } {
  return parseImportCsv(text);
}

// Port of backend/routes/importRoutes.js.
//
// What's ported (pure DB / pure-JS text work — Workers-safe):
//   - POST /api/import/execute    — insert transactions (+ create accounts/categories
//                                   on the fly) from an already-parsed JSON `rows` array.
//   - POST /api/import/googlesheet — fetch a Google Sheet shared by its link as its CSV export
//                                   and parse it in pure JS (preview only; the actual insert is
//                                   /execute). A "Publish to web" link is refused at the link.
//
// What's left 501 (needs a Workers-compatible spreadsheet parser + R2/upload handling):
//   - POST /api/import/upload      — multipart xlsx/csv FILE upload + SheetJS parse.
//   - POST /api/import/file-sheet  — re-read a previously uploaded workbook by fileId.
//   - the XLSX fallback branch of /googlesheet (when CSV export isn't available) also
//     depends on the spreadsheet parser, so it surfaces a 501-style error there.
export const importRoutes = new Hono<AppEnv>();

// ── getCategoryIcon — ported from backend/utils.js ─────────────────────────────
// Maps a category name to an icon key when /execute auto-creates a category. Groceries and
// meals get the icons the app's own name matching draws for them (CategoryIcon.tsx): a stored
// icon counts as chosen, so a mug stored here would outlast what local-first shows.
export function getCategoryIcon(name: string): string {
  const lower = name.toLowerCase();
  const patterns: Array<[RegExp, string]> = [
    [/car|auto|vehicle|transport|gas|fuel|parking|uber|lyft|toll/i, 'car'],
    [/grocer/i, 'shopping-cart'],
    [/eating\s*out|dining|restaurant|\beat\b|\beating\b|meal|lunch|dinner|breakfast/i, 'utensils'],
    [/food|cafe|coffee/i, 'coffee'],
    [/hous|rent|mortgage|home|lease|property|real\s*estate/i, 'home'],
    [/utilit|electric|water|gas\s*bill|sewer|trash|garbage|recycling|power|energy/i, 'zap'],
    [
      /entertain|fun|game|movie|cinema|theatre|theater|concert|music|stream|netflix|spotify|hulu|disney|hbo/i,
      'film',
    ],
    [/shop|retail|cloth|apparel|mall|amazon|walmart|target|costco/i, 'shopping-cart'],
    [
      /health|medical|doctor|dentist|pharma|hospital|clinic|therapy|vet|vision|eye|glasses/i,
      'heart',
    ],
    [/edu|school|college|university|tuition|book|course|class|learn|study|student/i, 'book'],
    [/travel|flight|airfare|airline|hotel|airbnb|vacation|trip|holiday/i, 'plane'],
    [/insur/i, 'shield'],
    [/sav|invest|retire|ira|401|stock|broker|dividend|interest/i, 'trending-up'],
    [/phone|mobile|cell|internet|wifi|broadband|telecom|data\s*plan/i, 'smartphone'],
    [/gift|donat|charit|present/i, 'gift'],
    [/pet|dog|cat|animal/i, 'smile'],
    [/fit|gym|sport|exercise|workout|yoga|bike|cycling|run/i, 'bar-chart-2'],
    [/subscri|member|recur/i, 'arrow-right'],
    [/child|kid|baby|daycare|nanny|babysit|school\s*supp/i, 'baby'],
    [/beaut|spa|salon|hair|nail|cosmet|skin|makeup|barber/i, 'sun'],
    [/business|work|office|supplies|desk/i, 'briefcase'],
    [/tax|irs|government/i, 'folder'],
    [/credit|debt|loan|card|payment/i, 'creditcard'],
    [/income|salary|wage|paycheck|payroll|earn|revenue|reimbursement/i, 'dollar-sign'],
    [/misc|other|general|uncategor|unknown|various|catch.?all/i, 'more-horizontal'],
    [/bill/i, 'file-text'],
  ];
  for (const [pattern, icon] of patterns) {
    if (pattern.test(lower)) return icon;
  }
  return 'tag';
}

// Cap the uploaded file size BEFORE parsing (S8). /import/upload parses xlsx/csv entirely in
// memory, so an unbounded body is a memory-exhaustion vector; 10 MB comfortably covers real
// bank exports. Mirrors the RECEIPT_MAX_BYTES guard in routes/receipts.ts.
export const IMPORT_MAX_BYTES = IMPORT_UPLOAD_MAX_BYTES;

// Pull a value from a row using any of the casing variants the Express code checks.
function pick(row: Record<string, any>, mapping: Record<string, any>, key: string): any {
  const variants = [key, key.charAt(0).toUpperCase() + key.slice(1), key.toUpperCase()];
  // Also support the CamelCase forms used for compound mapping keys.
  const camelMap: Record<string, string[]> = {
    amount_local: ['AmountLocal'],
    means_of_payment: ['MeansOfPayment', 'MEANS_OF_PAYMENT'],
    exchange_rate: ['ExchangeRate'],
    loan_role: ['LoanRole'],
  };
  if (camelMap[key]) variants.push(...camelMap[key]);
  for (const v of variants) {
    const colIdx = mapping[v];
    if (colIdx === undefined) continue;
    const cell = row[colIdx];
    if (cell !== undefined) return cell;
  }
  return undefined;
}

export const NEW_CATEGORY_COLORS = [
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#eab308',
  '#84cc16',
  '#22c55e',
  '#14b8a6',
  '#06b6d4',
  '#0ea5e9',
  '#3b82f6',
  '#6366f1',
  '#8b5cf6',
  '#a855f7',
  '#d946ef',
  '#ec4899',
  '#f43f5e',
  '#64748b',
  '#78716c',
];

// ── POST /api/import/upload — parse an xlsx/csv FILE and return a preview ──────
// SheetJS parses the workbook in-memory (Workers-safe); CSV is parsed in pure JS.
// Stateless: pass an optional `sheetName` field to read a specific tab. The response
// lists all sheetNames so the client can re-call /upload to switch sheets (this
// replaces the old stateful upload->fileId->file-sheet flow). The parsed rows then
// go to POST /api/import/execute. Local-first reads a file the same way, with the same
// refusals at the `file` field (shared/importUpload.ts).
importRoutes.post('/api/import/upload', requireAuth, async (c) => {
  const rl = await enforce(c, `import:${c.get('userId')}`, 30, 300);
  if (rl) return rl;
  const body = await c.req.parseBody();
  const entry = body['file'] ?? body['import'];
  const file = entry instanceof File ? entry : null;
  // Size cap BEFORE parsing (S8): refuse an oversized workbook rather than parse it in memory.
  const refused = uploadRefusal(file);
  if (refused || !file) {
    const fields = refused?.fields ?? { file: IMPORT_UPLOAD_MESSAGES.file };
    throw new HttpError(refused?.status ?? 400, summarizeFields(fields), fields);
  }
  const requested =
    typeof body['sheetName'] === 'string' ? (body['sheetName'] as string) : undefined;
  const sheet = readUploadedSheet(
    XLSX,
    {
      name: file.name,
      type: file.type,
      size: file.size,
      bytes: new Uint8Array(await file.arrayBuffer()),
    },
    requested
  );
  return c.json(accept(sheet));
});

// ── POST /api/import/file-sheet — obsolete on Workers ─────────────────────────
// The old flow kept the parsed workbook server-side keyed by fileId (in-memory),
// which isn't possible on stateless Workers. Re-call /api/import/upload with a
// `sheetName` field instead (the file is re-parsed in-memory).
importRoutes.post('/api/import/file-sheet', requireAuth, async (c) => {
  return c.json(
    { error: 'Re-upload via /api/import/upload with a sheetName field (stateless Worker flow).' },
    410
  );
});

/** A reason fetchGoogleSheetRows writes itself, safe to answer as its 501's `reason`. */
class SheetUnreadable extends Error {}
/** A sheet read with nothing in it: its words say so, not how to share it. */
class SheetEmpty extends SheetUnreadable {}

// ── fetchGoogleSheetRows — fetch + parse a link-shared sheet's CSV export (Workers-safe) ──
// Extracted from the HTTP handler so the route, the daily cron sync and email-in can all call
// it. Returns a { status, body } pair. Pure-JS CSV path only; the XLSX fallback (multi-tab
// enumeration) needs a spreadsheet parser and still surfaces as a 501-style error.
//
// The tab read is the link's gid, or the first tab: a tab name sent with it is not what is read,
// and the CSV export does not say the tab's name. So the answer names no tab (`sheetNames` empty,
// `selectedSheet` ''); it said "Sheet1", which a saved source then kept as its tab and its name,
// and local-first sent back to Google as the tab to read (review of 19 Nov).
export async function fetchGoogleSheetRows(
  url: unknown
): Promise<{ status: number; body: Record<string, unknown> }> {
  // The link's words are shared with local-first and the Import page (shared/importSourceSchema.ts).
  const link = readSheetUrl(url);
  if ('error' in link) return { status: 400, body: { ...refusalOf({ url: link.error }) } };
  const { id: sheetId, gid } = link.value;
  try {
    const csvUrl = gid
      ? `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`
      : `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv`;
    const r = await fetch(csvUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) throw new SheetUnreadable('HTTP ' + r.status);
    const text = await r.text();
    if (text.trim().startsWith('<!DOCTYPE') || text.trim().startsWith('<html')) {
      throw new SheetUnreadable('Sheet is not publicly accessible (got HTML instead of CSV)');
    }
    const { headers, rows } = parseCsv(text);
    if (headers.length > 0) {
      return {
        status: 200,
        body: {
          headers,
          rows,
          selectedSheet: '',
          sheetNames: [],
        },
      };
    }
    throw new SheetEmpty('No rows found');
  } catch (err) {
    // CSV export failed / returned nothing. The Express fallback parses the XLSX export to
    // enumerate tabs, which the spreadsheet parser can't do on Workers yet.
    let reason = 'the download did not complete';
    if (err instanceof SheetUnreadable) {
      reason = err.message;
    } else {
      // Anything else (a network failure, a parser bug) says nothing the user can act on and may
      // name our internals, so it goes to the logs. No URL: a sheet's share link is its key.
      const e = err as { message?: string; stack?: string };
      console.error(
        JSON.stringify({
          level: 'error',
          source: 'google-sheet',
          message: e?.message ?? String(err),
          stack: e?.stack ?? null,
        })
      );
    }
    // The words are local-first's for a sheet it cannot read, and the page shows them at the link:
    // how to share it, or to upload it. They named the reason ("got HTML instead of CSV") and an
    // XLSX fallback this deployment lacks; the reason is beside them now, as `reason`.
    return {
      status: 501,
      body: {
        error:
          err instanceof SheetEmpty
            ? IMPORT_SOURCE_MESSAGES.sheetEmpty
            : IMPORT_SOURCE_MESSAGES.sheetUnreadable,
        reason,
      },
    };
  }
}

// ── POST /api/import/googlesheet — fetch + parse a link-shared sheet's CSV export ──
importRoutes.post('/api/import/googlesheet', requireAuth, async (c) => {
  const rl = await enforce(c, `import:${c.get('userId')}`, 30, 300);
  if (rl) return rl;
  const b = (await c.req.json()) as Record<string, any>;
  const { status, body } = await fetchGoogleSheetRows(b.url);
  return c.json(body, status as 200);
});

// ── Import core: executeImport ────────────────────────────────────────────────
// The insert+dedup engine, extracted from the HTTP handler so the route, the daily cron sheet
// sync and email-in share ONE implementation (no Hono context). Returns a { status, body } pair
// the route turns into a JSON response. Creates accounts for category names typed as 'account',
// creates missing categories, inserts each transaction scoped to `pid`, then recomputes affected
// account balances. `mapping` is field→column-index and `rows` are arrays, as the client sends.
export interface ExecuteImportInput {
  rows: any;
  mapping: any;
  categoryTypes?: any;
  /**
   * The names whose type in `categoryTypes` the person picked by hand (the Import page's Category
   * type pills): each counts as their choice, as a role the rule set gives does
   * (shared/importPlan.ts ImportPlanOptions.pickedCategoryTypes). Absent: every type is a default.
   */
  pickedCategoryTypes?: unknown;
  accountTypes?: any;
  accountBalances?: any;
  accountBalanceDates?: any;
  /**
   * The batch the rows are stamped with, for undo. A retry under the same id adds only the rows
   * the first attempt did not land: its rows are found again, through their sources (or as stored
   * rows, when they have none), and never deleted.
   */
  importId?: string | null;
  /**
   * Where the rows come from (shared/transactionSources.ts): each row's source record takes its
   * kind and reference, and an external id matches only a source of this connection. Absent: a
   * file from the Import page.
   */
  source?: SourceConnection | null;
  /**
   * The line each row was read from, where it is not the row itself (a bank statement's own line),
   * by index. It makes the row's raw fingerprint and its source's raw_row (planImport).
   */
  sourceRows?: unknown;
  /**
   * Each row's occurrence among the identical lines of its file, by index, from a caller that sends
   * only some of the file's rows. Absent: counted over the rows sent.
   */
  occurrences?: unknown;
  /**
   * For a bank statement's rows: the account each row's statement is of, by name, by index. Only
   * this says which side of a move a statement's transfer row records (planImport).
   */
  statementAccounts?: unknown;
  /**
   * For a bank statement's rows: the bank whose adapter read each row's statement, by index. That
   * bank's sub-account wording applies to the row (planImport `statementBanks`).
   */
  statementBanks?: unknown;
  /** For bank statements read together: which file each row is from (planImport `statementFiles`). */
  statementFiles?: unknown;
  /**
   * For a bank statement's rows: the category the keyword rules gave each row, by index. A row
   * that still names it has no category of its own (planImport `categoryGuesses`).
   */
  categoryGuesses?: unknown;
  /** The categories the person picked on the preview, by index (planImport `categoryChoices`). */
  categoryChoices?: unknown;
  /** What the person taught on the preview beside the picks (planImport `teach`). */
  teach?: unknown;
  dryRun?: boolean;
  /**
   * Import anyway (L4a, worker/src/checked-period.ts), never a request's own field: the rows are
   * rows that wait at a balance check, imported again. Their held sources are left out of matching
   * and deleted once their rows are in; no row waits; and the write asks first when it changes a
   * checked period (the soft lock), unless `confirm`. A dry run answers the change it would make.
   * With `check: 'move'` the checks move with the rows instead (shared/balanceAnchors.ts
   * planCheckMove), so nothing asks. The rows, the moves and the end of the wait land in one
   * batch, only while every held source is still held, so two requests at once import the rows
   * once (releaseWrite).
   */
  release?: { sourceIds: number[]; confirm: boolean; check?: 'keep' | 'move' };
  approvedCategories?: any;
  defaultCurrency?: any;
  /**
   * The importing person's IANA zone: a date cell that is an instant with an offset
   * (2026-12-19T23:30:00Z) is the day it falls on there, as the app reads it in the device's zone
   * (shared/importDate.ts). A request passes its own (requestTimeZone); the imports nobody is
   * watching (the sheet-sync cron, email-in) pass the profile owner's (local-date.ts ownersZone).
   * UTC when absent.
   */
  timeZone?: string;
  /**
   * Today on the importing person's calendar, YYYY-MM-DD: the date a row without one is given, and
   * the starting-balance date of an account no row books with (one a row books with starts the day
   * before its first row, shared/importPlan.ts startDates). Today in `timeZone` when absent.
   */
  today?: string;
  /**
   * How rows a Type column does not describe are read (shared/importPlan.ts). Each setting this
   * leaves out comes from the profile's rule set, then the defaults.
   */
  handling?: Partial<ImportHandling> | null;
  /**
   * Which look-alikes join the transaction they look like (shared/joinedLines.ts): the pairs the
   * preview showed, by row and transaction id, `sure` for a Sync, or nothing for none.
   */
  joins?: unknown;
  /**
   * Which rows changed in the sheet change the transaction they became (shared/editedRows.ts): the
   * pairs the preview showed, by row and source id, `sure` for a Sync, or nothing for none.
   */
  edits?: unknown;
}

/** The fields a row's mapping names, read with the casing variants the Express code accepted. */
function fieldsOf(row: Record<string, any>, mapping: Record<string, any>): ImportRowFields {
  const fields: ImportRowFields = {};
  for (const key of IMPORT_ROW_FIELDS) fields[key] = pick(row, mapping, key);
  return fields;
}

const IMPORT_ROW_FIELDS = [
  'date',
  'description',
  'amount',
  'amount_local',
  'exchange_rate',
  'currency',
  'category',
  'means_of_payment',
  'type',
  'beneficiary',
  'payor',
  'notes',
  'state',
  'external_id',
  'person',
  'loan_role',
] as const;

export async function executeImport(
  DB: D1Database,
  pid: number,
  input: ExecuteImportInput
): Promise<{ status: number; body: Record<string, unknown> }> {
  const rows = input.rows;
  const mapping = input.mapping;
  if (!rows || !mapping) return { status: 400, body: { error: 'Missing data' } };
  // Stable client-supplied id for this import, stamped on every row and its source so the batch
  // can be undone. A retry under it adds only the rows the first attempt did not land.
  const importId = input.importId ?? null;
  const source = input.source ?? DEFAULT_SOURCE_CONNECTION;
  // Preview mode: report what the import would do WITHOUT mutating (B5/A2).
  const dryRun = Boolean(input.dryRun);
  const timeZone = isTimeZone(input.timeZone) ? input.timeZone : 'UTC';
  const todayStr = input.today ?? calendarDateIn(timeZone);

  // Currency for accounts this import creates — the client's base currency (Settings; EUR by
  // default), falling back to EUR when the request does not contain a valid code.
  const defaultCurrency = await resolveProfileBaseCurrency(DB, pid, input.defaultCurrency, !dryRun);
  const accounts = await db.all<{ id: number; name: string; bank_name: string | null }>(
    DB,
    'SELECT id, name, bank_name FROM accounts WHERE profile_id = ?',
    pid
  );
  const categories = await db.all<{
    id: number;
    name: string;
    type: string | null;
    exclude_from_totals: number | null;
    holds_loans: number | null;
  }>(
    DB,
    'SELECT id, name, type, exclude_from_totals, holds_loans FROM categories WHERE profile_id = ?',
    pid
  );
  const people = await db.all<{ id: number; name: string; name_key: string }>(
    DB,
    'SELECT id, name, name_key FROM people WHERE profile_id = ?',
    pid
  );
  // Every stored row counts, this import's own included: a retry finds the first attempt's rows
  // through their sources (a row stored without one, by the row itself) and adds only the rest.
  const stored = await db.all<{
    id: number;
    date: string;
    description: string | null;
    amount: number;
    type: string | null;
    currency: string | null;
    account_id: number | null;
    import_id: string | null;
    means_of_payment: string | null;
    transfer_account_id: number | null;
    category_id: number | null;
    notes: string | null;
    transfer_date: string | null;
    transfer_group_id: string | null;
    person_id: number | null;
    loan_role: string | null;
    filed_by: string | null;
    filed_category_id: number | null;
    filed_at: string | null;
    beneficiary: string | null;
    payor: string | null;
    amount_local: number | null;
    updated_at: string | null;
  }>(
    DB,
    `SELECT id, date, description, amount, type, currency, account_id, import_id, means_of_payment,
            transfer_account_id, category_id, notes, transfer_date, transfer_group_id,
            person_id, loan_role, filed_by, filed_category_id, filed_at, beneficiary, payor,
            ${GUARD_READ_COLUMNS}
       FROM transactions
      WHERE profile_id = ?`,
    pid
  );
  // Active and deleted alike: a row whose transaction was deleted stays out.
  const sourcesRead = db.all<ExistingImportSource>(
    DB,
    `SELECT id, transaction_id, side, kind, source_ref, external_id, posted_date, raw_amount,
            raw_currency, raw_description, raw_account, raw_counterparty, raw_type, raw_category,
            raw_fingerprint, occurrence, state, status, import_id, row_number
       FROM transaction_sources
      WHERE profile_id = ?`,
    pid
  );
  // Every review item and decision: a decided pair is never linked again (shared/transferLinks.ts).
  const reviewsRead = db.all<ExistingTransferReview>(
    DB,
    `SELECT pair_key, status, kind, first_transaction_id, second_source_id,
            proposed_from_account_id, proposed_to_account_id, proposed_amount,
            proposed_currency, proposed_date, proposed_transfer_date
       FROM transfer_reviews
      WHERE profile_id = ?`,
    pid
  );
  // The words and payees it remembers file rows before the history does (shared/filing). Read
  // together with the sources and reviews.
  const [sources, reviews, remembered] = await Promise.all([
    sourcesRead,
    reviewsRead,
    rememberedRows(DB, pid),
  ]);
  // Import anyway plans its rows without their own held sources, and holds none of them again.
  const release = input.release ?? null;
  const released = new Set(release?.sourceIds ?? []);
  const catalogSources = release ? sources.filter((s) => !released.has(s.id)) : sources;
  // A row dated inside a checked period waits at the check instead (L4a, shared/checkedPeriod.ts),
  // while the check still has the rows it agreed with: after Delete all transactions or an undone
  // import, the same rows come back without waiting.
  const checks = release
    ? null
    : await checksForAccounts(
        DB,
        accounts.map((a) => a.id),
        { rows: true }
      );

  // The profile's rule set gives the account types and handling the request leaves out, so the
  // Import page, a Sync, the daily sheet sync, the v1 API and the MCP read a sheet alike.
  const rules = await loadProfileBankImportRules(DB, pid);
  const fromRules = importOptionsWithRules(rules.spec, {
    accountTypes: input.accountTypes,
    handling: input.handling,
  });

  const rowsArr = rows as Array<Record<string, any>>;
  const plan = planImport(
    rowsArr.map((row) => fieldsOf(row, mapping)),
    {
      accounts,
      categories,
      people,
      transactions: stored.map((t) => ({
        ...t,
        imported: typeof t.import_id === 'string' && t.import_id !== '',
      })),
      sources: catalogSources,
      reviews,
      remembered,
    },
    {
      checks,
      categoryTypes: input.categoryTypes,
      pickedCategoryTypes: input.pickedCategoryTypes,
      accountTypes: fromRules.accountTypes,
      accountBalances: input.accountBalances,
      accountBalanceDates: input.accountBalanceDates,
      approvedCategories: input.approvedCategories,
      today: todayStr,
      timeZone,
      defaultCurrency,
      preview: dryRun,
      noMeansOfPayment: 'credit-destination',
      handling: fromRules.handling,
      ruleRoles: fromRules.ruleRoles,
      source,
      rawRows: rowsArr,
      sourceRows: Array.isArray(input.sourceRows) ? (input.sourceRows as unknown[]) : null,
      occurrences: Array.isArray(input.occurrences) ? (input.occurrences as unknown[]) : null,
      statementAccounts: Array.isArray(input.statementAccounts)
        ? (input.statementAccounts as unknown[])
        : null,
      categoryGuesses: Array.isArray(input.categoryGuesses)
        ? (input.categoryGuesses as unknown[])
        : null,
      statementBanks: Array.isArray(input.statementBanks)
        ? (input.statementBanks as unknown[])
        : null,
      statementFiles: Array.isArray(input.statementFiles)
        ? (input.statementFiles as unknown[])
        : null,
      teach: input.teach,
      categoryChoices: Array.isArray(input.categoryChoices)
        ? (input.categoryChoices as unknown[])
        : null,
      categoryRules: rules.effective.categoryRules,
      transferRules: rules.effective.transferRules,
      subAccountPhrases: fromRules.subAccountPhrases,
      joins: input.joins,
      edits: input.edits,
    }
  );
  const warnings: Array<ImportRowWarning | ImportNote> = [...plan.rowWarnings];
  if (plan.accountErrors.length > 0) {
    // The first account whose type is refused: the refusal names it.
    const refusedType = plan.accountErrors.find((e) => e.kind === 'type')?.name ?? null;
    return {
      status: 422,
      body: {
        error: refusedType !== null ? importedAccountTypeError(refusedType) : IMPORT_PLAN.balances,
        validation_errors: plan.accountErrors.map(({ field, reason }) => ({ field, reason })),
        skipped_items: plan.skipped,
        warnings,
      },
    };
  }

  // name(lowercased, trimmed) -> accountId: the row side trims its values, so a stored name with
  // stray whitespace ("Card ") must key on the trimmed form.
  const accountIdByKey = new Map<string, number>();
  for (const a of accounts) {
    const key = a.name.trim().toLowerCase();
    if (!accountIdByKey.has(key)) accountIdByKey.set(key, a.id);
  }

  // A starting balance and date given for an account that already exists, read by name without
  // case, as local-first reads them (startingBalancesGiven): an unused account takes them, one in
  // use keeps its own and the import says so (existingAccountStart). A balance that does not read
  // as a number leaves the account alone, as it always did.
  const startingBalanceUpdates: Array<{ id: number; amount: number; date: string }> = [];
  for (const [key, given] of startingBalancesGiven(
    input.accountBalances,
    input.accountBalanceDates
  )) {
    const id = accountIdByKey.get(key);
    if (id === undefined) continue;
    if (rowsArr.length > 0 && !plan.namesInRows.has(key)) continue;
    const amount = given.balance === '' ? null : parseImportNumber(given.balance);
    if (given.balance !== '' && amount === null) continue;
    if (amount === null && given.date === '') continue;
    const account = await db.first<{ starting_balance: number | null; n: number }>(
      DB,
      `SELECT starting_balance,
              (SELECT COUNT(*) FROM transactions t
                WHERE t.account_id = a.id OR t.transfer_account_id = a.id) AS n
         FROM accounts a WHERE a.id = ?`,
      id
    );
    if (!account) continue;
    const start = existingAccountStart(
      { startingBalance: account.starting_balance, hasTransactions: account.n > 0 },
      { balance: amount, date: given.date },
      plan.startDates.get(key) ?? todayStr
    );
    if (start === 'keep' && amount !== null) {
      warnings.push({ reason: startingBalanceKeptNote(given.name, amount) });
    } else if (start !== null && start !== 'keep') {
      startingBalanceUpdates.push({ id, amount: start.balance, date: start.date });
    }
  }
  // Values set to Account that rows with a Means of Payment use as their category: one note each.
  warnings.push(...plan.notes);

  const newAccounts = plan.accounts.map((a) => a.name);
  // Rows that booked a pending transaction, and transactions a reverted row names for the person
  // to remove (shared/importPlan.ts). Neither adds a row.
  const sourceOutcome = {
    booked: plan.booked.length,
    booked_indices: plan.booked,
    reverted_transactions: plan.reverted.map((r) => ({
      index: r.index,
      transaction_id: r.transactionId,
    })),
  };
  // Moves recorded twice: the rows linked into one transfer (not inserted), and the pairs that wait
  // in the transfers to check.
  const linkOutcome = {
    linked: plan.links.length,
    linked_indices: plan.linked,
    // Pairs only: a held sub-account row waiting alone has its own finding (sub_account_held).
    to_check: plan.reviews.filter((review) => review.kind !== 'waiting').length,
    // The rows that joined a payment the person added, and every look-alike pair.
    ...joinOutcome(plan),
    // The rows changed in the sheet since an import brought them in (shared/editedRows.ts).
    ...editOutcome(plan),
  };
  // Rows that wait at a balance check (L4a): what the person reads about them, by check.
  const accountNameOf = (id: number | null): string | null =>
    id === null ? null : (accounts.find((a) => a.id === id)?.name ?? null);
  const waitingOutcome = {
    already_waiting: plan.alreadyWaiting.length,
    imported_indices: plan.rows.map((r) => r.index),
  };
  // Import anyway changes a checked period only once the person says so (the soft lock), before
  // anything is written; a dry run says what it would change.
  let releaseChanges: Record<string, unknown> = {};
  let checkMoves: AnchorMove[] = [];
  if (release?.check === 'move') {
    // The checks move with the rows: no difference changes, so nothing asks. A check that is not
    // the person's own refuses it all.
    const { before, after } = planEffects(plan, new Map(stored.map((row) => [row.id, row])));
    const ledgers = await checksForAccounts(
      DB,
      [...before, ...after].map((effect) => effect.accountId)
    );
    const moved = planCheckMove(ledgers, before, after);
    if (!moved.ok) return { status: 409, body: { error: moved.error, code: moved.code } };
    checkMoves = moved.moves;
    releaseChanges = { check_changes: [], check_asks: [], check_moves: moved.moves };
  } else if (release) {
    const storedRows = new Map(stored.map((row) => [row.id, row]));
    const { before, after } = planEffects(plan, storedRows);
    const ledgers = await checksForAccounts(
      DB,
      [...before, ...after].map((effect) => effect.accountId)
    );
    const refusal = checkChangeRefusal(ledgers, before, after, false);
    if (refusal && !dryRun && !release.confirm) return { status: 409, body: { ...refusal } };
    releaseChanges = {
      check_changes: refusal?.changes ?? [],
      check_asks: refusal ? changesToAskAbout(ledgers, refusal.changes) : [],
    };
  }

  if (dryRun) {
    return {
      status: 200,
      body: {
        imported: plan.rows.length,
        waiting_at_checks: previewWaitingList(plan.checkedPeriod, accountNameOf),
        ...waitingOutcome,
        ...releaseChanges,
        skipped: plan.skipped.length,
        skipped_items: plan.skipped,
        warnings,
        issues: plan.issues,
        dry_run: true,
        duplicates: plan.duplicates.length,
        duplicate_indices: plan.duplicates,
        ...sourceOutcome,
        ...linkOutcome,
        handling: plan.handling,
        new_categories: plan.newCategories,
        new_accounts: newAccounts,
        new_people: plan.people.map((p) => p.name),
        unnamed_loan_rows: plan.unnamedLoanRows,
        // The rows that come in without a category, what the app files the others under, and what
        // it offers for these (shared/filing/planFiling.ts).
        without_category: plan.withoutCategory,
        filing: plan.filing,
        accounts_created: 0,
        categories_created: 0,
        people_created: 0,
        created_accounts: [],
        created_categories: [],
        created_people: [],
        message: 'Dry run: no changes made',
      },
    };
  }

  if (startingBalanceUpdates.length > 0) {
    // The balance follows at the recompute below, which runs over every account of the profile.
    // These accounts have no rows yet (shared/importRowChecks.ts), so an opening anchor one holds
    // was made from the old starting balance and says nothing more: it goes, and the account
    // counts from its new starting balance, as before anchors.
    await DB.batch(
      startingBalanceUpdates.flatMap((u) => [
        DB.prepare('UPDATE accounts SET starting_balance = ?, starting_date = ? WHERE id = ?').bind(
          u.amount,
          u.date,
          u.id
        ),
        DB.prepare("DELETE FROM account_anchors WHERE account_id = ? AND source = 'migrated'").bind(
          u.id
        ),
      ])
    );
  }

  if (plan.accounts.length > 0) {
    await DB.batch(
      plan.accounts.map((a) =>
        DB.prepare(
          'INSERT INTO accounts (name, type, currency, balance, notes, profile_id, starting_balance, starting_date, drift_check) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(
          a.name,
          a.type,
          defaultCurrency,
          a.balance,
          '',
          pid,
          a.balance,
          a.balanceDate,
          defaultDriftCheck(a.type)
        )
      )
    );
    // Pick up the new ids. The planner never plans an account a name already has.
    for (const a of await db.all<{ id: number; name: string }>(
      DB,
      'SELECT id, name FROM accounts WHERE profile_id = ?',
      pid
    )) {
      const key = a.name.trim().toLowerCase();
      if (!accountIdByKey.has(key)) accountIdByKey.set(key, a.id);
    }
    const history = plan.accounts.flatMap((a) => {
      const id = accountIdByKey.get(a.key);
      return id === undefined
        ? []
        : [
            DB.prepare(
              'INSERT INTO account_balance_history (account_id, balance, recorded_at) VALUES (?, ?, ?)'
            ).bind(id, a.balance, a.balanceDate),
          ];
    });
    if (history.length) await DB.batch(history);
  }

  const madeCategoryIds = new Map<string, number>();
  if (plan.categories.length > 0) {
    await DB.batch(
      plan.categories.map(({ name, type, excludeFromTotals, holdsLoans }, i) => {
        const color = NEW_CATEGORY_COLORS[i % NEW_CATEGORY_COLORS.length];
        // An expense category takes the kind its name suggests, as in local-first: "Restaurant"
        // is eating out (shared/guidance/kinds.ts). In the cloud, where a new account starts with
        // no categories, this is how most categories get one.
        const kind = type === 'expense' ? kindForName(name) : null;
        // A value set to Excluded from totals or Loan, and the held sub-account rows' category,
        // are made with "Exclude from totals & charts" on (migration 0042 / 0050).
        return DB.prepare(
          'INSERT INTO categories (name, type, color, icon, kind, profile_id, exclude_from_totals, holds_loans) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(
          name,
          type,
          color,
          getCategoryIcon(name),
          kind,
          pid,
          excludeFromTotals || holdsLoans ? 1 : 0,
          holdsLoans ? 1 : 0
        );
      })
    );
    // Pick up the new ids: the planner makes a category only where none of that name and type is.
    const after = await db.all<{ id: number; name: string; type: string | null }>(
      DB,
      'SELECT id, name, type FROM categories WHERE profile_id = ? ORDER BY id',
      pid
    );
    for (const c of plan.categories) {
      const made = after.filter(
        (row) => row.name.trim().toLowerCase() === c.key && row.type === c.type
      );
      const id = made.at(-1)?.id;
      if (id !== undefined) madeCategoryIds.set(c.key, id);
    }
  }

  const madePersonIds = new Map<string, number>();
  const createdPeopleNames: string[] = [];
  if (plan.people.length > 0) {
    const PERSON_BATCH = 80;
    for (let offset = 0; offset < plan.people.length; offset += PERSON_BATCH) {
      const slice = plan.people.slice(offset, offset + PERSON_BATCH);
      const insertResults = await DB.batch(
        slice.map((p) =>
          DB.prepare(
            'INSERT OR IGNORE INTO people (profile_id, name, name_key, note) VALUES (?, ?, ?, ?)'
          ).bind(pid, p.name, p.key, '')
        )
      );
      slice.forEach((p, idx) => {
        if ((insertResults[idx]?.meta?.changes ?? 0) > 0) createdPeopleNames.push(p.name);
      });
    }
    const afterPeople = await db.all<{ id: number; name_key: string }>(
      DB,
      'SELECT id, name_key FROM people WHERE profile_id = ?',
      pid
    );
    for (const row of afterPeople) madePersonIds.set(row.name_key, row.id);
  }

  const accountIdOf = (ref: AccountRef | null): number | null =>
    ref === null ? null : 'id' in ref ? ref.id : (accountIdByKey.get(ref.planned) ?? null);
  const categoryIdOf = (ref: CategoryRef | null): number | null =>
    ref === null ? null : 'id' in ref ? ref.id : (madeCategoryIds.get(ref.make) ?? null);
  const personIdOf = (ref: PersonRef | null): number | null =>
    ref === null ? null : 'id' in ref ? ref.id : (madePersonIds.get(ref.make) ?? null);

  // Every row this import files has one time, so its filings can be found together.
  const filedAt = new Date().toISOString();
  const markedAt = (filed: PlannedFiled | null) =>
    filed ? { filed: { by: filed.by, at: filed.at ?? filedAt } } : {};
  const detailOf = (
    detail: PlannedPairDetail,
    restore: StoredLinkRestore | null = null,
    second: PlannedLink['second'] | null = null
  ): string =>
    writeReviewDetail({
      reasons: detail.reasons,
      gap: detail.gap,
      shape: detail.shape,
      bothMoves: detail.bothMoves,
      secondLeg: detail.secondLeg,
      secondStatement: detail.secondStatement,
      destinations: detail.destinations.map(accountIdOf),
      restore,
      ...(second
        ? {
            second: {
              category_id: second.categoryId,
              category_name: second.categoryName,
              ...markedAt(second.filed),
            },
          }
        : {}),
    });

  // A row linked into another one is not inserted: its source joins the kept transaction with its
  // own side, a stored kept row takes the linked values, and the link is recorded (with the kept
  // row as it was) so unlinking can put it back. The source's id makes the pair's key, so the
  // record reads it with last_insert_rowid() in the same batch. Each statement carries `guard`;
  // the stored kept row's update, which breaks it, goes last.
  const LINKED_SOURCE_SQL = `INSERT INTO transaction_sources (profile_id, transaction_id, side,
        kind, source_ref, external_id, posted_date, raw_amount, raw_currency, raw_description,
        raw_account, raw_counterparty, raw_type, raw_category, raw_row, raw_fingerprint,
        occurrence, state, status, import_id, row_number)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?`;
  const LINKED_RECORD_SQL = `INSERT INTO transfer_reviews (profile_id, kind, status,
        first_transaction_id, first_source_id, second_transaction_id, second_source_id, pair_key,
        proposed_from_account_id, proposed_to_account_id, proposed_amount, proposed_currency,
        proposed_date, proposed_transfer_date, proposed_description, reason, detail, decided_at)
      SELECT ?, 'pair', 'linked', ?, ?, ?, last_insert_rowid(),
        CAST(CAST(MIN(?, last_insert_rowid()) AS INTEGER) AS TEXT) || ':' ||
          CAST(CAST(MAX(?, last_insert_rowid()) AS INTEGER) AS TEXT),
        ?, ?, ?, ?, ?, ?, ?, '', ?, datetime('now')`;
  const linkGroup = (
    link: (typeof plan.links)[number],
    kept: { transactionId: number; sourceId: number },
    guard: Guard
  ): D1PreparedStatement[] => {
    const group: D1PreparedStatement[] = [];
    const s = link.source;
    group.push(
      DB.prepare(`${LINKED_SOURCE_SQL} WHERE ${guard.sql}`).bind(
        pid,
        kept.transactionId,
        s.side,
        source.kind,
        source.ref,
        s.externalId,
        s.postedDate,
        s.rawAmount,
        s.rawCurrency,
        s.rawDescription,
        s.rawAccount,
        s.rawCounterparty,
        s.rawType,
        s.rawCategory,
        s.rawRow,
        s.rawFingerprint,
        s.occurrence,
        s.state,
        importId,
        s.rowNumber,
        ...guard.binds
      )
    );
    const r = link.restore;
    group.push(
      DB.prepare(
        `${LINKED_RECORD_SQL} WHERE ${guard.sql} ON CONFLICT(profile_id, pair_key) DO NOTHING`
      ).bind(
        pid,
        kept.transactionId,
        kept.sourceId,
        kept.transactionId,
        kept.sourceId,
        kept.sourceId,
        accountIdOf(link.proposal.from),
        accountIdOf(link.proposal.to),
        link.proposal.amount,
        link.proposal.currency,
        link.proposal.date,
        link.proposal.transferDate,
        link.proposal.description,
        detailOf(
          link.detail,
          {
            type: r.type,
            account_id: accountIdOf(r.account),
            transfer_account_id: accountIdOf(r.transferAccount),
            category_id: r.categoryId,
            category_name: r.categoryName,
            date: r.date,
            transfer_date: r.transferDate,
            description: r.description,
            notes: r.notes,
            note_line: r.noteLine,
            ...markedAt(r.filed),
          },
          link.second
        ),
        ...guard.binds
      )
    );
    if (link.update) {
      // A held sub-account row this one links into was waiting for it: its waiting item closes.
      group.push(
        DB.prepare(
          `DELETE FROM transfer_reviews
            WHERE profile_id = ? AND status = 'open' AND kind = 'waiting'
              AND first_transaction_id = ? AND ${guard.sql}`
        ).bind(pid, kept.transactionId, ...guard.binds)
      );
      // Each leg keeps its own cleared state (shared/transferReviews.ts linkedClearedStates): a
      // stored row that records the money arriving moves its state to the arriving leg, and the
      // leaving leg, this import's row, starts uncleared.
      const keptLeg = keptLegOf(link.detail);
      group.push(
        DB.prepare(
          `UPDATE transactions
              SET type = 'transfer', account_id = ?, transfer_account_id = ?, category_id = NULL,
                  ${CLEAR_FILED}, person_id = NULL, loan_role = NULL,
                  date = ?, transfer_date = ?, description = ?, notes = ?,
                  transfer_reconciled = CASE WHEN ? = 'to' THEN IFNULL(reconciled, 0) ELSE 0 END,
                  transfer_reconciled_at = CASE WHEN ? = 'to' THEN reconciled_at ELSE NULL END,
                  reconciled = CASE WHEN ? = 'to' THEN 0 ELSE reconciled END,
                  reconciled_at = CASE WHEN ? = 'to' THEN NULL ELSE reconciled_at END,
                  updated_at = datetime('now')
            WHERE id = ? AND profile_id = ? AND ${guard.sql}`
        ).bind(
          accountIdOf(link.update.account),
          accountIdOf(link.update.transferAccount),
          link.update.date,
          link.update.transferDate,
          link.update.description,
          link.update.notes,
          keptLeg,
          keptLeg,
          keptLeg,
          keptLeg,
          kept.transactionId,
          pid,
          ...guard.binds
        )
      );
    }
    return group;
  };

  // A row linked into a stored one lands first, before any of this import's own rows: each such
  // link checks the stored row is still as the plan read it (shared/rowGuard.ts). When a link's
  // last statement changed nothing, another device changed that row in between: the import stops
  // with 409 and nothing of its own rows is written. A retry under the same importId plans again.
  const storedById = new Map(stored.map((row) => [row.id, row]));
  // Import anyway (`release`): the held sources of the rows the plan settles, which must all still
  // be held when the write lands (releaseWrite below).
  const settledHere = new Set([
    ...plan.rows.map((r) => r.index),
    ...plan.linked,
    ...plan.duplicates,
    ...plan.booked,
  ]);
  const releasing = release ? release.sourceIds.filter((_, index) => settledHere.has(index)) : [];
  const storedReads = plan.links.flatMap((link) => {
    if (!link.update || 'index' in link.kept) return [];
    const read = storedById.get(link.update.id);
    return [{ link, kept: link.kept, read }];
  });
  const storedGroups = release
    ? []
    : storedReads.map(({ link, kept, read }) =>
        linkGroup(
          link,
          kept,
          read
            ? rowsStillAsRead([rowAsRead(read)], pid)
            : // Not among the rows the plan read: it cannot be as read.
              { sql: '0', binds: [] }
        )
      );
  // A row that joins a transaction the person added lands first too, guarded the same way: its
  // source names that row, and the record of the join reads the source's id in the same batch.
  // Nothing of the person's row changes.
  for (const join of plan.joins) {
    const read = storedById.get(join.transactionId);
    const guard = read ? rowsStillAsRead([rowAsRead(read)], pid) : { sql: '0', binds: [] };
    const record = joinRecordFields(join, join.second.categoryId, filedAt);
    const s = join.source;
    storedGroups.push([
      DB.prepare(`${LINKED_SOURCE_SQL} WHERE ${guard.sql}`).bind(
        pid,
        join.transactionId,
        s.side,
        source.kind,
        source.ref,
        s.externalId,
        s.postedDate,
        s.rawAmount,
        s.rawCurrency,
        s.rawDescription,
        s.rawAccount,
        s.rawCounterparty,
        s.rawType,
        s.rawCategory,
        s.rawRow,
        s.rawFingerprint,
        s.occurrence,
        s.state,
        importId,
        s.rowNumber,
        ...guard.binds
      ),
      DB.prepare(
        `INSERT INTO transfer_reviews (profile_id, kind, status, first_transaction_id,
              first_source_id, second_transaction_id, second_source_id, pair_key,
              proposed_amount, proposed_currency, proposed_date, proposed_description, reason,
              detail, decided_at)
            SELECT ?, ?, ?, ?, NULL, ?, last_insert_rowid(),
              'join:' || CAST(CAST(last_insert_rowid() AS INTEGER) AS TEXT), ?, ?, ?, ?, '', ?,
              datetime('now')
             WHERE ${guard.sql}
            ON CONFLICT(profile_id, pair_key) DO NOTHING`
      ).bind(
        pid,
        record.kind,
        record.status,
        record.first_transaction_id,
        record.second_transaction_id,
        record.proposed_amount,
        record.proposed_currency,
        record.proposed_date,
        record.proposed_description,
        record.detail,
        ...guard.binds
      ),
      // A row whose category said nothing takes the line's, with its mark: last, as it changes the
      // row the guard reads.
      ...(join.fill
        ? (() => {
            const filed = filedColumns(filledMark(join, filedAt), join.fill.categoryId);
            return [
              DB.prepare(
                `UPDATE transactions
                    SET category_id = ?, filed_by = ?, filed_category_id = ?, filed_at = ?,
                        updated_at = datetime('now')
                  WHERE id = ? AND profile_id = ? AND ${guard.sql}`
              ).bind(
                join.fill.categoryId,
                filed.filed_by,
                filed.filed_category_id,
                filed.filed_at,
                join.transactionId,
                pid,
                ...guard.binds
              ),
            ];
          })()
        : []),
    ]);
  }
  // So does a row changed in the sheet: its source takes the row's cells, and its transaction the
  // one thing that changed, last, as that breaks the guard.
  for (const edit of plan.edits) {
    const read = storedById.get(edit.transactionId);
    const guard = read ? rowsStillAsRead([rowAsRead(read)], pid) : { sql: '0', binds: [] };
    const s = edit.source;
    const columns = edit.change ? changedColumns(edit.change) : [];
    storedGroups.push([
      DB.prepare(
        `UPDATE transaction_sources
            SET posted_date = ?, raw_amount = ?, raw_currency = ?, raw_description = ?,
                raw_account = ?, raw_counterparty = ?, raw_type = ?, raw_category = ?, raw_row = ?,
                raw_fingerprint = ?, occurrence = ?, external_id = IFNULL(external_id, ?),
                updated_at = datetime('now')
          WHERE id = ? AND profile_id = ? AND transaction_id = ? AND ${guard.sql}`
      ).bind(
        s.postedDate,
        s.rawAmount,
        s.rawCurrency,
        s.rawDescription,
        s.rawAccount,
        s.rawCounterparty,
        s.rawType,
        s.rawCategory,
        s.rawRow,
        s.rawFingerprint,
        s.occurrence,
        s.externalId,
        edit.sourceId,
        pid,
        edit.transactionId,
        ...guard.binds
      ),
      ...(columns.length > 0
        ? [
            DB.prepare(
              `UPDATE transactions
                  SET ${columns.map(({ column }) => `${column} = ?`).join(', ')},
                      updated_at = datetime('now')
                WHERE id = ? AND profile_id = ? AND ${guard.sql}`
            ).bind(...columns.map(({ value }) => value), edit.transactionId, pid, ...guard.binds),
          ]
        : []),
    ]);
  }
  if (!release && storedGroups.length > 0) {
    const results = await db.batchInGroups(DB, storedGroups);
    let at = -1;
    const lost = storedGroups.some((group) => !landed(results, (at += group.length)));
    if (lost) {
      await recomputeBalancesForAccounts(DB, [...accountIdByKey.values()]);
      return { status: 409, body: { error: ROW_GUARD_MESSAGES.changed } };
    }
  }

  // A pending row that booked updates its source and its transaction together; a reverted one
  // updates its source and leaves the transaction to the person.
  const sourceUpdateGroups = (guard: Guard): D1PreparedStatement[][] =>
    plan.sourceUpdates.map((u) => [
      DB.prepare(
        `UPDATE transaction_sources
            SET state = ?, posted_date = ?, raw_amount = ?, raw_currency = ?, raw_description = ?,
                raw_account = ?, raw_counterparty = ?, raw_row = ?, raw_fingerprint = ?,
                occurrence = ?, external_id = IFNULL(external_id, ?), updated_at = datetime('now')
          WHERE id = ? AND profile_id = ? AND ${guard.sql}`
      ).bind(
        u.state,
        u.postedDate,
        u.rawAmount,
        u.rawCurrency,
        u.rawDescription,
        u.rawAccount,
        u.rawCounterparty,
        u.rawRow,
        u.rawFingerprint,
        u.occurrence,
        u.externalId,
        u.sourceId,
        pid,
        ...guard.binds
      ),
      ...(u.transaction
        ? [
            DB.prepare(
              `UPDATE transactions
                  SET date = ?, amount = ?, amount_local = ?, exchange_rate = ?,
                      updated_at = datetime('now')
                WHERE id = ? AND profile_id = ? AND ${guard.sql}`
            ).bind(
              u.transaction.date,
              u.transaction.amount,
              u.transaction.amountLocal,
              u.transaction.exchangeRate,
              u.transaction.id,
              pid,
              ...guard.binds
            ),
          ]
        : []),
    ]);
  if (!release) await db.batchInGroups(DB, sourceUpdateGroups(rowsStillAsRead([], pid)));

  // Each transaction and its source go in one batch, the source naming the row just inserted
  // (last_insert_rowid), so neither lands without the other. One D1
  // round-trip per batch of rows instead of one per row (the old per-row loop was the hang for
  // large imports). Nothing of an earlier attempt under this importId is deleted: the planner found
  // those rows, through their sources or as stored rows, and left them out.
  // Each takes the guard of its write: none for an import, the held sources for Import anyway.
  const TX_SQL = (guard: Guard) => `INSERT INTO transactions (description, amount, date,
        beneficiary, payor, category_id, currency, amount_local, means_of_payment, exchange_rate,
        type, notes, profile_id, account_id, transfer_account_id, import_id, transfer_date,
        person_id, loan_role, filed_by, filed_category_id, filed_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard.sql}`;
  const filedValues = (r: PlannedRow): [FiledBy | null, number | null, string | null] => {
    const mark = r.filedBy && { by: r.filedBy, at: filedAt };
    const filed = filedColumns(mark, categoryIdOf(r.category));
    return [filed.filed_by, filed.filed_category_id, filed.filed_at];
  };
  const SOURCE_SQL = (guard: Guard) => `INSERT INTO transaction_sources (profile_id,
        transaction_id, side, kind, source_ref, external_id, posted_date, raw_amount, raw_currency,
        raw_description, raw_account, raw_counterparty, raw_type, raw_category, raw_row,
        raw_fingerprint, occurrence, state, status, import_id, row_number)
      SELECT ?, last_insert_rowid(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?
       WHERE ${guard.sql}`;
  const rowStatementsOf = (guard: Guard) =>
    plan.rows.map((r) => [
      DB.prepare(TX_SQL(guard)).bind(
        r.description,
        r.amount,
        r.date,
        r.beneficiary,
        r.payor,
        categoryIdOf(r.category),
        r.currency,
        r.amountLocal,
        r.meansOfPayment,
        r.exchangeRate,
        r.type,
        r.notes,
        pid,
        accountIdOf(r.account),
        accountIdOf(r.transferAccount),
        importId,
        r.transferDate,
        personIdOf(r.person),
        r.loanRole,
        ...filedValues(r),
        ...guard.binds
      ),
      DB.prepare(SOURCE_SQL(guard)).bind(
        pid,
        r.source.side,
        source.kind,
        source.ref,
        r.source.externalId,
        r.source.postedDate,
        r.source.rawAmount,
        r.source.rawCurrency,
        r.source.rawDescription,
        r.source.rawAccount,
        r.source.rawCounterparty,
        r.source.rawType,
        r.source.rawCategory,
        r.source.rawRow,
        r.source.rawFingerprint,
        r.source.occurrence,
        r.source.state,
        importId,
        r.source.rowNumber,
        ...guard.binds
      ),
    ]);
  /**
   * Import anyway's one batch, all of it or nothing. The first statement claims the held sources,
   * every one or none. Then each stored row the links change must still be as the plan read it, or
   * the claim is given back: one statement a row, as D1 binds at most 100 values in one. All that
   * follows lands only under the claim: the bank's own ids go from the held sources to the rows'
   * new ones, the links, the rows, the checks' moves, and last the end of the wait. Two requests at
   * the same moment: the second finds nothing to claim, and nothing of it lands. Null when the
   * claim did not hold.
   */
  const releaseWrite = async (): Promise<D1Result[] | null> => {
    if (releasing.length === 0) {
      return storedReads.length === 0 && plan.sourceUpdates.length === 0 && plan.rows.length === 0
        ? []
        : null;
    }
    // A stored row the links change and the plan did not read cannot be as read.
    if (storedReads.some(({ read }) => read === undefined)) return null;
    const ids = JSON.stringify(releasing);
    const claim = `released:${crypto.randomUUID()}`;
    const guard: Guard = {
      sql: 'EXISTS (SELECT 1 FROM transaction_sources WHERE id = ? AND status = ?)',
      binds: [releasing[0], claim],
    };
    const statements: D1PreparedStatement[] = [
      DB.prepare(
        `UPDATE transaction_sources SET status = ?
          WHERE profile_id = ? AND status = 'held' AND id IN (SELECT value FROM json_each(?))
            AND (SELECT COUNT(*) FROM transaction_sources
                  WHERE profile_id = ? AND status = 'held'
                    AND id IN (SELECT value FROM json_each(?))) = ?`
      ).bind(claim, pid, ids, pid, ids, releasing.length),
      ...storedReads.map(({ read }) => {
        const asRead = rowsStillAsRead([rowAsRead(read!)], pid);
        return DB.prepare(
          `UPDATE transaction_sources SET status = 'held'
            WHERE profile_id = ? AND status = ? AND id IN (SELECT value FROM json_each(?))
              AND NOT (${asRead.sql})`
        ).bind(pid, claim, ids, ...asRead.binds);
      }),
      // One source holds a bank's id (idx_transaction_sources_external).
      DB.prepare(
        `UPDATE transaction_sources SET external_id = NULL
          WHERE profile_id = ? AND status = ? AND id IN (SELECT value FROM json_each(?))`
      ).bind(pid, claim, ids),
      ...storedReads.flatMap(({ link, kept }) => linkGroup(link, kept, guard)),
      ...sourceUpdateGroups(guard).flat(),
    ];
    const rowsAt = statements.length;
    statements.push(
      ...rowStatementsOf(guard).flat(),
      ...checkMoves.map((move) =>
        DB.prepare(
          `UPDATE account_anchors
              SET balance = ROUND(balance + ?, 2),
                  rows_at_save = CASE WHEN rows_at_save IS NULL THEN NULL
                                      ELSE MAX(0, rows_at_save + ?) END,
                  updated_at = datetime('now')
            WHERE id = ? AND profile_id = ? AND source = 'you' AND ${guard.sql}`
        ).bind(move.change, move.rows, move.anchor_id, pid, ...guard.binds)
      ),
      DB.prepare(
        `DELETE FROM transfer_reviews
          WHERE profile_id = ? AND kind = 'checked_period'
            AND first_source_id IN (SELECT value FROM json_each(?)) AND ${guard.sql}`
      ).bind(pid, ids, ...guard.binds),
      DB.prepare(
        `DELETE FROM transaction_sources
          WHERE profile_id = ? AND status = ? AND id IN (SELECT value FROM json_each(?))`
      ).bind(pid, claim, ids)
    );
    const results = await DB.batch(statements);
    if (!landed(results, statements.length - 1)) return null;
    return results.slice(rowsAt, rowsAt + 2 * plan.rows.length);
  };
  let inserted: D1Result[];
  if (release) {
    // Import anyway: the stored rows its links change, the rows, the checks' moves and the end of
    // the wait land in one batch (releaseWrite), or nothing does.
    const written = await releaseWrite();
    if (written === null) {
      const stillHeld = await db.first<{ n: number }>(
        DB,
        `SELECT COUNT(*) AS n FROM transaction_sources
          WHERE profile_id = ? AND status = 'held' AND id IN (SELECT value FROM json_each(?))`,
        pid,
        JSON.stringify(releasing)
      );
      return Number(stillHeld?.n ?? 0) < releasing.length
        ? { status: 409, body: { error: IMPORT_PLAN.notWaiting, code: NOT_WAITING } }
        : { status: 409, body: { error: ROW_GUARD_MESSAGES.changed } };
    }
    inserted = written;
  } else {
    inserted = await db.batchInGroups(DB, rowStatementsOf(rowsStillAsRead([], pid)));
  }
  const imported = plan.rows.length;
  // The transaction and source each planned row became, by the row's index.
  const insertedByIndex = new Map<number, { transactionId: number; sourceId: number }>();
  plan.rows.forEach((r, i) => {
    const transactionId = Number(inserted[2 * i]?.meta?.last_row_id);
    const sourceId = Number(inserted[2 * i + 1]?.meta?.last_row_id);
    if (transactionId > 0 && sourceId > 0) {
      insertedByIndex.set(r.index, { transactionId, sourceId });
    }
  });
  const idsOf = (ref: LinkRowRef): { transactionId: number; sourceId: number } | null =>
    'index' in ref ? (insertedByIndex.get(ref.index) ?? null) : ref;
  // The links into this import's own rows: no guard, as those rows landed in this request.
  await db.batchInGroups(
    DB,
    plan.links.flatMap((link) => {
      if (link.update) return [];
      const kept = idsOf(link.kept);
      return kept ? [linkGroup(link, kept, rowsStillAsRead([], pid))] : [];
    })
  );

  // The pairs that wait for a person: both rows imported as they are. A waiting item has one row.
  const reviewStatements: D1PreparedStatement[][] = [];
  for (const review of plan.reviews) {
    const first = idsOf(review.first);
    if (!first) continue;
    if (review.second === null) {
      reviewStatements.push([
        DB.prepare(
          `INSERT INTO transfer_reviews (profile_id, kind, status, first_transaction_id,
                first_source_id, pair_key, proposed_from_account_id, proposed_to_account_id,
                proposed_amount, proposed_currency, proposed_date, proposed_transfer_date,
                proposed_description, reason, detail)
              VALUES (?, 'waiting', 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(profile_id, pair_key) DO NOTHING`
        ).bind(
          pid,
          first.transactionId,
          first.sourceId,
          waitingPairKey(first.sourceId),
          accountIdOf(review.proposal.from),
          accountIdOf(review.proposal.to),
          review.proposal.amount,
          review.proposal.currency,
          review.proposal.date,
          review.proposal.transferDate,
          review.proposal.description,
          review.reason,
          detailOf(review.detail)
        ),
      ]);
      continue;
    }
    const second = idsOf(review.second);
    if (!second) continue;
    reviewStatements.push([
      DB.prepare(
        `INSERT INTO transfer_reviews (profile_id, kind, status, first_transaction_id,
              first_source_id, second_transaction_id, second_source_id, pair_key,
              proposed_from_account_id, proposed_to_account_id, proposed_amount,
              proposed_currency, proposed_date, proposed_transfer_date, proposed_description,
              reason, detail)
            VALUES (?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(profile_id, pair_key) DO NOTHING`
      ).bind(
        pid,
        review.kind,
        first.transactionId,
        first.sourceId,
        second.transactionId,
        second.sourceId,
        transferPairKey(first.sourceId, second.sourceId),
        accountIdOf(review.proposal.from),
        accountIdOf(review.proposal.to),
        review.proposal.amount,
        review.proposal.currency,
        review.proposal.date,
        review.proposal.transferDate,
        review.proposal.description,
        review.reason,
        detailOf(review.detail)
      ),
    ]);
  }
  await db.batchInGroups(DB, reviewStatements);

  // Recompute balances for ALL the profile's accounts (preserves the original's self-healing pass),
  // via the shared recompute routine (also used by POST /api/accounts/recompute-balances) so the
  // two never diverge.
  await recomputeBalancesForAccounts(DB, [...accountIdByKey.values()]);

  // Rows dated inside a checked period wait at the check (L4a): each keeps its source as held,
  // with no transaction, and a checked_period item names it. The item reads the source's id with
  // last_insert_rowid() in the same batch, for its key too (checkedPeriodPairKey).
  const readingInput = {
    categoryTypes: input.categoryTypes,
    pickedCategoryTypes: input.pickedCategoryTypes,
    accountTypes: input.accountTypes,
    approvedCategories: input.approvedCategories,
    handling: plan.handling,
    defaultCurrency,
    statement: Boolean(source.statement),
    statementAccounts: Array.isArray(input.statementAccounts)
      ? (input.statementAccounts as unknown[])
      : null,
    categoryGuesses: Array.isArray(input.categoryGuesses)
      ? (input.categoryGuesses as unknown[])
      : null,
    statementBanks: Array.isArray(input.statementBanks)
      ? (input.statementBanks as unknown[])
      : null,
  };
  const heldResults = await db.batchInGroups(
    DB,
    plan.checkedPeriod.map((held) => {
      const item = checkedPeriodItemFields(held, readingOf(held, readingInput), accountNameOf);
      return [
        DB.prepare(
          `INSERT INTO transaction_sources (profile_id, transaction_id, side, kind, source_ref,
              external_id, posted_date, raw_amount, raw_currency, raw_description, raw_account,
              raw_counterparty, raw_type, raw_category, raw_row, raw_fingerprint, occurrence, state,
              status, import_id, row_number)
            VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'held', ?, ?)`
        ).bind(
          pid,
          held.source.side,
          source.kind,
          source.ref,
          held.source.externalId,
          held.source.postedDate,
          held.source.rawAmount,
          held.source.rawCurrency,
          held.source.rawDescription,
          held.source.rawAccount,
          held.source.rawCounterparty,
          held.source.rawType,
          held.source.rawCategory,
          held.source.rawRow,
          held.source.rawFingerprint,
          held.source.occurrence,
          held.source.state,
          importId,
          held.source.rowNumber
        ),
        DB.prepare(
          `INSERT INTO transfer_reviews (profile_id, kind, status, first_transaction_id,
              first_source_id, pair_key, proposed_from_account_id, proposed_to_account_id,
              proposed_amount, proposed_currency, proposed_date, proposed_transfer_date,
              proposed_description, reason, detail)
            VALUES (?, ?, 'open', NULL, last_insert_rowid(), 'checked:' || last_insert_rowid(),
              ?, ?, ?, ?, ?, NULL, ?, ?, ?)
            ON CONFLICT(profile_id, pair_key) DO NOTHING`
        ).bind(
          pid,
          item.kind,
          item.proposed_from_account_id,
          item.proposed_to_account_id,
          item.proposed_amount,
          item.proposed_currency,
          item.proposed_date,
          item.proposed_description,
          item.reason,
          item.detail
        ),
      ];
    })
  );
  const heldSourceIds = plan.checkedPeriod
    .map((_, i) => Number(heldResults[2 * i]?.meta?.last_row_id))
    .filter((id) => id > 0);
  const waitingItems =
    heldSourceIds.length === 0
      ? []
      : await db.all<TransferReviewRow>(
          DB,
          `SELECT * FROM transfer_reviews
            WHERE profile_id = ? AND kind = 'checked_period'
              AND first_source_id IN (SELECT value FROM json_each(?))`,
          pid,
          JSON.stringify(heldSourceIds)
        );

  // Last, and soft: a row whose category the person or their sheet gave, and that a remembered
  // word would have put elsewhere, stops that word. The app's own filings say nothing either way.
  // Everything above is stored by now, so a failure here is logged and the import answers as it is.
  const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
  await recordStopsSoftly(
    DB,
    pid,
    plan.rows.map((r) => {
      if (r.filedBy !== null || r.category === null) return null;
      const name = 'id' in r.category ? categoryNames.get(r.category.id) : r.category.make;
      return name === undefined ? null : chosenRow(r, { id: categoryIdOf(r.category), name });
    }),
    remembered
  );
  // What the review taught, after the rows and their stops, so a word taught here is never stopped
  // by this import: one batch, and the import stands if it fails (worker/src/teach.ts).
  const teachOutcome = await teachAfterImport(DB, pid, teachBody(plan.teaching, categoryIdOf));

  return {
    status: 200,
    body: {
      ...teachOutcome,
      imported,
      waiting_at_checks: checkedPeriodList(
        waitingItems,
        accountNameOf,
        waitingItems.length > 0 ? await waitingLedger(DB, pid, waitingItems) : null
      ),
      ...waitingOutcome,
      ...releaseChanges,
      skipped: plan.skipped.length,
      skipped_items: plan.skipped,
      warnings,
      issues: plan.issues,
      duplicates: plan.duplicates.length,
      duplicate_indices: plan.duplicates,
      ...sourceOutcome,
      ...linkOutcome,
      handling: plan.handling,
      new_categories: plan.newCategories,
      new_accounts: newAccounts,
      new_people: plan.people.map((p) => p.name),
      unnamed_loan_rows: plan.unnamedLoanRows,
      without_category: plan.withoutCategory,
      accounts_created: plan.accounts.length,
      categories_created: plan.categories.length,
      people_created: createdPeopleNames.length,
      created_accounts: newAccounts,
      created_categories: plan.categories.map((c) => c.name),
      created_people: createdPeopleNames,
      message: `Successfully imported ${imported} transactions`,
    },
  };
}

// ── POST /api/import/execute — insert transactions from a parsed JSON `rows` ──
importRoutes.post('/api/import/execute', requireAuth, async (c) => {
  const rl = await enforce(c, `import:${c.get('userId')}`, 30, 300);
  if (rl) return rl;
  const pid = await getProfileId(c);
  const b = (await c.req.json()) as Record<string, any>;
  const importId = typeof b.importId === 'string' && b.importId ? b.importId : null;
  const { status, body } = await executeImport(c.env.DB, pid, {
    rows: b.rows,
    mapping: b.mapping,
    categoryTypes: b.categoryTypes,
    pickedCategoryTypes: b.pickedCategoryTypes,
    accountTypes: b.accountTypes,
    accountBalances: b.accountBalances,
    accountBalanceDates: b.accountBalanceDates,
    importId,
    // The Import page names the connection the rows came from (importPageSourceOf), the line each
    // bank row was read from, and each row's occurrence among its file's identical lines.
    source: importPageSourceOf(b.source),
    sourceRows: b.sourceRows,
    occurrences: b.occurrences,
    statementAccounts: b.statementAccounts,
    statementBanks: b.statementBanks,
    statementFiles: b.statementFiles,
    categoryGuesses: b.categoryGuesses,
    categoryChoices: b.categoryChoices,
    teach: b.remember,
    dryRun: Boolean(b.dry_run ?? b.dryRun),
    approvedCategories: b.approvedCategories ?? b.createCategories,
    defaultCurrency: b.defaultCurrency,
    today: localToday(c),
    timeZone: requestTimeZone(c),
    handling: readImportHandling(b.handling),
    joins: b.joins,
    edits: b.edits,
  });
  return c.json(body, status as 200);
});
