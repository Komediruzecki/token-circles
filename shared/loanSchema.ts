/**
 * A loan, its rate periods and its extra payments, as the Loans page, the local-first router and
 * the Worker accept them.
 *
 * One set of rules and one set of messages, so both runtimes refuse the same body for the same
 * reason, in the same words, and the Loans forms run the same check before they send anything.
 * The two used to disagree (docs/plans/2026-10-07-form-errors.md, "Other entities"):
 *
 * - Local-first required every field of a loan, in zod's words; the Worker checked none. A loan
 *   without a name answered 500 there, and one without a rate was saved at 5 %.
 * - Local-first stored the body as it came, keys the app never reads included, and the Worker
 *   stored a rate period's rate or months as whatever was sent.
 * - An extra payment was checked by both, one field at a time, and an amount with three decimals
 *   was rounded rather than refused.
 *
 * The rules:
 *
 * - A loan's name is required, at most 100 characters.
 * - The amount borrowed is more than zero, at most two decimal places, below one trillion.
 * - The interest rate is required: a number from 0 to 100. 0 is an interest-free loan. A rate is a
 *   percentage, not money, so it keeps every decimal it is given (6.875 %).
 * - The term is a whole number of monthly payments from 1 to MAX_TERM_MONTHS, the most the
 *   schedule amortises.
 * - The date of the first payment is required, a real date, YYYY-MM-DD.
 * - A rate period charges its rate, a number from 0 to 100, from one of the loan's payments to a
 *   later one, or to the end of the loan when its last payment is left empty (or 0, as older
 *   versions sent it). A loan carries its rate periods as a list, `rate_periods`; a missing or
 *   empty list is none.
 * - An extra payment goes with one of the loan's payments, and is an amount more than zero, at
 *   most two decimal places, with an optional note.
 * - A field an edit leaves out is left alone, and so is one it sends back unchanged (decision 2).
 *   A rate period an edit sends back unchanged is kept as it is stored; one it adds or changes is
 *   checked. Unknown keys are dropped.
 *
 * The bank's terms (shared/loanSchedule.ts, "A loan that follows its bank") are all optional, and
 * empty is what a loan without them stores, which calculates as the app always has:
 *
 * - The repayment type is 'annuity', 'annuity_residual' or 'equal_principal'.
 * - The residual value is an amount more than zero, at most two decimal places, below the amount
 *   borrowed. 'annuity_residual' requires one; 'equal_principal' may have one; any other type
 *   keeps none, so changing the type away from them clears it.
 * - The interest method is 'proportional' or 'conformal'.
 * - The bank rounding is yes or no, stored as 1 or 0, the way both runtimes keep a flag.
 * - The payout date is a real date on or before the first payment's.
 * - The interest-only months are a whole number below the term; 0 is none.
 * - An extra payment may carry the day it was paid, `paid_on`, from the loan's first payment to its
 *   last. With one, the payment it goes with is the last one due on or before that day, whatever
 *   month was sent: the day decides.
 *
 * Fields that depend on each other are checked together whenever an edit changes either one: the
 * residual against the amount borrowed and the type, the payout against the first payment, the
 * interest-only months against the term.
 *
 * Net worth (migration 0075, shared/netWorth.ts):
 *
 * - `in_net_worth` is yes or no, stored as 1 or 0, or empty (not answered yet). A new loan the
 *   body says nothing about counts: 1. An edit that sends it empty takes the answer back.
 * - `property_account_id` names the property account the loan paid for, or nothing. Which
 *   accounts it may name is up to the runtime: a property in the loan's own profile
 *   (`LOAN_MESSAGES.propertyAccount`).
 *
 * A refusal of a rate period in a loan's list is said at `rate_periods.<index>.<field>`, the
 * period's place in the list sent, so a form can mark the field in that row.
 */
