/**
 * The People Ledger ("Who owes whom" per person) — pure domain logic shared by
 * the Cloudflare Worker, MCP tools, local-first IndexedDB handlers, and SolidJS UI.
 *
 * Core rules (design spec 10.6):
 * - A person's open balance per currency is strictly money out minus money in
 *   (positive = they owe you, negative = you owe them, zero = settled).
 *   Amounts are never converted across currencies.
 * - The balance reads only the direction of cash flow, so a wrong `loan_role`
 *   never alters what is open.
 * - A `loan_role` that disagrees with what was open right before the row is
 *   flagged in plain language and never rewritten.
 * - Household members (`linked_profile_id`) combine their cross-profile transfer
 *   legs (`transfer_role IN ('borrowed', 'reimbursement')`) with one-sided loan
 *   rows naming them; cross-profile legs carry `transfer_group_id` and no
 *   `person_id`, so nothing is ever double-counted.
 * - A forgive row ("Forgive the rest") is ordinary spending that names the person in
 *   `forgives_person_id`. It closes what they owe you: it counts minus its amount, whatever
 *   its type, carries no role and is never flagged.
 */
import { formatDate } from './dateFormat';
import { compareText } from './i18n/format';
import { toCents } from './money';
import type { Checked, FieldErrors } from './refusal';

export const LOAN_ROLES = ['lent', 'borrowed', 'repaid'] as const;
export type LoanRole = (typeof LOAN_ROLES)[number];

export const PERSON_NAME_MAX = 120;
export const PERSON_NOTE_MAX = 500;
export const DEFAULT_LOAN_CATEGORY_NAMES = ['Borrowed', 'Loans', 'Loans (household)'] as const;

export const PERSON_MESSAGES = {
  name: 'Give the person a name.',
  nameLength: `Keep the name to ${PERSON_NAME_MAX} characters or fewer.`,
  note: `Keep the note to ${PERSON_NOTE_MAX} characters or fewer.`,
  linkedProfile: 'Choose a profile you can access, or leave it blank.',
  linkedProfileTaken: 'Another person is already linked to that profile.',
  inUse: 'This person still has loan rows. Move, merge, or delete those rows first.',
  person: 'Choose a person from the list, or leave it blank.',
  loanRole: 'Choose Lent, Borrowed, or Repaid, or leave it blank.',
  personNeedsLoanCategory: 'Only rows in a loan category can name a person.',
  loanRoleNeedsLoanCategory: 'Only rows in a loan category can carry a loan role.',
  lentNeedsExpense: 'Lent can only be used on money out (an expense).',
  borrowedNeedsIncome: 'Borrowed can only be used on money in (income).',
  repaidNeedsFlow: 'Repaid can only be used on money out or money in.',
  mergeTarget: 'Choose another person to merge into.',
  mergeSame: 'Choose a different person to merge into.',
} as const;

/** Normalized lookup key: trimmed, case-folded. Matches SQL `lower(trim(name))`. */
export function personNameKey(name: string): string {
  return name.trim().toLowerCase();
}

export function personNameTaken(existingName: string): FieldErrors {
  return {
    name: `You already have someone called "${existingName.trim()}". Choose another name.`,
  };
}

export function isLoanRole(value: unknown): value is LoanRole {
  return typeof value === 'string' && (LOAN_ROLES as readonly string[]).includes(value);
}

/**
 * Pick a non-clashing name for an auto-created loan category in a profile.
 * Never mutates or matches an existing non-loan category by name.
 */
