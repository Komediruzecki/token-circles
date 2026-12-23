/**
 * Rows an import holds at a balance check (L4a). An import row with an effect inside a checked
 * period (shared/balanceAnchors.ts insideCheckedPeriod) would change that check, so it is not
 * imported. It waits at the check: its source is kept with status `held` and no transaction, and
 * a review item of kind `checked_period` names that source. The person then chooses:
 *
 *   - Import anyway: the row is planned again against the data of the day, links included, by the
 *     import executor of each runtime, under the soft lock: the first try answers 409 with the
 *     check change in the soft lock's words, and the confirmed one imports it.
 *   - Skip: its source becomes a deleted row's tombstone (minimalTombstone), so later imports skip
 *     it and "Deleted rows your imports skip" lists it, where Import again lets it back.
 *
 * Source matching finds a held source as it finds any other, so a row waits once however often
 * its file comes in again. Undoing the import, Delete all transactions and clearing or deleting
 * the profile remove held sources and their items with the import's other sources and items.
 *
 * "Waiting at a balance check" names these rows in the app and the API, apart from L2b's held
 * sub-account rows (Sub-account moves, review kind `waiting`), which are imported.
 */
import { anchorsInOrder, checkDayLabel, rowEffects } from './balanceAnchors';
import { addDays } from './calendarMonths';
import { readCategoryChoice } from './filing/planFiling';
import { LOOK_ALIKE_DAYS } from './lookAlikes';
import { isCalendarDate } from './transactionSchema';
import type { AnchorLike, AnchorMove, LedgerRow, RowEffect } from './balanceAnchors';
import type {
  AccountRef,
  ImportHandling,
  ImportPlan,
  ImportRowFields,
  PlannedCheckedRow,
} from './importPlan';
import type { CategoryChoice } from './filing/planFiling';
import type { Checked, FieldErrors } from './refusal';
import type { TransferReviewRow } from './transferReviews';
import { asksAbout, fallbackTwins, twinStillThere } from './waitingQuestion';
import type { WaitingAccountView, WaitingStoredRow } from './waitingQuestion';

/** The review kind of a row waiting at a balance check. */
export const CHECKED_PERIOD_KIND = 'checked_period';

/** The status of a waiting row's source: kept, with no transaction. */
export const HELD_SOURCE_STATUS = 'held';

/** The code Import anyway answers when another request ended the rows' wait first. */
export const NOT_WAITING = 'not_waiting';

/** How many items one request may name. */
export const MAX_CHECKED_PERIOD_IDS = 5000;

/** How many rows one write of Import anyway takes. A longer list goes in parts, each whole. */
export const RELEASED_AT_ONCE = 500;

/** The pair key of a waiting row's item: its source id, which no other kind's key can equal. */
export function checkedPeriodPairKey(sourceId: number): string {
  return `checked:${sourceId}`;
}

/** Whether a review item names one row and no second source: a waiting or a held row's item. */
export function namesOneRow(review: { kind?: unknown; second_source_id?: unknown }): boolean {
  return (
    (review.kind === 'waiting' || review.kind === CHECKED_PERIOD_KIND) &&
    (review.second_source_id === null || review.second_source_id === undefined)
  );
}

/** How an import read a waiting row, so Import anyway reads it alike. */
export interface CheckedPeriodReading {
  /** The Category type pills of the names the row uses. */
  categoryTypes: Record<string, unknown> | null;
  pickedCategoryTypes: string[] | null;
  accountTypes: Record<string, unknown> | null;
  /** The approved new category names the row uses; null when every new category was made. */
  approvedCategories: string[] | null;
  handling: ImportHandling | null;
  defaultCurrency: string;
  /** A bank statement's row: its statement's account and bank. */
  statement: boolean;
  statementAccount: string | null;
  statementBank: string | null;
  /** The category the keyword rules gave the row (planImport `categoryGuesses`). */
  categoryGuess: string | null;
  /** The category the person picked for it, by name (planImport `categoryChoices`). */
  categoryChoice: CategoryChoice | null;
  /** The account a row with none of its own books to (local-first's one-account file). */
  defaultAccountId: number | null;
}

/** What a waiting row's item keeps in `detail`. */
export interface CheckedPeriodDetail {
  /** The checks it waits at: the anchor of each checked period it would change. */
  checks: Array<{ account_id: number; as_of_date: string }>;
  /** The row's cells by field, as the mapping read them. */
  row: ImportRowFields;
  reading: CheckedPeriodReading;
  /**
   * The row's value in the profile's base currency, which every balance is kept in: null when the
   * row is in another currency and gave no Amount (local). Items held by 6.0.x lack it.
   */
  amount_local?: number | null;
  /**
   * The transaction already in the app this row may be (shared/waitingQuestion.ts heldRowTwins),
   * or null when the import found none. Items held by 6.0.x lack it.
   */
  twin?: number | null;
}

