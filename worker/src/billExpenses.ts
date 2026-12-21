/**
 * The expense the app writes for a bill payment, and how it goes again, on the Worker: Mark paid
 * with "Also add it to my transactions" (`recorded`) and autopay on the due date (`autopay`,
 * billMatching.ts) write it the same way, and its undo, "Remove mine", "Replace" and the bank's
 * charge taking an autopay payment's place take it back the same way, as DELETE
 * /api/transactions/:id would. Local-first does the same in idb.ts (_writeBillExpenseInTx,
 * _removeBillExpenseInTx).
 */
import { wroteExpense } from '../../shared/billPayments';
import type { BillPayment } from '../../shared/billPayments';
import * as db from './db';
import { moveStatements, undoneMoves } from './recompute-balances';
import { ledgerRowOf, unchangedSince } from './transaction-rows';

/** A guard every statement of a batch carries: SQL that holds, and its values. */
export interface Claim {
  sql: string;
  binds: readonly unknown[];
}

/** The expense a payment wrote, as DELETE /api/transactions/:id reads a row. */
export type RecordedExpense = Parameters<typeof ledgerRowOf>[0] & { id: number };

/** What the expense is written from: the bill's name, amount, category, account and notes. */
export interface ExpenseBill {
  id: number;
  name: string;
  amount: number;
  category_id: number | null;
  account_id: number | null;
  notes: string | null;
}

/** The payment and expense recordedPaymentStatements writes. */
export interface RecordedPayment {
  bill: ExpenseBill;
  /** The bill's profile: the expense, the account it moves and the row are its. */
  owner: number;
  /** The expense's date: the day Mark paid was tapped, or the due date autopay records. */
  date: string;
  /** The due date the row is filed under. */
  occurrence: string;
  /** The day the row counts as paid on. */
  paidDate: string;
  kind: 'recorded' | 'autopay';
  /** A bill's amount is in the base currency: the expense says so. */
  baseCurrency: string;
}

/**
 * The writes for an expense the app records for a bill, as one batch's statements: the expense,
 * the account debit, and the payment row naming it. Each carries `claim`, so a batch that finds it
 * no longer holds writes none of them.
 *
 * The row goes LAST: a trigger (migration 0054) moves the bill's last_paid_date to it, so the
 * statements before it still see the bill as read. It names the expense written first:
 * last_insert_rowid() is that INSERT's, as the account UPDATE between them inserts nothing.
 */
export function recordedPaymentStatements(
  DB: D1Database,
  payment: RecordedPayment,
  claim: Claim
): D1PreparedStatement[] {
  const { bill, owner, date } = payment;
  const statements: D1PreparedStatement[] = [
    // On the bill's account while the profile still has it; on none once it was deleted, as
    // local-first writes it (idb.ts _writeBillExpenseInTx). The account UPDATE below then finds
    // nothing to move.
    DB.prepare(
      `INSERT INTO transactions (profile_id, description, amount, type, category_id, account_id, date, notes, currency, amount_local)
       SELECT ?, ?, ?, 'expense', ?,
              (SELECT a.id FROM accounts a WHERE a.id = ? AND a.profile_id = ?), ?, ?, ?, ?
        WHERE ${claim.sql}`
    ).bind(
      owner,
      bill.name,
      bill.amount,
      bill.category_id ?? null,
      bill.account_id ?? null,
      owner,
      date,
      bill.notes || '',
      payment.baseCurrency,
      bill.amount,
      ...claim.binds
    ),
  ];
  if (bill.account_id != null) {
    statements.push(
      DB.prepare(
        // To the cent: 10.3 less 0.1 less 0.2 is 10, not 10.000000000000002. Dated on or before
        // the account's latest balance anchor, the payment changes that anchor's drift instead,
        // and leaves the balance alone (recompute-balances.ts).
        `UPDATE accounts SET balance = ROUND(balance - ?, 2)
          WHERE id = ? AND profile_id = ? AND ${claim.sql}
            AND NOT EXISTS (SELECT 1 FROM account_anchors x
                             WHERE x.account_id = accounts.id AND x.as_of_date >= ?)`
      ).bind(bill.amount, bill.account_id, owner, ...claim.binds, date)
    );
  }
  statements.push(
    DB.prepare(
      `INSERT INTO bill_payments (profile_id, bill_id, occurrence, transaction_id, kind, amount, paid_date)
       SELECT ?, ?, ?, last_insert_rowid(), ?, ?, ? WHERE ${claim.sql}`
    ).bind(
      owner,
      bill.id,
      payment.occurrence,
      payment.kind,
      bill.amount,
      payment.paidDate,
      ...claim.binds
    )
  );
  return statements;
}

/**
 * The writes that give an `autopay` row with no transaction (one the bank's charge had taken the
 * place of, put back by an undo or by deleting that charge) its expense again, as autopay first
 * wrote it: the row's amount, on the account its expense was on (replaced_account_id, migration
 * 0056; the bill's for a row that kept none), whatever the bill says now. The expense, the account
 * debit, and the row naming it. Each holds only while the row is still waiting for it, so a second
 * read writes nothing.
 */