export function pickLoanCategoryName(
  existingNames: Iterable<string>,
  preferred: readonly string[] = DEFAULT_LOAN_CATEGORY_NAMES
): string {
  const taken = new Set<string>();
  for (const raw of existingNames) {
    if (typeof raw === 'string') taken.add(raw.trim().toLowerCase());
  }
  for (const candidate of preferred) {
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  for (let n = 2; n < 1000; n++) {
    const candidate = `Loans (${n})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `Loans (${Date.now()})`;
}

/** Default visual styling for an auto-created loan category. */
export function loanCategoryDefaults(type: 'expense' | 'income'): {
  color: string;
  icon: string;
} {
  return type === 'expense'
    ? { color: '#f59e0b', icon: 'arrow-left-right' }
    : { color: '#10b981', icon: 'refresh-cw' };
}

export interface PersonInput {
  name: string;
  note: string;
  linked_profile_id: number | null;
}

const isBlank = (raw: unknown): boolean =>
  raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');

function asRecord(body: unknown): Record<string, unknown> {
  return body !== null && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

function readPersonName(raw: unknown): { value: string } | { error: string } {
  if (typeof raw !== 'string' || raw.trim() === '') return { error: PERSON_MESSAGES.name };
  const name = raw.trim();
  if (name.length > PERSON_NAME_MAX) return { error: PERSON_MESSAGES.nameLength };
  return { value: name };
}

function readPersonNote(raw: unknown): { value: string } | { error: string } {
  if (raw === undefined || raw === null) return { value: '' };
  if (typeof raw !== 'string') return { error: PERSON_MESSAGES.note };
  const note = raw.trim();
  if (note.length > PERSON_NOTE_MAX) return { error: PERSON_MESSAGES.note };
  return { value: note };
}

function readLinkedProfileId(raw: unknown): { value: number | null } | { error: string } {
  if (isBlank(raw)) return { value: null };
  const id = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.trim()) : NaN;
  return Number.isInteger(id) && id > 0 ? { value: id } : { error: PERSON_MESSAGES.linkedProfile };
}

export function checkPersonCreate(body: unknown): Checked<PersonInput> {
  const record = asRecord(body);
  const fields: FieldErrors = {};

  const name = readPersonName(record.name);
  if ('error' in name) fields.name = name.error;

  const note = readPersonNote(record.note);
  if ('error' in note) fields.note = note.error;

  const linked = readLinkedProfileId(record.linked_profile_id);
  if ('error' in linked) fields.linked_profile_id = linked.error;

  if (Object.keys(fields).length > 0) return { ok: false, fields };
  return {
    ok: true,
    value: {
      name: (name as { value: string }).value,
      note: (note as { value: string }).value,
      linked_profile_id: (linked as { value: number | null }).value,
    },
  };
}

export function checkPersonEdit(body: unknown, stored?: object): Checked<Partial<PersonInput>> {
  const record = asRecord(body);
  const row = (stored ?? {}) as Readonly<Record<string, unknown>>;
  const fields: FieldErrors = {};
  const patch: Partial<PersonInput> = {};

  if (record.name !== undefined) {
    const same =
      typeof record.name === 'string' &&
      typeof row.name === 'string' &&
      record.name.trim() === row.name.trim();
    if (!same) {
      const name = readPersonName(record.name);
      if ('error' in name) fields.name = name.error;
      else patch.name = name.value;
    }
  }
  if (record.note !== undefined) {
    const note = readPersonNote(record.note);
    if ('error' in note) fields.note = note.error;
    else if (note.value !== (typeof row.note === 'string' ? row.note : '')) {
      patch.note = note.value;
    }
  }
  if (record.linked_profile_id !== undefined) {
    const linked = readLinkedProfileId(record.linked_profile_id);
    if ('error' in linked) fields.linked_profile_id = linked.error;
    else if (linked.value !== (row.linked_profile_id ?? null)) {
      patch.linked_profile_id = linked.value;
    }
  }

  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value: patch };
}

export function readLoanRole(raw: unknown): { value: LoanRole | null } | { error: string } {
  if (isBlank(raw)) return { value: null };
  const role = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return isLoanRole(role) ? { value: role } : { error: PERSON_MESSAGES.loanRole };
}

/**
 * Validate `person_id` and `loan_role` against the row's transaction `type` and whether
 * its category holds loans (`holds_loans = 1`).
 */
export function validateTransactionLoanFields(opts: {
  type: unknown;
  categoryHoldsLoans: boolean;
  personId: number | null;
  loanRole: LoanRole | null;
}): FieldErrors {
  const fields: FieldErrors = {};
  if (!opts.categoryHoldsLoans) {
    if (opts.personId !== null) fields.person_id = PERSON_MESSAGES.personNeedsLoanCategory;
    if (opts.loanRole !== null) fields.loan_role = PERSON_MESSAGES.loanRoleNeedsLoanCategory;
    return fields;
  }
  if (opts.loanRole === 'lent' && opts.type !== 'expense') {
    fields.loan_role = PERSON_MESSAGES.lentNeedsExpense;
  } else if (opts.loanRole === 'borrowed' && opts.type !== 'income') {
    fields.loan_role = PERSON_MESSAGES.borrowedNeedsIncome;
  } else if (opts.loanRole === 'repaid' && opts.type !== 'expense' && opts.type !== 'income') {
    fields.loan_role = PERSON_MESSAGES.repaidNeedsFlow;
  }
  return fields;
}

/** Normalize a currency code for people-ledger grouping. */
export function normalizeLoanCurrency(raw: unknown, fallback = 'EUR'): string {
  if (typeof raw === 'string' && raw.trim()) return raw.trim().toUpperCase();
  return fallback.trim().toUpperCase() || 'EUR';
}

/** Normalize tiny floating-point dust near zero to exact 0. */
function cleanCents(value: number): number {
  const rounded = toCents(value);
  return Math.abs(rounded) < 0.005 ? 0 : rounded;
}

/**
 * Infer a row's `loan_role` from its cash direction and what was open with that person
 * right before the row in the same currency.
 *
 * - money out (`expense`) when you owed them (`openBefore < 0`) -> `'repaid'`
 * - money out (`expense`) otherwise -> `'lent'`
 * - money in (`income`) when they owed you (`openBefore > 0`) -> `'repaid'`
 * - money in (`income`) otherwise -> `'borrowed'`
 */
export function inferLoanRole(type: 'expense' | 'income', openBefore: number): LoanRole {
  if (type === 'expense') return openBefore <= -0.005 ? 'repaid' : 'lent';
  return openBefore >= 0.005 ? 'repaid' : 'borrowed';
}

/** Where a row in a person's ledger comes from. */
export type PersonLedgerSource = 'loan' | 'household_transfer' | 'forgiven';

/** Signed cash-flow contribution of one loan row to "open = they owe you - you owe them". */
export function loanRowDelta(type: string, amount: number): number {
  const mag = Math.abs(Number(amount) || 0);
  if (type === 'expense') return mag;
  if (type === 'income') return -mag;
  return 0;
}

/**
 * A row's contribution to what is open with its person: a forgive row closes what they owe you
 * (minus its amount, whatever its type); every other row counts by its cash direction.
 */
export function ledgerRowDelta(row: {
  type: string;
  amount: number;
  source?: PersonLedgerSource;
}): number {
  if (row.source === 'forgiven') return -Math.abs(Number(row.amount) || 0);
  return loanRowDelta(row.type, row.amount);
}

/** Whether a stored transaction row is a forgive row: it names a person in `forgives_person_id`. */
export function forgivenPersonIdOf(row: { forgives_person_id?: unknown }): number | null {
  const id = row.forgives_person_id;
  return typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Check whether a row's stored `loan_role` disagrees with what was open right before the row.
 * Returns a plain-language flag string when it disagrees, or `null` when coherent (or unset).
 */
export function loanRoleDisagreementFlag(opts: {
  type: string;
  loanRole: LoanRole | null;
  openBefore: number;
  personName: string;
  date: string;
}): string | null {
  const { type, loanRole, openBefore, personName, date } = opts;
  if (!loanRole) return null;
  const who = personName.trim() || 'this person';
  const day = formatDate(date, 'dayMonth') || date;

  if (loanRole === 'repaid') {
    if (Math.abs(openBefore) < 0.005) {
      return `Repaid, but nothing was open with ${who} on ${day}.`;
    }
    if (type === 'income' && openBefore <= -0.005) {
      return `Repaid, but you owed ${who} on ${day}.`;
    }
    if (type === 'expense' && openBefore >= 0.005) {
      return `Repaid, but ${who} owed you on ${day}.`;
    }
    return null;
  }

  if (loanRole === 'lent') {
    if (type !== 'expense') return `Lent is for money out, not money in.`;
    if (openBefore <= -0.005) {
      return `Lent, but you owed ${who} on ${day}.`;
    }
    return null;
  }

  if (loanRole === 'borrowed') {
    if (type !== 'income') return `Borrowed is for money in, not money out.`;
    if (openBefore >= 0.005) {
      return `Borrowed, but ${who} owed you on ${day}.`;
    }
    return null;
  }

  return null;
}

export interface PersonLedgerInputRow {
  id: number;
  date: string;
  description: string;
  type: string;
  amount: number;
  amount_local?: number | null;
  currency?: string | null;
  loan_role?: LoanRole | null;
  category_id?: number | null;
  category_name?: string | null;
  account_id?: number | null;
  account_name?: string | null;
  beneficiary?: string | null;
  payor?: string | null;
  notes?: string | null;
  /** Set on cross-profile household transfer legs combined into a linked person's ledger. */
  transfer_group_id?: string | null;
  transfer_role?: string | null;
  /** Set on forgive rows: the person whose loan the row forgives. */
  forgives_person_id?: number | null;
  source?: PersonLedgerSource;
}

export interface PersonLedgerRow extends PersonLedgerInputRow {
  currency: string;
  source: PersonLedgerSource;
  /** Open balance with this person in this row's currency right before this row. */
  open_before: number;
  /** Open balance with this person in this row's currency right after this row. */
  open_after: number;
  /** Plain-language note when `loan_role` disagrees with `open_before`; never rewrites the role. */
  flag: string | null;
}

export interface CurrencyOpenBalance {
  currency: string;
  /** Positive = they owe you; negative = you owe them; zero = settled. */
  open: number;
  /** Base-currency equivalent sum (for net-worth aggregation). */
  open_local: number;
}

export interface PersonLedgerComputation {
  rows: PersonLedgerRow[];
  balances: CurrencyOpenBalance[];
  last_date: string | null;
  flag_count: number;
}

/** Chronological comparator: date ASC, then id ASC. */
export function compareChronological(
  a: { date: string; id: number },
  b: { date: string; id: number }
): number {
  return a.date.localeCompare(b.date) || a.id - b.id;
}

/**
 * Given all loan rows (and optional cross-profile transfer legs) for one person,
 * sorts them chronologically, computes per-currency running open balances, and flags
 * any `loan_role` that disagrees with the open balance right before that row.
 */
export function computePersonRowLedger(
  rows: readonly PersonLedgerInputRow[],
  personName: string,
  defaultCurrency = 'EUR'
): PersonLedgerComputation {
  const ordered = [...rows].sort(compareChronological);
  const runningByCurrency = new Map<string, number>();
  const runningLocalByCurrency = new Map<string, number>();
  const result: PersonLedgerRow[] = [];
  let flagCount = 0;

  for (const row of ordered) {
    const currency = normalizeLoanCurrency(row.currency, defaultCurrency);
    const source: PersonLedgerSource =
      row.source ??
      (forgivenPersonIdOf(row) !== null
        ? 'forgiven'
        : row.transfer_group_id
          ? 'household_transfer'
          : 'loan');
    const openBefore = cleanCents(runningByCurrency.get(currency) ?? 0);
    const delta = ledgerRowDelta({ type: row.type, amount: row.amount, source });
    const openAfter = cleanCents(openBefore + delta);
    runningByCurrency.set(currency, openAfter);

    const localAmt =
      typeof row.amount_local === 'number' && Number.isFinite(row.amount_local)
        ? row.amount_local
        : row.amount;
    const prevLocal = runningLocalByCurrency.get(currency) ?? 0;
    runningLocalByCurrency.set(
      currency,
      cleanCents(prevLocal + ledgerRowDelta({ type: row.type, amount: localAmt, source }))
    );

    // Household transfer legs use transfer_role ('borrowed' / 'reimbursement') rather than
    // one-sided loan_role, so disagreement checks apply to one-sided loan rows with a loan_role.
    const role = source === 'loan' && isLoanRole(row.loan_role) ? row.loan_role : null;
    const flag =
      source === 'loan'
        ? loanRoleDisagreementFlag({
            type: row.type,
            loanRole: role,
            openBefore,
            personName,
            date: row.date,
          })
        : null;
    if (flag) flagCount += 1;

    result.push({
      ...row,
      currency,
      source,
      loan_role: role,
      open_before: openBefore,
      open_after: openAfter,
      flag,
    });
  }

  const balances: CurrencyOpenBalance[] = [];
  for (const [currency, open] of runningByCurrency) {
    if (Math.abs(open) < 0.005) continue;
    balances.push({
      currency,
      open,
      open_local: runningLocalByCurrency.get(currency) ?? open,
    });
  }
  balances.sort(
    (a, b) => Math.abs(b.open) - Math.abs(a.open) || a.currency.localeCompare(b.currency)
  );

  const lastDate = ordered.length > 0 ? ordered[ordered.length - 1]!.date : null;
  return {
    rows: result,
    balances,
    last_date: lastDate,
    flag_count: flagCount,
  };
}

/**
 * Assign chronological `loan_role`s for a batch of rows being marked as a loan with a person,
 * taking into account any existing loan rows for that person so roles follow what was open
 * right before each row.
 */
export function assignChronologicalLoanRoles<
  T extends { id: number; date: string; type: string; amount: number; currency?: string | null },
>(
  existingRows: readonly {
    id: number;
    date: string;
    type: string;
    amount: number;
    currency?: string | null;
    source?: PersonLedgerSource;
  }[],
  targetRows: readonly T[],
  defaultCurrency = 'EUR'
): Map<number, LoanRole> {
  const targetIds = new Set(targetRows.map((r) => r.id));
  const combined: {
    id: number;
    date: string;
    type: string;
    amount: number;
    currency?: string | null;
    source?: PersonLedgerSource;
  }[] = [...existingRows.filter((r) => !targetIds.has(r.id)), ...targetRows].sort(
    compareChronological
  );

  const running = new Map<string, number>();
  const assigned = new Map<number, LoanRole>();

  for (const row of combined) {
    if (row.type !== 'expense' && row.type !== 'income') continue;
    const currency = normalizeLoanCurrency(row.currency, defaultCurrency);
    const openBefore = cleanCents(running.get(currency) ?? 0);
    if (targetIds.has(row.id)) {
      assigned.set(row.id, inferLoanRole(row.type, openBefore));
    }
    const openAfter = cleanCents(openBefore + ledgerRowDelta(row));
    running.set(currency, openAfter);
  }

  return assigned;
}

export interface PersonRecord {
  id: number;
  profile_id: number;
  name: string;
  name_key: string;
  note: string;
  linked_profile_id: number | null;
  created_at?: string;
  updated_at?: string;
}

export interface HouseholdTransferLegForPerson {
  id: number;
  date: string;
  description: string;
  type: 'expense' | 'income';
  amount: number;
  amount_local?: number | null;
  currency: string;
  transfer_group_id: string;
  transfer_role: 'borrowed' | 'reimbursement';
  counterpart_profile_id: number;
  counterpart_profile_name: string;
  account_id?: number | null;
  category_id?: number | null;
  notes?: string | null;
}

export interface PersonSummaryItem {
  id: number;
  profile_id: number;
  name: string;
  note: string;
  linked_profile_id: number | null;
  linked_profile_name: string | null;
  balances: CurrencyOpenBalance[];
  is_open: boolean;
  last_date: string | null;
  row_count: number;
  flag_count: number;
  created_at?: string;
  updated_at?: string;
}

export interface HouseholdUnlinkedSummaryItem {
  profile_id: number;
  name: string;
  balances: CurrencyOpenBalance[];
  is_open: boolean;
  last_date: string | null;
  row_count: number;
}

export interface UnnamedLoanSummary {
  count: number;
  balances: CurrencyOpenBalance[];
  last_date: string | null;
}

export interface PeopleListSummary {
  people: PersonSummaryItem[];
  household_members: HouseholdUnlinkedSummaryItem[];
  unnamed: UnnamedLoanSummary;
}

/**
 * Extract cross-profile loan legs (borrowed / reimbursement) from the perspective of `activeProfileId`.
 * Each balanced cross-profile transfer between `activeProfileId` and another profile produces one
 * leg representing the cash flow from `activeProfileId`'s perspective.
 */
export function householdTransferLegsForProfile(
  activeProfileId: number,
  allCrossProfileLegs: readonly {
    id: number;
    profile_id: number;
    account_id?: number | null;
    category_id?: number | null;
    type: string;
    amount: number;
    amount_local?: number | null;
    currency?: string | null;
    date: string;
    description: string;
    notes?: string | null;
    transfer_group_id: string | null;
    transfer_role: string | null;
  }[],
  profileNames: ReadonlyMap<number, string>,
  defaultCurrency = 'EUR'
): HouseholdTransferLegForPerson[] {
  const byGroup = new Map<string, (typeof allCrossProfileLegs)[number][]>();
  for (const leg of allCrossProfileLegs) {
    if (!leg.transfer_group_id) continue;
    if (leg.transfer_role !== 'borrowed' && leg.transfer_role !== 'reimbursement') continue;
    const list = byGroup.get(leg.transfer_group_id) ?? [];
    list.push(leg);
    byGroup.set(leg.transfer_group_id, list);
  }

  const out: HouseholdTransferLegForPerson[] = [];
  for (const [gid, pair] of byGroup) {
    const outLeg = pair.find((l) => l.type === 'expense');
    const inLeg = pair.find((l) => l.type === 'income');
    if (!outLeg || !inLeg || outLeg.profile_id === inLeg.profile_id) continue;

    if (outLeg.profile_id === activeProfileId) {
      const otherId = inLeg.profile_id;
      out.push({
        id: outLeg.id,
        date: outLeg.date,
        description: outLeg.description,
        type: 'expense',
        amount: Math.abs(Number(outLeg.amount) || 0),
        amount_local: outLeg.amount_local ?? outLeg.amount,
        currency: normalizeLoanCurrency(outLeg.currency, defaultCurrency),
        transfer_group_id: gid,
        transfer_role: outLeg.transfer_role as 'borrowed' | 'reimbursement',
        counterpart_profile_id: otherId,
        counterpart_profile_name: profileNames.get(otherId) ?? `Profile #${otherId}`,
        account_id: outLeg.account_id ?? null,
        category_id: outLeg.category_id ?? null,
        notes: outLeg.notes ?? '',
      });
    } else if (inLeg.profile_id === activeProfileId) {
      const otherId = outLeg.profile_id;
      out.push({
        id: inLeg.id,
        date: inLeg.date,
        description: inLeg.description,
        type: 'income',
        amount: Math.abs(Number(inLeg.amount) || 0),
        amount_local: inLeg.amount_local ?? inLeg.amount,
        currency: normalizeLoanCurrency(inLeg.currency, defaultCurrency),
        transfer_group_id: gid,
        transfer_role: inLeg.transfer_role as 'borrowed' | 'reimbursement',
        counterpart_profile_id: otherId,
        counterpart_profile_name: profileNames.get(otherId) ?? `Profile #${otherId}`,
        account_id: inLeg.account_id ?? null,
        category_id: inLeg.category_id ?? null,
        notes: inLeg.notes ?? '',
      });
    }
  }
  return out;
}

