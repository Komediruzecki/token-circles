/**
 * Charges pay bills on their own, on the Worker: shared/billMatcher.ts is the rule, this reads what
 * it needs from D1 and writes what it answers. Local-first does the same against IndexedDB
 * (frontend/src/core/storage/idb.ts checkBillPayments).
 *
 * It runs before every read that says whether a bill is paid (GET /api/bills, /upcoming,
 * /calendar, /payments-to-check) and before the reminder cron decides a bill is due, for each
 * profile the caller may change: a profile shared as View only or Totals only is read as it is,
 * with no write and no question. Running it twice writes nothing the second time, and two runs at
 * once write each payment once: the unique keys on bill_payments (bill and date, transaction) keep
 * the second insert out, and a takeover changes only a row still paid outside the app or still
 * autopay's.
 *
 * A read whose inputs have not changed since the last run on the profile skips it and answers what
 * that run answered (migration 0060): no write to the profile's transactions, source records,
 * bills, payments or decisions since that run began, the same date in the person's zone, the same
 * Worker build, and autopay as free to start bills. The database watches the inputs with triggers,
 * so no write path can forget to say it changed one.
 *
 * After the matcher, on the same reads and in the same batch, autopay records the payment of each
 * bill with autopay on whose date has come (shared/billAutopay.ts): the expense Mark paid would
 * write, dated on the due date, its `autopay` row, and the bill's autopay_through moved to the date.
 * When the bank's charge for that date comes and fits, it takes the row's place, and the expense
 * goes with what it moved (billExpenses.ts), its note and category carried to the charge when the
 * charge has none.
 */
import { addDays } from '../../shared/calendarMonths';
import { matchFrom } from '../../shared/billSchedule';
import {
  autopayTakeoverFrom,
  chargesFrom,
  describeChecks,
  matchBillPayments,
  newestChargeFirst,
} from '../../shared/billMatcher';
import { autopayOn, autopayPlan, autopayStart } from '../../shared/billAutopay';
import type {
  CheckedCharge,
  MatchBill,
  MatchDecision,
  MatchPayment,
  PaymentToCheck,
} from '../../shared/billMatcher';
import type {
  AutopayAsk,
  AutopayBill,
  AutopayRecord,
  ImportedDays,
} from '../../shared/billAutopay';
import { configuredBaseCurrency } from './base-currency';
import { WORKER_BUILD } from './build-stamp';
import {
  carryExpenseStatement,
  expenseById,
  expenseRemovalStatements,
  recordedPaymentStatements,
  refilledPaymentStatements,
} from './billExpenses';
import type { Claim, ExpenseBill, RecordedExpense } from './billExpenses';
import * as db from './db';
import { unchangedSince } from './transaction-rows';
import { refreshPayeeVerdicts } from './payeeWords';
import { canAccessProfile } from './profile';

/** `sql` with its bare `?` placeholders numbered from `first`, to follow numbered ones. */
function numberedFrom(sql: string, first: number): string {
  let next = first;
  return sql.replace(/\?(?!\d)/g, () => `?${next++}`);
}

/** One of autopay's questions as GET /api/bills/payments-to-check lists it (`autopay`). */
export interface AutopayToAsk extends AutopayAsk {
  bill_name: string;
  /** The bill's profile: the answer goes there. */
  profile_id: number;
}

/** What a run answers: the matcher's questions about charges, and autopay's. */
export interface BillQuestions {
  checks: PaymentToCheck[];
  asks: AutopayToAsk[];
}

/** A profile's run: its questions, and where its imports reach, as the run read them. */
export interface BillAnswer extends BillQuestions {
  imported: ImportedDays;
}

/** checkWritableBillPayments' answer: each profile's questions, and where its imports reach. */
export interface WritableBillAnswer extends BillQuestions {
  /** By profile, for each profile the matcher ran or skipped on. */
  imported: Map<number, ImportedDays>;
}

let unstampedBuild: string | null = null;

