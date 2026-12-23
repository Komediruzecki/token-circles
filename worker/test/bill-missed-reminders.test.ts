/**
 * Missed payments in the bills email (src/reminders.ts, shared/billMissed.ts): a bill whose date
 * went by with no payment joins the daily mail with the question the Bills page asks, and is not
 * listed again as overdue; subscriptions come only when the person turned on the opt-in
 * (email_bills_subscriptions, off by default, Settings > Email reminders); and one person's mail
 * never holds another's bills. Invented names, addresses, amounts and dates only.
 */
import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/index';
import { composeReminderPreview, runScheduledReminders } from '../src/reminders';
import { BILLS_CRON } from '../src/mailHour';
import { FAKE_SENDER_VARS, fakeSenderIn } from './helpers/fake-sender';
import { sessionCookie } from './helpers/session';

/**
 * The bills run in the 09:00 hour of UTC's clock on 14 November 2026, which a person whose app
 * never sent a zone is on (src/mailHour.ts).
 */
const BILLS_RUN = new Date('2026-11-14T09:10:00Z');

const OWNER = 6171;
const NEIGHBOUR = 6172;
const OWNED = 61710;
const THEIRS = 61720;
const PROFILES = `${OWNED}, ${THEIRS}`;
const USERS = `${OWNER}, ${NEIGHBOUR}`;
const OWNER_EMAIL = 'missed-owner@example.com';
const NEIGHBOUR_EMAIL = 'missed-neighbour@example.com';

