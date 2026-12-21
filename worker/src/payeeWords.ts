/**
 * What a profile's rows say about payee words, read from D1 for the one guard
 * (shared/payeeWords.ts): the newest PAYEE_WORD_SAMPLE rows, as local-first reads them from
 * IndexedDB (frontend/src/core/storage/idb.ts). Read only where rows are worth reading: a save of
 * payee words, and a matcher run on inputs that changed. A read of bills reads the verdict each bill
 * keeps (bills.payee_words_inert, migration 0068).
 */
import {
  inertVerdict,
  nextVerdict,
  PAYEE_WORD_SAMPLE,
  payeeWordStats,
} from '../../shared/payeeWords';
import type { KindedCategory } from '../../shared/guidance/kinds';
import type { PayeeWordRow, PayeeWordStats } from '../../shared/payeeWords';
import * as db from './db';

/**
 * The rows and categories of `profileId` the guard reads. The newest rows by `date` as stored, on
 * the profile's date index (idx_transactions_profile_date), so D1 reads PAYEE_WORD_SAMPLE rows at
 * most.
 */
export async function payeeWordStatsOf(DB: D1Database, profileId: number): Promise<PayeeWordStats> {
  const [rows, categories] = await Promise.all([
    db.all<PayeeWordRow>(DB, PAYEE_WORD_ROWS_SQL, profileId),
    db.all<KindedCategory>(
      DB,
      'SELECT id, name, type, parent_id FROM categories WHERE profile_id = ?',
      profileId
    ),
  ]);
  return payeeWordStats(rows, categories);
}

/** The guard's read of a profile's rows: exported for the test that holds it to its index. */
export const PAYEE_WORD_ROWS_SQL = `SELECT id, date, type, beneficiary, description, payor, category_id, amount
         FROM transactions WHERE profile_id = ?
        ORDER BY date DESC, id DESC
        LIMIT ${PAYEE_WORD_SAMPLE}`;

/**
 * Work out again, on the profile's rows as they are now, whether each of its bills' saved payee
 * words still name a payee, and mark inert those that no longer do. Reads no row when no bill keeps
 * live words. A write only where the words are still the ones it was worked out for. Never back to
 * live: only the person saving words or forgetting them does that (routes/bills.ts). A bill with
 * PROVEN_PAYMENTS payments the words did not make is never marked.
 */
export async function refreshPayeeVerdicts(DB: D1Database, profileId: number): Promise<void> {
  // Only words still judged live: inert stays inert (shared/payeeWords.ts nextVerdict).
  const bills = await db.all<{
    id: number;
    payee_pattern: string | null;
    payee_words_inert: number;
    paid: number;
  }>(
    DB,
    `SELECT b.id, b.payee_pattern, b.payee_words_inert,
            (SELECT COUNT(*) FROM bill_payments p
              WHERE p.bill_id = b.id AND p.transaction_id IS NOT NULL
                AND (p.kind = 'confirmed' OR (p.kind = 'matched' AND p.by_payee_pattern = 0))
            ) AS paid
       FROM bills b
      WHERE b.profile_id = ? AND TRIM(COALESCE(b.payee_pattern, '')) <> ''
        AND b.payee_words_inert = 0`,
    profileId
  );
  if (bills.length === 0) return;
  const words = await payeeWordStatsOf(DB, profileId);
  const changed = bills
    .map((bill) => ({
      bill,
      verdict: nextVerdict(bill.payee_words_inert, inertVerdict(bill, words, Number(bill.paid))),
    }))
    .filter(({ bill, verdict }) => Number(bill.payee_words_inert) !== verdict);
  if (changed.length === 0) return;
  await DB.batch(
    changed.map(({ bill, verdict }) =>
      DB.prepare(
        `UPDATE bills SET payee_words_inert = ?
          WHERE id = ? AND profile_id = ? AND COALESCE(payee_pattern, '') = COALESCE(?, '')`
      ).bind(verdict, bill.id, profileId, bill.payee_pattern)
    )
  );
}
