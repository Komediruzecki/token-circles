/**
 * Import anyway under the soft lock when a check arrives mid-request (L4a, worker/src/checked-
 * period.ts). The request asks first for the whole of it, from a dry run; the write itself asks
 * again, so a check saved between the two still stops it. Every value is invented.
 */
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { importCheckedPeriod } from '../src/checked-period';
import { executeImport } from '../src/routes/imports';
import { dbWithStep, realDb } from './helpers/racing-db';

const PROFILE = 97700;
let everyday = 0;

async function saveCheck(): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO account_anchors (profile_id, account_id, as_of_date, balance, currency, source, drift_at_save) VALUES (?, ?, '2026-11-30', 1000, 'EUR', 'you', 0)"
  )
    .bind(PROFILE, everyday)
    .run();
}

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
      "INSERT INTO users (id, email, auth_provider, token_version) VALUES (977, 'checked@example.com', 'password', 1)"
    ),
    env.DB.prepare(`INSERT INTO profiles (id, user_id, name) VALUES (${PROFILE}, 977, 'Main')`),
  ]);
  everyday = (await env.DB.prepare(
    "INSERT INTO accounts (name, type, currency, balance, starting_balance, starting_date, profile_id) VALUES ('Everyday', 'giro', 'EUR', 1000, 1000, '2026-10-01', ?) RETURNING id"
  )
    .bind(PROFILE)
    .first<{ id: number }>())!.id;
  await env.DB.prepare(
    "INSERT INTO account_anchors (profile_id, account_id, as_of_date, balance, currency, source) VALUES (?, ?, '2026-10-01', 1000, 'EUR', 'migrated')"
  )
    .bind(PROFILE, everyday)
    .run();
  await saveCheck();
});

describe('Import anyway when a check arrives mid-request', () => {
  it('leaves the row waiting, in the soft lock words, rather than change the new check', async () => {
    const { status } = await executeImport(realDb, PROFILE, {
      rows: [['2026-11-10', 'Market', '-10.25', 'Food', 'Everyday', 'expense']],
      mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
      categoryTypes: { Food: 'expense', Everyday: 'account' },
      defaultCurrency: 'EUR',
      importId: 'race-1',
      today: '2026-12-10',
    });
    expect(status).toBe(200);
    const item = await env.DB.prepare(
      "SELECT id FROM transfer_reviews WHERE profile_id = ? AND kind = 'checked_period'"
    )
      .bind(PROFILE)
      .first<{ id: number }>();
    expect(item).not.toBeNull();
    // The check goes, so the request asks nothing first; it is saved again before the write.
    await env.DB.prepare("DELETE FROM account_anchors WHERE source = 'you'").run();
    const racing = dbWithStep(realDb, /FROM account_anchors WHERE account_id IN/, saveCheck);

    const { status: answered, body } = await importCheckedPeriod(racing.db, PROFILE, {
      ids: [item!.id],
      accountId: null,
      asOfDate: null,
      dryRun: false,
      confirm: false,
    });
    expect(racing.ran()).toBe(true);
    expect(answered).toBe(200);
    expect(body).toMatchObject({
      imported: 0,
      refused: [
        { id: item!.id, error: 'This changes your 30 Nov 2026 check by 10.25. Change it anyway?' },
      ],
    });
    const rows = await env.DB.prepare('SELECT COUNT(*) AS n FROM transactions WHERE profile_id = ?')
      .bind(PROFILE)
      .first<{ n: number }>();
    expect(rows?.n).toBe(0);
    const still = await env.DB.prepare('SELECT status FROM transfer_reviews WHERE id = ?')
      .bind(item!.id)
      .first<{ status: string }>();
    expect(still?.status).toBe('open');
  });
});
