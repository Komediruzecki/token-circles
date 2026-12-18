import type { Env } from './index';
import { notWaitingForConfirmLinkSql } from './auth';
import * as db from './db';
import { sendMail } from './email';
import { planHasFeature, planLimit } from './plans';
import { normalizedTransactionAmountSql } from './transaction-amount';
import {
  BRAND,
  renderBillsReminder,
  renderBudgetAlert,
  renderSpendingReport,
} from './emailTemplates';
import type { MailOrigins, MissedBillRow, RenderedEmail, UpcomingBillRow } from './emailTemplates';
import { DEFAULT_ABOUT_ORIGIN } from '../../shared/articles';
import { comingUp, type ScheduledBill } from '../../shared/billSchedule';
import { checkBillPayments } from './billMatching';
import { calendarDateIn, isTimeZone } from '../../shared/calendarDate';
import { missedPayments } from './billMissed';
import { missedQuestion } from '../../shared/billMissedCopy';

// Reminder emails (budget alerts + spending reports + upcoming bills), ported from
// backend/services/reminderService.js to async D1. The data queries stay faithful to the
// originals; the HTML now comes from the shared branded renderers (emailTemplates.ts).
// Gating requires the user's PLAN to include emailReminders (plans.ts). Per-type
// preferences live in `settings` (email_notifications + email_budget_alerts /
// email_spending_report / email_bills_reminders) on the user's primary profile.

// The unsubscribe endpoint lives on the API worker, NOT the SPA host — a link to
// the app origin lands on the static-asset fallback and never unsubscribes anyone.
// The app origin of THIS deployment — mail assets (logo, engraved art) load from
// here so a dev-sent mail never depends on a prod release shipping the asset.
export function appOrigin(env: Env): string {
  return env.CORS_ORIGIN || env.APP_ORIGINS?.split(',')[0] || 'https://tokencircles.com';
}

/**
 * The about site THIS deployment's mails link to: the footer's About, Terms and Privacy, and the
 * articles (shared/articles.ts). Dev names its own (wrangler.jsonc env.dev ABOUT_ORIGIN);
 * production's when unset.
 */
export function aboutOrigin(env: Env): string {
  return env.ABOUT_ORIGIN || DEFAULT_ABOUT_ORIGIN;
}

/** Where THIS deployment's mails link and load their art from (emailTemplates.ts MailOrigins). */
export function mailOriginsOf(env: Env): MailOrigins {
  const app = appOrigin(env);
  return { appUrl: app, aboutUrl: aboutOrigin(env), assetOrigin: app };
}

export function unsubscribeUrl(unsubToken: string | null, env: Env): string | null {
  const apiBase = env.API_PUBLIC_ORIGIN || env.CORS_ORIGIN || env.APP_ORIGINS?.split(',')[0] || '';
  return unsubToken && apiBase
    ? `${apiBase}/api/notifications/unsubscribe?token=${unsubToken}`
    : null;
}

// Reminder amounts render in the profile's display currency (settings.currency,
// written by the app's Settings page); EUR is the app-wide default.
async function profileCurrency(env: Env, profileId: number): Promise<string> {
  const row = await db.first<{ value: string }>(
    env.DB,
    "SELECT value FROM settings WHERE key = 'currency' AND profile_id = ?",
    profileId
  );
  return row?.value && /^[A-Za-z]{3}$/.test(row.value) ? row.value.toUpperCase() : 'EUR';
}

async function notifEnabled(env: Env, profileId: number, key: string): Promise<boolean> {
  const row = await db.first<{ value: string }>(
    env.DB,
    'SELECT value FROM settings WHERE key = ? AND profile_id = ?',
    key,
    profileId
  );
  return row?.value === 'true';
}
async function profileIdsForUser(env: Env, userId: number): Promise<number[]> {
  const rows = await db.all<{ id: number }>(
    env.DB,
    'SELECT id FROM profiles WHERE user_id = ? ORDER BY id',
    userId
  );
  return rows.map((r) => r.id);
}

export interface UserRow {
  id: number;
  email: string;
  plan: string | null;
  notifications_unsubscribed: number | null;
  unsubscribe_token: string | null;
  /** The zone the app last sent (local-date.ts rememberTimeZone), or none. */
  time_zone?: string | null;
}