/**
 * The build a stored run is kept for: a deploy runs the matcher again, whatever it changed. A build
 * that was not stamped (wrangler dev) stands for itself only, until its isolate goes: a random id
 * made on the first run, as a Worker may not make one at global scope.
 */
export function matcherBuild(): string {
  if (WORKER_BUILD.gitSha !== null) return WORKER_BUILD.gitSha;
  unstampedBuild ??= `unstamped-${crypto.randomUUID()}`;
  return unstampedBuild;
}

/** bill_matcher_runs as a read finds it (migration 0060). */
interface StoredRun {
  inputs: number;
  ran_inputs: number | null;
  ran_on: string | null;
  ran_build: string | null;
  ran_start: number | null;
  answer: string | null;
}

/** The answer of `run`, when it was worked out on what the profile holds now; else null. */
function standingAnswer(
  run: StoredRun | null,
  today: string,
  build: string,
  start: boolean
): BillAnswer | null {
  if (
    run === null ||
    run.ran_inputs !== run.inputs ||
    run.ran_on !== today ||
    run.ran_build !== build ||
    run.ran_start !== (start ? 1 : 0) ||
    run.answer === null
  ) {
    return null;
  }
  try {
    const stored = JSON.parse(run.answer) as {
      checks: PaymentToCheck[];
      asks: AutopayToAsk[];
      imported: { byAccount: [number, string][]; profile: string | null };
    };
    return {
      checks: stored.checks,
      asks: stored.asks,
      imported: { byAccount: new Map(stored.imported.byAccount), profile: stored.imported.profile },
    };
  } catch {
    return null;
  }
}

/**
 * Where the profile's imports reach (shared/billAutopay.ts ImportedDays): the latest day of a row
 * with an import_id, or one a transaction_sources row names, on each account and on the profile.
 */
export async function importedDays(DB: D1Database, profileId: number): Promise<ImportedDays> {
  // Two reads of imported rows only, each through an index of its own (migration 0056's
  // idx_transactions_imported, and 0045's idx_transaction_sources_profile), rather than every row
  // of the profile: the rows an import stamped, and the rows a source names.
  const [stamped, sourced] = await Promise.all([
    db.all<{ account_id: number | null; day: string | null }>(
      DB,
      `SELECT account_id, MAX(substr(date, 1, 10)) AS day
         FROM transactions INDEXED BY idx_transactions_imported
        WHERE profile_id = ? AND import_id IS NOT NULL AND import_id != ''
        GROUP BY account_id`,
      profileId
    ),
    db.all<{ account_id: number | null; day: string | null }>(
      DB,
      `SELECT t.account_id, MAX(substr(t.date, 1, 10)) AS day
         FROM transaction_sources s INDEXED BY idx_transaction_sources_profile
         JOIN transactions t ON t.id = s.transaction_id
        WHERE s.profile_id = ?
        GROUP BY t.account_id`,
      profileId
    ),
  ]);
  const byAccount = new Map<number, string>();
  let profile: string | null = null;
  for (const row of [...stamped, ...sourced]) {
    if (row.day === null) continue;
    if (row.account_id !== null && row.day > (byAccount.get(row.account_id) ?? '')) {
      byAccount.set(row.account_id, row.day);
    }
    if (profile === null || row.day > profile) profile = row.day;
  }
  return { byAccount, profile };
}

/** A bill as the matcher and autopay read it. */
type CheckedBill = MatchBill & AutopayBill & ExpenseBill;

/**
 * The most days before the date a bill's matcher looks from that a payment can be filed under: a
 * charge in reach pays a date at most a yearly bill's window from it.
 */
const PAYMENT_REACH_DAYS = 31;

/**
 * Match the profile's charges to its active bills on `today`, record autopay's payments, and write
 * what both answer in one batch. Answers the charges it asks about, newest first.
 */
