import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { freshImportTypes, syncTypes } from '../../shared/importCategoryTypes';
import { executeImport } from '../src/routes/imports';

/**
 * A refund row often carries the category it refunds in Means of Payment and the account in
 * Category. The types Map columns, Sync and the cron give a sheet typed every Means of Payment
 * value as an account, so a Sync created an account for each category that had a refund (an
 * account "Clothes" beside the category) and booked the refund into it. A category stays a
 * category now (shared/importCategoryTypes.ts). The local-first mirror is
 * frontend/src/core/storage/__tests__/importFlow.refundTyping.test.ts.
 */

const PROFILE = 990;
const MAPPING = { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 };

const SHEET: string[][] = [
  ['2026-03-01', 'Shoes', '40.00', 'Clothes', 'Main Card', 'Expense'],
  ['2026-03-02', 'Shirt', '25.00', 'Clothes', 'Main Card', 'Expense'],
  ['2026-03-05', 'Shoes returned', '40.00', 'Main Card', 'Clothes', 'Income'],
  ['2026-03-06', 'To the jar', '100.00', 'Coin Jar', 'Main Card', 'Transfer'],
];

beforeEach(async () => {
  for (const table of [
    'transactions',
    'account_balance_history',
    'accounts',
    'categories',
    'profiles',
    'users',
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version) VALUES (99, 'refundtyping@example.com', 'password', 1)"
    ),
    env.DB.prepare(`INSERT INTO profiles (id, user_id, name) VALUES (${PROFILE}, 99, 'Main')`),
  ]);
});

async function accountNames(): Promise<string[]> {
  const { results } = await env.DB.prepare(
    'SELECT name FROM accounts WHERE profile_id = ? ORDER BY name'
  )
    .bind(PROFILE)
    .all<{ name: string }>();
  return results.map((r) => r.name);
}

describe('a sheet with a refund written the other way round', () => {
  it('creates no account for the category in its Means of Payment, imported fresh', async () => {
    const outcome = await executeImport(env.DB, PROFILE, {
      rows: SHEET,
      mapping: MAPPING,
      categoryTypes: freshImportTypes(SHEET, MAPPING),
    });
    expect(outcome.status).toBe(200);
    expect(outcome.body.created_accounts).toEqual(['Main Card', 'Coin Jar']);
    expect(await accountNames()).toEqual(['Coin Jar', 'Main Card']);
  });

  it('creates no account for it on a Sync either', async () => {
    const outcome = await executeImport(env.DB, PROFILE, {
      rows: SHEET,
      mapping: MAPPING,
      categoryTypes: syncTypes(SHEET, MAPPING, { 'Main Card': 'account' }) ?? {},
    });
    expect(outcome.status).toBe(200);
    expect(await accountNames()).toEqual(['Coin Jar', 'Main Card']);
  });
});
