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
 * the second insert out, and a takeover changes only a row still paid outside the app.
 */
import { addDays } from '../../shared/calendarMonths';
import { matchFrom } from '../../shared/billSchedule';
import { describeChecks, matchBillPayments, newestChargeFirst } from '../../shared/billMatcher';
import type {
  CheckedCharge,
  MatchBill,
  MatchDecision,
  MatchPayment,
  PaymentToCheck,
} from '../../shared/billMatcher';
import * as db from './db';
import { canAccessProfile } from './profile';

/**
 * The most days before the date a bill's matcher looks from that a payment can be filed under: a
 * charge in reach pays a date at most a yearly bill's window from it.
 */
const PAYMENT_REACH_DAYS = 31;

/**
 * Match the profile's charges to its active bills on `today` and write the payments the rule
 * answers. Answers the charges it asks about, newest first.
 */
export async function checkBillPayments(
  DB: D1Database,
  profileId: number,
  today: string
): Promise<PaymentToCheck[]> {
  const bills = await db.all<MatchBill>(
    DB,
    `SELECT id, name, amount, frequency, day_of_month, due_date, last_paid_date, is_active,
            account_id, payee_pattern, amount_min, amount_max
       FROM bills WHERE profile_id = ? AND is_active = 1`,
    profileId
  );
  if (bills.length === 0) return [];
  const from = bills.map((bill) => matchFrom(bill, today)).sort()[0]!;
  const [payments, decisions, charges] = await Promise.all([
    db.all<MatchPayment>(
      DB,
      `SELECT id, bill_id, occurrence, transaction_id, kind, paid_date
         FROM bill_payments WHERE profile_id = ? AND occurrence >= ?`,
      profileId,
      addDays(from, -PAYMENT_REACH_DAYS)
    ),
    db.all<MatchDecision>(
      DB,
      'SELECT bill_id, transaction_id FROM bill_match_decisions WHERE profile_id = ?',
      profileId
    ),
    db.all<CheckedCharge>(
      DB,
      `SELECT t.id, t.date, t.type, t.description, t.beneficiary, t.payor, t.amount, t.currency,
              t.amount_local, t.account_id
         FROM transactions t
        WHERE t.profile_id = ? AND t.type = 'expense'
          AND substr(t.date, 1, 10) BETWEEN ? AND ?
          AND NOT EXISTS (SELECT 1 FROM bill_payments p WHERE p.transaction_id = t.id)`,
      profileId,
      from,
      today
    ),
  ]);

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
                   AND EXISTS (SELECT 1 FROM bills b WHERE b.id = ?3 AND b.profile_id = ?2)`;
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
    ...takeovers.map((takeover) =>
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
  if (statements.length > 0) await DB.batch(statements);

  return describeChecks(checks, bills, charges, profileId).sort(newestChargeFirst);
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
): Promise<PaymentToCheck[]> {
  const checks: PaymentToCheck[] = [];
  for (const profileId of new Set(profileIds)) {
    try {
      if (!(await canAccessProfile(DB, userId, profileId, 'write'))) continue;
      checks.push(...(await checkBillPayments(DB, profileId, today)));
    } catch (e) {
      console.error(
        `[bills] bill payments match failed for profile ${profileId}:`,
        (e as Error).message
      );
    }
  }
  return checks.sort(newestChargeFirst);
}
