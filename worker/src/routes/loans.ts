import { Hono } from 'hono';
import type { AppEnv } from '../index';
import {
  checkExtraPaymentCreate,
  checkExtraPaymentEdit,
  checkLoanCreate,
  checkLoanEdit,
  checkRatePeriodCreate,
  checkRatePeriodEdit,
  extraPaymentTotals,
} from '../../../shared/loanSchema';
import {
  checkFeeCreate,
  checkFeeEdit,
  checkInsuranceCreate,
  checkInsuranceEdit,
} from '../../../shared/loanCostSchema';
import { requireAuth } from '../auth';
import { getProfileId, getProfileIds } from '../profile';
import { accept, HttpError } from '../http';
import * as db from '../db';
import { localToday } from '../local-date';
import { bankTermsOf, calculateLoan, loanStatus } from '../../../shared/loanSchedule';
import { checkLoanProperty, followLoanWithProperty } from '../net-worth';
import { netWorthFieldsSent } from '../../../shared/netWorth';
import { NOT_FOUND } from '../../../shared/notFound.messages';
import type { NotFoundMessages } from '../../../shared/notFound.messages';
import type { LoanInput, LoanPrepayment, LoanRatePeriod } from '../../../shared/loanSchedule';

// Port of backend/routes/loans.js + backend/repositories/loansRepo.js.
// Loans are profile-scoped. Rate periods and prepayments are keyed by loan_id
// and only reachable after the parent loan is verified to belong to the active
// profile (the Express routes do the same getById guard before every sub-op).
export const loansRoutes = new Hono<AppEnv>();

/**
 * A stored loan as shared/loanSchedule.ts reads it. interest_rate is the base rate the engine
 * charges in every month no rate period covers; nothing is prepended to the periods. The bank's
 * terms (migration 0066) go with it, empty for a loan that has none.
 */
function engineInput(
  loan: Record<string, any>,
  ratePeriods: LoanRatePeriod[],
  prepayments: LoanPrepayment[]
): LoanInput {
  return {
    principal: loan.principal,
    interest_rate: loan.interest_rate,
    start_date: loan.start_date,
    term_months: loan.term_months,
    rate_periods: ratePeriods,
    prepayments,
    ...bankTermsOf(loan),
  };
}

/** Rows grouped by their loan_id. */
function byLoan<T extends { loan_id: number }>(rows: T[]): Map<number, T[]> {
  const groups = new Map<number, T[]>();
  for (const row of rows) {
    const group = groups.get(row.loan_id);
    if (group) group.push(row);
    else groups.set(row.loan_id, [row]);
  }
  return groups;
}

/** The loans of these profiles, newest first, with their rate periods and extra payments. */
async function readLoans(DB: D1Database, pids: readonly number[]) {
  const inClause = db.inList(pids);
  const [rows, ratePeriods, prepayments] = await Promise.all([
    db.all<Record<string, any>>(
      DB,
      `SELECT l.*
        FROM loans l
        WHERE l.profile_id ${inClause.sql}
        ORDER BY l.created_at DESC, l.id DESC`,
      inClause.param
    ),
    db.all<LoanRatePeriod & { loan_id: number }>(
      DB,
      `SELECT loan_id, rate, start_month, end_month FROM loan_rate_periods
        WHERE loan_id IN (SELECT id FROM loans WHERE profile_id ${inClause.sql})
        ORDER BY start_month, id`,
      inClause.param
    ),
    db.all<LoanPrepayment & { loan_id: number }>(
      DB,
      `SELECT loan_id, month, amount, note, paid_on FROM loan_prepayments
        WHERE loan_id IN (SELECT id FROM loans WHERE profile_id ${inClause.sql})
        ORDER BY month, id`,
      inClause.param
    ),
  ]);
  return { rows, ratePeriods, prepayments };
}