export async function checkBillPayments(
  DB: D1Database,
  profileId: number,
  today: string,
  options: {
    /**
     * Whether `today` is the person's own date, so autopay may start a bill it has not started on
     * (autopayStart). The reminder cron says no for a person whose zone it does not know: 08:00
     * UTC is still the day before from UTC-9 westward. Such bills wait for the person's own read.
     */
    start?: boolean;
  } = {}
): Promise<BillAnswer> {
  const start = options.start ?? true;
  const build = matcherBuild();
  // Nothing it reads written since the last run began, on the same date, build and start: that
  // run's answer stands.
  const standing = standingAnswer(
    await db.first<StoredRun>(
      DB,
      `SELECT inputs, ran_inputs, ran_on, ran_build, ran_start, answer
         FROM bill_matcher_runs WHERE profile_id = ?`,
      profileId
    ),
    today,
    build,
    start
  );
  if (standing !== null) return standing;

  // Watching from here: the first write to an input after this, this run's own included, moves
  // `inputs` on (migration 0060's triggers), before the run reads anything.
  const began = await DB.prepare(
    `INSERT INTO bill_matcher_runs (profile_id, watching) VALUES (?, 1)
     ON CONFLICT (profile_id) DO UPDATE SET watching = 1
     RETURNING inputs`
  )
    .bind(profileId)
    .first<{ inputs: number }>();

  const answer = await runBillPayments(DB, profileId, today, start);

  // Kept as the run's: `inputs` still holding what it held when the run began says no input was
  // written since, as the first write after a run begins moves it on. A read takes the answer only
  // while that is so, so an answer worked out before a write (another request's, or this run's
  // own) never stands. Stored only while it is so, too, so a run that began before a write does
  // not put its answer over that of a run that began after it.
  if (began !== null) {
    await DB.prepare(
      `UPDATE bill_matcher_runs
          SET ran_inputs = ?2, ran_on = ?3, ran_build = ?4, ran_start = ?5, answer = ?6
        WHERE profile_id = ?1 AND inputs = ?2`
    )
      .bind(
        profileId,
        began.inputs,
        today,
        build,
        start ? 1 : 0,
        JSON.stringify({
          checks: answer.checks,
          asks: answer.asks,
          imported: {
            byAccount: [...answer.imported.byAccount],
            profile: answer.imported.profile,
          },
        })
      )
      .run();
  }
  return answer;
}

/** One run of the matcher and autopay on the profile, as checkBillPayments describes it. */
async function runBillPayments(
  DB: D1Database,
  profileId: number,
  today: string,
  start: boolean
): Promise<BillAnswer> {
  // Who imports is read once for both passes, and for the missed payments of the read after it.
  const imported = await importedDays(DB, profileId);
  // A run means the inputs changed (or the day, or the build): whether each bill's saved payee
  // words name a payee is worked out again first, on the rows as they are now, and the matcher
  // reads the verdict from the bill (shared/payeeWords.ts).
  await refreshPayeeVerdicts(DB, profileId);
  const recorded = await matchAndRecord(DB, profileId, today, true, start, imported);
  // A payment autopay just recorded is one the bank's charge can replace: read again, so the
  // question about that charge asks whether to replace it, not whether it pays an open date.
  if (recorded !== true) return { ...recorded, imported };
  const again = await matchAndRecord(DB, profileId, today, false, start, imported);
  return again === true ? { checks: [], asks: [], imported } : { ...again, imported };
}

/**
 * The expenses of a profile in the matcher's reach that pay no bill: dated from the first day
 * (?2) to before the day after today (?3), on the profile's date index. A date with a time part on
 * today's date counts. It read `substr(t.date, 1, 10) BETWEEN`, which the index cannot serve, so
 * D1 read every row of the profile for the few hundred in reach.
 */
