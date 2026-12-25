import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mappingByHeader } from '../../shared/importChoices';
import { runScheduledSheetSyncs } from '../src/import-sync';
import { sessionCookie } from './helpers/session';

// F4: the daily sync imports a sheet with the choices the last import of it made
// (shared/importChoices.ts): the Category types and the ones picked by hand, the type, starting
// balance and date of an account it makes, and the handling picked on the preview. A pick is the
// person's choice there too (shared/importPlan.ts pickedCategoryTypes). A sheet no import has
// remembered keeps syncing with its own saved mapping and types. Every name and amount is
// invented.

const DAILY_CRON = '0 8 * * *';
const USER_ID = 970;
const REMEMBERED = 9700;
const NOT_REMEMBERED = 9701;
const SHEET_ID = 'example-sync-choices';
const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit#gid=0`;
const MAPPING = {
  date: 'Date',
  description: 'Description',
  amount: 'Amount',
  category: 'Category',
  means_of_payment: 'Means of Payment',
  type: 'Type',
};
// The types Map columns gives the sheet's values, saved with it: Savings as an account, by default.
const TYPES = { Jar: 'account', Savings: 'account', Cafes: 'expense', Checking: 'account' };
// A wallet top-up the bank and the wallet both record, a day apart, then two expenses.
const CSV = [
  'Date,Description,Amount,Category,Means of Payment,Type',
  '2026-03-01,Top-up from Checking,40.00,Jar,Checking,Transfer',
  '2026-03-02,Card payment,-40.00,Jar,Checking,Expense',
  '2026-03-05,Put aside,-60.00,Savings,Checking,Expense',
  '2026-03-06,Bakery,-4.50,Cafes,Checking,Expense',
].join('\n');

let fetchSheet: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  fetchSheet = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.includes(`/spreadsheets/d/${SHEET_ID}/`)) {
      return new Response('not found', { status: 404 });
    }
    return new Response(CSV, { status: 200, headers: { 'Content-Type': 'text/csv' } });
  });
  vi.stubGlobal('fetch', fetchSheet);
  for (const table of [
    'transaction_sources',
    'transfer_reviews',
    'transactions',
    'import_logs',
    'import_sources',
    'import_choices',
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
      "INSERT INTO users (id, email, auth_provider, email_verified, token_version) VALUES (?, 'syncchoices@example.com', 'password', 1, 1)"
    ).bind(USER_ID),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Remembered')").bind(
      REMEMBERED,
      USER_ID
    ),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Not yet')").bind(
      NOT_REMEMBERED,
      USER_ID
    ),
  ]);
  for (const profileId of [REMEMBERED, NOT_REMEMBERED]) {
    for (const name of ['Checking', 'Jar']) {
      await env.DB.prepare(
        "INSERT INTO accounts (profile_id, name, type, balance, starting_balance, currency) VALUES (?, ?, 'giro', 0, 0, 'EUR')"
      )
        .bind(profileId, name)
        .run();
    }
    // The same sheet, saved on the daily schedule with Map columns' types and no picks.
    await env.DB.prepare(
      `INSERT INTO import_sources (profile_id, kind, label, config, mapping, category_types, schedule)
       VALUES (?, 'google_sheet', 'Example sheet', ?, ?, ?, 'daily')`
    )
      .bind(
        profileId,
        JSON.stringify({ url: SHEET_URL }),
        JSON.stringify(MAPPING),
        JSON.stringify(TYPES)
      )
      .run();
  }
  // What the last import of the sheet chose in one profile: Savings picked as an account, a
  // savings account with its starting balance and date, both records of each move kept.
  await env.DB.prepare(
    `INSERT INTO import_choices
       (profile_id, sheet_id, tab, mapping, category_types, picked_types, account_types,
        account_balances, account_balance_dates, start_date, handling)
     VALUES (?, ?, '0', ?, ?, ?, ?, ?, ?, '', ?)`
  )
    .bind(
      REMEMBERED,
      SHEET_ID,
      JSON.stringify(MAPPING),
      JSON.stringify(TYPES),
      JSON.stringify(['Savings']),
      JSON.stringify({ Savings: 'savings' }),
      JSON.stringify({ Savings: '250.00' }),
      JSON.stringify({ Savings: '2026-02-28' }),
      JSON.stringify({ mirroredMoves: 'keep-both' })
    )
    .run();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Each row as it came in: its type, its account and the account a transfer went to. */
async function booked(profileId: number) {
  const { results } = await env.DB.prepare(
    `SELECT t.description, t.type, a.name AS account, ta.name AS destination
       FROM transactions t
       LEFT JOIN accounts a ON a.id = t.account_id
       LEFT JOIN accounts ta ON ta.id = t.transfer_account_id
      WHERE t.profile_id = ? ORDER BY t.date, t.description`
  )
    .bind(profileId)
    .all<{
      description: string;
      type: string;
      account: string | null;
      destination: string | null;
    }>();
  return results.map(
    (r) => `${r.description}: ${r.type} ${r.account ?? '-'} ${r.destination ?? '-'}`
  );
}

/** Each row in full: what the sheet says of it, its type, category, account and destination. */
async function inFull(profileId: number) {
  const { results } = await env.DB.prepare(
    `SELECT t.date, t.description, t.amount, t.amount_local, t.currency, t.type,
            c.name AS category, a.name AS account, ta.name AS destination, t.means_of_payment
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN accounts a ON a.id = t.account_id
       LEFT JOIN accounts ta ON ta.id = t.transfer_account_id
      WHERE t.profile_id = ? ORDER BY t.date, t.id`
  )
    .bind(profileId)
    .all();
  return results.map((row) =>
    Object.values(row)
      .map((value) => value ?? '-')
      .join(' | ')
  );
}

