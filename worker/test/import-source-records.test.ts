/**
 * Source records in D1 (migration 0045, shared/transactionSources.ts): what an import writes beside
 * each row, the trigger that keeps a deleted row's sources, the backfill of rows imported before,
 * and the callers that name where their rows came from. The shared contract
 * (shared/contract/scenarios/sourceRecords.ts) runs the same rules through the API in both
 * runtimes; this file reads the table itself.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { mintApiToken } from '../src/apitoken';
import { signCapability } from '../src/signed-url';
import { backfillSourceOf, rawFingerprint } from '../../shared/transactionSources';
import { apiTokenRow } from './helpers/capability';
import { sessionCookie } from './helpers/session';

const USER_ID = 9470;
const PROFILE_ID = 9471;
const OTHER_PROFILE_ID = 9472;
const SECRET = 'test-jwt-secret-not-for-prod';
const MAPPING = { date: 0, description: 1, amount: 2, means_of_payment: 3 };

let cookie = '';

interface SourceRow {
  id: number;
  profile_id: number;
  transaction_id: number | null;
  side: string;
  kind: string;
  source_ref: string | null;
  external_id: string | null;
  posted_date: string;
  raw_amount: number;
  raw_currency: string;
  raw_description: string;
  raw_account: string;
  raw_counterparty: string;
  raw_type: string;
  raw_category: string;
  raw_row: string | null;
  raw_fingerprint: string | null;
  occurrence: number | null;
  state: string | null;
  status: string;
  import_id: string | null;
  row_number: number | null;
  created_at: string;
  updated_at: string;
}

async function sourcesOf(profileId = PROFILE_ID): Promise<SourceRow[]> {
  const { results } = await env.DB.prepare(
    'SELECT * FROM transaction_sources WHERE profile_id = ? ORDER BY id'
  )
    .bind(profileId)
    .all<SourceRow>();
  return results;
}

async function transactionsOf(profileId = PROFILE_ID) {
  const { results } = await env.DB.prepare(
    'SELECT * FROM transactions WHERE profile_id = ? ORDER BY id'
  )
    .bind(profileId)
    .all<Record<string, any>>();
  return results;
}

/** POST /api/import/execute as the Import page sends it. */
async function execute(body: Record<string, unknown>, profileId = PROFILE_ID): Promise<any> {
  const res = await SELF.fetch('https://example.com/api/import/execute', {
    method: 'POST',
    headers: {
      Cookie: cookie,
      'Content-Type': 'application/json',
      'X-Profile-Id': String(profileId),
    },
    body: JSON.stringify({ mapping: MAPPING, defaultCurrency: 'EUR', ...body }),
  });
  const answer = (await res.json()) as any;
  expect(res.status, JSON.stringify(answer)).toBe(200);
  return answer;
}

/** The backfill statement of migration 0045, as the migration runner applies it. */
function backfillStatement(): string {
  const migration = env.TEST_MIGRATIONS.find((m) => m.name.startsWith('0045_'));
  const statement = migration?.queries.find((q) =>
    q.trimStart().startsWith('INSERT INTO transaction_sources')
  );
  if (!statement) throw new Error('migration 0045 has no backfill statement');
  return statement;
}

beforeEach(async () => {
  for (const table of [
    'transfer_reviews',
    'transaction_sources',
    'transactions',
    'import_logs',
    'accounts',
  ]) {
    await env.DB.prepare(`DELETE FROM ${table} WHERE profile_id IN (?, ?)`)
      .bind(PROFILE_ID, OTHER_PROFILE_ID)
      .run();
  }
  await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, 'sources@example.com', 'pbkdf2$100000$x$y', 'password', 1, 1, 'advanced')"
    ).bind(USER_ID),
    env.DB.prepare(
      "INSERT OR IGNORE INTO profiles (id, name, user_id) VALUES (?, 'Sources', ?)"
    ).bind(PROFILE_ID, USER_ID),
    env.DB.prepare(
      "INSERT OR IGNORE INTO profiles (id, name, user_id) VALUES (?, 'Sources two', ?)"
    ).bind(OTHER_PROFILE_ID, USER_ID),
    env.DB.prepare(
      "INSERT INTO accounts (name, type, currency, balance, starting_balance, profile_id) VALUES ('Everyday', 'giro', 'EUR', 0, 0, ?)"
    ).bind(PROFILE_ID),
  ]);
  cookie = (await sessionCookie(USER_ID)).split(';')[0];
});

