/**
 * A loan's insurance policies and one-off fees, as the Costs tab, the local-first router and the
 * Worker accept them: one set of rules and words, so both runtimes refuse the same body for the
 * same reason (shared/loanCosts.ts says what they cost).
 *
 * - A policy has a name (at most 100 characters), a yearly premium more than zero with at most two
 *   decimals, the day it renews (a real date), and whether it stops when the loan is repaid, yes
 *   unless said otherwise, stored as 1 or 0.
 * - A fee has the day it was paid (a real date), an amount more than zero with at most two
 *   decimals, and an optional note.
 * - An edit checks and writes only what it changes, as a loan's edit does. Unknown keys are dropped.
 */
import { asRecord, holds, isBlank, readDate, readFlag, readMoney, readText } from './fieldReaders';
import type { MoneyWords, Read } from './fieldReaders';
import type { Checked, FieldErrors } from './refusal';

export const POLICY_NAME_MAX = 100;

export const LOAN_COST_MESSAGES = {
  policyName: 'Name the policy, like Property insurance.',
  policyNameLength: `Keep the name to ${POLICY_NAME_MAX} characters or fewer.`,
  premium: 'Enter the yearly premium.',
  premiumNumber: 'Enter the premium as a number, like 240.',
  premiumCents: 'Use at most two decimal places, like 240.50.',
  amountPositive: 'Enter an amount more than zero.',
  amountMax: 'Enter an amount below one trillion.',
  renewal: 'Choose a day it renews on.',
  dateReal: 'Enter a real date, written like 2026-03-15.',
  untilLoanEnd: 'Say yes or no to stopping it when the loan is repaid.',
  feeDate: 'Choose the day the fee was paid.',
  fee: 'Enter the fee.',
  feeNumber: 'Enter the fee as a number, like 50.',
  feeCents: 'Use at most two decimal places, like 50.25.',
  note: 'Write the note as text.',
} as const;

const M = LOAN_COST_MESSAGES;

/** A policy as both runtimes store one. */
export interface InsuranceFields {
  name: string;
  yearly_amount: number;
  renewal_date: string;
  /** 1 or 0. */
  until_loan_end: number;
}

/** A fee as both runtimes store one. */
export interface FeeFields {
  date: string;
  amount: number;
  note: string;
}

const PREMIUM: MoneyWords = {
  missing: M.premium,
  number: M.premiumNumber,
  range: M.amountPositive,
  cents: M.premiumCents,
  max: M.amountMax,
};

const FEE: MoneyWords = {
  missing: M.fee,
  number: M.feeNumber,
  range: M.amountPositive,
  cents: M.feeCents,
  max: M.amountMax,
};

/** A required real date, or the words for a missing or unreadable one. */
function requiredDate(raw: unknown, missing: string): Read<string> {
  const read = readDate(raw, M.dateReal);
  if ('error' in read) return read;
  return read.value === null ? { error: missing } : { value: read.value };
}

type Readers<T> = { [K in keyof T]-?: (raw: unknown) => Read<T[K]> };

const POLICY: Readers<InsuranceFields> = {
  name: (raw) => {
    if (typeof raw !== 'string' || raw.trim() === '') return { error: M.policyName };
    const name = raw.trim();
    return name.length > POLICY_NAME_MAX ? { error: M.policyNameLength } : { value: name };
  },
  yearly_amount: (raw) => readMoney(raw, PREMIUM),
  renewal_date: (raw) => requiredDate(raw, M.renewal),
  until_loan_end: (raw) => {
    const read = readFlag(raw, M.untilLoanEnd, true);
    return 'error' in read ? read : { value: read.value ? 1 : 0 };
  },
};

const FEES: Readers<FeeFields> = {
  date: (raw) => requiredDate(raw, M.feeDate),
  amount: (raw) => readMoney(raw, FEE),
  note: (raw) => (isBlank(raw) ? { value: '' } : readText(raw, M.note)),
};

/** Every field of a new row, or what is wrong with each. */
function create<T>(readers: Readers<T>, body: unknown): Checked<T> {
  const record = asRecord(body);
  const value: Partial<T> = {};
  const fields: FieldErrors = {};
  for (const field of Object.keys(readers) as (keyof T & string)[]) {
    const read = readers[field](record[field]);
    if ('error' in read) fields[field] = read.error;
    else value[field] = read.value;
  }
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value: value as T };
}

/** Only the fields the body changes on `stored`, or what is wrong with them. */
function edit<T>(readers: Readers<T>, body: unknown, stored: object): Checked<Partial<T>> {
  const record = asRecord(body);
  const row = stored as Readonly<Record<string, unknown>>;
  const value: Partial<T> = {};
  const fields: FieldErrors = {};
  for (const field of Object.keys(readers) as (keyof T & string)[]) {
    const raw = record[field];
    if (raw === undefined || holds(readers[field], raw, row[field])) continue;
    const read = readers[field](raw);
    if ('error' in read) fields[field] = read.error;
    else value[field] = read.value;
  }
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value };
}

export const checkInsuranceCreate = (body: unknown): Checked<InsuranceFields> =>
  create(POLICY, body);
export const checkInsuranceEdit = (
  body: unknown,
  stored: object
): Checked<Partial<InsuranceFields>> => edit(POLICY, body, stored);
export const checkFeeCreate = (body: unknown): Checked<FeeFields> => create(FEES, body);
export const checkFeeEdit = (body: unknown, stored: object): Checked<Partial<FeeFields>> =>
  edit(FEES, body, stored);