const IMPORT_FIELDS = [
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
] as const;

/** The column each field is sent in when a waiting row is imported again: its place here. */
export const REPLAY_MAPPING: Record<string, number> = Object.fromEntries(
  IMPORT_FIELDS.map((field, index) => [field, index])
);

/** A waiting row's cells as one row of the replay's sheet, in REPLAY_MAPPING's order. */
export function replayCells(row: ImportRowFields): unknown[] {
  return IMPORT_FIELDS.map((field) => row[field] ?? '');
}

const keyOf = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim().toLowerCase() : '';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** The entries of `record` whose name is one of `names`, compared without case. */
function onlyNames(record: unknown, names: ReadonlySet<string>): Record<string, unknown> | null {
  const given = asRecord(record);
  if (!given) return null;
  const kept = Object.entries(given).filter(([name]) => names.has(keyOf(name)));
  return kept.length > 0 ? Object.fromEntries(kept) : null;
}

function onlyListed(list: unknown, names: ReadonlySet<string>): string[] | null {
  if (!Array.isArray(list)) return null;
  return list.filter((name): name is string => typeof name === 'string' && names.has(keyOf(name)));
}

/** What an import knew when it read its rows, for the reading of each row that waits. */
export interface ImportReadingInput {
  categoryTypes?: unknown;
  pickedCategoryTypes?: unknown;
  accountTypes?: unknown;
  approvedCategories?: unknown;
  handling: ImportHandling | null;
  defaultCurrency: string;
  statement: boolean;
  statementAccounts?: ReadonlyArray<unknown> | null;
  statementBanks?: ReadonlyArray<unknown> | null;
  categoryGuesses?: ReadonlyArray<unknown> | null;
  defaultAccountId?: number | null;
}

/** How a waiting row was read: the import's settings for the names the row uses, and no more. */
export function readingOf(
  planned: PlannedCheckedRow,
  input: ImportReadingInput
): CheckedPeriodReading {
  const statementAccount = input.statementAccounts?.[planned.index];
  const statementBank = input.statementBanks?.[planned.index];
  const categoryGuess = input.categoryGuesses?.[planned.index];
  const names = new Set(
    [planned.row.category, planned.row.means_of_payment, statementAccount]
      .map(keyOf)
      .filter((name) => name !== '')
  );
  const approved = input.approvedCategories;
  return {
    categoryTypes: onlyNames(input.categoryTypes, names),
    pickedCategoryTypes: onlyListed(input.pickedCategoryTypes, names),
    accountTypes: onlyNames(input.accountTypes, names),
    approvedCategories:
      approved === undefined || approved === null ? null : (onlyListed(approved, names) ?? []),
    handling: input.handling,
    defaultCurrency: input.defaultCurrency,
    statement: input.statement,
    statementAccount: typeof statementAccount === 'string' ? statementAccount : null,
    statementBank: typeof statementBank === 'string' ? statementBank : null,
    categoryGuess: typeof categoryGuess === 'string' ? categoryGuess : null,
    categoryChoice: planned.choice,
    defaultAccountId: input.defaultAccountId ?? null,
  };
}

/** A waiting row's item, but its source, the profile and the times. */
export interface CheckedPeriodItemFields {
  kind: typeof CHECKED_PERIOD_KIND;
  status: 'open';
  proposed_from_account_id: number | null;
  proposed_to_account_id: number | null;
  proposed_amount: number;
  proposed_currency: string;
  proposed_date: string;
  proposed_transfer_date: null;
  proposed_description: string;
  reason: string;
  detail: string;
}

/**
 * The item a waiting row gets. Its proposal is the row as the import read it: the account money
 * leaves (an expense's, a transfer's first) and the one it reaches (an income's, a transfer's
 * second). `accountName` names the accounts in the reason.
 */
export function checkedPeriodItemFields(
  planned: PlannedCheckedRow,
  reading: CheckedPeriodReading,
  accountName: (id: number | null) => string | null
): CheckedPeriodItemFields {
  const from = planned.type === 'income' ? null : planned.accountId;
  const to =
    planned.type === 'income'
      ? (planned.accountId ?? planned.transferAccountId)
      : planned.type === 'transfer'
        ? planned.transferAccountId
        : null;
  const detail: CheckedPeriodDetail = {
    checks: planned.checks,
    row: planned.row,
    reading,
    amount_local: planned.amountLocal,
    twin: planned.twin,
  };
  return {
    kind: CHECKED_PERIOD_KIND,
    status: 'open',
    proposed_from_account_id: from,
    proposed_to_account_id: to,
    proposed_amount: Math.abs(planned.amount),
    proposed_currency: planned.currency,
    proposed_date: planned.date,
    proposed_transfer_date: null,
    proposed_description: planned.description,
    reason: checkedPeriodReason(planned.checks, accountName),
    detail: JSON.stringify(detail),
  };
}