import { formatDate } from './dateFormat';
import {
  asNumber,
  asRecord,
  holds,
  isBlank,
  readDate,
  readFlag,
  readMoney,
  readText,
} from './fieldReaders';
import type { MoneyWords, Read } from './fieldReaders';
import { addCalendarMonths, MAX_TERM_MONTHS, paymentsDueBy } from './loanSchedule';
import type { InterestMethod, RepaymentType } from './loanSchedule';
import { toCents } from './money';
import type { Checked, FieldErrors } from './refusal';

export const LOAN_NAME_MAX = 100;
/** The highest rate a loan or a rate period may charge, in percent a year. */
export const LOAN_RATE_MAX = 100;

/** The words for each refusal. A form shows them under the field; a summary joins them. */
export const LOAN_MESSAGES = {
  name: 'Give the loan a name.',
  nameLength: `Keep the name to ${LOAN_NAME_MAX} characters or fewer.`,
  principal: 'Enter the amount you borrowed.',
  principalNumber: 'Enter the amount as a number, like 15000.',
  amountPositive: 'Enter an amount more than zero.',
  principalCents: 'Use at most two decimal places, like 15000.50.',
  amountMax: 'Enter an amount below one trillion.',
  rate: 'Enter the interest rate, or 0 for an interest-free loan.',
  rateNumber: 'Enter the rate as a number, like 4.5.',
  rateRange: `Enter a rate from 0 to ${LOAN_RATE_MAX}.`,
  term: 'Enter the term in months, like 60.',
  termRange: `Enter a whole number of months from 1 to ${MAX_TERM_MONTHS}.`,
  startDate: 'Choose the date the first payment is due.',
  startDateReal: 'Enter a real date, written like 2026-03-15.',
  ratePeriods: 'Send the rate periods as a list.',
  periodRate: 'Enter the rate for these payments.',
  extraMonth: 'Choose which payment the extra payment goes with.',
  extraAmount: 'Enter the amount of the extra payment.',
  extraAmountNumber: 'Enter the amount as a number, like 1000.',
  extraAmountCents: 'Use at most two decimal places, like 1000.50.',
  note: 'Write the note as text.',
  repaymentType: 'Choose the loan type from the list.',
  residual: 'Enter the residual value: what the last installment repays on top.',
  residualNumber: 'Enter the residual value as a number, like 30000.',
  residualCents: 'Use at most two decimal places, like 30000.50.',
  residualBelow: 'Keep the residual value below the amount borrowed.',
  interestMethod: 'Choose how the bank turns the yearly rate into a monthly one.',
  bankRounding: 'Say yes or no to rounding like the bank.',
  payoutDateReal: 'Enter a real date, written like 2026-03-15.',
  payoutAfterStart: 'Choose a payout day on or before the first payment is due.',
  interestOnly: 'Enter a whole number of months, like 6, or leave it empty for none.',
  interestOnlyTerm: 'Keep the interest-only months below the term.',
  paidOnReal: 'Enter a real date, written like 2026-03-15, or leave it empty.',
  paidOnUnknown: "This loan's first payment date cannot be read, so there is no day to count from.",
  inNetWorth: 'Say yes or no to counting the loan in net worth.',
  propertyAccount: 'Choose one of your property accounts, or none.',
} as const;

const M = LOAN_MESSAGES;

/** Where a rate period may start: one of the loan's payments, 1 to `last`. */
export function periodStartMessage(last: number): string {
  return `Enter a payment from 1 to ${last}.`;
}

/** Where a rate period may end: from its first payment to the loan's last, or at the end. */
export function periodEndMessage(first: number, last: number): string {
  return `Enter a payment from ${first} to ${last}, or leave it empty for the end of the loan.`;
}

/** The days an extra payment may be paid on: from the loan's first payment to its last. */
export function paidOnRangeMessage(first: string, last: string): string {
  return `Choose a day from ${formatDate(first)} to ${formatDate(last)}, the loan's first and last payment.`;
}

