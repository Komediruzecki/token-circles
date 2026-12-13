/**
 * A profile's rule set tells a sheet import how to read the sheet: nameRoles, accountTypes and
 * handling (shared/bankImport/rulesSpec.ts). They are stored with the keyword rules (migration
 * 0044), kept when a save does not send them, and read by every import: the Import page's preview
 * and import, the daily sheet sync and the MCP. Every name and amount here is invented.
 */
import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mintApiToken } from '../src/apitoken';
import { exportBackup, restoreBackup } from '../src/backup';
import { runScheduledSheetSyncs } from '../src/import-sync';
import { sessionCookie } from './helpers/session';

const USER = 9720;
const PROFILE = 97200;
const DAILY_CRON = '0 8 * * *';

let cookie = '';
let mcpToken = '';

const headers = () => ({
  Cookie: cookie,
  'Content-Type': 'application/json',
  'X-Profile-Id': String(PROFILE),
});

async function api(path: string, method = 'GET', body?: unknown): Promise<Response> {
  return SELF.fetch(`https://example.com${path}`, {
    method,
    headers: headers(),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function callMcp(name: string, args: Record<string, unknown>): Promise<any> {
  const res = await SELF.fetch('https://api.example.com/mcp', {
    method: 'POST',
    headers: { Authorization: `Bearer ${mcpToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  return ((await res.json()) as any).result;
}

beforeEach(async () => {
  for (const table of [
    'bank_import_rules',
    'transactions',
    'account_balance_history',
    'import_logs',
    'import_sources',
    'accounts',
    'categories',
    'api_tokens',
    'profiles',
    'users',
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, 'sheetrules@example.com', 'pbkdf2$100000$x$y', 'password', 1, 1, 'advanced')"
    ).bind(USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Main')").bind(
      PROFILE,
      USER
    ),
    env.DB.prepare(
      "INSERT INTO accounts (name, type, currency, balance, starting_balance, profile_id) VALUES ('Checking', 'giro', 'EUR', 0, 0, ?)"
    ).bind(PROFILE),
    env.DB.prepare(
      "INSERT INTO accounts (name, type, currency, balance, starting_balance, profile_id) VALUES ('Jar', 'savings', 'EUR', 0, 0, ?)"
    ).bind(PROFILE),
  ]);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
  const minted = await mintApiToken(env.DB, USER, {
    name: 'sheet-rules-agent',
    scopes: ['read', 'write', 'import'],
    defaultProfileId: PROFILE,
  });
  mcpToken = minted.secret;
});

const RULES = {
  version: 1,
  nameRoles: { Holdings: 'account', Refunds: 'income' },
  accountTypes: { Holdings: 'investment' },
  handling: { mirroredMoves: 'keep-one' },
};

describe('REST /api/import-rules with the sheet parts', () => {
  it('stores them, keeps them through a keyword-only save and a reset, and clears an empty one', async () => {
    const saved = await api('/api/import-rules', 'PUT', RULES);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      nameRoles: { Holdings: 'account', Refunds: 'income' },
      accountTypes: { Holdings: 'ib' },
      handling: { mirroredMoves: 'keep-one' },
      hasStoredRules: true,
    });

    // The rules editor saves keyword rules only.
    const editorSave = await api('/api/import-rules', 'PUT', {
      version: 1,
      mode: 'extend',
      baseGroup: 'worldwide',
      categoryRules: [{ category: 'Pets', keywords: ['vet clinic'] }],
      transferRules: { ownAccounts: [], keywords: [], counterparts: {} },
    });
    const afterEditor = (await editorSave.json()) as Record<string, unknown>;
    expect(afterEditor.categoryRules).toEqual([{ category: 'Pets', keywords: ['vet clinic'] }]);
    expect(afterEditor.nameRoles).toEqual({ Holdings: 'account', Refunds: 'income' });
    expect(afterEditor.handling).toEqual({ mirroredMoves: 'keep-one' });

    const exported = await api('/api/import-rules/export');
    expect(await exported.json()).toMatchObject({
      nameRoles: { Holdings: 'account', Refunds: 'income' },
      accountTypes: { Holdings: 'ib' },
      handling: { mirroredMoves: 'keep-one' },
    });

    // Reset to defaults resets the keyword rules; the parts it does not show stay.
    const reset = (await (await api('/api/import-rules', 'DELETE')).json()) as Record<
      string,
      unknown
    >;
    expect(reset.categoryRules).toEqual([]);
    expect(reset.nameRoles).toEqual({ Holdings: 'account', Refunds: 'income' });

    const cleared = (await (
      await api('/api/import-rules', 'PUT', { version: 1, nameRoles: {} })
    ).json()) as Record<string, unknown>;
    expect(cleared).not.toHaveProperty('nameRoles');
    expect(cleared.handling).toEqual({ mirroredMoves: 'keep-one' });

    const { results } = await env.DB.prepare(
      'SELECT planner_rules_json FROM bank_import_rules WHERE profile_id = ?'
    )
      .bind(PROFILE)
      .all<{ planner_rules_json: string }>();
    expect(JSON.parse(results[0]!.planner_rules_json)).toEqual({
      accountTypes: { Holdings: 'ib' },
      handling: { mirroredMoves: 'keep-one' },
    });
  });

  it('imports a rule file with the parts in one step, previewing the change first', async () => {
    const preview = await api('/api/import-rules/import', 'POST', {
      spec: RULES,
      strategy: 'merge',
      dryRun: true,
    });
    const previewBody = (await preview.json()) as any;
    expect(previewBody.diff).toMatchObject({
      nameRolesChanged: 2,
      accountTypesChanged: 1,
      handlingChanged: ['mirroredMoves'],
    });
    expect((await (await api('/api/import-rules')).json()) as any).not.toHaveProperty('nameRoles');

    const applied = await api('/api/import-rules/import', 'POST', {
      spec: RULES,
      strategy: 'merge',
    });
    expect(applied.status).toBe(200);
    expect(((await applied.json()) as any).rules.handling).toEqual({ mirroredMoves: 'keep-one' });
  });

  it('refuses a part by the name or setting that is wrong', async () => {
    const res = await api('/api/import-rules', 'PUT', {
      version: 1,
      nameRoles: { Holdings: 'transfer' },
      handling: { mirroredMoves: 'keep-all' },
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { fields: Record<string, string> };
    expect(Object.keys(body.fields).sort()).toEqual([
      'handling.mirroredMoves',
      'nameRoles.Holdings',
    ]);
  });
});

describe('MCP upsert_bank_import_rules with the sheet parts', () => {
  it('merges them in one call, and a dry run saves nothing', async () => {
    const dry = await callMcp('upsert_bank_import_rules', {
      nameRoles: RULES.nameRoles,
      accountTypes: RULES.accountTypes,
      handling: RULES.handling,
      dryRun: true,
    });
    expect(dry.isError).toBeUndefined();
    expect(dry.structuredContent.diff.nameRolesChanged).toBe(2);
    expect((await callMcp('get_bank_import_rules', {})).structuredContent).not.toHaveProperty(
      'nameRoles'
    );

    const saved = await callMcp('upsert_bank_import_rules', {
      nameRoles: RULES.nameRoles,
      accountTypes: RULES.accountTypes,
      handling: RULES.handling,
    });
    expect(saved.isError).toBeUndefined();
    const read = (await callMcp('get_bank_import_rules', {})).structuredContent;
    expect(read).toMatchObject({
      nameRoles: { Holdings: 'account', Refunds: 'income' },
      accountTypes: { Holdings: 'ib' },
      handling: { mirroredMoves: 'keep-one' },
    });
  });
});

const MAPPING = { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 };
// One move from Checking to Jar, recorded from both accounts' statements a day apart.
const MOVE_TWICE = [
  ['2026-03-01', 'To the jar', '50.00', 'Jar', 'Checking', 'Transfer'],
  ['2026-03-02', 'From checking', '50.00', 'Jar', 'Checking', 'Transfer'],
];

describe('every import reads the rule set', () => {
  it('imports both rows of each pair when the rule set says keep-both, unless the request says otherwise', async () => {
    await api('/api/import-rules', 'PUT', { version: 1, handling: { mirroredMoves: 'keep-both' } });
    const body = {
      rows: MOVE_TWICE,
      mapping: MAPPING,
      categoryTypes: { Checking: 'account', Jar: 'account' },
      dry_run: true,
    };
    const preview = (await (await api('/api/import/execute', 'POST', body)).json()) as any;
    expect(preview).toMatchObject({ imported: 2, linked: 0, linked_indices: [] });
    expect(preview.handling.mirroredMoves).toBe('keep-both');

    const linked = (await (
      await api('/api/import/execute', 'POST', {
        ...body,
        handling: { mirroredMoves: 'link' },
      })
    ).json()) as any;
    expect(linked).toMatchObject({ imported: 1, linked: 1, linked_indices: [1] });
  });

  it('reads keep-one in the rule set, the setting before linking, as link', async () => {
    await api('/api/import-rules', 'PUT', { version: 1, handling: { mirroredMoves: 'keep-one' } });
    const preview = (await (
      await api('/api/import/execute', 'POST', {
        rows: MOVE_TWICE,
        mapping: MAPPING,
        categoryTypes: { Checking: 'account', Jar: 'account' },
        dry_run: true,
      })
    ).json()) as any;
    expect(preview).toMatchObject({ imported: 1, linked: 1, linked_indices: [1] });
    expect(preview.handling.mirroredMoves).toBe('link');
  });

  it('gives an account the import creates the type the rule set names, unless the request names one', async () => {
    await api('/api/import-rules', 'PUT', { version: 1, accountTypes: { Holdings: 'investment' } });
    const row = ['2026-03-03', 'Platform fee', '5.00', 'Fees', 'Holdings', 'Expense'];
    const run = (extra: Record<string, unknown>) =>
      api('/api/import/execute', 'POST', {
        rows: [row],
        mapping: MAPPING,
        categoryTypes: { Holdings: 'account', Fees: 'expense' },
        ...extra,
      });
    expect((await run({})).status).toBe(200);
    const typeOf = async () =>
      (
        await env.DB.prepare('SELECT type FROM accounts WHERE profile_id = ? AND name = ?')
          .bind(PROFILE, 'Holdings')
          .first<{ type: string }>()
      )?.type;
    expect(await typeOf()).toBe('ib');

    await env.DB.prepare('DELETE FROM transactions').run();
    await env.DB.prepare("DELETE FROM accounts WHERE name = 'Holdings'").run();
    expect((await run({ accountTypes: { holdings: 'savings' } })).status).toBe(200);
    expect(await typeOf()).toBe('savings');
  });
});

describe('the daily sheet sync reads the rule set', () => {
  const SHEET_ID = 'sheet-rules-example';
  const csv = [
    'Date,Description,Amount,Category,Means of Payment,Type',
    '2026-03-01,To the jar,50.00,Jar,Checking,Transfer',
    '2026-03-02,From checking,50.00,Jar,Checking,Transfer',
    '2026-03-04,Into the holdings,200.00,Holdings,Checking,Expense',
    '2026-03-05,Platform fee,2.00,Fees,Holdings,Expense',
  ].join('\n');

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (!url.includes(`/spreadsheets/d/${SHEET_ID}/`)) {
          return new Response('not found', { status: 404 });
        }
        return new Response(csv, { status: 200, headers: { 'Content-Type': 'text/csv' } });
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('links the two rows of each pair, types names by their role and gives new accounts their type', async () => {
    await api('/api/import-rules', 'PUT', RULES);
    // Saved with types, as Save sheet saves it; Holdings is new since, so its role decides.
    await env.DB.prepare(
      `INSERT INTO import_sources (profile_id, kind, label, config, mapping, category_types, schedule)
       VALUES (?, 'google_sheet', 'Example sheet', ?, ?, ?, 'daily')`
    )
      .bind(
        PROFILE,
        JSON.stringify({ url: `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit` }),
        JSON.stringify({
          date: 'Date',
          description: 'Description',
          amount: 'Amount',
          category: 'Category',
          means_of_payment: 'Means of Payment',
          type: 'Type',
        }),
        JSON.stringify({ Checking: 'account', Jar: 'account' })
      )
      .run();

    await runScheduledSheetSyncs(DAILY_CRON, env);

    const { results } = await env.DB.prepare(
      `SELECT t.description, t.type, a.name AS account, b.name AS destination
         FROM transactions t
         LEFT JOIN accounts a ON a.id = t.account_id
         LEFT JOIN accounts b ON b.id = t.transfer_account_id
        WHERE t.profile_id = ? ORDER BY t.date`
    )
      .bind(PROFILE)
      .all<{ description: string; type: string; account: string; destination: string | null }>();
    expect(results).toEqual([
      { description: 'To the jar', type: 'transfer', account: 'Checking', destination: 'Jar' },
      {
        description: 'Into the holdings',
        type: 'transfer',
        account: 'Checking',
        destination: 'Holdings',
      },
      { description: 'Platform fee', type: 'expense', account: 'Holdings', destination: null },
    ]);
    const holdings = await env.DB.prepare(
      'SELECT type FROM accounts WHERE profile_id = ? AND name = ?'
    )
      .bind(PROFILE, 'Holdings')
      .first<{ type: string }>();
    expect(holdings?.type).toBe('ib');

    const log = await env.DB.prepare('SELECT details FROM import_logs WHERE profile_id = ?')
      .bind(PROFILE)
      .first<{ details: string }>();
    expect(JSON.parse(log!.details)).toMatchObject({ rows_linked: 1, transfers_to_check: 0 });
  });
});

describe('backups carry the sheet parts', () => {
  it('round-trips them through a full backup export and restore', async () => {
    await api('/api/import-rules', 'PUT', RULES);
    const snapshot = await exportBackup(env, USER, [PROFILE]);
    expect(snapshot.bankImportRules[0]).toMatchObject({
      nameRoles: { Holdings: 'account', Refunds: 'income' },
      accountTypes: { Holdings: 'ib' },
      handling: { mirroredMoves: 'keep-one' },
    });
    await env.DB.prepare('DELETE FROM bank_import_rules').run();
    await restoreBackup(env, USER, snapshot);
    const row = await env.DB.prepare('SELECT planner_rules_json FROM bank_import_rules').first<{
      planner_rules_json: string;
    }>();
    expect(JSON.parse(row!.planner_rules_json)).toEqual({
      nameRoles: { Holdings: 'account', Refunds: 'income' },
      accountTypes: { Holdings: 'ib' },
      handling: { mirroredMoves: 'keep-one' },
    });
  });
});