/** Largest absolute open balance across all currencies for sorting open people first. */
function maxAbsOpen(balances: readonly CurrencyOpenBalance[]): number {
  let max = 0;
  for (const b of balances) {
    const abs = Math.abs(b.open);
    if (abs > max) max = abs;
  }
  return max;
}

/**
 * Compute the full People Ledger list summary for one profile:
 * - all `people` records (open sorted first, largest open amount first; settled below),
 *   combining one-sided loan rows and linked household transfer legs;
 * - any unlinked household member profiles that have cross-profile transfers with this profile;
 * - the `unnamed` bucket of one-sided loan rows with `person_id IS NULL`.
 */
export function computePeopleSummary(opts: {
  people: readonly PersonRecord[];
  /** Loan rows (in a loan category) and forgive rows (`forgives_person_id` set). */
  loanRows: readonly (PersonLedgerInputRow & { person_id?: number | null })[];
  householdLegs: readonly HouseholdTransferLegForPerson[];
  profileNames: ReadonlyMap<number, string>;
  defaultCurrency?: string;
}): PeopleListSummary {
  const defaultCurrency = opts.defaultCurrency ?? 'EUR';

  const rowsByPerson = new Map<number, PersonLedgerInputRow[]>();
  const unnamedRows: PersonLedgerInputRow[] = [];

  for (const row of opts.loanRows) {
    // A forgive row belongs to the person it forgives, never to the unnamed bucket.
    const forgiven = forgivenPersonIdOf(row);
    if (forgiven !== null) {
      const list = rowsByPerson.get(forgiven) ?? [];
      list.push({ ...row, source: 'forgiven' });
      rowsByPerson.set(forgiven, list);
      continue;
    }
    // Cross-profile transfer legs are attributed via householdLegs, never as unnamed or direct rows.
    if (row.transfer_group_id) continue;
    if (typeof row.person_id === 'number' && row.person_id > 0) {
      const list = rowsByPerson.get(row.person_id) ?? [];
      list.push({ ...row, source: 'loan' });
      rowsByPerson.set(row.person_id, list);
    } else {
      unnamedRows.push({ ...row, source: 'loan' });
    }
  }

  const legsByCounterpart = new Map<number, HouseholdTransferLegForPerson[]>();
  for (const leg of opts.householdLegs) {
    const list = legsByCounterpart.get(leg.counterpart_profile_id) ?? [];
    list.push(leg);
    legsByCounterpart.set(leg.counterpart_profile_id, list);
  }

  const linkedProfilesUsed = new Set<number>();
  const summaries: PersonSummaryItem[] = [];

  for (const person of opts.people) {
    const combined: PersonLedgerInputRow[] = [...(rowsByPerson.get(person.id) ?? [])];
    if (typeof person.linked_profile_id === 'number' && person.linked_profile_id > 0) {
      linkedProfilesUsed.add(person.linked_profile_id);
      for (const leg of legsByCounterpart.get(person.linked_profile_id) ?? []) {
        combined.push({
          ...leg,
          loan_role: null,
          source: 'household_transfer',
        });
      }
    }

    const ledger = computePersonRowLedger(combined, person.name, defaultCurrency);
    summaries.push({
      id: person.id,
      profile_id: person.profile_id,
      name: person.name,
      note: person.note ?? '',
      linked_profile_id: person.linked_profile_id ?? null,
      linked_profile_name:
        person.linked_profile_id != null
          ? (opts.profileNames.get(person.linked_profile_id) ?? null)
          : null,
      balances: ledger.balances,
      is_open: ledger.balances.length > 0,
      last_date: ledger.last_date,
      row_count: combined.length,
      flag_count: ledger.flag_count,
      created_at: person.created_at,
      updated_at: person.updated_at,
    });
  }

  summaries.sort((a, b) => {
    if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
    const diff = maxAbsOpen(b.balances) - maxAbsOpen(a.balances);
    if (Math.abs(diff) >= 0.005) return diff;
    return compareText(a.name, b.name);
  });

  // Unlinked household profiles that have cross-profile loan transfers with this profile.
  const householdMembers: HouseholdUnlinkedSummaryItem[] = [];
  for (const [otherProfileId, legs] of legsByCounterpart) {
    if (linkedProfilesUsed.has(otherProfileId)) continue;
    const name = opts.profileNames.get(otherProfileId) ?? `Profile #${otherProfileId}`;
    const ledger = computePersonRowLedger(
      legs.map((l) => ({ ...l, loan_role: null, source: 'household_transfer' as const })),
      name,
      defaultCurrency
    );
    householdMembers.push({
      profile_id: otherProfileId,
      name,
      balances: ledger.balances,
      is_open: ledger.balances.length > 0,
      last_date: ledger.last_date,
      row_count: legs.length,
    });
  }
  householdMembers.sort((a, b) => {
    if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
    const diff = maxAbsOpen(b.balances) - maxAbsOpen(a.balances);
    if (Math.abs(diff) >= 0.005) return diff;
    return compareText(a.name, b.name);
  });

  const unnamedLedger = computePersonRowLedger(unnamedRows, 'Not named yet', defaultCurrency);

  return {
    people: summaries,
    household_members: householdMembers,
    unnamed: {
      count: unnamedRows.length,
      balances: unnamedLedger.balances,
      last_date: unnamedLedger.last_date,
    },
  };
}

