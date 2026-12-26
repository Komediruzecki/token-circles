import { Hono } from 'hono';
import {
  BUDGET_MESSAGES,
  checkAllocation,
  checkBudgetCreate,
  checkBudgetEdit,
  checkBudgetMonth,
  checkRollover,
} from '../../../shared/budgetSchema';
import { budgetRollover } from '../../../shared/budgetRollover';
import { addCalendarMonths, shiftMonth } from '../../../shared/calendarMonths';
import { toCents } from '../../../shared/money';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { canAccessProfile, getProfileId, getProfileIds } from '../profile';
import { accept, HttpError, refuse } from '../http';
import * as db from '../db';
import { inAlertOrder } from '../../../shared/householdOrder';
import { localMonth, localNow } from '../local-date';
import { formatDate } from '../../../shared/dateFormat';
import { ENTRY_ANSWERS } from '../../../shared/entryAnswers.messages';
import { NOT_FOUND } from '../../../shared/notFound.messages';

// Port of backend/routes/budgets.js + backend/repositories/budgetsRepo.js.
// Both the CRUD routes and the analytical/zero-based/forecast endpoints are
// ported. The analytical endpoints join budgets to transactions by category and
// month-window and recompute the same aggregates the Express handlers produced.
//
// Route ordering note: Hono's default SmartRouter resolves by registration order,
// so a request to /api/budgets/summary would match /api/budgets/:id if :id were
// registered first. All static-segment routes are therefore registered BEFORE the
// /:id routes (mirroring how routes/transactions.ts orders /summary before /:id).
export const budgetsRoutes = new Hono<AppEnv>();

// budgetsRepo.listByProfiles — aggregating read across owned profiles.
budgetsRoutes.get('/api/budgets', requireAuth, async (c) => {
  const pids = await getProfileIds(c);
  const inClause = db.inList(pids);
  const rows = await db.all(
    c.env.DB,
    `SELECT b.*, c.name as category_name, c.color as category_color, c.icon as category_icon
     FROM budgets b
     JOIN categories c ON b.category_id = c.id AND c.profile_id = b.profile_id
     WHERE b.profile_id ${inClause.sql}
     ORDER BY b.id DESC`,
    inClause.param
  );
  return c.json(rows);
});

// The rules and their words are shared/budgetSchema.ts, which local-first and the budget dialogs
// run too. A refused body answers 400 { error, fields }. A category of another profile is a 400 at
// `category_id`; it was a 403 with no field.
budgetsRoutes.post('/api/budgets', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const b = await c.req.json();
  const budget = accept(checkBudgetCreate(b, { monthStart: `${localMonth(c)}-01` }));
  if (!(await db.categoryBelongsToProfile(c.env.DB, budget.category_id, pid))) {
    throw refuse({ category_id: BUDGET_MESSAGES.category });
  }
  const res = await db.insert(c.env.DB, 'budgets', {
    ...budget,
    rollover_enabled: budget.rollover_enabled ? 1 : 0,
    profile_id: pid,
  });
  return c.json({ id: res.meta.last_row_id, ...budget, profile_id: pid });
});

// ── Analytical / zero-based / forecast endpoints ──────────────────────────────
// Registered before /api/budgets/:id so their static segments aren't shadowed.

interface BudgetRow {
  id: number;
  category_id: number;
  amount: number;
  period: string;
  start_date: string;
  end_date: string | null;
  rollover_enabled: number;
  rollover_amount: number;
  rollover_used: number;
  category_name?: string | null;
  category_color?: string | null;
  category_icon?: string | null;
  [key: string]: unknown;
}

