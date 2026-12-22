import { Hono, type Context } from 'hono';
import { dateWindow, monthsSpanned } from '../../../shared/dateWindow';
import { periodComparison } from '../../../shared/periodComparison';
import { addDays } from '../../../shared/calendarMonths';
import type { AppEnv } from '../index';
import { HttpError } from '../http';
import { requireAuth } from '../auth';
import { getDetailProfileIds, getSummaryProfileIds } from '../profile';
import * as db from '../db';
import { localMonthsBack, localNow, localToday, requestTimeZone } from '../local-date';
import {
  excludeCategorySql,
  includeExcludedFromRequest,
  queryDataScopeSummary,
} from '../category-exclusion';
import { tagFilterClause, tagIdFromRequest } from '../tag-filter';
import { computeProfilesPeopleLoansNetWorth } from './people';
import { internalTransferNettingSql } from '../cross-profile-netting';
import { dueWithin, type ScheduledBill } from '../../../shared/billSchedule';
import { checkWritableBillPayments } from '../billMatching';
import {
  anchorsByAccount,
  periodBalanceChange,
  periodBalanceLowerBound,
  rowEffects,
  type AnchorLike,
  type LedgerRow,
  type RowEffect,
} from '../../../shared/balanceAnchors';
import { toCents } from '../../../shared/money';
import {
  isMoneyAccount,
  largestOwedFirst,
  moneyToday,
  monthPointDay,
} from '../../../shared/netWorth';
import { loadNetWorth } from '../net-worth';

// Port of backend/routes/dashboard.js — read-only aggregations over
// transactions / accounts / budgets / bills. Every response object is built by
// hand with camelCase keys (totalIncome, totalExpenses, totalNetWorth, ...); the
// EXACT key casing/shape the Express backend produces is preserved here. None of
// these go through toCamelCase.
//
// All endpoints are cross-profile reads, so they use getProfileIds(c) (the Express
// `profile_id IN (...)`, expanded to placeholders). The Express routes guarded only
// /api/dashboard with requireAuth, but the Worker's profile scoping reads
// c.get('userId'), so requireAuth is applied to every route here.
export const dashboardRoutes = new Hono<AppEnv>();

interface TypeTotalRow {
  type: string | null;
  total: number | null;
  count?: number | null;
}

interface AccountRow {
  id: number;
  name: string;
  type: string;
  currency: string;
  balance: number | null;
  starting_balance?: number | null;
  starting_date?: string | null;
}

