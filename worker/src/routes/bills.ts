import { Hono } from 'hono';
import { BILL_MESSAGES, checkBillCreate, checkBillEdit } from '../../../shared/billSchema';
import {
  billDay,
  chargeWindow,
  comingUp,
  daysFrom,
  isPaidUp,
  nextDueDate,
  openOccurrence,
  paidDateFor,
  paidFrom,
} from '../../../shared/billSchedule';
import {
  BILL_PAYMENT_MESSAGES,
  baseAmountOf,
  latestPayment,
  legacyPaymentFields,
  markPaidChoice,
  paymentToUndo,
  undoTarget,
} from '../../../shared/billPayments';
import type { BillCharge, BillPayment, MarkPaidChoice } from '../../../shared/billPayments';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { configuredBaseCurrency } from '../base-currency';
import { getProfileId, getProfileIds } from '../profile';
import { accept, HttpError, refuse } from '../http';
import * as db from '../db';
import { localNow, localToday } from '../local-date';
import { formatDate } from '../../../shared/dateFormat';
import { moveStatements, undoneMoves } from '../recompute-balances';
import { ledgerRowOf, unchangedSince } from './transactions';

// Port of backend/routes/bills.js + backend/repositories/billsRepo.js.
// Table: bills, LEFT JOINed to categories for name/color. Response shapes are
// kept identical (snake_case) to the Express backend.
export const billsRoutes = new Hono<AppEnv>();

export interface BillRow {
  id: number;
  profile_id: number;
  name: string;
  amount: number;
  frequency: string;
  day_of_month: number | null;
  category_id: number | null;
  account_id: number | null;
  due_date: string | null;
  is_active: number;
  last_paid: string | null;
  last_paid_date: string | null;
  notes: string | null;
  type: string | null;
  autopay: number;
  /**
   * The latest payment as migration 0053 kept it. Read-only since migration 0054 moved it into
   * bill_payments: GET /api/bills/:id works these out from the bill's latest row instead.
   */
  payment_transaction_id: number | null;
  payment_wrote_transaction: number | null;
  payment_previous_paid_date: string | null;
  category_name?: string | null;
  category_color?: string | null;
}

function billResponse(bill: BillRow) {
  return { ...bill, autopay: bill.autopay === 1 };
}

// Whether a bill is paid up, and when it falls due next, are shared/billSchedule.ts: one rule for
// the list, the calendar, GET /api/bills/upcoming, the Dashboard and mark-paid, in both runtimes.
// Each reads the person's today (localToday), so the period is theirs.

billsRoutes.get('/api/bills', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const rows = await db.all<BillRow>(
    c.env.DB,
    `
      SELECT b.*, c.name as category_name, c.color as category_color
      FROM bills b
      LEFT JOIN categories c ON b.category_id = c.id AND c.profile_id = b.profile_id
      WHERE b.profile_id = ?
      ORDER BY b.is_active DESC, b.name ASC
    `,
    pid
  );

  const today = localToday(c);

  // next_due_date is worked out, not read: the column is never written, and the due date a bill
  // was saved with is only its first.
  const billsWithStatus = rows.map((b) => ({
    ...billResponse(b),
    next_due_date: nextDueDate(b, today),
    paid: isPaidUp(b, today),
  }));

  // Filter by paid status if requested
  let result = billsWithStatus;
  const paidQ = c.req.query('paid');
  if (paidQ === 'true') {
    result = result.filter((b) => b.paid);
  } else if (paidQ === 'false') {
    result = result.filter((b) => !b.paid);
  }

  // Filter by type if requested (bill, subscription)
  const typeQ = c.req.query('type');
  if (typeQ) {
    result = result.filter((b) => (b.type || 'bill') === typeQ);
  }

  return c.json(result);
});