// Lazily mint a per-user unsubscribe token (used in email footers) and persist it. One statement
// keeps whichever token is stored first: two runs that both read no token (a cron that fires twice)
// would otherwise each write their own, and the mail that went out could carry the one that lost.
export async function ensureUnsubToken(
  env: Env,
  u: Pick<UserRow, 'id' | 'unsubscribe_token'>
): Promise<string> {
  if (u.unsubscribe_token) return u.unsubscribe_token;
  // db.first retries on a lost connection, possibly after the write committed: the COALESCE keeps
  // that safe, so never let this statement replace a stored token.
  const row = await db.first<{ unsubscribe_token: string }>(
    env.DB,
    'UPDATE users SET unsubscribe_token = COALESCE(unsubscribe_token, ?) WHERE id = ? RETURNING unsubscribe_token',
    crypto.randomUUID(),
    u.id
  );
  if (!row) throw new Error(`no user ${u.id} to give an unsubscribe token`);
  u.unsubscribe_token = row.unsubscribe_token;
  return row.unsubscribe_token;
}

// ── Budget alerts ────────────────────────────────────────────────────────────
interface BudgetAlert {
  categoryName: string;
  categoryColor: string;
  budgetAmount: number;
  spent: number;
  percentage: number;
  status: 'over' | 'warning';
}

async function getBudgetAlerts(
  env: Env,
  profileId: number,
  threshold = 80,
  asOf?: Date
): Promise<BudgetAlert[]> {
  const now = asOf ?? new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0];
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString().split('T')[0];
  // The month's budgets are the ones that start in it, as the Budgets page reads them
  // (routes/budgets.ts, D13). Every month has its own row, so `end_date IS NULL OR end_date >= ?`
  // read every budget the category ever had, each against this month's spending.
  const budgets = await db.all<{
    category_id: number | null;
    amount: number;
    category_name: string | null;
    category_color: string | null;
  }>(
    env.DB,
    `SELECT b.category_id, b.amount, c.name as category_name, c.color as category_color
     FROM budgets b LEFT JOIN categories c ON b.category_id = c.id AND c.profile_id = b.profile_id
     WHERE b.profile_id = ? AND b.start_date >= ? AND b.start_date < ?`,
    profileId,
    monthStart,
    monthEnd
  );
  const spentRows = await db.all<{ category_id: number | null; total: number }>(
    env.DB,
    `SELECT category_id, SUM(COALESCE(amount_local, amount)) as total FROM transactions
     WHERE profile_id = ? AND type = 'expense' AND date >= ? AND date < ? GROUP BY category_id`,
    profileId,
    monthStart,
    monthEnd
  );
  const spentMap = new Map<number | null, number>();
  for (const r of spentRows) spentMap.set(r.category_id, Math.abs(r.total));

  const alerts: BudgetAlert[] = [];
  for (const b of budgets) {
    const spent = spentMap.get(b.category_id) || 0;
    const percentage = b.amount > 0 ? Math.round((spent / b.amount) * 100) : 0;
    if (percentage >= threshold) {
      alerts.push({
        categoryName: b.category_name || 'Uncategorized',
        categoryColor: b.category_color || '#6b7280',
        budgetAmount: b.amount,
        spent,
        percentage,
        status: percentage > 100 ? 'over' : 'warning',
      });
    }
  }
  return alerts.sort((a, b) => b.percentage - a.percentage);
}

// ── Spending report ──────────────────────────────────────────────────────────
async function getSpendingReport(env: Env, profileId: number, asOf?: Date) {
  const now = asOf ?? new Date();
  const endDate = now.toISOString().split('T')[0];
  const lastDayOfPrevMonth = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
  const day = Math.min(now.getDate(), lastDayOfPrevMonth);
  const startDate = new Date(now.getFullYear(), now.getMonth() - 1, day)
    .toISOString()
    .split('T')[0];
  const amountSql = normalizedTransactionAmountSql();
  const aliasedAmountSql = normalizedTransactionAmountSql('t');

  const income =
    (
      await db.first<{ total: number }>(
        env.DB,
        `SELECT COALESCE(SUM(${amountSql}),0) as total FROM transactions WHERE profile_id = ? AND type='income' AND date >= ? AND date <= ?`,
        profileId,
        startDate,
        endDate
      )
    )?.total || 0;
  const expenses =
    (
      await db.first<{ total: number }>(
        env.DB,
        `SELECT COALESCE(SUM(${amountSql}),0) as total FROM transactions WHERE profile_id = ? AND type='expense' AND date >= ? AND date <= ?`,
        profileId,
        startDate,
        endDate
      )
    )?.total || 0;
  const categoryBreakdown = await db.all<{
    name: string | null;
    color: string | null;
    total: number;
  }>(
    env.DB,
    `SELECT c.name, c.color, SUM(${aliasedAmountSql}) as total FROM transactions t
     LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
     WHERE t.profile_id = ? AND t.type='expense' AND t.date >= ? AND t.date <= ?
     GROUP BY c.id ORDER BY total DESC LIMIT 5`,
    profileId,
    startDate,
    endDate
  );
  const txCount =
    (
      await db.first<{ c: number }>(
        env.DB,
        `SELECT COUNT(*) as c FROM transactions WHERE profile_id = ? AND date >= ? AND date <= ?`,
        profileId,
        startDate,
        endDate
      )
    )?.c || 0;
  return {
    totalIncome: income,
    totalExpenses: expenses,
    netBalance: income - expenses,
    categoryBreakdown,
    transactionCount: txCount,
    startDate,
    endDate,
  };
}

