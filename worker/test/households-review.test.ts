/**
 * Review of the households feature: transfer halves that outlive their partner, accounts with more
 * than fifty profiles, reversals that race, and what a refused single-half edit tells the person.
 *
 * Every name, address and amount here is invented.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/auth';
import { dbWithStep, realDb, withDb } from './helpers/racing-db';

const PASSWORD = 'correct horse battery staple';
const OWNER = { id: 9800, email: 'owner-review@example.com', profile: 98001 };
const MEMBER = { id: 9801, email: 'member-review@example.com', profile: 98011 };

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
  opts?: { body?: unknown; profileId?: number; profileIds?: number[] }
) {
  const headers: Record<string, string> = { Cookie: cookie };
  if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts?.profileId !== undefined) headers['X-Profile-Id'] = String(opts.profileId);
  if (opts?.profileIds !== undefined) headers['X-Profile-Ids'] = JSON.stringify(opts.profileIds);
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

/** The owner's household, with the member's own profile shared into it for reading and writing. */
async function sharedHousehold() {
  const ownerCookie = await signIn(OWNER.email);
  const memberCookie = await signIn(MEMBER.email);
  const created = await req(ownerCookie, 'POST', '/api/households', { body: { name: 'Flat 4' } });
  expect(created.status).toBe(201);
  const householdId = ((await created.json()) as { id: number }).id;
  const invite = await req(ownerCookie, 'POST', `/api/households/${householdId}/invites`, {
    body: { email: MEMBER.email, role: 'member' },
  });
  expect(invite.status).toBe(201);
  const token = ((await invite.json()) as { token: string }).token;
  expect(
    (await req(memberCookie, 'POST', '/api/households/invites/accept', { body: { token } })).status
  ).toBe(200);
  expect(
    (
      await req(memberCookie, 'PUT', `/api/profiles/${MEMBER.profile}/visibility`, {
        body: { visibility: 'household_shared', household_id: householdId },
      })
    ).status
  ).toBe(200);
  const ownerAccount = await createAccount(ownerCookie, OWNER.profile, 'Owner Giro');
  const memberAccount = await createAccount(memberCookie, MEMBER.profile, 'Member Giro');
  return { ownerCookie, memberCookie, householdId, ownerAccount, memberAccount };
}

async function recordTransfer(
  cookie: string,
  fromAccount: number,
  toAccount: number,
  amount = 100
): Promise<{ transfer_group_id: string; from_transaction_id: number; to_transaction_id: number }> {
  const res = await req(cookie, 'POST', '/api/transfers/cross-profile', {
    body: {
      from_profile_id: OWNER.profile,
      from_account_id: fromAccount,
      to_profile_id: MEMBER.profile,
      to_account_id: toAccount,
      amount,
      date: '2026-05-04',
      role: 'borrowed',
      description: 'Deposit share',
    },
  });
  expect(res.status).toBe(201);
  return (await res.json()) as {
    transfer_group_id: string;
    from_transaction_id: number;
    to_transaction_id: number;
  };
}

