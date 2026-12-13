/**
 * Household decisions of 13 Dec 2026.
 *
 * Deleting every transaction in a profile, or resetting its categories, is for the profile's
 * owner only, as resetting all of its data already was. A member with write access still edits
 * and deletes one transaction at a time.
 *
 * Every name, address and amount here is invented.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/auth';

const PASSWORD = 'correct horse battery staple';
// Alice makes the household; Bob joins it and shares his profile into it.
const ALICE = { id: 9820, email: 'alice-decisions@example.com', profile: 98201 };
const BOB = { id: 9821, email: 'bob-decisions@example.com', profile: 98211 };

async function signIn(email: string): Promise<string> {
  const res = await SELF.fetch('https://api.example.com/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  expect(res.status).toBe(200);
  return res.headers.get('Set-Cookie')!.split(';')[0]!;
}

function req(
  cookie: string,
  method: string,
  path: string,
  opts?: { body?: unknown; profileId?: number }
) {
  const headers: Record<string, string> = { Cookie: cookie };
  if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts?.profileId !== undefined) headers['X-Profile-Id'] = String(opts.profileId);
  return SELF.fetch(`https://api.example.com${path}`, {
    method,
    headers,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

async function createAccount(cookie: string, profileId: number, name: string): Promise<number> {
  const res = await req(cookie, 'POST', '/api/accounts', {
    profileId,
    body: { name, type: 'giro', balance: 1000, currency: 'EUR' },
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { id: number }).id;
}

async function addTransaction(
  cookie: string,
  profileId: number,
  accountId: number,
  amount: number,
  description: string
): Promise<number> {
  const res = await req(cookie, 'POST', '/api/transactions', {
    profileId,
    body: { description, amount, type: 'expense', date: '2026-05-02', account_id: accountId },
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { id: number }).id;
}

/** Alice's household, with Bob's own profile shared into it for reading and writing. */
async function household() {
  const alice = await signIn(ALICE.email);
  const bob = await signIn(BOB.email);
  const created = await req(alice, 'POST', '/api/households', { body: { name: 'Elm Street 9' } });
  expect(created.status).toBe(201);
  const householdId = ((await created.json()) as { id: number }).id;
  const invite = await req(alice, 'POST', `/api/households/${householdId}/invites`, {
    body: { email: BOB.email, role: 'member' },
  });
  expect(invite.status).toBe(201);
  const token = ((await invite.json()) as { token: string }).token;
  expect(
    (await req(bob, 'POST', '/api/households/invites/accept', { body: { token } })).status
  ).toBe(200);
  expect(
    (
      await req(bob, 'PUT', `/api/profiles/${BOB.profile}/visibility`, {
        body: { visibility: 'household_shared', household_id: householdId },
      })
    ).status
  ).toBe(200);
  const aliceAccount = await createAccount(alice, ALICE.profile, 'Alice Giro');
  const bobAccount = await createAccount(bob, BOB.profile, 'Bob Giro');
  return { alice, bob, householdId, aliceAccount, bobAccount };
}

const balance = async (accountId: number) =>
  (
    await env.DB.prepare('SELECT balance FROM accounts WHERE id = ?')
      .bind(accountId)
      .first<{ balance: number }>()
  )?.balance;

beforeEach(async () => {
  for (const t of [
    'household_invites',
    'household_members',
    'transaction_tags',
    'transactions',
    'account_balance_history',
    'accounts',
    'categories',
    'settings',
    'auth_sessions',
    'auth_logs',
    'rate_limits',
    'user_state',
    'profiles',
    'households',
    'users',
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
  const hash = await hashPassword(PASSWORD);
  for (const u of [ALICE, BOB]) {
    await env.DB.prepare(
      "INSERT INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, ?, ?, 'password', 1, 1, 'ultimate')"
    )
      .bind(u.id, u.email, hash)
      .run();
    await env.DB.prepare(
      "INSERT INTO profiles (id, user_id, name, visibility) VALUES (?, ?, ?, 'private')"
    )
      .bind(u.profile, u.id, `Own ${u.id}`)
      .run();
  }
});

describe("deleting every transaction or resetting the categories of someone else's profile", () => {
  it('is refused to a member with write access, who is told only the owner can', async () => {
    const { alice, bob, bobAccount } = await household();
    await addTransaction(bob, BOB.profile, bobAccount, 40, 'Window cleaner');
    await addTransaction(bob, BOB.profile, bobAccount, 25, 'Bike lock');
    const custom = await req(bob, 'POST', '/api/categories', {
      profileId: BOB.profile,
      body: { name: 'Allotment', type: 'expense', color: '#2f855a' },
    });
    expect(custom.status).toBe(200);

    const wipe = await req(alice, 'DELETE', '/api/transactions', { profileId: BOB.profile });
    expect(wipe.status).toBe(403);
    expect(((await wipe.json()) as { error: string }).error).toBe(
      'Only the profile owner can delete all transactions in this profile'
    );
    const reset = await req(alice, 'DELETE', '/api/categories', { profileId: BOB.profile });
    expect(reset.status).toBe(403);
    expect(((await reset.json()) as { error: string }).error).toBe(
      'Only the profile owner can reset the categories in this profile'
    );

    const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM transactions WHERE profile_id = ?')
      .bind(BOB.profile)
      .first<{ n: number }>();
    expect(left?.n).toBe(2);
    expect(await balance(bobAccount)).toBe(935);
    const kept = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM categories WHERE profile_id = ? AND name = 'Allotment'"
    )
      .bind(BOB.profile)
      .first<{ n: number }>();
    expect(kept?.n).toBe(1);
  });

  it('is still open to the owner', async () => {
    const { bob, bobAccount } = await household();
    await addTransaction(bob, BOB.profile, bobAccount, 40, 'Window cleaner');

    expect((await req(bob, 'DELETE', '/api/transactions', { profileId: BOB.profile })).status).toBe(
      200
    );
    expect((await req(bob, 'DELETE', '/api/categories', { profileId: BOB.profile })).status).toBe(
      200
    );
    expect(await balance(bobAccount)).toBe(1000);
  });

  it('leaves the member free to edit and delete one transaction at a time', async () => {
    const { alice, bob, bobAccount } = await household();
    const one = await addTransaction(bob, BOB.profile, bobAccount, 40, 'Window cleaner');
    const two = await addTransaction(bob, BOB.profile, bobAccount, 25, 'Bike lock');

    const edit = await req(alice, 'PUT', `/api/transactions/${one}`, {
      profileId: BOB.profile,
      body: { amount: 30 },
    });
    expect(edit.status).toBe(200);
    const del = await req(alice, 'DELETE', `/api/transactions/${two}`, { profileId: BOB.profile });
    expect(del.status).toBe(200);
    expect(await balance(bobAccount)).toBe(970);
  });
});
