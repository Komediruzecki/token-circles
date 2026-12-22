/**
 * A bill's payments, one row for each date it is paid for (bill_payments, migration 0054, and
 * local-first's store of the same name): what Mark paid may be asked to do, what an undo takes,
 * and the words both runtimes answer with.
 *
 * Mark paid used to write an expense every time, so a bill whose charge was imported counted
 * twice. It now asks: link the charge that paid it (`confirmed`), say it was paid outside the app
 * (`outside`, no transaction), or write the expense (`recorded`), which a profile that doesn't
 * import gets by default. A body with none of these is an older client's Mark paid, which wrote the
 * expense: it still does.
 */
import { coveredDate } from './billSchedule';
import type { BillTiming } from './billSchedule';

/**
 * How a payment came to be recorded (bill_payments.kind). `autopay` is an expense the app wrote on
 * the bill's due date because the bill has autopay on (shared/billAutopay.ts); the bank's charge
 * takes its place when it comes.
 */
export const BILL_PAYMENT_KINDS = [
  'matched',
  'confirmed',
  'outside',
  'recorded',
  'autopay',
] as const;

export type BillPaymentKind = (typeof BILL_PAYMENT_KINDS)[number];

/**
 * Whether a payment of `kind` is an expense the app wrote: Mark paid's (`recorded`) or autopay's.
 * Its undo takes the expense away, and a charge that takes its place deletes it.
 */
export function wroteExpense(kind: unknown): boolean {
  return kind === 'recorded' || kind === 'autopay';
}

/** One payment, as GET /api/bills/:id/payments answers it. */
export interface BillPayment {
  id: number;
  profile_id: number;
  bill_id: number;
  /** The due date it covers. */
  occurrence: string;
  /** The transaction that paid it; null when it was paid outside the app. */
  transaction_id: number | null;
  kind: BillPaymentKind;
  /** What was paid, in the base currency. */
  amount: number;
  /** The day it counts as paid on (shared/billSchedule.ts paidDateFor). */
  paid_date: string;
  created_at: string;
}

/** A charge Mark paid can link: an expense in the bill's profile that pays no bill yet. */
export interface BillCharge {
  id: number;
  date: string;
  description: string;
  beneficiary: string | null;
  payor: string | null;
  amount: number;
  currency: string | null;
  amount_local: number | null;
  account_id: number | null;
}

/** What Mark paid's sheet reads: GET /api/bills/:id/payments. */
export interface BillPaymentsAnswer {
  /** The date Mark paid pays now; null when the bill is paid up. */
  occurrence: string | null;
  /** The days a charge can have paid it on, either side of it; null when the bill is paid up. */
  window: { from: string; to: string } | null;
  /** Whether the profile has imported anything: one that hasn't is offered the expense. */
  imports: boolean;
  /** The charges in the window, nearest the date first. Which are the payee's is the sheet's call. */
  charges: BillCharge[];
  /** Every payment the bill has, the latest date first. */
  payments: BillPayment[];
}

/**
 * What Mark paid was asked to do. A charge pays the bill's date nearest it (billSchedule.ts
 * occurrenceNear); `replaces` names the payment already on that date that it takes the place of:
 * one the app recorded, by hand or by autopay, or one made outside the app ("Remove mine" and
 * "Replace" in Payments to check).
 */
export type MarkPaidChoice =
  | { kind: 'recorded' }
  | { kind: 'outside'; occurrence?: string }
  | { kind: 'confirmed'; transactionId: number; replaces?: number };

/** The words both runtimes answer Mark paid and its undo with. */
export const BILL_PAYMENT_MESSAGES = {
  alreadyPaid: 'Bill already paid for current period',
  badChoice: 'Choose how the bill was paid: a charge, outside the app, or a new expense.',
  chargeMissing: "That charge isn't in this bill's profile.",
  chargeNotExpense: 'Only an expense can pay a bill.',
  chargeTaken: 'That charge already pays a bill.',
  chargeTakenByLoan: 'That charge is already linked to a loan.',
  chargeTooFar: 'That charge is too far from the date the bill is due.',
  chargeTooEarly: "That charge pays the next period's bill. Link it once that period starts.",
  noPaymentToUndo: 'This bill has no payment to undo.',
  paymentAlreadyUndone: 'That payment was already undone.',
  expenseChanged: "This bill's payment was changed on another device. Reload and try again.",
  badOccurrence: "That isn't a date this bill was due on.",
} as const;

