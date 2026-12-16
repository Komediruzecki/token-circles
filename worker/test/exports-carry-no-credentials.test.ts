/**
 * No password, token or code hash, no TOTP secret and no passkey key leaves the database through an
 * export, because no export needs one. The paths a person or an agent can take a copy of their data
 * by: the full backup (GET /api/export), each kind of row on its own as CSV or JSON, the snapshot
 * the MCP server hands out as a download link, and every MCP tool an API token can call.
 *
 * The account holds every kind of credential the app keeps (helpers/account-access.ts), plus an
 * unsubscribe token, a Stripe customer id and a household invite. The test reads their stored
 * values back from D1, so a new hash column joins the check when it gets a value.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { EXPORT_KINDS } from '../../shared/exportColumns';
import { seedAccount, type SeededAccount } from './helpers/account-access';

const USER_ID = 99100;
const HOUSEHOLD_ID = 99150;
const ADDRESS = 'exports-no-credentials@example.com';

/** Columns that hold a credential, or a value only the server may know. */
const SECRET_COLUMNS: Array<[table: string, column: string, owner: string]> = [
  ['users', 'password_hash', 'id'],
  ['users', 'unsubscribe_token', 'id'],
  ['users', 'stripe_customer_id', 'id'],
  ['api_tokens', 'token_hash', 'user_id'],
  ['totp_credentials', 'secret_enc', 'user_id'],
  ['recovery_codes', 'code_hash', 'user_id'],
  ['login_codes', 'code_hash', 'user_id'],
  ['login_codes', 'handle_hash', 'user_id'],
  ['password_resets', 'token_hash', 'user_id'],
  ['email_verifications', 'token_hash', 'user_id'],
  ['webauthn_credentials', 'public_key', 'user_id'],
  ['household_invites', 'token_hash', 'invited_by'],
];

let seeded: SeededAccount;
/** Every stored secret value of the account, and the secrets it was handed in the clear. */
const secrets: string[] = [];

beforeAll(async () => {
  seeded = await seedAccount(USER_ID, ADDRESS, 1);
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE users SET unsubscribe_token = 'unsubscribe-token-99100', stripe_customer_id = 'cus_Test99100' WHERE id = ?"
    ).bind(USER_ID),
    env.DB.prepare("INSERT INTO households (id, name, created_by) VALUES (?, 'Flat', ?)").bind(
      HOUSEHOLD_ID,
      USER_ID
    ),
    env.DB.prepare(
      "INSERT INTO household_members (household_id, user_id, role) VALUES (?, ?, 'owner')"
    ).bind(HOUSEHOLD_ID, USER_ID),
    env.DB.prepare(
      "INSERT INTO household_invites (household_id, invited_email, token_hash, invited_by, expires_at) VALUES (?, 'flatmate@example.com', 'invite-hash-99100', ?, datetime('now', '+7 days'))"
    ).bind(HOUSEHOLD_ID, USER_ID),
  ]);

  for (const [table, column, owner] of SECRET_COLUMNS) {
    const { results } = await env.DB.prepare(
      `SELECT ${column} AS value FROM ${table} WHERE ${owner} = ? AND ${column} IS NOT NULL`
    )
      .bind(USER_ID)
      .all<{ value: string }>();
    for (const row of results) if (String(row.value).length > 0) secrets.push(String(row.value));
  }
  const sessionToken = seeded.session.slice(seeded.session.indexOf('=') + 1);
  secrets.push(seeded.apiToken, seeded.totpSecret, sessionToken);
});

/** What must never show up in an export: a secret's value, or the name of its column. */
function leaks(body: string): string[] {
  const found = secrets
    .filter((secret) => body.includes(secret))
    .map((secret) => `value ${secret.slice(0, 12)}...`);
  for (const [, column] of SECRET_COLUMNS)
    if (body.includes(column)) found.push(`column ${column}`);
  return found;
}

function get(path: string): Promise<Response> {
  return SELF.fetch(`https://example.com${path}`, { headers: { Cookie: seeded.session } });
}

async function mcp(
  method: string,
  params?: unknown
): Promise<{ result?: unknown; error?: unknown }> {
  const res = await SELF.fetch('https://example.com/mcp', {
    method: 'POST',
    headers: { Authorization: `Bearer ${seeded.apiToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { result?: unknown; error?: unknown };
}

describe('exports carry no credentials', () => {
  it('seeds a value for every secret column, so the check below has something to find', () => {
    // 12 columns; handle_hash stays empty for a code that was mailed without a link handle.
    expect(secrets.length).toBeGreaterThanOrEqual(SECRET_COLUMNS.length - 1 + 3);
  });

  it('keeps them out of the full backup', async () => {
    const res = await get('/api/export');
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('Groceries');
    expect(leaks(body)).toEqual([]);
  });

  it.each(EXPORT_KINDS.flatMap((kind) => [`${kind}?format=csv`, `${kind}?format=json`]))(
    'keeps them out of the %s export',
    async (query) => {
      const res = await get(`/api/export/${query}`);
      expect(res.status).toBe(200);
      expect(leaks(await res.text())).toEqual([]);
    }
  );

  it("keeps them out of the MCP server's snapshot download", async () => {
    const reply = await mcp('tools/call', { name: 'export_snapshot', arguments: {} });
    const text = (reply.result as { content: Array<{ text: string }> }).content[0]!.text;
    const { downloadUrl } = JSON.parse(text) as { downloadUrl: string };
    const res = await SELF.fetch(downloadUrl);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('Groceries');
    expect(leaks(body)).toEqual([]);
  });

  it('keeps them out of every MCP tool an API token can call', async () => {
    const list = await mcp('tools/list');
    const tools = (list.result as { tools: Array<{ name: string }> }).tools.map(
      (tool) => tool.name
    );
    expect(tools).toContain('whoami');
    // The token reaches the account: the sweep below reads real answers, not only refusals.
    expect(JSON.stringify(await mcp('tools/call', { name: 'whoami', arguments: {} }))).toContain(
      ADDRESS
    );
    for (const name of tools) {
      // Called with no arguments by a read-only token: read tools answer, write tools are refused
      // before they change anything. Either way the reply must not carry a credential.
      const reply = await mcp('tools/call', { name, arguments: {} });
      expect(leaks(JSON.stringify(reply)), name).toEqual([]);
    }
  });
});
