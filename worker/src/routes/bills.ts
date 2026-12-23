import { Hono } from 'hono';
import type { Context } from 'hono';
import { BILL_MESSAGES, checkBillCreate, checkBillEdit } from '../../../shared/billSchema';
import {
  dueDatesBetween,
  chargeWindow,
  comingUp,
  daysFrom,
  inHouseholdOrder,
  isPaidUp,
  nextDueDate,
  occurrenceNear,
  openOccurrence,
  paidDateFor,
  paidFrom,
  paymentCovers,
  periodBegun,
} from '../../../shared/billSchedule';
import { addDays, daysInMonth, weekdayOf } from '../../../shared/calendarMonths';
import {
  BILL_PAYMENT_MESSAGES,
  baseAmountOf,
  declinedCharge,
  latestPayment,
  legacyPaymentFields,
  markPaidChoice,
  paymentBehind,
  paymentToUndo,
  undoTarget,
} from '../../../shared/billPayments';
import { patternToLearn, paymentsToForget } from '../../../shared/billMatcher';
import { PAYEE_WORDS_MESSAGES, wordsRefusal } from '../../../shared/payeeWords';
import { payeeWordStatsOf } from '../payeeWords';
import {
  AUTOPAY_MESSAGES,
  autopayAnswer,
  autopayAsks,
  autopayStart,
  autopayThroughFrom,
} from '../../../shared/billAutopay';
import type {
  BillCharge,
  BillPayment,
  MarkPaidChoice,
  ReplacedPayment,
} from '../../../shared/billPayments';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { configuredBaseCurrency } from '../base-currency';
import { canAccessProfile, getProfileId, getProfileIds } from '../profile';
import {
  autopayRecordStatements,
  checkWritableBillPayments,
  importedDays,
  plannedPayments,
} from '../billMatching';
import { missedPayments } from '../billMissed';
import { isDueDateGoneBy } from '../../../shared/billMissed';
import { accept, HttpError, refuse } from '../http';
import * as db from '../db';
import { localToday, rememberZoneAndLanguage, requestTimeZone } from '../local-date';
import { formatDate } from '../../../shared/dateFormat';
import {
  carryExpenseStatement,
  expenseRemovalStatements,
  recordedExpenseOf,
  recordedPaymentStatements,
  refilledPaymentStatements,
} from '../billExpenses';
import type { Claim, RecordedExpense } from '../billExpenses';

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
  /** The payee's words its charges carry (migration 0055), or null until one is learned. */
  payee_pattern?: string | null;
  /** 1 when the saved words name no payee (migration 0068, shared/payeeWords.ts). */
  payee_words_inert?: number;
  /** The range an amount that varies stays in (migration 0055): both or neither. */
  amount_min?: number | null;
  amount_max?: number | null;
  /** The last due date autopay recorded (migration 0056), or null. */
  autopay_through?: string | null;
  /** The day a paused bill was resumed (migration 0058), or null. */
  resumed_on?: string | null;
  /** The loan this bill pays (migration 0057), or null for any other bill. */
  loan_id?: number | null;
  category_name?: string | null;
  category_color?: string | null;
}

/**
 * A bill as the API answers it. `payee_words_inert`: its saved payee words name no payee on the
 * profile's rows (shared/payeeWords.ts), so every reader goes by its name, as the matcher does.
 */
function billResponse(bill: BillRow) {
  return { ...bill, autopay: bill.autopay === 1, payee_words_inert: bill.payee_words_inert === 1 };
}

/**
 * The refusal of payee words a save sends that name no payee on the profile's rows, at the
 * payee_pattern field, or null when they may be saved (or none are sent).
 */
async function refusedWords(DB: D1Database, profileId: number, words: string | null | undefined) {
  if (typeof words !== 'string' || words.trim() === '') return null;
  const refusal = wordsRefusal(words, await payeeWordStatsOf(DB, profileId));
  return refusal === null ? null : refuse({ payee_pattern: PAYEE_WORDS_MESSAGES[refusal] });
}

// Whether a bill is paid up, and when it falls due next, are shared/billSchedule.ts: one rule for
// the list, the calendar, GET /api/bills/upcoming, the Dashboard and mark-paid, in both runtimes.
/**
 * checkWritableBillPayments for the caller's `pids` on `today`, first keeping the zone the app sent
 * for the bills reminder cron (local-date.ts rememberZoneAndLanguage).
 */
async function checkForRequest(c: Context<AppEnv>, pids: readonly number[], today: string) {
  // Kept as the match is: a failure is logged, and the read still answers.
  try {
    await rememberZoneAndLanguage(c);
  } catch (e) {
    console.error('[bills] keeping the time zone and language failed:', (e as Error).message);
  }
  return checkWritableBillPayments(c.env.DB, c.get('userId'), pids, today);
}

// Each reads the person's today (localToday), so the period is theirs.

/**
 * One profile's bills as GET /api/bills answers them: each with its next date, whether it is paid
 * up, and a missed or waiting date.
 */
async function billsWithStatusOf(
  c: Context<AppEnv>,
  pid: number,
  today: string,
  imported: Map<number, Awaited<ReturnType<typeof importedDays>>>
) {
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

  // next_due_date is worked out, not read: the column is never written, and the due date a bill
  // was saved with is only its first. missed_payment is a date gone by with no payment, or one the
  // import has not reached yet (shared/billMissed.ts).
  // A read that may not change the profile writes no payment (billMatching.ts): the ones the
  // matcher would write count all the same, so a charge that came in is no missed payment.
  // Where the imports reach is read once: by the matcher's run, or kept from the run it skipped
  // to, or here for a read that runs none.
  let planned: Awaited<ReturnType<typeof plannedPayments>> = [];
  if (!(await canAccessProfile(c.env.DB, c.get('userId'), pid, 'write'))) {
    const reach = await importedDays(c.env.DB, pid);
    imported.set(pid, reach);
    planned = await plannedPayments(c.env.DB, pid, today, reach);
  }
  const missed = await missedPayments(c.env.DB, rows, today, planned, imported, requestTimeZone(c));
  return rows.map((b) => ({
    ...billResponse(b),
    next_due_date: nextDueDate(b, today),
    paid: isPaidUp(b, today),
    missed_payment: missed.get(b.id) ?? null,
  }));
}

