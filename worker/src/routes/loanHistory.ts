import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId } from '../profile';
import { accept, coded, HttpError } from '../http';
import * as db from '../db';
import { localToday } from '../local-date';
import { bankTermsOf } from '../../../shared/loanSchedule';
import { bankDayOf } from '../../../shared/loanPayments';
import { isCatchAll } from '../../../shared/guidance/kinds';
import {
  checkLinkRun,
  checkNotThisLoan,
  checkTakeBack,
  LOAN_HISTORY_MESSAGES,
  proposeLoanHistory,
  LOAN_GONE,
} from '../../../shared/loanHistory';
import { NOT_FOUND } from '../../../shared/notFound.messages';
import type { HistoryLoan } from '../../../shared/loanHistory';
import type {
  HistoryBillPayment,
  HistoryCharge,
  LoanPaymentRecord,
} from '../../../shared/loanHistory/types';
import type { InsurancePolicy, LoanCostFee } from '../../../shared/loanCosts';
import type { LoanPrepayment, LoanRatePeriod } from '../../../shared/loanSchedule';

// A loan's payment history (migration 0070, shared/loanHistory): the matcher's proposal, linking
// a run of it, taking a run back, and "Not this loan". The loan is the active profile's, or the
// profile a household view names for the row (X-Profile-Id), as GET /api/loans/:id reads it; the
// rows go to the loan's own profile. local-first answers the same from
// frontend/src/core/storage/handlers/loanHistory.ts.
export const loanHistoryRoutes = new Hono<AppEnv>();

type Bindings = AppEnv['Bindings'];

