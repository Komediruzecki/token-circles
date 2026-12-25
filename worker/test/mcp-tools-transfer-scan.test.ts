/**
 * The stored-row cleanup scan tool (`scan_transfer_reviews`, L4b) and its concurrent-edit guard:
 * dry-run default, live link + review creation, `link: false` review-only mode, write-scope check,
 * and 409 ROW_GUARD_MESSAGES when a transaction changes between read and write.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ROW_GUARD_MESSAGES } from '../../shared/rowGuard';
import { transferPairKey } from '../../shared/transferLinks';
import { mintApiToken } from '../src/apitoken';
import { executeImport } from '../src/routes/imports';
import { scanTransferReviews } from '../src/transfer-reviews';
import { dbWithStep, realDb } from './helpers/racing-db';

const USER_ID = 9670;
const PROFILE_ID = 9671;
let secret = '';
let readOnly = '';

async function call(
  name: string,
  args: Record<string, unknown> = {},
  token = secret
): Promise<any> {
  const res = await SELF.fetch('https://api.example.com/mcp', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  return ((await res.json()) as any).result;
}

const unwrap = (r: any): any => {
  if (r?.isError) throw new Error(r.content[0].text);
  return r.structuredContent;
};

async function count(table: string): Promise<number> {
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE profile_id = ?`)
    .bind(PROFILE_ID)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

beforeAll(async () => {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, 'scan@example.com', 'pbkdf2$100000$x$y', 'password', 1, 1, 'advanced')"
  )
    .bind(USER_ID)
    .run();
  await env.DB.prepare("INSERT OR IGNORE INTO profiles (id, name, user_id) VALUES (?, 'S', ?)")
    .bind(PROFILE_ID, USER_ID)
    .run();
  secret = (
    await mintApiToken(env.DB, USER_ID, {
      name: 'scan',
      scopes: ['read', 'write', 'import'],
      defaultProfileId: PROFILE_ID,
    })
  ).secret;
  readOnly = (
    await mintApiToken(env.DB, USER_ID, {
      name: 'scan-ro',
      scopes: ['read'],
      defaultProfileId: PROFILE_ID,
    })
  ).secret;
});

beforeEach(async () => {
  for (const table of ['transfer_reviews', 'transaction_sources', 'transactions', 'accounts']) {
    await env.DB.prepare(`DELETE FROM ${table} WHERE profile_id = ?`).bind(PROFILE_ID).run();
  }
  for (const [name, balance] of [
    ['Checking', 1000],
    ['Jar', 0],
    ['Savings', 0],
  ] as const) {
    await env.DB.prepare(
      "INSERT INTO accounts (name, type, currency, balance, starting_balance, starting_date, profile_id) VALUES (?, 'giro', 'EUR', ?, ?, '2026-01-01', ?)"
    )
      .bind(name, balance, balance, PROFILE_ID)
      .run();
  }
  const { status, body } = await executeImport(realDb, PROFILE_ID, {
    rows: [
      ['2026-03-02', 'Card payment', '-40.00', 'Jar', 'Checking', 'Expense'],
      ['2026-03-01', 'Top-up from Checking', '40.00', 'Jar', 'Checking', 'Transfer'],
      ['2026-07-01', 'To savings', '100.00', 'Savings', 'Checking', 'Transfer'],
      ['2026-07-05', 'From checking', '100.00', 'Savings', 'Checking', 'Transfer'],
    ],
    mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
    categoryTypes: { Checking: 'account', Jar: 'account', Savings: 'account' },
    defaultCurrency: 'EUR',
    importId: 'mcp-scan-seed',
    handling: { mirroredMoves: 'keep-both' },
  });
  expect(status).toBe(200);
  expect(body).toMatchObject({ imported: 4, linked: 0, to_check: 0 });
});

describe('scan_transfer_reviews through MCP and row-guard concurrency', () => {
  it('defaults to dryRun, links clear pairs and opens reviews on live run, and enforces write scope', async () => {
    const preview = unwrap(await call('scan_transfer_reviews'));
    expect(preview).toMatchObject({ dry_run: true, linked: 1, opened: 1, skipped: 0 });
    expect(preview.items_preview).toHaveLength(2);
    expect(await count('transactions')).toBe(4);
    expect(await count('transfer_reviews')).toBe(0);

    const reviewOnly = unwrap(await call('scan_transfer_reviews', { link: false }));
    expect(reviewOnly).toMatchObject({ dry_run: true, linked: 0, opened: 2, skipped: 0 });
    expect(await count('transactions')).toBe(4);

    const refused = await call('scan_transfer_reviews', { dryRun: false }, readOnly);
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toContain('write');
    expect(await count('transactions')).toBe(4);

    const applied = unwrap(await call('scan_transfer_reviews', { dryRun: false }));
    expect(applied).toMatchObject({ dry_run: false, linked: 1, opened: 1, skipped: 0 });
    expect(await count('transactions')).toBe(3);

    const list = unwrap(await call('list_transfer_reviews'));
    expect(list.counts).toEqual({ pair: 1, card_wallet: 0, waiting: 0 });
  });

  it('refuses with 409 ROW_GUARD_MESSAGES.changed and loses neither row if a transaction changes mid-scan', async () => {
    const raced = dbWithStep(realDb, /FROM transfer_reviews WHERE profile_id = \?/, async () => {
      await realDb
        .prepare(
          "UPDATE transactions SET amount = 45, description = 'Edited elsewhere', updated_at = '2099-01-01 00:00:00' WHERE profile_id = ? AND description = 'Card payment'"
        )
        .bind(PROFILE_ID)
        .run();
    });

    const outcome = await scanTransferReviews(raced.db, PROFILE_ID, {
      dryRun: false,
      link: true,
    });
    expect(raced.ran()).toBe(true);
    expect(outcome).toEqual({ status: 409, body: { error: ROW_GUARD_MESSAGES.changed } });
    // Neither transaction was deleted or merged, and the concurrent edit stayed intact.
    expect(await count('transactions')).toBe(4);
    const edited = await realDb
      .prepare(
        'SELECT amount, description FROM transactions WHERE profile_id = ? AND description = ?'
      )
      .bind(PROFILE_ID, 'Edited elsewhere')
      .first<{ amount: number; description: string }>();
    expect(edited).toEqual({ amount: 45, description: 'Edited elsewhere' });
  });

  for (const status of ['kept_apart', 'open', 'dismissed'] as const) {
    it(`does not corrupt rows or sources if a concurrent ${status} review appears mid-scan`, async () => {
      const pairSources = await realDb
        .prepare(
          `SELECT s.id, s.transaction_id, t.description
             FROM transaction_sources s
             JOIN transactions t ON t.id = s.transaction_id
            WHERE s.profile_id = ? AND t.description IN ('Card payment', 'Top-up from Checking')
            ORDER BY s.id`
        )
        .bind(PROFILE_ID)
        .all<{ id: number; transaction_id: number; description: string }>();
      expect(pairSources.results).toHaveLength(2);
      const [first, second] = pairSources.results;
      const pairKey = transferPairKey(first!.id, second!.id);

      const raced = dbWithStep(realDb, /FROM transfer_reviews WHERE profile_id = \?/, async () => {
        await realDb
          .prepare(
            `INSERT INTO transfer_reviews (profile_id, kind, status, first_transaction_id,
                first_source_id, second_transaction_id, second_source_id, pair_key,
                proposed_amount, proposed_currency, proposed_date)
              VALUES (?, 'pair', ?, ?, ?, ?, ?, ?, 40, 'EUR', '2026-03-02')`
          )
          .bind(
            PROFILE_ID,
            status,
            first!.transaction_id,
            first!.id,
            second!.transaction_id,
            second!.id,
            pairKey
          )
          .run();
      });

      const outcome = await scanTransferReviews(raced.db, PROFILE_ID, {
        dryRun: false,
        link: true,
      });
      expect(raced.ran()).toBe(true);
      expect(outcome).toEqual({ status: 409, body: { error: ROW_GUARD_MESSAGES.changed } });

      // Neither transaction changed, neither source moved, and the review kept its exact status.
      expect(await count('transactions')).toBe(4);
      const sourcesAfter = await realDb
        .prepare(
          'SELECT id, transaction_id FROM transaction_sources WHERE profile_id = ? AND id IN (?, ?) ORDER BY id'
        )
        .bind(PROFILE_ID, first!.id, second!.id)
        .all<{ id: number; transaction_id: number }>();
      expect(sourcesAfter.results).toEqual([
        { id: first!.id, transaction_id: first!.transaction_id },
        { id: second!.id, transaction_id: second!.transaction_id },
      ]);
      const reviewAfter = await realDb
        .prepare('SELECT status FROM transfer_reviews WHERE profile_id = ? AND pair_key = ?')
        .bind(PROFILE_ID, pairKey)
        .first<{ status: string }>();
      expect(reviewAfter?.status).toBe(status);
    });
  }

  it('commits earlier links and skips a later conflicted link instead of returning 409', async () => {
    await realDb
      .prepare(
        "INSERT INTO accounts (name, type, currency, balance, starting_balance, starting_date, profile_id) VALUES ('Pocket', 'giro', 'EUR', 0, 0, '2026-01-01', ?)"
      )
      .bind(PROFILE_ID)
      .run();
    const extra = await executeImport(realDb, PROFILE_ID, {
      rows: [
        ['2026-04-02', 'Pocket card payment', '-25.00', 'Pocket', 'Checking', 'Expense'],
        ['2026-04-01', 'Top-up to Pocket', '25.00', 'Pocket', 'Checking', 'Transfer'],
      ],
      mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
      categoryTypes: { Checking: 'account', Pocket: 'account' },
      defaultCurrency: 'EUR',
      importId: 'mcp-scan-seed-2',
      handling: { mirroredMoves: 'keep-both' },
    });
    expect(extra.status).toBe(200);

    // Find the second auto-linkable pair (Pocket) and race a concurrent kept_apart insert right
    // after the first auto-linkable pair (Jar) commits its DELETE FROM transactions.
    const pocketSources = await realDb
      .prepare(
        `SELECT s.id, s.transaction_id
           FROM transaction_sources s
           JOIN transactions t ON t.id = s.transaction_id
          WHERE s.profile_id = ? AND t.description IN ('Pocket card payment', 'Top-up to Pocket')
          ORDER BY s.id`
      )
      .bind(PROFILE_ID)
      .all<{ id: number; transaction_id: number }>();
    expect(pocketSources.results).toHaveLength(2);
    const [pFirst, pSecond] = pocketSources.results;
    const pocketPairKey = transferPairKey(pFirst!.id, pSecond!.id);

    const raced = dbWithStep(realDb, /DELETE FROM transactions/, async () => {
      await realDb
        .prepare(
          `INSERT INTO transfer_reviews (profile_id, kind, status, first_transaction_id,
              first_source_id, second_transaction_id, second_source_id, pair_key,
              proposed_amount, proposed_currency, proposed_date)
            VALUES (?, 'pair', 'kept_apart', ?, ?, ?, ?, ?, 25, 'EUR', '2026-04-02')`
        )
        .bind(
          PROFILE_ID,
          pFirst!.transaction_id,
          pFirst!.id,
          pSecond!.transaction_id,
          pSecond!.id,
          pocketPairKey
        )
        .run();
    });

    const outcome = await scanTransferReviews(raced.db, PROFILE_ID, {
      dryRun: false,
      link: true,
    });
    expect(raced.ran()).toBe(true);
    expect(outcome.status).toBe(200);
    expect(outcome.body).toMatchObject({
      dry_run: false,
      linked: 1,
      opened: 1,
      skipped: 1,
    });
    // 6 initial rows -> 1 Jar pair linked (-1) -> 5 rows remain; Pocket rows and sources untouched.
    expect(await count('transactions')).toBe(5);
    const pocketSourcesAfter = await realDb
      .prepare(
        'SELECT id, transaction_id FROM transaction_sources WHERE profile_id = ? AND id IN (?, ?) ORDER BY id'
      )
      .bind(PROFILE_ID, pFirst!.id, pSecond!.id)
      .all<{ id: number; transaction_id: number }>();
    expect(pocketSourcesAfter.results).toEqual([
      { id: pFirst!.id, transaction_id: pFirst!.transaction_id },
      { id: pSecond!.id, transaction_id: pSecond!.transaction_id },
    ]);
  });
});