// GET /api/budgets/summary — base budget vs spend plus auto-rollover from prior month.
budgetsRoutes.get('/api/budgets/summary', requireAuth, async (c) => {
  // Multi-profile (household) selection, matching GET /api/budgets so the summary
  // covers the same profiles as the list.
  const pids = await getProfileIds(c);
  const inClause = db.inList(pids);
  const year = c.req.query('year');
  const month = c.req.query('month');
  const now = localNow(c);
  const y = year ? Number(year) : now.getFullYear();
  const m = month ? Number(month) : now.getMonth() + 1;
  const startDate = `${y}-${String(m).padStart(2, '0')}-01`;
  const nextM = m === 12 ? 1 : m + 1;
  const nextY = m === 12 ? y + 1 : y;
  const endDate = `${nextY}-${String(nextM).padStart(2, '0')}-01`;

  // D13: budgetsAllocate writes one row per month with no end_date, so the old
  // `end_date IS NULL OR end_date >= ?` filter stacked every prior month's row for
  // a category. Restrict to budgets whose start_date falls in the queried month
  // (mirrors zero-based) — exactly one row per category per month. A month that holds two
  // anyway lists the one saved last after the other, which is the one the page keeps
  // (shared/budgetSavedOrder.ts); without an ORDER BY it kept whichever D1 listed last.
  const budgets = await db.all<BudgetRow>(
    c.env.DB,
    `SELECT b.*, c.name as category_name, c.color as category_color, c.icon as category_icon
     FROM budgets b
     JOIN categories c ON b.category_id = c.id AND c.profile_id = b.profile_id
     WHERE b.profile_id ${inClause.sql} AND b.start_date >= ? AND b.start_date < ?
     ORDER BY replace(substr(b.created_at, 1, 19), 'T', ' '), b.id`,
    inClause.param,
    startDate,
    endDate
  );

  const spent = await db.all<{ category_id: number; total: number }>(
    c.env.DB,
    `SELECT t.category_id, SUM(COALESCE(t.amount_local, t.amount)) as total
       FROM transactions t
       JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
       WHERE t.profile_id ${inClause.sql} AND t.date >= ? AND t.date < ? AND t.type = 'expense'
         AND t.category_id IS NOT NULL AND COALESCE(c.exclude_from_totals, 0) = 0
       GROUP BY t.category_id`,
    inClause.param,
    startDate,
    endDate
  );
  // Every figure below is money a person reads, worked out to the cent (shared/money.ts).
  const spentMap: Record<number, number> = {};
  for (const s of spent) spentMap[s.category_id] = toCents(s.total);

  // Automatic rollover from the previous month.
  const prevY = m === 1 ? y - 1 : y;
  const prevM = m === 1 ? 12 : m - 1;
  const prevStart = `${prevY}-${String(prevM).padStart(2, '0')}-01`;
  const prevEnd = `${y}-${String(m).padStart(2, '0')}-01`;

  const prevBudgets = await db.all<{
    category_id: number;
    amount: number;
    rollover_enabled: number;
    rollover_amount: number;
    rollover_used: number;
  }>(
    c.env.DB,
    `SELECT b.category_id, b.amount, b.rollover_enabled, b.rollover_amount, b.rollover_used
       FROM budgets b
       WHERE b.profile_id ${inClause.sql} AND b.start_date >= ? AND b.start_date < ?
       ORDER BY replace(substr(b.created_at, 1, 19), 'T', ' '), b.id`,
    inClause.param,
    prevStart,
    prevEnd
  );

  const prevSpent = await db.all<{ category_id: number; total: number }>(
    c.env.DB,
    `SELECT t.category_id, SUM(COALESCE(t.amount_local, t.amount)) as total
       FROM transactions t
       JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
       WHERE t.profile_id ${inClause.sql} AND t.date >= ? AND t.date < ? AND t.type = 'expense'
         AND t.category_id IS NOT NULL AND COALESCE(c.exclude_from_totals, 0) = 0
       GROUP BY t.category_id`,
    inClause.param,
    prevStart,
    prevEnd
  );
  const prevSpentMap: Record<number, number> = {};
  for (const s of prevSpent) prevSpentMap[s.category_id] = toCents(s.total);

  const prevByCategory: Record<number, (typeof prevBudgets)[number]> = {};
  for (const pb of prevBudgets) prevByCategory[pb.category_id] = pb;

  // The rollover rule is shared/budgetRollover.ts, which local-first and Progress's advice run too.
  const summary = budgets.map((b) => {
    const spentAmt = spentMap[b.category_id] || 0;
    const baseRemaining = toCents(b.amount - spentAmt);
    const prev = prevByCategory[b.category_id];
    const rollover = budgetRollover(
      b,
      prev ? { budget: prev, spent: prevSpentMap[b.category_id] || 0 } : undefined
    );

    return {
      ...b,
      spent: spentAmt,
      remaining: baseRemaining,
      effective_budget: rollover.effective_budget,
      effective_remaining: toCents(rollover.effective_budget - spentAmt),
      rollover_contribution: rollover.rollover_contribution,
      auto_rollover: rollover.auto_rollover,
      percentage: b.amount > 0 ? Math.min(100, (spentAmt / b.amount) * 100) : 0,
    };
  });

  return c.json(summary);
});

// GET /api/budgets/history — per-month budget vs spent for one category.
budgetsRoutes.get('/api/budgets/history', requireAuth, async (c) => {
  // Multi-profile (household) selection, matching GET /api/budgets. category_id is
  // globally unique, so the IN clause simply widens the search to the owning profile.
  const pids = await getProfileIds(c);
  const inClause = db.inList(pids);
  const categoryId = c.req.query('category_id');
  const months = c.req.query('months') ?? 6;

  const history = await db.all(
    c.env.DB,
    `SELECT b.start_date as month, b.amount as budget_amount,
            COALESCE(SUM(CASE WHEN COALESCE(c.exclude_from_totals, 0) = 0 THEN COALESCE(t.amount_local, t.amount) ELSE 0 END), 0) as spent
       FROM budgets b
       JOIN categories c ON c.id = b.category_id AND c.profile_id = b.profile_id
       LEFT JOIN transactions t ON t.category_id = b.category_id
         AND t.profile_id = b.profile_id
         AND t.date >= b.start_date
         AND t.date < date(b.start_date, '+1 month')
         AND t.type = 'expense'
       WHERE b.profile_id ${inClause.sql} AND b.category_id = ?
       GROUP BY b.start_date
       ORDER BY b.start_date DESC
       LIMIT ?`,
    inClause.param,
    parseInt(String(categoryId)),
    parseInt(String(months))
  );

  return c.json(history);
});

// GET /api/budgets/improvements — month-over-month adherence (window fns) + donut data.
budgetsRoutes.get('/api/budgets/improvements', requireAuth, async (c) => {
  // Multi-profile (household) selection, matching GET /api/budgets.
  const pids = await getProfileIds(c);
  const inClause = db.inList(pids);
  const months = c.req.query('months') ?? 6;
  const numMonths = parseInt(String(months));

  const history = await db.all<{ month: string; category_budgets?: string; [k: string]: unknown }>(
    c.env.DB,
    `WITH monthly_data AS (
        SELECT
          strftime('%Y-%m', b.start_date) as month,
          b.amount as budget_amount,
          COALESCE(SUM(CASE WHEN t.type = 'expense' AND COALESCE(c.exclude_from_totals, 0) = 0 THEN COALESCE(t.amount_local, t.amount) ELSE 0 END), 0) as spent
        FROM budgets b
        LEFT JOIN categories c ON c.id = b.category_id AND c.profile_id = b.profile_id
        LEFT JOIN transactions t ON t.category_id = b.category_id
          AND t.profile_id = b.profile_id
          AND t.date >= b.start_date
          AND t.date < date(b.start_date, '+1 month')
        WHERE b.profile_id ${inClause.sql}
        -- One row per budget. Grouped by start_date, the budgets of one month collapsed into one
        -- row whose budget_amount was any one of theirs, not their sum.
        GROUP BY b.id
      ),
      aggregated AS (
        SELECT
          month,
          SUM(budget_amount) as total_budget,
          SUM(spent) as total_spent,
          CASE WHEN SUM(budget_amount) > 0 THEN (SUM(spent) / SUM(budget_amount) * 100) ELSE 0 END as adherence_pct
        FROM monthly_data
        GROUP BY month
        ORDER BY month DESC
      )
      SELECT
        month,
        total_budget,
        total_spent,
        adherence_pct,
        LAG(adherence_pct) OVER (ORDER BY month) as prev_adherence,
        CASE WHEN LAG(adherence_pct) OVER (ORDER BY month) IS NOT NULL
             THEN adherence_pct - LAG(adherence_pct) OVER (ORDER BY month)
             ELSE NULL END as change_pct
      FROM aggregated
      ORDER BY month DESC
      LIMIT ?`,
    inClause.param,
    numMonths
  );

  // Category breakdown for the latest month (donut chart).
  let categoryBudgets: unknown[] = [];
  if (history.length > 0) {
    const latestMonth = history[0].month;
    categoryBudgets = await db.all(
      c.env.DB,
      `SELECT c.name, c.color, b.amount as budget_amount
         FROM budgets b
         JOIN categories c ON c.id = b.category_id AND c.profile_id = b.profile_id
         WHERE b.profile_id ${inClause.sql} AND strftime('%Y-%m', b.start_date) = ?
         ORDER BY b.amount DESC`,
      inClause.param,
      latestMonth
    );
  }

  if (history.length > 0) {
    history[0].category_budgets = JSON.stringify(categoryBudgets);
  }

  return c.json(history);
});