/** Each loan as the shared engine reads it, for a route that works from its schedule. */
export async function loansWithTerms(DB: D1Database, pids: readonly number[]) {
  const { rows, ratePeriods, prepayments } = await readLoans(DB, pids);
  const periodsOf = byLoan(ratePeriods);
  const extrasOf = byLoan(prepayments);
  return rows.map((loan) => ({
    id: Number(loan.id),
    name: String(loan.name ?? ''),
    profile_id: Number(loan.profile_id),
    terms: engineInput(loan, periodsOf.get(loan.id) ?? [], extrasOf.get(loan.id) ?? []),
  }));
}

// List loans with prepayment rollups, plus where each loan stands today: remaining_balance (after
// every payment due by today, extra payments and rate periods included), monthly_payment (the next
// one due; 0 once paid off) and payoff_date. They come from the shared engine, as in the
// local-first list, so the Loans page and API clients read the same figures. Rate periods and extra
// payments are fetched in one query each for all the loans, ordered as the calculate route orders
// them. Additions only: every column the list had is kept. total_prepaid is the extra payments'
// total to the cent, 0 for a loan without any (shared/loanSchema.ts), as local-first answers it;
// a SUM in SQL answered null there. "Today" is the person's date (local-date.ts), as it is in the
// local-first list.
// With several profiles selected (X-Profile-Ids), each one's loans, newest first, as local-first
// answers: it read the active profile's alone. A profile shared Totals only lists none.
loansRoutes.get('/api/loans', requireAuth, async (c) => {
  const pids = await getProfileIds(c);
  const { rows, ratePeriods, prepayments } = await readLoans(c.env.DB, pids);
  const periodsOf = byLoan(ratePeriods);
  const extrasOf = byLoan(prepayments);
  const today = localToday(c);
  return c.json(
    rows.map((loan) => ({
      ...loan,
      ...extraPaymentTotals(extrasOf.get(loan.id)),
      ...loanStatus(
        engineInput(loan, periodsOf.get(loan.id) ?? [], extrasOf.get(loan.id) ?? []),
        today
      ),
    }))
  );
});

// A loan, its rate periods and its extra payments are checked by shared/loanSchema.ts, as the
// local-first handlers and the Loans forms check them. A refused body answers 400 with what is
// wrong at each field, and nothing is written.
loansRoutes.post('/api/loans', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const { rate_periods: ratePeriods, ...loan } = accept(checkLoanCreate(await c.req.json()));
  // The property it paid for is one of this profile's (migration 0075).
  await checkLoanProperty(c.env.DB, pid, loan.property_account_id);
  const res = await db.insert(c.env.DB, 'loans', { ...loan, profile_id: pid });
  const loanId = res.meta.last_row_id;
  // A home and its loan count together: the property's switch takes the loan's answer.
  await followLoanWithProperty(c.env.DB, pid, loan, loan);

  // Only the periods sent. The loan's own interest_rate is the engine's base rate for every month
  // no period covers (shared/loanSchedule.ts); a period copying it from month 1 used to be added
  // here, and since the Loans form sends a loan's periods back on every edit, that copy then
  // outranked any new interest rate the form saved.
  for (const rp of ratePeriods) {
    await db.insert(c.env.DB, 'loan_rate_periods', { loan_id: loanId, ...rp });
  }

  return c.json({ id: loanId, ...loan, profile_id: pid });
});

loansRoutes.get('/api/loans/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const loan = await db.first<Record<string, any>>(
    c.env.DB,
    'SELECT * FROM loans WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!loan) throw new HttpError(404, NOT_FOUND.loan);
  loan.rate_periods = await db.all(
    c.env.DB,
    'SELECT * FROM loan_rate_periods WHERE loan_id = ? ORDER BY start_month',
    id
  );
  loan.prepayments = await db.all(
    c.env.DB,
    'SELECT * FROM loan_prepayments WHERE loan_id = ? ORDER BY month',
    id
  );
  // Its insurance policies and fees (migration 0067): policies as added, fees by their day.
  loan.insurances = await db.all(
    c.env.DB,
    'SELECT * FROM loan_insurances WHERE loan_id = ? ORDER BY id',
    id
  );
  loan.fees = await db.all(
    c.env.DB,
    'SELECT * FROM loan_fees WHERE loan_id = ? ORDER BY date, id',
    id
  );
  return c.json(loan);
});