export const MATCH_CHARGES_SQL = `SELECT t.id, t.date, t.type, t.description, t.beneficiary, t.payor, t.amount, t.currency,
            t.amount_local, t.account_id
       FROM transactions t
      WHERE t.profile_id = ? AND t.type = 'expense'
        AND t.date >= ? AND t.date < ?
        AND NOT EXISTS (SELECT 1 FROM bill_payments p WHERE p.transaction_id = t.id)
        AND NOT EXISTS (SELECT 1 FROM loan_payments lp WHERE lp.transaction_id = t.id)`;

/**
 * What the matcher reads for the profile on `today`: its active bills, their payments, the
 * decisions and the charges. Null when it has no active bill.
 */
async function matchInputOf(
  DB: D1Database,
  profileId: number,
  today: string
): Promise<{
  bills: CheckedBill[];
  payments: (MatchPayment & { amount: number; replaced_account_id: number | null })[];
  decisions: MatchDecision[];
  charges: CheckedCharge[];
} | null> {
  const bills = await db.all<CheckedBill>(
    DB,
    `SELECT id, name, amount, frequency, day_of_month, due_date, last_paid_date, is_active,
            account_id, payee_pattern, payee_words_inert, amount_min, amount_max, autopay,
            autopay_through, category_id, notes
       FROM bills WHERE profile_id = ? AND is_active = 1`,
    profileId
  );
  if (bills.length === 0) return null;
  const from = bills.map((bill) => matchFrom(bill, today)).sort()[0]!;
  // The payments from the matcher's reach on, and autopay's three months back (it can still be
  // taken over: shared/billMatcher.ts autopayTakeoverFrom), and every autopay payment put back
  // with no expense, whatever its age (local-first reads them all as well).
  const paymentsFrom = addDays(from, -PAYMENT_REACH_DAYS);
  const takeoverFrom = autopayTakeoverFrom(today);
  const [payments, decisions] = await Promise.all([
    db.all<MatchPayment & { amount: number; replaced_account_id: number | null }>(
      DB,
      `SELECT id, bill_id, occurrence, transaction_id, kind, paid_date, amount, replaced_account_id
         FROM bill_payments
        WHERE profile_id = ?
          AND (occurrence >= ? OR (kind = 'autopay' AND transaction_id IS NULL))`,
      profileId,
      paymentsFrom < takeoverFrom ? paymentsFrom : takeoverFrom
    ),
    db.all<MatchDecision>(
      DB,
      'SELECT bill_id, transaction_id FROM bill_match_decisions WHERE profile_id = ?',
      profileId
    ),
  ]);
  const charges = await db.all<CheckedCharge>(
    DB,
    MATCH_CHARGES_SQL,
    profileId,
    chargesFrom(bills, payments, today),
    addDays(today, 1)
  );
  return { bills, payments, decisions, charges };
}

/**
 * The payments the matcher and autopay would write for the profile on `today`, worked out and
 * written nowhere: for a read by someone who may not change the profile (View only, Totals only),
 * so a missed payment is not reported for a bill whose charge is in. Each with its bill and date.
 */
export async function plannedPayments(
  DB: D1Database,
  profileId: number,
  today: string,
  /** Where the profile's imports reach, when the caller has read it already. */
  known?: ImportedDays
): Promise<{ bill_id: number; occurrence: string; kind: string; paid_date: string }[]> {
  const [input, imported] = await Promise.all([
    matchInputOf(DB, profileId, today),
    known ?? importedDays(DB, profileId),
  ]);
  if (input === null) return [];
  const { bills, payments, decisions, charges } = input;
  const { links } = matchBillPayments({ bills, charges, payments, decisions, today });
  const { records } = autopayPlan({
    // Only bills autopay has started on: a read that changes nothing starts none.
    bills: bills.filter((bill) => bill.autopay_through !== null),
    payments: [...payments, ...links],
    today,
    imported,
  });
  return [
    ...links.map((link) => ({ ...link, kind: 'matched' })),
    ...records.map((record) => ({ ...record, kind: 'autopay' })),
  ];
}