// GET /api/budgets/alerts — categories at/over a spend threshold (camelCase keys, literal).
// A household member on a profile its owner shares as totals only (`household_summary`) gets the
// month's totals, budgeted and spent, and no single budget: the Dashboard's budget radar reads the
// totals, and the budget rows stay with the owner. One who may read its records (View only, View
// and edit) gets the alerts as the owner does.
budgetsRoutes.get('/api/budgets/alerts', requireAuth, async (c) => {
  // Every selected profile (X-Profile-Ids), as local-first answers: it read the active one alone.
  // Each Totals only profile adds to `totals` and gives no alert, as one alone always has.
  const pids = await getProfileIds(c, 'summary');
  const threshold = c.req.query('threshold') ?? 80;
  const year = c.req.query('year');
  const month = c.req.query('month');
  const alertThreshold = parseFloat(String(threshold));

  let startDate: string;
  let endDate: string;
  if (year && month) {
    const y = parseInt(year);
    const m = parseInt(month);
    startDate = `${y}-${String(m).padStart(2, '0')}-01`;
    const nextM = m === 12 ? 1 : m + 1;
    const nextY = m === 12 ? y + 1 : y;
    endDate = `${nextY}-${String(nextM).padStart(2, '0')}-01`;
  } else {
    const now = localNow(c);
    startDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const nextM = now.getMonth() === 11 ? 1 : now.getMonth() + 2;
    const nextY = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
    endDate = `${nextY}-${String(nextM).padStart(2, '0')}-01`;
  }

  const alerts: Array<ReturnType<typeof alertOf>> = [];
  const totals = { budget: 0, spent: 0 };
  let anyTotalsOnly = false;
  for (const pid of pids) {
    const totalsOnly = !(await canAccessProfile(c.env.DB, c.get('userId'), pid, 'read'));
    // The month's budgets: the rows that start in it, as GET /api/budgets reads them (D13). It took
    // every row without an end date, so each earlier month's budget for a category, and each later
    // one, was measured against this month's spending, and one category raised an alert per month.
    const budgets = await db.all<BudgetRow>(
      c.env.DB,
      `SELECT b.*, c.name as category_name, c.color as category_color, c.icon as category_icon
       FROM budgets b
       JOIN categories c ON b.category_id = c.id AND c.profile_id = b.profile_id
       WHERE b.profile_id = ? AND b.start_date >= ? AND b.start_date < ?`,
      pid,
      startDate,
      endDate
    );

    const spent = await db.all<{ category_id: number; total: number }>(
      c.env.DB,
      `SELECT t.category_id, SUM(COALESCE(t.amount_local, t.amount)) as total
         FROM transactions t
         JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
         WHERE t.profile_id = ? AND t.date >= ? AND t.date < ? AND t.type = 'expense'
           AND t.category_id IS NOT NULL AND COALESCE(c.exclude_from_totals, 0) = 0
         GROUP BY t.category_id`,
      pid,
      startDate,
      endDate
    );

    const spentMap: Record<number, number> = {};
    for (const s of spent) spentMap[s.category_id] = Math.abs(s.total);
    if (totalsOnly) {
      anyTotalsOnly = true;
      for (const b of budgets) {
        totals.budget += b.amount;
        totals.spent += spentMap[b.category_id] || 0;
      }
      continue;
    }
    for (const b of budgets) {
      const alert = alertOf(b, spentMap[b.category_id] || 0, alertThreshold);
      if (alert.percentage >= alertThreshold) alerts.push(alert);
    }
  }

  return c.json({
    alerts: inAlertOrder(alerts),
    ...(anyTotalsOnly ? { totals } : {}),
    threshold: alertThreshold,
    startDate,
    endDate,
  });
});

/** One budget's alert row: what it allows, what was spent, and how far it is used. */
function alertOf(b: BudgetRow, s: number, alertThreshold: number) {
  const pct = b.amount > 0 ? (s / b.amount) * 100 : 0;
  return {
    categoryId: b.category_id,
    categoryName: b.category_name,
    categoryColor: b.category_color,
    categoryIcon: b.category_icon,
    budgetAmount: b.amount,
    spent: s,
    remaining: b.amount - s,
    percentage: Math.round(pct),
    status: pct > 100 ? 'over' : pct >= alertThreshold ? 'warning' : 'ok',
  };
}

