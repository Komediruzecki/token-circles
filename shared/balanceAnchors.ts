/**
 * Balance anchors (L3, migration 0048): an account's real booked balance at the end of a day, and
 * the balance and drift worked out from them. Both runtimes use these rules, so the Worker and
 * local-first agree on every figure.
 *
 * - An anchor is the booked balance at the end of its day (`as_of_date`), after every row of that
 *   day. Holds are kept beside it, so available = booked minus holds, and never count as drift.
 * - The balance is the latest anchor plus the rows after it. Money leaving an account counts on
 *   the row's date; money arriving by transfer counts on `transfer_date`, or on the date when that
 *   is empty. A row dated on or before the first anchor changes no balance: it is history.
 * - An account with no anchor yet keeps the rule from before anchors: its starting balance plus
 *   every row.
 * - An account with no starting balance, no starting date and no opening works its balance back
 *   from its first check until that check: the check's balance less the rows between
 *   (worksBackFromFirstCheck). An opening day with a balance (planOpening) makes it add up from
 *   that day on instead.
 * - The drift of an anchor is its balance minus the balance computed from the anchor before it,
 *   worked out when it is read. The first anchor has none: rows before it never have to add up.
 * - Each account gets one `migrated` anchor (the opening), on its starting date or the day before
 *   its first row when that is earlier. Migrated anchors are never flagged and never locked.
 * - An anchor counts as a check once it matched the app's count within its account's tolerance
 *   when it was saved, or was accepted (countsAsCheck). A migrated anchor never counts, and no
 *   anchor of an account with drift checks off does.
 * - The soft lock (decision 4): a change to a row dated on or before the last check of its
 *   account is confirmed first. Each side of a transfer counts on its own date. An import holds
 *   the rows dated there for review instead of importing them (L4).
 * - An import holds rows at a check only while the check still has the rows it was saved or
 *   accepted with (agreesWithRows). Delete all transactions and undoing an import keep the checks
 *   but take their rows, so importing the same rows again holds none of them, and each check then
 *   counts them again.
 */
import { isPropertyAccount } from './accountKinds';
import { storedAccountType } from './accountSchema';
import { addDays } from './calendarMonths';
import { toCents } from './money';
import { isCalendarDate } from './transactionSchema';
import type { Checked, FieldErrors } from './refusal';

/** Where an anchor came from. `migrated` is the opening the migration (or a first anchor) wrote. */
export const ANCHOR_SOURCES = ['you', 'statement', 'bank_api', 'migrated'] as const;
export type AnchorSource = (typeof ANCHOR_SOURCES)[number];

/** The sources an anchor can be saved with through the API and MCP. */
export const SAVED_ANCHOR_SOURCES = ['you', 'statement', 'bank_api'] as const;
export type SavedAnchorSource = (typeof SAVED_ANCHOR_SOURCES)[number];

/** An account's tolerance when it has none of its own: one cent. */
export const DEFAULT_DRIFT_TOLERANCE = 0.01;

/** The most anchors one request may save. */
export const MAX_ANCHORS_PER_REQUEST = 500;

/** The code a refused change to a checked period answers with. */
export const ANCHOR_CHECK_CHANGES = 'anchor_check_changes';

/**
 * Whether a new account checks its drift: brokerage accounts start with the check off until price
 * feeds exist (decision 11), by type and never by name. Every other type starts with it on.
 */
export function defaultDriftCheck(type: unknown): 0 | 1 {
  return storedAccountType(type) === 'ib' || isPropertyAccount(type) ? 0 : 1;
}

/** An account's tolerance: its own, or one cent. */
export function driftToleranceOf(account: { drift_tolerance?: number | null }): number {
  const own = account.drift_tolerance;
  return typeof own === 'number' && Number.isFinite(own) && own >= 0
    ? own
    : DEFAULT_DRIFT_TOLERANCE;
}

/** The day before `date`, or null when `date` is not a calendar date. */
export function dayBefore(date: string): string | null {
  return isCalendarDate(date) ? addDays(date, -1) : null;
}

/** A transaction as the balance reads it. */
export interface LedgerRow {
  id?: number;
  type: string | null;
  amount: number;
  amount_local?: number | null;
  account_id: number | null;
  transfer_account_id: number | null;
  date: string;
  transfer_date?: string | null;
}

/** How one row moves one account, on the day it counts there. */
export interface RowEffect {
  accountId: number;
  date: string;
  delta: number;
  rowId?: number;
}

export interface EffectOptions {
  /**
   * A transfer stored without a destination: older data only, as both runtimes refuse a new one.
   * The Worker always debited its account and local-first never moved anything for it; each keeps
   * its own rule, so no balance changes for it.
   */
  transferWithoutDestination?: 'debit' | 'skip';
}

/** The base-currency value of a row, which every balance is kept in. */
export function baseValue(row: { amount: number; amount_local?: number | null }): number {
  return typeof row.amount_local === 'number' ? row.amount_local : Number(row.amount) || 0;
}

/**
 * How a row moves each account it touches, each side dated where it counts: money leaving on the
 * row's date, money arriving by transfer on `transfer_date` (or the date when that is empty).
 *
 * - An expense takes from `account_id`; an income adds to it.
 * - An income with no `account_id` adds to `transfer_account_id`.
 * - A transfer takes from `account_id` and adds to `transfer_account_id`.
 */
export function rowEffects(row: LedgerRow, options: EffectOptions = {}): RowEffect[] {
  const value = baseValue(row);
  const effects: RowEffect[] = [];
  const add = (accountId: number, date: string, delta: number) => {
    effects.push(
      row.id === undefined ? { accountId, date, delta } : { accountId, date, delta, rowId: row.id }
    );
  };
  const arrives = row.transfer_date ? row.transfer_date : row.date;
  if (row.account_id) {
    if (row.type === 'transfer' && row.transfer_account_id) {
      add(row.account_id, row.date, -value);
      add(row.transfer_account_id, arrives, value);
    } else if (row.type === 'transfer') {
      if ((options.transferWithoutDestination ?? 'debit') === 'debit') {
        add(row.account_id, row.date, -value);
      }
    } else if (row.type === 'income') {
      add(row.account_id, row.date, value);
    } else if (row.type === 'expense') {
      add(row.account_id, row.date, -value);
    }
  } else if (row.transfer_account_id && (row.type === 'income' || row.type === 'transfer')) {
    add(row.transfer_account_id, arrives, value);
  }
  return effects;
}

/** An anchor as the balance reads it. */
export interface AnchorLike {
  id: number;
  account_id: number;
  as_of_date: string;
  balance: number;
  source: string;
  holds?: number | null;
  accepted_at?: string | null;
  /** The drift it agrees with: worked out when it was saved, and again when it was accepted. */
  drift_at_save?: number | null;
  /**
   * How many effects its period counted when it was saved or accepted (migration 0051). An import
   * holds rows at it only while that period still has at least as many (agreesWithRows). Null for
   * an anchor with no period: the opening, or a first anchor.
   */
  rows_at_save?: number | null;
  /**
   * The day that period started after then: the anchor before it. Kept, so adding or removing
   * another anchor does not change which rows it counted. Null with `rows_at_save`.
   */
  rows_from?: string | null;
}

/** An account's anchors, oldest first. */
export function anchorsInOrder<T extends AnchorLike>(anchors: readonly T[]): T[] {
  return [...anchors].sort((a, b) =>
    a.as_of_date < b.as_of_date ? -1 : a.as_of_date > b.as_of_date ? 1 : a.id - b.id
  );
}

/** The anchors of each account, oldest first. */
export function anchorsByAccount<T extends AnchorLike>(anchors: readonly T[]): Map<number, T[]> {
  const out = new Map<number, T[]>();
  for (const anchor of anchors) {
    const list = out.get(anchor.account_id) ?? [];
    list.push(anchor);
    out.set(anchor.account_id, list);
  }
  for (const [account, list] of out) out.set(account, anchorsInOrder(list));
  return out;
}