describe('what an import writes', () => {
  it('gives every row one source that names its own transaction, across D1 batches', async () => {
    // 130 rows: three batches of the import's writes (ROWS_PER_BATCH is 50).
    const rows = Array.from({ length: 130 }, (_, i) => [
      `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
      `Row ${i + 1}`,
      i % 3 === 0 ? `${i + 1}.25` : `-${i + 1}.5`,
      'Everyday',
    ]);
    const answer = await execute({ rows, importId: 'l1-batches' });
    expect(answer).toMatchObject({ imported: 130, duplicates: 0 });

    const { results } = await env.DB.prepare(
      `SELECT s.row_number, s.raw_description, s.raw_amount, s.raw_row, t.description, t.import_id
         FROM transaction_sources s JOIN transactions t ON t.id = s.transaction_id
        WHERE s.profile_id = ? ORDER BY s.row_number`
    )
      .bind(PROFILE_ID)
      .all<Record<string, any>>();
    expect(results).toHaveLength(130);
    results.forEach((joined, i) => {
      expect(joined.row_number).toBe(i + 1);
      expect(joined.description).toBe(`Row ${i + 1}`);
      expect(joined.raw_description).toBe(`Row ${i + 1}`);
      expect(joined.raw_amount).toBeCloseTo(Number(rows[i][2]), 2);
      expect(JSON.parse(joined.raw_row)).toEqual(rows[i]);
      expect(joined.import_id).toBe('l1-batches');
    });
    const sources = await sourcesOf();
    expect(new Set(sources.map((s) => s.transaction_id)).size).toBe(130);
    expect(sources[0]).toMatchObject({
      side: 'both',
      kind: 'csv',
      source_ref: null,
      external_id: null,
      raw_currency: 'EUR',
      raw_account: 'Everyday',
      state: null,
      status: 'active',
      import_id: 'l1-batches',
    });
  });

  it('takes the kind and reference the Import page names, and a side for a statement row', async () => {
    await execute({
      rows: [['2026-02-01', 'From the sheet', '-5', 'Everyday']],
      source: { kind: 'sheet', ref: '42' },
    });
    await execute({
      rows: [
        ['2026-02-02', 'Card payment', '-7', 'Everyday'],
        ['2026-02-03', 'Refund', '3', 'Everyday'],
      ],
      source: { kind: 'csv', ref: 'statement-feb.csv', statement: true },
    });
    // A client cannot claim a kind the Import page does not send.
    await execute({
      rows: [['2026-02-04', 'Claims a bank', '-9', 'Everyday']],
      source: { kind: 'bank_api', ref: '  ' },
    });
    const sources = await sourcesOf();
    expect(sources.map((s) => [s.raw_description, s.kind, s.source_ref, s.side])).toEqual([
      ['From the sheet', 'sheet', '42', 'both'],
      ['Card payment', 'csv', 'statement-feb.csv', 'from'],
      ['Refund', 'csv', 'statement-feb.csv', 'to'],
      ['Claims a bank', 'csv', null, 'both'],
    ]);
  });

  it('stores the fingerprint of each row as it came, and its place among identical lines', async () => {
    const bakery = ['2026-02-06', 'Bakery', '-3.80', 'Everyday'];
    const parking = ['2026-02-06', 'Parking', '-1.50', 'Everyday'];
    await execute({ rows: [bakery, parking, parking] });
    // The Import page sends only the rows picked, each with its place in the whole file. The third
    // of three identical lines is one more parking, not either of the two stored.
    expect(await execute({ rows: [parking], occurrences: [3] })).toMatchObject({
      imported: 1,
      duplicates: 0,
    });
    const sources = await sourcesOf();
    expect(sources.map((s) => [s.raw_fingerprint, s.occurrence])).toEqual([
      [rawFingerprint(bakery), 1],
      [rawFingerprint(parking), 1],
      [rawFingerprint(parking), 2],
      [rawFingerprint(parking), 3],
    ]);
    expect(JSON.parse(sources[1].raw_row!)).toEqual(parking);
  });

  it('writes nothing on a preview', async () => {
    const answer = await execute({
      rows: [['2026-02-05', 'Preview only', '-1', 'Everyday']],
      dry_run: true,
    });
    expect(answer).toMatchObject({ imported: 1, dry_run: true });
    expect(await sourcesOf()).toEqual([]);
  });

  it('a retry under the same import id leaves the first attempt rows as they are', async () => {
    const rows = [
      ['2026-02-06', 'First', '-1', 'Everyday'],
      ['2026-02-07', 'Second', '-2', 'Everyday'],
      ['2026-02-08', 'Third', '-3', 'Everyday'],
    ];
    await execute({ rows: rows.slice(0, 2), importId: 'l1-retry' });
    const before = await transactionsOf();
    // The person files the first row before the retry lands.
    await env.DB.prepare("UPDATE transactions SET notes = 'filed' WHERE id = ?")
      .bind(before[0].id)
      .run();

    const retry = await execute({ rows, importId: 'l1-retry' });
    expect(retry).toMatchObject({ imported: 1, duplicates: 2 });
    const after = await transactionsOf();
    expect(after.map((t) => [t.id, t.description])).toEqual([
      [before[0].id, 'First'],
      [before[1].id, 'Second'],
      [expect.any(Number), 'Third'],
    ]);
    expect(after[0].notes).toBe('filed');
    expect((await sourcesOf()).map((s) => s.transaction_id)).toEqual(after.map((t) => t.id));
  });

  it('a retry finds a first attempt row stored without a source by the stored row', async () => {
    // As an import by the Worker before this one stores it: migration 0045 runs before the deploy,
    // so a row can land in between with its import id and no source.
    const account = await env.DB.prepare(
      "SELECT id FROM accounts WHERE profile_id = ? AND name = 'Everyday'"
    )
      .bind(PROFILE_ID)
      .first<{ id: number }>();
    await env.DB.prepare(
      `INSERT INTO transactions (description, amount, date, type, currency, means_of_payment,
         profile_id, account_id, import_id)
       VALUES ('First', 1, '2026-02-06', 'expense', 'EUR', 'Everyday', ?, ?, 'l1-retry-old')`
    )
      .bind(PROFILE_ID, account!.id)
      .run();

    const retry = await execute({
      rows: [
        ['2026-02-06', 'First', '-1', 'Everyday'],
        ['2026-02-07', 'Second', '-2', 'Everyday'],
      ],
      importId: 'l1-retry-old',
    });
    expect(retry).toMatchObject({ imported: 1, duplicates: 1 });
    expect((await transactionsOf()).map((t) => t.description)).toEqual(['First', 'Second']);
  });
});

/** The statement of migration 0047 that clears the records rows deleted before it left. */
function minimizeStatement(): string {
  const migration = env.TEST_MIGRATIONS.find((m) => m.name.startsWith('0047_'));
  const statement = migration?.queries.find((q) =>
    q.trimStart().startsWith('UPDATE transaction_sources')
  );
  if (!statement) throw new Error('migration 0047 has no statement for earlier tombstones');
  return statement;
}

describe('deletes', () => {
  it('keeps the source of a deleted transaction, marked deleted, naming no transaction, and minimal', async () => {
    const wide = { ...MAPPING, beneficiary: 4, type: 5, category: 6 };
    const line = ['2026-03-01', 'Gone', '-4', 'Everyday', 'Shop Ltd', 'Expense', 'Food'];
    await execute({ rows: [line], mapping: wide, importId: 'l1-trigger' });
    const [row] = await transactionsOf();
    const [before] = await sourcesOf();
    expect(before).toMatchObject({ raw_counterparty: 'Shop Ltd', raw_category: 'Food' });
    // Any delete: the trigger runs for SQL the routes never wrote, too.
    await env.DB.prepare('DELETE FROM transactions WHERE id = ?').bind(row.id).run();

    const [source] = await sourcesOf();
    expect(source).toMatchObject({
      transaction_id: null,
      status: 'deleted',
      import_id: 'l1-trigger',
      // Cleared (migration 0047): the matcher never reads them for a deleted row.
      raw_row: null,
      raw_type: '',
      raw_category: '',
      raw_counterparty: '',
      // Kept: everything matching and the list of deleted rows read.
      kind: before.kind,
      source_ref: before.source_ref,
      external_id: before.external_id,
      posted_date: '2026-03-01',
      raw_amount: before.raw_amount,
      raw_currency: 'EUR',
      raw_description: 'Gone',
      raw_account: 'Everyday',
      raw_fingerprint: before.raw_fingerprint,
      occurrence: 1,
      state: before.state,
      row_number: 1,
      side: 'both',
      created_at: before.created_at,
    });
    const again = await execute({ rows: [line], mapping: wide });
    expect(again).toMatchObject({ imported: 0, duplicates: 1 });
  });

  it('migration 0047 clears the records rows deleted before it left, and only those', async () => {
    await execute({
      rows: [
        ['2026-03-05', 'Kept', '-6', 'Everyday'],
        ['2026-03-06', 'Old delete', '-7', 'Everyday'],
      ],
      importId: 'l1-old-delete',
    });
    // As a row deleted before migration 0047 left it: the whole row, the day it was deleted.
    await env.DB.prepare(
      `UPDATE transaction_sources
          SET status = 'deleted', transaction_id = NULL, raw_counterparty = 'Old Shop',
              raw_type = 'Expense', raw_category = 'Food', updated_at = '2026-03-07 08:00:00'
        WHERE profile_id = ? AND raw_description = 'Old delete'`
    )
      .bind(PROFILE_ID)
      .run();
    const before = await sourcesOf();
    expect(before.find((s) => s.raw_description === 'Old delete')?.raw_row).not.toBeNull();

    await env.DB.prepare(minimizeStatement()).run();
    const after = await sourcesOf();
    const old = after.find((s) => s.raw_description === 'Old delete')!;
    expect(old).toEqual({
      ...before.find((s) => s.raw_description === 'Old delete'),
      raw_row: null,
      raw_type: '',
      raw_category: '',
      raw_counterparty: '',
    });
    expect(old.updated_at).toBe('2026-03-07 08:00:00');
    expect(after.find((s) => s.raw_description === 'Kept')).toEqual(
      before.find((s) => s.raw_description === 'Kept')
    );
    // Still deleted, still kept out.
    const again = await execute({ rows: [['2026-03-06', 'Old delete', '-7', 'Everyday']] });
    expect(again).toMatchObject({ imported: 0, duplicates: 1 });
  });

  it('Delete all transactions removes the profile’s sources and the reviews keyed by them, and no other profile’s', async () => {
    await execute({ rows: [['2026-03-08', 'Mine', '-4', 'Everyday']], importId: 'l1-purge' });
    await execute({ rows: [['2026-03-08', 'Theirs', '-4', 'Everyday']] }, OTHER_PROFILE_ID);
    const [mine] = await sourcesOf();
    const [theirs] = await sourcesOf(OTHER_PROFILE_ID);
    // A decision of each profile, keyed by its own source.
    for (const [profile, source] of [
      [PROFILE_ID, mine],
      [OTHER_PROFILE_ID, theirs],
    ] as const) {
      await env.DB.prepare(
        `INSERT INTO transfer_reviews (profile_id, kind, status, first_source_id, second_source_id,
                                       pair_key)
         VALUES (?, 'pair', 'kept_apart', ?, ?, ?)`
      )
        .bind(profile, source.id, source.id + 1000, `${source.id}:${source.id + 1000}`)
        .run();
    }
    const res = await SELF.fetch('https://example.com/api/transactions', {
      method: 'DELETE',
      headers: { Cookie: cookie, 'X-Profile-Id': String(PROFILE_ID) },
    });
    expect(res.status).toBe(200);
    expect(await sourcesOf()).toEqual([]);
    const reviews = async (profile: number) =>
      (
        await env.DB.prepare('SELECT COUNT(*) AS n FROM transfer_reviews WHERE profile_id = ?')
          .bind(profile)
          .first<{ n: number }>()
      )?.n;
    expect(await reviews(PROFILE_ID)).toBe(0);
    expect(await sourcesOf(OTHER_PROFILE_ID)).toHaveLength(1);
    expect(await reviews(OTHER_PROFILE_ID)).toBe(1);
  });

  it('deleting a profile deletes its sources', async () => {
    await execute({ rows: [['2026-03-02', 'Theirs', '-4', 'Everyday']] }, OTHER_PROFILE_ID);
    expect(await sourcesOf(OTHER_PROFILE_ID)).toHaveLength(1);
    const res = await SELF.fetch(`https://example.com/api/profiles/${OTHER_PROFILE_ID}`, {
      method: 'DELETE',
      headers: { Cookie: cookie, 'X-Profile-Id': String(OTHER_PROFILE_ID) },
    });
    expect(res.status).toBe(200);
    expect(await sourcesOf(OTHER_PROFILE_ID)).toEqual([]);
  });

  it("the MCP's undo_import removes the batch's sources, so the file imports again", async () => {
    const token = await mintApiToken(env.DB, USER_ID, {
      name: 'sources',
      scopes: ['read', 'import'],
      defaultProfileId: PROFILE_ID,
    });
    const rows = [
      ['2026-03-03', 'Batch row', '-6', 'Everyday'],
      ['2026-03-04', 'Batch row two', '-7', 'Everyday'],
    ];
    await execute({ rows, importId: 'l1-mcp-undo' });
    await execute({ rows: [['2026-03-05', 'Other batch', '-8', 'Everyday']], importId: 'l1-keep' });

    const res = await SELF.fetch('https://api.example.com/mcp', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token.secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'undo_import', arguments: { importId: 'l1-mcp-undo' } },
      }),
    });
    const result = ((await res.json()) as any).result;
    expect(result.structuredContent).toMatchObject({ deleted: 2 });
    expect((await sourcesOf()).map((s) => s.import_id)).toEqual(['l1-keep']);

    const again = await execute({ rows, importId: 'l1-mcp-again' });
    expect(again).toMatchObject({ imported: 2, duplicates: 0 });
  });
});