// ── GET /api/dashboard ────────────────────────────────────────────────────────
dashboardRoutes.get('/api/dashboard', requireAuth, async (c) => {
  const pids = await getSummaryProfileIds(c);
  const detailPids = await getDetailProfileIds(c);
  const inClause = db.inList(pids);
  const detailInClause = db.inList(detailPids);
  const includeExcluded = includeExcludedFromRequest(c);
  const exclSql = excludeCategorySql(includeExcluded, 'c');
  const tagId = tagIdFromRequest(c);
  const tagFilter = tagFilterClause(tagId, pids, 't');

  // First the charges that came in pay their bills, and autopay records what is due, as before
  // every read of the Bills page (billMatching.ts), in the profiles the caller may change. Before
  // every read below: autopay writes an expense and moves a balance, so the totals, the balance and
  // the recent rows show it, as Upcoming does. A failed match is logged there for its profile, and
  // the Dashboard shows the rest as it is.
  if (detailPids.length > 0) {
    await checkWritableBillPayments(c.env.DB, c.get('userId'), detailPids, localToday(c));
  }

  // Currency setting (kept for parity; not part of the response, matching Express).
  await db.first<{ value: string }>(
    c.env.DB,
    `SELECT value FROM settings WHERE key = ? AND (profile_id ${inClause.sql} OR profile_id IS NULL) ORDER BY profile_id DESC LIMIT 1`,
    'local_currency',
    inClause.param
  );

  const dateFrom = c.req.query('date_from');
  const dateTo = c.req.query('date_to');
  const allTime = c.req.query('all') === 'true';
  let startDate: string;
  let endDate: string;
  // "This month" and "today" on the person's calendar, not the Worker's UTC one.
  const now = localNow(c);
  const year = parseInt(c.req.query('year') || '') || now.getFullYear();
  const month = parseInt(c.req.query('month') || '') || now.getMonth() + 1;
  if (allTime) {
    startDate = '0000-01-01';
    endDate = '9999-12-31';
  } else if (dateFrom && dateTo) {
    startDate = dateFrom;
    endDate = dateTo;
  } else {
    startDate = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastDay = new Date(year, month, 0).getDate();
    endDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  }

  // A month is compared with the month before it. A range or all time is not compared with
  // anything: its totals cover the window, and the month before the window's first month is no
  // measure of change for them, so the deltas come back null and the Dashboard shows none.
  const windowed = allTime || Boolean(dateFrom && dateTo);

  // Previous month calculation: the month before, whole, which the net worth's change runs from
  // the end of.
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  const prevStartDate = `${prevYear}-${String(prevMonth).padStart(2, '0')}-01`;
  const prevLastDay = new Date(prevYear, prevMonth, 0).getDate();
  const prevEndDate = `${prevYear}-${String(prevMonth).padStart(2, '0')}-${String(prevLastDay).padStart(2, '0')}`;

  // What income and expenses are compared with (shared/periodComparison.ts): a month still running
  // with the same days of the month before, a finished one whole with whole, and a month that has
  // not started with nothing. It compared the days of a running month with all of the month before.
  const today = localToday(c);
  const comparison = windowed
    ? null
    : periodComparison('month', { from: startDate, to: endDate }, today);

  const netT = internalTransferNettingSql('t', pids);

  const monthly = await db.all<TypeTotalRow>(
    c.env.DB,
    `SELECT t.type, SUM(COALESCE(t.amount_local, t.amount)) as total, COUNT(*) as count
     FROM transactions t
     LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
     WHERE t.profile_id ${inClause.sql} AND t.date >= ? AND t.date <= ?${exclSql}${tagFilter.sql}${netT.clause}
     GROUP BY t.type`,
    inClause.param,
    startDate,
    endDate,
    ...tagFilter.params,
    ...netT.params
  );

  const summary = { income: 0, expense: 0, balance: 0 };
  for (const r of monthly) {
    if (r.type === 'income') summary.income = r.total ?? 0;
    else if (r.type === 'expense') summary.expense = r.total ?? 0;
    else if (r.type === 'transfer') summary.balance += r.total ?? 0;
  }

  const sums = async (from: string, to: string) => {
    const rows = await db.all<TypeTotalRow>(
      c.env.DB,
      `SELECT t.type, SUM(COALESCE(t.amount_local, t.amount)) as total
       FROM transactions t
       LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
       WHERE t.profile_id ${inClause.sql} AND t.date >= ? AND t.date <= ?${exclSql}${tagFilter.sql}${netT.clause}
       GROUP BY t.type`,
      inClause.param,
      from,
      to,
      ...tagFilter.params,
      ...netT.params
    );
    const out = { income: 0, expense: 0 };
    for (const r of rows) {
      if (r.type === 'income') out.income = r.total ?? 0;
      else if (r.type === 'expense') out.expense = r.total ?? 0;
    }
    return out;
  };

  // The days of this month that count for the change: to today while it runs, else all of it.
  const comparedNow =
    comparison && comparison.current.to < endDate
      ? await sums(comparison.current.from, comparison.current.to)
      : summary;
  const comparedBefore = comparison
    ? await sums(comparison.previous.from, comparison.previous.to)
    : null;

  const momIncomeDelta = comparedBefore ? comparedNow.income - comparedBefore.income : null;
  const momExpenseDelta = comparedBefore ? comparedNow.expense - comparedBefore.expense : null;

  const detailTagFilter = tagFilterClause(tagId, detailPids, 't');
  const recent =
    detailPids.length === 0
      ? []
      : await db.all(
          c.env.DB,
          `SELECT t.*, c.name as category_name, c.color as category_color, c.icon as category_icon FROM transactions t LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id WHERE t.profile_id ${detailInClause.sql} AND t.date >= ? AND t.date <= ?${detailTagFilter.sql} ORDER BY t.date DESC, t.id DESC LIMIT 10`,
          detailInClause.param,
          startDate,
          endDate,
          ...detailTagFilter.params
        );

  // Category breakdown for expenses.
  const expenseByCategory = await db.all(
    c.env.DB,
    `SELECT c.name as category_name, c.color as category_color, SUM(COALESCE(t.amount_local, t.amount)) as total FROM transactions t LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id WHERE t.profile_id ${inClause.sql} AND t.type = 'expense' AND t.date >= ? AND t.date <= ?${exclSql}${tagFilter.sql}${netT.clause} GROUP BY c.id, c.name, c.color ORDER BY total DESC`,
    inClause.param,
    startDate,
    endDate,
    ...tagFilter.params,
    ...netT.params
  );

  // Net worth (shared/netWorth.ts): the money accounts' balances, plus property, less what the
  // counted loans owe today. Without property or a counted loan it is the sum of the balances, as
  // it always was.
  const worth = await loadNetWorth(c.env.DB, pids, requestTimeZone(c), { history: true });
  const accounts: AccountRow[] = worth.accounts.filter((a) => isMoneyAccount(a.type));
  const parts = worth.book.on(today, moneyToday(accounts));
  const balance = parts.total;

  // The change under Net Worth: how far the balances it sums moved in the month, by the same rule
  // that computes each account's balance (shared/balanceAnchors.ts periodBalanceChange): anchors
  // reset the balance on their day, rows after the active anchor move it, and each transfer leg
  // counts on its own date. An account with no starting balance or date works back from its first
  // check. Rows for deleted accounts are left out.
  let momBalanceDelta: number | null = null;
  // A month that has not started has no change yet, the balances' included.
  if (!windowed && comparison) {
    if (accounts.length === 0) {
      momBalanceDelta = 0;
    } else {
      const anchors = await db.all<AnchorLike>(
        c.env.DB,
        `SELECT id, account_id, as_of_date, balance, source
           FROM account_anchors
          WHERE profile_id ${inClause.sql}
          ORDER BY as_of_date, id`,
        inClause.param
      );
      const anchorsMap = anchorsByAccount(anchors);
      const minAfter = periodBalanceLowerBound(accounts, anchorsMap, prevEndDate, endDate);
      const moved =
        minAfter === null
          ? await db.all<LedgerRow>(
              c.env.DB,
              `SELECT account_id, transfer_account_id, type, amount, amount_local, date, transfer_date
                 FROM transactions
                WHERE profile_id ${inClause.sql}
                  AND (date <= ? OR (transfer_date IS NOT NULL AND transfer_date != '' AND transfer_date <= ?))
                  AND (account_id IS NOT NULL OR transfer_account_id IS NOT NULL)`,
              inClause.param,
              endDate,
              endDate
            )
          : await db.all<LedgerRow>(
              c.env.DB,
              // By either half's day, each by its own index: an OR of the two reads every entry.
              `SELECT account_id, transfer_account_id, type, amount, amount_local, date, transfer_date
                 FROM transactions
                WHERE profile_id ${inClause.sql} AND date > ? AND date <= ?
                  AND (account_id IS NOT NULL OR transfer_account_id IS NOT NULL)
               UNION ALL
               SELECT account_id, transfer_account_id, type, amount, amount_local, date, transfer_date
                 FROM transactions
                WHERE profile_id ${inClause.sql} AND transfer_date > ? AND transfer_date <= ?
                  AND NOT (date > ? AND date <= ?)
                  AND (account_id IS NOT NULL OR transfer_account_id IS NOT NULL)`,
              inClause.param,
              minAfter,
              endDate,
              inClause.param,
              minAfter,
              endDate,
              minAfter,
              endDate
            );
      const effectsByAccount = new Map<number, RowEffect[]>();
      const owned = new Set(accounts.map((a) => a.id));
      for (const row of moved) {
        for (const effect of rowEffects(row)) {
          if (!owned.has(effect.accountId)) continue;
          const list = effectsByAccount.get(effect.accountId);
          if (list) list.push(effect);
          else effectsByAccount.set(effect.accountId, [effect]);
        }
      }
      let sum = 0;
      for (const acct of accounts) {
        sum += periodBalanceChange(
          anchorsMap.get(acct.id) ?? [],
          effectsByAccount.get(acct.id) ?? [],
          acct.starting_balance ?? 0,
          prevEndDate,
          endDate,
          acct.starting_date ?? null
        );
      }
      momBalanceDelta = toCents(sum);
    }
    // Property and loans by their own value on each end: an installment moves net worth by its
    // interest. The month's end is today while it runs, so a payment due later is not yet made.
    const endDay = endDate > today ? today : endDate;
    momBalanceDelta = toCents(
      momBalanceDelta + worth.book.beyondMoney(endDay) - worth.book.beyondMoney(prevEndDate)
    );
  }

  // Upcoming bills: the active ones that fall due from today through the next 30 days, by the one
  // rule for when a bill falls due next (shared/billSchedule.ts), five at most. It read the due date
  // a bill was saved with, which marking it paid never moves, so a monthly bill left the card for
  // good once that first date had passed; and it listed paused bills.
  // The charges paid their bills, and autopay recorded, at the top of this read.
  const bills =
    detailPids.length === 0
      ? []
      : await db.all<ScheduledBill & Record<string, unknown>>(
          c.env.DB,
          `SELECT b.*, p.name as profile_name FROM bills b LEFT JOIN profiles p ON b.profile_id = p.id WHERE b.profile_id ${detailInClause.sql}`,
          detailInClause.param
        );
  const upcomingBills = dueWithin(bills, localToday(c), 30).slice(0, 5);

  const dataScope = await queryDataScopeSummary(
    c.env.DB,
    pids,
    { startDate, endDate, tagId },
    includeExcluded
  );
  const peopleLoans = await computeProfilesPeopleLoansNetWorth(c.env.DB, c.get('userId'), pids);
  // The loans not answered yet, each with what it owes, for the profiles whose rows the caller
  // reads: a Totals only profile's count in the sums alone.
  const detailSet = new Set(detailPids);
  // Each names its profile, so the answer goes to the loan's own (X-Profile-Id).
  const unanswered = largestOwedFirst(
    worth.book
      .lines(today)
      .loans.map((line, i) => ({ ...line, profile_id: worth.loans[i]!.profile_id }))
      .filter((line) => line.status === 'unanswered' && detailSet.has(line.profile_id))
      .map(({ id, name, owed, profile_id }) => ({ id, name, owed, profile_id }))
  );

  return c.json({
    totalIncome: summary.income,
    totalExpenses: summary.expense,
    balance,
    netWorth: {
      money: parts.money,
      property: parts.property,
      loans: parts.loans,
      leftOut: parts.leftOut,
      unanswered,
    },
    incomeByCategory: [],
    expenseByCategory,
    recentTransactions: recent,
    upcomingBills,
    momIncomeDelta,
    momExpenseDelta,
    momBalanceDelta,
    // The days income and expenses were compared with, for the change line's label ("vs 1–14 Oct").
    comparedWith: comparison ? { ...comparison.previous, partial: comparison.partial } : null,
    ...(dataScope ? { dataScope } : {}),
    ...(peopleLoans ? { peopleLoans } : {}),
  });
});