/**
 * Where a day falls among an account's anchors (oldest first):
 *
 * - `before`: on or before the first anchor. It is history and moves nothing.
 * - `period`: inside the period that ends at `anchors[index]`, so it moves that anchor's drift.
 * - `after`: after the latest anchor, so it moves the balance. With no anchor, every day is.
 */
export type Landing = { at: 'before' } | { at: 'period'; index: number } | { at: 'after' };

export function landingOf(sorted: readonly AnchorLike[], date: string): Landing {
  if (sorted.length === 0) return { at: 'after' };
  if (date <= sorted[0].as_of_date) return { at: 'before' };
  for (let index = 1; index < sorted.length; index++) {
    if (date <= sorted[index].as_of_date) return { at: 'period', index };
  }
  return { at: 'after' };
}

/**
 * An account's balance now: its latest anchor plus the effects after it, or, with no anchor yet,
 * its starting balance plus every effect. To the cent.
 */
export function computedBalance(
  sorted: readonly AnchorLike[],
  effects: readonly RowEffect[],
  startingBalance: number
): number {
  const latest = sorted.length > 0 ? sorted[sorted.length - 1] : null;
  let total = latest ? Number(latest.balance) || 0 : Number(startingBalance) || 0;
  for (const effect of effects) {
    if (latest === null || effect.date > latest.as_of_date) total += effect.delta;
  }
  return toCents(total);
}

/** An account's starting date as a day (YYYY-MM-DD), or null when it has none the app can read. */
export function startingDayOf(startingDate: string | null | undefined): string | null {
  return typeof startingDate === 'string' && isCalendarDate(startingDate.slice(0, 10))
    ? startingDate.slice(0, 10)
    : null;
}

/**
 * Whether an account works its balance back from its first check: it has no starting balance and
 * no starting date, and its first anchor is a check, not an opening. Until that check, its balance
 * at the end of a day is the check's balance less the rows after that day, up to the check
 * (balanceAsOf). An opening day with a balance (planOpening) ends it.
 */
export function worksBackFromFirstCheck(
  account: { starting_balance?: number | null; starting_date?: string | null },
  sorted: readonly AnchorLike[]
): boolean {
  return (
    sorted.length > 0 &&
    sorted[0].source !== 'migrated' &&
    (Number(account.starting_balance) || 0) === 0 &&
    startingDayOf(account.starting_date) === null
  );
}

/** The day of the first check an account works back from (worksBackFromFirstCheck), or null. */
export function worksBackFrom(
  account: { starting_balance?: number | null; starting_date?: string | null },
  sorted: readonly AnchorLike[]
): string | null {
  return worksBackFromFirstCheck(account, sorted) ? sorted[0].as_of_date : null;
}

/**
 * An account's balance at the end of `day` (YYYY-MM-DD), by the same rule as `computedBalance`:
 * - With no anchor, `startingBalance` plus every effect dated on or before `day`.
 * - With anchors (oldest first), the latest anchor dated on or before `day` plus the effects
 *   after that anchor and on or before `day`.
 * - For a day before the first anchor:
 *   - If the first anchor is a `migrated` opening anchor, returns `sorted[0].balance` so
 *     pre-migration drift or an opening anchor does not show up as a change.
 *   - If the account has a starting balance (`sorted[0].source !== 'migrated'` and
 *     `startingBalance !== 0`, e.g. no `starting_date` and no opening anchor before its first
 *     manual/statement check), returns `startingBalance` plus every effect dated on or before
 *     `day` so the first check reflects its balance move from the account's starting balance.
 *   - If it has neither a starting balance nor a starting date (worksBackFromFirstCheck), works
 *     back from the first check: its balance less the effects after `day`, up to the check. A
 *     check typed mid-month, before the month's rows were imported, then shows the whole month.
 *   - If it has a starting date but no starting balance, returns `sorted[0].balance`.
 */
export function balanceAsOf(
  sorted: readonly AnchorLike[],
  effects: readonly RowEffect[],
  startingBalance: number,
  day: string,
  startingDate?: string | null
): number {
  const start = Number(startingBalance) || 0;
  if (sorted.length === 0) {
    let total = start;
    for (const effect of effects) {
      if (effect.date <= day) total += effect.delta;
    }
    return toCents(total);
  }
  let base: AnchorLike | null = null;
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (sorted[i].as_of_date <= day) {
      base = sorted[i];
      break;
    }
  }
  if (base === null) {
    const first = sorted[0];
    if (first.source !== 'migrated' && start !== 0) {
      let total = start;
      for (const effect of effects) {
        if (effect.date <= day) total += effect.delta;
      }
      return toCents(total);
    }
    if (worksBackFromFirstCheck({ starting_balance: start, starting_date: startingDate }, sorted)) {
      let total = Number(first.balance) || 0;
      for (const effect of effects) {
        if (effect.date > day && effect.date <= first.as_of_date) total -= effect.delta;
      }
      return toCents(total);
    }
    return toCents(Number(first.balance) || 0);
  }
  let total = Number(base.balance) || 0;
  for (const effect of effects) {
    if (effect.date > base.as_of_date && effect.date <= day) total += effect.delta;
  }
  return toCents(total);
}

/**
 * How far an account's balance moved between the end of `prevEndDate` and the end of `endDate`.
 * Reflects both transactions (each transfer leg on its own day) and balance checks (anchors)
 * inside the period, without double-counting rows dated on or before an anchor in the period.
 */
export function periodBalanceChange(
  sorted: readonly AnchorLike[],
  effects: readonly RowEffect[],
  startingBalance: number,
  prevEndDate: string,
  endDate: string,
  startingDate?: string | null
): number {
  return toCents(
    balanceAsOf(sorted, effects, startingBalance, endDate, startingDate) -
      balanceAsOf(sorted, effects, startingBalance, prevEndDate, startingDate)
  );
}

/**
 * Earliest exclusive date (`effect.date > bound`) of transaction rows needed to compute
 * `periodBalanceChange` across `accounts` for `(prevEndDate, endDate]`.
 *
 * Returns `null` when any account's `balanceAsOf(prevEndDate)` depends on unbounded history
 * before `prevEndDate` (its first anchor falls inside `(prevEndDate, endDate]`, is not
 * `migrated`, and the account has a nonzero `starting_balance`).
 *
 * Otherwise returns a date `<= prevEndDate` such that filtering transaction rows to
 * `(date > bound && date <= endDate) || (transfer_date > bound && transfer_date <= endDate)`
 * yields the exact same `periodBalanceChange` for every account as scanning all history
 * `<= endDate`.
 *
 * An account that works back from its first check (worksBackFromFirstCheck) needs no earlier
 * row: before the check, each end of the month is the check less the rows after it, so the rows
 * after the check's month's end, which the scan leaves out, cancel in the change.
 */
export function periodBalanceLowerBound(
  accounts: readonly {
    id: number;
    starting_balance?: number | null;
    starting_date?: string | null;
  }[],
  anchorsMap: ReadonlyMap<number, readonly AnchorLike[]>,
  prevEndDate: string,
  endDate: string
): string | null {
  let bound = prevEndDate;
  for (const acct of accounts) {
    const sorted = anchorsMap.get(acct.id) ?? [];
    if (sorted.length === 0) continue;
    let prevBase: AnchorLike | null = null;
    let endBase: AnchorLike | null = null;
    for (let i = sorted.length - 1; i >= 0; i--) {
      const a = sorted[i];
      if (endBase === null && a.as_of_date <= endDate) endBase = a;
      if (a.as_of_date <= prevEndDate) {
        prevBase = a;
        break;
      }
    }
    if (prevBase !== null) {
      if (prevBase.as_of_date < bound) bound = prevBase.as_of_date;
    } else if (endBase !== null) {
      if (sorted[0].source !== 'migrated' && (Number(acct.starting_balance) || 0) !== 0) {
        return null;
      }
    }
  }
  return bound;
}