/** A stretch of payments charged at its own rate, as both runtimes store one. */
export interface RatePeriodFields {
  rate: number;
  start_month: number;
  /** The last payment at this rate; null runs to the end of the loan. */
  end_month: number | null;
}

/** The bank's terms a loan may carry, each empty (null) when it has none. */
export interface BankTermFields {
  repayment_type: RepaymentType | null;
  residual_amount: number | null;
  interest_method: InterestMethod | null;
  /** 1 or 0. */
  bank_rounding: number | null;
  payout_date: string | null;
  interest_only_months: number | null;
}

/** The bank's terms, as they are named. */
export const BANK_TERM_FIELDS = [
  'repayment_type',
  'residual_amount',
  'interest_method',
  'bank_rounding',
  'payout_date',
  'interest_only_months',
] as const satisfies readonly (keyof BankTermFields)[];

/** The fields a loan body may carry. */
export interface LoanFields extends BankTermFields {
  name: string;
  principal: number;
  interest_rate: number;
  term_months: number;
  start_date: string;
  rate_periods: RatePeriodFields[];
  /** 1 counts what it owes in net worth, 0 leaves it out, null is not answered yet. */
  in_net_worth: number | null;
  /** The property account it paid for; null for none. */
  property_account_id: number | null;
}

/** What an edit changes: any of a loan's fields, the rate periods as the whole new list. */
export type LoanEdit = Partial<LoanFields>;

/** An extra payment, as both runtimes store one. */
export interface ExtraPaymentFields {
  /** The payment it goes with, counting the first as 1: with a `paid_on`, the last due by then. */
  month: number;
  amount: number;
  note: string;
  /** YYYY-MM-DD the bank booked it, when that is a day of its own; null or absent otherwise. */
  paid_on?: string | null;
}

type Scalar = Exclude<keyof LoanFields, 'rate_periods'>;

const PRINCIPAL: MoneyWords = {
  missing: M.principal,
  number: M.principalNumber,
  range: M.amountPositive,
  cents: M.principalCents,
  max: M.amountMax,
};

const RESIDUAL: MoneyWords = {
  missing: M.residual,
  number: M.residualNumber,
  range: M.amountPositive,
  cents: M.residualCents,
  max: M.amountMax,
};

const REPAYMENT_TYPES: readonly RepaymentType[] = [
  'annuity',
  'annuity_residual',
  'equal_principal',
];
const INTEREST_METHODS: readonly InterestMethod[] = ['proportional', 'conformal'];

/** One of `choices`, or null when blank. */
function readChoice<T extends string>(
  raw: unknown,
  choices: readonly T[],
  message: string
): Read<T | null> {
  if (isBlank(raw)) return { value: null };
  const text = typeof raw === 'string' ? raw.trim() : '';
  return (choices as readonly string[]).includes(text) ? { value: text as T } : { error: message };
}

/** The types that may carry a residual value; 'annuity_residual' must. */
const takesResidual = (type: unknown): boolean =>
  type === 'annuity_residual' || type === 'equal_principal';

const EXTRA_AMOUNT: MoneyWords = {
  missing: M.extraAmount,
  number: M.extraAmountNumber,
  range: M.amountPositive,
  cents: M.extraAmountCents,
  max: M.amountMax,
};

/** A rate in percent a year: a number from 0 to LOAN_RATE_MAX, every decimal kept. */
function readRate(raw: unknown, missing: string): Read<number> {
  if (isBlank(raw)) return { error: missing };
  const rate = asNumber(raw);
  if (rate === null) return { error: M.rateNumber };
  if (rate < 0 || rate > LOAN_RATE_MAX) return { error: M.rateRange };
  return { value: rate === 0 ? 0 : rate };
}

/** A whole number from `first` to `last`, or null when it is not one. */
function wholeWithin(raw: unknown, first: number, last: number): number | null {
  const n = asNumber(raw);
  return n !== null && Number.isInteger(n) && n >= first && n <= last ? n : null;
}

