/**
 * accept_anchor records what the check agrees with: the drift it has when it is accepted, and the
 * rows its period counts then, so an import holds rows at it while they are all there. Accepting
 * it again records them again. Every account, date and amount is invented.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mintApiToken } from '../src/apitoken';

const USER_ID = 9670;
const PROFILE_ID = 9671;
let secret = '';
let everyday = 0;

async function call(name: string, args: Record<string, unknown> = {}): Promise<any> {
  const res = await SELF.fetch('https://api.example.com/mcp', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  return ((await res.json()) as any).result;
}

const unwrap = (r: any): any => {
  if (r?.isError) throw new Error(r.content[0].text);
  return r.structuredContent;
};

async function expense(date: string, amount: number): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO transactions (description, amount, date, type, account_id, currency, profile_id)
     VALUES ('Example row', ?, ?, 'expense', ?, 'EUR', ?)`
  )
    .bind(amount, date, everyday, PROFILE_ID)
    .run();
}

async function recorded(anchorId: number) {
  return env.DB.prepare(
    'SELECT drift_at_save, rows_at_save, rows_from, accepted_at FROM account_anchors WHERE id = ?'
  )
    .bind(anchorId)
    .first<{
      drift_at_save: number | null;
      rows_at_save: number | null;
      rows_from: string | null;
      accepted_at: string | null;
    }>();
}

beforeAll(async () => {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, 'accept-anchor@example.com', 'pbkdf2$100000$x$y', 'password', 1, 1, 'advanced')"
  )
    .bind(USER_ID)
    .run();
  await env.DB.prepare("INSERT OR IGNORE INTO profiles (id, name, user_id) VALUES (?, 'A', ?)")
    .bind(PROFILE_ID, USER_ID)
    .run();
  secret = (
    await mintApiToken(env.DB, USER_ID, {
      name: 'accept-anchor',
      scopes: ['read', 'write'],
      defaultProfileId: PROFILE_ID,
    })
  ).secret;
});

beforeEach(async () => {
  for (const table of ['transactions', 'account_anchors', 'accounts']) {
    await env.DB.prepare(`DELETE FROM ${table} WHERE profile_id = ?`).bind(PROFILE_ID).run();
  }
  everyday = (await env.DB.prepare(
    "INSERT INTO accounts (name, type, currency, balance, starting_balance, starting_date, profile_id) VALUES ('Everyday', 'giro', 'EUR', 1000, 1000, '2026-10-01', ?) RETURNING id"
  )
    .bind(PROFILE_ID)
    .first<{ id: number }>())!.id;
});

describe('accept_anchor', () => {
  it('records the drift and the rows the check agrees with, each time it is accepted', async () => {
    await expense('2026-11-10', 10.25);
    await expense('2026-11-12', 2.5);
    // 6.50 under the 987.25 the rows make: flagged.
    const saved = unwrap(
      await call('add_anchors', {
        accountId: everyday,
        anchors: [{ date: '2026-11-30', balance: 980.75 }],
        dryRun: false,
      })
    );
    const check = saved.anchors[0];
    expect(check).toMatchObject({ flagged: true, drift_at_save: -6.5 });
    expect(await recorded(check.id)).toMatchObject({ rows_at_save: 2, rows_from: '2026-10-01' });

    // A row comes in first, so the difference is 3.25 when it is accepted.
    await expense('2026-11-20', 3.25);
    const accepted = unwrap(
      await call('accept_anchor', { accountId: everyday, anchorId: check.id })
    );
    expect(accepted).toMatchObject({ accepted: true, flagged: false, drift: -3.25 });
    expect(accepted.drift_at_save).toBe(-3.25);
    const first = await recorded(check.id);
    expect(first).toMatchObject({ drift_at_save: -3.25, rows_at_save: 3, rows_from: '2026-10-01' });
    expect(first?.accepted_at).toEqual(expect.any(String));

    // Accepted again after one more row: it records them again and stays accepted from the first
    // time.
    await expense('2026-11-21', 1.5);
    const again = unwrap(await call('accept_anchor', { accountId: everyday, anchorId: check.id }));
    expect(again.drift_at_save).toBe(-1.75);
    expect(await recorded(check.id)).toMatchObject({
      drift_at_save: -1.75,
      rows_at_save: 4,
      rows_from: '2026-10-01',
      accepted_at: first?.accepted_at,
    });
  });
});