/** One anchor and the period that ends at it. */
export interface AnchorPeriod<T extends AnchorLike = AnchorLike> {
  anchor: T;
  /** The anchor the period starts from. Null for the first anchor, which has no period. */
  previous: T | null;
  /** The balance at the end of the anchor's day, computed from the anchor before it. */
  computed: number | null;
  /** The anchor's balance minus the computed one. Null for the first anchor. */
  drift: number | null;
  /** How many effects the period counts. */
  rows: number;
  /** The day the period starts after (the previous anchor's day), or null for the first. */
  from: string | null;
  /** The anchor's own day: the period runs up to the end of it. */
  to: string;
}

/** Every anchor of one account (oldest first) with its period, computed balance and drift. */
export function anchorPeriods<T extends AnchorLike>(
  sorted: readonly T[],
  effects: readonly RowEffect[]
): AnchorPeriod<T>[] {
  const sums = sorted.map(() => 0);
  const counts = sorted.map(() => 0);
  for (const effect of effects) {
    const where = landingOf(sorted, effect.date);
    if (where.at !== 'period') continue;
    sums[where.index] += effect.delta;
    counts[where.index] += 1;
  }
  return sorted.map((anchor, index) => {
    const previous = index > 0 ? sorted[index - 1] : null;
    const computed = previous ? toCents((Number(previous.balance) || 0) + sums[index]) : null;
    return {
      anchor,
      previous,
      computed,
      drift: computed === null ? null : toCents((Number(anchor.balance) || 0) - computed),
      rows: counts[index],
      from: previous ? previous.as_of_date : null,
      to: anchor.as_of_date,
    };
  });
}

/** Whether a drift is past an account's tolerance. */
export function overTolerance(drift: number | null | undefined, tolerance: number): boolean {
  return typeof drift === 'number' && Math.abs(toCents(drift)) > tolerance + 1e-9;
}

/**
 * Whether an anchor waits in Balance checks: the drift it was saved with is past its account's
 * tolerance, the account checks its drift, and nobody has accepted it. A migrated anchor never
 * does.
 */
export function isFlagged(anchor: AnchorLike, account: CheckSettings): boolean {
  if (anchor.source === 'migrated') return false;
  if (!checksDrift(account)) return false;
  if (anchor.accepted_at) return false;
  return overTolerance(anchor.drift_at_save, driftToleranceOf(account));
}

/** Available = booked minus holds, beside an anchor that carries holds. Null without holds. */
export function availableOf(anchor: { balance: number; holds?: number | null }): number | null {
  return typeof anchor.holds === 'number' ? toCents(Number(anchor.balance) - anchor.holds) : null;
}

/**
 * The day of an account's opening anchor: its starting date, or the day before its first effect
 * when that is earlier. Null when it has neither, or when the day would not come before every
 * effect (a row with a date this cannot read), so the account keeps the rule from before anchors.
 */
export function openingAnchorDay(
  startingDate: string | null | undefined,
  effects: readonly RowEffect[]
): string | null {
  const start = startingDayOf(startingDate);
  if (effects.length === 0) return start;
  let first = effects[0].date;
  for (const effect of effects) if (effect.date < first) first = effect.date;
  const before = dayBefore(first);
  const day = start !== null && (before === null || start < before) ? start : before;
  return day !== null && day < first ? day : null;
}

/**
 * The opening anchor an account gets once: by migration 0048 for an account that already had
 * rows or a starting date, and before the first anchor of an account that has none. Every effect
 * comes after its day, so its balance is the balance now less all of them: no balance anyone sees
 * changes. Null when the account has no day for it.
 */
export function openingAnchorFor(
  account: { balance: number; starting_date?: string | null },
  effects: readonly RowEffect[]
): { as_of_date: string; balance: number } | null {
  const day = openingAnchorDay(account.starting_date, effects);
  if (day === null) return null;
  let total = 0;
  for (const effect of effects) total += effect.delta;
  return { as_of_date: day, balance: (Number(account.balance) || 0) - total };
}

/** What decides which of an account's anchors count as checks: its drift check and tolerance. */
export interface CheckSettings {
  drift_check?: number | null;
  drift_tolerance?: number | null;
  /** The account's stored type: a property's values are never checked against rows. */
  type?: unknown;
}

/**
 * Whether an account's anchors are checks against its rows: not with its drift check off, and
 * never for a property (migration 0075), whose value is meant to change from one day to the next.
 * A property made by an import, a restore or the API is read by its type, whatever its
 * `drift_check` holds.
 */
export function checksDrift(account: CheckSettings): boolean {
  return account.drift_check !== 0 && !isPropertyAccount(account.type);
}

/**
 * Whether an anchor counts as a check: the soft lock asks before a change on or before it, and an
 * import holds the rows dated there. It does once it matched the app's count when it was saved
 * (no drift to compare yet, or a drift within its account's tolerance) or once it was accepted. A
 * migrated anchor never counts, and no anchor of an account with drift checks off does. An anchor
 * past the tolerance and not accepted waits in Balance checks (isFlagged) and does not count yet.
 */
export function countsAsCheck(anchor: AnchorLike, account: CheckSettings): boolean {
  if (anchor.source === 'migrated') return false;
  if (!checksDrift(account)) return false;
  if (anchor.accepted_at) return true;
  return !overTolerance(anchor.drift_at_save, driftToleranceOf(account));
}

/** One account's anchors, oldest first, and the settings that decide which count as checks. */
export interface AccountChecks<T extends AnchorLike = AnchorLike> {
  anchors: readonly T[];
  settings: CheckSettings;
  /**
   * How many effects each check's recorded period holds now, by anchor id (rowsNow). An import
   * reads the ledgers with it, so a check holds rows only while it still has the rows it agreed
   * with (agreesWithRows). The soft lock reads them without it.
   */
  rowsNow?: ReadonlyMap<number, number>;
}

/** How many of `effects` fall after `from` (exclusive) and on or before `to`. */
function effectsBetween(effects: readonly RowEffect[], from: string, to: string): number {
  let count = 0;
  for (const effect of effects) if (effect.date > from && effect.date <= to) count += 1;
  return count;
}

/**
 * How many of one account's effects each anchor's recorded period holds now, by anchor id: the
 * days after `rows_from` up to its own day. Only an anchor that recorded its rows is in it.
 */
export function rowsNow<T extends AnchorLike>(
  sorted: readonly T[],
  effects: readonly RowEffect[]
): Map<number, number> {
  const out = new Map<number, number>();
  for (const anchor of sorted) {
    if (typeof anchor.rows_at_save !== 'number' || typeof anchor.rows_from !== 'string') continue;
    out.set(anchor.id, effectsBetween(effects, anchor.rows_from, anchor.as_of_date));
  }
  return out;
}

/**
 * The ledgers with how many effects each check's recorded period holds now (rowsNow), from every
 * effect given (any account): what an import's holds read. An account with no anchor that
 * recorded its rows keeps its ledger as it is.
 */
export function withRowsNow<T extends AnchorLike>(
  ledgers: ReadonlyMap<number, AccountChecks<T>>,
  effects: readonly RowEffect[]
): Map<number, AccountChecks<T>> {
  const byAccount = new Map<number, RowEffect[]>();
  for (const effect of effects) {
    if (!ledgers.has(effect.accountId)) continue;
    const list = byAccount.get(effect.accountId) ?? [];
    list.push(effect);
    byAccount.set(effect.accountId, list);
  }
  const out = new Map<number, AccountChecks<T>>();
  for (const [accountId, ledger] of ledgers) {
    const recorded = ledger.anchors.some((anchor) => typeof anchor.rows_at_save === 'number');
    out.set(
      accountId,
      recorded
        ? { ...ledger, rowsNow: rowsNow(ledger.anchors, byAccount.get(accountId) ?? []) }
        : ledger
    );
  }
  return out;
}

/**
 * Whether an anchor still has the rows it agreed with: its recorded period (the days after
 * `rows_from` up to its own day) holds at least the `rows_at_save` effects it counted when it was
 * saved or accepted. Delete all transactions and undoing an import take rows away, so it stops
 * agreeing until they are back; adding rows, changing them, or adding another check before it
 * does not. A check on a quiet period counted none, so it keeps agreeing. Without `rowsNow` (the
 * soft lock), or for an anchor that recorded no rows, it agrees.
 */