// ── Per-user senders (plan + preference gated) ───────────────────────────────
function eligible(u: UserRow): boolean {
  return !!u.email && !u.notifications_unsubscribed && planHasFeature(u.plan, 'emailReminders');
}

// Monthly outbound-email quota (plans.ts remindersPerMonth; null = unlimited), tracked per
// user/month in reminder_sends. Check before sending, record on success.
async function withinQuota(env: Env, u: UserRow): Promise<boolean> {
  const limit = planLimit(u.plan, 'remindersPerMonth');
  if (limit === null) return true; // unlimited
  if (limit <= 0) return false;
  const ym = new Date().toISOString().slice(0, 7);
  const row = await db.first<{ count: number }>(
    env.DB,
    'SELECT count FROM reminder_sends WHERE user_id = ? AND year_month = ?',
    u.id,
    ym
  );
  return (row?.count ?? 0) < limit;
}
async function recordSend(env: Env, userId: number): Promise<void> {
  const ym = new Date().toISOString().slice(0, 7);
  await db.run(
    env.DB,
    'INSERT INTO reminder_sends (user_id, year_month, count) VALUES (?, ?, 1) ON CONFLICT(user_id, year_month) DO UPDATE SET count = count + 1',
    userId,
    ym
  );
}

// Atomically claim a one-time send slot for (user, key). Returns true only on the FIRST claim;
// a re-fired cron (or an over-matching schedule) gets false and skips the send, so the same
// report is never emailed twice for the same period. See migration 0007 (reminder_dedup).
async function claimReminderSlot(env: Env, userId: number, key: string): Promise<boolean> {
  const res = await db.run(
    env.DB,
    'INSERT INTO reminder_dedup (user_id, dedup_key) VALUES (?, ?) ON CONFLICT(user_id, dedup_key) DO NOTHING',
    userId,
    key
  );
  return (res.meta.changes ?? 0) > 0;
}

// Half-month period key for the spending report (fires on the 1st and 15th → H1 / H2).
function reportPeriodKey(): string {
  const now = new Date();
  return `report:${now.toISOString().slice(0, 7)}-H${now.getUTCDate() < 15 ? 1 : 2}`;
}

// Roll back a previously-claimed dedup slot (used when the send fails, so a transient error doesn't
// suppress that period's email until the next period).
async function releaseReminderSlot(env: Env, userId: number, key: string): Promise<void> {
  await db.run(
    env.DB,
    'DELETE FROM reminder_dedup WHERE user_id = ? AND dedup_key = ?',
    userId,
    key
  );
}

// Send an already-claimed reminder. Returns true only if it actually went out; on any failure (a
// Resend error or a thrown network error) it releases the dedup slot so the next cron fire retries
// instead of permanently skipping this period. Claim-before-send still prevents double-sends.
async function sendClaimed(
  env: Env,
  userId: number,
  dedupKey: string,
  to: string,
  mail: RenderedEmail
): Promise<boolean> {
  let sent = false;
  try {
    sent = (
      await sendMail(env, to, mail.subject, mail.html, {
        text: mail.text,
        listUnsubscribe: mail.listUnsubscribe,
      })
    ).sent;
  } catch {
    sent = false;
  }
  if (!sent) await releaseReminderSlot(env, userId, dedupKey);
  return sent;
}

