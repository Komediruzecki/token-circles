/**
 * A receipt is shown only as a photo or a PDF (shared/receiptFiles.ts). A restore keeps each file
 * with its bytes, typed as what those bytes are, whatever type and name the backup gives it, and
 * both file routes answer only the five receipt types as themselves: anything else goes out as a
 * download. Every answer carries nosniff, a sandbox policy and a file name that cannot break the
 * header.
 *
 * Invented names and bytes only.
 */
import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sessionCookie } from './helpers/session';
import type { BackupData, RestoreSummary } from '../src/backup';

const USER = 9500;
const PROFILE = 9510;
const TRANSACTION = 95101;

const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  ),
  (ch) => ch.charCodeAt(0)
);
const PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj << >> endobj\n%%EOF\n');
const HTML = new TextEncoder().encode('<!doctype html><script>parent.marker = 1</script>');
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

let cookie = '';

async function clean(): Promise<void> {
  const profiles = await env.DB.prepare('SELECT id FROM profiles WHERE user_id = ?')
    .bind(USER)
    .all<{ id: number }>();
  const ids = [PROFILE, ...profiles.results.map((row) => row.id)];
  const keys = await env.DB.prepare(
    `SELECT storage_path FROM receipts WHERE profile_id IN (${ids.map(() => '?').join(',')})`
  )
    .bind(...ids)
    .all<{ storage_path: string }>();
  if (keys.results.length > 0) await env.RECEIPTS.delete(keys.results.map((r) => r.storage_path));
  for (const table of ['receipts', 'transactions', 'categories', 'accounts', 'settings']) {
    await env.DB.prepare(
      `DELETE FROM ${table} WHERE profile_id IN (${ids.map(() => '?').join(',')})`
    )
      .bind(...ids)
      .run();
  }
  await env.DB.prepare('DELETE FROM profiles WHERE user_id = ?').bind(USER).run();
  await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER).run();
  await env.DB.prepare('DELETE FROM rate_limits').run();
}

beforeEach(async () => {
  await clean();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan) VALUES (?, 'receipt-files@example.test', 'password', 1, 'basic')"
    ).bind(USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Home')").bind(
      PROFILE,
      USER
    ),
    env.DB.prepare(
      "INSERT INTO transactions (id, profile_id, description, amount, type, date) VALUES (?, ?, 'Hardware store', 18.4, 'expense', '2026-11-03')"
    ).bind(TRANSACTION, PROFILE),
  ]);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
});

afterEach(clean);

const get = (path: string, profile = PROFILE) =>
  SELF.fetch(`https://example.com${path}`, {
    headers: { Cookie: cookie, 'X-Profile-Id': String(profile) },
  });

interface FileInBackup {
  name: unknown;
  type: unknown;
  bytes: Uint8Array;
}

/** Restores this account's own export with `files` as its receipts. */
async function restoreWith(
  files: FileInBackup[]
): Promise<{ summary: RestoreSummary; profileId: number }> {
  const exported = await get('/api/export');
  expect(exported.status).toBe(200);
  const backup = (await exported.json()) as BackupData;
  const pid = Number(backup.profiles[0]!.id);
  files.forEach((file, index) => {
    backup.receipts.push({
      id: index + 1,
      transaction_id: null,
      filename: 'x',
      original_name: file.name,
      file_type: file.type,
      file_size: file.bytes.length,
      storage_path: 'x',
      profile_id: pid,
    } as never);
    backup.receiptFiles.push({
      receipt_id: index + 1,
      content_type: file.type,
      data_base64: b64(file.bytes),
    } as never);
  });
  const res = await SELF.fetch('https://example.com/api/import', {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(backup),
  });
  expect(res.status, await res.clone().text()).toBe(200);
  const summary = (await res.json()) as RestoreSummary;
  return { summary, profileId: summary.first_profile_id };
}