/**
 * Net-worth summary for open people-ledger positions (design open question 1 default (a)):
 * money owed to you is an asset line; money you owe is a liability line.
 * Returns `undefined` when nothing is open so responses stay unchanged for profiles without open loans.
 */
export interface PeopleLoansNetWorth {
  /** Base-currency total owed to you across all people and unlinked household members. */
  owedToYou: number;
  /** Base-currency total you owe across all people and unlinked household members (positive magnitude). */
  youOwe: number;
  /** Base-currency net position (`owedToYou - youOwe`). */
  net: number;
  /** Per-currency open figures (never converted). */
  byCurrency: Array<{ currency: string; owedToYou: number; youOwe: number; net: number }>;
}

export function computePeopleLoansNetWorth(
  summary: PeopleListSummary
): PeopleLoansNetWorth | undefined {
  return computePeopleLoansNetWorthMany([summary]);
}

export function computePeopleLoansNetWorthMany(
  summaries: readonly PeopleListSummary[]
): PeopleLoansNetWorth | undefined {
  const byCurr = new Map<string, { owedToYou: number; youOwe: number }>();
  let owedLocal = 0;
  let oweLocal = 0;

  const addBalances = (balances: readonly CurrencyOpenBalance[]) => {
    for (const b of balances) {
      if (Math.abs(b.open) < 0.005) continue;
      const entry = byCurr.get(b.currency) ?? { owedToYou: 0, youOwe: 0 };
      if (b.open > 0) {
        entry.owedToYou = toCents(entry.owedToYou + b.open);
        owedLocal = toCents(owedLocal + Math.abs(b.open_local));
      } else {
        entry.youOwe = toCents(entry.youOwe + Math.abs(b.open));
        oweLocal = toCents(oweLocal + Math.abs(b.open_local));
      }
      byCurr.set(b.currency, entry);
    }
  };

  for (const summary of summaries) {
    for (const p of summary.people) addBalances(p.balances);
    for (const h of summary.household_members) addBalances(h.balances);
    addBalances(summary.unnamed.balances);
  }

  if (byCurr.size === 0 && owedLocal === 0 && oweLocal === 0) return undefined;

  const byCurrency = [...byCurr.entries()]
    .map(([currency, v]) => ({
      currency,
      owedToYou: v.owedToYou,
      youOwe: v.youOwe,
      net: cleanCents(v.owedToYou - v.youOwe),
    }))
    .sort((a, b) => a.currency.localeCompare(b.currency));

  return {
    owedToYou: owedLocal,
    youOwe: oweLocal,
    net: cleanCents(owedLocal - oweLocal),
    byCurrency,
  };
}