export async function sendBudgetAlertsForUser(env: Env, u: UserRow): Promise<boolean> {
  if (!eligible(u)) return false;
  const pids = await profileIdsForUser(env, u.id);
  if (pids.length === 0) return false;
  if (!(await notifEnabled(env, pids[0], 'email_notifications'))) return false;
  if (!(await notifEnabled(env, pids[0], 'email_budget_alerts'))) return false;

  const all: BudgetAlert[] = [];
  for (const pid of pids) all.push(...(await getBudgetAlerts(env, pid)));
  const seen = new Set<string>();
  const deduped = all
    .sort((a, b) => b.percentage - a.percentage)
    .filter((a) => (seen.has(a.categoryName) ? false : seen.add(a.categoryName) && true));
  const mail = renderBudgetAlert({
    alerts: deduped,
    currency: await profileCurrency(env, pids[0]),
    unsubUrl: unsubscribeUrl(await ensureUnsubToken(env, u), env),
    ...mailOriginsOf(env),
  });
  if (!mail) return false;
  if (!(await withinQuota(env, u))) return false;
  // Idempotent per calendar day so a same-day cron re-fire can't double-send. sendClaimed rolls the
  // claim back if the send fails, so a transient error doesn't suppress today's alert.
  const dedupKey = `budget:${new Date().toISOString().slice(0, 10)}`;
  if (!(await claimReminderSlot(env, u.id, dedupKey))) return false;
  if (!(await sendClaimed(env, u.id, dedupKey, u.email, mail))) return false;
  await recordSend(env, u.id);
  return true;
}

export async function sendSpendingReportForUser(env: Env, u: UserRow): Promise<boolean> {
  if (!eligible(u)) return false;
  const pids = await profileIdsForUser(env, u.id);
  if (pids.length === 0) return false;
  if (!(await notifEnabled(env, pids[0], 'email_notifications'))) return false;
  if (!(await notifEnabled(env, pids[0], 'email_spending_report'))) return false;

  const unsubUrl = unsubscribeUrl(await ensureUnsubToken(env, u), env);
  const periodKey = reportPeriodKey();
  for (const pid of pids) {
    const report = await getSpendingReport(env, pid);
    const mail = renderSpendingReport({
      report,
      currency: await profileCurrency(env, pid),
      unsubUrl,
      ...mailOriginsOf(env),
    });
    if (mail) {
      if (!(await withinQuota(env, u))) return false;
      // Idempotent per half-month period so a re-fired cron can't email the same report twice.
      if (!(await claimReminderSlot(env, u.id, periodKey))) return false;
      if (!(await sendClaimed(env, u.id, periodKey, u.email, mail))) return false;
      await recordSend(env, u.id);
      return true;
    }
  }
  return false;
}

// ── Upcoming bills (ported from the legacy bills reminder that never made it to the worker) ──
// The bills the Bills page calls overdue or due within a week (shared/billSchedule.ts), on the date
// of `asOf`: the person's for a preview, the UTC one for the scheduled send. A bill's stored due
// date is its first, and paying never moves it, so reading that listed every bill set up before
// today as overdue, paid or not, on the date it was set up with.
//
// Missed payments join them (shared/billMissed.ts): a date gone by with no payment once its grace
// has run out and the import has reached it, with the question the Bills page asks. A missed bill
// is listed there, not again as overdue. Bills of type `bill` (loan payments are bills too); with
// `subscriptions` on (the person's opt-in, email_bills_subscriptions), subscriptions as well.
interface BillsMail {
  upcoming: UpcomingBillRow[];
  missed: MissedBillRow[];
}