/** `count` more empty profiles for the owner, named Spare 1 to Spare `count`. */
async function addSpareProfiles(count: number) {
  await env.DB.batch(
    Array.from({ length: count }, (_, i) =>
      env.DB.prepare(
        "INSERT INTO profiles (id, user_id, name, visibility) VALUES (?, ?, ?, 'private')"
      ).bind(98100 + i, OWNER.id, `Spare ${i + 1}`)
    )
  );
}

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
  for (const u of [OWNER, MEMBER]) {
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

describe('a backup restore and the other half of a transfer', () => {
  it('unlinks the half in another person profile, as clearing a profile does', async () => {
    const { ownerCookie, memberCookie, ownerAccount, memberAccount } = await sharedHousehold();
    const transfer = await recordTransfer(ownerCookie, ownerAccount, memberAccount);

    const backup = await (await req(ownerCookie, 'GET', '/api/export')).json();
    const restored = await req(ownerCookie, 'POST', '/api/import', { body: backup });
    expect(restored.status).toBe(200);

    // The owner's old profile, and its half, are gone. The member's half must not keep pointing
    // at a group nobody can see or reverse from the app.
    const memberHalf = await env.DB.prepare(
      'SELECT transfer_group_id, transfer_role FROM transactions WHERE id = ?'
    )
      .bind(transfer.to_transaction_id)
      .first<{ transfer_group_id: string | null; transfer_role: string | null }>();
    expect(memberHalf).toEqual({ transfer_group_id: null, transfer_role: null });

    // So the member can delete it like any other transaction.
    const del = await req(
      memberCookie,
      'DELETE',
      `/api/transactions/${transfer.to_transaction_id}`,
      {
        profileId: MEMBER.profile,
      }
    );
    expect(del.status).toBe(200);
  });

  it('keeps a transfer between two of the person own profiles, under a new group id', async () => {
    const ownerCookie = await signIn(OWNER.email);
    const second = await req(ownerCookie, 'POST', '/api/profiles', { body: { name: 'Savings' } });
    expect(second.status).toBe(201);
    const secondId = ((await second.json()) as { id: number }).id;
    const fromAccount = await createAccount(ownerCookie, OWNER.profile, 'Owner Giro');
    const toAccount = await createAccount(ownerCookie, secondId, 'Owner Savings');
    const created = await req(ownerCookie, 'POST', '/api/transfers/cross-profile', {
      body: {
        from_profile_id: OWNER.profile,
        from_account_id: fromAccount,
        to_profile_id: secondId,
        to_account_id: toAccount,
        amount: 60,
        date: '2026-05-06',
        role: 'standard',
      },
    });
    expect(created.status).toBe(201);
    const oldGroup = ((await created.json()) as { transfer_group_id: string }).transfer_group_id;

    const backup = await (await req(ownerCookie, 'GET', '/api/export')).json();
    expect((await req(ownerCookie, 'POST', '/api/import', { body: backup })).status).toBe(200);

    const halves = await env.DB.prepare(
      `SELECT t.type, t.transfer_group_id FROM transactions t
         JOIN profiles p ON p.id = t.profile_id
        WHERE p.user_id = ? AND t.transfer_group_id IS NOT NULL
        ORDER BY t.type`
    )
      .bind(OWNER.id)
      .all<{ type: string; transfer_group_id: string }>();
    expect(halves.results.map((h) => h.type)).toEqual(['expense', 'income']);
    expect(halves.results[0]!.transfer_group_id).toBe(halves.results[1]!.transfer_group_id);
    expect(halves.results[0]!.transfer_group_id).not.toBe(oldGroup);
  });

  it('replaces more than fifty profiles in one restore', async () => {
    // D1 refuses a statement that binds more than 100 variables. An unlink that bound every
    // profile id twice failed the restore at its last step from the 51st profile on.
    const ownerCookie = await signIn(OWNER.email);
    await addSpareProfiles(59);

    const backup = await (await req(ownerCookie, 'GET', '/api/export')).json();
    const restored = await req(ownerCookie, 'POST', '/api/import', { body: backup });
    expect(restored.status).toBe(200);
    const owned = await env.DB.prepare('SELECT COUNT(*) AS n FROM profiles WHERE user_id = ?')
      .bind(OWNER.id)
      .first<{ n: number }>();
    expect(owned?.n).toBe(60);
  });
});

describe('deleting a sign-in account', () => {
  it('works for an account with more than fifty profiles', async () => {
    const ownerCookie = await signIn(OWNER.email);
    await addSpareProfiles(59);

    const deleted = await req(ownerCookie, 'DELETE', '/api/account', {
      body: { confirm: 'delete' },
    });
    expect(deleted.status).toBe(200);
    const owned = await env.DB.prepare('SELECT COUNT(*) AS n FROM profiles WHERE user_id = ?')
      .bind(OWNER.id)
      .first<{ n: number }>();
    expect(owned?.n).toBe(0);
  });
});

describe('two reversals of the same transfer', () => {
  it('move the balances back once, and the one that loses says so', async () => {
    const { ownerCookie, ownerAccount, memberAccount } = await sharedHousehold();
    const transfer = await recordTransfer(ownerCookie, ownerAccount, memberAccount, 100);
    const path = `/api/transfers/cross-profile/${transfer.transfer_group_id}`;

    // A second tab reverses the same transfer right after the first one has read both halves
    // and before it writes.
    let second: { status: number; body: unknown } | undefined;
    const racing = dbWithStep(
      realDb,
      /FROM transactions\s+WHERE transfer_group_id = \?/,
      async () => {
        const res = await req(ownerCookie, 'DELETE', path);
        second = { status: res.status, body: await res.json() };
      }
    );
    const first = await withDb(racing.db, () => req(ownerCookie, 'DELETE', path));
    expect(racing.ran()).toBe(true);

    expect(second?.status).toBe(200);
    expect(first.status).toBe(409);
    const balances = await env.DB.prepare(
      'SELECT balance FROM accounts WHERE id IN (?, ?) ORDER BY id'
    )
      .bind(ownerAccount, memberAccount)
      .all<{ balance: number }>();
    expect(balances.results.map((row) => row.balance)).toEqual([1000, 1000]);
    const left = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM transactions WHERE transfer_group_id = ?'
    )
      .bind(transfer.transfer_group_id)
      .first<{ n: number }>();
    expect(left?.n).toBe(0);
  });
});

describe('what a refused edit of one half says', () => {
  it('names the place in the app, not an API path', async () => {
    const { ownerCookie, ownerAccount, memberAccount } = await sharedHousehold();
    const transfer = await recordTransfer(ownerCookie, ownerAccount, memberAccount);

    const del = await req(
      ownerCookie,
      'DELETE',
      `/api/transactions/${transfer.from_transaction_id}`,
      {
        profileId: OWNER.profile,
      }
    );
    expect(del.status).toBe(409);
    const { error } = (await del.json()) as { error: string };
    expect(error).not.toMatch(/\/api\//);
    expect(error).not.toMatch(/:groupId/);
    expect(error).toContain('Who owes whom');
  });
});