// An edit checks and writes only what it changes (decision 2), so a loan an older version stored
// under other rules can still be renamed: the Loans form sends every field on every save. Rate
// periods sent replace the stored ones when they differ from them; sent back unchanged, they are
// left as they are, ids and all.
loansRoutes.put('/api/loans/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const existing = await db.first<Record<string, any>>(
    c.env.DB,
    'SELECT * FROM loans WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!existing) throw new HttpError(404, NOT_FOUND.loan);
  existing.rate_periods = await db.all(
    c.env.DB,
    'SELECT * FROM loan_rate_periods WHERE loan_id = ? ORDER BY start_month, id',
    id
  );
  const body = await c.req.json();
  const { rate_periods: ratePeriods, ...edit } = accept(checkLoanEdit(body, existing));
  if (edit.property_account_id !== undefined) {
    await checkLoanProperty(c.env.DB, pid, edit.property_account_id);
  }
  if (Object.keys(edit).length > 0) {
    await db.update(c.env.DB, 'loans', edit, 'id = ? AND profile_id = ?', id, pid);
  }
  // The property follows the answer the body sends, also one the loan already holds.
  await followLoanWithProperty(
    c.env.DB,
    pid,
    { ...netWorthFieldsSent(body), ...edit },
    { ...existing, ...edit }
  );

  if (ratePeriods !== undefined) {
    await db.del(c.env.DB, 'loan_rate_periods', 'loan_id = ?', id);
    for (const rp of ratePeriods) {
      await db.insert(c.env.DB, 'loan_rate_periods', { loan_id: id, ...rp });
    }
  }

  return c.json({ ok: true });
});

