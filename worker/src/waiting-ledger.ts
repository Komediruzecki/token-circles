// What the list of rows waiting at a balance check reads beside its items (6.1.0,
// shared/checkedPeriod.ts WaitingLedger), for the Import anyway list and an import's answer.
import * as db from './db';
import { waitingReads } from '../../shared/checkedPeriod';
import type { AnchorLike } from '../../shared/balanceAnchors';
import type { WaitingLedger } from '../../shared/checkedPeriod';
import type { TransferReviewRow } from '../../shared/transferReviews';
import type { WaitingStoredRow } from '../../shared/waitingQuestion';

/**
 * What the waiting list reads beside its items (shared/checkedPeriod.ts WaitingLedger): the
 * profile's accounts, the anchors of those the rows wait at, and the stored rows the twins name or
 * that lie near rows held by 6.0.x.
 */
export async function waitingLedger(
  DB: D1Database,
  pid: number,
  items: readonly TransferReviewRow[]
): Promise<WaitingLedger> {
  const reads = waitingReads(items);
  const accounts = await db.all<WaitingLedger['accounts'][number]>(
    DB,
    'SELECT id, name, type, balance, currency FROM accounts WHERE profile_id = ?',
    pid
  );
  const anchors =
    reads.accountIds.length === 0
      ? []
      : await db.all<AnchorLike>(
          DB,
          `SELECT id, account_id, as_of_date, balance, source FROM account_anchors
            WHERE profile_id = ? AND account_id IN (SELECT value FROM json_each(?))`,
          pid,
          JSON.stringify(reads.accountIds)
        );
  const near = reads.near;
  const transactions =
    reads.twinIds.length === 0 && near === null
      ? []
      : await db.all<WaitingStoredRow>(
          DB,
          `SELECT id, date, description, amount, currency, type, account_id, transfer_account_id
             FROM transactions
            WHERE profile_id = ?
              AND (id IN (SELECT value FROM json_each(?))
                OR (? IS NOT NULL AND date BETWEEN ? AND ?
                  AND (account_id IN (SELECT value FROM json_each(?))
                    OR transfer_account_id IN (SELECT value FROM json_each(?)))))`,
          pid,
          JSON.stringify(reads.twinIds),
          near ? 1 : null,
          near?.from ?? '',
          near?.to ?? '',
          JSON.stringify(near?.accountIds ?? []),
          JSON.stringify(near?.accountIds ?? [])
        );
  return {
    accounts,
    anchors,
    transactions: transactions.map((row) => ({
      ...row,
      date: String(row.date ?? '').slice(0, 10),
      description: String(row.description ?? ''),
      currency: String(row.currency ?? ''),
      type: String(row.type ?? ''),
    })),
  };
}