// ── GET /api/dashboard/summary ────────────────────────────────────────────────
// Registered before nothing dynamic, but kept ordered with the rest for clarity.
dashboardRoutes.get('/api/dashboard/summary', requireAuth, async (c) => {
  const pids = await getSummaryProfileIds(c);
  const detailPids = await getDetailProfileIds(c);
  const inClause = db.inList(pids);
  const detailInClause = db.inList(detailPids);
  const includeExcluded = includeExcludedFromRequest(c);
  const exclSql = excludeCategorySql(includeExcluded, 'c');
  const tagId = tagIdFromRequest(c);
  const tagFilter = tagFilterClause(tagId, pids, 't');
  const year = c.req.query('year');
  const month = c.req.query('month');
  // Support both "YYYY-MM" format and just "MM".
  const monthPart = month ? (month.includes('-') ? month.split('-')[1] : month) : null;
  // NOTE: mirrors the Express code. `y` is a number when defaulted, a string when it comes from
  // the query; `m` (monthPart) is a string, so the previous-period comparisons below behave
  // loosely. The current period is worked out on numbers: the Express `m + 1` concatenated, so
  // month=3 ended on '2025-31-01' and counted every later month of the year as March.
  const y: number | string = year || localNow(c).getFullYear();
  const m: string | null = monthPart;
  const yNum = Number(y);
  const mNum = m ? parseInt(m, 10) : NaN;
  let startDate: string;
  let endDate: string;

  if (m) {
    // Specific month.
    startDate = `${y}-${String(m).padStart(2, '0')}-01`;
    const nextM = mNum === 12 ? 1 : mNum + 1;
    const nextY = mNum === 12 ? yNum + 1 : yNum;
    endDate = `${nextY}-${String(nextM).padStart(2, '0')}-01`;
  } else {
    // Full year.
    startDate = `${y}-01-01`;
    endDate = `${yNum + 1}-01-01`;
  }

  const netT = internalTransferNettingSql('t', pids);
  const monthly = await db.all<TypeTotalRow>(
    c.env.DB,
    `
    SELECT t.type, SUM(COALESCE(t.amount_local, t.amount)) as total, COUNT(*) as count
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
    WHERE t.profile_id ${inClause.sql} AND t.date >= ? AND t.date < ?${exclSql}${tagFilter.sql}${netT.clause}
    GROUP BY t.type
    `,
    inClause.param,
    startDate,
    endDate,
    ...tagFilter.params,
    ...netT.params
  );

  const summary = { income: 0, expense: 0, transfer: 0, balance: 0 };
  for (const r of monthly) {
    if (r.type === 'income') summary.income = r.total ?? 0;
    else if (r.type === 'expense') summary.expense = r.total ?? 0;
    else if (r.type === 'transfer') summary.transfer = r.total ?? 0;
  }
  summary.balance = summary.income - summary.expense;

  const detailTagFilter = tagFilterClause(tagId, detailPids, 't');
  const recent =
    detailPids.length === 0
      ? []
      : await db.all(
          c.env.DB,
          `
    SELECT t.*, c.name as category_name, c.color as category_color, c.icon as category_icon
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
    WHERE t.profile_id ${detailInClause.sql} AND t.date >= ? AND t.date < ?${detailTagFilter.sql}
    ORDER BY t.date DESC, t.id DESC
    LIMIT 10
    `,
          detailInClause.param,
          startDate,
          endDate,
          ...detailTagFilter.params
        );

  const yearStart = `${y}-01-01`;
  const ytd = await db.all<TypeTotalRow>(
    c.env.DB,
    `
    SELECT t.type, SUM(COALESCE(t.amount_local, t.amount)) as total
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
    WHERE t.profile_id ${inClause.sql} AND t.date >= ?${exclSql}${tagFilter.sql}${netT.clause}
    GROUP BY t.type
    `,
    inClause.param,
    yearStart,
    ...tagFilter.params,
    ...netT.params
  );
  const ytdSummary: { income: number; expense: number; net?: number } = { income: 0, expense: 0 };
  for (const r of ytd) {
    if (r.type === 'income') ytdSummary.income = r.total ?? 0;
    else if (r.type === 'expense') ytdSummary.expense = r.total ?? 0;
  }
  ytdSummary.net = ytdSummary.income - ytdSummary.expense;

  // What the period is compared with (shared/periodComparison.ts), as /api/dashboard does: a
  // month or year still running with the same days of the one before, a finished one whole, one
  // that has not started with nothing (an empty prevSummary). It compared the days of a running
  // month with all of the month before, and a year to date with the whole year before.
  const comparison = periodComparison(
    m ? 'month' : 'year',
    { from: startDate, to: addDays(endDate, -1) },
    localToday(c)
  );
  // Exclusive end, as the queries here read it.
  const prevStartDate = comparison?.previous.from ?? startDate;
  const prevEndDate = comparison ? addDays(comparison.previous.to, 1) : startDate;

  const prevMonthly = await db.all<TypeTotalRow>(
    c.env.DB,
    `SELECT t.type, SUM(COALESCE(t.amount_local, t.amount)) as total
     FROM transactions t
     LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
     WHERE t.profile_id ${inClause.sql} AND t.date >= ? AND t.date < ?${exclSql}${tagFilter.sql}${netT.clause}
     GROUP BY t.type`,
    inClause.param,
    prevStartDate,
    prevEndDate,
    ...tagFilter.params,
    ...netT.params
  );
  const prevSummary = { income: 0, expense: 0 };
  for (const r of prevMonthly) {
    if (r.type === 'income') prevSummary.income = r.total ?? 0;
    else if (r.type === 'expense') prevSummary.expense = r.total ?? 0;
  }

  // Currency setting.
  const currencyRows = await db.all<{ value: string }>(
    c.env.DB,
    `SELECT value FROM settings WHERE key = ? AND (profile_id ${inClause.sql} OR profile_id IS NULL) ORDER BY profile_id DESC LIMIT 1`,
    'local_currency',
    inClause.param
  );
  const currency = currencyRows.length ? currencyRows[0]!.value : 'EUR';

  const dataScope = await queryDataScopeSummary(
    c.env.DB,
    pids,
    { startDate, endDate, exclusiveEnd: true, tagId },
    includeExcluded
  );

  return c.json({
    summary,
    prevSummary,
    recent,
    ytd: ytdSummary,
    month: m ? `${y}-${String(m).padStart(2, '0')}` : y,
    comparedWith: comparison ? { ...comparison.previous, partial: comparison.partial } : null,
    currency,
    ...(dataScope ? { dataScope } : {}),
  });
});

