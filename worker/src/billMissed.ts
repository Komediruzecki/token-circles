/**
 * Missed payments on the Worker: shared/billMissed.ts is the rule, this reads what it needs from
 * D1. GET /api/bills answers it on every bill (`missed_payment`), and the reminder cron puts the
 * missed ones in the bills email. Local-first answers the same from IndexedDB
 * (frontend/src/core/storage/handlers/bills.ts).
 *
 * Each bill reads only its own profile's rows: its payments, and the latest imported transaction
 * on its account, or on its profile for a bill with no account, read as autopay reads it
 * (billMatching.ts importedDays), with shared/billMissed.ts importedThroughFor.
 */
import { dayOfInstant } from '../../shared/calendarDate';
import { addDays } from '../../shared/calendarMonths';
import { importedThroughFor, LOOKBACK_DAYS, missedPayment } from '../../shared/billMissed';
import type { MissedBill, MissedPayment, MissedPaymentRow } from '../../shared/billMissed';
import type { ImportedDays } from '../../shared/billAutopay';
import { importedDays } from './billMatching';
import * as db from './db';

/** A bill as the rule reads it here. */
export type MissedReadBill = MissedBill & {
  id: number;
  profile_id: number;
  account_id?: number | null;
};

/** How far before the lookback a payment's date can sit and still be read: a year's window. */
const READ_MARGIN_DAYS = 40;

/**
 * Each bill's missed or waiting date on `today`, by bill id: null when it has neither. `planned`
 * are payments worked out and not written (billMatching.ts plannedPayments), for a read by someone
 * who may not change the profile. `imported` holds where a profile's imports reach when the read
 * has it already, from the matcher's run before it; a profile it leaves out is read here.
 * `timeZone` is the person's, for the instants a miss reads (when a bill was added, when a payment
 * was recorded): this runtime's clock is UTC.
 */
export async function missedPayments(
  DB: D1Database,
  bills: readonly MissedReadBill[],
  today: string,
  planned: readonly (MissedPaymentRow & { bill_id: number })[] = [],
  imported: ReadonlyMap<number, ImportedDays> = new Map(),
  timeZone = 'UTC'
): Promise<Map<number, MissedPayment | null>> {
  const answers = new Map<number, MissedPayment | null>();
  const byProfile = new Map<number, MissedReadBill[]>();
  for (const bill of bills) {
    const list = byProfile.get(bill.profile_id) ?? [];
    list.push(bill);
    byProfile.set(bill.profile_id, list);
  }
  for (const [profileId, list] of byProfile) {
    const known = imported.get(profileId);
    const [payments, reach] = await Promise.all([
      db.all<MissedPaymentRow & { bill_id: number }>(
        DB,
        `SELECT bill_id, occurrence, kind, paid_date, created_at
           FROM bill_payments WHERE profile_id = ? AND occurrence >= ?`,
        profileId,
        addDays(today, -(LOOKBACK_DAYS + READ_MARGIN_DAYS))
      ),
      // Where the imports reach: the same reading autopay asks by (billMatching.ts importedDays).
      known ?? importedDays(DB, profileId),
    ]);
    const paymentsOf = new Map<number, MissedPaymentRow[]>();
    // The payments a read the caller may not change would have written (plannedPayments) count as
    // written.
    for (const row of [...payments, ...planned]) {
      const rows = paymentsOf.get(row.bill_id) ?? [];
      rows.push(row);
      paymentsOf.set(row.bill_id, rows);
    }
    for (const bill of list) {
      answers.set(
        bill.id,
        missedPayment({
          bill,
          payments: paymentsOf.get(bill.id) ?? [],
          today,
          importedThrough: importedThroughFor(bill, reach),
          imports: reach.profile !== null,
          dayOfInstant: (value) => dayOfInstant(value, timeZone),
        })
      );
    }
  }
  return answers;
}
