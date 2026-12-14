/**
 * The Worker's own paths for the L2b readings (shared/importPlan.ts): a statement uploaded through
 * /api/v1/import reads its bank's sub-account wording, and the MCP rule tools and backups carry the
 * role "excluded" and the rule set's sub-account phrases. Every name, amount and date is invented.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { mintApiToken } from '../src/apitoken';
import { exportBackup, restoreBackup } from '../src/backup';
import { signCapability } from '../src/signed-url';
import { apiTokenRow } from './helpers/capability';
import { sessionCookie } from './helpers/session';

const USER = 9740;
const PROFILE = 97400;
const SECRET = 'test-jwt-secret-not-for-prod';

let cookie = '';
let mcpToken = '';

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

async function api(path: string, method = 'GET', body?: unknown): Promise<Response> {
  return SELF.fetch(`https://example.com${path}`, {
    method,
    headers: {
      Cookie: cookie,
      'Content-Type': 'application/json',
      'X-Profile-Id': String(PROFILE),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

beforeEach(async () => {
  for (const table of [
    'transfer_reviews',
    'transaction_sources',
    'bank_import_rules',
    'transactions',
    'account_balance_history',
    'import_logs',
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
      "INSERT INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, 'readings@example.com', 'pbkdf2$100000$x$y', 'password', 1, 1, 'advanced')"
    ).bind(USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Main')").bind(
      PROFILE,
      USER
    ),
    // Its name says nothing of its bank; the statement uploaded into it is Revolut's.
    env.DB.prepare(
      "INSERT INTO accounts (name, type, currency, balance, starting_balance, profile_id) VALUES ('Spending', 'giro', 'EUR', 500, 500, ?)"
    ).bind(PROFILE),
  ]);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
  mcpToken = (
    await mintApiToken(env.DB, USER, {
      name: 'readings-agent',
      scopes: ['read', 'write', 'import'],
      defaultProfileId: PROFILE,
    })
  ).secret;
  await apiTokenRow('tok-readings', USER);
});

const REVOLUT_CSV = [
  'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance',
  'Transfer,Current,2026-10-14 08:00:00,2026-10-14 08:00:02,To pocket,-40.00,0.00,EUR,COMPLETED,460.00',
  'Card Payment,Current,2026-10-14 12:00:00,2026-10-14 12:00:05,Bakery,-4.20,0.00,EUR,COMPLETED,455.80',
].join('\n');

async function upload(): Promise<Record<string, any>> {
  const sig = await signCapability(
    { tokenId: 'tok-readings', userId: USER, profileId: PROFILE, purpose: 'import' },
    SECRET
  );
  const form = new FormData();
  form.append('file', new File([REVOLUT_CSV], 'account-statement.csv', { type: 'text/csv' }));
  const qs = new URLSearchParams({ sig, mode: 'commit', account: 'Spending' });
  const res = await SELF.fetch(`https://api.example.com/api/v1/import?${qs}`, {
    method: 'POST',
    body: form,
  });
  expect(res.status).toBe(200);
  return (await res.json()) as Record<string, any>;
}

describe('POST /api/v1/import of a Revolut statement', () => {
  it("reads Revolut's own wording on its rows, though the account's name does not say Revolut", async () => {
    const body = await upload();
    expect(body.parsedBy).toBe('bank:revolut');
    expect(body.imported).toBe(2);
    const rows = await env.DB.prepare(
      `SELECT t.description, t.type, c.name AS category, c.exclude_from_totals AS excluded
         FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
        WHERE t.profile_id = ? ORDER BY t.description`
    )
      .bind(PROFILE)
      .all<{ description: string; type: string; category: string | null; excluded: number }>();
    const pocket = rows.results.find((r) => r.description === 'To pocket');
    expect(pocket).toMatchObject({ type: 'expense', category: 'Sub-account moves', excluded: 1 });
    const waiting = await env.DB.prepare(
      'SELECT kind, status, second_transaction_id, pair_key FROM transfer_reviews WHERE profile_id = ?'
    )
      .bind(PROFILE)
      .all<{
        kind: string;
        status: string;
        second_transaction_id: number | null;
        pair_key: string;
      }>();
    expect(waiting.results).toHaveLength(1);
    expect(waiting.results[0]).toMatchObject({
      kind: 'waiting',
      status: 'open',
      second_transaction_id: null,
    });
    expect(waiting.results[0]!.pair_key).toMatch(/^waiting:\d+$/);
    // A re-upload waits once.
    await upload();
    const again = await env.DB.prepare('SELECT COUNT(*) AS n FROM transfer_reviews').first<{
      n: number;
    }>();
    expect(again!.n).toBe(1);
  });
});

describe('the MCP rule tools', () => {
  it('store the role excluded and sub-account phrases, and refuse a phrase by its place', async () => {
    const saved = await callMcp('upsert_bank_import_rules', {
      nameRoles: { 'Business costs': 'excluded' },
      subAccountPhrases: ['Move to <name>', 'Vault top-up'],
    });
    expect(saved.isError).toBeUndefined();
    expect(saved.structuredContent.diff).toMatchObject({
      nameRolesChanged: 1,
      subAccountPhrasesChanged: 2,
    });
    expect((await callMcp('get_bank_import_rules', {})).structuredContent).toMatchObject({
      nameRoles: { 'Business costs': 'excluded' },
      subAccountPhrases: ['Move to <name>', 'Vault top-up'],
    });

    const merged = await callMcp('upsert_bank_import_rules', { subAccountPhrases: ['Jar sweep'] });
    expect(merged.isError).toBeUndefined();
    expect(
      (await callMcp('get_bank_import_rules', {})).structuredContent.subAccountPhrases
    ).toEqual(['Move to <name>', 'Vault top-up', 'Jar sweep']);

    const refused = await callMcp('upsert_bank_import_rules', {
      subAccountPhrases: ['To jar', '<name>'],
    });
    expect(refused.isError).toBe(true);
    expect(JSON.stringify(refused.content)).toContain(
      "Write each phrase as the start of the bank's own wording"
    );
    // Nothing of the refused call was saved.
    expect(
      (await callMcp('get_bank_import_rules', {})).structuredContent.subAccountPhrases
    ).toEqual(['Move to <name>', 'Vault top-up', 'Jar sweep']);
  });

  it('test rules against descriptions, flagging excluded rows and sub-account wording', async () => {
    const result = await callMcp('test_bank_import_rules', {
      descriptions: ['COWORK SPACE OCT', 'To EUR Holiday', 'Move to jar'],
      candidate: {
        categoryRules: [{ category: 'Business costs', keywords: ['cowork'] }],
        nameRoles: { 'Business costs': 'excluded' },
        subAccountPhrases: ['Move to <name>'],
      },
    });
    expect(result.isError).toBeUndefined();
    const report = result.structuredContent;
    expect(
      report.results.map((r: any) => [r.description, r.excludedAfter, r.subAccountPhrase])
    ).toEqual([
      ['COWORK SPACE OCT', true, null],
      ['To EUR Holiday', false, 'To <CCY>'],
      ['Move to jar', false, 'Move to <name>'],
    ]);
    expect(report.summary).toMatchObject({ excludedAfter: 1, subAccountMoves: 2 });
  });
});

describe('backups', () => {
  it('carry the sub-account phrases and the role excluded', async () => {
    const put = await api('/api/import-rules', 'PUT', {
      version: 1,
      nameRoles: { 'Business costs': 'excluded' },
      subAccountPhrases: ['Move to <name>'],
    });
    expect(put.status).toBe(200);
    const snapshot = await exportBackup(env, USER, [PROFILE]);
    expect(snapshot.bankImportRules[0]).toMatchObject({
      nameRoles: { 'Business costs': 'excluded' },
      subAccountPhrases: ['Move to <name>'],
    });
    await env.DB.prepare('DELETE FROM bank_import_rules').run();
    await restoreBackup(env, USER, snapshot);
    const row = await env.DB.prepare('SELECT planner_rules_json FROM bank_import_rules').first<{
      planner_rules_json: string;
    }>();
    expect(JSON.parse(row!.planner_rules_json)).toEqual({
      nameRoles: { 'Business costs': 'excluded' },
      subAccountPhrases: ['Move to <name>'],
    });
  });
});
