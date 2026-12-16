/**
 * "Forgive the rest" (design spec 10.6, open question 2): what a person still owes you in one
 * currency becomes ordinary spending in a category you pick, dated the day you forgive it. The row
 * names the person in `forgives_person_id`, so their ledger counts it as closing the loan
 * (shared/peopleLedger.ts ledgerRowDelta), and deleting the row opens the loan again.
 *
 * Shared by the Worker (worker/src/routes/people.ts) and the local-first router
 * (frontend/src/core/storage/handlers/people.ts), so both refuse the same bodies with the same words
 * and store the same row.
 */
import { toCents } from './money';
import { normalizeLoanCurrency } from './peopleLedger';
import { isCalendarDate, TRANSACTION_MESSAGES } from './transactionSchema';
import type { CurrencyOpenBalance } from './peopleLedger';
import type { Checked, FieldErrors } from './refusal';

export const FORGIVE_MESSAGES = {
  currency: 'Choose the currency to forgive.',
  nothingOwed: (currency: string) => `Nothing is owed to you in ${currency}.`,
  category: 'Pick a spending category, not a loan category.',
  date: TRANSACTION_MESSAGES.date,
  /** An edit that would turn a forgive row back into a loan row, or into money in. */
  rowForgives: 'This row forgives a loan. Delete it to open the loan again.',
  /** An edit that would put a forgive row on an account, which would spend the money twice. */
  rowOffAccounts: 'A forgive row stays off your accounts: the money left one when you lent it.',
} as const;

/** The category facts the check needs: one of the profile's own categories, or none. */
export interface ForgiveCategory {
  id: number;
  type: string;
  holds_loans?: unknown;
}

export interface ForgiveContext {
  /** Today on the person's calendar, YYYY-MM-DD: the date when the body sends none. */
  today: string;
  /** What is open with the person now, per currency (computePersonRowLedger's balances). */
  balances: readonly CurrencyOpenBalance[];
  /** The profile's category with this id, or null when it has none. */
  categoryOf: (id: number) => ForgiveCategory | null;
}

export interface ForgiveInput {
  currency: string;
  category_id: number;
  date: string;
  /** What they owe you in `currency`, which the row forgives. Always > 0. */
  amount: number;
  /** The same in the base currency, as the ledger counted it. */
  amount_local: number;
}

function asRecord(body: unknown): Record<string, unknown> {
  return body !== null && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

function readCategoryId(raw: unknown): number | null {
  const id = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.trim()) : NaN;
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Check a forgive body (`{ currency, category_id, date? }`) against what is open with the person. */
export function checkForgive(body: unknown, ctx: ForgiveContext): Checked<ForgiveInput> {
  const record = asRecord(body);
  const fields: FieldErrors = {};

  let currency = '';
  let open: CurrencyOpenBalance | undefined;
  if (typeof record.currency !== 'string' || record.currency.trim() === '') {
    fields.currency = FORGIVE_MESSAGES.currency;
  } else {
    currency = normalizeLoanCurrency(record.currency);
    open = ctx.balances.find((b) => normalizeLoanCurrency(b.currency) === currency);
    if (!open || open.open < 0.005) fields.currency = FORGIVE_MESSAGES.nothingOwed(currency);
  }

  const categoryId = readCategoryId(record.category_id);
  const category = categoryId !== null ? ctx.categoryOf(categoryId) : null;
  if (!category || category.type !== 'expense' || Boolean(category.holds_loans)) {
    fields.category_id = FORGIVE_MESSAGES.category;
  }

  let date = ctx.today;
  const rawDate = record.date;
  if (rawDate !== undefined && rawDate !== null && rawDate !== '') {
    const text = typeof rawDate === 'string' ? rawDate.trim() : '';
    if (isCalendarDate(text)) date = text;
    else fields.date = FORGIVE_MESSAGES.date;
  }

  if (Object.keys(fields).length > 0) return { ok: false, fields };
  const amount = toCents(open!.open);
  const local = Number.isFinite(open!.open_local) ? toCents(open!.open_local) : amount;
  return {
    ok: true,
    value: { currency, category_id: categoryId!, date, amount, amount_local: local },
  };
}

/** The description a forgive row carries. */
export function forgiveDescription(personName: string): string {
  const name = personName.trim() || 'this person';
  return `Forgave the rest of ${name}'s loan`;
}

/**
 * The transaction a checked forgive stores: spending of what is open, in the picked category, on
 * no account (the money left an account when it was lent, so no balance moves), naming the person
 * in `forgives_person_id` and leaving `person_id` and `loan_role` empty, so the rules for ordinary
 * categories apply to it as to any other row.
 */
export function planForgive(opts: {
  input: ForgiveInput;
  person: { id: number; name: string };
  baseCurrency: string;
}) {
  const { input, person } = opts;
  const foreign = input.currency !== normalizeLoanCurrency(opts.baseCurrency);
  const amountLocal = foreign ? input.amount_local : input.amount;
  const rate =
    foreign && input.amount > 0 ? Math.round((amountLocal / input.amount) * 1e6) / 1e6 : 1;
  return {
    type: 'expense' as const,
    description: forgiveDescription(person.name),
    amount: input.amount,
    currency: input.currency,
    amount_local: amountLocal,
    exchange_rate: rate,
    date: input.date,
    category_id: input.category_id,
    account_id: null,
    transfer_account_id: null,
    beneficiary: '',
    payor: '',
    notes: '',
    means_of_payment: '',
    person_id: null,
    loan_role: null,
    forgives_person_id: person.id,
  };
}

/**
 * The refusal for an edit to a forgive row that would make it something else: a row in a loan
 * category, anything but spending, or a row on an account (the money left an account when it was
 * lent, so a balance would lose it twice). Amount, date, notes, description and another ordinary
 * spending category are fine. Empty for a row that forgives nothing.
 */
export function forgiveRowEditProblems(opts: {
  forgivesPersonId: unknown;
  type: unknown;
  categoryHoldsLoans: boolean;
  /** The account the row would be on after the edit; leave it out where an edit cannot set one. */
  accountId?: unknown;
}): FieldErrors {
  const id = opts.forgivesPersonId;
  if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) return {};
  const fields: FieldErrors = {};
  if (opts.categoryHoldsLoans) fields.category_id = FORGIVE_MESSAGES.rowForgives;
  if (opts.type !== 'expense') fields.type = FORGIVE_MESSAGES.rowForgives;
  if (opts.accountId !== undefined && opts.accountId !== null && opts.accountId !== '') {
    fields.account_id = FORGIVE_MESSAGES.rowOffAccounts;
  }
  return fields;
}
