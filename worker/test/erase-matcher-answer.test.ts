/**
 * Resetting a profile, or erasing everything, takes the bill matcher's last answer with the rows it
 * named (src/profileData.ts profileRowDeletes, migration 0060). The answer holds each bill's name,
 * the charge's amount and the transaction id. The row itself stays with its `inputs` moved on, so
 * a run that read the erased rows cannot store its answer after the erase.
 *
 * Invented names, amounts and dates only.
 */
import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkBillPayments } from '../src/billMatching';
import { dbWithStep, realDb } from './helpers/racing-db';
import { sessionCookie } from './helpers/session';

const USER = 8871;
const PROFILE = 88710;
const BILL = 'Lantern Street Water';

let cookie = '';

async function removeRows(): Promise<void> {
  await realDb.batch([
    realDb.prepare('DELETE FROM bill_payments WHERE profile_id = ?').bind(PROFILE),
    realDb.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(PROFILE),
    realDb.prepare('DELETE FROM bills WHERE profile_id = ?').bind(PROFILE),
    realDb.prepare('DELETE FROM accounts WHERE profile_id = ?').bind(PROFILE),
    realDb.prepare('DELETE FROM categories WHERE profile_id = ?').bind(PROFILE),
    realDb.prepare('DELETE FROM settings WHERE profile_id = ?').bind(PROFILE),
    realDb.prepare('DELETE FROM profiles WHERE id = ?').bind(PROFILE),
    realDb.prepare('DELETE FROM bill_matcher_runs WHERE profile_id = ?').bind(PROFILE),
    realDb.prepare('DELETE FROM users WHERE id = ?').bind(USER),
    realDb.prepare('DELETE FROM rate_limits'),
  ]);
}

beforeEach(async () => {
  await removeRows();
  await realDb.batch([
    realDb
      .prepare(
        "INSERT INTO users (id, email, auth_provider, token_version) VALUES (?, 'matcher-erase@example.test', 'password', 1)"
      )
      .bind(USER),
    realDb
      .prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Home')")
      .bind(PROFILE, USER),
    realDb
      .prepare("INSERT INTO settings (key, value, profile_id) VALUES ('currency', 'EUR', ?)")
      .bind(PROFILE),
  ]);
  const account = (
    await realDb
      .prepare(
        "INSERT INTO accounts (profile_id, name, type, currency, balance) VALUES (?, 'Everyday', 'giro', 'EUR', 500)"
      )
      .bind(PROFILE)
      .run()
  ).meta.last_row_id;
  // The bill is due on the 15th at 40; the charge came in at 46.5, so the matcher asks about it.
  await realDb.batch([
    realDb
      .prepare(
        `INSERT INTO bills (profile_id, name, amount, frequency, day_of_month, due_date, is_active, type)
         VALUES (?, ?, 40, 'monthly', 15, '2026-01-15', 1, 'bill')`
      )
      .bind(PROFILE, BILL),
    realDb
      .prepare(
        `INSERT INTO transactions (profile_id, description, amount, type, date, currency, amount_local, account_id)
         VALUES (?, 'LANTERN ST WATER 0042', 46.5, 'expense', '2026-12-14', 'EUR', 46.5, ?)`
      )
      .bind(PROFILE, account),
  ]);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-18T10:00:00Z'));
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
});

afterEach(async () => {
  vi.useRealTimers();
  await removeRows();
});

const stored = () =>
  realDb
    .prepare('SELECT inputs, ran_inputs, answer FROM bill_matcher_runs WHERE profile_id = ?')
    .bind(PROFILE)
    .first<{ inputs: number; ran_inputs: number | null; answer: string | null }>();

const erase = async (path: string) => {
  const res = await SELF.fetch(`https://example.com${path}`, {
    method: 'DELETE',
    headers: { Cookie: cookie, 'X-Profile-Id': String(PROFILE) },
  });
  expect(res.status, await res.clone().text()).toBe(200);
};

describe("an erase takes the bill matcher's answer", () => {
  for (const path of ['/api/profile/data', '/api/clear-all']) {
    it(`${path} erases the answer and moves inputs on`, async () => {
      await checkBillPayments(realDb, PROFILE, '2026-12-18');
      const before = await stored();
      expect(before?.answer, 'the run stored its answer').toContain(BILL);

      await erase(path);

      const after = await stored();
      expect(after?.answer ?? null).toBeNull();
      expect(after?.ran_inputs ?? null).toBeNull();
      expect(after!.inputs).toBeGreaterThan(before!.inputs);
    });
  }

  it('a run under way when the profile is reset does not store what it read over a later run', async () => {
    // The profile's first run has read its charges when the reset lands, and a second run reads
    // the reset profile whole before the first one ends. A row deleted by the reset would let the
    // second run start again from the number the first began on, and the first run's answer would
    // then stand over it.
    const racing = dbWithStep(realDb, /NOT EXISTS \(SELECT 1 FROM bill_payments p/, async () => {
      await erase('/api/profile/data');
      await checkBillPayments(realDb, PROFILE, '2026-12-18');
    });
    await checkBillPayments(racing.db, PROFILE, '2026-12-18');
    expect(racing.ran()).toBe(true);

    expect((await stored())?.answer ?? '').not.toContain(BILL);
    const next = await checkBillPayments(realDb, PROFILE, '2026-12-18');
    expect(JSON.stringify(next)).not.toContain(BILL);
  });
});