/** A stored item's detail, read leniently: an unreadable one waits at no check. */
export function readCheckedPeriodDetail(raw: unknown): CheckedPeriodDetail {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }
  const given = asRecord(parsed) ?? {};
  const checks = Array.isArray(given.checks)
    ? given.checks.flatMap((check) => {
        const c = asRecord(check);
        const accountId = Number(c?.account_id);
        const day = c?.as_of_date;
        return Number.isSafeInteger(accountId) && accountId > 0 && typeof day === 'string'
          ? [{ account_id: accountId, as_of_date: day }]
          : [];
      })
    : [];
  const reading = asRecord(given.reading) ?? {};
  const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
  const list = (value: unknown): string[] | null =>
    Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : null;
  const defaultAccountId = Number(reading.defaultAccountId);
  const twinId = Number(given.twin);
  return {
    ...(typeof given.amount_local === 'number' && Number.isFinite(given.amount_local)
      ? { amount_local: given.amount_local }
      : given.amount_local === null
        ? { amount_local: null }
        : {}),
    ...(given.twin === null
      ? { twin: null }
      : Number.isSafeInteger(twinId) && twinId > 0
        ? { twin: twinId }
        : {}),
    checks,
    row: (asRecord(given.row) ?? {}) as ImportRowFields,
    reading: {
      categoryTypes: asRecord(reading.categoryTypes),
      pickedCategoryTypes: list(reading.pickedCategoryTypes),
      accountTypes: asRecord(reading.accountTypes),
      approvedCategories: list(reading.approvedCategories),
      handling: (asRecord(reading.handling) as ImportHandling | null) ?? null,
      defaultCurrency: text(reading.defaultCurrency) ?? '',
      statement: reading.statement === true,
      statementAccount: text(reading.statementAccount),
      statementBank: text(reading.statementBank),
      categoryGuess: text(reading.categoryGuess),
      categoryChoice: readCategoryChoice(reading.categoryChoice),
      defaultAccountId:
        Number.isSafeInteger(defaultAccountId) && defaultAccountId > 0 ? defaultAccountId : null,
    },
  };
}

/**
 * A restored item's detail, its accounts moved to the restored ids (Worker backups; local-first
 * keeps its account ids, so `accountMap` is null there), and its twin to the restored transaction,
 * or none when the file lacks it.
 */
export function remapCheckedPeriodDetail(
  raw: unknown,
  accountMap: Map<number, number> | null,
  transactionMap: ReadonlyMap<number, number> = new Map()
): string {
  const detail = readCheckedPeriodDetail(raw);
  const moved = (id: number | null) =>
    id === null ? null : accountMap === null ? id : (accountMap.get(id) ?? null);
  return JSON.stringify({
    ...detail,
    ...(typeof detail.twin === 'number' ? { twin: transactionMap.get(detail.twin) ?? null } : {}),
    checks: detail.checks.flatMap((check) => {
      const id = moved(check.account_id);
      return id === null ? [] : [{ ...check, account_id: id }];
    }),
    reading: { ...detail.reading, defaultAccountId: moved(detail.reading.defaultAccountId) },
  } satisfies CheckedPeriodDetail);
}

/** The pieces of a replay's request that differ from row to row of one import. */
export interface ReplayRow {
  cells: unknown[];
  /** The source's own line, so the row keeps its raw fingerprint and raw_row. */
  sourceRow: unknown;
  occurrence: number | null;
  statementAccount: string | null;
  statementBank: string | null;
  categoryGuess: string | null;
  categoryChoice: CategoryChoice | null;
}

/** A waiting row's held source, as a replay reads it. */
export interface HeldSource {
  id: number;
  import_id: string | null;
  kind: string | null;
  source_ref: string | null;
  raw_row: string | null;
  occurrence: number | null;
}

/** One waiting row ready to import again: its item, its source and its stored reading. */
export interface ReplayItem {
  review: TransferReviewRow;
  source: HeldSource;
  detail: CheckedPeriodDetail;
}

/**
 * The waiting rows to import again in one run of the executor: those of one import read with the
 * same settings, in the order they were sent. Each group is one import request.
 */
