import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { restoreBackup } from '../src/backup';

const USER_ID = 98731;

// A forgive row names the person whose loan it closes. A restore gives every person a new id, so
// the row must follow its person to the new id; a file that names someone it does not carry, or
// someone in another profile, is refused with a 422 instead of failing on the foreign key.
describe('restoring a forgive row', () => {
  async function cleanup() {
    const pids = (
      await env.DB.prepare('SELECT id FROM profiles WHERE user_id = ?')
        .bind(USER_ID)
        .all<{ id: number }>()
    ).results.map((r) => r.id);
    if (pids.length > 0) {
      const ph = pids.map(() => '?').join(',');
      await env.DB.batch([
        env.DB.prepare(`DELETE FROM transactions WHERE profile_id IN (${ph})`).bind(...pids),
        env.DB.prepare(`DELETE FROM people WHERE profile_id IN (${ph})`).bind(...pids),
        env.DB.prepare(`DELETE FROM categories WHERE profile_id IN (${ph})`).bind(...pids),
        env.DB.prepare(`DELETE FROM settings WHERE profile_id IN (${ph})`).bind(...pids),
        env.DB.prepare(`DELETE FROM profiles WHERE id IN (${ph})`).bind(...pids),
      ]);
    }
    await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER_ID).run();
  }

  beforeEach(async () => {
    await cleanup();
    await env.DB.prepare(
      "INSERT INTO users (id, email, password_hash, email_verified, plan) VALUES (?, 'forgive-restore@example.test', 'x', 1, 'ultimate')"
    )
      .bind(USER_ID)
      .run();
  });

  afterEach(cleanup);

  function backupWithForgiveRow(forgivesPersonId: unknown) {
    return {
      version: '3.0.0',
      export_date: '2026-03-02T00:00:00.000Z',
      storage_mode: 'self-hosted',
      profiles: [
        { id: 1, name: 'Main' },
        { id: 2, name: 'Partner' },
      ],
      categories: [
        { id: 11, profile_id: 1, name: 'Gifts', type: 'expense', color: '#0ea5e9', icon: 'gift' },
      ],
      people: [
        { id: 100, profile_id: 1, name: 'Ana', note: '', linked_profile_id: null },
        { id: 200, profile_id: 2, name: 'Rafa', note: '', linked_profile_id: null },
      ],
      accounts: [],
      transactions: [
        {
          id: 30,
          profile_id: 1,
          account_id: null,
          category_id: 11,
          type: 'expense',
          amount: 36.5,
          amount_local: 36.5,
          currency: 'EUR',
          date: '2026-03-01',
          description: "Forgave the rest of Ana's loan",
          person_id: null,
          loan_role: null,
          forgives_person_id: forgivesPersonId,
        },
      ],
      budgets: [],
      goals: [],
      loans: [],
      settings: {},
    };
  }

  it('moves the row to its person under the new id', async () => {
    await restoreBackup(env, USER_ID, backupWithForgiveRow(100));
    const ana = await env.DB.prepare(
      "SELECT pe.id FROM people pe JOIN profiles p ON p.id = pe.profile_id WHERE p.user_id = ? AND pe.name = 'Ana'"
    )
      .bind(USER_ID)
      .first<{ id: number }>();
    const row = await env.DB.prepare(
      'SELECT t.forgives_person_id, t.account_id FROM transactions t JOIN profiles p ON p.id = t.profile_id WHERE p.user_id = ?'
    )
      .bind(USER_ID)
      .first<{ forgives_person_id: number | null; account_id: number | null }>();
    expect(ana).not.toBeNull();
    expect(row).toEqual({ forgives_person_id: ana!.id, account_id: null });
  });

  it('refuses a row that names a person the file does not carry', async () => {
    await expect(restoreBackup(env, USER_ID, backupWithForgiveRow(999))).rejects.toMatchObject({
      statusCode: 422,
      message: 'transactions[0].forgives_person_id references missing id 999',
    });
  });

  it('refuses a row that names a person in another profile', async () => {
    await expect(restoreBackup(env, USER_ID, backupWithForgiveRow(200))).rejects.toMatchObject({
      statusCode: 422,
      message: 'transactions[0].forgives_person_id references person 200 in another profile',
    });
  });
});
