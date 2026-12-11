/**
 * Account-synced personal bank-import rules on the Worker:
 * - REST CRUD, JSON/CSV import (dryRun + merge/replace), JSON/CSV export, validation refusals
 * - Wiring into POST /api/v1/import (personal categories + transfer counterparts)
 * - MCP tools: get_bank_import_rules, upsert_bank_import_rules, test_bank_import_rules
 * - Backup/restore round-trip and profile/account cleanup
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { BANK_IMPORT_RULES_SCHEMA } from '../../shared/bankImport/rulesSpec';
import { mintApiToken } from '../src/apitoken';
import { exportBackup, restoreBackup } from '../src/backup';
import { signCapability } from '../src/signed-url';
import { apiTokenRow } from './helpers/capability';
import { sessionCookie } from './helpers/session';

const USER = 9610;
const PROFILE = 96100;
const OTHER_PROFILE = 96101;
const SECRET = 'test-jwt-secret-not-for-prod';

let cookie = '';
let mcpToken = '';

const REVOLUT_HEADER =
  'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance';

function revolutCsv(lines: Array<[string, number, string?]>): string {
  const rows = lines.map(([desc, amt, kind], i) => {
    const day = `2026-06-${String(i + 1).padStart(2, '0')}`;
    const type = kind ?? (amt < 0 ? 'Card Payment' : 'Deposit');
    return `${type},Current,${day} 10:00:00,${day} 10:00:05,${desc},${amt.toFixed(2)},0.00,EUR,COMPLETED,100.00`;
  });
  return [REVOLUT_HEADER, ...rows].join('\n');
}

const headers = (profileId = PROFILE) => ({
  Cookie: cookie,
  'Content-Type': 'application/json',
  'X-Profile-Id': String(profileId),
});

async function callMcp(
  name: string,
  args: Record<string, unknown>,
  token = mcpToken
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
  const body = (await res.json()) as any;
  return body.result;
}

beforeEach(async () => {
  for (const t of [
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
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, 'importrules@example.com', 'pbkdf2$100000$x$y', 'password', 1, 1, 'advanced')"
    ).bind(USER),
    env.DB.prepare('INSERT INTO profiles (id, user_id, name) VALUES (?, ?, ?)').bind(
      PROFILE,
      USER,
      'Main'
    ),
    env.DB.prepare('INSERT INTO profiles (id, user_id, name) VALUES (?, ?, ?)').bind(
      OTHER_PROFILE,
      USER,
      'Side'
    ),
    env.DB.prepare(
      "INSERT INTO accounts (name, type, currency, balance, profile_id) VALUES ('Revolut Main', 'giro', 'EUR', 0, ?)"
    ).bind(PROFILE),
    env.DB.prepare(
      "INSERT INTO accounts (name, type, currency, balance, profile_id) VALUES ('Erste Current', 'giro', 'EUR', 0, ?)"
    ).bind(PROFILE),
  ]);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
  await apiTokenRow('tok-import-rules', USER);
  const minted = await mintApiToken(env.DB, USER, {
    name: 'rules-agent',
    scopes: ['read', 'write', 'import'],
    defaultProfileId: PROFILE,
  });
  mcpToken = minted.secret;
});

describe('REST /api/import-rules', () => {
  it('returns default extend rules initially, saves, exports JSON/CSV, imports with dryRun, and resets', async () => {
    const get0 = await SELF.fetch('https://example.com/api/import-rules', { headers: headers() });
    expect(get0.status).toBe(200);
    const body0 = (await get0.json()) as any;
    expect(body0).toMatchObject({
      version: 1,
      mode: 'extend',
      baseGroup: 'croatian',
      hasStoredRules: false,
      customCategoryRuleCount: 0,
    });
    expect(body0.effectiveCategoryRuleCount).toBeGreaterThan(5);

    const put = await SELF.fetch('https://example.com/api/import-rules', {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify({
        version: 1,
        mode: 'extend',
        baseGroup: 'croatian',
        notes: 'Personal mappings',
        categoryRules: [{ category: 'Company', keywords: ['acme cloud'] }],
        transferRules: {
          ownAccounts: ['Erste Current', 'Revolut Main'],
          keywords: ['top-up'],
          counterparts: { '1111': 'Erste Current' },
        },
      }),
    });
    expect(put.status).toBe(200);
    const saved = (await put.json()) as any;
    expect(saved.hasStoredRules).toBe(true);
    expect(saved.customCategoryRuleCount).toBe(1);

    // Profile isolation: OTHER_PROFILE sees defaults.
    const otherGet = await SELF.fetch('https://example.com/api/import-rules', {
      headers: headers(OTHER_PROFILE),
    });
    expect(((await otherGet.json()) as any).hasStoredRules).toBe(false);

    // Dry-run CSV merge does not persist.
    const dry = await SELF.fetch('https://example.com/api/import-rules/import', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        strategy: 'merge',
        dryRun: true,
        csv: 'category,keyword\nCompany,acme hosting\nTax,pausalni porez\n',
      }),
    });
    expect(dry.status).toBe(200);
    const dryBody = (await dry.json()) as any;
    expect(dryBody.dryRun).toBe(true);
    expect(dryBody.diff.addedCategories).toEqual(['Tax']);
    expect(dryBody.diff.updatedCategories).toEqual(['Company']);
    expect(dryBody.diff.addedKeywords).toBe(2);

    const afterDry = (await (
      await SELF.fetch('https://example.com/api/import-rules', { headers: headers() })
    ).json()) as any;
    expect(afterDry.customCategoryRuleCount).toBe(1);

    // Commit merge.
    const commit = await SELF.fetch('https://example.com/api/import-rules/import', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        strategy: 'merge',
        csv: 'category,keyword\nCompany,acme hosting\nTax,pausalni porez\n',
      }),
    });
    expect(commit.status).toBe(200);
    expect(((await commit.json()) as any).rules.customCategoryRuleCount).toBe(2);

    // Export JSON + CSV.
    const expJson = await SELF.fetch('https://example.com/api/import-rules/export', {
      headers: headers(),
    });
    expect(expJson.status).toBe(200);
    const exported = (await expJson.json()) as any;
    expect(exported.$schema).toBe(BANK_IMPORT_RULES_SCHEMA);
    expect(exported.categoryRules).toHaveLength(2);

    const expCsv = await SELF.fetch('https://example.com/api/import-rules/export?format=csv', {
      headers: headers(),
    });
    expect(expCsv.status).toBe(200);
    const csvText = await expCsv.text();
    expect(csvText).toContain('Company,acme cloud');
    expect(csvText).toContain('Tax,pausalni porez');

    // Reset via DELETE.
    const del = await SELF.fetch('https://example.com/api/import-rules', {
      method: 'DELETE',
      headers: headers(),
    });
    expect(del.status).toBe(200);
    expect(((await del.json()) as any).hasStoredRules).toBe(false);
  });

  it('refuses invalid payloads with 400 and field errors', async () => {
    const res = await SELF.fetch('https://example.com/api/import-rules', {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify({ version: 99, mode: 'invalid', baseGroup: 'unknown' }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as any;
    expect(body.fields).toHaveProperty('version');
    expect(body.fields).toHaveProperty('mode');
    expect(body.fields).toHaveProperty('baseGroup');
  });
});

describe('POST /api/v1/import uses synced profile bank_import_rules', () => {
  it('categorizes with personal rules and resolves personal transfer counterparts', async () => {
    await SELF.fetch('https://example.com/api/import-rules', {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify({
        version: 1,
        mode: 'extend',
        baseGroup: 'croatian',
        categoryRules: [{ category: 'Company', keywords: ['acme custom vendor'] }],
        transferRules: {
          ownAccounts: ['Erste Current', 'Revolut Main'],
          keywords: ['top-up'],
          counterparts: { '1111': 'Erste Current' },
        },
      }),
    });

    const sig = await signCapability(
      { tokenId: 'tok-import-rules', userId: USER, profileId: PROFILE, purpose: 'import' },
      SECRET
    );
    const csv = revolutCsv([
      ['ACME CUSTOM VENDOR 001', -49.5],
      ['Top-up by *1111', 200, 'Topup'],
    ]);
    const form = new FormData();
    form.append('file', new File([csv], 'account-statement_2026.csv', { type: 'text/csv' }));
    const qs = new URLSearchParams({
      sig,
      mode: 'commit',
      account: 'Revolut Main',
      autoCreateCategories: 'true',
    });
    const res = await SELF.fetch(`https://api.example.com/api/v1/import?${qs}`, {
      method: 'POST',
      body: form,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.imported).toBe(2);

    const { results } = await env.DB.prepare(
      `SELECT t.description, t.type, c.name AS category, a.name AS account, ta.name AS transfer_account
         FROM transactions t
         LEFT JOIN categories c ON c.id = t.category_id
         LEFT JOIN accounts a ON a.id = t.account_id
         LEFT JOIN accounts ta ON ta.id = t.transfer_account_id
        WHERE t.profile_id = ?
        ORDER BY t.date`
    )
      .bind(PROFILE)
      .all<Record<string, unknown>>();

    expect(results).toEqual([
      {
        description: 'ACME CUSTOM VENDOR 001',
        type: 'expense',
        category: 'Company',
        account: 'Revolut Main',
        transfer_account: null,
      },
      {
        description: 'Top-up by *1111',
        type: 'transfer',
        category: null,
        account: 'Erste Current',
        transfer_account: 'Revolut Main',
      },
    ]);
  });
});

describe('MCP bank import rules tools', () => {
  it('supports get_bank_import_rules, upsert_bank_import_rules, and test_bank_import_rules on recent uncategorized rows', async () => {
    // Seed an uncategorized transaction and an "Other" transaction in D1.
    const otherCat = await env.DB.prepare(
      "INSERT INTO categories (name, type, color, icon, profile_id) VALUES ('Other', 'expense', '#6b7280', 'tag', ?)"
    )
      .bind(PROFILE)
      .run();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO transactions (description, amount, date, type, category_id, profile_id) VALUES ('ACME STUDIO PRO', 29.0, '2026-06-10', 'expense', ?, ?)"
      ).bind(otherCat.meta.last_row_id, PROFILE),
      env.DB.prepare(
        "INSERT INTO transactions (description, amount, date, type, category_id, profile_id) VALUES ('MYSTERY SHOP 404', 12.0, '2026-06-09', 'expense', NULL, ?)"
      ).bind(PROFILE),
    ]);

    const initial = await callMcp('get_bank_import_rules', {});
    expect(initial.isError).toBeUndefined();
    expect(initial.structuredContent.hasStoredRules).toBe(false);

    // Test candidate rules against recent uncategorized/"Other" transactions without saving.
    const tested = await callMcp('test_bank_import_rules', {
      candidate: {
        strategy: 'merge',
        categoryRules: [{ category: 'Company', keywords: ['acme studio'] }],
      },
    });
    expect(tested.isError).toBeUndefined();
    expect(tested.structuredContent.source).toBe('recent_uncategorized');
    expect(tested.structuredContent.summary).toMatchObject({
      total: 2,
      matchedBefore: 0,
      matchedAfter: 1,
      newlyMatched: 1,
      unmatchedAfter: 1,
    });

    // Upsert via MCP (dryRun then commit).
    const dry = await callMcp('upsert_bank_import_rules', {
      dryRun: true,
      categoryRules: [{ category: 'Company', keywords: ['acme studio'] }],
    });
    expect(dry.structuredContent.dryRun).toBe(true);
    expect(dry.structuredContent.diff.addedCategories).toEqual(['Company']);

    const saved = await callMcp('upsert_bank_import_rules', {
      categoryRules: [{ category: 'Company', keywords: ['acme studio'] }],
      transferRules: { counterparts: { '2222': 'Erste Current' } },
    });
    expect(saved.structuredContent.dryRun).toBe(false);
    expect(saved.structuredContent.rules.hasStoredRules).toBe(true);

    const readBack = await callMcp('get_bank_import_rules', { includeEffective: true });
    expect(readBack.structuredContent.customCategoryRuleCount).toBe(1);
    expect(readBack.structuredContent.transferRules.counterparts).toEqual({
      '2222': 'Erste Current',
    });
    expect(Array.isArray(readBack.structuredContent.effectiveCategoryRules)).toBe(true);
  });

  it('rejects upsert_bank_import_rules for a read-only token', async () => {
    const readOnly = await mintApiToken(env.DB, USER, {
      name: 'reader',
      scopes: ['read'],
      defaultProfileId: PROFILE,
    });
    const out = await callMcp(
      'upsert_bank_import_rules',
      { categoryRules: [{ category: 'Company', keywords: ['acme'] }] },
      readOnly.secret
    );
    expect(out.isError).toBe(true);
  });
});

describe('Backup/restore and profile cleanup for bank_import_rules', () => {
  it('round-trips bank_import_rules through full backup export and import', async () => {
    await SELF.fetch('https://example.com/api/import-rules', {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify({
        version: 1,
        mode: 'extend',
        baseGroup: 'worldwide',
        notes: 'Backup test',
        categoryRules: [{ category: 'Company', keywords: ['backup-merchant'] }],
        transferRules: { ownAccounts: ['Revolut Main'], keywords: [], counterparts: {} },
      }),
    });

    const snapshot = await exportBackup(env, USER, [PROFILE]);
    expect(snapshot.bankImportRules).toHaveLength(1);
    expect(snapshot.bankImportRules[0]).toMatchObject({
      baseGroup: 'worldwide',
      mode: 'extend',
      notes: 'Backup test',
    });

    // Clear and restore into the same user.
    await env.DB.prepare('DELETE FROM bank_import_rules').run();
    const restored = await restoreBackup(env, USER, snapshot);
    expect(restored.profiles_restored).toBe(1);

    const restoredRows = await env.DB.prepare('SELECT * FROM bank_import_rules').all();
    expect(restoredRows.results).toHaveLength(1);
    expect((restoredRows.results[0] as any).base_group).toBe('worldwide');
  });
});
