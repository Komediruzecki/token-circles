/**
 * Migration 0058: the payments migration 0054 made from bills paid before it count as made on the
 * day they were paid, so missed payments (shared/billMissed.ts) don't read every one of them as a
 * miss answered late. A payment made by hand on its own day, and a linked charge, stay as they
 * are. Invented names, amounts and dates only.
 */
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const USER_ID = 95800;
const PROFILE_ID = 95801;

function queries(): string[] {
  const migration = env.TEST_MIGRATIONS.find((m) => m.name.startsWith('0058_'));
  if (!migration) throw new Error('migration 0058 is not in TEST_MIGRATIONS');
  return migration.queries;
}

async function removeRows(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM bill_payments WHERE profile_id = ?').bind(PROFILE_ID),
    env.DB.prepare('DELETE FROM bills WHERE profile_id = ?').bind(PROFILE_ID),
    env.DB.prepare('DELETE FROM profiles WHERE id = ?').bind(PROFILE_ID),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER_ID),
  ]);
}

beforeEach(async () => {
  await removeRows();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version) VALUES (?, 'm0058@example.com', 'password', 1)"
    ).bind(USER_ID),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Mine')").bind(
      PROFILE_ID,
      USER_ID
    ),
    env.DB.prepare(
      "INSERT INTO bills (id, profile_id, name, amount, frequency, due_date, type) VALUES (95810, ?, 'Example Home Loan', 640, 'monthly', '2026-08-10', 'bill')"
    ).bind(PROFILE_ID),
  ]);
});

afterEach(removeRows);

async function madeOn(occurrence: string): Promise<string | undefined> {
  const row = await env.DB.prepare(
    'SELECT created_at FROM bill_payments WHERE bill_id = 95810 AND occurrence = ?'
  )
    .bind(occurrence)
    .first<{ created_at: string }>();
  return row?.created_at;
}

describe('migration 0058', () => {
  it("dates the payments 0054 made on the day they were paid, and leaves the app's own", async () => {
    await env.DB.prepare(
      `INSERT INTO bill_payments (profile_id, bill_id, occurrence, kind, amount, paid_date, created_at) VALUES
         (?1, 95810, '2026-08-10', 'outside', 640, '2026-08-10', '2026-12-01 10:00:00'),
         (?1, 95810, '2026-09-10', 'recorded', 640, '2026-09-11', '2026-12-01 10:00:00'),
         (?1, 95810, '2026-10-10', 'confirmed', 640, '2026-10-10', '2026-12-01 10:00:00'),
         (?1, 95810, '2026-11-10', 'outside', 640, '2026-11-12', '2026-11-12 18:30:00')`
    )
      .bind(PROFILE_ID)
      .run();

    // The UPDATE as it ran: the suite's database has the resumed_on column already.
    for (const query of queries().filter((q) => /^\s*UPDATE/i.test(q.replace(/--[^\n]*\n/g, '')))) {
      await env.DB.prepare(query).run();
    }

    expect(await madeOn('2026-08-10')).toBe('2026-08-10');
    expect(await madeOn('2026-09-10')).toBe('2026-09-11');
    // A linked charge is never an answer by hand; a payment made on its day stays as it was.
    expect(await madeOn('2026-10-10')).toBe('2026-12-01 10:00:00');
    expect(await madeOn('2026-11-10')).toBe('2026-11-12 18:30:00');
  });
});