const OCCURRENCE = /^\d{4}-\d{2}-\d{2}$/;

const positiveId = (value: unknown): number | null => {
  const id = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : null;
};

/**
 * Read Mark paid's body. `{ transactionId }` links that charge; `{ kind: 'outside' }` records a
 * payment made outside the app, for the date due now or, with `occurrence`, for that earlier date
 * (a missed payment, shared/billMissed.ts); `{ kind: 'recorded' }`, an empty body or none writes
 * the expense, as Mark paid always did. Anything else is refused.
 */
export function markPaidChoice(body: unknown): MarkPaidChoice | null {
  if (body === null || body === undefined) return { kind: 'recorded' };
  if (typeof body !== 'object' || Array.isArray(body)) return null;
  const { kind, transactionId, replaces, occurrence } = body as {
    kind?: unknown;
    transactionId?: unknown;
    replaces?: unknown;
    occurrence?: unknown;
  };
  if (occurrence !== undefined && occurrence !== null) {
    // Only a payment made outside the app names its date: a charge pays the date nearest it.
    if (kind !== 'outside' || transactionId !== undefined || replaces !== undefined) return null;
    return typeof occurrence === 'string' && OCCURRENCE.test(occurrence)
      ? { kind: 'outside', occurrence }
      : null;
  }
  const replacing = replaces !== undefined && replaces !== null;
  if (transactionId !== undefined && transactionId !== null) {
    const id = positiveId(transactionId);
    const replaced = replacing ? positiveId(replaces) : null;
    if (id === null || (kind !== undefined && kind !== 'confirmed')) return null;
    if (replacing && replaced === null) return null;
    return replaced === null
      ? { kind: 'confirmed', transactionId: id }
      : { kind: 'confirmed', transactionId: id, replaces: replaced };
  }
  // Only a charge takes another payment's place.
  if (replacing) return null;
  if (kind === undefined || kind === null || kind === 'recorded') return { kind: 'recorded' };
  if (kind === 'outside') return { kind: 'outside' };
  return null;
}

/** Read "Not this one"'s body: `{ transactionId }`, a positive id, or null for anything else. */
export function declinedCharge(body: unknown): number | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  return positiveId((body as { transactionId?: unknown }).transactionId);
}

/** What an undo names: the payment a toast made, or nothing for the bill's latest. */
export interface UndoTarget {
  paymentId: number | null;
  /** The expense an older toast named, before payments had ids of their own. */
  transactionId: number | null;
}

/** Read mark-unpaid's body: `{ paymentId }`, `{ transactionId }` (an older toast's) or neither. */
export function undoTarget(body: unknown): UndoTarget {
  const read = (body ?? {}) as { paymentId?: unknown; transactionId?: unknown };
  return { paymentId: positiveId(read.paymentId), transactionId: positiveId(read.transactionId) };
}

/** A bill's latest payment: the latest date it covers, then the one made last. */
export function latestPayment<T extends Pick<BillPayment, 'id' | 'occurrence'>>(
  rows: readonly T[]
): T | null {
  let latest: T | null = null;
  for (const row of rows) {
    if (
      latest === null ||
      row.occurrence > latest.occurrence ||
      (row.occurrence === latest.occurrence && row.id > latest.id)
    ) {
      latest = row;
    }
  }
  return latest;
}

/**
 * What a row the bank's charge took the place of was before (bill_payments.replaced_*, migration
 * 0055): a payment made outside the app, its amount and the day it was paid. The replaced_ fields are null
 * on every other row.
 */
export interface ReplacedPayment {
  kind: BillPaymentKind;
  transaction_id: number | null;
  replaced_kind?: string | null;
  replaced_amount?: number | null;
  replaced_paid_date?: string | null;
}