// Each read that says whether a bill is paid first lets the charges that came in pay their bills
// (billMatching.ts), in the profiles the caller may change.
//
// With several profiles selected (X-Profile-Ids), the list, Upcoming and the calendar hold each
// one's bills, profile by profile in the order selected, as local-first's do and as the Bills page
// lists them. Each read the active profile's alone, so signed in, a household's Bills page and
// its calendar showed one profile. The matcher still runs only where the caller may change.
billsRoutes.get('/api/bills', requireAuth, async (c) => {
  const pids = await getProfileIds(c);
  const today = localToday(c);
  const answered = await checkForRequest(c, pids, today);
  const billsWithStatus: Awaited<ReturnType<typeof billsWithStatusOf>> = [];
  for (const pid of pids) {
    billsWithStatus.push(...(await billsWithStatusOf(c, pid, today, answered.imported)));
  }
  billsWithStatus.splice(0, billsWithStatus.length, ...inHouseholdOrder(billsWithStatus, pids));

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
  const pids = await getProfileIds(c);
  const today = localToday(c);
  await checkForRequest(c, pids, today);

  const inClause = db.inList(pids);
  const bills = await db.all<BillRow>(
    c.env.DB,
    `
      SELECT b.*, c.name as category_name, c.color as category_color
      FROM bills b
      LEFT JOIN categories c ON b.category_id = c.id AND c.profile_id = b.profile_id
      WHERE b.profile_id ${inClause.sql} AND b.is_active = 1
      ORDER BY b.name ASC
    `,
    inClause.param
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
  const pids = await getProfileIds(c);
  const inClause = db.inList(pids);
  const today = localToday(c);
  await checkForRequest(c, pids, today);

  // This month on the person's calendar unless one is asked for.
  const yearQ = c.req.query('year');
  const monthQ = c.req.query('month');
  const yearParam = yearQ ? parseInt(yearQ, 10) : Number(today.slice(0, 4));
  const monthParam = monthQ ? parseInt(monthQ, 10) : Number(today.slice(5, 7));

  if (isNaN(yearParam) || yearParam < 1900) throw new HttpError(400, 'Invalid year');
  if (isNaN(monthParam) || monthParam < 1 || monthParam > 12)
    throw new HttpError(400, 'Invalid month');

  const year = yearParam;
  const month = monthParam;
  const firstOfMonth = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
  const monthLabel = formatDate(firstOfMonth, 'monthLong');
  const firstDow = weekdayOf(firstOfMonth);
  const lastDay = daysInMonth(year, month);

  const days: Record<string, unknown[]> = {};
  for (let d = 1; d <= lastDay; d++) {
    days[String(d)] = [];
  }

  const fetched = await db.all<BillRow>(
    c.env.DB,
    `SELECT b.*, c.name as category_name, c.color as category_color
       FROM bills b
       LEFT JOIN categories c ON b.category_id = c.id AND c.profile_id = b.profile_id
       WHERE b.profile_id ${inClause.sql} AND b.is_active = 1`,
    inClause.param
  );
  const bills = inHouseholdOrder(fetched, pids);

  let totalAmount = 0;
  let paidAmount = 0;
  let billCount = 0;

  const monthFrom = `${year}-${String(month).padStart(2, '0')}-01`;
  const monthTo = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  // The dates of the month a payment is filed under (bill_payments.occurrence), or whose paid day
  // it covers on the bill's schedule as it is now (shared/billSchedule.ts paymentCovers): each date
  // reads paid by its own payment. Every date read the bill's state today, so paying this week's
  // date of a weekly bill marked last week's paid too. A payment filed under the bill's old due day
  // left the new day of that month overdue, while the bill read paid. A year either side holds
  // every payment that can cover a date of the month.
  const billById = new Map(bills.map((b) => [b.id, b]));
  const filed = new Set<string>();
  for (const row of await db.all<{ bill_id: number; occurrence: string; paid_date: string }>(
    c.env.DB,
    `SELECT bill_id, occurrence, paid_date FROM bill_payments
      WHERE profile_id ${inClause.sql} AND occurrence BETWEEN ? AND ?`,
    inClause.param,
    addDays(monthFrom, -370),
    addDays(monthTo, 370)
  )) {
    if (row.occurrence >= monthFrom && row.occurrence <= monthTo) {
      filed.add(`${row.bill_id}|${row.occurrence}`);
    }
    const bill = billById.get(row.bill_id);
    const covers = bill === undefined ? null : paymentCovers(bill, row);
    if (covers !== null && covers >= monthFrom && covers <= monthTo) {
      filed.add(`${row.bill_id}|${covers}`);
    }
  }
  bills.forEach((b) => {
    // Each date the bill falls due in the month (shared/billSchedule.ts dueDatesBetween): a monthly
    // bill on its day, or the month's last when the month is shorter, a yearly one in its month
    // only, a weekly or biweekly one on each of its days, none before its first due date. Every
    // bill was drawn once a month on its day of the month, a yearly one in every month.
    for (const billDateStr of dueDatesBetween(b, monthFrom, monthTo, today)) {
      const isPaid = filed.has(`${b.id}|${billDateStr}`);
      days[String(Number(billDateStr.slice(8, 10)))]!.push({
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
    }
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

// Registered before /api/bills/:id so it isn't shadowed.
//
// The charges the matcher asks about rather than linking on their own (shared/billMatcher.ts): its
// amount is off, it is on another account, it fits two bills, or the app already recorded an
// expense for that date. Every profile in the request's scope the caller may change, each check
// with its bill's name, its profile and the charge, the newest charge first.
billsRoutes.get('/api/bills/payments-to-check', requireAuth, async (c) => {
  const pids = await getProfileIds(c);
  const { checks, asks } = await checkForRequest(c, pids, localToday(c));
  // `autopay`: the bills with autopay on whose date no import covers by the end of its month, on
  // a profile that imports (shared/billAutopay.ts), each asking whether to add the payment.
  return c.json({ checks, autopay: asks });
});

// Registered before /api/bills/:id so it isn't shadowed.
//
// Which charges pay a bill: every payment of the request's profile that has a transaction, after
// the matcher has let the charges that came in pay their bills, as GET /api/bills does. The
// subscription scan reads it so a charge already paying a bill is not offered as a new find,
// whatever the bill is called. A date paid outside the app has no charge and is left out.
//
// `loans`: the charges linked to a loan on Loans (loan_payments), each with its loan's name, for the
// same reason: a loan with no bill of its own had its installments offered as a new regular payment.
billsRoutes.get('/api/bills/linked-transactions', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  await checkForRequest(c, [pid], localToday(c));
  const [links, loans] = await Promise.all([
    db.all<{ bill_id: number; transaction_id: number }>(
      c.env.DB,
      `SELECT bill_id, transaction_id FROM bill_payments
        WHERE profile_id = ? AND transaction_id IS NOT NULL
        ORDER BY bill_id, transaction_id`,
      pid
    ),
    db.all<{ loan_id: number; name: string; transaction_id: number }>(
      c.env.DB,
      `SELECT DISTINCT p.loan_id, l.name, p.transaction_id
         FROM loan_payments p JOIN loans l ON l.id = p.loan_id
        WHERE p.profile_id = ? AND p.transaction_id IS NOT NULL
        ORDER BY p.loan_id, p.transaction_id`,
      pid
    ),
  ]);
  return c.json({ links, loans });
});

// The rules and their words are shared/billSchema.ts, which local-first and the Bills dialog run
// too: a refused body answers 400 { error, fields }. A category, an account or a loan of another
// profile is a 400 at its field; the first two were a 403 with no field.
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
  if (bill.loan_id !== null && !(await db.loanBelongsToProfile(c.env.DB, bill.loan_id, pid))) {
    throw refuse({ loan_id: BILL_MESSAGES.loan });
  }
  // A loan has one payment bill.
  if (bill.loan_id !== null && (await db.loanHasAnotherBill(c.env.DB, bill.loan_id, pid, null))) {
    throw refuse({ loan_id: BILL_MESSAGES.loanTaken });
  }
  // Payee words that name no payee on the profile are refused, with why (shared/payeeWords.ts).
  const refusedPayee = await refusedWords(c.env.DB, pid, bill.payee_pattern);
  if (refusedPayee) throw refusedPayee;
  const res = await db.insert(c.env.DB, 'bills', {
    profile_id: pid,
    ...bill,
    autopay: bill.autopay ? 1 : 0,
    // Added with autopay on, autopay starts from today (shared/billAutopay.ts autopayThroughFrom):
    // a date already past is not recorded.
    autopay_through: bill.autopay ? autopayThroughFrom(null, localToday(c)) : null,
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
  // A loan payment pays a loan of the bill's own profile.
  if (edit.loan_id != null && !(await db.loanBelongsToProfile(c.env.DB, edit.loan_id, pid))) {
    throw refuse({ loan_id: BILL_MESSAGES.loan });
  }
  // A loan has one payment bill: another bill naming it keeps it.
  if (
    edit.loan_id != null &&
    (await db.loanHasAnotherBill(c.env.DB, edit.loan_id, pid, existing.id))
  ) {
    throw refuse({ loan_id: BILL_MESSAGES.loanTaken });
  }
  const data: Record<string, unknown> = { ...edit };
  // Payee words that name no payee on the profile are refused, with why (shared/payeeWords.ts).
  // Words saved, or cleared, name a payee: the verdict kept for the old ones goes.
  const refusedPayee = await refusedWords(c.env.DB, pid, edit.payee_pattern);
  if (refusedPayee) throw refusedPayee;
  if (edit.payee_pattern !== undefined) data.payee_words_inert = 0;
  if (edit.autopay !== undefined) data.autopay = edit.autopay ? 1 : 0;
  if (edit.is_active !== undefined) data.is_active = edit.is_active ? 1 : 0;
  // Resumed: the bill starts again from the person's today, in the same write, so missed payments
  // don't ask about a date that went by while it was paused (shared/billMissed.ts).
  if (edit.is_active === true && Number(existing.is_active) === 0) {
    data.resumed_on = localToday(c);
  }
  if (Object.keys(data).length > 0) {
    const statements = [
      db.updateStatement(c.env.DB, 'bills', data, 'id = ? AND profile_id = ?', id, pid),
    ];
    // Autopay turned on, or a paused bill with autopay on resumed: autopay starts from today, in the
    // same batch, so no read records a date that passed before autopay was on or while the bill
    // was paused (shared/billAutopay.ts autopayThroughFrom). A later date autopay already recorded
    // stays.
    const turnedOn = edit.autopay === true && Number(existing.autopay) !== 1;
    const resumed = edit.is_active === true && Number(existing.is_active) === 0;
    if (turnedOn || resumed) {
      statements.push(
        c.env.DB.prepare(
          `UPDATE bills
              SET autopay_through = CASE
                    WHEN autopay_through GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*'
                     AND substr(autopay_through, 1, 10) >= ?1 THEN autopay_through
                    ELSE ?1 END
            WHERE id = ?2 AND profile_id = ?3 AND autopay = 1`
        ).bind(autopayStart(localToday(c)), id, pid)
      );
    }
    await c.env.DB.batch(statements);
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
  type: string;
  date: string;
  amount: number;
  amount_local: number | null;
  description: string | null;
  beneficiary: string | null;
  payor: string | null;
  category_id?: number | null;
}

/**
 * The payee words `bill` learns from `charge` (shared/billMatcher.ts patternToLearn), through the
 * guard: none that name no payee on the profile, and none from a transfer. The profile's rows are
 * read only when there are words to learn.
 */
async function learnedFrom(DB: D1Database, bill: BillRow, charge: LinkedCharge) {
  if (patternToLearn(bill, charge) === null) return null;
  const words = await payeeWordStatsOf(DB, bill.profile_id);
  return patternToLearn(bill, charge, words, { transfer: words.isTransfer(charge) });
}

/**
 * The writes that mark `bill` paid today on the calendar of `now` (the caller's wall clock), as
 * one batch: for `recorded`, the expense, the account debit and the payment row; for `outside`,
 * the row alone. A charge is linked by linkChargeStatements. Exported for the test that runs two of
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
  todayStr: string,
  baseCurrency: string,
  choice: Exclude<MarkPaidChoice, { kind: 'confirmed' }> = { kind: 'recorded' }
): D1PreparedStatement[] {
  // `todayStr` is today on the person's calendar (localToday): the date the payment and
  // last_paid_date carry.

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
  const claim: Claim = {
    sql: `(SELECT COUNT(*) FROM bills
            WHERE id = ? AND profile_id = ?
              AND (last_paid_date IS NULL OR last_paid_date < ?)) = 1`,
    binds: [bill.id, pid, periodStart],
  };
  const owner = bill.profile_id ?? pid;
  const occurrence = openOccurrence(bill, todayStr) ?? nextDueDate(bill, todayStr);

  if (choice.kind === 'recorded') {
    return recordedPaymentStatements(
      DB,
      {
        bill,
        owner,
        date: todayStr,
        occurrence,
        paidDate: todayStr,
        kind: 'recorded',
        baseCurrency,
      },
      claim
    );
  }

  // Paid outside the app: the row alone.
  return [
    DB.prepare(
      `INSERT INTO bill_payments (profile_id, bill_id, occurrence, transaction_id, kind, amount, paid_date)
       SELECT ?, ?, ?, NULL, 'outside', ?, ? WHERE ${claim.sql}`
    ).bind(owner, bill.id, occurrence, bill.amount, todayStr, ...claim.binds),
  ];
}

/** What linkChargeStatements is given about the date the charge pays. */
interface LinkPlan {
  occurrence: string;
  /**
   * The payment on that date it takes the place of, with its expense when the app wrote one, and
   * what it was paid and when, which the new row remembers for one made outside the app.
   */
  replaced: {
    id: number;
    kind: string;
    amount?: number;
    paid_date?: string;
    expense: RecordedExpense | null;
  } | null;
  /** The payee pattern the bill learns from the charge, or null. */
  pattern: string | null;
}

/**
 * The writes that link `charge` to the date `plan.occurrence` of `bill`, as one batch: the payment
 * it replaces goes first (with the expense the app wrote for it, and what that moved), then the
 * `confirmed` row, then the payee pattern the bill learns. Answers the statements and where the
 * row is among them.
 *
 * Each statement holds only while the charge is as read and pays no bill, and the one replaced is
 * still on its date, so a charge edited meanwhile changes nothing at all. The unique keys refuse a
 * second payment of the date and a charge that already pays a bill, whichever device sends them.
 */
export function linkChargeStatements(
  DB: D1Database,
  bill: BillRow,
  charge: LinkedCharge,
  plan: LinkPlan,
  today: string
): { statements: D1PreparedStatement[]; row: number } {
  const owner = bill.profile_id;
  const chargeStands = {
    sql: `EXISTS (SELECT 1 FROM transactions WHERE id = ? AND profile_id = ? AND type = 'expense' AND date = ?)
          AND NOT EXISTS (SELECT 1 FROM bill_payments WHERE transaction_id = ?)
          AND NOT EXISTS (SELECT 1 FROM loan_payments WHERE transaction_id = ?)`,
    binds: [charge.id, owner, charge.date, charge.id, charge.id],
  };
  const statements: D1PreparedStatement[] = [];
  const { replaced } = plan;
  if (replaced) {
    const claim: Claim = {
      sql: `(SELECT COUNT(*) FROM bill_payments WHERE id = ? AND bill_id = ? AND kind = ?) = 1
            AND ${chargeStands.sql}`,
      binds: [replaced.id, bill.id, replaced.kind, ...chargeStands.binds],
    };
    // Autopay's expense gives the charge its note and category first, when the charge has none.
    if (replaced.expense && replaced.kind === 'autopay') {
      statements.push(carryExpenseStatement(DB, replaced.expense.id, charge.id, owner, claim));
    }
    if (replaced.expense) {
      statements.push(...expenseRemovalStatements(DB, replaced.expense, owner, claim));
    } else {
      statements.push(
        DB.prepare(`DELETE FROM bill_payments WHERE id = ? AND bill_id = ? AND ${claim.sql}`).bind(
          replaced.id,
          bill.id,
          ...claim.binds
        )
      );
    }
  }
  const row = statements.length;
  const remembered =
    (replaced?.kind === 'outside' || replaced?.kind === 'autopay') &&
    typeof replaced.paid_date === 'string'
      ? replaced
      : null;
  statements.push(
    DB.prepare(
      `INSERT INTO bill_payments
         (profile_id, bill_id, occurrence, transaction_id, kind, amount, paid_date,
          replaced_kind, replaced_amount, replaced_paid_date, replaced_account_id)
       SELECT ?, ?, ?, ?, 'confirmed', ?, ?, ?, ?, ?, ? WHERE ${chargeStands.sql}`
    ).bind(
      owner,
      bill.id,
      plan.occurrence,
      charge.id,
      baseAmountOf(charge),
      paidDateFor(bill, plan.occurrence, charge.date.slice(0, 10), today),
      // A payment made outside the app, or autopay's, is remembered, so an undo or a deleted charge
      // puts it back (shared/billPayments.ts paymentBehind), autopay's on the account its expense
      // was on. An expense recorded by hand is gone for good.
      ...(remembered
        ? [
            remembered.kind,
            Number(remembered.amount) || 0,
            remembered.paid_date,
            remembered.kind === 'autopay' ? (remembered.expense?.account_id ?? null) : null,
          ]
        : [null, null, null, null]),
      ...chargeStands.binds
    )
  );
  if (plan.pattern !== null) {
    // Only once the row is in, and only a bill that has learned none meanwhile.
    statements.push(
      DB.prepare(
        `UPDATE bills SET payee_pattern = ?
          WHERE id = ? AND profile_id = ? AND (payee_pattern IS NULL OR payee_pattern = '')
            AND EXISTS (SELECT 1 FROM bill_payments WHERE bill_id = ? AND transaction_id = ?)`
      ).bind(plan.pattern, bill.id, owner, bill.id, charge.id)
    );
  }
  return { statements, row };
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
 * Link the charge `choice` names to the bill's date nearest it (shared/billSchedule.ts
 * occurrenceNear), in the bill's own profile. A date already paid is refused unless `replaces`
 * names its payment and that one was recorded by the app or made outside the app: it goes in the
 * same batch, a recorded one with its expense, as its undo takes it. The first charge linked to a
 * bill whose name words it does not carry teaches the bill its payee pattern.
 */
async function linkCharge(
  DB: D1Database,
  bill: BillRow,
  choice: Extract<MarkPaidChoice, { kind: 'confirmed' }>,
  today: string
): Promise<{ ok: true; paymentId: number | undefined; transactionId: number }> {
  const owner = bill.profile_id;
  const charge = await db.first<LinkedCharge>(
    DB,
    `SELECT id, type, date, amount, amount_local, description, beneficiary, payor, category_id
       FROM transactions WHERE id = ? AND profile_id = ?`,
    choice.transactionId,
    owner
  );
  if (!charge) throw new HttpError(404, BILL_PAYMENT_MESSAGES.chargeMissing);
  if (charge.type !== 'expense') throw new HttpError(409, BILL_PAYMENT_MESSAGES.chargeNotExpense);
  const occurrence = occurrenceNear(bill, charge.date.slice(0, 10));
  if (occurrence === null) throw new HttpError(409, BILL_PAYMENT_MESSAGES.chargeTooFar);
  if (!periodBegun(bill, occurrence, today)) {
    throw new HttpError(409, BILL_PAYMENT_MESSAGES.chargeTooEarly);
  }

  const existing = await db.first<
    Pick<BillPayment, 'id' | 'kind' | 'transaction_id' | 'amount' | 'paid_date'>
  >(
    DB,
    `SELECT id, kind, transaction_id, amount, paid_date FROM bill_payments
      WHERE bill_id = ? AND occurrence = ?`,
    bill.id,
    occurrence
  );
  const replacing =
    existing !== null &&
    choice.replaces === existing.id &&
    (existing.kind === 'recorded' || existing.kind === 'autopay' || existing.kind === 'outside');
  if (existing && !replacing) throw new HttpError(409, BILL_PAYMENT_MESSAGES.alreadyPaid);
  if (await db.first(DB, 'SELECT id FROM bill_payments WHERE transaction_id = ?', charge.id)) {
    throw new HttpError(409, BILL_PAYMENT_MESSAGES.chargeTaken);
  }
  // A charge linked to a loan's history (migration 0070) pays that loan, not a bill.
  if (await db.first(DB, 'SELECT id FROM loan_payments WHERE transaction_id = ?', charge.id)) {
    throw new HttpError(409, BILL_PAYMENT_MESSAGES.chargeTakenByLoan);
  }

  const { statements, row } = linkChargeStatements(
    DB,
    bill,
    charge,
    {
      occurrence,
      replaced:
        replacing && existing
          ? {
              id: existing.id,
              kind: existing.kind,
              amount: existing.amount,
              paid_date: existing.paid_date,
              expense: await recordedExpenseOf(DB, existing, owner),
            }
          : null,
      pattern: await learnedFrom(DB, bill, charge),
    },
    today
  );
  const stillAsRead = () =>
    db.first(
      DB,
      "SELECT id FROM transactions WHERE id = ? AND profile_id = ? AND type = 'expense' AND date = ?",
      charge.id,
      owner,
      charge.date
    );
  let results: D1Result[];
  try {
    results = await DB.batch(statements);
  } catch (err) {
    // A unique key refused the row, so the whole batch wrote nothing: the charge was linked, or
    // the date paid, by another request since this one read them. Replacing, the date is still
    // taken when the payment it replaces changed under it, or the charge did.
    const refusal = uniqueRefusal(err);
    if (refusal === 'transaction') throw new HttpError(409, BILL_PAYMENT_MESSAGES.chargeTaken);
    if (refusal === 'occurrence') {
      if (replacing && !(await stillAsRead())) {
        throw new HttpError(409, BILL_PAYMENT_MESSAGES.chargeMissing);
      }
      if (replacing && existing) {
        const there = await db.first(DB, 'SELECT id FROM bill_payments WHERE id = ?', existing.id);
        if (there) throw new HttpError(409, BILL_PAYMENT_MESSAGES.expenseChanged);
      }
      throw new HttpError(409, BILL_PAYMENT_MESSAGES.alreadyPaid);
    }
    throw err;
  }
  // No row: the batch's guard found the charge changed since this request read it, and the batch
  // changed nothing. Edited or deleted, the charge is missing; still as read, another request
  // linked it to a bill in between.
  if ((results[row]?.meta?.changes ?? 0) === 0) {
    throw new HttpError(
      409,
      (await stillAsRead())
        ? BILL_PAYMENT_MESSAGES.chargeTaken
        : BILL_PAYMENT_MESSAGES.chargeMissing
    );
  }
  return { ok: true, paymentId: results[row]?.meta?.last_row_id, transactionId: charge.id };
}

/**
 * Mark the bill paid (shared/billPayments.ts markPaidChoice): link the charge `transactionId`
 * names to the date it pays (linkCharge), or, for the date it is due now, record it as paid outside
 * the app or write the expense, which an empty body (an older client's Mark paid) still does.
 * Answers the payment's id, and the transaction when there is one.
 */
billsRoutes.post('/api/bills/:id/mark-paid', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const choice = markPaidChoice(await c.req.json().catch(() => null));
  if (!choice) throw new HttpError(400, BILL_PAYMENT_MESSAGES.badChoice);
  const bill = await billOr404(c, c.req.param('id'), pid);
  if (choice.kind === 'confirmed') {
    return c.json(await linkCharge(c.env.DB, bill, choice, localToday(c)));
  }

  const today = localToday(c);
  if (choice.kind === 'outside' && choice.occurrence !== undefined) {
    return c.json(await payMissedOutside(c.env.DB, bill, choice.occurrence, today));
  }

  // Pre-flight, for the message: it asks the guard's question before anything is written. It is
  // NOT what makes this safe — see the guard in markPaidStatements.
  if (openOccurrence(bill, today) === null) {
    throw new HttpError(409, BILL_PAYMENT_MESSAGES.alreadyPaid);
  }

  // A bill has no currency field — its amount is in the profile's base currency by construction.
  // Say so on the transaction (currency = base, amount_local = amount), or the schema's
  // DEFAULT 'USD' stamps it as dollars and the app shows a converted-from-USD estimate on a
  // bill the user entered in their own currency. Same source + default as the recurring cron.
  const baseCurrency = (await configuredBaseCurrency(c.env.DB, pid)) ?? 'EUR';

  const stmts = markPaidStatements(c.env.DB, bill, pid, today, baseCurrency, choice);
  let results: D1Result[];
  try {
    results = await c.env.DB.batch(stmts);
  } catch (err) {
    // A unique key refused the row, so the whole batch wrote nothing: the date was paid by another
    // request since this one read it.
    if (uniqueRefusal(err) !== null) throw new HttpError(409, BILL_PAYMENT_MESSAGES.alreadyPaid);
    throw err;
  }
  // The row is the last statement. Zero rows changed means another request got there first
  // between our read and our write, and this one wrote nothing at all.
  const claim = results[results.length - 1];
  if ((claim?.meta?.changes ?? 0) === 0) {
    throw new HttpError(409, BILL_PAYMENT_MESSAGES.alreadyPaid);
  }
  const transactionId = choice.kind === 'recorded' ? results[0]?.meta?.last_row_id : undefined;
  return c.json({ ok: true, paymentId: claim?.meta?.last_row_id, transactionId });
});

/**
 * "Paid outside the app" for a missed payment (shared/billMissed.ts): the row alone, filed under
 * that date and counting as paid on it, so a date in an earlier period leaves the current one
 * unpaid. Refused when the date is not one of the bill's dates gone by, or already has a payment:
 * the insert holds only while it has none, and the unique key on (bill, date) refuses a second.
 */
async function payMissedOutside(
  DB: D1Database,
  bill: BillRow,
  occurrence: string,
  today: string
): Promise<{ ok: true; paymentId: number | undefined }> {
  if (!isDueDateGoneBy(bill, occurrence, today)) {
    throw new HttpError(400, BILL_PAYMENT_MESSAGES.badOccurrence);
  }
  let result: D1Result;
  try {
    result = await DB.prepare(
      `INSERT INTO bill_payments (profile_id, bill_id, occurrence, transaction_id, kind, amount, paid_date)
       SELECT ?1, ?2, ?3, NULL, 'outside', ?4, ?3
        WHERE EXISTS (SELECT 1 FROM bills WHERE id = ?2 AND profile_id = ?1)
          AND NOT EXISTS (SELECT 1 FROM bill_payments WHERE bill_id = ?2 AND occurrence = ?3)`
    )
      .bind(bill.profile_id, bill.id, occurrence, Math.abs(Number(bill.amount) || 0))
      .run();
  } catch (err) {
    if (uniqueRefusal(err) !== null) throw new HttpError(409, BILL_PAYMENT_MESSAGES.alreadyPaid);
    throw err;
  }
  if ((result.meta?.changes ?? 0) === 0) {
    throw new HttpError(409, BILL_PAYMENT_MESSAGES.alreadyPaid);
  }
  return { ok: true, paymentId: result.meta?.last_row_id };
}

/**
 * "Not this one" and "Keep both" in Payments to check: the charge `transactionId` names is not
 * this bill's payment, so the matcher neither links it to the bill nor asks about it again. The
 * charge must be in the bill's own profile. Saying it twice stores it once.
 */
// Forget the bill's payee words: the Link's Undo in the subscription scan and Forget payee in the
// bill's editor. The words go, and so, in the same write, do the payments only they let the
// matcher make (shared/billMatcher.ts paymentsToForget): each gives back the payment made outside
// the app it replaced, if any, and is "Not this one" for the bill, so the next read does not link
// it back. Only clearing payee_pattern left the bill's dates paid by the wrong payee's charges.
billsRoutes.post('/api/bills/:id/forget-payee', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const bill = await billOr404(c, c.req.param('id'), pid);
  const rows = await db.all<{
    id: number;
    kind: BillPayment['kind'];
    transaction_id: number | null;
    replaced_kind: string | null;
    replaced_amount: number | null;
    replaced_paid_date: string | null;
    by_payee_pattern: number;
    replaced_account_id: number | null;
    occurrence: string;
    description: string | null;
    beneficiary: string | null;
    payor: string | null;
    charge_id: number | null;
  }>(
    c.env.DB,
    `SELECT p.id, p.kind, p.transaction_id, p.replaced_kind, p.replaced_amount,
            p.replaced_paid_date, p.by_payee_pattern, p.replaced_account_id, p.occurrence,
            t.id AS charge_id, t.description, t.beneficiary, t.payor
       FROM bill_payments p
       LEFT JOIN transactions t ON t.id = p.transaction_id
      WHERE p.bill_id = ? AND p.profile_id = ? AND p.kind = 'matched'`,
    bill.id,
    bill.profile_id
  );
  const forgotten = paymentsToForget(
    bill,
    rows.map((row) => ({ ...row, charge: row.charge_id === null ? null : row }))
  );
  const stmts: D1PreparedStatement[] = [];
  const baseCurrency = forgotten.some((row) => row.behind?.kind === 'autopay')
    ? ((await configuredBaseCurrency(c.env.DB, bill.profile_id)) ?? 'EUR')
    : 'EUR';
  for (const row of forgotten) {
    stmts.push(
      c.env.DB.prepare(
        `INSERT OR IGNORE INTO bill_match_decisions (profile_id, bill_id, transaction_id)
         VALUES (?, ?, ?)`
      ).bind(bill.profile_id, bill.id, row.transaction_id)
    );
    // Only the row as read, still matched to that charge: a second forget changes nothing.
    stmts.push(
      row.behind
        ? c.env.DB.prepare(
            `UPDATE bill_payments
                SET kind = ?, transaction_id = NULL, amount = ?, paid_date = ?,
                    replaced_kind = NULL, replaced_amount = NULL, replaced_paid_date = NULL,
                    by_payee_pattern = 0
              WHERE id = ? AND bill_id = ? AND kind = 'matched' AND transaction_id = ?`
          ).bind(
            row.behind.kind,
            row.behind.amount,
            row.behind.paid_date,
            row.id,
            bill.id,
            row.transaction_id
          )
        : c.env.DB.prepare(
            `DELETE FROM bill_payments
              WHERE id = ? AND bill_id = ? AND kind = 'matched' AND transaction_id = ?`
          ).bind(row.id, bill.id, row.transaction_id)
    );
    // Autopay's payment comes back with its expense, in the same batch, as an undo brings it back.
    if (row.behind?.kind === 'autopay') {
      const read = rows.find((r) => r.id === row.id)!;
      stmts.push(
        ...refilledPaymentStatements(c.env.DB, {
          bill,
          owner: bill.profile_id,
          date: read.occurrence,
          paymentId: row.id,
          baseCurrency,
          amount: row.behind.amount,
          accountId: read.replaced_account_id ?? undefined,
        })
      );
    }
  }
  stmts.push(
    c.env.DB.prepare(
      'UPDATE bills SET payee_pattern = NULL, payee_words_inert = 0 WHERE id = ? AND profile_id = ?'
    ).bind(bill.id, bill.profile_id)
  );
  await c.env.DB.batch(stmts);
  return c.json({ ok: true, dropped: forgotten.length });
});

billsRoutes.post('/api/bills/:id/not-this-one', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const transactionId = declinedCharge(await c.req.json().catch(() => null));
  if (transactionId === null) throw new HttpError(400, BILL_PAYMENT_MESSAGES.badChoice);
  const bill = await billOr404(c, c.req.param('id'), pid);
  const charge = await db.first(
    c.env.DB,
    'SELECT id FROM transactions WHERE id = ? AND profile_id = ?',
    transactionId,
    bill.profile_id
  );
  if (!charge) throw new HttpError(404, BILL_PAYMENT_MESSAGES.chargeMissing);
  await db.run(
    c.env.DB,
    `INSERT OR IGNORE INTO bill_match_decisions (profile_id, bill_id, transaction_id)
     VALUES (?, ?, ?)`,
    bill.profile_id,
    bill.id,
    transactionId
  );
  return c.json({ ok: true });
});

/**
 * The answer to autopay's question about a date no import covers (shared/billAutopay.ts): `add`
 * records the payment as autopay would have, the expense dated on the due date with its `autopay`
 * row, so the bank's charge can still take its place if it comes; `add: false` leaves the date
 * unpaid and asks no more. Either moves autopay_through to the date. A question that no longer
 * stands answers 409.
 */
billsRoutes.post('/api/bills/:id/autopay', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const answer = autopayAnswer(await c.req.json().catch(() => null));
  if (answer === null) throw new HttpError(400, AUTOPAY_MESSAGES.badAnswer);
  const bill = await billOr404(c, c.req.param('id'), pid);
  const today = localToday(c);
  const [payments, imported] = await Promise.all([
    db.all<{ bill_id: number; occurrence: string }>(
      c.env.DB,
      'SELECT bill_id, occurrence FROM bill_payments WHERE bill_id = ?',
      bill.id
    ),
    importedDays(c.env.DB, bill.profile_id),
  ]);
  if (!autopayAsks(bill, answer.occurrence, { payments, today, imported })) {
    throw new HttpError(409, AUTOPAY_MESSAGES.settled);
  }
  if (answer.add) {
    const baseCurrency = (await configuredBaseCurrency(c.env.DB, bill.profile_id)) ?? 'EUR';
    const record = {
      bill_id: bill.id,
      occurrence: answer.occurrence,
      amount: Math.abs(Number(bill.amount) || 0),
      paid_date: paidDateFor(bill, answer.occurrence, answer.occurrence, today),
    };
    const statements = autopayRecordStatements(
      c.env.DB,
      bill,
      record,
      bill.profile_id,
      baseCurrency,
      true
    );
    const results = await c.env.DB.batch(statements);
    // The payment row goes in before autopay_through moves: none means another request or a
    // payment got there first, and nothing was written.
    if ((results[statements.length - 2]?.meta?.changes ?? 0) === 0) {
      throw new HttpError(409, AUTOPAY_MESSAGES.settled);
    }
  } else {
    const moved = await db.run(
      c.env.DB,
      `UPDATE bills SET autopay_through = ?
        WHERE id = ? AND profile_id = ? AND (autopay_through IS NULL OR autopay_through < ?)`,
      answer.occurrence,
      bill.id,
      bill.profile_id,
      answer.occurrence
    );
    if ((moved.meta?.changes ?? 0) === 0) throw new HttpError(409, AUTOPAY_MESSAGES.settled);
  }
  return c.json({ ok: true });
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
 * as deleting it on the Transactions page would; a linked charge stays, as it is the bank's. A
 * charge that took the place of a payment made outside the app gives that payment back instead.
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
  const tx = await recordedExpenseOf(c.env.DB, row, owner);
  // A date paid outside the app that the bank's charge took over goes back to the payment made
  // outside the app, as the row remembers it (migration 0055), rather than to unpaid.
  const replaced = await db.first<
    Omit<ReplacedPayment, 'kind' | 'transaction_id'> & { replaced_account_id: number | null }
  >(
    c.env.DB,
    `SELECT replaced_kind, replaced_amount, replaced_paid_date, replaced_account_id
       FROM bill_payments WHERE id = ?`,
    row.id
  );
  // Autopay's payment that the bank's charge took the place of comes back the same way, and its
  // expense is written again in the same batch.
  const behind = replaced ? paymentBehind({ ...row, ...replaced }) : null;

  // The payment this undo claims: still there. Every statement carries it, so a second undo racing
  // this one (two taps, two devices) finds it gone and changes nothing.
  const claim: Claim = {
    sql: '(SELECT COUNT(*) FROM bill_payments WHERE id = ? AND bill_id = ?) = 1',
    binds: [row.id, bill.id],
  };
  const stmts: D1PreparedStatement[] = [];
  // A charge linked to the bill, by the matcher or by the person, stays: it is the bank's. Undoing
  // the link says it is not this bill's payment, so the matcher does not link it straight back on
  // the next read. Mark paid can still link it.
  if ((row.kind === 'matched' || row.kind === 'confirmed') && row.transaction_id != null) {
    stmts.push(
      c.env.DB.prepare(
        `INSERT OR IGNORE INTO bill_match_decisions (profile_id, bill_id, transaction_id)
         SELECT ?, ?, ? WHERE ${claim.sql}`
      ).bind(owner, bill.id, row.transaction_id, ...claim.binds)
    );
  }
  if (behind) {
    // Only the row as read, still on the charge: a second undo finds it put back already.
    stmts.push(
      c.env.DB.prepare(
        `UPDATE bill_payments
            SET kind = ?, transaction_id = NULL, amount = ?, paid_date = ?,
                replaced_kind = NULL, replaced_amount = NULL, replaced_paid_date = NULL
          WHERE id = ? AND bill_id = ? AND kind = ? AND transaction_id = ?`
      ).bind(
        behind.kind,
        behind.amount,
        behind.paid_date,
        row.id,
        bill.id,
        row.kind,
        row.transaction_id
      )
    );
    if (behind.kind === 'autopay') {
      stmts.push(
        ...refilledPaymentStatements(c.env.DB, {
          bill,
          owner,
          date: row.occurrence,
          paymentId: row.id,
          baseCurrency: (await configuredBaseCurrency(c.env.DB, owner)) ?? 'EUR',
          amount: behind.amount,
          accountId: replaced?.replaced_account_id ?? undefined,
        })
      );
    }
  } else if (tx) {
    // As DELETE /api/transactions/:id takes a row back (expenseRemovalStatements).
    stmts.push(...expenseRemovalStatements(c.env.DB, tx, owner, claim));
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
    // in between, and the expense, its account and the bill stay as they were. A row put back
    // outside the app by another request, or gone with its charge, was undone either way.
    const still = await db.first(c.env.DB, 'SELECT id FROM bill_payments WHERE id = ?', row.id);
    throw new HttpError(
      409,
      still && !behind
        ? BILL_PAYMENT_MESSAGES.expenseChanged
        : BILL_PAYMENT_MESSAGES.paymentAlreadyUndone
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
 * The date Mark paid's sheet asks about: the one due now (openOccurrence), or `asked`, an earlier
 * date of the bill's (a missed payment), when it has no payment yet. Null when that date is paid.
 * A date that is not one of the bill's dates gone by is a 400.
 */
async function occurrenceAsked(
  DB: D1Database,
  bill: BillRow,
  asked: string | undefined,
  today: string
): Promise<string | null> {
  if (asked === undefined || asked === '') return openOccurrence(bill, today);
  if (!isDueDateGoneBy(bill, asked, today)) {
    throw new HttpError(400, BILL_PAYMENT_MESSAGES.badOccurrence);
  }
  const paid = await db.first(
    DB,
    'SELECT id FROM bill_payments WHERE bill_id = ? AND occurrence = ?',
    bill.id,
    asked
  );
  return paid ? null : asked;
}

/**
 * What Mark paid's sheet reads: the date it pays (the one due now, or `?occurrence=` for a missed
 * one), the charges in its window that pay no bill yet (in the bill's own profile, nearest the date
 * first), whether the profile imports, and every payment the bill has.
 */
billsRoutes.get('/api/bills/:id/payments', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const bill = await billOr404(c, c.req.param('id'), pid);
  const occurrence = await occurrenceAsked(
    c.env.DB,
    bill,
    c.req.query('occurrence'),
    localToday(c)
  );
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
              AND NOT EXISTS (SELECT 1 FROM loan_payments lp WHERE lp.transaction_id = t.id)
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