async function removeRows(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM bill_payments WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM transactions WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM bills WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM settings WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM reminder_dedup WHERE user_id IN (${USERS})`),
    env.DB.prepare(`DELETE FROM reminder_sends WHERE user_id IN (${USERS})`),
    env.DB.prepare(`DELETE FROM profiles WHERE id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM users WHERE id IN (${USERS})`),
  ]);
}

const realFetch = globalThis.fetch;
let mailed: { to: string[]; subject: string; text: string; html: string }[] = [];

const remindersOn = (profile: number) =>
  env.DB.prepare(
    "INSERT INTO settings (key, value, profile_id) VALUES ('email_notifications', 'true', ?), ('email_bills_reminders', 'true', ?)"
  ).bind(profile, profile);

beforeEach(async () => {
  await removeRows();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan, email_verified) VALUES (?, ?, 'password', 1, 'advanced', 1), (?, ?, 'password', 1, 'advanced', 1)"
    ).bind(OWNER, OWNER_EMAIL, NEIGHBOUR, NEIGHBOUR_EMAIL),
    env.DB.prepare(
      "INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Mine'), (?, ?, 'Theirs')"
    ).bind(OWNED, OWNER, THEIRS, NEIGHBOUR),
    // Due on 6 Nov, 8 days before today: past a monthly bill's 5 days of grace, with no payment.
    // Water falls due tomorrow.
    env.DB.prepare(
      `INSERT INTO bills (profile_id, name, amount, frequency, due_date, is_active, type) VALUES
         (?1, 'Example Home Loan', 640, 'monthly', '2026-11-06', 1, 'bill'),
         (?1, 'Example Streaming', 9.99, 'monthly', '2026-11-06', 1, 'subscription'),
         (?1, 'Water', 40, 'monthly', '2026-11-15', 1, 'bill'),
         (?2, 'Example Boat Loan', 310, 'monthly', '2026-11-06', 1, 'bill')`
    ).bind(OWNED, THEIRS),
    remindersOn(OWNED),
    remindersOn(THEIRS),
  ]);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-14T07:00:00Z'));
  (env as unknown as Record<string, string>).RESEND_API_KEY = 'rk_test';
  mailed = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('api.resend.com')) {
      const body = JSON.parse(String(init?.body ?? '{}'));
      mailed.push({
        to: [body.to].flat(),
        subject: body.subject,
        text: body.text ?? '',
        html: body.html ?? '',
      });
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

const mailTo = (email: string) => mailed.filter((m) => m.to.includes(email));

const LOAN_QUESTION =
  "Did you pay Example Home Loan this month? The payment due 6 Nov hasn't shown up.";
const STREAMING_QUESTION =
  "The Example Streaming charge due 6 Nov hasn't shown up. Did you cancel it?";

describe('the bills email', () => {
  it('asks about a missed payment, and lists it once, not again as overdue', async () => {
    await runScheduledReminders(BILLS_CRON, env, BILLS_RUN);
    const [mail] = mailTo(OWNER_EMAIL);
    expect(mailTo(OWNER_EMAIL)).toHaveLength(1);
    expect(mail!.subject).toBe("A payment hasn't shown up, 1 bill due within a week");
    expect(mail!.text).toContain(LOAN_QUESTION);
    expect(mail!.html).toContain('Did you pay Example Home Loan this month?');
    // Water is still due tomorrow; the loan is not in that list too.
    expect(mail!.text).toContain('- Water:');
    expect(mail!.text).not.toContain('- Example Home Loan:');
  });

  it('leaves subscriptions out until the person opts in, then asks whether it was cancelled', async () => {
    await runScheduledReminders(BILLS_CRON, env, BILLS_RUN);
    expect(mailTo(OWNER_EMAIL)[0]!.text).not.toContain('Example Streaming');

    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO settings (key, value, profile_id) VALUES ('email_bills_subscriptions', 'true', ?)"
      ).bind(OWNED),
      env.DB.prepare('DELETE FROM reminder_dedup WHERE user_id = ?').bind(OWNER),
    ]);
    mailed = [];
    await runScheduledReminders(BILLS_CRON, env, BILLS_RUN);
    const [mail] = mailTo(OWNER_EMAIL);
    expect(mail!.subject).toBe("2 payments haven't shown up, 1 bill due within a week");
    expect(mail!.text).toContain(STREAMING_QUESTION);
    expect(mail!.text).toContain(LOAN_QUESTION);
  });

  it("prints the sender's name and postal address, as the 09:00 run sends it", async () => {
    await runScheduledReminders(BILLS_CRON, { ...env, ...FAKE_SENDER_VARS } as Env, BILLS_RUN);
    const [mail] = mailTo(OWNER_EMAIL);
    expect(mail!.text).toContain(LOAN_QUESTION);
    expect(fakeSenderIn(mail!)).toEqual({ html: true, text: true });
  });

  it("never holds another person's bills", async () => {
    await runScheduledReminders(BILLS_CRON, env, BILLS_RUN);
    const [mine] = mailTo(OWNER_EMAIL);
    const [theirs] = mailTo(NEIGHBOUR_EMAIL);
    expect(mine!.text).not.toContain('Example Boat Loan');
    expect(theirs!.text).toContain(
      "Did you pay Example Boat Loan this month? The payment due 6 Nov hasn't shown up."
    );
    expect(theirs!.text).not.toContain('Example Home Loan');
    expect(theirs!.text).not.toContain('Water');
    // The preview Settings sends reads the same way.
    const preview = await composeReminderPreview(env, OWNER, 'bills');
    expect(preview?.text).toContain(LOAN_QUESTION);
    expect(preview?.text).not.toContain('Example Boat Loan');
  });

  it('says nothing of a missed payment once it is paid outside the app', async () => {
    await env.DB.prepare(
      `INSERT INTO bill_payments (profile_id, bill_id, occurrence, kind, amount, paid_date)
       SELECT profile_id, id, '2026-11-06', 'outside', 640, '2026-11-06'
         FROM bills WHERE profile_id = ? AND name = 'Example Home Loan'`
    )
      .bind(OWNED)
      .run();
    await runScheduledReminders(BILLS_CRON, env, BILLS_RUN);
    const [mail] = mailTo(OWNER_EMAIL);
    expect(mail!.text).not.toContain('Example Home Loan');
    expect(mail!.subject).toBe('1 bill due within a week');
  });
});

describe('a bill missed last month and due again this month', () => {
  it('asks about last month and still reminds of this month', async () => {
    // Due on the 12th: 12 Oct went by with no payment, and 12 Nov is two days overdue.
    await env.DB.prepare(
      "INSERT INTO bills (profile_id, name, amount, frequency, due_date, is_active, type) VALUES (?, 'Example Car Loan', 210, 'monthly', '2026-10-12', 1, 'bill')"
    )
      .bind(OWNED)
      .run();
    await runScheduledReminders(BILLS_CRON, env, BILLS_RUN);
    const [mail] = mailTo(OWNER_EMAIL);
    expect(mail!.text).toContain(
      "Did you pay Example Car Loan last month? The payment due 12 Oct hasn't shown up."
    );
    expect(mail!.text).toContain('- Example Car Loan: €210.00. Overdue (2026-11-12).');
  });
});

describe('Settings > Email reminders', () => {
  it('has subscriptions in the bills email off by default, and saves the switch', async () => {
    const cookie = (await sessionCookie(OWNER, 'password', env)).split(';')[0]!;
    const call = (method: string, body?: unknown) =>
      SELF.fetch('https://example.com/api/notifications/settings', {
        method,
        headers: {
          Cookie: cookie,
          'X-Profile-Id': String(OWNED),
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const before = (await (await call('GET')).json()) as Record<string, unknown>;
    expect(before.billsSubscriptions).toBe(false);
    expect(before.billsReminders).toBe(true);

    expect((await call('PUT', { billsSubscriptions: true })).status).toBe(200);
    const after = (await (await call('GET')).json()) as Record<string, unknown>;
    expect(after.billsSubscriptions).toBe(true);
    const stored = await env.DB.prepare(
      "SELECT value FROM settings WHERE profile_id = ? AND key = 'email_bills_subscriptions'"
    )
      .bind(OWNED)
      .first<{ value: string }>();
    expect(stored?.value).toBe('true');
  });
});