async function matchAndRecord(
  DB: D1Database,
  profileId: number,
  today: string,
  autopay: boolean,
  start: boolean,
  imported: ImportedDays
): Promise<BillQuestions | true> {
  const input = await matchInputOf(DB, profileId, today);
  if (input === null) return { checks: [], asks: [] };
  const { bills, payments, decisions, charges } = input;

  const { links, takeovers, checks } = matchBillPayments({
    bills,
    charges,
    payments,
    decisions,
    today,
  });

  // Each write holds only while what it was worked out from still stands: the charge is still an
  // expense of the profile and pays no bill, the bill is still the profile's, and nobody said the
  // charge is not this bill's since. INSERT OR IGNORE leaves out a payment another run made first.
  const charged = `EXISTS (SELECT 1 FROM transactions t
                            WHERE t.id = ?1 AND t.profile_id = ?2 AND t.type = 'expense')
                   AND NOT EXISTS (SELECT 1 FROM bill_match_decisions d
                                    WHERE d.bill_id = ?3 AND d.transaction_id = ?1)
                   AND EXISTS (SELECT 1 FROM bills b WHERE b.id = ?3 AND b.profile_id = ?2)
                   AND NOT EXISTS (SELECT 1 FROM loan_payments lp WHERE lp.transaction_id = ?1)`;
  const statements: D1PreparedStatement[] = [
    ...links.map((link) =>
      DB.prepare(
        `INSERT OR IGNORE INTO bill_payments
           (profile_id, bill_id, occurrence, transaction_id, kind, amount, paid_date,
            by_payee_pattern)
         SELECT ?2, ?3, ?4, ?1, 'matched', ?5, ?6, ?7 WHERE ${charged}`
      ).bind(
        link.transaction_id,
        profileId,
        link.bill_id,
        link.occurrence,
        link.amount,
        link.paid_date,
        link.by_payee_pattern
      )
    ),
    // The bank's charge for a date paid outside the app: that row takes it, keeping its id, and
    // remembers what it was, so an undo puts the outside payment back (migration 0055). Only a row
    // still outside with no charge, and only a charge no row has. The SET reads the row as it was.
    ...takeovers
      .filter((takeover) => takeover.payment_kind === 'outside')
      .map((takeover) =>
        DB.prepare(
          `UPDATE OR IGNORE bill_payments
            SET transaction_id = ?1, kind = 'matched', amount = ?5, paid_date = ?6,
                replaced_kind = kind, replaced_amount = amount, replaced_paid_date = paid_date,
                by_payee_pattern = ?7
          WHERE id = ?4 AND bill_id = ?3 AND kind = 'outside' AND transaction_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM bill_payments x WHERE x.transaction_id = ?1)
            AND ${charged}`
        ).bind(
          takeover.transaction_id,
          profileId,
          takeover.bill_id,
          takeover.payment_id,
          takeover.amount,
          takeover.paid_date,
          takeover.by_payee_pattern
        )
      ),
  ];

  // The bank's charge for a date autopay recorded: that row takes it, keeping its id, and the
  // expense autopay wrote goes, its note and category carried to the charge when the charge has
  // none. Only a row still autopay's with that expense, and only a charge no row has; the carry and
  // the removal only once the row links the charge, and the removal only while the expense is as
  // read.
  const replacing = takeovers.filter(
    (takeover) => takeover.payment_kind === 'autopay' && takeover.expense_id !== null
  );
  const expenses = new Map<number, RecordedExpense>();
  for (const takeover of replacing) {
    const expense = await expenseById(DB, takeover.expense_id!, profileId);
    if (expense) expenses.set(expense.id, expense);
  }
  for (const takeover of replacing) {
    const expense = expenses.get(takeover.expense_id!);
    if (!expense) continue;
    // The row moves only while the expense is as read, as its removal does: an edit in between
    // leaves the row autopay's and the expense in place, and the next read asks again.
    const unchanged = unchangedSince(expense, expense.id, profileId);
    statements.push(
      DB.prepare(
        `UPDATE OR IGNORE bill_payments
            SET transaction_id = ?1, kind = 'matched', amount = ?5, paid_date = ?6,
                replaced_kind = kind, replaced_amount = amount, replaced_paid_date = paid_date,
                replaced_account_id = (SELECT x.account_id FROM transactions x WHERE x.id = ?7),
                by_payee_pattern = ?8
          WHERE id = ?4 AND bill_id = ?3 AND kind = 'autopay' AND transaction_id = ?7
            AND NOT EXISTS (SELECT 1 FROM bill_payments x WHERE x.transaction_id = ?1)
            AND ${charged}
            AND ${numberedFrom(unchanged.sql, 9)}`
      ).bind(
        takeover.transaction_id,
        profileId,
        takeover.bill_id,
        takeover.payment_id,
        takeover.amount,
        takeover.paid_date,
        expense.id,
        takeover.by_payee_pattern,
        ...unchanged.binds
      )
    );
    const claim: Claim = {
      sql: `EXISTS (SELECT 1 FROM bill_payments
                     WHERE id = ? AND bill_id = ? AND transaction_id = ? AND kind = 'matched')`,
      binds: [takeover.payment_id, takeover.bill_id, takeover.transaction_id],
    };
    statements.push(
      carryExpenseStatement(DB, expense.id, takeover.transaction_id, profileId, claim),
      ...expenseRemovalStatements(DB, expense, profileId, claim)
    );
  }

  // A bill with autopay on that autopay has not started on (it had autopay on before migration
  // 0056, or a file made before it restored it) starts from the day before today, the person's
  // date: the rule reads it so, and the first read writes it down.
  if (autopay && start) {
    for (const bill of bills) {
      if (!autopayOn(bill) || bill.autopay_through !== null) continue;
      statements.push(
        DB.prepare(
          `UPDATE bills SET autopay_through = ?
            WHERE id = ? AND profile_id = ? AND autopay_through IS NULL`
        ).bind(autopayStart(today), bill.id, profileId)
      );
    }
  }

  // An autopay payment put back with no expense (the bank's charge that had taken its place was
  // deleted, or its import undone): its expense is written again, as autopay first wrote it, so
  // the date stays paid with nothing missing from the account.
  const refills = autopay
    ? payments.filter((p) => p.kind === 'autopay' && p.transaction_id === null)
    : [];
  if (refills.length > 0) {
    const baseCurrency = (await configuredBaseCurrency(DB, profileId)) ?? 'EUR';
    const billById = new Map(bills.map((bill) => [bill.id, bill]));
    for (const row of refills) {
      const bill = billById.get(row.bill_id);
      if (!bill) continue;
      statements.push(
        ...refilledPaymentStatements(DB, {
          bill,
          owner: profileId,
          date: row.occurrence,
          paymentId: row.id,
          baseCurrency,
          amount: Number(row.amount) || 0,
          // Kept from the expense the bank's charge took the place of; none on a row from before.
          accountId: row.replaced_account_id ?? undefined,
        })
      );
    }
  }

  // Autopay, on what the matcher has just made too: a date it filled is paid. It records only on
  // what the person keeps by hand, and asks about the rest (shared/billAutopay.ts).
  const plan = autopayPlan({
    // Not started, and not to be started on this date: left out until the person's own read.
    bills: start ? bills : bills.filter((bill) => bill.autopay_through !== null),
    payments: [...payments, ...links],
    today,
    imported,
  });
  const records = autopay ? plan.records : [];
  if (records.length > 0) {
    const baseCurrency = (await configuredBaseCurrency(DB, profileId)) ?? 'EUR';
    const billById = new Map(bills.map((bill) => [bill.id, bill]));
    for (const record of records) {
      statements.push(
        ...autopayRecordStatements(
          DB,
          billById.get(record.bill_id)!,
          record,
          profileId,
          baseCurrency
        )
      );
    }
  }
  if (statements.length > 0) await DB.batch(statements);
  if (records.length > 0 || refills.length > 0) return true;

  const names = new Map(bills.map((bill) => [bill.id, bill.name]));
  return {
    checks: describeChecks(checks, bills, charges, profileId).sort(newestChargeFirst),
    asks: plan.asks.map((ask) => ({
      ...ask,
      bill_name: names.get(ask.bill_id) ?? '',
      profile_id: profileId,
    })),
  };
}