// Registered before /api/bills/:id so it isn't shadowed.
//
// Every active bill with when it falls due next (shared/billSchedule.ts), the most overdue first.
// It read `last_paid`, a column nothing writes, so marking a bill paid never moved it; and it went
// by the day of the month alone, 1 for every bill the Bills form saved, and had no date at all for
// a biweekly bill. `last_paid` answers the payment date now; the column stays, unread.
billsRoutes.get('/api/bills/upcoming', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const today = localToday(c);

  const bills = await db.all<BillRow>(
    c.env.DB,
    `
      SELECT b.*, c.name as category_name, c.color as category_color
      FROM bills b
      LEFT JOIN categories c ON b.category_id = c.id AND c.profile_id = b.profile_id
      WHERE b.profile_id = ? AND b.is_active = 1
      ORDER BY b.name ASC
    `,
    pid
  );

  return c.json(
    comingUp(bills, today).map((b) => ({
      id: b.id,
      name: b.name,
      amount: b.amount,
      frequency: b.frequency,
      day_of_month: b.day_of_month,
      category_name: b.category_name,
      category_color: b.category_color,
      category_id: b.category_id,
      last_paid: b.last_paid_date,
      last_paid_date: b.last_paid_date,
      next_due_date: b.next_due_date,
      days_until: b.days_until,
      is_overdue: b.is_overdue,
      paid: b.paid,
    }))
  );
});

billsRoutes.get('/api/bills/calendar', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const now = localNow(c);
  const today = localToday(c);

  const yearQ = c.req.query('year');
  const monthQ = c.req.query('month');
  const yearParam = yearQ ? parseInt(yearQ, 10) : now.getFullYear();
  const monthParam = monthQ ? parseInt(monthQ, 10) : now.getMonth() + 1;

  if (isNaN(yearParam) || yearParam < 1900) throw new HttpError(400, 'Invalid year');
  if (isNaN(monthParam) || monthParam < 1 || monthParam > 12)
    throw new HttpError(400, 'Invalid month');

  const year = yearParam;
  const month = monthParam;
  const monthLabel = formatDate(new Date(year, month - 1, 1), 'monthLong');
  const firstDow = new Date(year, month - 1, 1).getDay();
  const lastDay = new Date(year, month, 0).getDate();

  const days: Record<string, unknown[]> = {};
  for (let d = 1; d <= lastDay; d++) {
    days[String(d)] = [];
  }

  const bills = await db.all<BillRow>(
    c.env.DB,
    `SELECT b.*, c.name as category_name, c.color as category_color
       FROM bills b
       LEFT JOIN categories c ON b.category_id = c.id AND c.profile_id = b.profile_id
       WHERE b.profile_id = ? AND b.is_active = 1`,
    pid
  );

  let totalAmount = 0;
  let paidAmount = 0;
  let billCount = 0;

  bills.forEach((b) => {
    // The bill's day of the month (shared/billSchedule.ts: its due date's), and a day the month does
    // not have falls on its last day, as shared/calendarMonths.ts moves a monthly date: a bill due on
    // the 31st was not drawn at all in February, April or June.
    const day = Math.min(billDay(b), lastDay);
    const billDateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const isPaid = isPaidUp(b, today);

    days[String(day)]!.push({
      id: b.id,
      name: b.name,
      amount: b.amount,
      frequency: b.frequency,
      category_id: b.category_id,
      category_name: b.category_name,
      category_color: b.category_color,
      date: billDateStr,
      paid: isPaid,
      type: b.type || 'bill',
      is_overdue: daysFrom(today, billDateStr) < 0 && !isPaid,
    });

    totalAmount += b.amount;
    if (isPaid) paidAmount += b.amount;
    billCount++;
  });

  return c.json({
    year,
    month,
    monthLabel,
    firstDow,
    days,
    summary: {
      totalAmount,
      paidAmount,
      billCount,
    },
  });
});

