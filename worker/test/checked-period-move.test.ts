/**
 * Import anyway with the check moved (6.1.0, worker/src/routes/imports.ts releaseWrite): the
 * rows, the check's move and the end of the wait land in one batch that every statement guards on
 * the held sources still being held. Two requests at the same moment give one row and one move.
 * Every value is invented.
 */
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { importCheckedPeriod } from '../src/checked-period';
import { executeImport } from '../src/routes/imports';
import { dbWithStepAt, realDb } from './helpers/racing-db';
import type { CheckedPeriodRequest } from '../../shared/checkedPeriod';

const PROFILE = 97800;
let everyday = 0;
let item = 0;

beforeEach(async () => {
  for (const table of [
    'transfer_reviews',
    'transaction_sources',
    'transactions',
    'account_anchors',
    'accounts',
    'categories',
    'profiles',
    'users',
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version) VALUES (978, 'moved@example.com', 'password', 1)"
    ),
    env.DB.prepare(`INSERT INTO profiles (id, user_id, name) VALUES (${PROFILE}, 978, 'Main')`),
  ]);
  everyday = (await env.DB.prepare(
    "INSERT INTO accounts (name, type, currency, balance, starting_balance, starting_date, profile_id) VALUES ('Everyday', 'giro', 'EUR', 1000, 1000, '2026-10-01', ?) RETURNING id"
  )
    .bind(PROFILE)
    .first<{ id: number }>())!.id;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO account_anchors (profile_id, account_id, as_of_date, balance, currency, source) VALUES (?, ?, '2026-10-01', 1000, 'EUR', 'migrated')"
    ).bind(PROFILE, everyday),
    env.DB.prepare(
      "INSERT INTO account_anchors (profile_id, account_id, as_of_date, balance, currency, source, drift_at_save, rows_at_save, rows_from) VALUES (?, ?, '2026-11-30', 1000, 'EUR', 'you', 0, 0, '2026-10-01')"
    ).bind(PROFILE, everyday),
  ]);
  const { status } = await executeImport(realDb, PROFILE, {
    rows: [['2026-11-10', 'Market', '-10.25', 'Food', 'Everyday', 'expense']],
    mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
    categoryTypes: { Food: 'expense', Everyday: 'account' },
    defaultCurrency: 'EUR',
    importId: 'moved-1',
    today: '2026-12-10',
  });
  expect(status).toBe(200);
  item = (await env.DB.prepare(
    "SELECT id FROM transfer_reviews WHERE profile_id = ? AND kind = 'checked_period'"
  )
    .bind(PROFILE)
    .first<{ id: number }>())!.id;
});

const moveIt = (): CheckedPeriodRequest => ({
  ids: [item],
  accountId: null,
  asOfDate: null,
  dryRun: false,
  confirm: false,
  check: 'move',
});

async function state() {
  const rows = await env.DB.prepare('SELECT COUNT(*) AS n FROM transactions WHERE profile_id = ?')
    .bind(PROFILE)
    .first<{ n: number }>();
  const check = await env.DB.prepare(
    "SELECT balance, rows_at_save FROM account_anchors WHERE account_id = ? AND source = 'you'"
  )
    .bind(everyday)
    .first<{ balance: number; rows_at_save: number }>();
  const account = await env.DB.prepare('SELECT balance FROM accounts WHERE id = ?')
    .bind(everyday)
    .first<{ balance: number }>();
  const waiting = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM transfer_reviews WHERE profile_id = ? AND kind = 'checked_period'"
  )
    .bind(PROFILE)
    .first<{ n: number }>();
  const held = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM transaction_sources WHERE profile_id = ? AND status <> 'active'"
  )
    .bind(PROFILE)
    .first<{ n: number }>();
  return {
    rows: rows!.n,
    check: check!.balance,
    rowsAtSave: check!.rows_at_save,
    balance: account!.balance,
    waiting: waiting!.n,
    held: held!.n,
  };
}

const ONCE = { rows: 1, check: 989.75, rowsAtSave: 1, balance: 989.75, waiting: 0, held: 0 };

describe('Import anyway with the check moved, two at once', () => {
  it('lands the second request nothing when the first ended the wait while it planned', async () => {
    let second: Awaited<ReturnType<typeof importCheckedPeriod>> | null = null;
    // The first request plans its write (a dry run first, then the write's own read of the
    // checks); the second runs whole in between.
    const racing = dbWithStepAt(realDb, /FROM account_anchors WHERE account_id IN/, 2, async () => {
      second = await importCheckedPeriod(realDb, PROFILE, moveIt());
    });
    const first = await importCheckedPeriod(racing.db, PROFILE, moveIt());
    expect(racing.ran()).toBe(true);
    expect(second).toMatchObject({ status: 200, body: { imported: 1, refused: [] } });
    expect(first).toMatchObject({
      status: 200,
      body: {
        imported: 0,
        refused: [{ id: item, error: `Row ${item} no longer waits at a balance check.` }],
      },
    });
    expect(await state()).toEqual(ONCE);
  });

  it('gives one row and one move for two requests sent together', async () => {
    const answers = await Promise.all([
      importCheckedPeriod(realDb, PROFILE, moveIt()),
      importCheckedPeriod(realDb, PROFILE, moveIt()),
    ]);
    const imported = answers.map((a) => (a.body as { imported?: number }).imported ?? 0);
    expect(imported.sort()).toEqual([0, 1]);
    expect(await state()).toEqual(ONCE);
  });
});
