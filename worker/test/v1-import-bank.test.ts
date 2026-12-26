/**
 * The ingest endpoint routes through the bank adapters before it falls back to generic CSV.
 *
 * This is the property that makes the API accept the same files the Bank imports tab accepts.
 * The generic path guesses a mapping from row 1's headers, so it can only read a file that is
 * already app-shaped. A real ERSTE export is none of those things: Windows-1250, semicolon-
 * delimited, a bank preamble above the header row, and debit/credit split across two columns
 * (`Isplate`/`Uplate`) rather than one signed amount. Before this routing it was rejected 422.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { defaultBankImportRulesSpec } from '../../shared/bankImport/rulesSpec';
import { deleteProfileBankImportRules, saveProfileBankImportRules } from '../src/bank-import-rules';
import { signCapability } from '../src/signed-url';
import { apiTokenRow } from './helpers/capability';

const USER_ID = 9300;
const PROFILE_ID = 9301;
const SECRET = 'test-jwt-secret-not-for-prod';

/**
 * Encode Windows-1250. The point of the fixture is that the file is NOT UTF-8 -- decoding it as
 * UTF-8 mangles the Croatian text, and only the adapter knows to ask for cp1250. Only the
 * characters this fixture actually uses are mapped.
 */
const CP1250: Record<string, number> = { č: 0xe8, ć: 0xe6, ž: 0x9e, š: 0x9a, đ: 0xf0, Ž: 0x8e };
function encodeCp1250(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const code = CP1250[ch] ?? ch.charCodeAt(0);
    if (code > 0xff) throw new Error(`Unmapped character in fixture: ${ch}`);
    out[i] = code;
  }
  return out;
}

// Two transactions: one debit (Isplate) and one credit (Uplate), European decimals, CRLF.
const ERSTE_CSV = [
  'Izvod prometa po računu HR1210001234567890 Valuta EUR Razdoblje 01.07.2026 - 31.07.2026',
  'Redni broj;Datum valute;Datum izvršenja;Opis plaćanja;Broj računa;Isplate;Uplate;Stanje;PNB platitelja;PNB primatelja;Platitelj/Primatelj;Mjesto;Referenca',
  '1;02.07.2026;02.07.2026;Kupnja - KONZUM;HR1210001234567890;8.330,91;;12.345,67;;;KONZUM PLUS D.O.O.;ZAGREB;REF-88213',
  '2;05.07.2026;05.07.2026;Plaća;HR1210001234567890;;2.500,00;14.845,67;;;POSLODAVAC D.O.O.;ZAGREB;REF-88214',
].join('\r\n');

// App-shaped: header on line 1, one signed amount column, comma-delimited, UTF-8.
const PLAIN_CSV = ['Date,Description,Amount', '2026-07-02,Coffee,-3.50'].join('\n');

async function seed(): Promise<void> {
  // Their sources too: a row deleted here would otherwise stay out of the next test's import.
  await env.DB.prepare('DELETE FROM transaction_sources WHERE profile_id = ?')
    .bind(PROFILE_ID)
    .run();
  await env.DB.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(PROFILE_ID).run();
  await env.DB.prepare('DELETE FROM import_logs WHERE profile_id = ?').bind(PROFILE_ID).run();
  await deleteProfileBankImportRules(env.DB, PROFILE_ID);
  await env.DB.prepare('DELETE FROM accounts WHERE profile_id = ?').bind(PROFILE_ID).run();
  await env.DB.prepare(
    "INSERT OR IGNORE INTO users (id, email, password_hash, auth_provider, email_verified, token_version) VALUES (?, 'v1bank@example.com', 'pbkdf2$100000$x$y', 'password', 1, 1)"
  )
    .bind(USER_ID)
    .run();
  // The API token the capabilities here name: the route reads it when a capability is used.
  await apiTokenRow('tok-bank', USER_ID);
  await env.DB.prepare(
    "INSERT OR IGNORE INTO profiles (id, name, user_id) VALUES (?, 'Bank Profile', ?)"
  )
    .bind(PROFILE_ID, USER_ID)
    .run();
  await env.DB.prepare(
    "INSERT INTO accounts (name, type, currency, balance, profile_id) VALUES ('Erste Current', 'giro', 'EUR', 0, ?)"
  )
    .bind(PROFILE_ID)
    .run();
}

