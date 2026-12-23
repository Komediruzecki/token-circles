import type { Env } from './index';
import { notWaitingForConfirmLinkSql } from './auth';
import * as db from './db';
import { sendMail } from './email';
import { planHasFeature, planLimit } from './plans';
import { normalizedTransactionAmountSql } from './transaction-amount';
import {
  BRAND,
  mailSenderOf,
  renderBillsReminder,
  renderBudgetAlert,
  renderSpendingReport,
} from './emailTemplates';
import type { MailOrigins, MissedBillRow, RenderedEmail, UpcomingBillRow } from './emailTemplates';
import { DEFAULT_ABOUT_ORIGIN } from '../../shared/articles';
import { comingUp, type ScheduledBill } from '../../shared/billSchedule';
import { checkBillPayments } from './billMatching';
import { calendarDateIn, isTimeZone } from '../../shared/calendarDate';
import { addCalendarMonths, weekdayOf } from '../../shared/calendarMonths';
import { formatDate } from '../../shared/dateFormat';
import { missedPayments } from './billMissed';
import { missedQuestion } from '../../shared/billMissedCopy';
import {
  BILLS_CRON,
  BUDGET_CRON,
  REPORT_CRON,
  mailHourSql,
  noZones,
  zonesInMailHour,
  zoneOfStored,
} from './mailHour';
import type { MailHourZones } from './mailHour';

// Each mail is on its person's calendar and clock. The crons fire on UTC and the Worker's clock is
// UTC, so "today" and "this month" are read for each person from the zone their app last sent
// (users.time_zone, local-date.ts rememberZoneAndLanguage): the bills due tomorrow, this month's
// budget, the report's last day and the month a send counts against. A person whose app never sent
// a zone gets UTC's calendar. Each mail goes in the person's 09:00 hour (mailHour.ts), on an hourly
// trigger, and each one's dedup key is the person's date, so a re-fired run sends nothing twice.

/** The zone `u`'s calendar is in: the one their app last sent, or UTC's without one. */
function zoneOf(u: Pick<UserRow, 'time_zone'>): string {
  return zoneOfStored(u.time_zone);
}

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

/**
 * Where THIS deployment's mails link and load their art from, and who sends them: the name and
 * postal address its PUBLIC_COMPANY_* vars give the footer (emailTemplates.ts MailOrigins).
 */
export function mailOriginsOf(env: Env): MailOrigins {
  const app = appOrigin(env);
  return { appUrl: app, aboutUrl: aboutOrigin(env), assetOrigin: app, sender: mailSenderOf(env) };
}

/**
 * mailOriginsOf for a mail a request sends, which links into the app that request came from:
 * CORS_ORIGIN, or the request's own origin where the deployment names no app. The art loads from
 * that app too; the about site and the sender stay the deployment's.
 */