// GET /api/budgets/zero-based/summary — allocations vs spend vs income for a month.
// Registered before /api/budgets/zero-based so the longer static path resolves first.
budgetsRoutes.get('/api/budgets/zero-based/summary', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const month = c.req.query('month') || localMonth(c);
  const startOfMonth = `${month}-01`;
  // The 1st of the next month, from the YYYY-MM alone: new Date(month + '-01') is midnight UTC.
  const endOfMonth = addCalendarMonths(startOfMonth, 1);

  const budgets = await db.all<BudgetRow>(
    c.env.DB,
    `SELECT b.*, c.name as category_name, c.color as category_color, c.icon as category_icon
       FROM budgets b
       JOIN categories c ON b.category_id = c.id AND c.profile_id = b.profile_id
       WHERE b.profile_id = ? AND b.start_date >= ? AND b.start_date < ? AND b.period = 'monthly'`,
    pid,
    startOfMonth,
    endOfMonth
  );

  const spent = await db.all<{ category_id: number; total: number }>(
    c.env.DB,
    `SELECT t.category_id, SUM(COALESCE(t.amount_local, t.amount)) as total
       FROM transactions t
       JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
       WHERE t.profile_id = ? AND t.date >= ? AND t.date < ? AND t.type = 'expense'
         AND t.category_id IS NOT NULL AND COALESCE(c.exclude_from_totals, 0) = 0
       GROUP BY t.category_id`,
    pid,
    startOfMonth,
    endOfMonth
  );
  // Every figure below is money a person reads, worked out to the cent (shared/money.ts).
  const spentMap: Record<number, number> = {};
  for (const s of spent) spentMap[s.category_id] = toCents(Math.abs(s.total));

  const incomeRow = await db.first<{ total: number | null }>(
    c.env.DB,
    `SELECT SUM(COALESCE(t.amount_local, t.amount)) as total
       FROM transactions t
       LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
       WHERE t.profile_id = ? AND t.date >= ? AND t.date < ? AND t.type = 'income'
         AND COALESCE(c.exclude_from_totals, 0) = 0`,
    pid,
    startOfMonth,
    endOfMonth
  );
  const income = toCents(incomeRow?.total || 0);

  const totalBudget = toCents(budgets.reduce((sum, b) => sum + b.amount, 0));
  const totalSpent = toCents(Object.values(spentMap).reduce((sum, val) => sum + val, 0));
  const remaining = toCents(totalBudget - totalSpent);
  const zero_based_remaining = toCents(income - totalBudget);

  const summary: Array<
    Record<string, unknown> & { percent_used: number; remaining: number; alerts: string[] }
  > = budgets.map((b) => ({
    budget_id: b.id,
    category_id: b.category_id,
    category_name: b.category_name,
    category_color: b.category_color,
    category_icon: b.category_icon,
    allocated: b.amount,
    spent: spentMap[b.category_id] || 0,
    remaining: toCents(b.amount - (spentMap[b.category_id] || 0)),
    percent_used: b.amount > 0 ? ((spentMap[b.category_id] || 0) / b.amount) * 100 : 0,
    status: (spentMap[b.category_id] || 0) > b.amount ? 'over' : 'ok',
    is_fully_allocated: b.amount > 0 && (spentMap[b.category_id] || 0) <= b.amount,
    rollover_enabled: b.rollover_enabled ?? false,
    alerts: [],
  }));

  if (zero_based_remaining > 0) {
    summary.push({
      category_id: 0,
      category_name: 'Unallocated / Future',
      category_color: '#9ca3af',
      category_icon: 'wallet',
      allocated: 0,
      spent: 0,
      remaining: zero_based_remaining,
      percent_used: 0,
      status: 'ok',
      is_fully_allocated: true,
      alerts: [
        'You have unallocated income. Consider adding a savings allocation or increase existing budgets.',
      ],
      is_unallocated: true,
    });
  }

  // Over budget by what was spent past the allocation: the remaining amount is negative there, and
  // this said "Over budget by $-10.00" (the contract's `budget-allocation-alerts`).
  summary.forEach((item) => {
    if (item.percent_used >= 90) {
      item.alerts.push(`Approaching limit: ${Math.round(item.percent_used)}% used`);
    }
    if (item.percent_used > 100) {
      item.alerts.push(`Over budget by $${(-item.remaining).toFixed(2)}`);
    }
  });

  return c.json({
    allocations: summary,
    total_budget: totalBudget,
    total_spent: totalSpent,
    remaining,
    zero_based_remaining,
    income,
    period: month,
    can_allocate: zero_based_remaining > 0,
    unassigned_budget: zero_based_remaining,
    already_budgeted: totalBudget,
  });
});