/** The term, a whole number of payments the schedule can amortise. */
function readTerm(raw: unknown): Read<number> {
  if (isBlank(raw)) return { error: M.term };
  const term = wholeWithin(raw, 1, MAX_TERM_MONTHS);
  return term === null ? { error: M.termRange } : { value: term };
}

const READERS: { [K in Scalar]: (raw: unknown) => Read<LoanFields[K]> } = {
  name: (raw) => {
    if (typeof raw !== 'string' || raw.trim() === '') return { error: M.name };
    const name = raw.trim();
    return name.length > LOAN_NAME_MAX ? { error: M.nameLength } : { value: name };
  },
  principal: (raw) => readMoney(raw, PRINCIPAL),
  interest_rate: (raw) => readRate(raw, M.rate),
  term_months: readTerm,
  start_date: (raw) => {
    const read = readDate(raw, M.startDateReal);
    if ('error' in read) return read;
    return read.value === null ? { error: M.startDate } : { value: read.value };
  },
  repayment_type: (raw) => readChoice(raw, REPAYMENT_TYPES, M.repaymentType),
  residual_amount: (raw) => (isBlank(raw) ? { value: null } : readMoney(raw, RESIDUAL)),
  interest_method: (raw) => readChoice(raw, INTEREST_METHODS, M.interestMethod),
  bank_rounding: (raw) => {
    if (isBlank(raw)) return { value: null };
    const read = readFlag(raw, M.bankRounding, false);
    return 'error' in read ? read : { value: read.value ? 1 : 0 };
  },
  payout_date: (raw) => readDate(raw, M.payoutDateReal),
  interest_only_months: (raw) => {
    if (isBlank(raw) || raw === 0 || raw === '0') return { value: null };
    const months = wholeWithin(raw, 1, MAX_TERM_MONTHS);
    return months === null ? { error: M.interestOnly } : { value: months };
  },
  in_net_worth: (raw) => {
    if (isBlank(raw)) return { value: null };
    const read = readFlag(raw, M.inNetWorth, false);
    return 'error' in read ? read : { value: read.value ? 1 : 0 };
  },
  property_account_id: (raw) => {
    if (isBlank(raw) || raw === 0 || raw === '0') return { value: null };
    const id = asNumber(raw);
    return id !== null && Number.isSafeInteger(id) && id > 0
      ? { value: id }
      : { error: M.propertyAccount };
  },
};

/** The net worth fields, which a new loan's body may leave out: it then counts, with no property. */
const NET_WORTH_DEFAULTS = { in_net_worth: 1, property_account_id: null } as const;
const isNetWorthField = (field: string): field is keyof typeof NET_WORTH_DEFAULTS =>
  field in NET_WORTH_DEFAULTS;

const SCALARS = Object.keys(READERS) as Scalar[];

/**
 * The last payment a rate period or an extra payment may name: the loan's term, within what the
 * schedule amortises. A loan without a usable term falls back to MAX_TERM_MONTHS, so the period is
 * judged on its own and the term is refused at its own field.
 */
export function lastPaymentOf(termMonths: unknown): number {
  const term = asNumber(termMonths);
  return term !== null && term >= 1 ? Math.min(Math.floor(term), MAX_TERM_MONTHS) : MAX_TERM_MONTHS;
}

/** An end month sent as nothing: empty, null, or 0, which older versions sent for the end. */
const isOpenEnd = (raw: unknown): boolean => isBlank(raw) || raw === 0 || raw === '0';

/**
 * One rate period, every field read, or what is wrong with each. A period that ends before it
 * starts is refused at its end, whose words name the payments it may end on.
 */