/** A `from`/`to` pair of ISO dates in the query, in order; null when either is missing or junk. */
function chartWindowFromRequest(c: Context<AppEnv>): { from: string; to: string } | null {
  return dateWindow(c.req.query('from'), c.req.query('to'));
}

// ── GET /api/dashboard/charts ─────────────────────────────────────────────────
dashboardRoutes.get('/api/dashboard/charts', requireAuth, async (c) => {
  const pids = await getSummaryProfileIds(c);
  const inClause = db.inList(pids);
  const includeExcluded = includeExcludedFromRequest(c);
  const exclSql = excludeCategorySql(includeExcluded, 'c');
  const tagId = tagIdFromRequest(c);
  const tagFilter = tagFilterClause(tagId, pids, 't');
  const months = c.req.query('months') ?? '12';
  // Ends today on the person's calendar (see /api/stats/monthly), from the 1st of the first month,
  // as /api/stats/monthly and local-first count it. The period a chart shows (the Dashboard's
  // chartWindow) replaces the months up to today: with 2025 picked, the bars are 2025's.
  const window = chartWindowFromRequest(c);
  const startStr = window?.from ?? localMonthsBack(c, months);
  const endStr = window?.to ?? localToday(c);

  const netT = internalTransferNettingSql('t', pids);
  const monthly = await db.all<{ month: string; type: string | null; total: number | null }>(
    c.env.DB,
    `
    SELECT strftime('%Y-%m', t.date) as month, t.type, SUM(COALESCE(t.amount_local, t.amount)) as total
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
    WHERE t.profile_id ${inClause.sql} AND t.date >= ? AND t.date <= ? AND t.type IN ('income', 'expense')${exclSql}${tagFilter.sql}${netT.clause}
    GROUP BY month, t.type
    ORDER BY month
    `,
    inClause.param,
    startStr,
    endStr,
    ...tagFilter.params,
    ...netT.params
  );

  // A bar for every month of the window, those with no rows too: only months with rows came back,
  // so an empty month was skipped and the bars ended at the last month that had any, a month that
  // has not started included.
  const monthlyMap: Record<
    string,
    { month: string; income: number; expense: number; cumulative?: number }
  > = {};
  for (const month of monthsSpanned(startStr, endStr)) {
    monthlyMap[month] = { month, income: 0, expense: 0 };
  }
  for (const r of monthly) {
    if (!monthlyMap[r.month]) monthlyMap[r.month] = { month: r.month, income: 0, expense: 0 };
    if (r.type === 'income') monthlyMap[r.month]!.income = r.total ?? 0;
    if (r.type === 'expense') monthlyMap[r.month]!.expense = r.total ?? 0;
  }

  const cashFlow = Object.values(monthlyMap);
  let running = 0;
  for (const row of cashFlow) {
    running += row.income - row.expense;
    row.cumulative = running;
  }

  // Currency setting.
  const currencyRows = await db.all<{ value: string }>(
    c.env.DB,
    `SELECT value FROM settings WHERE key = ? AND (profile_id ${inClause.sql} OR profile_id IS NULL) ORDER BY profile_id DESC LIMIT 1`,
    'local_currency',
    inClause.param
  );
  const currency = currencyRows.length ? currencyRows[0]!.value : 'EUR';

  const dataScope = await queryDataScopeSummary(
    c.env.DB,
    pids,
    { startDate: startStr, endDate: endStr, tagId },
    includeExcluded
  );

  return c.json({
    monthly: Object.values(monthlyMap),
    cashFlow,
    currency,
    ...(dataScope ? { dataScope } : {}),
  });
});