// GET /api/budgets/zero-based — allocation form (categories + budgets + spend + income).
budgetsRoutes.get('/api/budgets/zero-based', requireAuth, async (c) => {
  // Multi-profile (household) selection, matching GET /api/budgets.
  const pids = await getProfileIds(c);
  const inClause = db.inList(pids);
  const month = c.req.query('month') || localMonth(c);
  const startOfMonth = `${month}-01`;
  // The 1st of the next month, from the YYYY-MM alone: new Date(month + '-01') is midnight UTC.
  const endOfMonth = addCalendarMonths(startOfMonth, 1);

  const categories = await db.all<{
    id: number;
    name: string;
    color: string;
    icon: string;
    profile_id: number;
  }>(
    c.env.DB,
    `SELECT id, name, color, icon, profile_id FROM categories
      WHERE profile_id ${inClause.sql} AND type = 'expense' AND COALESCE(exclude_from_totals, 0) = 0
      ORDER BY name`,
    inClause.param
  );

  const budgets = await db.all<BudgetRow>(
    c.env.DB,
    `SELECT * FROM budgets WHERE profile_id ${inClause.sql} AND start_date >= ? AND start_date < ? AND period = 'monthly'
      ORDER BY replace(substr(created_at, 1, 19), 'T', ' '), id`,
    inClause.param,
    startOfMonth,
    endOfMonth
  );
  // The row saved last for a category is listed last and so is the one kept, as on the summary
  // and the row Allocate changes (shared/budgetSavedOrder.ts).
  const budgetMap: Record<number, BudgetRow> = {};
  budgets.forEach((b) => (budgetMap[b.category_id] = b));

  const spent = await db.all<{ category_id: number; total: number }>(
    c.env.DB,
    `SELECT t.category_id, SUM(COALESCE(t.amount_local, t.amount)) as total
       FROM transactions t
       JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
       WHERE t.profile_id ${inClause.sql} AND t.date >= ? AND t.date < ? AND t.type = 'expense'
         AND t.category_id IS NOT NULL AND COALESCE(c.exclude_from_totals, 0) = 0
       GROUP BY t.category_id`,
    inClause.param,
    startOfMonth,
    endOfMonth
  );
  // Every figure below is money a person reads, worked out to the cent (shared/money.ts).
  const spentMap: Record<number, number> = {};
  spent.forEach((s) => (spentMap[s.category_id] = toCents(Math.abs(s.total))));

  const incomeRow = await db.first<{ total: number | null }>(
    c.env.DB,
    `SELECT SUM(COALESCE(t.amount_local, t.amount)) as total
       FROM transactions t
       LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
       WHERE t.profile_id ${inClause.sql} AND t.date >= ? AND t.date < ? AND t.type = 'income'
         AND COALESCE(c.exclude_from_totals, 0) = 0`,
    inClause.param,
    startOfMonth,
    endOfMonth
  );
  const remaining = toCents(incomeRow?.total || 0);

  const alreadyBudgetedRow = await db.first<{ total: number | null }>(
    c.env.DB,
    `SELECT SUM(amount) as total FROM budgets
       WHERE profile_id ${inClause.sql} AND start_date >= ? AND start_date < ?`,
    inClause.param,
    startOfMonth,
    endOfMonth
  );
  const alreadyBudgeted = toCents(alreadyBudgetedRow?.total ?? 0);

  const unassignedBudget = Math.max(0, toCents(remaining - alreadyBudgeted));

  const allocations = categories.map((cat) => {
    const budget = budgetMap[cat.id];
    const spentAmt = spentMap[cat.id] || 0;
    const remainingBudget = budget ? toCents(budget.amount - spentAmt) : 0;
    const percentUsed = budget && budget.amount > 0 ? (spentAmt / budget.amount) * 100 : 0;

    return {
      budget_id: budget?.id ?? null,
      category_id: cat.id,
      // The profile that owns the category, and its budget: a household view lists every selected
      // profile's, and a change to one goes to that profile (X-Profile-Id, getProfileId).
      profile_id: cat.profile_id,
      category_name: cat.name,
      category_color: cat.color,
      category_icon: cat.icon,
      amount: budget?.amount || 0,
      spent: spentAmt,
      remaining_budget: remainingBudget,
      percent_used: Math.min(100, Math.round(percentUsed)),
      is_budgeted: !!budget,
      can_allocate: unassignedBudget > 0,
      rollover_enabled: budget?.rollover_enabled ?? false,
    };
  });

  return c.json({
    categories,
    allocations,
    remaining_income: remaining,
    alreadyBudgeted,
    unassigned_budget: unassignedBudget,
    period: month,
    can_allocate: unassignedBudget > 0,
  });
});

