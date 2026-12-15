import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { env, SELF } from 'cloudflare:test';
import { restoreBackup } from '../src/backup';
import { executeImport } from '../src/routes/imports';
import { sessionCookie } from './helpers/session';

const USER_ID = 98601;
const PROFILE_A = 98611;
const PROFILE_B = 98612;
const ACCT_A = 98621;

describe('People Ledger hardening: backup validation, chunked people import, and linked_profile_id uniqueness', () => {
  let cookie: string;

  async function cleanup() {
    const pids = (
      await env.DB.prepare('SELECT id FROM profiles WHERE user_id = ?')
        .bind(USER_ID)
        .all<{ id: number }>()
    ).results.map((r) => r.id);
    const allPids = [...new Set([PROFILE_A, PROFILE_B, ...pids])];
    const ph = allPids.map(() => '?').join(',');
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM transaction_sources WHERE profile_id IN (${ph})`).bind(
        ...allPids
      ),
      env.DB.prepare(`DELETE FROM transactions WHERE profile_id IN (${ph})`).bind(...allPids),
      env.DB.prepare(`DELETE FROM people WHERE profile_id IN (${ph})`).bind(...allPids),
      env.DB.prepare(`DELETE FROM categories WHERE profile_id IN (${ph})`).bind(...allPids),
      env.DB.prepare(`DELETE FROM accounts WHERE profile_id IN (${ph})`).bind(...allPids),
      env.DB.prepare(`DELETE FROM settings WHERE profile_id IN (${ph})`).bind(...allPids),
      env.DB.prepare(`DELETE FROM profiles WHERE id IN (${ph})`).bind(...allPids),
      env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER_ID),
    ]);
  }

  beforeEach(async () => {
    await cleanup();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO users (id, email, password_hash, email_verified, plan) VALUES (?, 'people-hardening@example.test', 'x', 1, 'ultimate')"
      ).bind(USER_ID),
      env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Main')").bind(
        PROFILE_A,
        USER_ID
      ),
      env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Partner')").bind(
        PROFILE_B,
        USER_ID
      ),
      env.DB.prepare(
        "INSERT INTO accounts (id, profile_id, name, type, currency, balance, starting_balance) VALUES (?, ?, 'Checking', 'giro', 'EUR', 1000, 1000)"
      ).bind(ACCT_A, PROFILE_A),
    ]);
    cookie = await sessionCookie(USER_ID, 'people-hardening@example.test');
  });

  afterEach(cleanup);

  function baseBackup() {
    return {
      version: '3.0.0',
      export_date: '2026-05-10T00:00:00.000Z',
      storage_mode: 'self-hosted',
      profiles: [
        { id: 1, name: 'Main' },
        { id: 2, name: 'Partner' },
      ],
      categories: [
        {
          id: 10,
          profile_id: 1,
          name: 'Loans',
          type: 'expense',
          color: '#f59e0b',
          icon: 'arrow-left-right',
          holds_loans: 1,
          exclude_from_totals: 0,
        },
      ],
      people: [
        { id: 100, profile_id: 1, name: 'Ana', note: '', linked_profile_id: 2 },
        { id: 101, profile_id: 1, name: 'Ben', note: '', linked_profile_id: 2 },
        { id: 102, profile_id: 1, name: 'Self', note: '', linked_profile_id: 1 },
        { id: 200, profile_id: 2, name: 'OtherProfilePerson', note: '', linked_profile_id: null },
      ],
      accounts: [
        {
          id: 20,
          profile_id: 1,
          name: 'Checking',
          type: 'giro',
          currency: 'EUR',
          balance: 500,
          starting_balance: 500,
        },
      ],
      transactions: [
        {
          id: 30,
          profile_id: 1,
          account_id: 20,
          category_id: 10,
          type: 'expense',
          amount: 50,
          amount_local: 50,
          currency: 'EUR',
          date: '2026-05-01',
          description: 'Loan to Ana',
          person_id: 100,
          loan_role: '',
        },
      ],
      budgets: [],
      goals: [],
      loans: [],
      settings: {},
    };
  }

  it('rejects cross-profile person_id and invalid loan_role with 422 on restore', async () => {
    const crossProfile = baseBackup();
    crossProfile.transactions[0]!.person_id = 200; // belongs to profile 2, tx is in profile 1
    await expect(restoreBackup(env, USER_ID, crossProfile)).rejects.toMatchObject({
      statusCode: 422,
    });

    const badRole = baseBackup();
    badRole.transactions[0]!.loan_role = 'gifted';
    await expect(restoreBackup(env, USER_ID, badRole)).rejects.toMatchObject({ statusCode: 422 });
  });

  it('sanitizes self/duplicate linked_profile_id, normalizes blank loan_role, and keeps exclude_from_totals=1 on holds_loans categories', async () => {
    const res = await restoreBackup(env, USER_ID, baseBackup());
    expect(res.profiles_restored).toBe(2);

    const restoredCats = (
      await env.DB.prepare(
        'SELECT name, holds_loans, exclude_from_totals FROM categories WHERE profile_id = ?'
      )
        .bind(res.first_profile_id)
        .all<{ name: string; holds_loans: number; exclude_from_totals: number }>()
    ).results;
    expect(restoredCats).toEqual([{ name: 'Loans', holds_loans: 1, exclude_from_totals: 1 }]);

    const restoredPeople = (
      await env.DB.prepare(
        'SELECT name, linked_profile_id FROM people WHERE profile_id = ? ORDER BY name'
      )
        .bind(res.first_profile_id)
        .all<{ name: string; linked_profile_id: number | null }>()
    ).results;
    const ana = restoredPeople.find((p) => p.name === 'Ana')!;
    const ben = restoredPeople.find((p) => p.name === 'Ben')!;
    const self = restoredPeople.find((p) => p.name === 'Self')!;
    expect(ana.linked_profile_id).not.toBeNull();
    expect(ana.linked_profile_id).not.toBe(res.first_profile_id);
    // Duplicate linked_profile_id and self-link were cleared to null instead of failing uniqueness.
    expect(ben.linked_profile_id).toBeNull();
    expect(self.linked_profile_id).toBeNull();

    const restoredTx = await env.DB.prepare(
      'SELECT loan_role FROM transactions WHERE profile_id = ?'
    )
      .bind(res.first_profile_id)
      .first<{ loan_role: string | null }>();
    expect(restoredTx?.loan_role).toBeNull();
  });

  it('enforces partial unique index idx_people_profile_linked while allowing multiple NULLs', async () => {
    // Two people with NULL linked_profile_id in the same profile succeed.
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO people (profile_id, name, name_key, linked_profile_id) VALUES (?, 'P1', 'p1', NULL)"
      ).bind(PROFILE_A),
      env.DB.prepare(
        "INSERT INTO people (profile_id, name, name_key, linked_profile_id) VALUES (?, 'P2', 'p2', NULL)"
      ).bind(PROFILE_A),
      env.DB.prepare(
        "INSERT INTO people (profile_id, name, name_key, linked_profile_id) VALUES (?, 'P3', 'p3', ?)"
      ).bind(PROFILE_A, PROFILE_B),
    ]);

    // Direct duplicate (profile_id, linked_profile_id) violates the partial unique index.
    await expect(
      env.DB.prepare(
        "INSERT INTO people (profile_id, name, name_key, linked_profile_id) VALUES (?, 'P4', 'p4', ?)"
      )
        .bind(PROFILE_A, PROFILE_B)
        .run()
    ).rejects.toThrow();

    // API rejects duplicate linked_profile_id with 409.
    const dupRes = await SELF.fetch('https://api.example.com/api/people', {
      method: 'POST',
      headers: {
        Cookie: cookie,
        'Content-Type': 'application/json',
        'X-Profile-Id': String(PROFILE_A),
      },
      body: JSON.stringify({ name: 'P5', linked_profile_id: PROFILE_B }),
    });
    expect(dupRes.status).toBe(409);
  });

  it('chunks plan.people inserts cleanly when importing more than 80 distinct people', async () => {
    const rows = Array.from({ length: 95 }, (_, i) => [
      `2026-05-${String((i % 28) + 1).padStart(2, '0')}`,
      `Loan #${i + 1}`,
      `-${10 + i}.00`,
      'Borrowed',
      'Checking',
      'Expense',
      `Person ${String(i + 1).padStart(3, '0')}`,
      '',
    ]);
    const outcome = await executeImport(env.DB, PROFILE_A, {
      rows,
      mapping: {
        date: 0,
        description: 1,
        amount: 2,
        category: 3,
        means_of_payment: 4,
        type: 5,
        beneficiary: 6,
        payor: 7,
      },
      categoryTypes: { Checking: 'account', Borrowed: 'loan' },
      pickedCategoryTypes: ['Borrowed'],
      defaultCurrency: 'EUR',
    });
    expect(outcome.status).toBe(200);
    expect(outcome.body.imported).toBe(95);

    const countRow = await env.DB.prepare('SELECT COUNT(*) AS n FROM people WHERE profile_id = ?')
      .bind(PROFILE_A)
      .first<{ n: number }>();
    expect(countRow?.n).toBe(95);
  });
});