export function mailOriginsWithApp(env: Env, app: string): MailOrigins {
  return { ...mailOriginsOf(env), appUrl: app, assetOrigin: app };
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
  /** The zone the app last sent (local-date.ts rememberZoneAndLanguage), or none. */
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

/** The budgets of `month` (YYYY-MM, on the person's calendar) at `threshold` percent or more. */
async function getBudgetAlerts(
  env: Env,
  profileId: number,
  threshold: number,
  month: string
): Promise<BudgetAlert[]> {
  const monthStart = `${month}-01`;
  const monthEnd = addCalendarMonths(monthStart, 1);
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
/**
 * The month up to `today` (YYYY-MM-DD, on the person's calendar): from the same day a month
 * before, or that month's last day when it is shorter (31 March runs from 28 February).
 */
async function getSpendingReport(env: Env, profileId: number, today: string) {
  const endDate = today;
  const startDate = addCalendarMonths(today, -1);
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
// user/month in reminder_sends. Check before sending, record on success. `ym` is the month on the
// person's calendar (YYYY-MM), so the month a send counts against is the one it went out in there.
async function withinQuota(env: Env, u: UserRow, ym: string): Promise<boolean> {
  const limit = planLimit(u.plan, 'remindersPerMonth');
  if (limit === null) return true; // unlimited
  if (limit <= 0) return false;
  const row = await db.first<{ count: number }>(
    env.DB,
    'SELECT count FROM reminder_sends WHERE user_id = ? AND year_month = ?',
    u.id,
    ym
  );
  return (row?.count ?? 0) < limit;
}
async function recordSend(env: Env, userId: number, ym: string): Promise<void> {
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

// Half-month period key for the spending report (goes on the 1st and 15th → H1 / H2), on the
// person's date `today`: their 1st is H1 wherever UTC's date is.
function reportPeriodKey(today: string): string {
  return `report:${today.slice(0, 7)}-H${Number(today.slice(8, 10)) < 15 ? 1 : 2}`;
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

/**
 * The budget alert for `u` at the instant `at`: this month's budgets at 80% or more, on their
 * calendar. The hourly run calls it at 09:00 on the person's Monday; Settings' trigger at once.
 */
export async function sendBudgetAlertsForUser(
  env: Env,
  u: UserRow,
  at: Date = new Date()
): Promise<boolean> {
  if (!eligible(u)) return false;
  const pids = await profileIdsForUser(env, u.id);
  if (pids.length === 0) return false;
  if (!(await notifEnabled(env, pids[0], 'email_notifications'))) return false;
  if (!(await notifEnabled(env, pids[0], 'email_budget_alerts'))) return false;

  // This month on the person's calendar: Kiritimati's 09:00 on Monday 1 March is 19:00 UTC on the
  // last day of February.
  const timeZone = zoneOf(u);
  const today = calendarDateIn(timeZone, at);
  const month = today.slice(0, 7);
  const all: BudgetAlert[] = [];
  for (const pid of pids) all.push(...(await getBudgetAlerts(env, pid, 80, month)));
  const seen = new Set<string>();
  const deduped = all
    .sort((a, b) => b.percentage - a.percentage)
    .filter((a) => (seen.has(a.categoryName) ? false : seen.add(a.categoryName) && true));
  const mail = renderBudgetAlert({
    alerts: deduped,
    currency: await profileCurrency(env, pids[0]),
    unsubUrl: unsubscribeUrl(await ensureUnsubToken(env, u), env),
    ...mailOriginsOf(env),
    timeZone,
  });
  if (!mail) return false;
  if (!(await withinQuota(env, u, month))) return false;
  // One a day on the person's calendar, their Monday for the weekly run, so a re-fired run or a
  // late one sends nothing twice. sendClaimed rolls the claim back if the send fails, so a
  // transient error doesn't suppress today's alert.
  const dedupKey = `budget:${today}`;
  if (!(await claimReminderSlot(env, u.id, dedupKey))) return false;
  if (!(await sendClaimed(env, u.id, dedupKey, u.email, mail))) return false;
  await recordSend(env, u.id, month);
  return true;
}

/**
 * The spending report for `u` at the instant `at`: the month up to their today. The hourly run
 * calls it at 09:00 on the person's 1st and 15th; Settings' trigger at once.
 */
export async function sendSpendingReportForUser(
  env: Env,
  u: UserRow,
  at: Date = new Date()
): Promise<boolean> {
  if (!eligible(u)) return false;
  const pids = await profileIdsForUser(env, u.id);
  if (pids.length === 0) return false;
  if (!(await notifEnabled(env, pids[0], 'email_notifications'))) return false;
  if (!(await notifEnabled(env, pids[0], 'email_spending_report'))) return false;

  const unsubUrl = unsubscribeUrl(await ensureUnsubToken(env, u), env);
  // The report ends on the person's today, and its key is their half-month.
  const timeZone = zoneOf(u);
  const today = calendarDateIn(timeZone, at);
  const periodKey = reportPeriodKey(today);
  for (const pid of pids) {
    const report = await getSpendingReport(env, pid, today);
    const mail = renderSpendingReport({
      report,
      currency: await profileCurrency(env, pid),
      unsubUrl,
      ...mailOriginsOf(env),
      timeZone,
    });
    if (mail) {
      if (!(await withinQuota(env, u, today.slice(0, 7)))) return false;
      // Idempotent per half-month period so a re-fired cron can't email the same report twice.
      if (!(await claimReminderSlot(env, u.id, periodKey))) return false;
      if (!(await sendClaimed(env, u.id, periodKey, u.email, mail))) return false;
      await recordSend(env, u.id, today.slice(0, 7));
      return true;
    }
  }
  return false;
}

// ── Upcoming bills (ported from the legacy bills reminder that never made it to the worker) ──
// The bills the Bills page calls overdue or due within a week (shared/billSchedule.ts), on
// `today`: the person's date, for the scheduled send as for a preview. The send counted the days
// from UTC's date while it asked about missed payments on the person's, so on Kiritimati after
// midnight a bill due that day said Tomorrow. A bill's stored due date is its first, and paying
// never moves it, so reading that listed every bill set up before today as overdue, paid or not,
// on the date it was set up with.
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
  today: string,
  timeZone: string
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
  // Missed payments on the date the matcher just ran on, which is the one the days count from.
  const missedOf = await missedPayments(env.DB, bills, today, [], new Map(), timeZone);
  const missed: MissedBillRow[] = [];
  for (const bill of bills) {
    const answer = missedOf.get(bill.id);
    if (answer?.state !== 'missed') continue;
    missed.push({
      name: bill.name,
      amount: bill.amount,
      occurrence: answer.occurrence,
      question: missedQuestion(bill, answer, today),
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
  today: string,
  timeZone: string
): Promise<BillsMail> {
  const all: BillsMail = { upcoming: [], missed: [] };
  for (const pid of pids) {
    const mail = await getUpcomingBills(env, pid, subscriptions, today, timeZone);
    all.upcoming.push(...mail.upcoming);
    all.missed.push(...mail.missed);
  }
  all.upcoming.sort((a, b) => a.daysUntilDue - b.daysUntilDue);
  all.missed.sort((a, b) => a.occurrence.localeCompare(b.occurrence));
  return all;
}

/**
 * The bills mail for `u` at the instant `at`: the bills due within a week and the missed ones, on
 * their calendar. The hourly run calls it in the person's 09:00 hour; Settings' trigger at once.
 */
export async function sendBillsRemindersForUser(
  env: Env,
  u: UserRow,
  at: Date = new Date()
): Promise<boolean> {
  if (!eligible(u)) return false;
  const pids = await profileIdsForUser(env, u.id);
  if (pids.length === 0) return false;
  if (!(await notifEnabled(env, pids[0], 'email_notifications'))) return false;
  if (!(await notifEnabled(env, pids[0], 'email_bills_reminders'))) return false;

  // The charges imported since the person last opened the app pay their bills first, so the mail
  // never reminds them of a bill their bank has already paid. Their own profiles: they may change
  // each one. Only for a person the mail goes to, as each run spends D1 queries from the cron's
  // budget. On the person's date, in the zone the app last sent, so autopay records what is due on
  // their calendar and the mail counts the days from it; UTC's without one.
  const timeZone = zoneOf(u);
  const today = calendarDateIn(timeZone, at);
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
  const { upcoming, missed } = await billsMailOf(env, pids, subscriptions, today, timeZone);
  const mail = renderBillsReminder({
    bills: upcoming,
    missed,
    currency: await profileCurrency(env, pids[0]),
    unsubUrl: unsubscribeUrl(await ensureUnsubToken(env, u), env),
    ...mailOriginsOf(env),
    timeZone,
  });
  if (!mail) return false;
  if (!(await withinQuota(env, u, today.slice(0, 7)))) return false;
  // One mail a day on the person's calendar, the day its words count from ("Tomorrow", "In 3
  // days"). Keyed on the UTC day of the run, the old 08:00 UTC run landed twice on one Anchorage
  // day when its clocks went back (00:00 summer time, then 23:00 winter time) and sent it twice.
  const dedupKey = `bills:${today}`;
  if (!(await claimReminderSlot(env, u.id, dedupKey))) return false;
  if (!(await sendClaimed(env, u.id, dedupKey, u.email, mail))) return false;
  await recordSend(env, u.id, today.slice(0, 7));
  return true;
}

/**
 * Compose the REAL reminder email for a user without any of the sending guards
 * (prefs, quota, per-period dedup slots) — used by the test-email endpoint so the
 * actual layouts can be previewed on demand from Settings. Budget alerts use a
 * threshold of 0 here so the preview has content even when nothing is over 80%.
 * Returns null when the user's data produces no content at all.
 *
 * `today` is the requester's date (local-date.ts localToday), so "today" and "this month" are
 * theirs, and `timeZone` their zone, for the year in the footer. Both are UTC's when left out.
 */
export async function composeReminderPreview(
  env: Env,
  userId: number,
  type: 'budget' | 'spending' | 'bills',
  today: string = calendarDateIn('UTC'),
  timeZone = 'UTC'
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
  // bills preview always uses the real "now".) Dates stay YYYY-MM-DD strings: a Date made
  // from one is midnight UTC.
  const inClause = db.inList(pids);
  const latest = await db.first<{ d: string | null }>(
    env.DB,
    `SELECT MAX(date) AS d FROM transactions WHERE profile_id ${inClause.sql}`,
    inClause.param
  );
  const latestDay = typeof latest?.d === 'string' ? latest.d.slice(0, 10) : '';
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(latestDay) && latestDay < today ? latestDay : today;
  const periodLabel = formatDate(asOf, 'monthLong');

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
        timeZone,
      });
      if (mail) return mail;
    }
    return null;
  }

  if (type === 'bills') {
    const subscriptions = await notifEnabled(env, pids[0], 'email_bills_subscriptions');
    const { upcoming, missed } = await billsMailOf(env, pids, subscriptions, today, timeZone);
    return renderBillsReminder({
      bills: upcoming,
      missed,
      currency,
      unsubUrl,
      test: true,
      ...mailOriginsOf(env),
      timeZone,
    });
  }

  const all: BudgetAlert[] = [];
  for (const pid of pids) all.push(...(await getBudgetAlerts(env, pid, 0, asOf.slice(0, 7))));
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
    timeZone,
  });
}

// ── Cron dispatch (scheduled handler) ────────────────────────────────────────
// An account waiting for its confirm link gets no reminder: its address is not confirmed, and the
// app the mail points to shows it nothing but Confirm your email until it is. Only the people whose
// zone is in its 09:00 hour (mailHour.ts), found through users.time_zone's index.
async function usersInMailHour(env: Env, zones: MailHourZones): Promise<UserRow[]> {
  const inHour = mailHourSql('time_zone', zones);
  return db.all<UserRow>(
    env.DB,
    `SELECT id, email, plan, notifications_unsubscribed, unsubscribe_token, time_zone
     FROM users
     WHERE ${inHour.sql}
       AND email IS NOT NULL AND email != '' AND ${notWaitingForConfirmLinkSql('users')}`,
    ...inHour.params
  );
}

/** Each reminder trigger's mail, and the days on the person's calendar it goes on. */
const REMINDERS: Record<
  string,
  { send: (env: Env, u: UserRow, at: Date) => Promise<boolean>; onDate: (date: string) => boolean }
> = {
  [BILLS_CRON]: { send: sendBillsRemindersForUser, onDate: () => true },
  [BUDGET_CRON]: { send: sendBudgetAlertsForUser, onDate: (date) => weekdayOf(date) === 1 },
  [REPORT_CRON]: {
    send: sendSpendingReportForUser,
    onDate: (date) => date.endsWith('-01') || date.endsWith('-15'),
  },
};

/**
 * Dispatched by the cron expression that fired (see wrangler.jsonc triggers.crons): that trigger's
 * mail, to the people in their 09:00 hour at `at`, the instant its event was scheduled for. A late
 * invocation sends what the run on time would have.
 */
export async function runScheduledReminders(
  cron: string,
  env: Env,
  at: Date = new Date()
): Promise<void> {
  const reminder = REMINDERS[cron];
  if (!reminder) return;
  const zones = await zonesInMailHour(env, at, reminder.onDate);
  if (noZones(zones)) return;
  for (const u of await usersInMailHour(env, zones)) {
    try {
      await reminder.send(env, u, at);
    } catch (e) {
      console.error(`[reminder] failed for user ${u.id}:`, (e as Error).message);
    }
  }
}

// Each plan's `remindersPerMonth` (plans.ts) bounds outbound reminders; withinQuota/recordSend
// enforce it via the reminder_sends counter (null = unlimited). Free is 0 → never sends.
export const REMINDER_LIMIT = (plan: string | null) => planLimit(plan, 'remindersPerMonth');