/**
 * The payment made outside the app that undoing `row`, or deleting its charge, puts back: a charge
 * linked in that payment's place, by the matcher or by Mark paid, goes, and the payment is what
 * pays the date again. Null when the row goes.
 */
export function outsidePaymentBehind(
  row: ReplacedPayment
): { amount: number; paid_date: string } | null {
  if ((row.kind !== 'matched' && row.kind !== 'confirmed') || row.transaction_id === null) {
    return null;
  }
  if (row.replaced_kind !== 'outside' || typeof row.replaced_paid_date !== 'string') return null;
  return { amount: Number(row.replaced_amount) || 0, paid_date: row.replaced_paid_date };
}

/**
 * The payment that undoing `row`, or deleting its charge, puts back: the one made outside the app
 * that the bank's charge took over (outsidePaymentBehind), or autopay's, which the bank's charge
 * took the place of, on its own or by Replace. Autopay's comes back as an `autopay` row with no
 * transaction yet, and its expense is written again (worker/src/billExpenses.ts
 * refilledPaymentStatements, idb.ts _refillAutopayInTx). Null when the undo takes the row away.
 */
export function paymentBehind(
  row: ReplacedPayment
): { kind: 'outside' | 'autopay'; amount: number; paid_date: string } | null {
  const outside = outsidePaymentBehind(row);
  if (outside !== null) return { kind: 'outside', ...outside };
  if (row.kind !== 'matched' && row.kind !== 'confirmed') return null;
  if (row.transaction_id === null) return null;
  if (row.replaced_kind !== 'autopay' || typeof row.replaced_paid_date !== 'string') return null;
  return {
    kind: 'autopay',
    amount: Number(row.replaced_amount) || 0,
    paid_date: row.replaced_paid_date,
  };
}

/**
 * The payment an undo takes from `rows` (one bill's): the one named, else the latest. Null when
 * the one named is gone (already undone) or the bill has none.
 */
export function paymentToUndo<T extends Pick<BillPayment, 'id' | 'occurrence' | 'transaction_id'>>(
  rows: readonly T[],
  target: UndoTarget
): T | null {
  if (target.paymentId !== null) return rows.find((row) => row.id === target.paymentId) ?? null;
  if (target.transactionId !== null) {
    return rows.find((row) => row.transaction_id === target.transactionId) ?? null;
  }
  return latestPayment(rows);
}

/**
 * The payment fields a bill answered with before bill_payments (migration 0053), worked out from
 * its latest row, so an editor from before this version still offers Mark unpaid and its undo
 * still reaches the payment. Nothing stores them any more.
 */
export function legacyPaymentFields(latest: Pick<BillPayment, 'transaction_id' | 'kind'> | null): {
  payment_transaction_id: number | null;
  payment_wrote_transaction: number | null;
  payment_previous_paid_date: null;
} {
  return {
    payment_transaction_id: latest?.transaction_id ?? null,
    payment_wrote_transaction: latest === null ? null : wroteExpense(latest.kind) ? 1 : 0,
    payment_previous_paid_date: null,
  };
}

/** A transaction's amount in the base currency: its converted amount when it has one. */
export function baseAmountOf(row: { amount?: unknown; amount_local?: unknown }): number {
  const local = Number(row.amount_local);
  if (row.amount_local !== null && row.amount_local !== undefined && Number.isFinite(local)) {
    return Math.abs(local);
  }
  const amount = Number(row.amount);
  return Number.isFinite(amount) ? Math.abs(amount) : 0;
}

/** A payment row before it has an id: what the backfill and a restore of an older file write. */
export type NewBillPayment = Omit<BillPayment, 'id' | 'created_at'>;

/** What legacyPaymentRows reads of a bill, as either runtime stores it. */
export interface LegacyPaidBill extends BillTiming {
  id: number;
  profile_id: number;
  name?: unknown;
  amount?: unknown;
  account_id?: unknown;
  last_paid_date?: unknown;
  payment_transaction_id?: unknown;
  payment_wrote_transaction?: unknown;
  payment_previous_paid_date?: unknown;
}

