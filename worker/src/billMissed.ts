/**
 * Missed payments on the Worker: shared/billMissed.ts is the rule, this reads what it needs from
 * D1. GET /api/bills answers it on every bill (`missed_payment`), and the reminder cron puts the
 * missed ones in the bills email. Local-first answers the same from IndexedDB
 * (frontend/src/core/storage/handlers/bills.ts).
 *
 * Each bill reads only its own profile's rows: its payments, and the latest imported transaction
 * on its account, or on its profile for a bill with no account. A transaction is imported when an
 * import stamped it (import_id) or a source record points at it (transaction_sources).
 */
import { addDays } from '../../shared/calendarMonths';
import { LOOKBACK_DAYS, missedPayment } from '../../shared/billMissed';
import type { MissedBill, MissedPayment, MissedPaymentRow } from '../../shared/billMissed';
import * as db from './db';

/** A bill as the rule reads it here. */
export type MissedReadBill = MissedBill & {
  id: number;
  profile_id: number;
  account_id?: number | null;
};

/** How far before the lookback a payment's date can sit and still be read: a year's window. */
const READ_MARGIN_DAYS = 40;

/** Each bill's missed or waiting date on `today`, by bill id: null when it has neither. */
export async function missedPayments(
  DB: D1Database,
  bills: readonly MissedReadBill[],
  today: string
): Promise<Map<number, MissedPayment | null>> {
  const answers = new Map<number, MissedPayment | null>();
  const byProfile = new Map<number, MissedReadBill[]>();
  for (const bill of bills) {
    const list = byProfile.get(bill.profile_id) ?? [];
    list.push(bill);
    byProfile.set(bill.profile_id, list);
  }
  for (const [profileId, list] of byProfile) {
    const [payments, imported] = await Promise.all([
      db.all<MissedPaymentRow & { bill_id: number }>(
        DB,
        `SELECT bill_id, occurrence, kind, paid_date, created_at
           FROM bill_payments WHERE profile_id = ? AND occurrence >= ?`,
        profileId,
        addDays(today, -(LOOKBACK_DAYS + READ_MARGIN_DAYS))
      ),
      db.all<{ account_id: number | null; through: string | null }>(
        DB,
        `SELECT t.account_id AS account_id, MAX(substr(t.date, 1, 10)) AS through
           FROM transactions t
          WHERE t.profile_id = ?1
            AND ((t.import_id IS NOT NULL AND t.import_id != '')
                 OR EXISTS (SELECT 1 FROM transaction_sources s
                             WHERE s.transaction_id = t.id AND s.profile_id = ?1))
          GROUP BY t.account_id`,
        profileId
      ),
    ]);
    const paymentsOf = new Map<number, MissedPaymentRow[]>();
    for (const row of payments) {
      const rows = paymentsOf.get(row.bill_id) ?? [];
      rows.push(row);
      paymentsOf.set(row.bill_id, rows);
    }
    const throughOf = new Map<number | null, string>();
    let profileThrough: string | null = null;
    for (const row of imported) {
      if (row.through === null) continue;
      throughOf.set(row.account_id, row.through);
      if (profileThrough === null || row.through > profileThrough) profileThrough = row.through;
    }
    for (const bill of list) {
      const importedThrough =
        bill.account_id === null || bill.account_id === undefined
          ? profileThrough
          : (throughOf.get(bill.account_id) ?? null);
      answers.set(
        bill.id,
        missedPayment({ bill, payments: paymentsOf.get(bill.id) ?? [], today, importedThrough })
      );
    }
  }
  return answers;
}