// GET /api/budgets/forecast — historical averages + 6-month projection with inflation.
budgetsRoutes.get('/api/budgets/forecast', requireAuth, async (c) => {
  // Multi-profile (household) selection, matching GET /api/budgets.
  const pids = await getProfileIds(c);
  const inClause = db.inList(pids);
  const month = c.req.query('month') || localMonth(c);

  // Every budget up to and including `month`. start_date is a date and `month` a month, so they
  // are compared as months: as strings, '2026-10-01' sorts after '2026-10', and the budgets that
  // start in the month asked for, every budget the app makes for this month, were left out.
  const budgets = await db.all<BudgetRow>(
    c.env.DB,
    `SELECT b.*, c.name as category_name, c.color as category_color
       FROM budgets b
       JOIN categories c ON c.id = b.category_id AND c.profile_id = b.profile_id
       WHERE b.profile_id ${inClause.sql} AND substr(b.start_date, 1, 7) <= ?
       ORDER BY b.start_date DESC`,
    inClause.param,
    month
  );

  if (budgets.length === 0) {
    return c.json({
      period: month,
      history: [],
      forecast: [],
      total_budget: 0,
      avg_adherence: 0,
    });
  }

  // Historical spending by category (all available history; matches Express, which
  // builds the query then never binds the unused startHistory cutoff).
  const historicalData = await db.all<{
    month: string;
    category_id: number;
    period: string;
    spent: number;
  }>(
    c.env.DB,
    `SELECT
        strftime('%Y-%m', t.date) as month,
        b.category_id,
        b.period,
        COALESCE(SUM(CASE WHEN t.type = 'expense' AND COALESCE(c.exclude_from_totals, 0) = 0 THEN COALESCE(t.amount_local, t.amount) ELSE 0 END), 0) as spent
      FROM budgets b
      LEFT JOIN categories c ON c.id = b.category_id AND c.profile_id = b.profile_id
      LEFT JOIN transactions t ON t.category_id = b.category_id
        AND t.profile_id = b.profile_id
        AND t.date >= b.start_date
        AND t.date < date(b.start_date, '+1 month')
        AND t.type = 'expense'
      WHERE b.profile_id ${inClause.sql}
      GROUP BY month, b.category_id, b.period`,
    inClause.param
  );

  const categoryAverages: Record<number, { total: number; count: number; avgAmount: number }> = {};
  for (const row of historicalData) {
    if (!categoryAverages[row.category_id]) {
      categoryAverages[row.category_id] = { total: 0, count: 0, avgAmount: 0 };
    }
    if (row.spent > 0) {
      categoryAverages[row.category_id].total += row.spent;
      categoryAverages[row.category_id].count += 1;
    }
  }
  for (const cid in categoryAverages) {
    if (categoryAverages[cid].count > 0) {
      categoryAverages[cid].avgAmount = categoryAverages[cid].total / categoryAverages[cid].count;
    }
  }

  // Forecast for the next 6 months, counted from the person's month.
  const forecastMonths: Array<{ month: string; label: string }> = [];
  const thisMonth = localMonth(c);
  for (let i = 1; i <= 6; i++) {
    const month = shiftMonth(thisMonth, i);
    forecastMonths.push({ month, label: formatDate(month, 'month') });
  }

  const forecastData = forecastMonths.map((fm) => {
    const fmMonthStr = fm.month + '-01';

    const currentBudget =
      budgets.find((b) => b.start_date === fmMonthStr) || budgets[budgets.length - 1];

    const avgSpending = categoryAverages[currentBudget.category_id]
      ? categoryAverages[currentBudget.category_id].avgAmount
      : currentBudget.amount * 0.5;

    // Months from now to the forecast month, accounting for the year so a forecast that
    // crosses into next year (e.g. Dec → Feb) isn't computed as a negative diff (which would
    // zero out the inflation factor).
    const monthsDiff =
      (Number(fm.month.slice(0, 4)) - Number(thisMonth.slice(0, 4))) * 12 +
      (Number(fm.month.slice(5, 7)) - Number(thisMonth.slice(5, 7)));
    const inflationFactor = Math.pow(1.03, Math.max(0, monthsDiff));

    const predictedSpent = avgSpending * inflationFactor;
    const adherence =
      currentBudget.amount > 0 ? Math.min(100, (predictedSpent / currentBudget.amount) * 100) : 0;
    const status = adherence > 100 ? 'over' : adherence >= 80 ? 'warning' : 'ok';
    const forecastRemaining = Math.max(0, currentBudget.amount - predictedSpent);

    return {
      month: fm.month,
      label: fm.label,
      budget_amount: currentBudget.amount,
      predicted_spent: predictedSpent,
      adherence,
      status,
      forecast_remaining: forecastRemaining,
    };
  });

  const historyData = await db.all<{
    month: string;
    total_budget: number | null;
    total_spent: number | null;
  }>(
    c.env.DB,
    // Each budget's spending first, then the month's sums. Summed straight off the join, a
    // budget's amount counted once per expense against it.
    `WITH per_budget AS (
        SELECT
          strftime('%Y-%m', b.start_date) as month,
          b.amount as budget_amount,
          COALESCE(SUM(CASE WHEN t.type = 'expense' AND COALESCE(c.exclude_from_totals, 0) = 0 THEN COALESCE(t.amount_local, t.amount) ELSE 0 END), 0) as spent
        FROM budgets b
        LEFT JOIN categories c ON c.id = b.category_id AND c.profile_id = b.profile_id
        LEFT JOIN transactions t ON t.category_id = b.category_id
          AND t.profile_id = b.profile_id
          AND t.date >= b.start_date
          AND t.date < date(b.start_date, '+1 month')
        WHERE b.profile_id ${inClause.sql} AND strftime('%Y-%m', b.start_date) <= ?
        GROUP BY b.id
      )
      SELECT month, SUM(budget_amount) as total_budget, SUM(spent) as total_spent
      FROM per_budget
      GROUP BY month
      ORDER BY month DESC
      LIMIT ?`,
    inClause.param,
    thisMonth,
    6
  );

  const history = historyData.map((h) => ({
    month: h.month,
    label: formatDate(h.month, 'month'),
    total_budget: h.total_budget || 0,
    total_spent: h.total_spent || 0,
    adherence:
      (h.total_budget || 0) > 0
        ? Math.min(100, ((h.total_spent || 0) / (h.total_budget || 0)) * 100)
        : 0,
  }));

  const avgAdherence =
    history.length > 0 ? history.reduce((sum, h) => sum + h.adherence, 0) / history.length : 0;

  return c.json({
    period: month,
    history,
    forecast: forecastData,
    total_budget: budgets.reduce((sum, b) => sum + b.amount, 0),
    avg_adherence: Math.round(avgAdherence),
  });
});

// POST /api/budgets/allocate — create a monthly budget for a category after existence check.
budgetsRoutes.post('/api/budgets/allocate', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const month = accept(checkBudgetMonth(c.req.query('month'), localMonth(c)));
  const { category_id, amount, period: budgetPeriod } = accept(checkAllocation(await c.req.json()));
  if (!(await db.categoryBelongsToProfile(c.env.DB, category_id, pid))) {
    throw refuse({ category_id: BUDGET_MESSAGES.category });
  }
  const start_date = `${month}-01`;

  // The month's budget for the category, whatever day it starts: one an API client, an import or
  // an MCP agent started mid-month is still the month's, and allocating changes it rather than
  // adding a second one that the month would count as well. Of two, the one saved last, which is
  // the one the Budgets page shows (shared/budgetSavedOrder.ts); it changed the first.
  const existing = await db.first<{ id: number; start_date: string }>(
    c.env.DB,
    `SELECT * FROM budgets
      WHERE category_id = ? AND profile_id = ? AND period = ? AND start_date >= ? AND start_date < ?
      ORDER BY replace(substr(created_at, 1, 19), 'T', ' ') DESC, id DESC`,
    category_id,
    pid,
    budgetPeriod,
    start_date,
    addCalendarMonths(start_date, 1)
  );

  // Allocate is an upsert: re-allocating a category for the same month updates the amount
  // instead of erroring, so users can freely change an allocation from the same action.
  if (existing) {
    await db.update(c.env.DB, 'budgets', { amount }, 'id = ? AND profile_id = ?', existing.id, pid);
    return c.json({
      id: existing.id,
      category_id,
      amount,
      period: budgetPeriod,
      start_date: existing.start_date,
      profile_id: pid,
      message: 'Budget updated successfully',
    });
  }

  const info = await db.insert(c.env.DB, 'budgets', {
    category_id,
    amount,
    period: budgetPeriod,
    start_date,
    profile_id: pid,
  });

  return c.json({
    id: info.meta.last_row_id,
    category_id,
    amount,
    period: budgetPeriod,
    start_date,
    profile_id: pid,
    message: 'Budget allocated successfully',
  });
});