export function replayGroups(items: readonly ReplayItem[]): ReplayItem[][] {
  const groups = new Map<string, ReplayItem[]>();
  for (const item of items) {
    const { reading } = item.detail;
    const key = JSON.stringify([
      item.source.import_id,
      item.source.kind,
      item.source.source_ref,
      reading.categoryTypes,
      reading.pickedCategoryTypes,
      reading.accountTypes,
      reading.approvedCategories,
      reading.handling,
      reading.defaultCurrency,
      reading.statement,
      reading.defaultAccountId,
    ]);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.values()].flatMap((group) => {
    const parts: ReplayItem[][] = [];
    for (let at = 0; at < group.length; at += RELEASED_AT_ONCE) {
      parts.push(group.slice(at, at + RELEASED_AT_ONCE));
    }
    return parts;
  });
}

/** A replay group's rows, as the executor's request carries them. */
export function replayRows(group: readonly ReplayItem[]): ReplayRow[] {
  return group.map(({ source, detail }) => {
    let sourceRow: unknown = null;
    if (typeof source.raw_row === 'string') {
      try {
        sourceRow = JSON.parse(source.raw_row);
      } catch {
        sourceRow = null;
      }
    }
    return {
      cells: replayCells(detail.row),
      sourceRow,
      occurrence: typeof source.occurrence === 'number' ? source.occurrence : null,
      statementAccount: detail.reading.statementAccount,
      statementBank: detail.reading.statementBank,
      categoryGuess: detail.reading.categoryGuess,
      categoryChoice: detail.reading.categoryChoice,
    };
  });
}

/**
 * What an import plan changes in the balances: the effects of its rows (`after`), and of each
 * stored row it changes (a link into it, a pending row that booked) before and after. Rows of an
 * account the import creates move no anchor and are left out. The soft lock reads it before
 * Import anyway writes (checkChangeRefusal).
 */
export function planEffects(
  plan: Pick<ImportPlan, 'rows' | 'links' | 'sourceUpdates'>,
  stored: ReadonlyMap<number, LedgerRow>
): { before: RowEffect[]; after: RowEffect[] } {
  const idOf = (ref: AccountRef | null): number | null =>
    ref !== null && 'id' in ref ? ref.id : null;
  const before: RowEffect[] = [];
  const after: RowEffect[] = [];
  for (const row of plan.rows) {
    after.push(
      ...rowEffects({
        type: row.type,
        amount: row.amount,
        amount_local: row.amountLocal,
        account_id: idOf(row.account),
        transfer_account_id: idOf(row.transferAccount),
        date: row.date,
        transfer_date: row.transferDate,
      })
    );
  }
  for (const link of plan.links) {
    if (!link.update) continue;
    const row = stored.get(link.update.id);
    if (!row) continue;
    before.push(...rowEffects(row));
    after.push(
      ...rowEffects({
        ...row,
        type: 'transfer',
        account_id: idOf(link.update.account),
        transfer_account_id: idOf(link.update.transferAccount),
        date: link.update.date,
        transfer_date: link.update.transferDate,
      })
    );
  }
  for (const update of plan.sourceUpdates) {
    const row = update.transaction ? stored.get(update.transaction.id) : undefined;
    if (!row || !update.transaction) continue;
    before.push(...rowEffects(row));
    after.push(
      ...rowEffects({
        ...row,
        date: update.transaction.date,
        amount: update.transaction.amount,
        amount_local: update.transaction.amountLocal,
      })
    );
  }
  return { before, after };
}

// ---- Requests ---------------------------------------------------------------------------------

/** Which waiting rows a request acts on: the ones named, or those of an account or one check. */
export interface CheckedPeriodRequest {
  ids: number[] | null;
  accountId: number | null;
  asOfDate: string | null;
  dryRun: boolean;
  confirm: boolean;
  /**
   * What Import anyway does to the checks the rows are dated in: `keep` them as they are (the
   * soft lock asks first, as an edit there would), or `move` them with the rows, so no
   * difference changes (shared/balanceAnchors.ts planCheckMove). `keep` when the request sends
   * none.
   */
  check: 'keep' | 'move';
}

export const CHECKED_PERIOD_MESSAGES = {
  choose: 'Name the rows by id, or give an account_id, with an as_of_date for one check.',
  ids: `Send between 1 and ${MAX_CHECKED_PERIOD_IDS} ids, each a whole number.`,
  account: 'Give the account as its id, a whole number.',
  asOfDate: 'Give the check day as a real date, written like 2026-10-14, with its account_id.',
  notFound: (id: number) => `No row waits at a balance check with id ${id}.`,
  notOpen: (id: number) => `Row ${id} no longer waits at a balance check.`,
  check: "Send check as 'keep' or 'move', or leave it out to keep the checks.",
  decideHere:
    'This row waits at a balance check: choose Import anyway or Skip for it, not a transfer decision.',
} as const;