/**
 * The first of the last `months` months that hold an income or an expense, as 'YYYY-MM', or ''
 * when nothing does. It steps back a month at a time by the date index, so it reads a few rows
 * per month and none of the entries in between.
 */
async function firstOfLastMonths(
  d1: D1Database,
  pids: readonly number[],
  months: number
): Promise<string> {
  const net = internalTransferNettingSql('t', pids);
  const row = await db.first<{ first: string | null }>(
    d1,
    `WITH RECURSIVE back(month, n) AS (
       SELECT '9999-99', 0
       UNION ALL
       SELECT (SELECT substr(MAX(day), 1, 7) FROM (
                 SELECT (SELECT t.date FROM transactions t
                          WHERE t.profile_id = p.value AND t.type = k.value
                            AND t.date < back.month${net.clause}
                          ORDER BY t.date DESC LIMIT 1) AS day
                   FROM json_each(?) p, json_each('["income","expense"]') k)),
              n + 1
         FROM back WHERE n < ? AND month IS NOT NULL)
     SELECT MIN(month) AS first FROM back WHERE n > 0`,
    ...net.params,
    JSON.stringify(pids),
    months
  );
  return row?.first ?? '';
}

/** `months` as a request gives it: null when it isn't there, refused when it is no count. */
function monthsFromRequest(c: Context<AppEnv>): number | null {
  const asked = c.req.query('months');
  if (asked === undefined) return null;
  const months = Number(asked);
  if (!Number.isInteger(months) || months < 1) {
    throw new HttpError(400, 'months must be a number of months');
  }
  return months;
}

