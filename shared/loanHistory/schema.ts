/**
 * The bodies of the loan history routes, checked the same in both runtimes: linking a run (POST
 * /api/loans/:id/payments) and "Not this loan" (POST /api/loans/:id/not-this-loan). A refused body
 * answers 400 with what is wrong at each field (shared/refusal.ts), and nothing is written.
 */
import { dayNumber } from '../calendarMonths';
import { roundToCent } from '../loanSchedule';
import { LOAN_PAYMENT_FINDERS, LOAN_PAYMENT_ROLES } from './types';
import type { Checked, FieldErrors } from '../refusal';
import type { LoanPaymentFinder, LoanPaymentRole } from './types';

/** The most links one run can hold: a loan of 30 years has 360 installments, and its extras. */
export const MAX_RUN_LINKS = 1000;

export const LOAN_HISTORY_MESSAGES = {
  noLinks: 'Choose at least one payment to link.',
  tooMany: `Link at most ${MAX_RUN_LINKS} payments at a time.`,
  badDue: 'Give each payment the date it was due.',
  badRole:
    'Say what each payment was: an installment, an extra payment, a fee, interim interest, insurance or the payout.',
  badAmount: 'Give each payment the amount that counts, 0 or more.',
  badTransaction: 'Name the transaction that paid it, or none when it was paid another way.',
  badFinder: "Say who found each payment: the app's proposal or you.",
  twice: 'That transaction is in the list twice for the same date.',
  outsideTwice: 'That date is in the list twice as paid another way.',
  chargeMissing: "That transaction isn't in this loan's profile.",
  chargeTakenByBill: 'That transaction already pays a bill.',
  chargeTakenByLoan: 'That transaction is already linked to a loan.',
  notThisLoan: 'You said that transaction is not this loan. Pick another one.',
  outsideAlready: 'That date is already marked as paid another way.',
  runMissing: 'Those payments were already taken back.',
  noPayments: 'Choose the linked payments to take back.',
  noTransactions: 'Choose the transactions that are not this loan.',
} as const;

/** One link of a run, as checked. */
export interface LinkInput {
  transaction_id: number | null;
  due_date: string;
  role: LoanPaymentRole;
  amount: number;
  found_by: LoanPaymentFinder;
}

const positiveId = (value: unknown): number | null => {
  const id = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : null;
};

const isDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(dayNumber(value));

/** A run's body: `{ links: [{ transaction_id, due_date, role, amount, found_by }] }`. */
export function checkLinkRun(body: unknown): Checked<{ links: LinkInput[] }> {
  const raw = (body as { links?: unknown } | null)?.links;
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, fields: { links: LOAN_HISTORY_MESSAGES.noLinks } };
  }
  if (raw.length > MAX_RUN_LINKS)
    return { ok: false, fields: { links: LOAN_HISTORY_MESSAGES.tooMany } };
  const fields: FieldErrors = {};
  const links: LinkInput[] = [];
  const seen = new Set<string>();
  raw.forEach((entry: unknown, index) => {
    const at = (field: string) => `links[${index}].${field}`;
    const row = (entry ?? {}) as Record<string, unknown>;
    const transaction =
      row.transaction_id === null || row.transaction_id === undefined
        ? null
        : positiveId(row.transaction_id);
    if (transaction === null && row.transaction_id !== null && row.transaction_id !== undefined) {
      fields[at('transaction_id')] = LOAN_HISTORY_MESSAGES.badTransaction;
    }
    if (!isDate(row.due_date)) fields[at('due_date')] = LOAN_HISTORY_MESSAGES.badDue;
    const role = row.role ?? 'installment';
    if (!LOAN_PAYMENT_ROLES.includes(role as LoanPaymentRole))
      fields[at('role')] = LOAN_HISTORY_MESSAGES.badRole;
    const amount =
      typeof row.amount === 'string' && row.amount.trim() !== '' ? Number(row.amount) : row.amount;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
      fields[at('amount')] = LOAN_HISTORY_MESSAGES.badAmount;
    }
    const finder = row.found_by ?? 'person';
    if (!LOAN_PAYMENT_FINDERS.includes(finder as LoanPaymentFinder)) {
      fields[at('found_by')] = LOAN_HISTORY_MESSAGES.badFinder;
    }
    const key = `${transaction ?? 'none'}|${String(row.due_date)}|${String(role)}`;
    if (seen.has(key)) {
      fields[at(transaction === null ? 'due_date' : 'transaction_id')] =
        transaction === null ? LOAN_HISTORY_MESSAGES.outsideTwice : LOAN_HISTORY_MESSAGES.twice;
    }
    seen.add(key);
    links.push({
      transaction_id: transaction,
      due_date: String(row.due_date),
      role: role as LoanPaymentRole,
      amount: typeof amount === 'number' ? roundToCent(amount) : 0,
      found_by: finder as LoanPaymentFinder,
    });
  });
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value: { links } };
}

/** "Not this loan": `{ transaction_ids: [...] }`, or one `transaction_id`. */
export function checkNotThisLoan(body: unknown): Checked<{ transaction_ids: number[] }> {
  const row = (body ?? {}) as { transaction_ids?: unknown; transaction_id?: unknown };
  const raw = Array.isArray(row.transaction_ids)
    ? row.transaction_ids
    : row.transaction_id !== undefined
      ? [row.transaction_id]
      : [];
  const ids = raw.map(positiveId);
  if (ids.length === 0 || ids.length > MAX_RUN_LINKS || ids.some((id) => id === null)) {
    return { ok: false, fields: { transaction_ids: LOAN_HISTORY_MESSAGES.noTransactions } };
  }
  return { ok: true, value: { transaction_ids: [...new Set(ids as number[])] } };
}

/** Taking linked payments back by their loan_payments ids: `{ payment_ids: [...] }`. */
export function checkTakeBack(body: unknown): Checked<{ payment_ids: number[] }> {
  const raw = (body ?? {}) as { payment_ids?: unknown };
  const ids = Array.isArray(raw.payment_ids) ? raw.payment_ids.map(positiveId) : [];
  if (ids.length === 0 || ids.length > MAX_RUN_LINKS || ids.some((id) => id === null)) {
    return { ok: false, fields: { payment_ids: LOAN_HISTORY_MESSAGES.noPayments } };
  }
  return { ok: true, value: { payment_ids: [...new Set(ids as number[])] } };
}