// The rules and their words are shared/billSchema.ts, which local-first and the Bills dialog run
// too: a refused body answers 400 { error, fields }. A category or an account of another profile
// is a 400 at its field; both were a 403 with no field.
billsRoutes.post('/api/bills', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const bill = accept(checkBillCreate(await c.req.json()));
  if (
    bill.account_id !== null &&
    !(await db.accountBelongsToProfile(c.env.DB, bill.account_id, pid))
  ) {
    throw refuse({ account_id: BILL_MESSAGES.account });
  }
  if (
    bill.category_id !== null &&
    !(await db.categoryBelongsToProfile(c.env.DB, bill.category_id, pid))
  ) {
    throw refuse({ category_id: BILL_MESSAGES.category });
  }
  const res = await db.insert(c.env.DB, 'bills', {
    profile_id: pid,
    ...bill,
    autopay: bill.autopay ? 1 : 0,
  });
  return c.json({ id: res.meta.last_row_id });
});

// An edit checks and writes only the fields whose value it changes (decision 2), so a bill an
// older version stored under other rules can still be renamed or paused.
billsRoutes.put('/api/bills/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const existing = await db.first<BillRow>(
    c.env.DB,
    'SELECT * FROM bills WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!existing) throw new HttpError(404, 'Bill not found');
  const edit = accept(checkBillEdit(await c.req.json(), existing));
  if (
    edit.account_id != null &&
    !(await db.accountBelongsToProfile(c.env.DB, edit.account_id, pid))
  ) {
    throw refuse({ account_id: BILL_MESSAGES.account });
  }
  if (
    edit.category_id != null &&
    !(await db.categoryBelongsToProfile(c.env.DB, edit.category_id, pid))
  ) {
    throw refuse({ category_id: BILL_MESSAGES.category });
  }
  const data: Record<string, unknown> = { ...edit };
  if (edit.autopay !== undefined) data.autopay = edit.autopay ? 1 : 0;
  if (edit.is_active !== undefined) data.is_active = edit.is_active ? 1 : 0;
  if (Object.keys(data).length > 0) {
    await db.update(c.env.DB, 'bills', data, 'id = ? AND profile_id = ?', id, pid);
  }
  return c.json({ ok: true });
});

// A bill the profile does not have is a 404, as in local-first: it answered 200 and deleted
// nothing (the contract's `delete-missing`).
billsRoutes.delete('/api/bills/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const res = await db.del(c.env.DB, 'bills', 'id = ? AND profile_id = ?', c.req.param('id'), pid);
  if (!res.meta.changes) throw new HttpError(404, 'Bill not found');
  return c.json({ ok: true });
});

/** A charge Mark paid links, as read before the write. */
export interface LinkedCharge {
  id: number;
  date: string;
  amount: number;
  amount_local: number | null;
}

/**
 * The writes that mark `bill` paid today on the calendar of `now` (the caller's wall clock), as
 * one batch: for `recorded`, the expense, the account debit and the payment row; for `outside`,
 * the row alone; for `confirmed`, the row linking `charge`. Exported for the test that runs two of
 * them built from the same stale read.
 *
 * The row covers the date Mark paid pays (shared/billSchedule.ts openOccurrence) and goes LAST: a
 * trigger (migration 0054) moves the bill's last_paid_date to it, so the statements before it still
 * see the bill as read. Its unique (bill_id, occurrence) and transaction_id keys refuse a second
 * payment of the date and a charge that already pays a bill, whichever device sends them.
 */