async function post(opts: {
  body: Uint8Array | string;
  filename: string;
  mode?: 'preview' | 'commit';
  query?: Record<string, string>;
}): Promise<Response> {
  const sig = await signCapability(
    { tokenId: 'tok-bank', userId: USER_ID, profileId: PROFILE_ID, purpose: 'import' },
    SECRET
  );
  const form = new FormData();
  form.append('file', new File([opts.body], opts.filename, { type: 'text/csv' }));
  const qs = new URLSearchParams({ sig, mode: opts.mode ?? 'commit', ...(opts.query ?? {}) });
  return SELF.fetch(`https://api.example.com/api/v1/import?${qs}`, { method: 'POST', body: form });
}

const erste = () => encodeCp1250(ERSTE_CSV);

describe('POST /api/v1/import - bank adapters first', () => {
  beforeEach(seed);

  it('imports an ERSTE statement through its adapter, not the generic CSV path', async () => {
    const res = await post({
      body: erste(),
      filename: 'ERSTE_Izvadak.csv',
      query: { account: 'Erste Current' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, any>;

    expect(body.parsedBy).toBe('bank:erste');
    expect(body.bank).toMatchObject({ id: 'erste', label: 'Erste' });
    expect(body.bank.confidence).toBeGreaterThanOrEqual(0.9);
    expect(body.imported).toBe(2);
    // The adapter emits the app's canonical headers, so the mapping is exact rather than guessed.
    expect(body.headers).toContain('Means of Payment');
  });

  it('reads the split debit/credit columns and European decimals correctly', async () => {
    await post({
      body: erste(),
      filename: 'ERSTE_Izvadak.csv',
      query: { account: 'Erste Current' },
    });
    const rows = await env.DB.prepare(
      'SELECT type, amount, description FROM transactions WHERE profile_id = ? ORDER BY date'
    )
      .bind(PROFILE_ID)
      .all<{ type: string; amount: number; description: string }>();

    // Isplate 8.330,91 is money out; Uplate 2.500,00 is money in. Read as US decimals both
    // would have been ~8.33 and ~2.50 -- the failure this asserts against.
    expect(rows.results.map((r) => [r.type, r.amount])).toEqual([
      ['expense', 8330.91],
      ['income', 2500],
    ]);
  });

  it('files by a word the person added, and offers a built-in one with its reason', async () => {
    const preview = (await (
      await post({
        body: erste(),
        filename: 'ERSTE_Izvadak.csv',
        mode: 'preview',
        query: { account: 'Erste Current' },
      })
    ).json()) as Record<string, any>;
    expect(preview.withoutCategory).toBe(2);
    expect(preview.filing.rows.map((row: any) => [row.filed, row.offers[0]])).toEqual([
      [
        null,
        { category: expect.objectContaining({ name: 'Groceries' }), reason: expect.anything() },
      ],
      [null, { category: expect.objectContaining({ name: 'Salary' }), reason: expect.anything() }],
    ]);

    await saveProfileBankImportRules(env.DB, PROFILE_ID, {
      ...defaultBankImportRulesSpec('croatian'),
      categoryRules: [
        { category: 'Groceries', keywords: ['kupnja'] },
        { category: 'Salary', keywords: ['poslodavac'] },
      ],
    });
    await post({
      body: erste(),
      filename: 'ERSTE_Izvadak.csv',
      query: { account: 'Erste Current', autoCreateCategories: 'true' },
    });
    const rows = await env.DB.prepare(
      `SELECT t.description, c.name AS category, t.filed_by, t.filed_category_id = t.category_id AS same,
              t.filed_at
         FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
        WHERE t.profile_id = ? ORDER BY t.date`
    )
      .bind(PROFILE_ID)
      .all<Record<string, unknown>>();
    expect(rows.results).toEqual([
      {
        description: expect.any(String),
        category: 'Groceries',
        filed_by: 'word',
        same: 1,
        filed_at: expect.any(String),
      },
      {
        description: expect.any(String),
        category: 'Salary',
        filed_by: 'word',
        same: 1,
        filed_at: rows.results[0]!.filed_at,
      },
    ]);
  });

  it('links the rows to the account named by ?account=', async () => {
    await post({
      body: erste(),
      filename: 'ERSTE_Izvadak.csv',
      query: { account: 'Erste Current' },
    });
    const linked = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM transactions t
         JOIN accounts a ON a.id = t.account_id
        WHERE t.profile_id = ? AND a.name = 'Erste Current'`
    )
      .bind(PROFILE_ID)
      .first<{ n: number }>();
    expect(linked?.n).toBe(2);
  });

  it('creates and links the target account when the profile has none yet', async () => {
    // The bug this covers: executeImport only creates accounts the caller marks as accounts, and
    // the endpoint marked none. Every row imported with account_id NULL -- a clean-looking
    // import of transactions belonging to no account, which no balance or report would show.
    await env.DB.prepare('DELETE FROM accounts WHERE profile_id = ?').bind(PROFILE_ID).run();

    const res = await post({
      body: erste(),
      filename: 'ERSTE_Izvadak.csv',
      query: { account: 'Erste Novi' },
    });
    const body = (await res.json()) as Record<string, any>;
    expect(body.accountsCreated).toBe(1);

    const unlinked = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM transactions WHERE profile_id = ? AND account_id IS NULL'
    )
      .bind(PROFILE_ID)
      .first<{ n: number }>();
    expect(unlinked?.n).toBe(0);

    const linked = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM transactions t
         JOIN accounts a ON a.id = t.account_id
        WHERE t.profile_id = ? AND a.name = 'Erste Novi'`
    )
      .bind(PROFILE_ID)
      .first<{ n: number }>();
    expect(linked?.n).toBe(2);
  });

  it('records which parser ran in the import log', async () => {
    await post({
      body: erste(),
      filename: 'ERSTE_Izvadak.csv',
      query: { account: 'Erste Current' },
    });
    const log = await env.DB.prepare(
      'SELECT details FROM import_logs WHERE profile_id = ? ORDER BY id DESC LIMIT 1'
    )
      .bind(PROFILE_ID)
      .first<{ details: string }>();
    expect(JSON.parse(log!.details)).toMatchObject({ parsedBy: 'bank:erste', bank: 'erste' });
  });

  // The format goes in a column of its own (migration 0038), which a long details blob cut at 8000
  // characters cannot lose. The generic CSV path read no bank's format.
  it("records the bank's format in the log's bank_formats, and none for a plain CSV", async () => {
    const lastLog = () =>
      env.DB.prepare(
        'SELECT bank_formats FROM import_logs WHERE profile_id = ? ORDER BY id DESC LIMIT 1'
      )
        .bind(PROFILE_ID)
        .first<{ bank_formats: string | null }>();
    await post({
      body: erste(),
      filename: 'ERSTE_Izvadak.csv',
      query: { account: 'Erste Current' },
    });
    expect(await lastLog()).toEqual({ bank_formats: 'erste' });
    await post({ body: PLAIN_CSV, filename: 'plain.csv' });
    expect(await lastLog()).toEqual({ bank_formats: null });
  });

  it('still falls back to generic CSV for an app-shaped file no adapter claims', async () => {
    const res = await post({ body: PLAIN_CSV, filename: 'plain.csv' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, any>;
    expect(body.parsedBy).toBe('generic-csv');
    expect(body.bank).toBeNull();
    expect(body.imported).toBe(1);
  });

  it('honours ?bank= as an override and rejects an unknown id', async () => {
    const forced = await post({
      body: erste(),
      filename: 'unhelpful-name.csv',
      query: { bank: 'erste', account: 'Erste Current' },
    });
    expect(forced.status).toBe(200);
    const body = (await forced.json()) as Record<string, any>;
    expect(body.parsedBy).toBe('bank:erste');
    expect(body.bank.confidence).toBe(1);

    const unknown = await post({ body: erste(), filename: 'x.csv', query: { bank: 'nosuchbank' } });
    expect(unknown.status).toBe(400);
  });

  it('warns instead of guessing when no target account was given', async () => {
    const res = await post({ body: erste(), filename: 'ERSTE_Izvadak.csv' });
    const body = (await res.json()) as Record<string, any>;
    expect(body.targetAccount).toBe('Erste');
    expect(body.warnings.join(' ')).toMatch(/no target account chosen/i);
  });

  it('re-importing the same statement adds nothing and reports duplicates', async () => {
    await post({
      body: erste(),
      filename: 'ERSTE_Izvadak.csv',
      query: { account: 'Erste Current' },
    });
    const again = await post({
      body: erste(),
      filename: 'ERSTE_Izvadak.csv',
      query: { account: 'Erste Current' },
    });
    const body = (await again.json()) as Record<string, any>;
    expect(body.imported).toBe(0);
    expect(body.duplicates).toBe(2);

    const total = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM transactions WHERE profile_id = ?'
    )
      .bind(PROFILE_ID)
      .first<{ n: number }>();
    expect(total?.n).toBe(2);
  });

  it("a statement's transfer line records its own account's side, so the other account's line links to it", async () => {
    for (const name of ['Test Giro', 'Test Jar']) {
      await env.DB.prepare(
        "INSERT INTO accounts (name, type, currency, balance, profile_id) VALUES (?, 'giro', 'EUR', 0, ?)"
      )
        .bind(name, PROFILE_ID)
        .run();
    }
    const header =
      'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance';
    // A statement of nothing but the move: no income or expense row says whose statement it is.
    const giro = [
      header,
      'TRANSFER,Current,2026-02-05 09:00:00,2026-02-05 09:00:05,To Test Jar,-50.00,0.00,EUR,COMPLETED,0.00',
    ].join('\n');
    const jar = [
      header,
      'TRANSFER,Savings,2026-02-05 09:00:00,2026-02-05 09:00:07,From Test Giro,50.00,0.00,EUR,COMPLETED,0.00',
    ].join('\n');

    const first = await post({ body: giro, filename: 'giro.csv', query: { account: 'Test Giro' } });
    expect(first.status).toBe(200);
    expect((await first.json()) as Record<string, any>).toMatchObject({ imported: 1, linked: 0 });
    const second = await post({ body: jar, filename: 'jar.csv', query: { account: 'Test Jar' } });
    expect(second.status).toBe(200);
    expect((await second.json()) as Record<string, any>).toMatchObject({
      imported: 0,
      linked: 1,
      mirrorsLeftOut: [0],
    });

    const sources = await env.DB.prepare(
      'SELECT raw_description, side, transaction_id FROM transaction_sources WHERE profile_id = ? ORDER BY id'
    )
      .bind(PROFILE_ID)
      .all<{ raw_description: string; side: string; transaction_id: number }>();
    expect(sources.results.map((s) => [s.raw_description, s.side])).toEqual([
      ['To Test Jar', 'from'],
      ['From Test Giro', 'to'],
    ]);
    expect(sources.results[0]!.transaction_id).toBe(sources.results[1]!.transaction_id);
  });

  it('a preview writes nothing', async () => {
    const res = await post({
      body: erste(),
      filename: 'ERSTE_Izvadak.csv',
      mode: 'preview',
      query: { account: 'Erste Current' },
    });
    expect(res.status).toBe(200);
    const total = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM transactions WHERE profile_id = ?'
    )
      .bind(PROFILE_ID)
      .first<{ n: number }>();
    expect(total?.n).toBe(0);
  });
});

/**
 * A register exported from YNAB names the account of every row, records each transfer in both
 * accounts and each account's opening balance as a "Starting Balance" row. Header and conventions:
 * shared/bankImport/adapters/ynab.ts. Every name and amount is made up.
 */
const YNAB_REGISTER = [
  [
    'Account',
    'Flag',
    'Date',
    'Payee',
    'Category Group/Category',
    'Category Group',
    'Category',
    'Memo',
    'Outflow',
    'Inflow',
    'Cleared',
  ],
  [
    'Test Checking',
    '',
    '01/02/2026',
    'Starting Balance',
    'Inflow: Ready to Assign',
    'Inflow',
    'Ready to Assign',
    '',
    '$0.00',
    '$1,250.00',
    'Reconciled',
  ],
  [
    'Test Checking',
    '',
    '01/14/2026',
    'Corner Grocer',
    'Everyday: Groceries',
    'Everyday',
    'Groceries',
    '',
    '$54.20',
    '$0.00',
    'Cleared',
  ],
  [
    'Test Checking',
    '',
    '01/20/2026',
    'Transfer : Test Savings',
    '',
    '',
    '',
    'Monthly top-up',
    '$200.00',
    '$0.00',
    'Cleared',
  ],
  [
    'Test Savings',
    '',
    '01/20/2026',
    'Transfer : Test Checking',
    '',
    '',
    '',
    'Monthly top-up',
    '$0.00',
    '$200.00',
    'Cleared',
  ],
]
  .map((cells) => cells.map((c) => `"${c}"`).join(','))
  .join('\n');

describe('POST /api/v1/import - a YNAB register export', () => {
  beforeEach(seed);

  it("books every row in the account it names, with that account's starting balance", async () => {
    const res = await post({ body: YNAB_REGISTER, filename: 'Register.csv' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, any>;
    expect(body.parsedBy).toBe('bank:ynab');
    expect(body.accountsCreated).toBe(2);
    expect(body.warnings.join(' ')).not.toMatch(/no target account chosen/i);

    const accounts = await env.DB.prepare(
      'SELECT name, balance, starting_balance, starting_date FROM accounts WHERE profile_id = ? ORDER BY name'
    )
      .bind(PROFILE_ID)
      .all<{ name: string; balance: number; starting_balance: number; starting_date: string }>();
    expect(accounts.results).toEqual([
      { name: 'Erste Current', balance: 0, starting_balance: 0, starting_date: null },
      {
        name: 'Test Checking',
        balance: 995.8,
        starting_balance: 1250,
        starting_date: '2026-01-02',
      },
      {
        name: 'Test Savings',
        balance: 200,
        starting_balance: 0,
        starting_date: expect.any(String),
      },
    ]);

    const rows = await env.DB.prepare(
      `SELECT t.type, t.amount, a.name AS account, d.name AS destination
         FROM transactions t
         LEFT JOIN accounts a ON a.id = t.account_id
         LEFT JOIN accounts d ON d.id = t.transfer_account_id
        WHERE t.profile_id = ? ORDER BY t.date`
    )
      .bind(PROFILE_ID)
      .all();
    expect(rows.results).toEqual([
      { type: 'expense', amount: 54.2, account: 'Test Checking', destination: null },
      { type: 'transfer', amount: 200, account: 'Test Checking', destination: 'Test Savings' },
    ]);
  });
});

// Review findings, 2026-10-31. Each case failed on f09677e3.
const ynabFile = (rows: string[][]) =>
  [YNAB_REGISTER.split('\n')[0], ...rows.map((cells) => cells.map((c) => `"${c}"`).join(','))].join(
    '\n'
  );
const ynabRow = (account: string, date: string, payee: string, out: string, inn: string) => [
  account,
  '',
  date,
  payee,
  '',
  '',
  '',
  '',
  out,
  inn,
  'Cleared',
];

describe('POST /api/v1/import - YNAB review findings', () => {
  beforeEach(seed);

  it('creates the account an incoming transfer came from, for a one-account selection', async () => {
    const res = await post({
      body: ynabFile([
        ynabRow('Test Savings', '01/20/2026', 'Transfer : Test Checking', '$0.00', '$200.00'),
      ]),
      filename: 'Selected Transactions for Test Plan.csv',
    });
    const body = (await res.json()) as Record<string, any>;
    expect(body.imported).toBe(1);
    expect(body.skipped).toBe(0);
    const rows = await env.DB.prepare(
      `SELECT t.type, t.amount, a.name AS account, d.name AS destination
         FROM transactions t
         LEFT JOIN accounts a ON a.id = t.account_id
         LEFT JOIN accounts d ON d.id = t.transfer_account_id
        WHERE t.profile_id = ?`
    )
      .bind(PROFILE_ID)
      .all();
    expect(rows.results).toEqual([
      { type: 'transfer', amount: 200, account: 'Test Checking', destination: 'Test Savings' },
    ]);
  });

  it('gives an existing empty account its starting balance, and keeps one in use, saying so', async () => {
    await env.DB.prepare(
      "INSERT INTO accounts (name, type, currency, balance, profile_id, starting_balance) VALUES ('Test Checking', 'giro', 'EUR', 0, ?, 0), ('Test Savings', 'giro', 'EUR', 40, ?, 40)"
    )
      .bind(PROFILE_ID, PROFILE_ID)
      .run();
    const res = await post({
      body: ynabFile([
        ynabRow('Test Checking', '01/02/2026', 'Starting Balance', '$0.00', '$1,250.00'),
        ynabRow('Test Savings', '01/02/2026', 'Starting Balance', '$0.00', '$3,000.00'),
        ynabRow('Test Checking', '01/14/2026', 'Corner Grocer', '$54.20', '$0.00'),
        ynabRow('Test Savings', '01/15/2026', 'Bank Interest', '$0.00', '$1.00'),
      ]),
      filename: 'Register.csv',
    });
    const body = (await res.json()) as Record<string, any>;
    expect(body.imported).toBe(2);
    expect(body.warnings.map((w: { reason: string }) => w.reason)).toContain(
      'Test Savings already has a starting balance or transactions, so the starting balance of 3000.00 in this import was not applied to it.'
    );
    const accounts = await env.DB.prepare(
      "SELECT name, balance, starting_balance, starting_date FROM accounts WHERE profile_id = ? AND name LIKE 'Test %' ORDER BY name"
    )
      .bind(PROFILE_ID)
      .all();
    expect(accounts.results).toEqual([
      {
        name: 'Test Checking',
        balance: 1195.8,
        starting_balance: 1250,
        starting_date: '2026-01-02',
      },
      { name: 'Test Savings', balance: 41, starting_balance: 40, starting_date: null },
    ]);
  });
});

describe('POST /api/v1/import - a category named like an account', () => {
  beforeEach(seed);

  // Owner decision, 13 Dec 2026: an Expense row whose Category is one of the person's accounts
  // moves the money into that account. Before it, the row kept Vacation as its category.
  it('moves the money into the account the Category names', async () => {
    await env.DB.prepare(
      "INSERT INTO accounts (name, type, currency, balance, profile_id) VALUES ('Vacation', 'savings', 'EUR', 0, ?)"
    )
      .bind(PROFILE_ID)
      .run();
    const res = await post({
      body: [
        'Date,Description,Amount,Category,Means of Payment,Type',
        '2026-07-10,Travel Agent,-80,Vacation,Erste Current,Expense',
      ].join('\n'),
      filename: 'plain.csv',
      query: { autoCreateCategories: 'true' },
    });
    const body = (await res.json()) as Record<string, any>;
    expect(body.parsedBy).toBe('generic-csv');
    expect(body.imported).toBe(1);
    const rows = await env.DB.prepare(
      `SELECT t.type, a.name AS account, d.name AS destination, c.name AS category
         FROM transactions t
         LEFT JOIN accounts a ON a.id = t.account_id
         LEFT JOIN accounts d ON d.id = t.transfer_account_id
         LEFT JOIN categories c ON c.id = t.category_id
        WHERE t.profile_id = ?`
    )
      .bind(PROFILE_ID)
      .all();
    expect(rows.results).toEqual([
      { type: 'transfer', account: 'Erste Current', destination: 'Vacation', category: null },
    ]);
    const balances = await env.DB.prepare(
      'SELECT name, balance FROM accounts WHERE profile_id = ? ORDER BY name'
    )
      .bind(PROFILE_ID)
      .all();
    expect(balances.results).toEqual([
      { name: 'Erste Current', balance: -80 },
      { name: 'Vacation', balance: 80 },
    ]);
  });
});
