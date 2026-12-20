/**
 * Two more places where a calendar date is the person's and not UTC's:
 *
 * - GET /api/auth/me, which the app asks on every start, keeps the zone the app sends
 *   (users.time_zone): the reminder and week-one crons read each person's date from it, and
 *   before this only a read of Bills kept it, so a person who never opened Bills got UTC's.
 * - A category-linked goal with no tracking start counts from the day it was made in the
 *   requester's zone (recalc-goals.ts). created_at is a UTC instant: a goal made at 00:30 in
 *   Zagreb carries the day before in its first ten characters.
 *
 * - The retirement facts read the year before the person's today, kept to the month's last
 *   day: on 29 February the year before has no 29th, and setUTCMonth() made it 1 March.
 *
 * Invented names, addresses and amounts only.
 */
import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionCookie } from './helpers/session';

const USER = 8471;
const PROFILE = 84710;
const FOOD = 84711;
const GOAL = 84712;

let cookie = '';

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM savings_goals WHERE profile_id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM retirement_goals WHERE profile_id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM accounts WHERE profile_id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM categories WHERE profile_id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM profiles WHERE id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER),
  ]);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan, email_verified) VALUES (?, 'zone-and-day@example.com', 'password', 1, 'advanced', 1)"
    ).bind(USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Main')").bind(
      PROFILE,
      USER
    ),
  ]);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
});

const zoneOnFile = async () =>
  (
    await env.DB.prepare('SELECT time_zone FROM users WHERE id = ?')
      .bind(USER)
      .first<{ time_zone: string | null }>()
  )?.time_zone;

describe('GET /api/auth/me', () => {
  it('keeps the zone the app sends, for the crons', async () => {
    const res = await SELF.fetch('https://example.com/api/auth/me', {
      headers: { Cookie: cookie, 'X-Time-Zone': 'Pacific/Kiritimati' },
    });
    expect(res.status).toBe(200);
    expect(await zoneOnFile()).toBe('Pacific/Kiritimati');
  });

  it('leaves the zone on file as it is when the request sends none it knows', async () => {
    await env.DB.prepare("UPDATE users SET time_zone = 'Pacific/Pago_Pago' WHERE id = ?")
      .bind(USER)
      .run();
    const res = await SELF.fetch('https://example.com/api/auth/me', {
      headers: { Cookie: cookie, 'X-Time-Zone': '+02:00' },
    });
    expect(res.status).toBe(200);
    expect(await zoneOnFile()).toBe('Pacific/Pago_Pago');
  });
});

describe('a goal with no tracking start', () => {
  it('counts from the day it was made in the requester’s zone', async () => {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO categories (id, profile_id, name, type, color) VALUES (?, ?, 'Example Food', 'expense', '#F97316')"
      ).bind(FOOD, PROFILE),
      // 22:30 UTC on 7 October, as D1 writes it: 00:30 on the 8th in Zagreb.
      env.DB.prepare(
        "INSERT INTO savings_goals (id, profile_id, name, target_amount, current_amount, category_id, tracking_start_date, created_at) VALUES (?, ?, 'Example holiday', 500, 0, ?, NULL, '2026-10-07 22:30:00')"
      ).bind(GOAL, PROFILE, FOOD),
      env.DB.prepare(
        "INSERT INTO transactions (profile_id, description, amount, amount_local, currency, type, date, category_id) VALUES (?, 'Example market', 50, 50, 'EUR', 'expense', '2026-10-07', ?), (?, 'Example market', 20, 20, 'EUR', 'expense', '2026-10-08', ?)"
      ).bind(PROFILE, FOOD, PROFILE, FOOD),
    ]);

    const res = await SELF.fetch('https://example.com/api/savings-goals', {
      headers: {
        Cookie: cookie,
        'X-Profile-Id': String(PROFILE),
        'X-Time-Zone': 'Europe/Zagreb',
      },
    });
    expect(res.status).toBe(200);
    const goals = (await res.json()) as Array<{ id: number; current_amount: number }>;
    expect(goals.find((g) => g.id === GOAL)?.current_amount).toBe(20);
  });
});

describe('the retirement facts', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('read a whole year back from 29 February, from the 28th of the year before', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2028-02-29T12:00:00Z'));
    // A session from that day: one signed today has run out by 2028.
    cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
    await env.DB.prepare(
      "INSERT INTO transactions (profile_id, description, amount, amount_local, currency, type, date) VALUES (?, 'Example salary', 1000, 1000, 'EUR', 'income', '2027-02-28'), (?, 'Example salary', 3000, 3000, 'EUR', 'income', '2028-01-15')"
    )
      .bind(PROFILE, PROFILE)
      .run();

    const res = await SELF.fetch('https://example.com/api/retirement/settings', {
      headers: {
        Cookie: cookie,
        'X-Profile-Id': String(PROFILE),
        'X-Time-Zone': 'Europe/Zagreb',
      },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { facts: { monthlyIncome: number; monthsObserved: number } };
    expect(body.facts.monthsObserved).toBe(2);
    expect(body.facts.monthlyIncome).toBe(2000);
  });
});