export function markPaidStatements(
  DB: D1Database,
  bill: BillRow,
  pid: number,
  now: Date,
  baseCurrency: string,
  choice: MarkPaidChoice = { kind: 'recorded' },
  charge: LinkedCharge | null = null
): D1PreparedStatement[] {
  // Paid today on the person's calendar: the date the payment and last_paid_date carry.
  const todayStr = now.toISOString().split('T')[0]!;

  // Every statement carries the same guard: the bill has not been paid since its period began.
  //
  // Reading `last_paid_date` and then writing was a check against a value that could already be
  // stale by the time the batch ran — two taps (a phone that felt slow, or a phone and a laptop)
  // both saw an unpaid bill, and both inserted a transaction and both debited the account. The
  // money left twice.
  //
  // A batch is one transaction, so a second batch either runs entirely before or entirely after
  // the first; running after, it sees a `last_paid_date` on or after the period's start and every
  // guarded statement matches nothing. "Paid today" was not enough: a phone in Tokyo and a client
  // on UTC tapping at the same moment around midnight have different todays.
  //
  // "Since its period began" is shared/billSchedule.ts's paidFrom: the first of the month, 30 days
  // before a yearly bill's anniversary, or the date a weekly or biweekly bill last fell due.
  const periodStart = paidFrom(bill, todayStr);
  const guard = (param: number) => `(SELECT COUNT(*) FROM bills
                   WHERE id = ?1 AND profile_id = ?2
                     AND (last_paid_date IS NULL OR last_paid_date < ?${param})) = 1`;

  const stmts: D1PreparedStatement[] = [];
  const id = bill.id;
  const owner = bill.profile_id ?? pid;
  const occurrence = openOccurrence(bill, todayStr) ?? nextDueDate(bill, todayStr);

  if (choice.kind === 'recorded') {
    stmts.push(
      DB.prepare(
        `INSERT INTO transactions (profile_id, description, amount, type, category_id, account_id, date, notes, currency, amount_local)
         SELECT ?4, ?5, ?6, 'expense', ?7, ?8, ?3, ?9, ?10, ?6 WHERE ${guard(11)}`
      ).bind(
        id,
        pid,
        todayStr,
        pid,
        bill.name,
        bill.amount,
        bill.category_id,
        bill.account_id ?? null,
        bill.notes || '',
        baseCurrency,
        periodStart
      )
    );

    if (bill.account_id != null) {
      stmts.push(
        DB.prepare(
          // To the cent: 10.3 less 0.1 less 0.2 is 10, not 10.000000000000002. Dated on or before
          // the account's latest balance anchor, the payment changes that anchor's drift instead,
          // and leaves the balance alone (recompute-balances.ts).
          `UPDATE accounts SET balance = ROUND(balance - ?4, 2)
           WHERE id = ?5 AND profile_id = ?2 AND ${guard(6)}
             AND NOT EXISTS (SELECT 1 FROM account_anchors x
                              WHERE x.account_id = accounts.id AND x.as_of_date >= ?3)`
        ).bind(id, pid, todayStr, bill.amount, bill.account_id, periodStart)
      );
    }

    // The row names the expense written first in this batch: last_insert_rowid() is that
    // INSERT's, as the account UPDATE between them inserts nothing.
    stmts.push(
      DB.prepare(
        `INSERT INTO bill_payments (profile_id, bill_id, occurrence, transaction_id, kind, amount, paid_date)
         SELECT ?4, ?1, ?5, last_insert_rowid(), 'recorded', ?6, ?3 WHERE ${guard(7)}`
      ).bind(id, pid, todayStr, owner, occurrence, bill.amount, periodStart)
    );
    return stmts;
  }

  if (choice.kind === 'outside') {
    stmts.push(
      DB.prepare(
        `INSERT INTO bill_payments (profile_id, bill_id, occurrence, transaction_id, kind, amount, paid_date)
         SELECT ?4, ?1, ?5, NULL, 'outside', ?6, ?3 WHERE ${guard(7)}`
      ).bind(id, pid, todayStr, owner, occurrence, bill.amount, periodStart)
    );
    return stmts;
  }

  // A charge already in the app: linked as read, in the bill's own profile, no expense written.
  // One edited meanwhile (another date, deleted) is not linked.
  if (!charge) throw new Error('markPaidStatements: a confirmed payment needs its charge');
  stmts.push(
    DB.prepare(
      `INSERT INTO bill_payments (profile_id, bill_id, occurrence, transaction_id, kind, amount, paid_date)
       SELECT ?4, ?1, ?5, ?6, 'confirmed', ?7, ?8 WHERE ${guard(9)}
          AND EXISTS (SELECT 1 FROM transactions
                       WHERE id = ?6 AND profile_id = ?4 AND type = 'expense' AND date = ?10)`
    ).bind(
      id,
      pid,
      todayStr,
      owner,
      occurrence,
      charge.id,
      baseAmountOf(charge),
      paidDateFor(bill, occurrence, charge.date.slice(0, 10), todayStr),
      periodStart,
      charge.date
    )
  );
  return stmts;
}

