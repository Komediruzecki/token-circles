/**
 * An import cell that is an instant with an offset (2026-12-19T23:30:00Z) is dated the day it
 * falls on in the importing person's zone (shared/importDate.ts), as the app dates it in the
 * device's zone: the same day in both runtimes (frontend importInstantCells.test.ts imports these
 * rows in the app). The Worker's clock is UTC, which dated it the day before in Zagreb after
 * midnight and on Kiritimati for fourteen hours of the day. Invented rows only.
 */
import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runScheduledSheetSyncs } from '../src/import-sync';
import { sessionCookie } from './helpers/session';

const USER = 8481;
const PROFILE = 84810;
const ZAGREB = 'Europe/Zagreb';
const KIRITIMATI = 'Pacific/Kiritimati';

const ROWS = [
  { date: '2026-12-19T11:30:00Z', description: 'Example coffee', amount: '-3.50' },
  { date: '2026-12-19T23:30:00Z', description: 'Example bakery', amount: '-6.20' },
];

let cookie = '';

beforeEach(async () => {
  for (const t of ['transactions', 'transaction_sources', 'import_logs', 'import_sources']) {
    await env.DB.prepare(`DELETE FROM ${t} WHERE profile_id = ?`).bind(PROFILE).run();
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM accounts WHERE profile_id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM categories WHERE profile_id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM profiles WHERE id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER),
  ]);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan, email_verified) VALUES (?, 'instant-cells@example.com', 'password', 1, 'advanced', 1)"
    ).bind(USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Main')").bind(
      PROFILE,
      USER
    ),
  ]);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function importRows(zone: string): Promise<{ imported: number; duplicates: number }> {
  const res = await SELF.fetch('https://example.com/api/import/execute', {
    method: 'POST',
    headers: {
      Cookie: cookie,
      'Content-Type': 'application/json',
      'X-Profile-Id': String(PROFILE),
      'X-Time-Zone': zone,
    },
    body: JSON.stringify({
      rows: ROWS,
      mapping: { date: 'date', description: 'description', amount: 'amount' },
      dry_run: false,
    }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { imported: number; duplicates: number };
}

async function storedDates(): Promise<string[]> {
  const { results } = await env.DB.prepare(
    'SELECT date, description FROM transactions WHERE profile_id = ? ORDER BY date, description'
  )
    .bind(PROFILE)
    .all<{ date: string; description: string }>();
  return results.map((t) => `${t.date} ${t.description}`);
}

describe('an instant in an imported file, on the Worker', () => {
  it('is the day it falls on in Zagreb, and the same file again imports nothing', async () => {
    expect((await importRows(ZAGREB)).imported).toBe(2);
    expect(await storedDates()).toEqual(['2026-12-19 Example coffee', '2026-12-20 Example bakery']);
    expect(await importRows(ZAGREB)).toMatchObject({ imported: 0, duplicates: 2 });
  });

  it('is the day it falls on on Kiritimati, and the same file again imports nothing', async () => {
    expect((await importRows(KIRITIMATI)).imported).toBe(2);
    expect(await storedDates()).toEqual(['2026-12-20 Example bakery', '2026-12-20 Example coffee']);
    expect(await importRows(KIRITIMATI)).toMatchObject({ imported: 0, duplicates: 2 });
  });

  it("is the day it falls on in the sheet owner's zone, for the daily sync", async () => {
    await env.DB.prepare('UPDATE users SET time_zone = ? WHERE id = ?')
      .bind(KIRITIMATI, USER)
      .run();
    const csv = ['Date,Description,Amount', '2026-12-19T11:30:00Z,Example coffee,-3.50'].join('\n');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(csv, { headers: { 'Content-Type': 'text/csv' } }))
    );
    await env.DB.prepare(
      `INSERT INTO import_sources (profile_id, kind, label, config, mapping, schedule)
       VALUES (?, 'google_sheet', 'Example sheet', ?, ?, 'daily')`
    )
      .bind(
        PROFILE,
        JSON.stringify({ url: 'https://docs.google.com/spreadsheets/d/INSTANT/edit' }),
        JSON.stringify({ date: 'Date', description: 'Description', amount: 'Amount' })
      )
      .run();

    await runScheduledSheetSyncs('0 8 * * *', env);

    expect(await storedDates()).toEqual(['2026-12-20 Example coffee']);
  });
});