const stored = (profileId: number) =>
  env.DB.prepare(
    'SELECT id, filename, original_name, file_type, file_size FROM receipts WHERE profile_id = ? ORDER BY original_name'
  )
    .bind(profileId)
    .all<{
      id: number;
      filename: string;
      original_name: string;
      file_type: string;
      file_size: number;
    }>()
    .then((result) => result.results);

function expectGuarded(res: Response): void {
  expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
  const csp = (res.headers.get('Content-Security-Policy') ?? '').split(';').map((d) => d.trim());
  expect(csp).toContain('sandbox');
  expect(csp).toContain("default-src 'none'");
  expect(res.headers.get('Content-Disposition')).toMatch(
    /^(inline|attachment); filename="[\x20-\x21\x23-\x7e]*"; filename\*=UTF-8''[A-Za-z0-9%!#$&+\-.^_`|~]+$/
  );
}

describe('a restored receipt file', () => {
  it('is kept as what its bytes are, and bytes that are no receipt type only as a download', async () => {
    const { summary, profileId } = await restoreWith([
      { name: 'a-photo.html', type: 'text/html', bytes: PNG },
      { name: 'b-page.png', type: 'image/png', bytes: HTML },
      { name: 'c-scan', type: '', bytes: PDF },
      { name: 'd-page.html', type: 'text/html', bytes: HTML },
    ]);

    const rows = await stored(profileId);
    expect(rows.map((r) => [r.original_name, r.file_type, r.file_size])).toEqual([
      ['a-photo.html', 'image/png', PNG.length],
      ['b-page.png', 'application/octet-stream', HTML.length],
      ['c-scan', 'application/pdf', PDF.length],
      ['d-page.html', 'application/octet-stream', HTML.length],
    ]);
    expect(rows.map((r) => r.filename.split('.').pop())).toEqual(['png', 'bin', 'pdf', 'bin']);
    // Every file came back with its bytes.
    expect(summary.receipts_without_file).toEqual([]);

    const photo = await get(`/api/receipts/${rows[0]!.id}/file`, profileId);
    expect(photo.headers.get('Content-Type')).toBe('image/png');
    expect(photo.headers.get('Content-Disposition')).toMatch(/^inline;/);
    expect(new Uint8Array(await photo.arrayBuffer())).toEqual(PNG);
    expectGuarded(photo);

    for (const row of [rows[1]!, rows[3]!]) {
      const page = await get(`/api/receipts/${row.id}/file`, profileId);
      expect(page.status).toBe(200);
      expect(page.headers.get('Content-Type')).toBe('application/octet-stream');
      expect(page.headers.get('Content-Disposition')).toMatch(/^attachment;/);
      expect(new Uint8Array(await page.arrayBuffer())).toEqual(HTML);
      expectGuarded(page);
    }
  });

  it('with no bytes comes back empty, and the answer names it', async () => {
    const { summary, profileId } = await restoreWith([
      { name: 'blank.png', type: 'image/png', bytes: new Uint8Array(0) },
      { name: 'lunch.png', type: 'image/png', bytes: PNG },
    ]);
    expect(summary.receipts_without_file).toEqual(['blank.png']);
    const rows = await stored(profileId);
    expect(rows.map((r) => [r.original_name, r.file_type, r.file_size])).toEqual([
      ['blank.png', 'application/octet-stream', 0],
      ['lunch.png', 'image/png', PNG.length],
    ]);
  });

  it('keeps no path, line break, quote or text-reversing mark of its name', async () => {
    const { profileId } = await restoreWith([
      { name: '../../x/inv"oice\r\n\u202Egpj.exe', type: 'image/png', bytes: PNG },
      { name: '\r\n', type: 'image/png', bytes: PNG },
      { name: 42, type: 'image/png', bytes: PNG },
    ]);
    const names = (await stored(profileId)).map((r) => r.original_name).sort();
    expect(names).toEqual(['invoicegpj.exe', 'receipt', 'receipt']);
  });
});

describe('the receipt file routes', () => {
  /** A receipt row and its object as an earlier restore could have left them. */
  async function existing(name: string, type: string, bytes: Uint8Array): Promise<number> {
    const key = `${PROFILE}/${crypto.randomUUID()}.bin`;
    await env.RECEIPTS.put(key, bytes, { httpMetadata: { contentType: type } });
    const res = await env.DB.prepare(
      `INSERT INTO receipts (transaction_id, filename, original_name, file_type, file_size, storage_path, profile_id)
       VALUES (NULL, ?, ?, ?, ?, ?, ?)`
    )
      .bind(key, name, type, bytes.length, key, PROFILE)
      .run();
    return Number(res.meta.last_row_id);
  }

  const routes = async (id: number) => {
    const row = await env.DB.prepare('SELECT filename FROM receipts WHERE id = ?')
      .bind(id)
      .first<{ filename: string }>();
    return [
      await get(`/api/receipts/${id}/file`),
      await get(`/api/receipts/file/${encodeURIComponent(row!.filename)}`),
    ];
  };

  it('answer a stored type outside the five as a download, on both paths', async () => {
    for (const type of ['text/html', 'image/svg+xml', 'application/xhtml+xml', 'TEXT/HTML; x=1']) {
      const id = await existing('page.html', type, HTML);
      for (const res of await routes(id)) {
        expect(res.status).toBe(200);
        expect(res.headers.get('Content-Type')).toBe('application/octet-stream');
        expect(res.headers.get('Content-Disposition')).toBe(
          `attachment; filename="page.html"; filename*=UTF-8''page.html`
        );
        expectGuarded(res);
        await res.arrayBuffer();
      }
    }
  });

  it('answer the five as themselves, inline, with the same guards', async () => {
    const id = await existing('lunch.png', 'image/png', PNG);
    for (const res of await routes(id)) {
      expect(res.headers.get('Content-Type')).toBe('image/png');
      expect(res.headers.get('Content-Disposition')).toBe(
        `inline; filename="lunch.png"; filename*=UTF-8''lunch.png`
      );
      expectGuarded(res);
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
    }
  });

  it('name a file whose stored name would break the header with a safe one', async () => {
    const id = await existing('a"b\r\nSet-Cookie: x=1;\u202E.pdf', 'application/pdf', PDF);
    for (const res of await routes(id)) {
      expect(res.status).toBe(200);
      expect(res.headers.get('Set-Cookie')).toBeNull();
      expect(res.headers.get('Content-Disposition')).toBe(
        `inline; filename="abSet-Cookie: x=1;.pdf"; filename*=UTF-8''abSet-Cookie%3A%20x%3D1%3B.pdf`
      );
      expectGuarded(res);
      await res.arrayBuffer();
    }
  });

  it('give a name outside ASCII as UTF-8, with an ASCII stand-in', async () => {
    const id = await existing('račun-€.pdf', 'application/pdf', PDF);
    for (const res of await routes(id)) {
      expect(res.headers.get('Content-Disposition')).toBe(
        `inline; filename="ra_un-_.pdf"; filename*=UTF-8''ra%C4%8Dun-%E2%82%AC.pdf`
      );
      await res.arrayBuffer();
    }
  });
});

describe('an uploaded receipt', () => {
  it('keeps no text-reversing mark of its name', async () => {
    const form = new FormData();
    form.append('receipt', new File([PNG], 'till\u202Egnp.exe', { type: 'image/png' }));
    form.append('transaction_id', String(TRANSACTION));
    const res = await SELF.fetch('https://example.com/api/receipts/upload', {
      method: 'POST',
      headers: { Cookie: cookie, 'X-Profile-Id': String(PROFILE) },
      body: form,
    });
    expect(res.status, await res.clone().text()).toBe(201);
    expect(((await res.json()) as { original_name: string }).original_name).toBe('tillgnp.exe');
  });
});

describe('the sandbox policy', () => {
  it('is on the receipt file answers only, not on the API at large', async () => {
    const res = await get('/api/receipts');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Security-Policy')).not.toMatch(/(^|;)\s*sandbox/);
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });
});
