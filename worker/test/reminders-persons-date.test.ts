/**
 * The reminder mails go out on each person's calendar (src/reminders.ts). The crons fire on UTC,
 * and the Worker's clock is UTC, so "today" and "this month" come from the zone the app last sent
 * for that person (users.time_zone, local-date.ts rememberZoneAndLanguage), worked out per person.
 *
 * Here each mail is sent at a chosen instant, as Settings' trigger sends one at once, so the
 * person's date can be pinned at any hour of their night. The hourly runs send only in each
 * person's 09:00 hour: test/reminders-local-hour.test.ts.
 *
 * Kiritimati is UTC+14 and Pago Pago UTC-11: for hours of every day each is on another date than
 * UTC, one ahead and one behind. Zagreb at 00:30 is already on the new day while UTC is not, and on
 * 28 March 2027 its clocks go forward an hour. A person whose app never sent a zone stays on UTC's
 * calendar, as everyone was before. Invented names, addresses, amounts and dates only.
 */
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  sendBillsRemindersForUser,
  sendBudgetAlertsForUser,
  sendSpendingReportForUser,
} from '../src/reminders';
import type { UserRow } from '../src/reminders';
import type { Env } from '../src/index';

const KIRITIMATI = 'Pacific/Kiritimati';
const PAGO_PAGO = 'Pacific/Pago_Pago';
const ZAGREB = 'Europe/Zagreb';

type Sender = (env: Env, u: UserRow) => Promise<boolean>;
const BILLS: Sender = sendBillsRemindersForUser;
const BUDGET: Sender = sendBudgetAlertsForUser;
const REPORT: Sender = sendSpendingReportForUser;

/** Each person's user id; their one profile has the id times ten. */
const EAST = 8461;
const WEST = 8462;
const HOME = 8463;
const NOWHERE = 8464;
const PEOPLE = [EAST, WEST, HOME, NOWHERE];
const ZONES: Record<number, string | null> = {
  [EAST]: KIRITIMATI,
  [WEST]: PAGO_PAGO,
  [HOME]: ZAGREB,
  [NOWHERE]: null,
};
const FOOD = 84600;

const profileOf = (person: number) => person * 10;
const emailOf = (person: number) => `persons-date-${person}@example.com`;
const USERS = PEOPLE.join(', ');
const PROFILES = PEOPLE.map(profileOf).join(', ');