/** The loan `id` in profile `pid`, or a 404. */
async function loanOr404(env: Bindings, id: string, pid: number) {
  const loan = await db.first<Record<string, any>>(
    env.DB,
    'SELECT * FROM loans WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!loan) throw coded(404, LOAN_GONE, NOT_FOUND.loan);
  return loan;
}

/**
 * The transactions the matcher reads for a loan of profile `pid`: every expense, transfer and
 * income of the profile that pays no other bill and no other loan, the loan's own bill's and its
 * own linked ones included (they teach it the payee). On the profile's index.
 */
const CHARGES_SQL = `SELECT t.id, t.date, t.type, t.description, t.beneficiary, t.payor, t.amount,
       t.amount_local, t.currency, t.account_id, t.category_id
  FROM transactions t
 WHERE t.profile_id = ?1 AND t.type IN ('expense', 'transfer', 'income')
   AND NOT EXISTS (SELECT 1 FROM bill_payments p
                    WHERE p.transaction_id = t.id AND p.bill_id IS NOT ?2)
   AND NOT EXISTS (SELECT 1 FROM loan_payments lp
                    WHERE lp.transaction_id = t.id AND lp.loan_id <> ?3)`;

/** What the matcher reads for loan `loan` (a loans row), in one batch of reads. */
export async function proposalInputOf(env: Bindings, loan: Record<string, any>, today: string) {
  const bill = await db.first<{
    id: number;
    payee_pattern: string | null;
    day_of_month: number | null;
    due_date: string | null;
  }>(
    env.DB,
    `SELECT id, payee_pattern, day_of_month, due_date FROM bills
      WHERE loan_id = ? AND profile_id = ? ORDER BY is_active DESC, id LIMIT 1`,
    loan.id,
    loan.profile_id
  );
  const [
    rates,
    extras,
    insurances,
    fees,
    payments,
    billPayments,
    decisions,
    charges,
    first,
    categories,
  ] = await Promise.all([
    db.all<LoanRatePeriod>(
      env.DB,
      'SELECT rate, start_month, end_month FROM loan_rate_periods WHERE loan_id = ? ORDER BY start_month, id',
      loan.id
    ),
    db.all<LoanPrepayment>(
      env.DB,
      'SELECT month, amount, note, paid_on FROM loan_prepayments WHERE loan_id = ? ORDER BY month, id',
      loan.id
    ),
    db.all<InsurancePolicy>(
      env.DB,
      'SELECT id, name, yearly_amount, renewal_date, until_loan_end FROM loan_insurances WHERE loan_id = ?',
      loan.id
    ),
    db.all<LoanCostFee>(
      env.DB,
      'SELECT id, date, amount, note FROM loan_fees WHERE loan_id = ?',
      loan.id
    ),
    db.all<LoanPaymentRecord>(
      env.DB,
      `SELECT id, transaction_id, due_date, role, amount, run_id, created_at FROM loan_payments
          WHERE loan_id = ? ORDER BY due_date, id`,
      loan.id
    ),
    bill
      ? db.all<HistoryBillPayment>(
          env.DB,
          'SELECT id, occurrence, paid_date, transaction_id, amount FROM bill_payments WHERE bill_id = ?',
          bill.id
        )
      : Promise.resolve([] as HistoryBillPayment[]),
    db.all<{ transaction_id: number }>(
      env.DB,
      'SELECT transaction_id FROM loan_match_decisions WHERE loan_id = ?',
      loan.id
    ),
    db.all<HistoryCharge>(env.DB, CHARGES_SQL, loan.profile_id, bill?.id ?? null, loan.id),
    db.first<{ first: string | null }>(
      env.DB,
      'SELECT min(date) AS first FROM transactions WHERE profile_id = ?',
      loan.profile_id
    ),
    db.all<{ id: number; name: string }>(
      env.DB,
      'SELECT id, name FROM categories WHERE profile_id = ?',
      loan.profile_id
    ),
  ]);
  const historyLoan: HistoryLoan = {
    id: loan.id,
    principal: loan.principal,
    interest_rate: loan.interest_rate,
    start_date: loan.start_date,
    term_months: loan.term_months,
    rate_periods: rates,
    prepayments: extras,
    insurances,
    fees,
    ...bankTermsOf(loan),
  };
  return {
    loan: historyLoan,
    today,
    charges,
    loanPayments: payments,
    billPayments,
    decisions: decisions.map((row) => row.transaction_id),
    payeePattern: bill?.payee_pattern ?? null,
    billDay: bill ? bankDayOf(bill) : null,
    historyFrom: first?.first ?? null,
    catchAllCategories: categories.filter((row) => isCatchAll(row.name)).map((row) => row.id),
  };
}

// The proposal: which transactions paid the loan, as found (tier A) and as questions (B, C, D).
// Reads only: a person who never opens the review sees no change.
loanHistoryRoutes.get('/api/loans/:id/history', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const loan = await loanOr404(c.env, c.req.param('id'), pid);
  return c.json(proposeLoanHistory(await proposalInputOf(c.env, loan, localToday(c))));
});

/** Which refusal a write's database error is, or null for any other error. */
function refusalOf(err: unknown): string | null {
  const message = err instanceof Error ? `${err.message} ${String(err.cause ?? '')}` : String(err);
  if (/pays a bill/.test(message)) return LOAN_HISTORY_MESSAGES.chargeTakenByBill;
  if (/UNIQUE constraint failed: loan_payments\.loan_id/i.test(message)) {
    return LOAN_HISTORY_MESSAGES.outsideAlready;
  }
  if (/pays another loan|UNIQUE constraint failed: loan_payments/i.test(message)) {
    return LOAN_HISTORY_MESSAGES.chargeTakenByLoan;
  }
  return null;
}

