/**
 * Verifies migration 0050_people_ledger.sql's cross-profile leg migration rule:
 * - Ordinary "Borrowed" / "Reimbursements" categories and their non-transfer rows are NEVER touched.
 * - Cross-profile legs (`transfer_group_id IS NOT NULL AND transfer_role IN ('borrowed', 'reimbursement')`)
 *   move into a dedicated `holds_loans = 1, exclude_from_totals = 1` category with a non-clashing name.
 */
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import migrationSql from '../migrations/0050_people_ledger.sql?raw';

const USER_ID = 98410;
const PROFILE_A = 98411;
const PROFILE_B = 98412;

/** Extract the idempotent DML migration statements from 0050_people_ledger.sql (skipping DDL already applied). */
function dmlStatementsFrom0050(): string[] {
  const withoutComments = migrationSql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  return withoutComments
    .split(';')
    .map((s) => s.trim())
    .filter((s) => /^(INSERT|UPDATE)\b/i.test(s));
}

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM transactions WHERE profile_id IN (?, ?)').bind(
      PROFILE_A,
      PROFILE_B
    ),
    env.DB.prepare('DELETE FROM people WHERE profile_id IN (?, ?)').bind(PROFILE_A, PROFILE_B),
    env.DB.prepare('DELETE FROM accounts WHERE profile_id IN (?, ?)').bind(PROFILE_A, PROFILE_B),
    env.DB.prepare('DELETE FROM categories WHERE profile_id IN (?, ?)').bind(PROFILE_A, PROFILE_B),
    env.DB.prepare('DELETE FROM profiles WHERE id IN (?, ?)').bind(PROFILE_A, PROFILE_B),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER_ID),
  ]);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, 'mig50@example.test', 'pbkdf2$100000$x$y', 'password', 1, 1, 'free')"
    ).bind(USER_ID),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Mine')").bind(
      PROFILE_A,
      USER_ID
    ),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Partner')").bind(
      PROFILE_B,
      USER_ID
    ),
    env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, balance, currency) VALUES (98421, ?, 'Main', 'giro', 1000, 'EUR')"
    ).bind(PROFILE_A),
    env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, balance, currency) VALUES (98422, ?, 'Partner Acc', 'giro', 500, 'EUR')"
    ).bind(PROFILE_B),
  ]);
});

describe('migration 0050_people_ledger cross-profile leg migration', () => {
  it('moves only cross-profile borrowed/reimbursement legs into a non-clashing holds_loans category and leaves ordinary Borrowed/Reimbursements untouched', async () => {
    // Seed pre-migration state: ordinary Borrowed (expense) and Reimbursements (income) categories
    // holding BOTH ordinary transactions and pre-migration cross-profile legs.
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO categories (id, profile_id, name, type, color, icon, exclude_from_totals, holds_loans) VALUES (98431, ?, 'Borrowed', 'expense', '#ef4444', 'tag', 0, 0)"
      ).bind(PROFILE_A),
      env.DB.prepare(
        "INSERT INTO categories (id, profile_id, name, type, color, icon, exclude_from_totals, holds_loans) VALUES (98432, ?, 'Reimbursements', 'income', '#10b981', 'tag', 0, 0)"
      ).bind(PROFILE_A),
      // Ordinary row in Borrowed (MUST stay untouched!)
      env.DB.prepare(
        "INSERT INTO transactions (id, profile_id, account_id, category_id, type, amount, amount_local, currency, date, description) VALUES (98441, ?, 98421, 98431, 'expense', 30, 30, 'EUR', '2026-04-01', 'Ordinary expense in Borrowed')"
      ).bind(PROFILE_A),
      // Ordinary row in Reimbursements (MUST stay untouched!)
      env.DB.prepare(
        "INSERT INTO transactions (id, profile_id, account_id, category_id, type, amount, amount_local, currency, date, description) VALUES (98442, ?, 98421, 98432, 'income', 45, 45, 'EUR', '2026-04-02', 'Work travel refund')"
      ).bind(PROFILE_A),
      // Pre-migration cross-profile legs sitting in those ordinary categories (MUST move!)
      env.DB.prepare(
        "INSERT INTO transactions (id, profile_id, account_id, category_id, type, amount, amount_local, currency, date, description, transfer_group_id, transfer_role) VALUES (98443, ?, 98421, 98431, 'expense', 200, 200, 'EUR', '2026-04-03', 'Household loan out', 'grp-mig-1', 'borrowed')"
      ).bind(PROFILE_A),
      env.DB.prepare(
        "INSERT INTO transactions (id, profile_id, account_id, category_id, type, amount, amount_local, currency, date, description, transfer_group_id, transfer_role) VALUES (98444, ?, 98421, 98432, 'income', 80, 80, 'EUR', '2026-04-05', 'Household payback in', 'grp-mig-2', 'reimbursement')"
      ).bind(PROFILE_A),
    ]);

    const dml = dmlStatementsFrom0050();
    expect(dml.length).toBeGreaterThanOrEqual(2);
    for (const sql of dml) {
      await env.DB.prepare(sql).run();
    }

    // 1. Ordinary Borrowed & Reimbursements categories remain holds_loans = 0, exclude_from_totals = 0.
    const ordinaryCats = (
      await env.DB.prepare(
        'SELECT id, name, holds_loans, exclude_from_totals FROM categories WHERE id IN (98431, 98432) ORDER BY id'
      ).all<{ id: number; name: string; holds_loans: number; exclude_from_totals: number }>()
    ).results;
    expect(ordinaryCats).toEqual([
      { id: 98431, name: 'Borrowed', holds_loans: 0, exclude_from_totals: 0 },
      { id: 98432, name: 'Reimbursements', holds_loans: 0, exclude_from_totals: 0 },
    ]);

    // 2. Ordinary rows remain in their original categories.
    const ordinaryTxs = (
      await env.DB.prepare(
        'SELECT id, category_id FROM transactions WHERE id IN (98441, 98442) ORDER BY id'
      ).all<{ id: number; category_id: number }>()
    ).results;
    expect(ordinaryTxs).toEqual([
      { id: 98441, category_id: 98431 },
      { id: 98442, category_id: 98432 },
    ]);

    // 3. New holds_loans = 1, exclude_from_totals = 1 categories were created with non-clashing names.
    const loanCats = (
      await env.DB.prepare(
        'SELECT id, name, type, holds_loans, exclude_from_totals FROM categories WHERE profile_id = ? AND holds_loans = 1 ORDER BY type'
      )
        .bind(PROFILE_A)
        .all<{
          id: number;
          name: string;
          type: string;
          holds_loans: number;
          exclude_from_totals: number;
        }>()
    ).results;
    expect(loanCats).toHaveLength(2);
    const expLoanCat = loanCats.find((c) => c.type === 'expense')!;
    const incLoanCat = loanCats.find((c) => c.type === 'income')!;
    expect(expLoanCat.name).toBe('Loans'); // 'Borrowed' was already taken in PROFILE_A!
    expect(expLoanCat.exclude_from_totals).toBe(1);
    expect(incLoanCat.exclude_from_totals).toBe(1);

    // 4. ONLY the cross-profile legs moved to the new holds_loans categories.
    const legTxs = (
      await env.DB.prepare(
        'SELECT id, category_id FROM transactions WHERE id IN (98443, 98444) ORDER BY id'
      ).all<{ id: number; category_id: number }>()
    ).results;
    expect(legTxs).toEqual([
      { id: 98443, category_id: expLoanCat.id },
      { id: 98444, category_id: incLoanCat.id },
    ]);
  });
});