export function agreesWithRows(anchor: AnchorLike, ledger: AccountChecks): boolean {
  const now = ledger.rowsNow?.get(anchor.id);
  if (now === undefined || typeof anchor.rows_at_save !== 'number') return true;
  return now >= anchor.rows_at_save;
}

/**
 * The latest anchor of an account that holds import rows: it counts as a check and still has the
 * rows it agreed with (agreesWithRows). Null when none does.
 */
export function lastHoldingAnchor<T extends AnchorLike>(
  ledger: AccountChecks<T> | undefined
): T | null {
  if (!ledger) return null;
  const sorted = ledger.anchors;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const anchor = sorted[i];
    if (countsAsCheck(anchor, ledger.settings) && agreesWithRows(anchor, ledger)) return anchor;
  }
  return null;
}

/** What an anchor records about the rows it agrees with: its period's start and its effects. */
export interface RowsAgreed {
  rows_at_save: number | null;
  rows_from: string | null;
}

/**
 * What accepting anchor `anchorId` records: the drift it agrees with (its drift now) and the rows
 * it agrees with now (RowsAgreed), so an import holds rows at it again.
 */
export function acceptedAgreement(
  sorted: readonly AnchorLike[],
  anchorId: number,
  effects: readonly RowEffect[]
): RowsAgreed & { drift_at_save: number | null } {
  const period = anchorPeriods(sorted, effects).find((p) => p.anchor.id === anchorId);
  if (!period || period.from === null) {
    return { drift_at_save: period?.drift ?? null, rows_at_save: null, rows_from: null };
  }
  return { drift_at_save: period.drift, rows_at_save: period.rows, rows_from: period.from };
}

/** Each account's anchors and check settings, by account id: what the soft lock and holds read. */
export type CheckLedgers<T extends AnchorLike = AnchorLike> = ReadonlyMap<number, AccountChecks<T>>;

/** The ledgers of `anchors`, each account with its settings (none: drift checks on, one cent). */
export function checkLedgers<T extends AnchorLike>(
  anchors: readonly T[],
  settings: ReadonlyMap<number, CheckSettings> = new Map()
): Map<number, AccountChecks<T>> {
  const out = new Map<number, AccountChecks<T>>();
  for (const [accountId, sorted] of anchorsByAccount(anchors)) {
    out.set(accountId, { anchors: sorted, settings: settings.get(accountId) ?? {} });
  }
  for (const [accountId, own] of settings) {
    if (!out.has(accountId)) out.set(accountId, { anchors: [], settings: own });
  }
  return out;
}

/** How a write moves one anchor's drift. */
export interface AnchorChange {
  anchor_id: number;
  account_id: number;
  as_of_date: string;
  /** Whether the anchor itself is accepted. */
  accepted: boolean;
  /** Whether the anchor counts as a check (countsAsCheck). */
  checked: boolean;
  /** How much the anchor's drift changes: positive when it grows. */
  change: number;
}

/**
 * How replacing the `before` effects with the `after` ones moves each anchor's drift. An effect
 * inside a period moves that period's computed balance, and the drift the other way. One before
 * the first anchor or after the latest moves no anchor. Only changes of a cent or more are named.
 */
export function anchorChanges(
  ledgers: CheckLedgers,
  before: readonly RowEffect[],
  after: readonly RowEffect[]
): AnchorChange[] {
  const moved = new Map<
    number,
    { anchor: AnchorLike; settings: CheckSettings; computed: number }
  >();
  const apply = (effect: RowEffect, sign: number) => {
    const ledger = ledgers.get(effect.accountId);
    const sorted = ledger?.anchors ?? [];
    const where = landingOf(sorted, effect.date);
    if (where.at !== 'period') return;
    const anchor = sorted[where.index];
    const entry = moved.get(anchor.id) ?? { anchor, settings: ledger?.settings ?? {}, computed: 0 };
    entry.computed += sign * effect.delta;
    moved.set(anchor.id, entry);
  };
  for (const effect of before) apply(effect, -1);
  for (const effect of after) apply(effect, 1);
  const changes: AnchorChange[] = [];
  for (const { anchor, settings, computed } of moved.values()) {
    const change = toCents(-computed);
    if (Math.abs(change) < 0.005) continue;
    changes.push({
      anchor_id: anchor.id,
      account_id: anchor.account_id,
      as_of_date: anchor.as_of_date,
      accepted: Boolean(anchor.accepted_at) && anchor.source !== 'migrated',
      checked: countsAsCheck(anchor, settings),
      change,
    });
  }
  return changes.sort(byAnchorDay);
}

type OfAnchor = { as_of_date: string; anchor_id: number };

const byAnchorDay = (a: OfAnchor, b: OfAnchor): number =>
  a.as_of_date < b.as_of_date ? -1 : a.as_of_date > b.as_of_date ? 1 : a.anchor_id - b.anchor_id;

/** The changes of several writes as one: each anchor once, by all that moves its drift. */
export function sumChanges(changes: readonly AnchorChange[]): AnchorChange[] {
  const sums = new Map<number, AnchorChange>();
  for (const change of changes) {
    const sum = sums.get(change.anchor_id);
    sums.set(
      change.anchor_id,
      sum ? { ...sum, change: toCents(sum.change + change.change) } : change
    );
  }
  return [...sums.values()].filter((sum) => Math.abs(sum.change) >= 0.005).sort(byAnchorDay);
}

/** The latest anchor of an account that counts as a check (countsAsCheck), or null. */
export function lastCheckedAnchor<T extends AnchorLike>(
  ledger: AccountChecks<T> | undefined
): T | null {
  if (!ledger) return null;
  const sorted = ledger.anchors;
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (countsAsCheck(sorted[i], ledger.settings)) return sorted[i];
  }
  return null;
}

/** Whether a change to `change`'s anchor reaches into a checked period: a check on or after it. */
function reachesCheck(ledgers: CheckLedgers, change: AnchorChange): boolean {
  const checked = lastCheckedAnchor(ledgers.get(change.account_id));
  return checked !== null && checked.as_of_date >= change.as_of_date;
}

/**
 * Whether the soft lock asks first: a write changes an anchor of an account that has a check on
 * or after it, so the write reaches into a checked period.
 */
export function needsCheckConfirmation(
  ledgers: CheckLedgers,
  changes: readonly AnchorChange[]
): boolean {
  return changes.some((change) => reachesCheck(ledgers, change));
}

/**
 * Whether one dated effect lands inside a checked period: on or before its account's last check
 * that holds rows (lastHoldingAnchor), in the period of an anchor (landingOf), so it changes a
 * check as an edit there would. A row on or before the account's first anchor is history and
 * changes none. An import row with such an effect waits at that check for review instead of being
 * imported (L4).
 *
 * A row in the period of an anchor that no longer has the rows it agreed with is not held: they
 * were deleted, or another source has not come back yet, and this import may be what brings them
 * back. Once they are, the anchor holds rows again.
 */
export function insideCheckedPeriod(ledgers: CheckLedgers, effect: RowEffect): boolean {
  const ledger = ledgers.get(effect.accountId);
  const holding = lastHoldingAnchor(ledger);
  if (!ledger || holding === null || effect.date > holding.as_of_date) return false;
  const where = landingOf(ledger.anchors, effect.date);
  return where.at === 'period' && agreesWithRows(ledger.anchors[where.index], ledger);
}

/**
 * The check an effect inside a checked period changes (insideCheckedPeriod): the anchor whose
 * period it lands in. Null when it lands in none.
 */
export function checkOfEffect<T extends AnchorLike>(
  ledgers: CheckLedgers<T>,
  effect: RowEffect
): T | null {
  if (!insideCheckedPeriod(ledgers, effect)) return null;
  const sorted = ledgers.get(effect.accountId)?.anchors ?? [];
  const where = landingOf(sorted, effect.date);
  return where.at === 'period' ? sorted[where.index] : null;
}