async function getUpcomingBills(
  env: Env,
  profileId: number,
  subscriptions: boolean,
  asOf?: Date,
  personsDay?: string
): Promise<BillsMail> {
  const bills = await db.all<
    ScheduledBill & {
      id: number;
      profile_id: number;
      name: string;
      amount: number;
      type: string | null;
      account_id: number | null;
      created_at: string | null;
    }
  >(
    env.DB,
    `SELECT id, profile_id, name, amount, frequency, day_of_month, due_date, last_paid_date,
            is_active, type, account_id, created_at, autopay, autopay_through, resumed_on
       FROM bills
      WHERE profile_id = ? AND is_active = 1
        AND (type = 'bill' ${subscriptions ? "OR type = 'subscription'" : ''})`,
    profileId
  );
  const today = (asOf ?? new Date()).toISOString().slice(0, 10);
  // Missed payments on the date the matcher just ran on: the person's, when the send knows it.
  const missedDay = personsDay ?? today;
  const missedOf = await missedPayments(env.DB, bills, missedDay);
  const missed: MissedBillRow[] = [];
  for (const bill of bills) {
    const answer = missedOf.get(bill.id);
    if (answer?.state !== 'missed') continue;
    missed.push({
      name: bill.name,
      amount: bill.amount,
      occurrence: answer.occurrence,
      question: missedQuestion(bill, answer, missedDay),
    });
  }
  const upcoming = comingUp(bills, today)
    .filter((bill) => {
      // A bill whose missed date is the one it is due on is asked about, not listed again; one
      // missed last month is still reminded of this month's date.
      const missed = missedOf.get(bill.id);
      const asked = missed?.state === 'missed' && missed.occurrence === bill.next_due_date;
      return bill.days_until <= 7 && !asked;
    })
    .map((bill) => ({
      name: bill.name,
      amount: bill.amount,
      due_date: bill.next_due_date,
      daysUntilDue: bill.days_until,
      overdue: bill.is_overdue,
    }));
  return { upcoming, missed };
}

/** Every profile's upcoming and missed bills in one mail's worth, the soonest and oldest first. */
async function billsMailOf(
  env: Env,
  pids: readonly number[],
  subscriptions: boolean,
  asOf?: Date,
  personsDay?: string
): Promise<BillsMail> {
  const all: BillsMail = { upcoming: [], missed: [] };
  for (const pid of pids) {
    const mail = await getUpcomingBills(env, pid, subscriptions, asOf, personsDay);
    all.upcoming.push(...mail.upcoming);
    all.missed.push(...mail.missed);
  }
  all.upcoming.sort((a, b) => a.daysUntilDue - b.daysUntilDue);
  all.missed.sort((a, b) => a.occurrence.localeCompare(b.occurrence));
  return all;
}

export async function sendBillsRemindersForUser(env: Env, u: UserRow): Promise<boolean> {
  if (!eligible(u)) return false;
  const pids = await profileIdsForUser(env, u.id);
  if (pids.length === 0) return false;
  if (!(await notifEnabled(env, pids[0], 'email_notifications'))) return false;
  if (!(await notifEnabled(env, pids[0], 'email_bills_reminders'))) return false;

  // The charges imported since the person last opened the app pay their bills first, so the mail
  // never reminds them of a bill their bank has already paid. Their own profiles: they may change
  // each one. Only for a person the mail goes to, as each run spends D1 queries from the cron's
  // budget. On the person's date, in the zone the app last sent, so autopay records what is due on
  // their calendar; UTC's without one.
  const today = calendarDateIn(isTimeZone(u.time_zone) ? u.time_zone : 'UTC');
  for (const pid of pids) {
    try {
      await checkBillPayments(env.DB, pid, today, { start: isTimeZone(u.time_zone) });
    } catch (e) {
      // A failed match leaves the bills as they were: the reminder still goes.
      console.error(
        `[reminder] bill payments match failed for profile ${pid}:`,
        (e as Error).message
      );
    }
  }
  const subscriptions = await notifEnabled(env, pids[0], 'email_bills_subscriptions');
  const { upcoming, missed } = await billsMailOf(env, pids, subscriptions, undefined, today);
  const mail = renderBillsReminder({
    bills: upcoming,
    missed,
    currency: await profileCurrency(env, pids[0]),
    unsubUrl: unsubscribeUrl(await ensureUnsubToken(env, u), env),
    ...mailOriginsOf(env),
  });
  if (!mail) return false;
  if (!(await withinQuota(env, u))) return false;
  // Idempotent per calendar day: the daily cron re-firing can't double-send.
  const dedupKey = `bills:${new Date().toISOString().slice(0, 10)}`;
  if (!(await claimReminderSlot(env, u.id, dedupKey))) return false;
  if (!(await sendClaimed(env, u.id, dedupKey, u.email, mail))) return false;
  await recordSend(env, u.id);
  return true;
}

/**
 * Compose the REAL reminder email for a user without any of the sending guards
 * (prefs, quota, per-period dedup slots) — used by the test-email endpoint so the
 * actual layouts can be previewed on demand from Settings. Budget alerts use a
 * threshold of 0 here so the preview has content even when nothing is over 80%.
 * Returns null when the user's data produces no content at all.
 *
 * `now` is the requester's wall clock (local-date.ts localNow), so "today" and "this month"
 * are theirs. The scheduled sends have no requester and stay on UTC: they fire between 08:00
 * and 10:00 UTC, when only zones from UTC-9 westward are still on the previous day.
 */