// ── GET /api/dashboard/net-worth ──────────────────────────────────────────────
// `months`: how many of the timeline's months to answer, counted back from the latest one with
// entries. The Dashboard draws twelve. Without it the timeline goes back to the first entry.
dashboardRoutes.get('/api/dashboard/net-worth', requireAuth, async (c) => {
  const pids = await getSummaryProfileIds(c);
  const detailPids = await getDetailProfileIds(c);
  const inClause = db.inList(pids);
  const detailSet = new Set(detailPids);

  // Net worth and its parts (shared/netWorth.ts) across summaryPids; individual rows, accounts,
  // properties and loans alike, only for detailPids.
  const today = localToday(c);
  // `parts=1`: the parts and the rows alone, for Accounts and a loan's form. No timeline, no
  // property history and no transaction is read; every figure is the full answer's.
  const partsOnly = c.req.query('parts') === '1';
  const worth = await loadNetWorth(c.env.DB, pids, requestTimeZone(c), { history: !partsOnly });
  const money = moneyToday(worth.accounts);
  const parts = worth.book.on(today, money);
  const accounts = worth.accounts
    .filter((a) => detailSet.has(a.profile_id))
    .map(({ id, name, type, currency, balance, in_net_worth, profile_id }) => ({
      id,
      name,
      type,
      currency,
      balance,
      in_net_worth,
      profile_id,
    }));
  const lines = worth.book.lines(today);
  const detailAccounts = new Set(accounts.map((a) => a.id));
  const propertyLines = lines.properties.filter((line) => detailAccounts.has(line.id));
  // Each names its profile: a change to it, or a home for it, goes to that profile.
  const loanLines = largestOwedFirst(
    lines.loans
      .map((line, i) => ({ ...line, profile_id: worth.loans[i]!.profile_id }))
      .filter((line) => detailSet.has(line.profile_id))
  );
  const answer = {
    totalNetWorth: parts.total,
    money: parts.money,
    property: parts.property,
    loans: parts.loans,
    leftOut: parts.leftOut,
    accounts,
    propertyLines,
    loanLines,
    asksForHome: lines.asksForHome,
  };
  if (partsOnly) return c.json({ ...answer, timeline: [] });

  // Monthly net flow (income - expense). The balance is walked back from today's, so the months
  // before the first one answered change nothing in it and are not read.
  const months = monthsFromRequest(c);
  const since = months === null ? '' : await firstOfLastMonths(c.env.DB, pids, months);
  const net = internalTransferNettingSql('', pids);
  const monthly = await db.all<{ month: string; type: string | null; total: number | null }>(
    c.env.DB,
    `
    SELECT strftime('%Y-%m', date) as month, type, SUM(COALESCE(amount_local, amount)) as total
    FROM transactions
    WHERE profile_id ${inClause.sql} AND type IN ('income', 'expense') AND date >= ?${net.clause}
    GROUP BY month, type
    ORDER BY month
    `,
    inClause.param,
    since,
    ...net.params
  );

  const monthlyMap: Record<string, { month: string; net: number }> = {};
  for (const r of monthly) {
    if (!monthlyMap[r.month]) monthlyMap[r.month] = { month: r.month, net: 0 };
    if (r.type === 'income') monthlyMap[r.month]!.net += r.total ?? 0;
    if (r.type === 'expense') monthlyMap[r.month]!.net -= r.total ?? 0;
  }

  // Build the timeline, oldest month first, with a running total.
  const timeline: { month: string; balance: number; netChange: number }[] = [];
  const sortedMonths = Object.keys(monthlyMap).sort();
  if (sortedMonths.length > 0) {
    const totalNet = Object.values(monthlyMap).reduce((s, mm) => s + mm.net, 0);
    // Only money is walked back through the entries: opening = the money accounts now - the net
    // accumulated. Property and loans add their own value at each month's end.
    const opening = money - totalNet;

    let balance = opening;
    for (const mm of sortedMonths) {
      balance += monthlyMap[mm]!.net;
      const beyond = worth.book.beyondMoney(monthPointDay(mm, today));
      timeline.push({
        month: mm,
        balance: Math.round((balance + beyond) * 100) / 100,
        netChange: Math.round(monthlyMap[mm]!.net * 100) / 100,
      });
    }
  }

  const peopleLoans = await computeProfilesPeopleLoansNetWorth(c.env.DB, c.get('userId'), pids);

  return c.json({
    ...answer,
    timeline,
    ...(peopleLoans ? { peopleLoans } : {}),
  });
});
