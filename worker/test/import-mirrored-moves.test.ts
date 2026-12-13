/**
 * A ledger fed from several accounts' statements records a move between two of them twice: once
 * from each statement, with its own text and a date a day or two apart. The import links such a
 * pair into one transfer that keeps both rows' sources (shared/transferLinks.ts, shared/
 * importPlan.ts step 5); `handling: { mirroredMoves: 'keep-both' }` imports both rows instead, and
 * `keep-one`, the setting before linking, is read as `link`. What D1 stores for a link is read here;
 * shared/contract/scenarios/transferLinks.ts runs the behaviour against both runtimes, and the
 * local-first mirror is frontend/src/core/storage/__tests__/importFlow.mirroredMoves.test.ts. Every
 * name and amount here is invented.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { sessionCookie } from './helpers/session';

const PROFILE = 985;
let cookie = '';
let checking = 0;
let jar = 0;

beforeEach(async () => {
  for (const table of [
    'transfer_reviews',
    'transaction_sources',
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
      "INSERT INTO users (id, email, auth_provider, token_version) VALUES (97, 'mirrored@example.com', 'password', 1)"
    ),
    env.DB.prepare(`INSERT INTO profiles (id, user_id, name) VALUES (${PROFILE}, 97, 'Main')`),
  ]);
  const insert = (name: string) =>
    env.DB.prepare(
      'INSERT INTO accounts (name, type, currency, balance, starting_balance, profile_id) VALUES (?, ?, ?, 0, 0, ?) RETURNING id'
    )
      .bind(name, 'giro', 'EUR', PROFILE)
      .first<{ id: number }>();
  checking = (await insert('Checking'))!.id;
  jar = (await insert('Jar'))!.id;
  cookie = (await sessionCookie(97, 'password', env)).split(';')[0];
});

function execute(body: Record<string, unknown>): Promise<Response> {
  return SELF.fetch('https://example.com/api/import/execute', {
    method: 'POST',
    headers: {
      Cookie: cookie,
      'Content-Type': 'application/json',
      'X-Profile-Id': String(PROFILE),
    },
    body: JSON.stringify(body),
  });
}

const MAPPING = { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 };

// The move from Checking's statement (an Expense into an account, read as a transfer) and from
// Jar's statement (a Transfer), a day apart, then a coffee that pairs with nothing.
const SHEET: string[][] = [
  ['2026-03-01', 'Card payment JAR', '-50.00', 'Jar', 'Checking', 'Expense'],
  ['2026-03-02', 'Top-up from Checking', '50.00', 'Jar', 'Checking', 'Transfer'],
  ['2026-03-03', 'Coffee', '-3.00', 'Cafes', 'Checking', 'Expense'],
];
const TYPES = { Jar: 'account', Checking: 'account', Cafes: 'expense' };

async function balances(): Promise<Record<string, number>> {
  const { results } = await env.DB.prepare(
    'SELECT name, balance FROM accounts WHERE profile_id = ? ORDER BY name'
  )
    .bind(PROFILE)
    .all<{ name: string; balance: number }>();
  return Object.fromEntries(results.map((r) => [r.name, r.balance]));
}

describe('the same move recorded from both accounts', () => {
  it('links the pair into one transfer that keeps both sources', async () => {
    const preview = await execute({
      rows: SHEET,
      mapping: MAPPING,
      categoryTypes: TYPES,
      dry_run: true,
    });
    const previewBody = (await preview.json()) as Record<string, any>;
    expect(previewBody).toMatchObject({ imported: 2, linked: 1, linked_indices: [0], to_check: 0 });
    expect(previewBody.handling.mirroredMoves).toBe('link');
    const issue = previewBody.issues.find((i: { kind: string }) => i.kind === 'mirrored_move');
    expect(issue).toMatchObject({
      group: 'mirrored',
      rows: [0, 1],
      pairs: [{ kept: 1, other: 0, from: 'Checking', to: 'Jar', amount: 50 }],
    });

    const res = await execute({ rows: SHEET, mapping: MAPPING, categoryTypes: TYPES });
    expect(res.status).toBe(200);
    expect((await res.json()) as Record<string, any>).toMatchObject({
      imported: 2,
      linked: 1,
      to_check: 0,
    });
    expect(await balances()).toEqual({ Checking: -53, Jar: 50 });
    const { results: rows } = await env.DB.prepare(
      `SELECT id, description, type, account_id, transfer_account_id, date, transfer_date, notes
         FROM transactions WHERE profile_id = ? ORDER BY date`
    )
      .bind(PROFILE)
      .all<Record<string, any>>();
    // The Jar row is kept (typed Transfer); the bank's memo beats its generic phrase, and the move
    // is dated by its legs: out of Checking on 1 March, into Jar on 2 March.
    expect(rows.map(({ id: _id, ...row }) => row)).toEqual([
      {
        description: 'Card payment JAR',
        type: 'transfer',
        account_id: checking,
        transfer_account_id: jar,
        date: '2026-03-01',
        transfer_date: '2026-03-02',
        notes: '',
      },
      {
        description: 'Coffee',
        type: 'expense',
        account_id: checking,
        transfer_account_id: null,
        date: '2026-03-03',
        transfer_date: null,
        notes: '',
      },
    ]);
    const transfer = rows[0]!.id as number;
    const { results: sources } = await env.DB.prepare(
      `SELECT id, transaction_id, raw_description, raw_type, status FROM transaction_sources
        WHERE profile_id = ? ORDER BY id`
    )
      .bind(PROFILE)
      .all<Record<string, any>>();
    expect(sources.map(({ id: _id, ...source }) => source)).toEqual([
      {
        transaction_id: transfer,
        raw_description: 'Top-up from Checking',
        raw_type: 'Transfer',
        status: 'active',
      },
      {
        transaction_id: rows[1]!.id,
        raw_description: 'Coffee',
        raw_type: 'Expense',
        status: 'active',
      },
      {
        transaction_id: transfer,
        raw_description: 'Card payment JAR',
        raw_type: 'Expense',
        status: 'active',
      },
    ]);
    // The link is recorded with the kept row as it was, for unlinking.
    const record = await env.DB.prepare(
      'SELECT kind, status, first_transaction_id, first_source_id, second_source_id, pair_key, detail FROM transfer_reviews WHERE profile_id = ?'
    )
      .bind(PROFILE)
      .first<Record<string, any>>();
    expect(record).toMatchObject({
      kind: 'pair',
      status: 'linked',
      first_transaction_id: transfer,
      first_source_id: sources[0]!.id,
      second_source_id: sources[2]!.id,
      pair_key: `${sources[0]!.id}:${sources[2]!.id}`,
    });
    expect(JSON.parse(record!.detail).restore).toMatchObject({
      type: 'transfer',
      description: 'Top-up from Checking',
      date: '2026-03-02',
    });

    // The same sheet again adds nothing: no row, no link, nothing to check.
    const again = await execute({ rows: SHEET, mapping: MAPPING, categoryTypes: TYPES });
    expect((await again.json()) as Record<string, any>).toMatchObject({
      imported: 0,
      duplicates: 3,
      linked: 0,
      to_check: 0,
    });
  });

  it('imports both rows with keep-both, and reads keep-one as link', async () => {
    const both = await execute({
      rows: SHEET,
      mapping: MAPPING,
      categoryTypes: TYPES,
      dry_run: true,
      handling: { mirroredMoves: 'keep-both' },
    });
    const bothBody = (await both.json()) as Record<string, any>;
    expect(bothBody).toMatchObject({ imported: 3, linked: 0, to_check: 0 });
    expect(bothBody.issues.find((i: { kind: string }) => i.kind === 'mirrored_move').rows).toEqual([
      0, 1,
    ]);

    const res = await execute({
      rows: SHEET,
      mapping: MAPPING,
      categoryTypes: TYPES,
      handling: { mirroredMoves: 'keep-one' },
    });
    const body = (await res.json()) as Record<string, any>;
    expect(body).toMatchObject({ imported: 2, linked: 1 });
    expect(body.handling.mirroredMoves).toBe('link');
    expect(await balances()).toEqual({ Checking: -53, Jar: 50 });
  });

  it('ignores a handling value it does not know', async () => {
    const res = await execute({
      rows: SHEET,
      mapping: MAPPING,
      categoryTypes: TYPES,
      dry_run: true,
      handling: { mirroredMoves: 'drop-all', somethingElse: 'x' },
    });
    expect((await res.json()) as Record<string, any>).toMatchObject({ imported: 2, linked: 1 });
  });
});