function readPeriod(raw: unknown, last: number): { value?: RatePeriodFields; fields: FieldErrors } {
  const body = asRecord(raw);
  const fields: FieldErrors = {};
  const rate = readRate(body.rate, M.periodRate);
  if ('error' in rate) fields.rate = rate.error;
  const start = isBlank(body.start_month) ? null : wholeWithin(body.start_month, 1, last);
  if (start === null) fields.start_month = periodStartMessage(last);
  let end: number | null = null;
  if (!isOpenEnd(body.end_month)) {
    end = wholeWithin(body.end_month, start ?? 1, last);
    if (end === null) fields.end_month = periodEndMessage(start ?? 1, last);
  }
  if (Object.keys(fields).length > 0) return { fields };
  return {
    value: { rate: (rate as { value: number }).value, start_month: start!, end_month: end },
    fields,
  };
}

/** A stored rate period as the rules read it, whatever shape a runtime keeps it in. */
function storedPeriod(raw: unknown): RatePeriodFields {
  const row = asRecord(raw);
  const end = isOpenEnd(row.end_month) ? null : asNumber(row.end_month);
  return {
    rate: asNumber(row.rate) ?? Number.NaN,
    start_month: asNumber(row.start_month) ?? Number.NaN,
    end_month: end,
  };
}

/** Whether a sent rate period says what a stored one holds: the same rate and the same months. */
function samePeriod(sent: unknown, stored: RatePeriodFields): boolean {
  const body = asRecord(sent);
  const end = isOpenEnd(body.end_month) ? null : asNumber(body.end_month);
  return (
    asNumber(body.rate) === stored.rate &&
    asNumber(body.start_month) === stored.start_month &&
    end === stored.end_month
  );
}

/**
 * A loan's rate periods: the list to store, or each refused field at `rate_periods.<i>.<field>`.
 * A period that `stored` already holds, matched by its rate and months, is kept as stored and not
 * checked; each stored period matches one sent period at most.
 */
function readPeriods(
  raw: unknown,
  last: number,
  stored: readonly unknown[] = []
): { value?: RatePeriodFields[]; fields: FieldErrors } {
  if (isBlank(raw)) return { value: [], fields: {} };
  if (!Array.isArray(raw)) return { fields: { rate_periods: M.ratePeriods } };
  const unused = stored.map(storedPeriod);
  const value: RatePeriodFields[] = [];
  const fields: FieldErrors = {};
  raw.forEach((sent, index) => {
    const kept = unused.findIndex((period) => samePeriod(sent, period));
    if (kept >= 0) {
      value.push(unused[kept]);
      unused.splice(kept, 1);
      return;
    }
    const read = readPeriod(sent, last);
    if (read.value) value.push(read.value);
    for (const [field, message] of Object.entries(read.fields)) {
      fields[`rate_periods.${index}.${field}`] = message;
    }
  });
  return Object.keys(fields).length > 0 ? { fields } : { value, fields };
}