/** What legacyPaymentRows reads of a transaction. */
export interface LegacyTransaction {
  id: number;
  profile_id: number;
  type?: unknown;
  description?: unknown;
  date?: unknown;
  amount?: unknown;
  amount_local?: unknown;
  account_id?: unknown;
}

const dayOf = (value: unknown): string | null =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;

const cents = (value: unknown): number => Math.round(Number(value) * 100);

/**
 * The payment rows for bills paid before bill_payments, as migration 0054 writes them in D1 (its
 * SQL mirrors this; worker/test/bill-payments-migration-0054.test.ts holds the two together), and
 * as local-first's upgrade to version 21 and a restore of an older backup write them:
 *
 * - each bill's latest payment (`last_paid_date`), with the expense migration 0053 named, recorded
 *   when Mark paid wrote it and confirmed when it took one already there;
 * - the payment before it that 0053 kept (`payment_previous_paid_date`), so undoing the latest
 *   still puts its date back;
 * - a payment with no expense named gets Mark paid's: the bill's name, the day, the amount, the
 *   bill's account or none, and not another row's (the first of two such); with none, it is
 *   recorded as paid outside the app.
 *
 * Each is filed under coveredDate's date; of two filed under one date the latest keeps it. `taken`
 * holds the transactions rows already link.
 */
export function legacyPaymentRows(
  bills: readonly LegacyPaidBill[],
  transactions: readonly LegacyTransaction[],
  taken: ReadonlySet<number> = new Set()
): NewBillPayment[] {
  const byId = new Map(transactions.map((tx) => [tx.id, tx]));
  const linked = new Set(taken);
  const rows: (NewBillPayment & { bill: LegacyPaidBill })[] = [];
  const dates = new Set<string>();
  const add = (bill: LegacyPaidBill, day: string, transactionId: number | null, wrote: unknown) => {
    const occurrence = coveredDate(bill, day);
    if (dates.has(`${bill.id} ${occurrence}`)) return;
    dates.add(`${bill.id} ${occurrence}`);
    const tx = transactionId === null ? undefined : byId.get(transactionId);
    if (tx) linked.add(tx.id);
    rows.push({
      bill,
      profile_id: bill.profile_id,
      bill_id: bill.id,
      occurrence,
      transaction_id: tx ? tx.id : null,
      kind: tx ? (Number(wrote) === 0 ? 'confirmed' : 'recorded') : 'outside',
      amount: tx ? baseAmountOf(tx) : Math.abs(Number(bill.amount) || 0),
      paid_date: day,
    });
  };
  const sorted = [...bills].sort((a, b) => a.id - b.id);
  for (const bill of sorted) {
    const day = dayOf(bill.last_paid_date);
    if (day === null) continue;
    const wrote = bill.payment_wrote_transaction;
    const named = Number(bill.payment_transaction_id);
    const tx =
      wrote !== null && wrote !== undefined && Number.isInteger(named)
        ? byId.get(named)
        : undefined;
    add(bill, day, tx && tx.profile_id === bill.profile_id ? tx.id : null, wrote);
  }
  for (const bill of sorted) {
    const wrote = bill.payment_wrote_transaction;
    const day = dayOf(bill.payment_previous_paid_date);
    if (wrote === null || wrote === undefined || day === null) continue;
    add(bill, day, null, null);
  }
  for (const row of rows) {
    if (row.transaction_id !== null) continue;
    const { bill } = row;
    const found = transactions
      .filter(
        (tx) =>
          tx.profile_id === bill.profile_id &&
          tx.type === 'expense' &&
          tx.description === bill.name &&
          dayOf(tx.date) === row.paid_date &&
          cents(tx.amount) === cents(bill.amount) &&
          (tx.account_id === null ||
            tx.account_id === undefined ||
            tx.account_id === (bill.account_id ?? null)) &&
          !linked.has(tx.id)
      )
      .sort((a, b) => a.id - b.id)[0];
    if (!found) continue;
    linked.add(found.id);
    row.transaction_id = found.id;
    row.kind = 'recorded';
    row.amount = baseAmountOf(found);
  }
  return rows.map(({ bill: _bill, ...row }) => row);
}