/** Reads a list, Import anyway or Skip request (query values arrive as strings). */
export function readCheckedPeriodRequest(body: unknown): Checked<CheckedPeriodRequest> {
  const given = asRecord(body) ?? {};
  const fields: FieldErrors = {};
  let ids: number[] | null = null;
  if (given.ids !== undefined && given.ids !== null) {
    const list = Array.isArray(given.ids) ? given.ids.map(Number) : [];
    if (
      list.length === 0 ||
      list.length > MAX_CHECKED_PERIOD_IDS ||
      list.some((id) => !Number.isSafeInteger(id) || id <= 0)
    ) {
      fields.ids = CHECKED_PERIOD_MESSAGES.ids;
    } else {
      ids = [...new Set(list)];
    }
  }
  let accountId: number | null = null;
  const rawAccount = given.account_id ?? given.accountId;
  if (rawAccount !== undefined && rawAccount !== null && rawAccount !== '') {
    const id = Number(rawAccount);
    if (!Number.isSafeInteger(id) || id <= 0) fields.account_id = CHECKED_PERIOD_MESSAGES.account;
    else accountId = id;
  }
  let asOfDate: string | null = null;
  const rawDay = given.as_of_date ?? given.asOfDate;
  if (rawDay !== undefined && rawDay !== null && rawDay !== '') {
    if (typeof rawDay !== 'string' || !isCalendarDate(rawDay) || rawAccount === undefined) {
      fields.as_of_date = CHECKED_PERIOD_MESSAGES.asOfDate;
    } else {
      asOfDate = rawDay;
    }
  }
  let check: CheckedPeriodRequest['check'] = 'keep';
  if (given.check !== undefined && given.check !== null && given.check !== '') {
    if (given.check === 'keep' || given.check === 'move') check = given.check;
    else fields.check = CHECKED_PERIOD_MESSAGES.check;
  }
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  if ((ids === null) === (accountId === null)) {
    return { ok: false, fields: { ids: CHECKED_PERIOD_MESSAGES.choose } };
  }
  const flag = (value: unknown) => value === true || value === 'true' || value === 1;
  return {
    ok: true,
    value: {
      ids,
      accountId,
      asOfDate,
      dryRun: flag(given.dryRun ?? given.dry_run),
      confirm: flag(given.confirmCheckChange),
      check,
    },
  };
}

/** The open waiting items a request names, in the order they were stored. */
export function chosenItems(
  open: readonly TransferReviewRow[],
  request: Pick<CheckedPeriodRequest, 'ids' | 'accountId' | 'asOfDate'>
): TransferReviewRow[] {
  return open.filter((review) => {
    if (review.kind !== CHECKED_PERIOD_KIND || review.status !== 'open') return false;
    if (request.ids !== null) return request.ids.includes(review.id);
    return readCheckedPeriodDetail(review.detail).checks.some(
      (check) =>
        check.account_id === request.accountId &&
        (request.asOfDate === null || check.as_of_date === request.asOfDate)
    );
  });
}

// ---- What the person reads ---------------------------------------------------------------------

/** The reason a waiting row's item gives: the check it would change, named as the app names it. */
export function checkedPeriodReason(
  checks: ReadonlyArray<{ account_id: number; as_of_date: string }>,
  accountName: (id: number | null) => string | null
): string {
  const [first] = checks;
  if (!first) return 'This row is dated inside a balance check, so importing it would change it.';
  const name = accountName(first.account_id);
  const where = name ? ` on ${name}` : '';
  return `This row is dated inside your ${checkDayLabel(first.as_of_date)} check${where}, so importing it would change that check.`;
}

/** "3 rows wait at your 14 Oct 2026 check on Everyday." */
export function waitingAtCheckLine(rows: number, asOfDate: string, account: string | null): string {
  const what = rows === 1 ? '1 row waits' : `${rows} rows wait`;
  const where = account ? ` on ${account}` : '';
  return `${what} at your ${checkDayLabel(asOfDate)} check${where}.`;
}

/** Before an import: "3 rows will wait at your 14 Oct 2026 check on Everyday, for you to import or skip." */
export function willWaitAtCheckLine(
  check: { rows: number; as_of_date: string; account: string | null },
  [one, many]: readonly [string, string] = ['row', 'rows']
): string {
  const what = `${check.rows} ${check.rows === 1 ? one : many}`;
  const where = check.account ? ` on ${check.account}` : '';
  return `${what} will wait at your ${checkDayLabel(check.as_of_date)} check${where}, for you to import or skip.`;
}