// POST /api/budgets/from-expenses — set budgets for the month from last month's spending, for the
// categories the month has no budget for yet.
//
// It used to delete the month's budgets first and write last month's spending in their place,
// without asking, so a budget set by hand went back to whatever was spent. Like "Copy last month",
// it never deletes or overwrites a budget the month has: it fills the categories without one, and
// says how many it set and how many already had a budget.
budgetsRoutes.post('/api/budgets/from-expenses', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const body = (await c.req.json()) as Record<string, any>;
  const { year, month } = body;

  // The month these default to is the person's, not the Worker's UTC one.
  const now = localNow(c);
  const currYear = year || now.getFullYear();
  const currMonth = month || now.getMonth() + 1;
  const currStart = `${currYear}-${String(currMonth).padStart(2, '0')}-01`;
  const prevStart = addCalendarMonths(currStart, -1);
  const nextStart = addCalendarMonths(currStart, 1);

  const expenses = await db.all<{ category_id: number; name: string; total: number }>(
    c.env.DB,
    `SELECT t.category_id, c.name, SUM(COALESCE(t.amount_local, t.amount)) as total
       FROM transactions t
       JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
       WHERE t.profile_id = ? AND t.date >= ? AND t.date < ? AND t.type = 'expense'
         AND t.category_id IS NOT NULL AND COALESCE(c.exclude_from_totals, 0) = 0
       GROUP BY t.category_id`,
    pid,
    prevStart,
    currStart
  );

  if (expenses.length === 0) {
    return c.json({ ok: false, message: ENTRY_ANSWERS.noExpensesBefore });
  }

  // One guarded INSERT per category, in one batch: a category with a budget in the month already
  // matches nothing, so two taps at once cannot set the same category twice.
  const stmts = expenses.map((item) =>
    c.env.DB.prepare(
      `INSERT INTO budgets (category_id, amount, period, start_date, profile_id)
       SELECT ?1, ?2, 'monthly', ?3, ?4
        WHERE NOT EXISTS (SELECT 1 FROM budgets
                           WHERE profile_id = ?4 AND category_id = ?1
                             AND start_date >= ?3 AND start_date < ?5)`
    ).bind(item.category_id, Math.round(item.total * 100) / 100, currStart, pid, nextStart)
  );
  const results = await c.env.DB.batch(stmts);
  const count = results.reduce((sum, result) => sum + (result.meta?.changes ?? 0), 0);

  return c.json({ ok: true, count, already_budgeted: expenses.length - count });
});

// POST /api/budgets/backfill-from-spending — for every month in the range, set each
// category's monthly budget to that month's actual spending. Fills historical months so
// budget-vs-spent charts aren't empty after an import. Overwrites existing budgets in the
// range (deliberate "set to spent" action). from_month/to_month are 'YYYY-MM'; omit to
// cover the full data range.
budgetsRoutes.post('/api/budgets/backfill-from-spending', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const monthRe = /^\d{4}-\d{2}$/;
  let fromMonth: string | null = monthRe.test(body.from_month) ? body.from_month : null;
  let toMonth: string | null = monthRe.test(body.to_month) ? body.to_month : null;

  if (!fromMonth || !toMonth) {
    const range = await db.first<{ minm: string | null; maxm: string | null }>(
      c.env.DB,
      `SELECT substr(MIN(t.date),1,7) minm, substr(MAX(t.date),1,7) maxm
         FROM transactions t
         LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
        WHERE t.profile_id = ? AND t.type = 'expense' AND COALESCE(c.exclude_from_totals, 0) = 0`,
      pid
    );
    if (!range?.minm || !range?.maxm) {
      return c.json({ ok: false, message: ENTRY_ANSWERS.nothingToFill });
    }
    fromMonth = fromMonth || range.minm;
    toMonth = toMonth || range.maxm;
  }

  const fromStart = `${fromMonth}-01`;
  const [ty, tm] = toMonth.split('-').map(Number);
  // Exclusive end = first day of the month AFTER to_month.
  const toEnd = tm === 12 ? `${ty + 1}-01-01` : `${ty}-${String(tm + 1).padStart(2, '0')}-01`;

  const rows = await db.all<{ ym: string; category_id: number; total: number }>(
    c.env.DB,
    `SELECT substr(t.date,1,7) ym, t.category_id, SUM(COALESCE(t.amount_local, t.amount)) total
       FROM transactions t
       JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
       WHERE t.profile_id = ? AND t.type = 'expense' AND t.category_id IS NOT NULL
         AND COALESCE(c.exclude_from_totals, 0) = 0
         AND t.date >= ? AND t.date < ?
       GROUP BY ym, t.category_id`,
    pid,
    fromStart,
    toEnd
  );

  if (rows.length === 0) {
    return c.json({ ok: false, message: ENTRY_ANSWERS.noExpenses });
  }

  // Clear budgets in the range, then re-create one per (month, category-with-spending).
  await db.run(
    c.env.DB,
    'DELETE FROM budgets WHERE profile_id = ? AND start_date >= ? AND start_date < ?',
    pid,
    fromStart,
    toEnd
  );

  // Each budget to the cent: SUM over 0.1 and 0.2 is 0.30000000000000004, which the Allocate
  // dialog's cents rule would refuse to save back.
  const months = new Set<string>();
  const stmts = rows.map((r) => {
    months.add(r.ym);
    return c.env.DB.prepare(
      'INSERT INTO budgets (category_id, amount, period, start_date, profile_id) VALUES (?, ?, ?, ?, ?)'
    ).bind(r.category_id, toCents(r.total), 'monthly', `${r.ym}-01`, pid);
  });
  for (let i = 0; i < stmts.length; i += 50) {
    await c.env.DB.batch(stmts.slice(i, i + 50));
  }

  return c.json({ ok: true, count: rows.length, months: months.size });
});