describe('restoring deleted sources through the MCP', () => {
  async function call(secret: string, name: string, args: Record<string, unknown>): Promise<any> {
    const res = await SELF.fetch('https://api.example.com/mcp', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    });
    return ((await res.json()) as any).result;
  }

  async function deleteRow(id: number): Promise<void> {
    const res = await SELF.fetch(`https://example.com/api/transactions/${id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie, 'X-Profile-Id': String(PROFILE_ID) },
    });
    expect(res.status).toBe(200);
  }

  const ROWS = [
    ['2026-03-10', 'Bakery', '-3.80', 'Everyday'],
    ['2026-03-11', 'Bus ticket', '-2.10', 'Everyday'],
  ];

  it('lists the rows that stay out, then restores one, and the next import brings it back', async () => {
    const token = await mintApiToken(env.DB, USER_ID, {
      name: 'restore',
      scopes: ['import'],
      defaultProfileId: PROFILE_ID,
    });
    await execute({ rows: ROWS, importId: 'l1-restore' });
    const [bakery] = await transactionsOf();
    await deleteRow(bakery.id);

    const listed = await call(token.secret, 'list_deleted_sources', {});
    expect(listed.isError).toBeUndefined();
    expect(listed.structuredContent).toMatchObject({
      total: 1,
      sources: [{ raw_description: 'Bakery', posted_date: '2026-03-10', import_id: 'l1-restore' }],
    });
    const id = listed.structuredContent.sources[0].id;

    const restored = await call(token.secret, 'restore_deleted_sources', { ids: [id] });
    expect(restored.structuredContent).toEqual({ restored: 1 });
    expect((await sourcesOf()).map((s) => s.raw_description)).toEqual(['Bus ticket']);
    expect(await execute({ rows: ROWS, importId: 'l1-restore-2' })).toMatchObject({
      imported: 1,
      duplicates: 1,
    });
  });

  it('refuses a row still there, ids and all together, and a token without the import scope', async () => {
    const token = await mintApiToken(env.DB, USER_ID, {
      name: 'restore',
      scopes: ['import'],
      defaultProfileId: PROFILE_ID,
    });
    const readOnly = await mintApiToken(env.DB, USER_ID, {
      name: 'read only',
      scopes: ['read'],
      defaultProfileId: PROFILE_ID,
    });
    await execute({ rows: ROWS, importId: 'l1-refuse' });
    const [bakery] = await transactionsOf();
    await deleteRow(bakery.id);
    const [deleted, active] = await sourcesOf();
    expect([deleted.status, active.status]).toEqual(['deleted', 'active']);

    const still = await call(token.secret, 'restore_deleted_sources', { ids: [active.id] });
    expect(still.isError).toBe(true);
    expect(still.content[0].text).toBe(
      `Source ${active.id} still has its transaction, so there is nothing to restore.`
    );
    const both = await call(token.secret, 'restore_deleted_sources', {
      ids: [deleted.id],
      all: true,
    });
    expect(both.isError).toBe(true);
    const scoped = await call(readOnly.secret, 'restore_deleted_sources', { all: true });
    expect(scoped.isError).toBe(true);
    expect((await call(readOnly.secret, 'list_deleted_sources', {})).isError).toBe(true);
    expect((await sourcesOf()).map((s) => s.status)).toEqual(['deleted', 'active']);
  });
});

describe('the backfill of migration 0045', () => {
  async function plant(fields: Record<string, unknown>): Promise<number> {
    const row = {
      date: '2026-01-02',
      description: 'Old import',
      amount: 12.5,
      type: 'expense',
      currency: 'EUR',
      means_of_payment: 'Everyday',
      beneficiary: null,
      payor: null,
      import_id: null,
      profile_id: PROFILE_ID,
      created_at: '2026-01-02 10:00:00',
      ...fields,
    };
    const columns = Object.keys(row);
    const res = await env.DB.prepare(
      `INSERT INTO transactions (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`
    )
      .bind(...Object.values(row))
      .run();
    return res.meta.last_row_id as number;
  }

  it('gives every imported row one source from its stored columns, and typed rows none', async () => {
    const expense = await plant({ import_id: 'old-batch', beneficiary: 'Corner shop' });
    const income = await plant({
      description: 'Old pay',
      amount: 900,
      type: 'income',
      import_id: 'old-batch',
      beneficiary: 'Me',
      payor: 'Example employer',
    });
    await plant({ description: 'Typed by hand' });
    await plant({ description: 'Blank stamp', import_id: '' });

    await env.DB.prepare(backfillStatement()).run();
    const sources = await sourcesOf();
    expect(
      sources.map((s) => [s.transaction_id, s.raw_description, s.raw_counterparty, s.raw_amount])
    ).toEqual([
      [expense, 'Old import', 'Corner shop', 12.5],
      [income, 'Old pay', 'Example employer', 900],
    ]);
    expect(sources[0]).toMatchObject({
      side: 'both',
      kind: 'backfill',
      source_ref: null,
      external_id: null,
      posted_date: '2026-01-02',
      raw_currency: 'EUR',
      raw_account: 'Everyday',
      raw_row: null,
      // No line was kept before source records: the key is all a backfilled source matches by.
      raw_fingerprint: null,
      occurrence: null,
      state: null,
      status: 'active',
      import_id: 'old-batch',
      row_number: null,
      created_at: '2026-01-02 10:00:00',
    });

    // Run again, as a fresh database applying every migration would: nothing is added.
    await env.DB.prepare(backfillStatement()).run();
    expect(await sourcesOf()).toHaveLength(2);
  });

  it('writes what the browser writes at its version 14 upgrade', async () => {
    await plant({ import_id: 'old-batch', beneficiary: 'Corner shop' });
    await plant({
      description: 'Old pay',
      amount: 900,
      type: 'income',
      import_id: 'old-batch',
      payor: 'Example employer',
    });
    await env.DB.prepare(backfillStatement()).run();

    const fields = (row: Record<string, unknown>) => {
      const { id: _id, created_at: _c, updated_at: _u, ...rest } = row;
      return rest;
    };
    const browser = (await transactionsOf()).map((t) => fields({ ...backfillSourceOf(t, 'now') }));
    expect((await sourcesOf()).map((s) => fields({ ...s }))).toEqual(browser);
  });

  it('keeps an imported row edited after the upgrade out of the next import', async () => {
    const id = await plant({ description: 'Bakery', amount: 3.8, import_id: 'old-batch' });
    await env.DB.prepare(backfillStatement()).run();
    await env.DB.prepare(
      "UPDATE transactions SET description = 'Bakery on the corner' WHERE id = ?"
    )
      .bind(id)
      .run();
    const again = await execute({ rows: [['2026-01-02', 'Bakery', '-3.80', 'Everyday']] });
    expect(again).toMatchObject({ imported: 0, duplicates: 1 });
  });
});

describe('the callers that name a source', () => {
  async function upload(
    tokenId: string,
    csv: string,
    query: Record<string, string> = {}
  ): Promise<any> {
    await apiTokenRow(tokenId, USER_ID);
    const sig = await signCapability(
      { tokenId, userId: USER_ID, profileId: PROFILE_ID, purpose: 'import' },
      SECRET
    );
    const form = new FormData();
    form.append('file', new File([csv], 'export.csv', { type: 'text/csv' }));
    const res = await SELF.fetch(
      `https://api.example.com/api/v1/import?${new URLSearchParams({ sig, mode: 'commit', ...query })}`,
      { method: 'POST', body: form }
    );
    const answer = (await res.json()) as any;
    expect(res.status, JSON.stringify(answer)).toBe(200);
    return answer;
  }

  const HEADER = 'Date,Description,Amount,Means of Payment,State,External ID';

  it('a v1 upload keeps State and External ID, and a booked row with that id books the pending one', async () => {
    const pending = await upload(
      'tok-l1-a',
      [HEADER, '2026-06-01,Hotel booking,-120.00,Everyday,pending,BK-1001'].join('\n')
    );
    expect(pending).toMatchObject({ imported: 1 });
    expect((await sourcesOf())[0]).toMatchObject({
      kind: 'v1',
      source_ref: 'token:tok-l1-a',
      external_id: 'BK-1001',
      state: 'pending',
    });

    // The bank renames the line when it books it; the id says it is the same payment.
    const booked = await upload(
      'tok-l1-a',
      [HEADER, '2026-06-03,HOTEL BOOKING LTD,-123.40,Everyday,booked,BK-1001'].join('\n')
    );
    expect(booked).toMatchObject({ imported: 0, booked: 1 });
    const [row] = await transactionsOf();
    expect(row).toMatchObject({ date: '2026-06-03', amount: 123.4, description: 'Hotel booking' });
    const [source] = await sourcesOf();
    expect(source).toMatchObject({
      transaction_id: row.id,
      state: 'booked',
      posted_date: '2026-06-03',
      raw_amount: -123.4,
      raw_description: 'HOTEL BOOKING LTD',
      // The booked line is the one the next upload is matched by.
      raw_fingerprint: rawFingerprint([
        '2026-06-03',
        'HOTEL BOOKING LTD',
        '-123.40',
        'Everyday',
        'booked',
        'BK-1001',
      ]),
      occurrence: 1,
    });
  });

  it("a v1 bank statement keeps the bank's own line, and finds it again", async () => {
    const header =
      'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance';
    const line =
      'Card Payment,Current,2026-06-12 08:00:00,2026-06-12 08:01:00,Parking,-1.5,0.00,EUR,COMPLETED,60.00';
    const csv = [header, line, line].join('\n');
    expect(await upload('tok-l1-bank', csv, { account: 'Everyday' })).toMatchObject({
      imported: 2,
      parsedBy: 'bank:revolut',
    });
    const sources = await sourcesOf();
    expect(sources.map((s) => JSON.parse(s.raw_row!))).toEqual([line.split(','), line.split(',')]);
    expect(sources.map((s) => [s.raw_fingerprint, s.occurrence])).toEqual([
      [rawFingerprint(line.split(',')), 1],
      [rawFingerprint(line.split(',')), 2],
    ]);
    expect(await upload('tok-l1-bank', csv, { account: 'Everyday' })).toMatchObject({
      imported: 0,
      duplicates: 2,
    });
  });

  it('an external id matches only within the token it was uploaded with', async () => {
    await upload(
      'tok-l1-a',
      [HEADER, '2026-06-01,Hotel booking,-120.00,Everyday,,BK-2002'].join('\n')
    );
    // Another token is another connection: its BK-2002 is another payment.
    const other = await upload(
      'tok-l1-b',
      [HEADER, '2026-06-05,Taxi,-15.00,Everyday,,BK-2002'].join('\n')
    );
    expect(other).toMatchObject({ imported: 1 });
    // The same token's file with the id twice: the second line is the first one again.
    const twice = await upload(
      'tok-l1-a',
      [
        HEADER,
        '2026-06-07,Museum,-9.00,Everyday,,BK-3003',
        '2026-06-08,Museum shop,-11.00,Everyday,,BK-3003',
      ].join('\n')
    );
    expect(twice).toMatchObject({ imported: 1, duplicates: 1 });
    expect(
      (await sourcesOf()).map((s) => [s.source_ref, s.external_id, s.raw_description])
    ).toEqual([
      ['token:tok-l1-a', 'BK-2002', 'Hotel booking'],
      ['token:tok-l1-b', 'BK-2002', 'Taxi'],
      ['token:tok-l1-a', 'BK-3003', 'Museum'],
    ]);
  });

  it('the MCP writes its rows with a source naming its token', async () => {
    const token = await mintApiToken(env.DB, USER_ID, {
      name: 'writer',
      scopes: ['read', 'write'],
      defaultProfileId: PROFILE_ID,
    });
    const res = await SELF.fetch('https://api.example.com/mcp', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token.secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'create_transactions',
          arguments: {
            transactions: [
              {
                date: '2026-06-10',
                description: 'Agent row',
                amount: -2.5,
                type: 'expense',
                accountName: 'Everyday',
              },
            ],
          },
        },
      }),
    });
    const result = ((await res.json()) as any).result;
    expect(result.structuredContent).toMatchObject({ imported: 1 });
    expect(await sourcesOf()).toEqual([
      expect.objectContaining({ kind: 'mcp', source_ref: `token:${token.id}`, side: 'both' }),
    ]);
  });
});