/** One waiting row as the lists show it. */
export interface CheckedPeriodItemView {
  id: number;
  source_id: number | null;
  date: string;
  description: string;
  amount: number;
  currency: string;
  from_account_id: number | null;
  from_account: string | null;
  to_account_id: number | null;
  to_account: string | null;
  reason: string;
  checks: Array<{ account_id: number; account: string | null; as_of_date: string }>;
  created_at: string;
  /**
   * A transaction already in the app this row may be (shared/waitingQuestion.ts), while it is
   * still there with the row's amount. Null when there is none.
   */
  twin: { transaction_id: number; date: string; description: string } | null;
  /**
   * What the row does to the balance of the account it waits at, once in, in that account's
   * money: null when it waits at the checks of two accounts, or its value there isn't known.
   */
  effect: number | null;
}

/** The rows that wait at one check, with the line that counts them. */
export interface CheckedPeriodGroup {
  account_id: number;
  account: string | null;
  as_of_date: string;
  rows: number;
  message: string;
  item_ids: number[];
}

export interface CheckedPeriodList {
  total: number;
  items: CheckedPeriodItemView[];
  checks: CheckedPeriodGroup[];
  /** Each account with rows waiting at its checks: what the question asks about it. */
  accounts: WaitingAccountView[];
}

/** What a runtime reads beside the items, for the accounts' figures and the rows' twins. */
export interface WaitingLedger {
  accounts: ReadonlyArray<{
    id: number;
    name?: string | null;
    type?: unknown;
    balance?: number | null;
    currency?: string | null;
  }>;
  /** The anchors of those accounts. */
  anchors: readonly AnchorLike[];
  /** The stored rows waitingReads names: the twins, and the rows near items held by 6.0.x. */
  transactions: readonly WaitingStoredRow[];
}

/** What to read for a list's ledger: the twins by id, and the rows near items that kept none. */
export interface WaitingReads {
  twinIds: number[];
  accountIds: number[];
  /** The days the rows near 6.0.x items fall between, or null when none is needed. */
  near: { from: string; to: string; accountIds: number[] } | null;
}

export function waitingReads(reviews: readonly TransferReviewRow[]): WaitingReads {
  const twinIds = new Set<number>();
  const accountIds = new Set<number>();
  const nearAccounts = new Set<number>();
  let from: string | null = null;
  let to: string | null = null;
  for (const review of reviews) {
    if (review.kind !== CHECKED_PERIOD_KIND || review.status !== 'open') continue;
    const detail = readCheckedPeriodDetail(review.detail);
    for (const check of detail.checks) accountIds.add(check.account_id);
    if (typeof detail.twin === 'number') twinIds.add(detail.twin);
    if (detail.twin !== undefined) continue;
    const day = String(review.proposed_date ?? '');
    if (!isCalendarDate(day)) continue;
    for (const id of [review.proposed_from_account_id, review.proposed_to_account_id]) {
      if (typeof id === 'number') nearAccounts.add(id);
    }
    const low = addDays(day, -LOOK_ALIKE_DAYS);
    const high = addDays(day, LOOK_ALIKE_DAYS);
    if (from === null || low < from) from = low;
    if (to === null || high > to) to = high;
  }
  return {
    twinIds: [...twinIds],
    accountIds: [...accountIds],
    near:
      from !== null && to !== null && nearAccounts.size > 0
        ? { from, to, accountIds: [...nearAccounts] }
        : null,
  };
}

const blankCell = (value: unknown): boolean =>
  value === undefined || value === null || String(value).trim() === '';

/**
 * What a waiting row does to the account it waits at, in that account's money: its base value
 * when the row is in the account's currency, or when it gave its Amount (local). Null when it
 * waits at two accounts, or neither holds.
 */
function effectOf(
  review: TransferReviewRow,
  detail: CheckedPeriodDetail,
  accountCurrency: (id: number) => string
): number | null {
  const accounts = [...new Set(detail.checks.map((check) => check.account_id))];
  if (accounts.length !== 1) return null;
  const [account] = accounts as [number];
  const sign =
    review.proposed_from_account_id === account
      ? -1
      : review.proposed_to_account_id === account
        ? 1
        : 0;
  if (sign === 0) return null;
  const amount = Math.abs(Number(review.proposed_amount) || 0);
  const currency = String(review.proposed_currency ?? '').toUpperCase();
  const own = accountCurrency(account) || detail.reading.defaultCurrency.toUpperCase();
  const local = typeof detail.amount_local === 'number' ? Math.abs(detail.amount_local) : null;
  let value: number | null = null;
  if (currency === own) value = local ?? amount;
  else if (local !== null && !blankCell(detail.row.amount_local)) value = local;
  return value === null ? null : Math.round(sign * value * 100) / 100;
}