// The loan's rate periods and extra payments go with it, in one batch. They have no foreign key to
// cascade, and every later sweep (a profile's deletion, the account's, a restore) finds them through
// the loan, so once the loan alone was gone they stayed in D1 for good.
loansRoutes.delete('/api/loans/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const owned = 'loan_id IN (SELECT id FROM loans WHERE id = ? AND profile_id = ?)';
  const results = await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM loan_rate_periods WHERE ${owned}`).bind(id, pid),
    c.env.DB.prepare(`DELETE FROM loan_prepayments WHERE ${owned}`).bind(id, pid),
    c.env.DB.prepare(`DELETE FROM loan_insurances WHERE ${owned}`).bind(id, pid),
    c.env.DB.prepare(`DELETE FROM loan_fees WHERE ${owned}`).bind(id, pid),
    c.env.DB.prepare('DELETE FROM loans WHERE id = ? AND profile_id = ?').bind(id, pid),
  ]);
  if (!results[4]?.meta.changes) throw new HttpError(404, NOT_FOUND.loan);
  return c.json({ ok: true });
});

// ── Rate periods CRUD ─────────────────────────────────────────────────────────
/** The loan's term, for checking a rate period or an extra payment against it, or a 404. */
async function termOf(c: { env: AppEnv['Bindings'] }, id: string, pid: number) {
  return (await datesOf(c, id, pid)).term_months;
}

/**
 * The loan's term and first payment date: an extra payment's day is checked against them and
 * counted from the first payment (shared/loanSchema.ts). A 404 for a loan of another profile.
 */
async function datesOf(c: { env: AppEnv['Bindings'] }, id: string, pid: number) {
  const loan = await db.first<{ term_months: number | null; start_date: string | null }>(
    c.env.DB,
    'SELECT term_months, start_date FROM loans WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!loan) throw new HttpError(404, NOT_FOUND.loan);
  return loan;
}

loansRoutes.post('/api/loans/:id/rates', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const term = await termOf(c, id, pid);
  const period = accept(checkRatePeriodCreate(await c.req.json(), term));
  const res = await db.insert(c.env.DB, 'loan_rate_periods', { loan_id: id, ...period });
  return c.json({ id: res.meta.last_row_id });
});

loansRoutes.put('/api/loans/:id/rates/:rateId', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const term = await termOf(c, id, pid);
  const stored = await db.first(
    c.env.DB,
    'SELECT * FROM loan_rate_periods WHERE id = ? AND loan_id = ?',
    c.req.param('rateId'),
    id
  );
  if (!stored) throw new HttpError(404, NOT_FOUND.ratePeriod);
  const edit = accept(checkRatePeriodEdit(await c.req.json(), stored, term));
  if (Object.keys(edit).length > 0) {
    await db.update(
      c.env.DB,
      'loan_rate_periods',
      edit,
      'id = ? AND loan_id = ?',
      c.req.param('rateId'),
      id
    );
  }
  return c.json({ ok: true });
});

loansRoutes.delete('/api/loans/:id/rates/:rateId', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const loan = await db.first(
    c.env.DB,
    'SELECT id FROM loans WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!loan) throw new HttpError(404, NOT_FOUND.loan);
  const res = await db.del(
    c.env.DB,
    'loan_rate_periods',
    'id = ? AND loan_id = ?',
    c.req.param('rateId'),
    id
  );
  if (!res.meta.changes) throw new HttpError(404, NOT_FOUND.ratePeriod);
  return c.json({ ok: true });
});

// ── Prepayments CRUD ──────────────────────────────────────────────────────────
// An extra payment goes with one of the loan's payments, within its term, and is an amount above
// zero with an optional note. A change is checked for what it changes, so one that goes with a
// payment a since-shortened term has passed keeps its month while its amount changes. One with a
// day (paid_on) goes with the last payment due on or before it, counted from the first payment.
loansRoutes.post('/api/loans/:id/prepayments', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const loan = await datesOf(c, id, pid);
  const extra = accept(
    checkExtraPaymentCreate(await c.req.json(), loan.term_months, loan.start_date)
  );
  const res = await db.insert(c.env.DB, 'loan_prepayments', { loan_id: id, ...extra });
  return c.json({ id: res.meta.last_row_id });
});

loansRoutes.put('/api/loans/:id/prepayments/:prepayId', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const loan = await datesOf(c, id, pid);
  const stored = await db.first(
    c.env.DB,
    'SELECT * FROM loan_prepayments WHERE id = ? AND loan_id = ?',
    c.req.param('prepayId'),
    id
  );
  if (!stored) throw new HttpError(404, NOT_FOUND.extraPayment);
  const edit = accept(
    checkExtraPaymentEdit(await c.req.json(), stored, loan.term_months, loan.start_date)
  );
  if (Object.keys(edit).length > 0) {
    await db.update(
      c.env.DB,
      'loan_prepayments',
      edit,
      'id = ? AND loan_id = ?',
      c.req.param('prepayId'),
      id
    );
  }
  return c.json({ ok: true });
});

loansRoutes.delete('/api/loans/:id/prepayments/:prepayId', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const loan = await db.first(
    c.env.DB,
    'SELECT id FROM loans WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!loan) throw new HttpError(404, NOT_FOUND.loan);
  const res = await db.del(
    c.env.DB,
    'loan_prepayments',
    'id = ? AND loan_id = ?',
    c.req.param('prepayId'),
    id
  );
  if (!res.meta.changes) throw new HttpError(404, NOT_FOUND.extraPayment);
  return c.json({ ok: true });
});

// ── Insurance and fees (migration 0067) ───────────────────────────────────────
// A loan's insurance policies and one-off fees, checked by shared/loanCostSchema.ts as the
// local-first handlers check them, and reached only through a loan of the active profile.
async function ownLoan(c: { env: AppEnv['Bindings'] }, id: string, pid: number) {
  const loan = await db.first(
    c.env.DB,
    'SELECT id FROM loans WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!loan) throw new HttpError(404, NOT_FOUND.loan);
}

type Check<T> = { ok: true; value: T } | { ok: false; fields: Record<string, string> };
type Row = Record<string, unknown>;

/** The routes that add, change and remove one kind of a loan's rows, kept in `table`. */
function childRoutes(
  path: string,
  table: 'loan_insurances' | 'loan_fees',
  what: keyof NotFoundMessages,
  checkCreate: (body: unknown) => Check<Row>,
  checkEdit: (body: unknown, stored: object) => Check<Row>
) {
  loansRoutes.post(`/api/loans/:id/${path}`, requireAuth, async (c) => {
    const pid = await getProfileId(c);
    const id = c.req.param('id');
    await ownLoan(c, id, pid);
    const row = accept(checkCreate(await c.req.json()));
    const res = await db.insert(c.env.DB, table, { loan_id: id, ...row });
    return c.json({ id: res.meta.last_row_id });
  });

  loansRoutes.put(`/api/loans/:id/${path}/:rowId`, requireAuth, async (c) => {
    const pid = await getProfileId(c);
    const id = c.req.param('id');
    await ownLoan(c, id, pid);
    const rowId = c.req.param('rowId');
    const stored = await db.first(
      c.env.DB,
      `SELECT * FROM ${table} WHERE id = ? AND loan_id = ?`,
      rowId,
      id
    );
    if (!stored) throw new HttpError(404, NOT_FOUND[what]);
    const edit = accept(checkEdit(await c.req.json(), stored));
    if (Object.keys(edit).length > 0) {
      await db.update(c.env.DB, table, edit, 'id = ? AND loan_id = ?', rowId, id);
    }
    return c.json({ ok: true });
  });

  loansRoutes.delete(`/api/loans/:id/${path}/:rowId`, requireAuth, async (c) => {
    const pid = await getProfileId(c);
    const id = c.req.param('id');
    await ownLoan(c, id, pid);
    const res = await db.del(c.env.DB, table, 'id = ? AND loan_id = ?', c.req.param('rowId'), id);
    if (!res.meta.changes) throw new HttpError(404, NOT_FOUND[what]);
    return c.json({ ok: true });
  });
}

childRoutes(
  'insurances',
  'loan_insurances',
  'insurancePolicy',
  (body) => checkInsuranceCreate(body) as Check<Row>,
  (body, stored) => checkInsuranceEdit(body, stored) as Check<Row>
);
childRoutes(
  'fees',
  'loan_fees',
  'fee',
  (body) => checkFeeCreate(body) as Check<Row>,
  (body, stored) => checkFeeEdit(body, stored) as Check<Row>
);

// ── Amortization ──────────────────────────────────────────────────────────────
// The schedule itself is shared/loanSchedule.ts, which the local-first handler calls too, so both
// runtimes answer this route identically. The loan's own interest_rate is part of the engine's
// input and covers the months no rate period does; nothing is prepended here. `id` breaks ties so
// periods starting in the same month, and notes of same-month extra payments, keep the order they
// were added in, as they do in local-first mode.
loansRoutes.post('/api/loans/:id/calculate', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const loan = await db.first<Record<string, any>>(
    c.env.DB,
    'SELECT * FROM loans WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!loan) throw new HttpError(404, NOT_FOUND.loan);

  const [ratePeriods, prepayments] = await Promise.all([
    db.all<LoanRatePeriod>(
      c.env.DB,
      'SELECT rate, start_month, end_month FROM loan_rate_periods WHERE loan_id = ? ORDER BY start_month, id',
      id
    ),
    db.all<LoanPrepayment>(
      c.env.DB,
      'SELECT month, amount, note, paid_on FROM loan_prepayments WHERE loan_id = ? ORDER BY month, id',
      id
    ),
  ]);

  return c.json(calculateLoan(engineInput(loan, ratePeriods, prepayments)));
});