/** Whether a D1 error is a unique key refusing a row, and on which column. */
function uniqueRefusal(err: unknown): 'occurrence' | 'transaction' | null {
  const message = err instanceof Error ? `${err.message} ${String(err.cause ?? '')}` : String(err);
  if (!/UNIQUE constraint failed/i.test(message)) return null;
  return /bill_payments\.transaction_id/.test(message) ? 'transaction' : 'occurrence';
}

/** The bill `id` in the active profile, or a 404. */
async function billOr404(
  c: { env: AppEnv['Bindings'] },
  id: string,
  pid: number
): Promise<BillRow> {
  const bill = await db.first<BillRow>(
    c.env.DB,
    'SELECT * FROM bills WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!bill) throw new HttpError(404, 'Bill not found');
  return bill;
}

/** The bill's payments, in its own profile. */
function paymentsOf(DB: D1Database, bill: BillRow): Promise<BillPayment[]> {
  return db.all<BillPayment>(
    DB,
    `SELECT id, profile_id, bill_id, occurrence, transaction_id, kind, amount, paid_date, created_at
       FROM bill_payments WHERE bill_id = ? AND profile_id = ?
      ORDER BY occurrence DESC, id DESC`,
    bill.id,
    bill.profile_id
  );
}

/**
 * Mark the bill paid for the date it is due (shared/billPayments.ts markPaidChoice): link the
 * charge `transactionId` names, record it as paid outside the app, or write the expense, which an
 * empty body (an older client's Mark paid) still does. Answers the payment's id, and the expense
 * when there is one.
 */
billsRoutes.post('/api/bills/:id/mark-paid', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const choice = markPaidChoice(await c.req.json().catch(() => null));
  if (!choice) throw new HttpError(400, BILL_PAYMENT_MESSAGES.badChoice);
  const bill = await billOr404(c, c.req.param('id'), pid);

  // Pre-flight, for the message: it asks the guard's question before anything is written. It is
  // NOT what makes this safe — see the guard in markPaidStatements.
  const now = localNow(c);
  const today = localToday(c);
  const occurrence = openOccurrence(bill, today);
  if (occurrence === null) throw new HttpError(409, BILL_PAYMENT_MESSAGES.alreadyPaid);

  let charge: LinkedCharge | null = null;
  if (choice.kind === 'confirmed') {
    const row = await db.first<LinkedCharge & { type: string }>(
      c.env.DB,
      'SELECT id, type, date, amount, amount_local FROM transactions WHERE id = ? AND profile_id = ?',
      choice.transactionId,
      bill.profile_id
    );
    if (!row) throw new HttpError(404, BILL_PAYMENT_MESSAGES.chargeMissing);
    if (row.type !== 'expense') throw new HttpError(409, BILL_PAYMENT_MESSAGES.chargeNotExpense);
    const window = chargeWindow(bill, occurrence);
    const day = row.date.slice(0, 10);
    if (day < window.from || day > window.to) {
      throw new HttpError(409, BILL_PAYMENT_MESSAGES.chargeTooFar);
    }
    const taken = await db.first(
      c.env.DB,
      'SELECT id FROM bill_payments WHERE transaction_id = ?',
      row.id
    );
    if (taken) throw new HttpError(409, BILL_PAYMENT_MESSAGES.chargeTaken);
    charge = row;
  }

  // A bill has no currency field — its amount is in the profile's base currency by construction.
  // Say so on the transaction (currency = base, amount_local = amount), or the schema's
  // DEFAULT 'USD' stamps it as dollars and the app shows a converted-from-USD estimate on a
  // bill the user entered in their own currency. Same source + default as the recurring cron.
  const baseCurrency = (await configuredBaseCurrency(c.env.DB, pid)) ?? 'EUR';

  const stmts = markPaidStatements(c.env.DB, bill, pid, now, baseCurrency, choice, charge);
  let results: D1Result[];
  try {
    results = await c.env.DB.batch(stmts);
  } catch (err) {
    // A unique key refused the row, so the whole batch wrote nothing: the date was paid, or the
    // charge was linked, by another request since this one read them.
    const refusal = uniqueRefusal(err);
    if (refusal === 'transaction') throw new HttpError(409, BILL_PAYMENT_MESSAGES.chargeTaken);
    if (refusal === 'occurrence') throw new HttpError(409, BILL_PAYMENT_MESSAGES.alreadyPaid);
    throw err;
  }
  // The row is the last statement. Zero rows changed means another request got there first
  // between our read and our write, and this one wrote nothing at all.
  const claim = results[results.length - 1];
  if ((claim?.meta?.changes ?? 0) === 0) {
    if (choice.kind === 'confirmed') {
      const still = await db.first(
        c.env.DB,
        "SELECT id FROM transactions WHERE id = ? AND profile_id = ? AND type = 'expense' AND date = ?",
        charge!.id,
        bill.profile_id,
        charge!.date
      );
      if (!still) throw new HttpError(409, BILL_PAYMENT_MESSAGES.chargeMissing);
    }
    throw new HttpError(409, BILL_PAYMENT_MESSAGES.alreadyPaid);
  }
  const transactionId =
    choice.kind === 'recorded'
      ? results[0]?.meta?.last_row_id
      : choice.kind === 'confirmed'
        ? choice.transactionId
        : undefined;
  return c.json({ ok: true, paymentId: claim?.meta?.last_row_id, transactionId });
});