// Link a run: the rows the person confirmed, all or none, under one run id. Writes link rows only:
// no transaction, bill or bill payment changes, and a "Not this loan" the person's own pick takes
// back. Each transaction must be the loan's profile's, pay no bill and no other loan, and not be
// one the person said is not this loan's unless they picked it themselves (found_by 'person').
loanHistoryRoutes.post('/api/loans/:id/payments', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const loan = await loanOr404(c.env, c.req.param('id'), pid);
  const { links } = accept(checkLinkRun(await c.req.json().catch(() => null)));
  const ids = [
    ...new Set(links.map((l) => l.transaction_id).filter((id): id is number => id !== null)),
  ];
  const list = db.inList(ids);
  const DB = c.env.DB;
  const [owned, billed, held, refused, outside] = await db.batch(DB, [
    DB.prepare(`SELECT id FROM transactions WHERE profile_id = ? AND id ${list.sql}`).bind(
      loan.profile_id,
      list.param
    ),
    DB.prepare(
      `SELECT transaction_id FROM bill_payments WHERE transaction_id ${list.sql} LIMIT 1`
    ).bind(list.param),
    DB.prepare(
      `SELECT loan_id, transaction_id, due_date, role FROM loan_payments WHERE transaction_id ${list.sql}`
    ).bind(list.param),
    DB.prepare(
      `SELECT transaction_id FROM loan_match_decisions WHERE loan_id = ? AND transaction_id ${list.sql}`
    ).bind(loan.id, list.param),
    DB.prepare(
      `SELECT due_date, role FROM loan_payments WHERE loan_id = ? AND transaction_id IS NULL`
    ).bind(loan.id),
  ]);
  const ownedIds = new Set(((owned?.results ?? []) as { id: number }[]).map((row) => row.id));
  if (ids.some((id) => !ownedIds.has(id)))
    throw new HttpError(404, LOAN_HISTORY_MESSAGES.chargeMissing);
  if ((billed?.results ?? []).length > 0)
    throw new HttpError(409, LOAN_HISTORY_MESSAGES.chargeTakenByBill);
  const heldRows = (held?.results ?? []) as {
    loan_id: number;
    transaction_id: number;
    due_date: string;
    role: string;
  }[];
  const heldKey = new Set(
    heldRows.map((row) => `${row.transaction_id}|${row.due_date}|${row.role}`)
  );
  if (
    heldRows.some((row) => row.loan_id !== loan.id) ||
    links.some((l) => heldKey.has(`${l.transaction_id}|${l.due_date}|${l.role}`))
  ) {
    throw new HttpError(409, LOAN_HISTORY_MESSAGES.chargeTakenByLoan);
  }
  // A charge the person said is not this loan's comes back only by the person's own pick: their
  // last word counts, and the link clears the "Not this loan".
  const refusedIds = new Set(
    ((refused?.results ?? []) as { transaction_id: number }[]).map((row) => row.transaction_id)
  );
  if (
    links.some(
      (l) =>
        l.transaction_id !== null && refusedIds.has(l.transaction_id) && l.found_by !== 'person'
    )
  ) {
    throw new HttpError(409, LOAN_HISTORY_MESSAGES.notThisLoan);
  }
  const outsideKey = new Set(
    ((outside?.results ?? []) as { due_date: string; role: string }[]).map(
      (row) => `${row.due_date}|${row.role}`
    )
  );
  if (links.some((l) => l.transaction_id === null && outsideKey.has(`${l.due_date}|${l.role}`))) {
    throw new HttpError(409, LOAN_HISTORY_MESSAGES.outsideAlready);
  }

  const runId = crypto.randomUUID();
  const rows = JSON.stringify(
    links.map((l) => ({
      t: l.transaction_id,
      d: l.due_date,
      r: l.role,
      a: l.amount,
      f: l.found_by,
    }))
  );
  let written = 0;
  try {
    // One statement, so the run is in whole or not at all; the triggers of migration 0070 refuse
    // a transaction another device linked to a bill or another loan meanwhile.
    const [, result] = await db.batch(DB, [
      DB.prepare(
        `DELETE FROM loan_match_decisions WHERE loan_id = ? AND transaction_id IN
           (SELECT json_extract(value, '$.t') FROM json_each(?) WHERE json_extract(value, '$.f') = 'person')`
      ).bind(loan.id, rows),
      DB.prepare(
        `INSERT INTO loan_payments
           (profile_id, loan_id, transaction_id, due_date, role, amount, found_by, run_id)
         SELECT ?1, ?2, json_extract(value, '$.t'), json_extract(value, '$.d'),
                json_extract(value, '$.r'), json_extract(value, '$.a'), json_extract(value, '$.f'), ?3
           FROM json_each(?4)`
      ).bind(loan.profile_id, loan.id, runId, rows),
    ]);
    written = result?.meta.changes ?? 0;
  } catch (err) {
    const refusal = refusalOf(err);
    if (refusal) throw new HttpError(409, refusal);
    throw err;
  }
  return c.json({ run_id: runId, linked: written }, 201);
});