// POST /api/budgets/duplicate-last — copy the previous month's budgets into the current month.
budgetsRoutes.post('/api/budgets/duplicate-last', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const body = (await c.req.json()) as Record<string, any>;
  const { year, month } = body;

  // The month these default to is the person's, not the Worker's UTC one.
  const now = localNow(c);
  let prevYear = year || now.getFullYear();
  let prevMonth = (month || now.getMonth() + 1) - 1;
  if (prevMonth === 0) {
    prevMonth = 12;
    prevYear--;
  }

  const prevStart = `${prevYear}-${String(prevMonth).padStart(2, '0')}-01`;

  const prevBudgetsCheck = await db.all(
    c.env.DB,
    `SELECT category_id, amount, period
       FROM budgets
       WHERE profile_id = ? AND start_date >= ? AND start_date < ?`,
    pid,
    prevStart,
    `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}-01`
  );

  if (prevBudgetsCheck.length === 0) {
    return c.json({ ok: false, message: ENTRY_ANSWERS.noBudgetsBefore });
  }

  const currYear = year || now.getFullYear();
  const currMonth = month || now.getMonth() + 1;

  // budgetsRepo.duplicateLast — recomputes its own previous month via a LIKE match.
  const dlPrevMonth = currMonth === 1 ? 12 : currMonth - 1;
  const dlPrevYear = currMonth === 1 ? currYear - 1 : currYear;
  const dlPrevBudgets = await db.all<BudgetRow>(
    c.env.DB,
    'SELECT * FROM budgets WHERE profile_id = ? AND start_date LIKE ? ORDER BY id',
    pid,
    `${dlPrevYear}-${String(dlPrevMonth).padStart(2, '0')}%`
  );
  const startDate = `${currYear}-${String(currMonth).padStart(2, '0')}-01`;
  const endDate =
    currMonth === 12
      ? `${currYear + 1}-01-01`
      : `${currYear}-${String(currMonth + 1).padStart(2, '0')}-01`;

  // A budget the month already has is never replaced: only a category with no budget in it yet
  // gets last month's, one budget per category (the newest, should last month hold two), with its
  // rollover switch. A rollover amount set by hand is not copied: it was carried into last month,
  // and this month rolls over what last month left unspent instead. The answer says how many were
  // copied and how many categories already had one, for the Budgets page's toast. (This deleted
  // the month's budgets first, so a copy overwrote the amounts a person had set and dropped the
  // categories last month did not budget.)
  const budgeted = await db.all<{ category_id: number }>(
    c.env.DB,
    'SELECT category_id FROM budgets WHERE profile_id = ? AND start_date >= ? AND start_date < ?',
    pid,
    startDate,
    endDate
  );
  const already = new Set(budgeted.map((b) => b.category_id));
  const copies = new Map<number, BudgetRow>();
  for (const b of dlPrevBudgets) if (!already.has(b.category_id)) copies.set(b.category_id, b);
  const alreadyBudgeted = new Set(
    dlPrevBudgets.map((b) => b.category_id).filter((id) => already.has(id))
  ).size;

  if (copies.size > 0) {
    await c.env.DB.batch(
      [...copies.values()].map((b) =>
        c.env.DB.prepare(
          'INSERT INTO budgets (profile_id, category_id, amount, period, start_date, rollover_enabled, rollover_amount) VALUES (?, ?, ?, ?, ?, ?, 0)'
        ).bind(pid, b.category_id, b.amount, b.period, startDate, b.rollover_enabled ? 1 : 0)
      )
    );
  }

  return c.json({ ok: true, count: copies.size, already_budgeted: alreadyBudgeted });
});

// ── Parametric /:id routes — registered last so static segments above win ─────

// An edit checks and writes only the fields whose value it changes (decision 2): a field it leaves
// out keeps its value, where it used to be written as NULL (the amount, the dates) or off
// (rollover).
budgetsRoutes.put('/api/budgets/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const existing = await db.first<BudgetRow>(
    c.env.DB,
    'SELECT * FROM budgets WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!existing) throw new HttpError(404, NOT_FOUND.any);
  const edit = accept(checkBudgetEdit(await c.req.json(), existing));
  if (
    edit.category_id !== undefined &&
    !(await db.categoryBelongsToProfile(c.env.DB, edit.category_id, pid))
  ) {
    throw refuse({ category_id: BUDGET_MESSAGES.category });
  }
  const data: Record<string, unknown> = { ...edit };
  if (edit.rollover_enabled !== undefined) data.rollover_enabled = edit.rollover_enabled ? 1 : 0;
  if (Object.keys(data).length > 0) {
    await db.update(c.env.DB, 'budgets', data, 'id = ? AND profile_id = ?', id, pid);
  }
  return c.json({ ok: true });
});

budgetsRoutes.delete('/api/budgets/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const res = await db.del(
    c.env.DB,
    'budgets',
    'id = ? AND profile_id = ?',
    c.req.param('id'),
    pid
  );
  if (!res.meta.changes) throw new HttpError(404, NOT_FOUND.any);
  return c.json({ ok: true });
});

// Manual rollover adjustment — dynamic single-table update on the budget row.
budgetsRoutes.put('/api/budgets/:id/rollover', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const b = accept(checkRollover(await c.req.json()));

  const updates: string[] = [];
  const values: unknown[] = [];
  if (b.rollover_amount !== undefined) {
    updates.push('rollover_amount = ?');
    values.push(b.rollover_amount);
  }
  if (b.rollover_used !== undefined) {
    updates.push('rollover_used = ?');
    values.push(b.rollover_used);
  }
  if (b.rollover_enabled !== undefined) {
    updates.push('rollover_enabled = ?');
    values.push(b.rollover_enabled ? 1 : 0);
  }

  values.push(id, pid);
  const res = await db.run(
    c.env.DB,
    `UPDATE budgets SET ${updates.join(', ')} WHERE id = ? AND profile_id = ?`,
    ...values
  );
  if (!res.meta.changes) throw new HttpError(404, NOT_FOUND.budget);

  const budget = await db.first(
    c.env.DB,
    'SELECT * FROM budgets WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  return c.json({ ok: true, budget });
});
