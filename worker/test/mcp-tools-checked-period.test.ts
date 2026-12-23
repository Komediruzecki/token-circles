/**
 * The tools for rows waiting at a balance check (L4a, shared/checkedPeriod.ts): list them, import
 * them anyway, skip them. Each write runs as a dry run first, and importing asks before it changes
 * a check. Every account, date and amount is invented.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mintApiToken } from '../src/apitoken';
import { executeImport } from '../src/routes/imports';
import { realDb } from './helpers/racing-db';

const USER_ID = 9660;
const PROFILE_ID = 9661;
let secret = '';
let readOnly = '';
let everyday = 0;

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
    "INSERT OR IGNORE INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, 'waiting@example.com', 'pbkdf2$100000$x$y', 'password', 1, 1, 'advanced')"
  )
    .bind(USER_ID)
    .run();
  await env.DB.prepare("INSERT OR IGNORE INTO profiles (id, name, user_id) VALUES (?, 'W', ?)")
    .bind(PROFILE_ID, USER_ID)
    .run();
  secret = (
    await mintApiToken(env.DB, USER_ID, {
      name: 'waiting',
      scopes: ['read', 'write', 'import'],
      defaultProfileId: PROFILE_ID,
    })
  ).secret;
  readOnly = (
    await mintApiToken(env.DB, USER_ID, {
      name: 'waiting-ro',
      scopes: ['read'],
      defaultProfileId: PROFILE_ID,
    })
  ).secret;
});

beforeEach(async () => {
  for (const table of [
    'transfer_reviews',
    'transaction_sources',
    'transactions',
    'account_anchors',
    'accounts',
  ]) {
    await env.DB.prepare(`DELETE FROM ${table} WHERE profile_id = ?`).bind(PROFILE_ID).run();
  }
  everyday = (await env.DB.prepare(
    "INSERT INTO accounts (name, type, currency, balance, starting_balance, starting_date, profile_id) VALUES ('Everyday', 'giro', 'EUR', 1000, 1000, '2026-10-01', ?) RETURNING id"
  )
    .bind(PROFILE_ID)
    .first<{ id: number }>())!.id;
  // A check the rows match: it counts at once.
  unwrap(
    await call('add_anchors', {
      accountId: everyday,
      anchors: [{ date: '2026-11-30', balance: 1000 }],
      dryRun: false,
    })
  );
  const { status, body } = await executeImport(realDb, PROFILE_ID, {
    rows: [
      ['2026-11-10', 'Market', '-10.25', 'Food', 'Everyday', 'expense'],
      ['2026-11-12', 'Bakery', '-2.50', 'Food', 'Everyday', 'expense'],
      ['2026-12-03', 'Cafe', '-4.75', 'Food', 'Everyday', 'expense'],
    ],
    mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
    categoryTypes: { Food: 'expense', Everyday: 'account' },
    defaultCurrency: 'EUR',
    importId: 'mcp-waiting',
    today: '2026-12-10',
  });
  expect(status).toBe(200);
  expect(body).toMatchObject({ imported: 1 });
});

describe('rows waiting at a balance check, through MCP', () => {
  it('list_rows_waiting_at_checks lists the rows and the checks they wait at', async () => {
    const list = unwrap(await call('list_rows_waiting_at_checks'));
    expect(list.total).toBe(2);
    expect(list.items.map((item: any) => item.description)).toEqual(['Market', 'Bakery']);
    expect(list.checks).toEqual([
      expect.objectContaining({
        account_id: everyday,
        as_of_date: '2026-11-30',
        rows: 2,
        message: '2 rows wait at your 30 Nov 2026 check on Everyday.',
      }),
    ]);
    const none = unwrap(await call('list_rows_waiting_at_checks', { accountId: everyday + 1 }));
    expect(none).toEqual({ total: 0, items: [], checks: [], accounts: [] });
  });

  it('import_rows_waiting_at_checks runs as a dry run, then asks before it changes a check', async () => {
    const [market] = unwrap(await call('list_rows_waiting_at_checks')).items;
    const preview = unwrap(await call('import_rows_waiting_at_checks', { ids: [market.id] }));
    expect(preview).toMatchObject({ dry_run: true, imported: 1 });
    expect(preview.check_changes).toHaveLength(1);
    expect(await count('transactions')).toBe(1);

    const asked = await call('import_rows_waiting_at_checks', { ids: [market.id], dryRun: false });
    expect(asked.isError).toBe(true);
    expect(asked.content[0].text).toBe(
      'This changes your 30 Nov 2026 check by 10.25. Change it anyway?'
    );
    expect(await count('transactions')).toBe(1);

    const done = unwrap(
      await call('import_rows_waiting_at_checks', {
        ids: [market.id],
        confirmCheckChange: true,
        dryRun: false,
      })
    );
    expect(done).toMatchObject({ dry_run: false, imported: 1, items: [{ id: market.id }] });
    expect(await count('transactions')).toBe(2);
    expect(unwrap(await call('list_rows_waiting_at_checks')).total).toBe(1);
  });

  it('skip_rows_waiting_at_checks skips the rows of one check, and list_deleted_sources lists them', async () => {
    const preview = unwrap(
      await call('skip_rows_waiting_at_checks', { accountId: everyday, asOfDate: '2026-11-30' })
    );
    expect(preview).toMatchObject({ dry_run: true, skipped: 2 });
    expect(unwrap(await call('list_rows_waiting_at_checks')).total).toBe(2);

    const done = unwrap(
      await call('skip_rows_waiting_at_checks', {
        accountId: everyday,
        asOfDate: '2026-11-30',
        dryRun: false,
      })
    );
    expect(done).toMatchObject({ dry_run: false, skipped: 2 });
    expect(unwrap(await call('list_rows_waiting_at_checks')).total).toBe(0);
    expect(unwrap(await call('list_deleted_sources')).total).toBe(2);
    expect(await count('transactions')).toBe(1);
  });

  // Importing anyway and skipping decide what an import brings in, as the import tools do.
  it('refuses a request that names rows both ways, and a token without the import scope', async () => {
    const both = await call('skip_rows_waiting_at_checks', {
      ids: [1],
      accountId: everyday,
      dryRun: false,
    });
    expect(both.isError).toBe(true);
    expect(both.content[0].text).toContain('Name the rows by id, or give an account_id');
    for (const name of ['import_rows_waiting_at_checks', 'skip_rows_waiting_at_checks']) {
      const refused = await call(name, { accountId: everyday, dryRun: false }, readOnly);
      expect(refused.isError, `${name} accepted a read-only token`).toBe(true);
      expect(refused.content[0].text).toContain('import');
    }
    expect(unwrap(await call('list_rows_waiting_at_checks', {}, readOnly)).total).toBe(2);
  });
});