// Take a run back: its rows go, and nothing else changes.
loanHistoryRoutes.delete('/api/loans/:id/payments/runs/:runId', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const loan = await loanOr404(c.env, c.req.param('id'), pid);
  const result = await db.run(
    c.env.DB,
    'DELETE FROM loan_payments WHERE loan_id = ? AND profile_id = ? AND run_id = ?',
    loan.id,
    loan.profile_id,
    c.req.param('runId')
  );
  const removed = result.meta.changes ?? 0;
  if (removed === 0) throw new HttpError(404, LOAN_HISTORY_MESSAGES.runMissing);
  return c.json({ ok: true, removed });
});

// Take linked payments back by their ids, all or none: the review's sheet of one month takes back
// that month's links, both parts, and both months of one payment for two. One statement, so an id
// another device took back meanwhile leaves every row as it was.
loanHistoryRoutes.delete('/api/loans/:id/payments', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const loan = await loanOr404(c.env, c.req.param('id'), pid);
  const { payment_ids: ids } = accept(checkTakeBack(await c.req.json().catch(() => null)));
  const list = db.inList(ids);
  const result = await db.run(
    c.env.DB,
    `DELETE FROM loan_payments
      WHERE loan_id = ?1 AND profile_id = ?2 AND id IN (SELECT value FROM json_each(?3))
        AND (SELECT count(*) FROM loan_payments
              WHERE loan_id = ?1 AND profile_id = ?2
                AND id IN (SELECT value FROM json_each(?3))) = ?4`,
    loan.id,
    loan.profile_id,
    list.param,
    ids.length
  );
  const removed = result.meta.changes ?? 0;
  if (removed === 0) throw new HttpError(404, LOAN_HISTORY_MESSAGES.runMissing);
  return c.json({ ok: true, removed });
});

// "Not this loan": the transactions are remembered as not this loan's, and any link of theirs to
// it goes. A transaction of another profile is refused.
loanHistoryRoutes.post('/api/loans/:id/not-this-loan', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const loan = await loanOr404(c.env, c.req.param('id'), pid);
  const { transaction_ids: ids } = accept(checkNotThisLoan(await c.req.json().catch(() => null)));
  const list = db.inList(ids);
  const owned = await db.all<{ id: number }>(
    c.env.DB,
    `SELECT id FROM transactions WHERE profile_id = ? AND id ${list.sql}`,
    loan.profile_id,
    list.param
  );
  if (owned.length !== ids.length) throw new HttpError(404, LOAN_HISTORY_MESSAGES.chargeMissing);
  const DB = c.env.DB;
  const [unlinked] = await db.batch(DB, [
    DB.prepare(`DELETE FROM loan_payments WHERE loan_id = ? AND transaction_id ${list.sql}`).bind(
      loan.id,
      list.param
    ),
    DB.prepare(
      `INSERT OR IGNORE INTO loan_match_decisions (profile_id, loan_id, transaction_id)
       SELECT ?, ?, value FROM json_each(?)`
    ).bind(loan.profile_id, loan.id, list.param),
  ]);
  return c.json({ ok: true, unlinked: unlinked?.meta.changes ?? 0 });
});

// Take a "Not this loan" back: the transactions can be offered for the loan again.
loanHistoryRoutes.delete('/api/loans/:id/not-this-loan', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const loan = await loanOr404(c.env, c.req.param('id'), pid);
  const { transaction_ids: ids } = accept(checkNotThisLoan(await c.req.json().catch(() => null)));
  const list = db.inList(ids);
  const result = await db.run(
    c.env.DB,
    `DELETE FROM loan_match_decisions WHERE loan_id = ? AND profile_id = ? AND transaction_id ${list.sql}`,
    loan.id,
    loan.profile_id,
    list.param
  );
  return c.json({ ok: true, removed: result.meta.changes ?? 0 });
});