/** What an undo says when the bill has no payment. */
export const NO_PAYMENT_TO_UNDO = BILL_PAYMENT_MESSAGES.noPaymentToUndo;
/** What an undo says when the payment its toast named is gone. */
export const PAYMENT_ALREADY_UNDONE = BILL_PAYMENT_MESSAGES.paymentAlreadyUndone;

/**
 * Undo one of the bill's payments: the one `paymentId` names (the toast's), the one an older toast
 * named by its `transactionId`, or else the latest (the editor's Mark unpaid). The row goes, so
 * the date it covered is open again and last_paid_date goes back to the payment before (a trigger,
 * migration 0054). A `recorded` payment's expense goes too, with what it moves on its account now,
 * as deleting it on the Transactions page would; a linked charge stays, as it is the bank's.
 */
billsRoutes.post('/api/bills/:id/mark-unpaid', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const target = undoTarget(await c.req.json().catch(() => null));
  const bill = await billOr404(c, c.req.param('id'), pid);
  const row = paymentToUndo(await paymentsOf(c.env.DB, bill), target);
  if (!row) {
    throw new HttpError(
      409,
      target.paymentId !== null || target.transactionId !== null
        ? BILL_PAYMENT_MESSAGES.paymentAlreadyUndone
        : BILL_PAYMENT_MESSAGES.noPaymentToUndo
    );
  }

  const owner = bill.profile_id;
  const tx =
    row.kind === 'recorded' && row.transaction_id != null
      ? await db.first<Parameters<typeof ledgerRowOf>[0]>(
          c.env.DB,
          `SELECT id, account_id, transfer_account_id, category_id, type, amount, amount_local,
                  profile_id, date, transfer_date
             FROM transactions WHERE id = ? AND profile_id = ?`,
          row.transaction_id,
          owner
        )
      : null;

  // The payment this undo claims: still there. Every statement carries it, so a second undo racing
  // this one (two taps, two devices) finds it gone and changes nothing.
  const claim = {
    sql: '(SELECT COUNT(*) FROM bill_payments WHERE id = ? AND bill_id = ?) = 1',
    binds: [row.id, bill.id] as const,
  };
  const stmts: D1PreparedStatement[] = [];
  if (tx) {
    // As DELETE /api/transactions/:id takes a row back: each move guarded by the row still being as
    // read, and the DELETE after them so they still see it. The delete takes the payment row with
    // it (migration 0054's trigger).
    const unchanged = unchangedSince(tx, tx.id, owner);
    const guard = {
      sql: `${unchanged.sql} AND ${claim.sql}`,
      binds: [...unchanged.binds, ...claim.binds],
    };
    stmts.push(...moveStatements(c.env.DB, undoneMoves(ledgerRowOf(tx)), owner, guard));
    stmts.push(
      c.env.DB.prepare(
        `DELETE FROM transactions WHERE id = ? AND profile_id = ? AND ${guard.sql}`
      ).bind(tx.id, owner, ...guard.binds)
    );
  } else {
    stmts.push(
      c.env.DB.prepare('DELETE FROM bill_payments WHERE id = ? AND bill_id = ?').bind(
        row.id,
        bill.id
      )
    );
  }
  const results = await c.env.DB.batch(stmts);
  if ((results[results.length - 1]?.meta?.changes ?? 0) === 0) {
    // Gone already: undone by another request. Still there: its expense changed on another device
    // in between, and the expense, its account and the bill stay as they were.
    const still = await db.first(c.env.DB, 'SELECT id FROM bill_payments WHERE id = ?', row.id);
    throw new HttpError(
      409,
      still ? BILL_PAYMENT_MESSAGES.expenseChanged : BILL_PAYMENT_MESSAGES.paymentAlreadyUndone
    );
  }
  const after = await db.first<{ last_paid_date: string | null }>(
    c.env.DB,
    'SELECT last_paid_date FROM bills WHERE id = ?',
    bill.id
  );
  return c.json({ ok: true, last_paid_date: after?.last_paid_date ?? null });
});