/**
 * The waiting rows, oldest first, and the checks they wait at, by account and day. A row that
 * would change two checks (a transfer between two checked accounts) is counted at both.
 */
export function checkedPeriodList(
  reviews: readonly TransferReviewRow[],
  accountName: (id: number | null) => string | null,
  ledger: WaitingLedger | null = null
): CheckedPeriodList {
  const open = reviews
    .filter((review) => review.kind === CHECKED_PERIOD_KIND && review.status === 'open')
    .sort((a, b) =>
      a.proposed_date === b.proposed_date
        ? a.id - b.id
        : String(a.proposed_date) < String(b.proposed_date)
          ? -1
          : 1
    );
  const groups = new Map<string, CheckedPeriodGroup>();
  const accountsById = new Map((ledger?.accounts ?? []).map((a) => [a.id, a]));
  const accountCurrency = (id: number) =>
    String(accountsById.get(id)?.currency ?? '')
      .trim()
      .toUpperCase();
  const storedById = new Map((ledger?.transactions ?? []).map((row) => [row.id, row]));
  const details = new Map(
    open.map((review) => [review.id, readCheckedPeriodDetail(review.detail)])
  );
  // The twins items held by 6.0.x never kept: the same rule against the stored rows near them.
  const named = new Set(
    [...details.values()].flatMap((d) => (typeof d.twin === 'number' ? [d.twin] : []))
  );
  const older = open.filter((review) => details.get(review.id)!.twin === undefined);
  const fallback =
    ledger && older.length > 0
      ? fallbackTwins(
          older.map((review) => ({
            id: review.id,
            date: String(review.proposed_date ?? ''),
            description: String(review.proposed_description ?? ''),
            amount: Number(review.proposed_amount) || 0,
            currency: String(review.proposed_currency ?? ''),
            from_account_id: review.proposed_from_account_id,
            to_account_id: review.proposed_to_account_id,
          })),
          ledger.transactions,
          named
        )
      : new Map<number, WaitingStoredRow>();
  const items = open.map((review): CheckedPeriodItemView => {
    const detail = details.get(review.id)!;
    for (const check of detail.checks) {
      const key = `${check.account_id}\u0000${check.as_of_date}`;
      const group = groups.get(key) ?? {
        account_id: check.account_id,
        account: accountName(check.account_id),
        as_of_date: check.as_of_date,
        rows: 0,
        message: '',
        item_ids: [],
      };
      if (!group.item_ids.includes(review.id)) {
        group.item_ids.push(review.id);
        group.rows = group.item_ids.length;
      }
      groups.set(key, group);
    }
    return {
      id: review.id,
      source_id: review.first_source_id,
      date: String(review.proposed_date ?? ''),
      description: String(review.proposed_description ?? ''),
      amount: Number(review.proposed_amount) || 0,
      currency: String(review.proposed_currency ?? ''),
      from_account_id: review.proposed_from_account_id,
      from_account: accountName(review.proposed_from_account_id),
      to_account_id: review.proposed_to_account_id,
      to_account: accountName(review.proposed_to_account_id),
      reason: String(review.reason ?? ''),
      checks: detail.checks.map((check) => ({ ...check, account: accountName(check.account_id) })),
      created_at: String(review.created_at ?? ''),
      twin: twinView(
        review,
        typeof detail.twin === 'number' ? storedById.get(detail.twin) : fallback.get(review.id)
      ),
      effect: ledger ? effectOf(review, detail, accountCurrency) : null,
    };
  });
  const checks = [...groups.values()]
    .map((group) => ({
      ...group,
      message: waitingAtCheckLine(group.rows, group.as_of_date, group.account),
    }))
    .sort((a, b) =>
      a.as_of_date === b.as_of_date
        ? a.account_id - b.account_id
        : a.as_of_date < b.as_of_date
          ? -1
          : 1
    );
  return { total: items.length, items, checks, accounts: waitingAccounts(items, ledger) };
}

function twinView(
  review: TransferReviewRow,
  row: WaitingStoredRow | undefined
): CheckedPeriodItemView['twin'] {
  if (!twinStillThere({ amount: Number(review.proposed_amount) || 0 }, row)) return null;
  return { transaction_id: row.id, date: row.date, description: row.description };
}

/**
 * Each account the rows wait at, with its balance now and its checks on or after its earliest
 * waiting row's day, and whether the question is asked for them all (asksAbout).
 */
