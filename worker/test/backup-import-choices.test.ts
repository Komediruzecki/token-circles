/**
 * A backup carries the choices each sheet tab's import made (F4, migration 0049), and a restore
 * puts them back under the restored profile: the twin of
 * frontend/src/core/storage/__tests__/backupImportChoices.test.ts. The file holds them as
 * GET /api/import-choices answers them, each choice an object; the restore reads text too, keeps
 * the last of a tab a file names twice, and refuses choices of a profile the file does not carry.
 * Every name and link is invented.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { sessionCookie } from './helpers/session';

const USER_ID = 6420;
const CURRENT = 64200;
const SHEET_URL = 'https://docs.google.com/spreadsheets/d/example-backup-choices/edit#gid=0';
let cookie = '';

const CHOICES = {
  mapping: { date: 'Date', amount: 'Amount', notes: '' },
  category_types: { Savings: 'account', Cafes: 'expense' },
  picked_types: ['Savings'],
  account_types: { Savings: 'savings' },
  account_balances: { Savings: '46.25' },
  account_balance_dates: { Savings: '2026-01-31' },
  start_date: '2026-01-01',
  handling: { mirroredMoves: 'keep-both' },
};

beforeEach(async () => {
  for (const t of ['import_choices', 'import_sources', 'accounts', 'settings', 'rate_limits']) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
  await env.DB.prepare('DELETE FROM profiles').run();
  await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER_ID).run();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan) VALUES (?, 'choices-backup@example.com', 'password', 1, 'free')"
    ).bind(USER_ID),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Current')").bind(
      CURRENT,
      USER_ID
    ),
  ]);
  cookie = (await sessionCookie(USER_ID, 'password', env)).split(';')[0];
});

function send(
  method: string,
  path: string,
  payload?: unknown,
  profile: number = CURRENT
): Promise<Response> {
  return SELF.fetch(`https://example.com${path}`, {
    method,
    headers: {
      Cookie: cookie,
      'Content-Type': 'application/json',
      'X-Profile-Id': String(profile),
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
}

function backup(importChoices: Record<string, unknown>[]): Record<string, unknown> {
  return {
    version: '3.0.0',
    profiles: [{ id: 1, name: 'Restored', created_at: '2026-01-01' }],
    importChoices,
  };
}

async function restoredProfile(): Promise<number> {
  const profile = await env.DB.prepare('SELECT id FROM profiles WHERE user_id = ?')
    .bind(USER_ID)
    .first<{ id: number }>();
  return profile!.id;
}

async function choicesOf(profile: number): Promise<unknown> {
  const res = await send(
    'GET',
    `/api/import-choices?url=${encodeURIComponent(SHEET_URL)}`,
    undefined,
    profile
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { choices: unknown }).choices;
}

describe("a backup and each sheet tab's import choices", () => {
  it('carries them as the API answers them', async () => {
    const put = await send('PUT', '/api/import-choices', { url: SHEET_URL, ...CHOICES });
    expect(put.status).toBe(200);
    const res = await send('GET', '/api/export');
    expect(res.status).toBe(200);
    const file = (await res.json()) as { importChoices: Record<string, unknown>[] };
    expect(file.importChoices).toEqual([
      {
        id: expect.any(Number),
        profile_id: CURRENT,
        sheet_id: 'example-backup-choices',
        tab: '0',
        ...CHOICES,
        check_reason: null,
        created_at: expect.any(String),
        updated_at: expect.any(String),
      },
    ]);
  });

  it("restores a local-first file's choices under the restored profile", async () => {
    const res = await send(
      'POST',
      '/api/import',
      backup([{ id: 5, profile_id: 1, sheet_id: 'example-backup-choices', tab: '0', ...CHOICES }])
    );
    expect(res.status).toBe(200);
    expect(await choicesOf(await restoredProfile())).toEqual({
      sheet_id: 'example-backup-choices',
      tab: '0',
      ...CHOICES,
      check_reason: null,
    });
  });

  it('carries a check_reason mark out and back in across backup export and restore', async () => {
    expect((await send('PUT', '/api/import-choices', { url: SHEET_URL, ...CHOICES })).status).toBe(
      200
    );
    expect((await send('DELETE', '/api/transactions')).status).toBe(200);

    const exported = await send('GET', '/api/export');
    expect(exported.status).toBe(200);
    const file = (await exported.json()) as Record<string, unknown> & {
      importChoices: Record<string, unknown>[];
    };
    expect(file.importChoices).toEqual([
      expect.objectContaining({
        profile_id: CURRENT,
        sheet_id: 'example-backup-choices',
        tab: '0',
        check_reason: 'deleted',
      }),
    ]);

    const restored = await send('POST', '/api/import', file);
    expect(restored.status).toBe(200);
    expect(await choicesOf(await restoredProfile())).toEqual({
      sheet_id: 'example-backup-choices',
      tab: '0',
      ...CHOICES,
      check_reason: 'deleted',
    });
  });

  it('reads choices kept as text, keeps the last of a tab named twice, and leaves out one with no sheet', async () => {
    const res = await send(
      'POST',
      '/api/import',
      backup([
        { profile_id: 1, sheet_id: 'example-backup-choices', tab: '0', picked_types: '["Cafes"]' },
        {
          profile_id: 1,
          sheet_id: 'example-backup-choices',
          tab: '0',
          mapping: JSON.stringify(CHOICES.mapping),
          picked_types: JSON.stringify(['Savings']),
          handling: JSON.stringify({ mirroredMoves: 'link' }),
        },
        { profile_id: 1, sheet_id: '', tab: '0', picked_types: ['Lost'] },
      ])
    );
    expect(res.status).toBe(200);
    expect(await choicesOf(await restoredProfile())).toEqual({
      sheet_id: 'example-backup-choices',
      tab: '0',
      mapping: CHOICES.mapping,
      category_types: {},
      picked_types: ['Savings'],
      account_types: {},
      account_balances: {},
      account_balance_dates: {},
      start_date: '',
      handling: { mirroredMoves: 'link' },
      check_reason: null,
    });
    const { n } = (await env.DB.prepare('SELECT COUNT(*) AS n FROM import_choices').first<{
      n: number;
    }>())!;
    expect(n).toBe(1);
  });

  it('refuses choices of a profile the file does not carry, and keeps what was there', async () => {
    const put = await send('PUT', '/api/import-choices', { url: SHEET_URL, ...CHOICES });
    expect(put.status).toBe(200);
    const res = await send(
      'POST',
      '/api/import',
      backup([{ profile_id: 7, sheet_id: 'example-stray', tab: '0' }])
    );
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({
      error: 'importChoices[0].profile_id references missing id 7',
    });
    expect(await choicesOf(CURRENT)).toEqual({
      sheet_id: 'example-backup-choices',
      tab: '0',
      ...CHOICES,
      check_reason: null,
    });
  });
});
