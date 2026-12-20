/**
 * review896 probe, kept: in Anchorage the old 08:00 UTC bills run was 00:00 in summer time and
 * 23:00 in winter time, so across the clock changes one of the person's days got two runs, or none.
 * The bills mail now goes in the person's 09:00 hour, from an hourly trigger: every local day has
 * exactly one such hour, including the two the clocks change on. Invented address, bill and amounts.
 */
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireHours } from './helpers/mail-clock';

const PERSON = 8961;
const PROFILE = 89610;
const EMAIL = 'review896-anchorage@example.com';

async function removeRows(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM bill_payments WHERE profile_id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM bills WHERE profile_id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM settings WHERE profile_id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM reminder_dedup WHERE user_id = ?').bind(PERSON),
    env.DB.prepare('DELETE FROM reminder_sends WHERE user_id = ?').bind(PERSON),
    env.DB.prepare('DELETE FROM profiles WHERE id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(PERSON),
  ]);
}

const realFetch = globalThis.fetch;
let mailed: { to: string[]; text: string; at: number }[] = [];

beforeEach(async () => {
  await removeRows();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan, email_verified, time_zone) VALUES (?, ?, 'password', 1, 'advanced', 1, 'America/Anchorage')"
    ).bind(PERSON, EMAIL),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Main')").bind(
      PROFILE,
      PERSON
    ),
    env.DB.prepare(
      `INSERT INTO settings (key, value, profile_id) VALUES
         ('email_notifications', 'true', ?1), ('email_bills_reminders', 'true', ?1)`
    ).bind(PROFILE),
  ]);
  vi.useFakeTimers({ toFake: ['Date'] });
  (env as unknown as Record<string, string>).RESEND_API_KEY = 'rk_test';
  mailed = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('api.resend.com')) {
      const body = JSON.parse(String(init?.body ?? '{}'));
      mailed.push({ to: [body.to].flat(), text: body.text ?? '', at: Date.now() });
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

async function billDueOn(due: string): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO bills (profile_id, name, amount, frequency, due_date, is_active, type) VALUES (?, 'Example Rent', 640, 'monthly', ?, 1, 'bill')"
  )
    .bind(PROFILE, due)
    .run();
}

/** The bills trigger as it fires: at ten past every UTC hour, from `from` to `to`. */
async function fireBetween(from: string, to: string): Promise<void> {
  await fireHours(from, to, ['bills']);
}

describe('review896: one bills mail per day on the person’s calendar, in Anchorage', () => {
  it('sends one mail on 7 November 2027, the day the clocks go back', async () => {
    await billDueOn('2027-11-10');
    // 00:00 on the 7th, AKDT, to 00:00 on the 9th, AKST: the 7th is 25 hours long.
    await fireBetween('2027-11-07T08:00:00Z', '2027-11-09T09:00:00Z');
    const counted = mailed.map(
      (m) => /Example Rent: [^.]*\.[^(]*\((\d{4}-\d{2}-\d{2})\)/.exec(m.text)?.[0]
    );
    // One mail for the 7th and one for the 8th.
    expect(counted).toEqual([
      'Example Rent: €640.00. In 3 days (2027-11-10)',
      'Example Rent: €640.00. In 2 days (2027-11-10)',
    ]);
  });

  it('sends a mail on 14 March 2027, the day the clocks go forward', async () => {
    await billDueOn('2027-03-14');
    // 23:00 on the 12th, AKST, to 01:00 on the 15th, AKDT: the 14th is 23 hours long.
    await fireBetween('2027-03-13T08:00:00Z', '2027-03-15T09:00:00Z');
    expect(mailed.some((m) => m.text.includes('Due today (2027-03-14)'))).toBe(true);
    // One for the 13th and one for the 14th, each at 09:10 on the Anchorage clock.
    expect(mailed.map((m) => m.at)).toEqual([
      Date.parse('2027-03-13T18:10:00Z'),
      Date.parse('2027-03-14T17:10:00Z'),
    ]);
  });
});