/** Whether a request body asks to go ahead with a change to a checked period. */
export function confirmsCheckChange(body: unknown): boolean {
  if (body === null || typeof body !== 'object') return false;
  const value = (body as Record<string, unknown>).confirmCheckChange;
  return value === true || value === 'true' || value === 1;
}

/** "30 Nov 2026" for an anchor's day, in the words the app shows. */
export function checkDayLabel(date: string): string {
  if (!isCalendarDate(date)) return date;
  const [year, month, day] = date.split('-').map(Number);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${day} ${months[month - 1]} ${year}`;
}

/** An amount as the lock's message shows it: two decimals, no sign. */
function plainAmount(amount: number): string {
  return Math.abs(toCents(amount)).toFixed(2);
}

/** The words of a refused change to a checked period, naming the first check it changes. */
export function checkChangeMessage(changes: readonly AnchorChange[]): string {
  if (changes.length === 0) return 'This changes a balance check. Change it anyway?';
  const first = changes[0];
  const more = changes.length > 1 ? ` and ${changes.length - 1} more` : '';
  return `This changes your ${checkDayLabel(first.as_of_date)} check by ${plainAmount(first.change)}${more}. Change it anyway?`;
}

/** The words for each refused anchor field. */
export const ANCHOR_MESSAGES = {
  date: 'Enter the day as a real date, written like 2026-10-14.',
  balance: 'Enter the balance as a number, like 1250.00.',
  holds: 'Enter the holds as an amount of 0 or more, like 25.00, or leave them blank.',
  note: 'Write the note as text.',
  source: 'Choose you, statement or bank_api as the source.',
  currency: 'Use a three-letter currency code, like EUR.',
  tolerance: 'Enter the tolerance as an amount of 0 or more, like 0.01, or leave it blank.',
  driftCheck: 'Turn the drift check on (1) or off (0).',
  list: `Send between 1 and ${MAX_ANCHORS_PER_REQUEST} balances.`,
  migrated: 'The opening balance is set from your starting balance and cannot be accepted.',
  dayTaken: 'This account already has a balance for that day. Change that one instead.',
  notFound: 'This account has no balance check with that id.',
  followsCheck:
    "This account's balance follows its latest balance check, so it can't be typed here. Enter today's balance instead.",
  openingTaken: 'This account already has an opening balance.',
  openingNoCheck: 'Enter a balance check first: the opening balance comes before it.',
  openingDay: 'The account has to open before its first balance check.',
  openingBalanceDay:
    'Give the balance for the opening day or a later one, up to its first balance check.',
} as const;

/**
 * How an account edit moves its opening: by what it changes the starting balance by, or, when it
 * leaves that alone, by what it changes the balance by. The balance itself is a cache of anchors
 * and rows, so an edit never writes it: it moves the opening, as the Accounts form always has
 * ("Correcting this adjusts the starting balance").
 */
export function openingMove(
  stored: { balance?: unknown; starting_balance?: unknown },
  edit: { balance?: unknown; starting_balance?: unknown }
): number {
  if (typeof edit.starting_balance === 'number') {
    return toCents(edit.starting_balance - (Number(stored.starting_balance) || 0));
  }
  if (typeof edit.balance === 'number') {
    return toCents(edit.balance - (Number(stored.balance) || 0));
  }
  return 0;
}

/**
 * Whether moving the opening reaches today's balance: it does while the opening (a migrated
 * anchor) is the latest anchor, or the account has none. After a later anchor, the balance follows
 * that anchor, and an edit that types a balance is refused with `followsCheck`.
 */
export function openingReachesBalance(sorted: readonly AnchorLike[]): boolean {
  return sorted.length === 0 || sorted[sorted.length - 1].source === 'migrated';
}

/** One anchor as a body gives it, read. */
export interface AnchorInput {
  as_of_date: string;
  balance: number;
  holds: number | null;
  note: string;
  source: SavedAnchorSource;
  currency: string | null;
}

const isBlank = (raw: unknown): boolean =>
  raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');

function asNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const number = Number(raw.trim());
  return Number.isFinite(number) ? number : null;
}

function readAnchorFields(
  record: Record<string, unknown>,
  only?: ReadonlySet<string>
): { value: Partial<AnchorInput>; fields: FieldErrors } {
  const value: Partial<AnchorInput> = {};
  const fields: FieldErrors = {};
  const wants = (key: string) => !only || only.has(key);
  if (wants('as_of_date')) {
    const raw = record.as_of_date ?? record.date;
    const date = typeof raw === 'string' ? raw.trim() : '';
    if (isCalendarDate(date)) value.as_of_date = date;
    else fields.as_of_date = ANCHOR_MESSAGES.date;
  }
  if (wants('balance')) {
    const number = asNumber(record.balance);
    if (number === null) fields.balance = ANCHOR_MESSAGES.balance;
    else value.balance = number;
  }
  if (wants('holds')) {
    if (isBlank(record.holds)) value.holds = null;
    else {
      const number = asNumber(record.holds);
      if (number === null || number < 0) fields.holds = ANCHOR_MESSAGES.holds;
      else value.holds = number;
    }
  }
  if (wants('note')) {
    const raw = record.note;
    if (raw === undefined || raw === null) value.note = '';
    else if (typeof raw === 'string') value.note = raw.trim().slice(0, 500);
    else fields.note = ANCHOR_MESSAGES.note;
  }
  if (wants('source')) {
    const raw = isBlank(record.source) ? 'you' : String(record.source).trim().toLowerCase();
    if ((SAVED_ANCHOR_SOURCES as readonly string[]).includes(raw)) {
      value.source = raw as SavedAnchorSource;
    } else fields.source = ANCHOR_MESSAGES.source;
  }
  if (wants('currency')) {
    if (isBlank(record.currency)) value.currency = null;
    else {
      const code = typeof record.currency === 'string' ? record.currency.trim().toUpperCase() : '';
      if (/^[A-Z]{3}$/.test(code)) value.currency = code;
      else fields.currency = ANCHOR_MESSAGES.currency;
    }
  }
  return { value, fields };
}

function asRecord(body: unknown): Record<string, unknown> {
  return body !== null && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

/** A new anchor: the day and the balance are required; holds, note, source and currency are not. */
export function checkAnchorInput(body: unknown): Checked<AnchorInput> {
  const { value, fields } = readAnchorFields(asRecord(body));
  return Object.keys(fields).length > 0
    ? { ok: false, fields }
    : { ok: true, value: value as AnchorInput };
}

/** An edit of an anchor: only the fields the body sends are read. */
export function checkAnchorEdit(body: unknown): Checked<Partial<AnchorInput>> {
  const record = asRecord(body);
  const sent = new Set(
    ['as_of_date', 'balance', 'holds', 'note', 'source', 'currency'].filter((key) =>
      key === 'as_of_date'
        ? record.as_of_date !== undefined || record.date !== undefined
        : record[key] !== undefined
    )
  );
  const { value, fields } = readAnchorFields(record, sent);
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value };
}

/**
 * The anchors a POST sends: one anchor as the body, or `{ anchors: [...] }`. Each refused anchor
 * is named by its place in the list.
 */
export function checkAnchorList(body: unknown): Checked<AnchorInput[]> {
  const record = asRecord(body);
  const list = Array.isArray(record.anchors) ? record.anchors : Array.isArray(body) ? body : [body];
  if (list.length === 0 || list.length > MAX_ANCHORS_PER_REQUEST) {
    return { ok: false, fields: { anchors: ANCHOR_MESSAGES.list } };
  }
  const out: AnchorInput[] = [];
  const fields: FieldErrors = {};
  list.forEach((item, index) => {
    const checked = checkAnchorInput(item);
    if (checked.ok) out.push(checked.value);
    else {
      for (const [field, message] of Object.entries(checked.fields)) {
        fields[
          list.length === 1 && !Array.isArray(record.anchors) ? field : `anchors.${index}.${field}`
        ] = message;
      }
    }
  });
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value: out };
}

/** The drift settings an account body may carry: `drift_tolerance` and `drift_check`. */
export function checkDriftSettings(
  body: unknown
): Checked<{ drift_tolerance?: number | null; drift_check?: 0 | 1 }> {
  const record = asRecord(body);
  const value: { drift_tolerance?: number | null; drift_check?: 0 | 1 } = {};
  const fields: FieldErrors = {};
  if (record.drift_tolerance !== undefined) {
    if (isBlank(record.drift_tolerance)) value.drift_tolerance = null;
    else {
      const number = asNumber(record.drift_tolerance);
      if (number === null || number < 0) fields.drift_tolerance = ANCHOR_MESSAGES.tolerance;
      else value.drift_tolerance = number;
    }
  }
  if (record.drift_check !== undefined) {
    const raw = record.drift_check;
    if (raw === true || raw === 1 || raw === '1' || raw === 'true') value.drift_check = 1;
    else if (raw === false || raw === 0 || raw === '0' || raw === 'false') value.drift_check = 0;
    else fields.drift_check = ANCHOR_MESSAGES.driftCheck;
  }
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value };
}

/** An anchor as either runtime stores it. */
export interface StoredAnchor extends AnchorLike {
  profile_id?: number;
  currency?: string | null;
  note?: string | null;
  created_at?: string;
  updated_at?: string;
}

/** The account fields the anchor routes read. */
export interface AnchorAccount {
  id: number;
  name?: string;
  currency?: string | null;
  starting_balance?: number | null;
  starting_date?: string | null;
  drift_tolerance?: number | null;
  drift_check?: number | null;
  type?: unknown;
}

/** An anchor as both runtimes answer it: the anchor, its period, its computed balance and drift. */
export interface AnchorView {
  id: number;
  account_id: number;
  as_of_date: string;
  balance: number;
  source: string;
  currency: string;
  holds: number | null;
  /** Booked minus holds, when the anchor carries holds. Holds are never drift. */
  available: number | null;
  note: string;
  /** The balance at the end of the day, computed from the anchor before it. */
  computed: number | null;
  /** Balance minus computed, read now. Null for the first anchor. */
  drift: number | null;
  drift_at_save: number | null;
  accepted: boolean;
  accepted_at: string | null;
  flagged: boolean;
  period: { from: string | null; to: string; rows: number };
  created_at: string | null;
  updated_at: string | null;
}

/** Every anchor of an account (oldest first) as the API answers it. */
export function anchorViews(
  account: AnchorAccount,
  sorted: readonly StoredAnchor[],
  effects: readonly RowEffect[]
): AnchorView[] {
  return anchorPeriods(sorted, effects).map(({ anchor, computed, drift, rows, from, to }) => ({
    id: anchor.id,
    account_id: anchor.account_id,
    as_of_date: anchor.as_of_date,
    balance: toCents(Number(anchor.balance) || 0),
    source: anchor.source,
    currency: anchor.currency || account.currency || '',
    holds: typeof anchor.holds === 'number' ? anchor.holds : null,
    available: availableOf(anchor),
    note: anchor.note ?? '',
    computed,
    drift,
    drift_at_save: typeof anchor.drift_at_save === 'number' ? anchor.drift_at_save : null,
    accepted: Boolean(anchor.accepted_at),
    accepted_at: anchor.accepted_at ?? null,
    flagged: isFlagged(anchor, account),
    period: { from, to, rows },
    created_at: anchor.created_at ?? null,
    updated_at: anchor.updated_at ?? null,
  }));
}

/** What GET /api/accounts/:id/anchors answers. */
export interface AnchorReport {
  account_id: number;
  /** The balance now: the latest anchor plus the rows after it. */
  balance: number;
  drift_tolerance: number;
  drift_check: number;
  /**
   * The day of the first check the balance before it is worked back from (worksBackFrom): the
   * account has no starting balance, no starting date and no opening. Null otherwise. An opening
   * day with a balance (POST /api/accounts/:id/opening) ends it.
   */
  works_back_from: string | null;
  anchors: AnchorView[];
}

export function anchorReport(
  account: AnchorAccount,
  sorted: readonly StoredAnchor[],
  effects: readonly RowEffect[]
): AnchorReport {
  return {
    account_id: account.id,
    balance: computedBalance(sorted, effects, account.starting_balance ?? 0),
    drift_tolerance: driftToleranceOf(account),
    drift_check: checksDrift(account) ? 1 : 0,
    works_back_from: worksBackFrom(account, sorted),
    anchors: anchorViews(account, sorted, effects),
  };
}

/** What POST /api/accounts/:id/opening sends: the day the account opened, and a balance it had. */
export interface OpeningInput {
  /** The day the account opened: the day of its opening anchor. */
  as_of_date: string;
  /** Its balance at the end of `balance_date`. */
  balance: number;
  /** The day of that balance: the opening day, or a later one up to its first check. */
  balance_date: string;
}

/** The body of POST /api/accounts/:id/opening, read. `balance_date` is the opening day if blank. */
export function checkOpening(body: unknown): Checked<OpeningInput> {
  const record = asRecord(body);
  const fields: FieldErrors = {};
  const readDay = (raw: unknown) => (typeof raw === 'string' ? raw.trim() : '');
  const day = readDay(record.as_of_date ?? record.date);
  if (!isCalendarDate(day)) fields.as_of_date = ANCHOR_MESSAGES.date;
  const balance = asNumber(record.balance);
  if (balance === null) fields.balance = ANCHOR_MESSAGES.balance;
  const on = isBlank(record.balance_date) ? day : readDay(record.balance_date);
  if (!isCalendarDate(on)) fields.balance_date = ANCHOR_MESSAGES.date;
  else if (!fields.as_of_date && on < day) fields.balance_date = ANCHOR_MESSAGES.openingBalanceDay;
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  return { ok: true, value: { as_of_date: day, balance: toCents(balance!), balance_date: on } };
}

/** What adding an opening writes. */
export interface OpeningPlan {
  /** The opening anchor (`migrated`) to write. */
  opening: { as_of_date: string; balance: number };
  /**
   * The first check, saved again against the opening: the drift it has from it and the rows its
   * period counts (drift_at_save, rows_at_save, rows_from), as saving it would record them.
   */
  first: StoredAnchor;
  /** The account's starting balance and date after: the opening's. */
  starting: { starting_balance: number; starting_date: string };
  /** Every anchor of the account after, oldest first. The opening has a negative stand-in id. */
  anchors: StoredAnchor[];
}

/**
 * Plans an opening for an account that has checks and no opening: an anchor on the day it opened,
 * with the balance given for that day, or worked back from the balance given for a later day up to
 * its first check (that balance less the rows between). The account then adds up from that day
 * on: rows on or before it are history, and the first check has a period, a drift and rows.
 */
export function planOpening(
  account: AnchorAccount,
  sorted: readonly StoredAnchor[],
  input: OpeningInput,
  effects: readonly RowEffect[],
  now: string
): { ok: true; plan: OpeningPlan } | { ok: false; fields: FieldErrors } {
  if (sorted.some((anchor) => anchor.source === 'migrated')) {
    return { ok: false, fields: { opening: ANCHOR_MESSAGES.openingTaken } };
  }
  if (sorted.length === 0)
    return { ok: false, fields: { opening: ANCHOR_MESSAGES.openingNoCheck } };
  const first = sorted[0];
  if (input.as_of_date >= first.as_of_date) {
    return { ok: false, fields: { as_of_date: ANCHOR_MESSAGES.openingDay } };
  }
  if (input.balance_date > first.as_of_date) {
    return { ok: false, fields: { balance_date: ANCHOR_MESSAGES.openingBalanceDay } };
  }
  let total = input.balance;
  for (const effect of effects) {
    if (effect.date > input.as_of_date && effect.date <= input.balance_date) total -= effect.delta;
  }
  const balance = toCents(total);
  const opening: StoredAnchor = {
    id: -1,
    account_id: account.id,
    as_of_date: input.as_of_date,
    balance,
    source: 'migrated',
    currency: account.currency ?? '',
    holds: null,
    note: '',
    drift_at_save: null,
    rows_at_save: null,
    rows_from: null,
    accepted_at: null,
    created_at: now,
    updated_at: now,
  };
  const ordered = anchorsInOrder([opening, ...sorted]);
  const period = anchorPeriods(ordered, effects).find((p) => p.anchor.id === first.id);
  const saved: StoredAnchor = {
    ...first,
    drift_at_save: period ? period.drift : null,
    rows_at_save: period && period.from !== null ? period.rows : null,
    rows_from: period ? period.from : null,
    updated_at: now,
  };
  return {
    ok: true,
    plan: {
      opening: { as_of_date: opening.as_of_date, balance },
      first: saved,
      starting: { starting_balance: balance, starting_date: input.as_of_date },
      anchors: ordered.map((anchor) => (anchor.id === first.id ? saved : anchor)),
    },
  };
}

/** One anchor a save writes: new, or in place of the anchor its account has on that day. */
export interface PlannedAnchor {
  input: AnchorInput;
  /** The stored anchor it replaces, on the same day. */
  replaces: StoredAnchor | null;
  /** Its drift as saved: past the account's tolerance, it waits in Balance checks. */
  drift_at_save: number | null;
  /** The rows it agrees with as saved (RowsAgreed): its period's start and its effects. */
  rows_at_save: number | null;
  rows_from: string | null;
  /** The id it will have: the replaced anchor's, or a negative stand-in for a new one. */
  id: number;
}

/** What saving anchors writes, and what the account looks like after. */
export interface AnchorSavePlan {
  /**
   * The opening anchor written first, when the account has no anchor yet and a day for one
   * (openingAnchorFor): the first check then has a period and a drift.
   */
  opening: { as_of_date: string; balance: number } | null;
  saves: PlannedAnchor[];
  /** Every anchor of the account after the save, oldest first. */
  anchors: StoredAnchor[];
  /** The balance after the save. */
  balance: number;
}

/**
 * Plans saving `inputs` on an account with `sorted` anchors and rows moving it by `effects`. A
 * second anchor for a day replaces the first, in the store and within one request. An anchor that
 * replaces another starts unaccepted.
 */
export function planAnchorSave(
  account: AnchorAccount,
  sorted: readonly StoredAnchor[],
  inputs: readonly AnchorInput[],
  effects: readonly RowEffect[],
  now: string
): AnchorSavePlan {
  const byDay = new Map<string, AnchorInput>();
  for (const input of inputs) byDay.set(input.as_of_date, input);
  const wanted = [...byDay.values()].sort((a, b) =>
    a.as_of_date < b.as_of_date ? -1 : a.as_of_date > b.as_of_date ? 1 : 0
  );
  const startingBalance = account.starting_balance ?? 0;
  let opening: AnchorSavePlan['opening'] = null;
  if (sorted.length === 0 && wanted.length > 0) {
    const candidate = openingAnchorFor(
      {
        balance: computedBalance([], effects, startingBalance),
        starting_date: account.starting_date ?? null,
      },
      effects
    );
    if (candidate && candidate.as_of_date < wanted[0].as_of_date) {
      opening = { as_of_date: candidate.as_of_date, balance: toCents(candidate.balance) };
    }
  }
  let nextId = -1;
  const after: StoredAnchor[] = sorted.filter((anchor) => !byDay.has(anchor.as_of_date));
  if (opening) {
    after.push({
      id: nextId--,
      account_id: account.id,
      as_of_date: opening.as_of_date,
      balance: opening.balance,
      source: 'migrated',
      currency: account.currency ?? '',
      holds: null,
      note: '',
      drift_at_save: null,
      rows_at_save: null,
      rows_from: null,
      accepted_at: null,
      created_at: now,
      updated_at: now,
    });
  }
  const planned = wanted.map((input) => {
    const replaces = sorted.find((anchor) => anchor.as_of_date === input.as_of_date) ?? null;
    const anchor: StoredAnchor = {
      id: replaces ? replaces.id : nextId--,
      account_id: account.id,
      as_of_date: input.as_of_date,
      balance: input.balance,
      source: input.source,
      currency: input.currency ?? account.currency ?? '',
      holds: input.holds,
      note: input.note,
      drift_at_save: null,
      rows_at_save: null,
      rows_from: null,
      accepted_at: null,
      created_at: replaces?.created_at ?? now,
      updated_at: now,
    };
    after.push(anchor);
    return { input, replaces, anchor };
  });
  const ordered = anchorsInOrder(after);
  const periods = new Map(anchorPeriods(ordered, effects).map((p) => [p.anchor.id, p]));
  for (const { anchor } of planned) {
    const period = periods.get(anchor.id);
    anchor.drift_at_save = period ? period.drift : null;
    // The rows it agrees with as saved: an import holds rows at it while they are all there.
    anchor.rows_at_save = period && period.from !== null ? period.rows : null;
    anchor.rows_from = period ? period.from : null;
  }
  return {
    opening,
    saves: planned.map(({ input, replaces, anchor }) => ({
      input,
      replaces,
      drift_at_save: anchor.drift_at_save ?? null,
      rows_at_save: anchor.rows_at_save ?? null,
      rows_from: anchor.rows_from ?? null,
      id: anchor.id,
    })),
    anchors: ordered,
    balance: computedBalance(ordered, effects, startingBalance),
  };
}

/**
 * An edit of one stored anchor: the anchor after it, and whether it starts unaccepted again (a
 * new balance or day is a new check). Its drift as saved is worked out again.
 */
export function planAnchorEdit(
  sorted: readonly StoredAnchor[],
  anchor: StoredAnchor,
  edit: Partial<AnchorInput>,
  effects: readonly RowEffect[],
  now: string
): StoredAnchor {
  const changesCheck =
    (edit.balance !== undefined && toCents(edit.balance) !== toCents(Number(anchor.balance))) ||
    (edit.as_of_date !== undefined && edit.as_of_date !== anchor.as_of_date);
  const next: StoredAnchor = {
    ...anchor,
    ...(edit.as_of_date !== undefined ? { as_of_date: edit.as_of_date } : {}),
    ...(edit.balance !== undefined ? { balance: edit.balance } : {}),
    ...(edit.holds !== undefined ? { holds: edit.holds } : {}),
    ...(edit.note !== undefined ? { note: edit.note } : {}),
    ...(edit.currency ? { currency: edit.currency } : {}),
    // A migrated anchor stays the opening.
    ...(edit.source !== undefined && anchor.source !== 'migrated' ? { source: edit.source } : {}),
    updated_at: now,
  };
  if (changesCheck) {
    next.accepted_at = null;
    if (next.source !== 'migrated') {
      const ordered = anchorsInOrder(sorted.map((a) => (a.id === anchor.id ? next : a)));
      const period = anchorPeriods(ordered, effects).find((p) => p.anchor.id === anchor.id);
      next.drift_at_save = period ? period.drift : null;
      // Saved again, so it agrees with the rows its period has now.
      next.rows_at_save = period && period.from !== null ? period.rows : null;
      next.rows_from = period ? period.from : null;
    }
  }
  return next;
}

/** What GET /api/accounts says about each account's anchors, in both runtimes. */
export interface AccountAnchorSummary {
  /**
   * The latest balance anyone typed or saved: the newest of the typed balance (balance history)
   * and the anchors the person saved, by day, an anchor winning its day; else the starting
   * balance. No screen shows it; the stored `balance` is the one the app shows.
   */
  current_balance: number;
  /** The latest anchor, which the balance counts from. */
  anchor_id: number | null;
  anchor_date: string | null;
  anchor_balance: number | null;
  anchor_source: string | null;
  /** How many of the account's anchors wait in Balance checks. */
  flagged_anchors: number;
  /**
   * The day of the first check its balance before that day is worked back from (worksBackFrom),
   * or null: the account drawer says so and offers its opening day and balance.
   */
  works_back_from: string | null;
}

export function accountAnchorSummary(
  account: AnchorAccount,
  sorted: readonly StoredAnchor[],
  typed: { balance: number; day: string } | null
): AccountAnchorSummary {
  const latest = sorted.length > 0 ? sorted[sorted.length - 1] : null;
  let saved: StoredAnchor | null = null;
  for (let i = sorted.length - 1; i >= 0 && saved === null; i--) {
    if (sorted[i].source !== 'migrated') saved = sorted[i];
  }
  const current =
    saved && (typed === null || saved.as_of_date >= typed.day)
      ? Number(saved.balance) || 0
      : typed
        ? typed.balance
        : Number(account.starting_balance) || 0;
  return {
    current_balance: toCents(current),
    anchor_id: latest ? latest.id : null,
    anchor_date: latest ? latest.as_of_date : null,
    anchor_balance: latest ? toCents(Number(latest.balance) || 0) : null,
    anchor_source: latest ? latest.source : null,
    flagged_anchors: sorted.filter((anchor) => isFlagged(anchor, account)).length,
    works_back_from: worksBackFrom(account, sorted),
  };
}

/** The 409 the soft lock answers (decision 4): the words, the code, and the change per anchor. */
export interface CheckChangeRefusal {
  error: string;
  code: typeof ANCHOR_CHECK_CHANGES;
  changes: AnchorChange[];
}

/**
 * The soft lock (decision 4): editing or deleting rows whose effects (`before`, then `after`)
 * change the drift of an anchor on or before the last check of its account (lastCheckedAnchor)
 * asks first. Null when the write may go ahead: it changes no checked period, or the request
 * carries `confirmCheckChange: true`. Each side of a transfer counts with its own date (rowEffects).
 */
export function checkChangeRefusal(
  ledgers: CheckLedgers,
  before: readonly RowEffect[],
  after: readonly RowEffect[],
  confirmed: boolean
): CheckChangeRefusal | null {
  if (confirmed) return null;
  const changes = anchorChanges(ledgers, before, after);
  const checked = changesToAskAbout(ledgers, changes);
  if (checked.length === 0) return null;
  return { error: checkChangeMessage(checked), code: ANCHOR_CHECK_CHANGES, changes };
}

/** The changes among `changes` that the soft lock asks about: those inside a checked period. */
export function changesToAskAbout(
  ledgers: CheckLedgers,
  changes: readonly AnchorChange[]
): AnchorChange[] {
  return changes.filter((change) => reachesCheck(ledgers, change));
}

// ---- Moving a check with the rows it was missing (6.1.0) ---------------------------------------

/** The code a move refused for a check the person did not type answers with. */
export const CHECK_NOT_YOURS = 'check_not_yours';

/** How one anchor moves when rows dated inside its checked period come in with it. */
export interface AnchorMove {
  anchor_id: number;
  account_id: number;
  as_of_date: string;
  /** Its balance before and after. */
  from: number;
  to: number;
  /** What its balance moves by. */
  change: number;
  /**
   * What `rows_at_save` moves by: the effects that land in its own recorded period. Zero for an
   * anchor whose period they don't land in, or that recorded no rows.
   */
  rows: number;
}

export type AnchorMovePlan =
  | { ok: true; moves: AnchorMove[] }
  | { ok: false; error: string; code: typeof CHECK_NOT_YOURS; anchor: AnchorLike };

/**
 * "Your 21 Dec 2026 check came from a statement, so it can't move with the rows.", and what an
 * opening balance after the rows means: the count starts again there, so the rows change nothing
 * from it on.
 */
export function checkNotYoursMessage(anchor: Pick<AnchorLike, 'as_of_date' | 'source'>): string {
  if (anchor.source === 'migrated') {
    return `This account's count starts again at its opening balance on ${checkDayLabel(anchor.as_of_date)}, so its checks can't move with rows from before. Import them with the checks kept as they are.`;
  }
  const from = anchor.source === 'bank_api' ? 'your bank' : 'a statement';
  return `Your ${checkDayLabel(anchor.as_of_date)} check came from ${from}, so it can't move with the rows. Import them with the check kept as it is.`;
}