async function savings(profileId: number) {
  return env.DB.prepare(
    "SELECT type, starting_balance, starting_date FROM accounts WHERE profile_id = ? AND name = 'Savings'"
  )
    .bind(profileId)
    .first<{ type: string; starting_balance: number; starting_date: string | null }>();
}

describe('the daily sync of a saved sheet', () => {
  it('imports with the choices the last import of it made: the pick, the account and the handling', async () => {
    await runScheduledSheetSyncs(DAILY_CRON, env);

    // Picked as an account, Savings is made as the person set it up, and Put aside moves money
    // into it. Both records of the top-up come in, as the person chose on the preview.
    expect(await savings(REMEMBERED)).toEqual({
      type: 'savings',
      starting_balance: 250,
      starting_date: '2026-02-28',
    });
    const remembered = await booked(REMEMBERED);
    expect(remembered).toHaveLength(4);
    expect(remembered).toContain('Put aside: transfer Checking Savings');
    expect(remembered).toContain('Bakery: expense Checking -');

    // With the sheet's own types and no pick, Savings stays a default: Put aside files under a
    // category of that name, no account is made, and the two records of the top-up link into one.
    expect(await savings(NOT_REMEMBERED)).toBeNull();
    const notRemembered = await booked(NOT_REMEMBERED);
    expect(notRemembered).toHaveLength(3);
    expect(notRemembered).toContain('Put aside: expense Checking -');
  });

  const EVERY_ROW = [
    '2026-03-01 | Top-up from Checking | 40 | 40 | EUR | transfer | - | Checking | Jar | Checking',
    '2026-03-02 | Card payment | 40 | 40 | EUR | transfer | - | Checking | Jar | Checking',
    '2026-03-05 | Put aside | 60 | 60 | EUR | transfer | - | Checking | Savings | Checking',
    '2026-03-06 | Bakery | 4.5 | 4.5 | EUR | expense | Cafes | Checking | - | Checking',
  ];
  it.each([
    ['every column', MAPPING, EVERY_ROW],
    [
      'the date and the amount',
      { date: 'Date', amount: 'Amount' },
      [
        '2026-03-01 |  | 40 | 40 | EUR | income | - | - | - | ',
        '2026-03-02 |  | 40 | 40 | EUR | expense | - | - | - | ',
        '2026-03-05 |  | 60 | 60 | EUR | expense | - | - | - | ',
        '2026-03-06 |  | 4.5 | 4.5 | EUR | expense | - | - | - | ',
      ],
    ],
    ['only the date, too little to import', { date: 'Date' }, []],
    // What an import of the sheet remembers while its columns have no names. They are not found by
    // name overnight: one that isn't the column picked would change the rows already in.
    ['none, so the sheet is left alone', {}, []],
  ])('takes the columns the choices name and no other: %s', async (_which, named, rows) => {
    await env.DB.prepare('UPDATE import_choices SET mapping = ? WHERE profile_id = ?')
      .bind(JSON.stringify({ ...mappingByHeader({}, []), ...named }), REMEMBERED)
      .run();
    await runScheduledSheetSyncs(DAILY_CRON, env);
    expect(await inFull(REMEMBERED)).toEqual(rows);
  });

  it('only reads the choices: the sync writes none', async () => {
    const before = await env.DB.prepare(
      'SELECT profile_id, picked_types, updated_at FROM import_choices ORDER BY profile_id'
    ).all();
    await runScheduledSheetSyncs(DAILY_CRON, env);
    const after = await env.DB.prepare(
      'SELECT profile_id, picked_types, updated_at FROM import_choices ORDER BY profile_id'
    ).all();
    expect(after.results).toEqual(before.results);
    expect(after.results).toHaveLength(1);
  });

  it('skips a sheet marked to check after Delete all, and syncs it again once an import clears the mark', async () => {
    // Only the remembered profile is on the daily schedule here so fetch calls are unambiguous.
    await env.DB.prepare('DELETE FROM import_sources WHERE profile_id = ?')
      .bind(NOT_REMEMBERED)
      .run();
    const cookie = (await sessionCookie(USER_ID, 'password', env)).split(';')[0];
    const headers = {
      Cookie: cookie,
      'Content-Type': 'application/json',
      'X-Profile-Id': String(REMEMBERED),
    };

    const deleted = await SELF.fetch('https://example.com/api/transactions', {
      method: 'DELETE',
      headers,
    });
    expect(deleted.status).toBe(200);

    fetchSheet.mockClear();
    await runScheduledSheetSyncs(DAILY_CRON, env);
    expect(fetchSheet).not.toHaveBeenCalled();
    expect(await booked(REMEMBERED)).toEqual([]);

    const cleared = await SELF.fetch('https://example.com/api/import-choices', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ url: SHEET_URL, check_reason: null }),
    });
    expect(cleared.status).toBe(200);

    await runScheduledSheetSyncs(DAILY_CRON, env);
    expect(fetchSheet).toHaveBeenCalledTimes(1);
    const rows = await booked(REMEMBERED);
    expect(rows).toHaveLength(4);
    expect(rows).toContain('Put aside: transfer Checking Savings');
  });
});