function waitingAccounts(
  items: readonly CheckedPeriodItemView[],
  ledger: WaitingLedger | null
): WaitingAccountView[] {
  if (!ledger) return [];
  const earliest = new Map<number, string>();
  for (const item of items) {
    for (const check of item.checks) {
      const day = earliest.get(check.account_id);
      if (day === undefined || item.date < day) earliest.set(check.account_id, item.date);
    }
  }
  const anchorsOf = new Map<number, AnchorLike[]>();
  for (const anchor of ledger.anchors) {
    const list = anchorsOf.get(anchor.account_id) ?? [];
    list.push(anchor);
    anchorsOf.set(anchor.account_id, list);
  }
  const out: WaitingAccountView[] = [];
  for (const [accountId, day] of earliest) {
    const account = ledger.accounts.find((a) => a.id === accountId);
    const onOrAfter = anchorsInOrder(anchorsOf.get(accountId) ?? []).filter(
      (anchor) => anchor.as_of_date >= day
    );
    const checks = onOrAfter.map((anchor) => ({
      as_of_date: anchor.as_of_date,
      balance: Math.round((Number(anchor.balance) || 0) * 100) / 100,
      source: anchor.source,
    }));
    out.push({
      account_id: accountId,
      account: account?.name ?? null,
      type: typeof account?.type === 'string' ? account.type : null,
      balance: Math.round((Number(account?.balance) || 0) * 100) / 100,
      checks,
      asks: asksAbout(checks),
    });
  }
  return out.sort((a, b) => a.account_id - b.account_id);
}

/**
 * What a dry run says will wait: the checks and how many of the rows wait at each. The rows have
 * no items yet, so the list names none.
 */
export function previewWaitingList(
  planned: readonly PlannedCheckedRow[],
  accountName: (id: number | null) => string | null
): CheckedPeriodList {
  const groups = new Map<string, { account_id: number; as_of_date: string; rows: Set<number> }>();
  for (const row of planned) {
    for (const check of row.checks) {
      const key = `${check.account_id}\u0000${check.as_of_date}`;
      const group = groups.get(key) ?? { ...check, rows: new Set<number>() };
      group.rows.add(row.index);
      groups.set(key, group);
    }
  }
  const checks = [...groups.values()]
    .map((group) => {
      const account = accountName(group.account_id);
      return {
        account_id: group.account_id,
        account,
        as_of_date: group.as_of_date,
        rows: group.rows.size,
        message: waitingAtCheckLine(group.rows.size, group.as_of_date, account),
        item_ids: [],
      };
    })
    .sort((a, b) =>
      a.as_of_date === b.as_of_date
        ? a.account_id - b.account_id
        : a.as_of_date < b.as_of_date
          ? -1
          : 1
    );
  return { total: planned.length, items: [], checks, accounts: [] };
}

/** The rows of one account's list: those that wait at one of its checks. */
export function listForAccount(list: CheckedPeriodList, accountId: number): CheckedPeriodList {
  const items = list.items.filter((item) => item.checks.some((c) => c.account_id === accountId));
  return {
    total: items.length,
    items,
    checks: list.checks.filter((group) => group.account_id === accountId),
    accounts: list.accounts.filter((account) => account.account_id === accountId),
  };
}

// ---- What Import anyway and Skip answer ----------------------------------------------------------

/** What happened to one waiting row. */
export type CheckedPeriodOutcome = 'imported' | 'linked' | 'already_in' | 'skipped';

export interface CheckedPeriodResult {
  dry_run: boolean;
  /** Rows written as transactions of their own. */
  imported: number;
  /** Rows that joined a stored row as the other record of a transfer. */
  linked: number;
  /** Rows the app holds already: their waiting ends, nothing is written. */
  already_in: number;
  /** Rows skipped: later imports skip them too. */
  skipped: number;
  items: Array<{ id: number; outcome: CheckedPeriodOutcome }>;
  /** Rows left waiting, and why. */
  refused: Array<{ id: number; error: string }>;
  /** The balance of each account the rows touch, after the request. */
  balances?: Array<{ account_id: number; account: string | null; balance: number }>;
  /** With `check: 'move'`: how each check moved, or would move on a dry run. */
  check_moves?: AnchorMove[];
}

export function emptyCheckedPeriodResult(dryRun: boolean): CheckedPeriodResult {
  return {
    dry_run: dryRun,
    imported: 0,
    linked: 0,
    already_in: 0,
    skipped: 0,
    items: [],
    refused: [],
  };
}

/** Counts a result's outcomes, so every count is of the rows acted on. */
export function countOutcomes(result: CheckedPeriodResult): CheckedPeriodResult {
  const count = (outcome: CheckedPeriodOutcome) =>
    result.items.filter((item) => item.outcome === outcome).length;
  return {
    ...result,
    imported: count('imported'),
    linked: count('linked'),
    already_in: count('already_in'),
    skipped: count('skipped'),
  };
}