/**
 * Moving the checks with the rows a write puts in (`after`, and the `before` it takes out): the
 * person's typed balance did not have them yet. For each effect that lands in a checked period
 * (the period of an anchor on or before its account's last check), every anchor of that account
 * on or after the effect's day moves by it, so no difference changes: `drift_at_save` and
 * `accepted_at` stay as they are. The anchor whose own recorded period the effect lands in counts
 * it in `rows_at_save`. An anchor that would move and is not the person's own (source `you`)
 * refuses the whole plan: a statement's or the bank's figure had the rows already, and an opening
 * (one with checks before it) is the account's starting balance, which rows never move.
 */
export function planCheckMove(
  ledgers: CheckLedgers,
  before: readonly RowEffect[],
  after: readonly RowEffect[]
): AnchorMovePlan {
  const moved = new Map<number, { anchor: AnchorLike; change: number; rows: number }>();
  const apply = (effect: RowEffect, sign: 1 | -1) => {
    const ledger = ledgers.get(effect.accountId);
    const sorted = ledger?.anchors ?? [];
    const where = landingOf(sorted, effect.date);
    if (where.at !== 'period') return;
    const checked = lastCheckedAnchor(ledger);
    if (checked === null || checked.as_of_date < sorted[where.index].as_of_date) return;
    for (let index = where.index; index < sorted.length; index++) {
      const anchor = sorted[index];
      const entry = moved.get(anchor.id) ?? { anchor, change: 0, rows: 0 };
      entry.change += sign * effect.delta;
      const recorded =
        typeof anchor.rows_at_save === 'number' && typeof anchor.rows_from === 'string';
      if (
        index === where.index &&
        recorded &&
        effect.date > anchor.rows_from! &&
        effect.date <= anchor.as_of_date
      ) {
        entry.rows += sign;
      }
      moved.set(anchor.id, entry);
    }
  };
  for (const effect of before) apply(effect, -1);
  for (const effect of after) apply(effect, 1);
  const moves: AnchorMove[] = [];
  for (const { anchor, change, rows } of moved.values()) {
    const cents = toCents(change);
    if (Math.abs(cents) < 0.005 && rows === 0) continue;
    if (Math.abs(cents) >= 0.005 && anchor.source !== 'you') {
      return { ok: false, error: checkNotYoursMessage(anchor), code: CHECK_NOT_YOURS, anchor };
    }
    const from = toCents(Number(anchor.balance) || 0);
    moves.push({
      anchor_id: anchor.id,
      account_id: anchor.account_id,
      as_of_date: anchor.as_of_date,
      from,
      to: toCents(from + cents),
      change: cents,
      rows,
    });
  }
  return { ok: true, moves: moves.sort(byAnchorDay) };
}