/** Whether two lists of rate periods are the same periods in the same order. */
function samePeriods(a: readonly RatePeriodFields[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((period, i) => samePeriod(period, storedPeriod(b[i])));
}

/**
 * The bank's terms that depend on each other, read as the loan will hold them: `value` after the
 * edit over `stored` before it. Each combination is checked when the body changes one of its
 * fields (`changed`) and neither is refused on its own already; what cannot be is said at the field
 * it is about. A residual the type no longer takes is cleared.
 */
function checkTogether(
  value: Partial<LoanFields>,
  stored: Readonly<Record<string, unknown>>,
  changed: ReadonlySet<string>,
  fields: FieldErrors
): void {
  const now = (field: keyof LoanFields): unknown => (field in value ? value[field] : stored[field]);
  const touched = (...names: (keyof LoanFields)[]) =>
    names.some((name) => changed.has(name)) && names.every((name) => !fields[name]);

  if (touched('repayment_type', 'residual_amount', 'principal')) {
    const type = now('repayment_type');
    const residual = asNumber(now('residual_amount'));
    const principal = asNumber(now('principal'));
    if (!takesResidual(type)) {
      if (residual !== null) value.residual_amount = null;
    } else if (residual === null) {
      if (type === 'annuity_residual') fields.residual_amount = M.residual;
    } else if (principal !== null && residual >= principal) {
      fields.residual_amount = M.residualBelow;
    }
  }
  if (touched('payout_date', 'start_date')) {
    const payout = now('payout_date');
    const start = now('start_date');
    // A start stored with a time after its day still compares by the day.
    if (typeof payout === 'string' && typeof start === 'string' && payout > start) {
      fields.payout_date = M.payoutAfterStart;
    }
  }
  if (touched('interest_only_months', 'term_months')) {
    const months = asNumber(now('interest_only_months'));
    const term = asNumber(now('term_months'));
    if (months !== null && term !== null && months >= term) {
      fields.interest_only_months = M.interestOnlyTerm;
    }
  }
}

/** Whether `field` is one of the bank's terms, which a body may leave out altogether. */
const isBankTerm = (field: string): boolean =>
  (BANK_TERM_FIELDS as readonly string[]).includes(field);

/**
 * A new loan: every field, its rate periods checked against its term, or why not. The bank's terms
 * are in the value only when the body sends them: left out, each is stored empty.
 */
export function checkLoanCreate(body: unknown): Checked<LoanFields> {
  const record = asRecord(body);
  const value: Partial<LoanFields> = {};
  const fields: FieldErrors = {};
  for (const field of SCALARS) {
    if (isBankTerm(field) && record[field] === undefined) continue;
    if (isNetWorthField(field) && isBlank(record[field])) {
      (value as Record<string, unknown>)[field] = NET_WORTH_DEFAULTS[field];
      continue;
    }
    const read = READERS[field](record[field]);
    if ('error' in read) fields[field] = read.error;
    else (value as Record<string, unknown>)[field] = read.value;
  }
  checkTogether(value, {}, new Set(SCALARS), fields);
  const periods = readPeriods(record.rate_periods, lastPaymentOf(value.term_months));
  Object.assign(fields, periods.fields);
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  return { ok: true, value: { ...(value as LoanFields), rate_periods: periods.value ?? [] } };
}

/**
 * An edit of a stored loan: only the fields whose value the body changes, or why not.
 *
 * A field sent with the value the row already holds is neither checked nor written, so a loan an
 * older version stored with a name over 100 characters or a term the schedule cannot amortise can
 * still be renamed: the Loans form sends every field it shows on every save. Rate periods left out
 * of the body are left alone. Sent, they replace the stored ones: the result carries the new list
 * when it differs from the stored one, each period the loan already had kept as stored, each new or
 * changed one checked against the loan's term after the edit.
 *
 * `stored` is the loan as either runtime holds it, with its `rate_periods`, or the values a form
 * opened with.
 */
export function checkLoanEdit(body: unknown, stored: object): Checked<LoanEdit> {
  const record = asRecord(body);
  const row = stored as Readonly<Record<string, unknown>>;
  const value: LoanEdit = {};
  const fields: FieldErrors = {};
  const changed = new Set<string>();
  for (const field of SCALARS) {
    const raw = record[field];
    if (raw === undefined || holds(READERS[field], raw, row[field])) continue;
    changed.add(field);
    const read = READERS[field](raw);
    if ('error' in read) fields[field] = read.error;
    else (value as Record<string, unknown>)[field] = read.value;
  }
  checkTogether(value, row, changed, fields);
  if (record.rate_periods !== undefined) {
    const storedPeriods = Array.isArray(row.rate_periods) ? row.rate_periods : [];
    const last = lastPaymentOf(value.term_months ?? row.term_months);
    const periods = readPeriods(record.rate_periods, last, storedPeriods);
    Object.assign(fields, periods.fields);
    if (periods.value && !samePeriods(periods.value, storedPeriods)) {
      value.rate_periods = periods.value;
    }
  }
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value };
}