/**
 * The writes that record autopay's payment of `record` for `bill`: the expense Mark paid would write,
 * dated on the due date, its `autopay` row, and autopay_through moved to the date. Each holds only
 * while the bill is still the profile's, active and on autopay, has not had this date recorded by
 * autopay already, and has no payment on it or a later date: a second run, a Mark paid or a charge
 * that got there first leaves nothing for this one to write. For a read's autopay and for the
 * answer to autopay's question (POST /api/bills/:id/autopay).
 */
export function autopayRecordStatements(
  DB: D1Database,
  bill: ExpenseBill & { id: number },
  record: AutopayRecord,
  profileId: number,
  baseCurrency: string,
  /**
   * For the answer to autopay's question: hold back only for a payment on that date. A read's own
   * record holds back for one on a later date too, as autopayPlan does not record behind a payment.
   */
  onlyThatDate = false
): D1PreparedStatement[] {
  const claim: Claim = {
    sql: `EXISTS (SELECT 1 FROM bills
                   WHERE id = ? AND profile_id = ? AND autopay = 1 AND is_active = 1
                     AND (autopay_through IS NULL OR autopay_through < ?))
          AND NOT EXISTS (SELECT 1 FROM bill_payments
                           WHERE bill_id = ? AND occurrence ${onlyThatDate ? '=' : '>='} ?)`,
    binds: [bill.id, profileId, record.occurrence, bill.id, record.occurrence],
  };
  return [
    ...recordedPaymentStatements(
      DB,
      {
        bill,
        owner: profileId,
        date: record.occurrence,
        occurrence: record.occurrence,
        paidDate: record.paid_date,
        kind: 'autopay',
        baseCurrency,
      },
      claim
    ),
    // Only once its row is in: the date is autopay's now, and never recorded again.
    DB.prepare(
      `UPDATE bills SET autopay_through = ?
        WHERE id = ? AND profile_id = ?
          AND (autopay_through IS NULL OR autopay_through < ?)
          AND EXISTS (SELECT 1 FROM bill_payments
                       WHERE bill_id = ? AND occurrence = ? AND kind = 'autopay')`
    ).bind(record.occurrence, bill.id, profileId, record.occurrence, bill.id, record.occurrence),
  ];
}