/** The moves of several writes as one: each check once, from its first balance by all of them. */
export function sumMoves(moves: readonly AnchorMove[]): AnchorMove[] {
  const sums = new Map<number, AnchorMove>();
  for (const move of moves) {
    const sum = sums.get(move.anchor_id);
    if (!sum) {
      sums.set(move.anchor_id, move);
      continue;
    }
    const change = toCents(sum.change + move.change);
    sums.set(move.anchor_id, {
      ...sum,
      change,
      to: toCents(sum.from + change),
      rows: sum.rows + move.rows,
    });
  }
  return [...sums.values()].sort(byAnchorDay);
}

/** An anchor after its move: the balance and the rows it counted, nothing else. */
export function movedAnchor<T extends AnchorLike & { updated_at?: string }>(
  anchor: T,
  move: AnchorMove,
  now: string
): T {
  return {
    ...anchor,
    balance: move.to,
    rows_at_save:
      typeof anchor.rows_at_save === 'number'
        ? Math.max(0, anchor.rows_at_save + move.rows)
        : anchor.rows_at_save,
    updated_at: now,
  };
}

/** Whether a query string value asks to go ahead with a change to a checked period. */
export function confirmsCheckChangeQuery(value: string | null | undefined): boolean {
  return value === 'true' || value === '1';
}