/**
 * What Mark paid's sheet reads: the date it pays, the charges in its window that pay no bill yet
 * (in the bill's own profile, nearest the date first), whether the profile imports, and every
 * payment the bill has.
 */
billsRoutes.get('/api/bills/:id/payments', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const bill = await billOr404(c, c.req.param('id'), pid);
  const occurrence = openOccurrence(bill, localToday(c));
  const window = occurrence === null ? null : chargeWindow(bill, occurrence);
  const charges =
    window === null
      ? []
      : await db.all<BillCharge>(
          c.env.DB,
          `SELECT t.id, t.date, t.description, t.beneficiary, t.payor, t.amount, t.currency,
                  t.amount_local, t.account_id
             FROM transactions t
            WHERE t.profile_id = ? AND t.type = 'expense'
              AND substr(t.date, 1, 10) BETWEEN ? AND ?
              AND NOT EXISTS (SELECT 1 FROM bill_payments p WHERE p.transaction_id = t.id)
            ORDER BY abs(julianday(substr(t.date, 1, 10)) - julianday(?)), t.id
            LIMIT 100`,
          bill.profile_id,
          window.from,
          window.to,
          occurrence
        );
  const imports = await db.first<{ yes: number }>(
    c.env.DB,
    `SELECT (EXISTS (SELECT 1 FROM import_logs WHERE profile_id = ?1)
          OR EXISTS (SELECT 1 FROM transaction_sources WHERE profile_id = ?1)) AS yes`,
    bill.profile_id
  );
  return c.json({
    occurrence,
    window,
    imports: imports?.yes === 1,
    charges,
    payments: await paymentsOf(c.env.DB, bill),
  });
});

// Registered after the specific /api/bills/* GET routes so it doesn't shadow them. It answers the
// bill's latest payment too, and the fields an editor from before bill_payments reads for it.
billsRoutes.get('/api/bills/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const bill = await billOr404(c, c.req.param('id'), pid);
  const latest = latestPayment(await paymentsOf(c.env.DB, bill));
  return c.json({ ...billResponse(bill), ...legacyPaymentFields(latest), latest_payment: latest });
});