export async function composeReminderPreview(
  env: Env,
  userId: number,
  type: 'budget' | 'spending' | 'bills',
  now: Date = new Date()
): Promise<RenderedEmail | null> {
  const u = await db.first<UserRow>(
    env.DB,
    'SELECT id, email, plan, notifications_unsubscribed, unsubscribe_token FROM users WHERE id = ?',
    userId
  );
  if (!u?.email) return null;
  const pids = await profileIdsForUser(env, u.id);
  if (pids.length === 0) return null;
  const unsubUrl = unsubscribeUrl(await ensureUnsubToken(env, u), env);
  const currency = await profileCurrency(env, pids[0]);

  // Anchor the preview to the user's LATEST transaction date (clamped to today). The
  // scheduled sends always use "now", but previews are usually fired against imported
  // history — computing the current calendar month would yield an empty report / an
  // all-0% alert when the data ends months earlier. (Bills are forward-looking, so the
  // bills preview always uses the real "now".)
  const inClause = db.inList(pids);
  const latest = await db.first<{ d: string | null }>(
    env.DB,
    `SELECT MAX(date) AS d FROM transactions WHERE profile_id ${inClause.sql}`,
    inClause.param
  );
  let asOf = now;
  if (latest?.d) {
    const latestDate = new Date(latest.d);
    if (!isNaN(latestDate.getTime()) && latestDate < now) asOf = latestDate;
  }
  const periodLabel = asOf.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  if (type === 'spending') {
    for (const pid of pids) {
      const report = await getSpendingReport(env, pid, asOf);
      const mail = renderSpendingReport({
        report,
        currency,
        unsubUrl,
        periodLabel,
        test: true,
        ...mailOriginsOf(env),
      });
      if (mail) return mail;
    }
    return null;
  }

  if (type === 'bills') {
    const subscriptions = await notifEnabled(env, pids[0], 'email_bills_subscriptions');
    const { upcoming, missed } = await billsMailOf(env, pids, subscriptions, now);
    return renderBillsReminder({
      bills: upcoming,
      missed,
      currency,
      unsubUrl,
      test: true,
      ...mailOriginsOf(env),
    });
  }

  const all: BudgetAlert[] = [];
  for (const pid of pids) all.push(...(await getBudgetAlerts(env, pid, 0, asOf)));
  const seen = new Set<string>();
  const deduped = all
    .sort((a, b) => b.percentage - a.percentage)
    .filter((a) => (seen.has(a.categoryName) ? false : seen.add(a.categoryName) && true));
  return renderBudgetAlert({
    alerts: deduped,
    currency,
    unsubUrl,
    periodLabel,
    test: true,
    ...mailOriginsOf(env),
  });
}

// ── Cron dispatch (scheduled handler) ────────────────────────────────────────
// An account waiting for its confirm link gets no reminder: its address is not confirmed, and the
// app the mail points to shows it nothing but Confirm your email until it is.
async function usersWithEmail(env: Env): Promise<UserRow[]> {
  return db.all<UserRow>(
    env.DB,
    `SELECT id, email, plan, notifications_unsubscribed, unsubscribe_token, time_zone
     FROM users
     WHERE email IS NOT NULL AND email != '' AND ${notWaitingForConfirmLinkSql('users')}`
  );
}

/** Dispatched by the cron expression that fired (see wrangler.jsonc triggers.crons). */
export async function runScheduledReminders(cron: string, env: Env): Promise<void> {
  const users = await usersWithEmail(env);
  const isBudget = cron === '0 9 * * 1';
  const isReport = cron === '0 10 1,15 * *';
  const isBills = cron === '0 8 * * *';
  for (const u of users) {
    try {
      if (isBudget) await sendBudgetAlertsForUser(env, u);
      else if (isReport) await sendSpendingReportForUser(env, u);
      else if (isBills) await sendBillsRemindersForUser(env, u);
    } catch (e) {
      console.error(`[reminder] failed for user ${u.id}:`, (e as Error).message);
    }
  }
}

// Each plan's `remindersPerMonth` (plans.ts) bounds outbound reminders; withinQuota/recordSend
// enforce it via the reminder_sends counter (null = unlimited). Free is 0 → never sends.
export const REMINDER_LIMIT = (plan: string | null) => planLimit(plan, 'remindersPerMonth');