/** A rate period added on its own (POST /api/loans/:id/rates), checked against the loan's term. */
export function checkRatePeriodCreate(
  body: unknown,
  termMonths: unknown
): Checked<RatePeriodFields> {
  const read = readPeriod(body, lastPaymentOf(termMonths));
  return read.value ? { ok: true, value: read.value } : { ok: false, fields: read.fields };
}

/**
 * A change to one stored rate period (PUT /api/loans/:id/rates/:rateId): only what it changes.
 * Its months are read as a pair: moving its start past an end the body leaves alone is refused at
 * the end, as a new period would be.
 */
export function checkRatePeriodEdit(
  body: unknown,
  stored: object,
  termMonths: unknown
): Checked<Partial<RatePeriodFields>> {
  const record = asRecord(body);
  const kept = storedPeriod(stored);
  const last = lastPaymentOf(termMonths);
  const sent = (field: keyof RatePeriodFields) => record[field] !== undefined;
  const merged = {
    rate: sent('rate') ? record.rate : kept.rate,
    start_month: sent('start_month') ? record.start_month : kept.start_month,
    end_month: sent('end_month') ? record.end_month : kept.end_month,
  };
  const changed = {
    rate: sent('rate') && asNumber(record.rate) !== kept.rate,
    start_month: sent('start_month') && asNumber(record.start_month) !== kept.start_month,
    end_month:
      sent('end_month') &&
      (isOpenEnd(record.end_month) ? null : asNumber(record.end_month)) !== kept.end_month,
  };
  const read = readPeriod(merged, last);
  const fields: FieldErrors = {};
  // The months are a pair: either one changed makes both the period's own question.
  const months = changed.start_month || changed.end_month;
  if (changed.rate && read.fields.rate) fields.rate = read.fields.rate;
  if (changed.start_month && read.fields.start_month) fields.start_month = read.fields.start_month;
  if (months && read.fields.end_month) fields.end_month = read.fields.end_month;
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  const value: Partial<RatePeriodFields> = {};
  const rate = readRate(record.rate, M.periodRate);
  if (changed.rate && 'value' in rate) value.rate = rate.value;
  if (changed.start_month) value.start_month = asNumber(record.start_month) as number;
  if (changed.end_month) {
    value.end_month = isOpenEnd(record.end_month) ? null : (asNumber(record.end_month) as number);
  }
  return { ok: true, value };
}

const EXTRA_READERS: {
  [K in keyof ExtraPaymentFields]-?: (raw: unknown, last: number) => Read<ExtraPaymentFields[K]>;
} = {
  month: (raw, last) => {
    const month = wholeWithin(raw, 1, last);
    return month === null ? { error: M.extraMonth } : { value: month };
  },
  amount: (raw) => readMoney(raw, EXTRA_AMOUNT),
  note: (raw) => readText(raw, M.note),
  paid_on: (raw) => readDate(raw, M.paidOnReal),
};

const EXTRA_FIELDS = Object.keys(EXTRA_READERS) as (keyof ExtraPaymentFields)[];

/**
 * The payment an extra payment paid on `paidOn` goes with: the last one due on or before that day,
 * from the first payment, due on `startDate`, to the loan's last, payment `last`. Refused outside
 * them, and for a loan whose first payment date cannot be read.
 */
function monthOfDay(paidOn: string, startDate: unknown, last: number): Read<number> {
  const first = addCalendarMonths(typeof startDate === 'string' ? startDate : '', 0);
  if (!first) return { error: M.paidOnUnknown };
  const lastDue = addCalendarMonths(first, last - 1);
  if (paidOn < first || paidOn > lastDue) return { error: paidOnRangeMessage(first, lastDue) };
  return { value: paymentsDueBy(first, paidOn) ?? 1 };
}

/**
 * A new extra payment: the payment it goes with, within the loan's term, the amount, a note, and
 * the day it was paid when it has one. With a day the day decides the payment, from the loan's
 * first payment date, `startDate`, and the month sent is not read.
 */