/**
 * checkBillPayments for each of `profileIds` that `userId` may change. The rest are left as they
 * are and asked nothing about: a View only or Totals only share takes no write.
 *
 * A match that fails is logged and leaves that profile's bills as they were, with nothing to
 * check, as the reminder cron carries on: the read that ran it still answers.
 */
export async function checkWritableBillPayments(
  DB: D1Database,
  userId: number,
  profileIds: readonly number[],
  today: string
): Promise<WritableBillAnswer> {
  const checks: PaymentToCheck[] = [];
  const asks: AutopayToAsk[] = [];
  const imported = new Map<number, ImportedDays>();
  for (const profileId of new Set(profileIds)) {
    try {
      if (!(await canAccessProfile(DB, userId, profileId, 'write'))) continue;
      const answered = await checkBillPayments(DB, profileId, today);
      checks.push(...answered.checks);
      asks.push(...answered.asks);
      imported.set(profileId, answered.imported);
    } catch (e) {
      console.error(
        `[bills] bill payments match failed for profile ${profileId}:`,
        (e as Error).message
      );
    }
  }
  return {
    checks: checks.sort(newestChargeFirst),
    // The oldest date first, as the person would have paid them.
    asks: asks.sort((a, b) => a.occurrence.localeCompare(b.occurrence) || a.bill_id - b.bill_id),
    imported,
  };
}