/**
 * Extract the person name for a loan row during import:
 * 1. Explicit `person` column if non-empty.
 * 2. Beneficiary for money out (`expense`), Payor for money in (`income`).
 * 3. Fall back to the other counterparty column if the primary one is blank.
 * Returns `null` when all are blank ("Not named yet").
 */
export function extractLoanPersonName(row: {
  type: 'expense' | 'income';
  person?: unknown;
  beneficiary?: unknown;
  payor?: unknown;
}): string | null {
  const clean = (v: unknown): string =>
    typeof v === 'string' ? v.trim().slice(0, PERSON_NAME_MAX).trim() : '';
  const explicit = clean(row.person);
  if (explicit) return explicit;
  const primary = row.type === 'expense' ? clean(row.beneficiary) : clean(row.payor);
  if (primary) return primary;
  const fallback = row.type === 'expense' ? clean(row.payor) : clean(row.beneficiary);
  return fallback || null;
}

/** Plain-language summary line for a single open currency balance with a person. */
export function formatPersonBalancePhrase(
  personName: string,
  open: number,
  formattedAmount: string
): string {
  if (open >= 0.005) return `${personName} owes you ${formattedAmount}`;
  if (open <= -0.005) return `You owe ${personName} ${formattedAmount}`;
  return `Settled with ${personName}`;
}