async function removeRows(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM bill_payments WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM transactions WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM budgets WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM categories WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM bills WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM settings WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM reminder_dedup WHERE user_id IN (${USERS})`),
    env.DB.prepare(`DELETE FROM reminder_sends WHERE user_id IN (${USERS})`),
    env.DB.prepare(`DELETE FROM profiles WHERE id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM users WHERE id IN (${USERS})`),
  ]);
}

const realFetch = globalThis.fetch;
let mailed: { to: string[]; subject: string; text: string }[] = [];

beforeEach(async () => {
  await removeRows();
  const statements: D1PreparedStatement[] = [];
  for (const person of PEOPLE) {
    const pid = profileOf(person);
    statements.push(
      env.DB.prepare(
        "INSERT INTO users (id, email, auth_provider, token_version, plan, email_verified, time_zone) VALUES (?, ?, 'password', 1, 'advanced', 1, ?)"
      ).bind(person, emailOf(person), ZONES[person]),
      env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Main')").bind(
        pid,
        person
      ),
      env.DB.prepare(
        `INSERT INTO settings (key, value, profile_id) VALUES
           ('email_notifications', 'true', ?1), ('email_bills_reminders', 'true', ?1),
           ('email_budget_alerts', 'true', ?1), ('email_spending_report', 'true', ?1)`
      ).bind(pid),
      env.DB.prepare(
        "INSERT INTO categories (id, profile_id, name, type, color) VALUES (?, ?, 'Example Food', 'expense', '#F97316')"
      ).bind(FOOD + person, pid)
    );
  }
  await env.DB.batch(statements);
  vi.useFakeTimers({ toFake: ['Date'] });
  (env as unknown as Record<string, string>).RESEND_API_KEY = 'rk_test';
  mailed = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('api.resend.com')) {
      const body = JSON.parse(String(init?.body ?? '{}'));
      mailed.push({ to: [body.to].flat(), subject: body.subject, text: body.text ?? '' });
      return new Response('{"id":"re_1"}', { headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(input as RequestInfo, init);
  }) as typeof fetch;
});

afterEach(async () => {
  globalThis.fetch = realFetch;
  delete (env as unknown as Record<string, string>).RESEND_API_KEY;
  vi.useRealTimers();
  await removeRows();
});

/** `send` to every person here, at the fake clock's now. */
async function sendToEveryone(send: Sender): Promise<void> {
  const users = await env.DB.prepare(
    `SELECT id, email, plan, notifications_unsubscribed, unsubscribe_token, time_zone
       FROM users WHERE id IN (${USERS}) ORDER BY id`
  ).all<UserRow>();
  for (const u of users.results) await send(env as unknown as Env, u);
}

const mailTo = (person: number) => mailed.find((m) => m.to.includes(emailOf(person)));

/** One monthly bill for each person, first due on `due`. */
async function billDueOn(due: string): Promise<void> {
  await env.DB.batch(
    PEOPLE.map((person) =>
      env.DB.prepare(
        "INSERT INTO bills (profile_id, name, amount, frequency, due_date, is_active, type) VALUES (?, 'Example Rent', 640, 'monthly', ?, 1, 'bill')"
      ).bind(profileOf(person), due)
    )
  );
}

/** A Food budget for `month` (its 1st) and spending dated `spentOn`, for one person. */
async function foodBudget(person: number, monthStart: string, amount: number, spentOn: string) {
  const pid = profileOf(person);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO budgets (profile_id, category_id, amount, period, start_date) VALUES (?, ?, ?, 'monthly', ?)"
    ).bind(pid, FOOD + person, amount, monthStart),
    env.DB.prepare(
      "INSERT INTO transactions (profile_id, description, amount, amount_local, currency, type, date, category_id) VALUES (?, 'Example market', ?, ?, 'EUR', 'expense', ?, ?)"
    ).bind(pid, amount * 0.95, amount * 0.95, spentOn, FOOD + person),
  ]);
}

describe('the bills email, on the person’s date', () => {
  it('counts the days to a bill from the person’s today, east and west of UTC', async () => {
    await billDueOn('2026-12-20');
    // 10:30 UTC on 19 December: 00:30 on the 20th on Kiritimati, 23:30 on the 18th in Pago Pago.
    vi.setSystemTime(new Date('2026-12-19T10:30:00Z'));
    await sendToEveryone(BILLS);

    expect(mailTo(EAST)!.text).toContain('Example Rent: €640.00. Due today (2026-12-20).');
    expect(mailTo(WEST)!.text).toContain('Example Rent: €640.00. In 2 days (2026-12-20).');
    // No zone sent: UTC's calendar, as before.
    expect(mailTo(NOWHERE)!.text).toContain('Example Rent: €640.00. Tomorrow (2026-12-20).');
  });

  it('is on the new day at 00:30 in Zagreb, while UTC is still on the old one', async () => {
    await billDueOn('2026-12-20');
    vi.setSystemTime(new Date('2026-12-19T23:30:00Z'));
    await sendToEveryone(BILLS);

    expect(mailTo(HOME)!.text).toContain('Due today (2026-12-20).');
    expect(mailTo(NOWHERE)!.text).toContain('Tomorrow (2026-12-20).');
  });

  it('counts whole days across the night Zagreb’s clocks go forward', async () => {
    await billDueOn('2027-03-29');
    // 00:30 on 28 March in Zagreb, the day of the change.
    vi.setSystemTime(new Date('2027-03-27T23:30:00Z'));
    await sendToEveryone(BILLS);
    expect(mailTo(HOME)!.text).toContain('Tomorrow (2027-03-29).');

    // 00:30 on the 29th, an hour of the night later on the clock: due today, not still tomorrow.
    await env.DB.prepare(`DELETE FROM reminder_dedup WHERE user_id IN (${USERS})`).run();
    mailed = [];
    vi.setSystemTime(new Date('2027-03-28T22:30:00Z'));
    await sendToEveryone(BILLS);
    expect(mailTo(HOME)!.text).toContain('Due today (2027-03-29).');
  });

  it('sends one bills mail a day on the person’s calendar when the clocks go back', async () => {
    // Anchorage: 08:00 UTC is 00:00 on 7 November 2027 in summer time, and the next day it is
    // 23:00 on the 7th in winter time. Both are the person's 7th: one mail, not two.
    await env.DB.prepare("UPDATE users SET time_zone = 'America/Anchorage' WHERE id = ?")
      .bind(WEST)
      .run();
    await billDueOn('2027-11-10');
    for (const run of ['2027-11-07T08:00:00Z', '2027-11-08T08:00:00Z', '2027-11-09T08:00:00Z']) {
      vi.setSystemTime(new Date(run));
      await sendToEveryone(BILLS);
    }
    const days = mailed
      .filter((m) => m.to.includes(emailOf(WEST)))
      .map((m) => /Example Rent: €640\.00\. ([^(]*) \(/.exec(m.text)?.[1]);
    expect(days).toEqual(['In 3 days', 'In 2 days']);
  });

  it('counts the month’s send in the month it went out on the person’s calendar', async () => {
    await billDueOn('2027-01-02');
    // 08:00 UTC on New Year's Day is 21:00 on New Year's Eve in Pago Pago.
    vi.setSystemTime(new Date('2027-01-01T08:00:00Z'));
    await sendToEveryone(BILLS);

    const months = await env.DB.prepare(
      'SELECT user_id, year_month FROM reminder_sends WHERE user_id IN (?, ?) ORDER BY user_id'
    )
      .bind(EAST, WEST)
      .all<{ user_id: number; year_month: string }>();
    expect(months.results).toEqual([
      { user_id: EAST, year_month: '2027-01' },
      { user_id: WEST, year_month: '2026-12' },
    ]);
  });

  it('carries the year it is where the person reads it, in the footer', async () => {
    await billDueOn('2027-01-01');
    // 10:30 UTC on New Year's Eve is already New Year's Day on Kiritimati.
    vi.setSystemTime(new Date('2026-12-31T10:30:00Z'));
    await sendToEveryone(BILLS);

    expect(mailTo(EAST)!.text).toContain('© 2027 Token Circles');
    expect(mailTo(WEST)!.text).toContain('© 2026 Token Circles');
  });
});

describe('the budget alert, on the person’s month', () => {
  it('reads the month a person west of UTC is still in', async () => {
    await foodBudget(WEST, '2027-01-01', 100, '2027-01-20');
    // Monday 1 February, 09:00 UTC: Sunday 31 January, 22:00, in Pago Pago.
    vi.setSystemTime(new Date('2027-02-01T09:00:00Z'));
    await sendToEveryone(BUDGET);

    expect(mailTo(WEST)?.text).toContain('Example Food');
  });

  it('reads the month a person east of UTC has already begun', async () => {
    await foodBudget(EAST, '2026-12-01', 100, '2026-12-01');
    // Monday 30 November, 10:30 UTC: Tuesday 1 December, 00:30, on Kiritimati.
    vi.setSystemTime(new Date('2026-11-30T10:30:00Z'));
    await sendToEveryone(BUDGET);

    expect(mailTo(EAST)?.text).toContain('Example Food');
  });
});

describe('the spending report, on the person’s date', () => {
  it('runs from a month before the person’s today to that today', async () => {
    for (const person of PEOPLE) await foodBudget(person, '2026-11-01', 100, '2026-11-15');
    // 10:00 UTC on 1 December: 00:00 on the 2nd on Kiritimati, 23:00 on the 30th in Pago Pago.
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    await sendToEveryone(REPORT);

    expect(mailTo(EAST)!.subject).toBe('Your spending report, 2026-11-02 to 2026-12-02');
    expect(mailTo(WEST)!.subject).toBe('Your spending report, 2026-10-30 to 2026-11-30');
    expect(mailTo(NOWHERE)!.subject).toBe('Your spending report, 2026-11-01 to 2026-12-01');
  });
});