describe('backup and restore', () => {
  it('refuses a file whose source names a transaction it does not carry, or repeats an id', async () => {
    await execute({ rows: [['2026-04-04', 'Kept', '-1', 'Everyday']] });
    const exported = await SELF.fetch('https://example.com/api/export', {
      headers: { Cookie: cookie },
    });
    const file = (await exported.json()) as any;
    const [source] = file.transactionSources;
    const restore = (sources: unknown[]) =>
      SELF.fetch('https://example.com/api/import', {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...file, transactionSources: sources }),
      });

    const missing = await restore([{ ...source, transaction_id: 999_999 }]);
    expect(missing.status).toBe(422);
    expect(((await missing.json()) as any).error).toBe(
      'transactionSources[0].transaction_id references missing id 999999'
    );
    const twice = await restore([
      { ...source, kind: 'v1', source_ref: 'token:a', external_id: 'TX-1' },
      { ...source, kind: 'v1', source_ref: 'token:a', external_id: 'TX-1', transaction_id: null },
    ]);
    expect(twice.status).toBe(422);
    expect(((await twice.json()) as any).error).toBe(
      `Duplicate external id "TX-1" in profile ${PROFILE_ID}`
    );
    // Nothing was replaced.
    expect(await sourcesOf()).toHaveLength(1);
  });

  it('points each restored source at its own restored transaction', async () => {
    await execute({
      rows: [
        ['2026-04-01', 'Kept one', '-1', 'Everyday'],
        ['2026-04-02', 'Kept two', '-2', 'Everyday'],
        ['2026-04-03', 'Deleted one', '-3', 'Everyday'],
      ],
    });
    const deleted = (await transactionsOf()).find((t) => t.description === 'Deleted one')!;
    await env.DB.prepare('DELETE FROM transactions WHERE id = ?').bind(deleted.id).run();

    const exported = await SELF.fetch('https://example.com/api/export', {
      headers: { Cookie: cookie },
    });
    const file = (await exported.json()) as any;
    expect(file.transactionSources).toHaveLength(3);
    const restored = await SELF.fetch('https://example.com/api/import', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(file),
    });
    expect(restored.status).toBe(200);
    const { first_profile_id: restoredProfile } = (await restored.json()) as any;

    const { results } = await env.DB.prepare(
      `SELECT s.raw_description, s.status, t.description, t.profile_id
         FROM transaction_sources s LEFT JOIN transactions t ON t.id = s.transaction_id
        WHERE s.profile_id = ? ORDER BY s.id`
    )
      .bind(restoredProfile)
      .all<Record<string, any>>();
    expect(results).toEqual([
      {
        raw_description: 'Kept one',
        status: 'active',
        description: 'Kept one',
        profile_id: restoredProfile,
      },
      {
        raw_description: 'Kept two',
        status: 'active',
        description: 'Kept two',
        profile_id: restoredProfile,
      },
      { raw_description: 'Deleted one', status: 'deleted', description: null, profile_id: null },
    ]);
  });
});
