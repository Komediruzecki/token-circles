/**
 * PATCH /api/transactions/:id/reconcile sets the state it is sent, so sending it twice changes
 * nothing.
 *
 * It used to flip the row's reconciled mark. A write the app sends again after an answer that
 * never came (the first may have landed) then undid itself: the Transactions form's "mark
 * reconciled" came back unmarked. The app now sends `{ reconciled: true | false }`; a request with
 * no body still flips the mark, for an older app or a script.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

import { sessionCookie } from './helpers/session';

const USER = 9871;
const PROFILE = 98710;
const ROW = 987101;

let cookie = '';

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM profiles WHERE id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER),
  ]);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version) VALUES (?, 'reconcile-sample@example.com', 'password', 1)"
    ).bind(USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Sample')").bind(
      PROFILE,
      USER
    ),
    env.DB.prepare(
      "INSERT INTO transactions (id, profile_id, description, amount, date, type, currency) VALUES (?, ?, 'Sample corner shop', 12.5, '2026-12-18', 'expense', 'EUR')"
    ).bind(ROW, PROFILE),
  ]);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0];
});

function reconcile(body?: unknown): Promise<Response> {
  return SELF.fetch(`https://example.com/api/transactions/${ROW}/reconcile`, {
    method: 'PATCH',
    headers: {
      Cookie: cookie,
      'Content-Type': 'application/json',
      'X-Profile-Id': String(PROFILE),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function stored(): Promise<{ reconciled: number | null; reconciled_at: string | null }> {
  const row = await env.DB.prepare(
    'SELECT reconciled, reconciled_at FROM transactions WHERE id = ?'
  )
    .bind(ROW)
    .first<{ reconciled: number | null; reconciled_at: string | null }>();
  return row ?? { reconciled: null, reconciled_at: null };
}

describe('the reconciled mark, sent as a state', () => {
  it('stays set when the same request comes twice', async () => {
    expect((await reconcile({ reconciled: true })).status).toBe(200);
    const first = await stored();
    expect(first.reconciled).toBe(1);

    const again = await reconcile({ reconciled: true });
    expect(again.status).toBe(200);
    expect(((await again.json()) as { reconciled: number }).reconciled).toBe(1);
    const second = await stored();
    expect(second.reconciled).toBe(1);
    expect(second.reconciled_at).toBe(first.reconciled_at);
  });

  it('clears it when sent false, twice or not', async () => {
    await reconcile({ reconciled: true });
    await reconcile({ reconciled: false });
    await reconcile({ reconciled: false });
    expect(await stored()).toEqual({ reconciled: 0, reconciled_at: null });
  });

  it('still flips it with no body, as an older app sends it', async () => {
    await reconcile();
    expect((await stored()).reconciled).toBe(1);
    await reconcile();
    expect((await stored()).reconciled).toBe(0);
  });

  it('refuses a state that is not one, under its field', async () => {
    const res = await reconcile({ reconciled: 'sometimes' });
    expect(res.status).toBe(400);
    expect((await stored()).reconciled ?? 0).toBe(0);
  });
});