export function refilledPaymentStatements(
  DB: D1Database,
  payment: {
    bill: ExpenseBill;
    owner: number;
    date: string;
    paymentId: number;
    baseCurrency: string;
    /** The payment's own amount. */
    amount: number;
    /** The account its expense was on, or undefined for one that kept none. */
    accountId: number | null | undefined;
  }
): D1PreparedStatement[] {
  const claim: Claim = {
    sql: `EXISTS (SELECT 1 FROM bill_payments
                   WHERE id = ? AND bill_id = ? AND profile_id = ? AND kind = 'autopay'
                     AND transaction_id IS NULL)`,
    binds: [payment.paymentId, payment.bill.id, payment.owner],
  };
  const written = recordedPaymentStatements(
    DB,
    {
      bill: {
        ...payment.bill,
        amount: payment.amount,
        account_id: payment.accountId === undefined ? payment.bill.account_id : payment.accountId,
      },
      owner: payment.owner,
      date: payment.date,
      occurrence: payment.date,
      paidDate: payment.date,
      kind: 'autopay',
      baseCurrency: payment.baseCurrency,
    },
    claim
  );
  // The expense and the debit as Mark paid writes them; the row is the one put back, not a new one.
  return [
    ...written.slice(0, -1),
    DB.prepare(
      `UPDATE bill_payments SET transaction_id = last_insert_rowid(), replaced_account_id = NULL
        WHERE id = ? AND bill_id = ? AND kind = 'autopay' AND transaction_id IS NULL`
    ).bind(payment.paymentId, payment.bill.id),
  ];
}

/** The expense `payment` wrote, in the bill's profile `owner`: null for any other payment. */
export async function recordedExpenseOf(
  DB: D1Database,
  payment: Pick<BillPayment, 'kind' | 'transaction_id'>,
  owner: number
): Promise<RecordedExpense | null> {
  if (!wroteExpense(payment.kind) || payment.transaction_id == null) return null;
  return expenseById(DB, payment.transaction_id, owner);
}

/** The transaction `id` of profile `owner` as expenseRemovalStatements reads it, or null. */
export function expenseById(
  DB: D1Database,
  id: number,
  owner: number
): Promise<RecordedExpense | null> {
  return db.first<RecordedExpense>(
    DB,
    `SELECT id, account_id, transfer_account_id, category_id, type, amount, amount_local,
            profile_id, date, transfer_date
       FROM transactions WHERE id = ? AND profile_id = ?`,
    id,
    owner
  );
}

/**
 * The statements that take the expense back, as DELETE /api/transactions/:id does: each move on
 * its account guarded by the row still being as read and by `claim`, and the DELETE after them so
 * they still see it. The delete takes a payment row still naming it with it (migration 0054's
 * trigger).
 */
export function expenseRemovalStatements(
  DB: D1Database,
  tx: RecordedExpense,
  owner: number,
  claim: Claim
): D1PreparedStatement[] {
  const unchanged = unchangedSince(tx, tx.id, owner);
  const guard = {
    sql: `${unchanged.sql} AND ${claim.sql}`,
    binds: [...unchanged.binds, ...claim.binds],
  };
  return [
    ...moveStatements(DB, undoneMoves(ledgerRowOf(tx)), owner, guard),
    DB.prepare(`DELETE FROM transactions WHERE id = ? AND profile_id = ? AND ${guard.sql}`).bind(
      tx.id,
      owner,
      ...guard.binds
    ),
  ];
}

/**
 * The statement that gives the bank's charge the note and category of the expense autopay wrote,
 * each only when the charge has none, before the expense goes. It reads them from the expense as
 * it stands, so a note the person added to it since comes along. A category it takes is the bill's,
 * which the person chose (shared/filedBy.ts). Holds only while `claim` does and the expense is
 * still there.
 */
export function carryExpenseStatement(
  DB: D1Database,
  expenseId: number,
  chargeId: number,
  owner: number,
  claim: Claim
): D1PreparedStatement {
  return DB.prepare(
    `UPDATE transactions
        SET notes = CASE WHEN notes IS NULL OR trim(notes) = ''
                         THEN (SELECT e.notes FROM transactions e WHERE e.id = ? AND e.profile_id = ?)
                         ELSE notes END,
            category_id = coalesce(category_id,
                                   (SELECT e.category_id FROM transactions e
                                     WHERE e.id = ? AND e.profile_id = ?)),
            filed_by = CASE WHEN category_id IS NOT NULL THEN filed_by END,
            filed_category_id = CASE WHEN category_id IS NOT NULL THEN filed_category_id END,
            filed_at = CASE WHEN category_id IS NOT NULL THEN filed_at END
      WHERE id = ? AND profile_id = ?
        AND EXISTS (SELECT 1 FROM transactions e WHERE e.id = ? AND e.profile_id = ?)
        AND ${claim.sql}`
  ).bind(expenseId, owner, expenseId, owner, chargeId, owner, expenseId, owner, ...claim.binds);
}