export function checkExtraPaymentCreate(
  body: unknown,
  termMonths: unknown,
  startDate?: unknown
): Checked<ExtraPaymentFields> {
  const record = asRecord(body);
  const last = lastPaymentOf(termMonths);
  const value: Partial<ExtraPaymentFields> = {};
  const fields: FieldErrors = {};
  const paidOn = EXTRA_READERS.paid_on(record.paid_on, last);
  const onADay = 'value' in paidOn && paidOn.value !== null;
  for (const field of EXTRA_FIELDS) {
    // A day sent, readable or not, is what the payment goes by: the month is not asked for.
    if (field === 'month' && !isBlank(record.paid_on)) continue;
    // Left out, no day: stored without one, as every extra payment before days were.
    if (field === 'paid_on' && record.paid_on === undefined) continue;
    const read = EXTRA_READERS[field](record[field], last);
    if ('error' in read) fields[field] = read.error;
    else (value as Record<string, unknown>)[field] = read.value;
  }
  if (onADay) {
    const month = monthOfDay(paidOn.value!, startDate, last);
    if ('error' in month) fields.paid_on = month.error;
    else value.month = month.value;
  }
  return Object.keys(fields).length > 0
    ? { ok: false, fields }
    : { ok: true, value: value as ExtraPaymentFields };
}

/**
 * A change to a stored extra payment: only what it changes. One that goes with a payment past a
 * term since shortened keeps its month while its amount or note changes. One with a day, sent or
 * kept, goes with the payment its day falls after, from the loan's first payment date,
 * `startDate`: the month is worked out again from the day, and written when it differs.
 */
export function checkExtraPaymentEdit(
  body: unknown,
  stored: object,
  termMonths: unknown,
  startDate?: unknown
): Checked<Partial<ExtraPaymentFields>> {
  const record = asRecord(body);
  const row = stored as Readonly<Record<string, unknown>>;
  const last = lastPaymentOf(termMonths);
  const value: Partial<ExtraPaymentFields> = {};
  const fields: FieldErrors = {};
  const kept = (field: keyof ExtraPaymentFields) =>
    row[field] ?? (field === 'note' ? '' : field === 'paid_on' ? null : undefined);
  for (const field of EXTRA_FIELDS) {
    const raw = record[field];
    const read = (r: unknown) => EXTRA_READERS[field](r, last);
    if (raw === undefined || holds(read, raw, kept(field))) continue;
    const checked = read(raw);
    if ('error' in checked) fields[field] = checked.error;
    else (value as Record<string, unknown>)[field] = checked.value;
  }
  const day = 'paid_on' in value ? value.paid_on : kept('paid_on');
  if (typeof day === 'string' && !fields.paid_on) {
    // The day decides: a month sent with it is not read.
    delete value.month;
    delete fields.month;
    const month = monthOfDay(day, startDate, last);
    if ('error' in month) {
      if ('paid_on' in value) fields.paid_on = month.error;
    } else if (month.value !== asNumber(row.month)) {
      value.month = month.value;
    }
  }
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value };
}

/**
 * What a loan's list row says about its extra payments: how many are saved, and their total to the
 * cent. It adds up the saved ones, not what the schedule applies: one with a payment after the
 * loan is paid off counts, though the schedule never reaches it (shared/fixtures/loanFormParity.ts
 * holds both runtimes to that), and one larger than what is left counts in full, though the
 * schedule takes only what is owed. A loan without any has a total of 0. The Worker's list summed
 * them in SQL, which answers null for no rows (the contract's `loan-total-prepaid-none`), and
 * local-first answered 0.
 */
export function extraPaymentTotals(extras: readonly { amount?: unknown }[] | null | undefined): {
  total_prepaid: number;
  prepayment_count: number;
} {
  const list = extras ?? [];
  const total = list.reduce((sum, extra) => sum + (asNumber(extra.amount) ?? 0), 0);
  return { total_prepaid: toCents(total), prepayment_count: list.length };
}
