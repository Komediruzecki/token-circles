// A household member restores a backup whose receipt is an HTML page typed text/html, on a profile
// shared with the household, and another member opens its file. The file is never answered as a
// page: it keeps its bytes, typed application/octet-stream, and goes out as an attachment with
// nosniff and a sandbox policy (shared/receiptFiles.ts, routes/receipts.ts, index.ts).
//
// From the review's probe sec-receipt-restore-type.test.ts (20 December 2026), with one change:
// its last assertion, that the served body holds no <script>, is replaced by the headers that
// keep the kept bytes from ever running. The restore keeps a file's bytes (maff, 21 December).
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { sessionCookie } from './helpers/session';
import type { BackupData } from '../src/backup';

const ATTACKER = 9100;
const VICTIM = 9101;
const HOUSEHOLD = 9300;
const HTML = '<!doctype html><script>parent.postMessage(document.cookie,"*")</script>';

async function as(cookie: string, path: string, init: RequestInit = {}, profile?: number) {
  return SELF.fetch(`https://example.com${path}`, {
    ...init,
    headers: {
      Cookie: cookie,
      ...(profile !== undefined ? { 'X-Profile-Id': String(profile) } : {}),
      ...(init.headers || {}),
    },
  });
}

beforeEach(async () => {
  for (const t of [
    'receipts',
    'household_members',
    'household_invites',
    'transactions',
    'categories',
    'accounts',
    'settings',
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
  await env.DB.prepare('UPDATE profiles SET household_id = NULL').run();
  await env.DB.prepare('DELETE FROM households').run();
  await env.DB.prepare('DELETE FROM profiles WHERE user_id IN (?, ?)').bind(ATTACKER, VICTIM).run();
  await env.DB.prepare('DELETE FROM users WHERE id IN (?, ?)').bind(ATTACKER, VICTIM).run();
  await env.DB.prepare('DELETE FROM rate_limits').run();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, email_verified, token_version) VALUES (?, 'a@example.test', 'password', 1, 1)"
    ).bind(ATTACKER),
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, email_verified, token_version) VALUES (?, 'v@example.test', 'password', 1, 1)"
    ).bind(VICTIM),
    env.DB.prepare("INSERT INTO households (id, name, created_by) VALUES (?, 'Home', ?)").bind(
      HOUSEHOLD,
      VICTIM
    ),
    env.DB.prepare(
      "INSERT INTO household_members (household_id, user_id, role) VALUES (?, ?, 'owner')"
    ).bind(HOUSEHOLD, VICTIM),
    env.DB.prepare(
      "INSERT INTO household_members (household_id, user_id, role) VALUES (?, ?, 'member')"
    ).bind(HOUSEHOLD, ATTACKER),
    env.DB.prepare(
      "INSERT INTO profiles (id, name, user_id, visibility, household_id) VALUES (9200, 'Shared', ?, 'household_view', ?)"
    ).bind(ATTACKER, HOUSEHOLD),
    env.DB.prepare("INSERT INTO profiles (id, name, user_id) VALUES (9201, 'Mine', ?)").bind(
      VICTIM
    ),
  ]);
});

describe('sec probe: receipt content type through restore', () => {
  it('a household member restores an HTML "receipt" that another member is served as text/html', async () => {
    const attacker = await sessionCookie(ATTACKER);
    const victim = await sessionCookie(VICTIM);

    const exported = await as(attacker, '/api/export');
    expect(exported.status).toBe(200);
    const backup = (await exported.json()) as BackupData;
    expect(backup.profiles).toHaveLength(1);
    const pid = Number(backup.profiles[0]!.id);

    backup.receipts.push({
      id: 1,
      transaction_id: null,
      filename: 'x',
      original_name: 'statement.html',
      file_type: 'text/html',
      file_size: HTML.length,
      storage_path: 'x',
      profile_id: pid,
    } as never);
    backup.receiptFiles.push({ receipt_id: 1, content_type: 'text/html', data_base64: btoa(HTML) });

    const restored = await as(attacker, '/api/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(backup),
    });
    expect(restored.status, await restored.clone().text()).toBe(200);

    const after = await env.DB.prepare(
      'SELECT id, visibility, household_id FROM profiles WHERE user_id = ?'
    )
      .bind(ATTACKER)
      .first<{ id: number; visibility: string; household_id: number }>();
    // Restore re-links the sharing, so the victim reaches the restored profile.
    expect(after).toMatchObject({ visibility: 'household_view', household_id: HOUSEHOLD });
    const receipt = await env.DB.prepare('SELECT id, file_type FROM receipts WHERE profile_id = ?')
      .bind(after!.id)
      .first<{ id: number; file_type: string }>();
    // SHOULD: restore refuses or rewrites a type outside RECEIPT_ALLOWED_TYPES.
    expect.soft(receipt?.file_type, 'stored receipt type').not.toBe('text/html');

    const served = await as(victim, `/api/receipts/${receipt!.id}/file`, {}, after!.id);
    expect(served.status).toBe(200);
    // SHOULD: never answered as HTML to anyone.
    expect
      .soft(served.headers.get('Content-Type'), 'served Content-Type')
      .not.toMatch(/text\/html/);
    expect(served.headers.get('Content-Type'), 'served Content-Type').toBe(
      'application/octet-stream'
    );
    expect(served.headers.get('Content-Disposition'), 'served Content-Disposition').toMatch(
      /^attachment; filename="statement\.html"; filename\*=UTF-8''statement\.html$/
    );
    expect(served.headers.get('X-Content-Type-Options'), 'nosniff').toBe('nosniff');
    const csp = (served.headers.get('Content-Security-Policy') ?? '')
      .split(';')
      .map((d) => d.trim());
    expect(csp, 'served Content-Security-Policy').toContain('sandbox');
    // The bytes are kept as they were.
    expect(await served.text(), 'served body').toBe(HTML);
  });
});
