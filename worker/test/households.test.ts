/**
 * Multi-user households, profile visibility isolation, cross-profile Borrowed /
 * Reimbursements transfers, combined household netting, and account deletion cleanup (Plan C).
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/auth';

const PASSWORD = 'correct horse battery staple';
const ALICE = { id: 9600, email: 'alice@example.com', profile: 96001 };
const BOB = { id: 9601, email: 'bob@example.com', profile: 96011 };
const CHARLIE = { id: 9602, email: 'charlie@example.com', profile: 96021 };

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

beforeEach(async () => {
  for (const t of [
    'household_invites',
    'household_members',
    'transactions',
    'accounts',
    'categories',
    'budgets',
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
  for (const u of [ALICE, BOB, CHARLIE]) {
    await env.DB.prepare(
      "INSERT INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, ?, ?, 'password', 1, 1, 'ultimate')"
    )
      .bind(u.id, u.email, hash)
      .run();
    await env.DB.prepare(
      "INSERT INTO profiles (id, user_id, name, visibility) VALUES (?, ?, ?, 'private')"
    )
      .bind(u.profile, u.id, `Personal ${u.id}`)
      .run();
  }
});

describe('multi-user households and profile visibility', () => {
  it('shares household_shared and household_summary profiles while keeping private profiles strictly isolated', async () => {
    const aliceCookie = await signIn(ALICE.email);
    const bobCookie = await signIn(BOB.email);
    const charlieCookie = await signIn(CHARLIE.email);

    // Alice creates a household.
    const hRes = await req(aliceCookie, 'POST', '/api/households', { body: { name: 'Home' } });
    expect(hRes.status).toBe(201);
    const household = (await hRes.json()) as { id: number; name: string; role: string };
    expect(household.role).toBe('owner');

    // Alice invites Bob (secretless — no raw token exposed in response).
    const invRes = await req(aliceCookie, 'POST', `/api/households/${household.id}/invites`, {
      body: { email: BOB.email, role: 'member' },
    });
    expect(invRes.status).toBe(201);
    const invite = (await invRes.json()) as { id: number; token?: string; invited_email: string };
    expect(invite.token).toBeUndefined();
    expect(invite.invited_email).toBe(BOB.email);

    // Internal hash column is still populated and non-empty.
    const storedInvite = await env.DB.prepare(
      'SELECT token_hash FROM household_invites WHERE id = ?'
    )
      .bind(invite.id)
      .first<{ token_hash: string }>();
    expect(storedInvite?.token_hash).toBeTruthy();

    // Charlie cannot probe or accept Bob's invite (404 avoids invite-id enumeration).
    const wrongUser = await req(
      charlieCookie,
      'POST',
      `/api/households/invites/${invite.id}/accept`
    );
    expect(wrongUser.status).toBe(404);

    // Bob sees the pending invite in his incoming list and accepts it.
    const incoming = (await (
      await req(bobCookie, 'GET', '/api/households/invites/incoming')
    ).json()) as Array<{ id: number; household_id: number; household_name: string }>;
    expect(incoming).toHaveLength(1);
    expect(incoming[0]).toMatchObject({
      id: invite.id,
      household_id: household.id,
      household_name: 'Home',
    });

    const acceptRes = await req(bobCookie, 'POST', `/api/households/invites/${invite.id}/accept`);
    expect(acceptRes.status).toBe(200);

    // Re-accepting fails with 409.
    const replay = await req(bobCookie, 'POST', `/api/households/invites/${invite.id}/accept`);
    expect(replay.status).toBe(409);

    // Alice creates Joint (household_shared) and Summary (household_summary) profiles.
    const jointCreate = await req(aliceCookie, 'POST', '/api/profiles', {
      body: { name: 'Joint' },
    });
    expect(jointCreate.status).toBe(201);
    const jointId = ((await jointCreate.json()) as { id: number }).id;

    const summaryCreate = await req(aliceCookie, 'POST', '/api/profiles', {
      body: { name: 'Read Only Summary' },
    });
    expect(summaryCreate.status).toBe(201);
    const summaryId = ((await summaryCreate.json()) as { id: number }).id;

    expect(
      (
        await req(aliceCookie, 'PUT', `/api/profiles/${jointId}/visibility`, {
          body: { visibility: 'household_shared', household_id: household.id },
        })
      ).status
    ).toBe(200);
    expect(
      (
        await req(aliceCookie, 'PUT', `/api/profiles/${summaryId}/visibility`, {
          body: { visibility: 'household_summary', household_id: household.id },
        })
      ).status
    ).toBe(200);

    // Bob's profile list includes Personal Bob, Joint, and Read Only Summary, but NEVER Alice's private profile.
    const bobProfiles = (await (await req(bobCookie, 'GET', '/api/profiles')).json()) as Array<{
      id: number;
      name: string;
      visibility: string;
    }>;
    const bobIds = bobProfiles.map((p) => p.id);
    expect(bobIds).toContain(BOB.profile);
    expect(bobIds).toContain(jointId);
    expect(bobIds).toContain(summaryId);
    expect(bobIds).not.toContain(ALICE.profile);

    // Alice's private profile is strictly inaccessible to Bob (write -> 403, read falls back to Bob's own profile).
    const aliceAcctRes = await req(aliceCookie, 'POST', '/api/accounts', {
      profileId: ALICE.profile,
      body: { name: 'Alice Secret Vault', type: 'giro', balance: 9999, currency: 'EUR' },
    });
    expect(aliceAcctRes.status).toBe(200);

    const bobWritePrivate = await req(bobCookie, 'POST', '/api/accounts', {
      profileId: ALICE.profile,
      body: { name: 'Unauthorized', type: 'giro', balance: 1, currency: 'EUR' },
    });
    expect(bobWritePrivate.status).toBe(403);

    const bobReadPrivate = (await (
      await req(bobCookie, 'GET', '/api/accounts', { profileIds: [ALICE.profile] })
    ).json()) as Array<{ name: string }>;
    expect(bobReadPrivate.map((a) => a.name)).not.toContain('Alice Secret Vault');

    // Bob CAN write to household_shared Joint profile, and Alice sees it.
    const bobJointAcct = await req(bobCookie, 'POST', '/api/accounts', {
      profileId: jointId,
      body: { name: 'Joint Checking', type: 'giro', balance: 400, currency: 'EUR' },
    });
    expect(bobJointAcct.status).toBe(200);

    const aliceJointAccts = (await (
      await req(aliceCookie, 'GET', '/api/accounts', { profileId: jointId })
    ).json()) as Array<{ name: string }>;
    expect(aliceJointAccts.map((a) => a.name)).toContain('Joint Checking');

    // Bob CANNOT write to household_summary profile (read-only -> 403) and CANNOT rename Joint (404).
    const bobWriteSummary = await req(bobCookie, 'POST', '/api/accounts', {
      profileId: summaryId,
      body: { name: 'Blocked Write', type: 'giro', balance: 1, currency: 'EUR' },
    });
    expect(bobWriteSummary.status).toBe(403);

    const bobRenameJoint = await req(bobCookie, 'PUT', `/api/profiles/${jointId}`, {
      body: { name: 'Hijacked' },
    });
    expect(bobRenameJoint.status).toBe(404);

    // Alice removes Bob -> Bob loses access to Joint immediately.
    const removeRes = await req(
      aliceCookie,
      'DELETE',
      `/api/households/${household.id}/members/${BOB.id}`
    );
    expect(removeRes.status).toBe(200);

    const bobAfterRemove = (await (await req(bobCookie, 'GET', '/api/profiles')).json()) as Array<{
      id: number;
    }>;
    expect(bobAfterRemove.map((p) => p.id)).toEqual([BOB.profile]);
    expect(
      (
        await req(bobCookie, 'POST', '/api/accounts', {
          profileId: jointId,
          body: { name: 'After Removal', type: 'giro', balance: 1, currency: 'EUR' },
        })
      ).status
    ).toBe(403);
  });

  it('rejects expired household invites with 410 and cleans up household rows on account deletion', async () => {
    const aliceCookie = await signIn(ALICE.email);
    const bobCookie = await signIn(BOB.email);

    const hRes = await req(aliceCookie, 'POST', '/api/households', { body: { name: 'Temp' } });
    const household = (await hRes.json()) as { id: number };
    const invRes = await req(aliceCookie, 'POST', `/api/households/${household.id}/invites`, {
      body: { email: BOB.email },
    });
    const invite = (await invRes.json()) as { id: number };

    // Force invite expiration in D1.
    await env.DB.prepare(
      "UPDATE household_invites SET expires_at = '2020-01-01 00:00:00' WHERE id = ?"
    )
      .bind(invite.id)
      .run();
    const expired = await req(bobCookie, 'POST', `/api/households/invites/${invite.id}/accept`);
    expect(expired.status).toBe(410);

    // Deleting Alice's account cleanly removes household memberships, invites, and orphaned household.
    const delRes = await req(aliceCookie, 'DELETE', '/api/account', {
      body: { confirm: 'delete' },
    });
    expect(delRes.status).toBe(200);

    const remainingHouseholds = await env.DB.prepare('SELECT COUNT(*) AS n FROM households').first<{
      n: number;
    }>();
    expect(remainingHouseholds?.n).toBe(0);
  });
});

describe('cross-profile transfers, who owes whom, and combined household netting', () => {
  it('balances accounts, tracks IOUs, nets combined household spending/income to 0, and reverses cleanly', async () => {
    const aliceCookie = await signIn(ALICE.email);
    const bobCookie = await signIn(BOB.email);

    // Setup household + Joint shared profile accessible by both Alice and Bob.
    const hId = (
      (await (
        await req(aliceCookie, 'POST', '/api/households', { body: { name: 'Shared Home' } })
      ).json()) as { id: number }
    ).id;
    const invId = (
      (await (
        await req(aliceCookie, 'POST', `/api/households/${hId}/invites`, {
          body: { email: BOB.email },
        })
      ).json()) as { id: number }
    ).id;
    expect((await req(bobCookie, 'POST', `/api/households/invites/${invId}/accept`)).status).toBe(
      200
    );

    const jointId = (
      (await (
        await req(aliceCookie, 'POST', '/api/profiles', { body: { name: 'Joint' } })
      ).json()) as { id: number }
    ).id;
    await req(aliceCookie, 'PUT', `/api/profiles/${jointId}/visibility`, {
      body: { visibility: 'household_shared', household_id: hId },
    });

    const aliceAcctId = (
      (await (
        await req(aliceCookie, 'POST', '/api/accounts', {
          profileId: ALICE.profile,
          body: { name: 'Alice Bank', type: 'giro', balance: 1000, currency: 'EUR' },
        })
      ).json()) as { id: number }
    ).id;
    const jointAcctId = (
      (await (
        await req(aliceCookie, 'POST', '/api/accounts', {
          profileId: jointId,
          body: { name: 'Joint Bank', type: 'giro', balance: 0, currency: 'EUR' },
        })
      ).json()) as { id: number }
    ).id;

    // 1) Alice lends 500 to Joint (Borrowed).
    const borrowRes = await req(aliceCookie, 'POST', '/api/transfers/cross-profile', {
      body: {
        from_profile_id: ALICE.profile,
        from_account_id: aliceAcctId,
        to_profile_id: jointId,
        to_account_id: jointAcctId,
        amount: 500,
        date: '2026-03-05',
        description: 'Rent float',
        role: 'borrowed',
      },
    });
    expect(borrowRes.status).toBe(201);
    const borrowGroup = ((await borrowRes.json()) as { transfer_group_id: string })
      .transfer_group_id;

    // 2) Joint repays 200 to Alice (Reimbursement).
    const repayRes = await req(aliceCookie, 'POST', '/api/transfers/cross-profile', {
      body: {
        from_profile_id: jointId,
        from_account_id: jointAcctId,
        to_profile_id: ALICE.profile,
        to_account_id: aliceAcctId,
        amount: 200,
        date: '2026-03-12',
        description: 'Partial rent repayment',
        role: 'reimbursement',
      },
    });
    expect(repayRes.status).toBe(201);

    // 3) Standard funding transfer 150 Alice -> Joint (no IOU).
    const stdRes = await req(aliceCookie, 'POST', '/api/transfers/cross-profile', {
      body: {
        from_profile_id: ALICE.profile,
        from_account_id: aliceAcctId,
        to_profile_id: jointId,
        to_account_id: jointAcctId,
        amount: 150,
        date: '2026-03-14',
        description: 'Monthly contribution',
        role: 'standard',
      },
    });
    expect(stdRes.status).toBe(201);

    // 4) Real external expense of 60 on Joint.
    const foodCat = (
      (await (
        await req(aliceCookie, 'POST', '/api/categories', {
          profileId: jointId,
          body: { name: 'Groceries', type: 'expense', color: '#59d2a2', icon: 'cart' },
        })
      ).json()) as { id: number }
    ).id;
    expect(
      (
        await req(aliceCookie, 'POST', '/api/transactions', {
          profileId: jointId,
          body: {
            description: 'Supermarket',
            amount: 60,
            date: '2026-03-20',
            type: 'expense',
            category_id: foodCat,
            account_id: jointAcctId,
            currency: 'EUR',
          },
        })
      ).status
    ).toBe(200);

    // Single-profile view on Alice excludes Borrowed (500) and Reimbursements (200) legs by default
    // because household loan legs file under holds_loans=1 / exclude_from_totals=1 categories; only
    // the 150 standard funding transfer counts unless include_excluded=1 is requested. Balance stays 550.
    const aliceSingle = (await (
      await req(aliceCookie, 'GET', '/api/dashboard?year=2026&month=3', {
        profileId: ALICE.profile,
      })
    ).json()) as { totalExpenses: number; totalIncome: number; balance: number };
    expect(aliceSingle.totalExpenses).toBe(150);
    expect(aliceSingle.totalIncome).toBe(0);
    expect(aliceSingle.balance).toBe(550);

    const aliceSingleIncl = (await (
      await req(aliceCookie, 'GET', '/api/dashboard?year=2026&month=3&include_excluded=1', {
        profileId: ALICE.profile,
      })
    ).json()) as { totalExpenses: number; totalIncome: number; balance: number };
    expect(aliceSingleIncl.totalExpenses).toBe(650);
    expect(aliceSingleIncl.totalIncome).toBe(200);
    expect(aliceSingleIncl.balance).toBe(550);

    // Combined household view [Alice, Joint] nets ALL internal pairs to 0 -> only the 60 supermarket expense counts!
    const combinedDash = (await (
      await req(aliceCookie, 'GET', '/api/dashboard?year=2026&month=3', {
        profileIds: [ALICE.profile, jointId],
      })
    ).json()) as { totalExpenses: number; totalIncome: number; balance: number };
    expect(combinedDash.totalExpenses).toBe(60);
    expect(combinedDash.totalIncome).toBe(0);
    expect(combinedDash.balance).toBe(940);

    // Analytics endpoints also net combined household pairs to 0!
    const heatmap = (await (
      await req(aliceCookie, 'GET', '/api/analytics/daily-heatmap?year=2026&type=expense', {
        profileIds: [ALICE.profile, jointId],
      })
    ).json()) as { dates: Record<string, number> };
    expect(heatmap.dates).toEqual({ '2026-03-20': 60 });

    const monthly = (await (
      await req(aliceCookie, 'GET', '/api/stats/monthly?months=24', {
        profileIds: [ALICE.profile, jointId],
      })
    ).json()) as Array<{ month: string; income: number; expense: number }>;
    const march = monthly.find((m) => m.month === '2026-03');
    expect(march).toEqual(expect.objectContaining({ income: 0, expense: 60 }));

    // "Who owes whom" shows Joint owes Personal Alice 300 (500 borrowed - 200 reimbursed; standard 150 excluded).
    const balances = (await (await req(aliceCookie, 'GET', '/api/transfers/balances')).json()) as {
      balances: Array<{ debtorProfileId: number; creditorProfileId: number; amount: number }>;
    };
    expect(balances.balances).toEqual([
      expect.objectContaining({
        debtorProfileId: jointId,
        creditorProfileId: ALICE.profile,
        amount: 300,
      }),
    ]);

    // Bob does NOT have write access to Alice's private profile, so Bob cannot reverse Alice's cross-profile transfer!
    const bobDelete = await req(bobCookie, 'DELETE', `/api/transfers/cross-profile/${borrowGroup}`);
    expect(bobDelete.status).toBe(403);

    // Alice reverses the 500 borrowed transfer -> accounts and IOUs update atomically.
    const aliceDelete = await req(
      aliceCookie,
      'DELETE',
      `/api/transfers/cross-profile/${borrowGroup}`
    );
    expect(aliceDelete.status).toBe(200);

    const aliceAcctAfter = (await (
      await req(aliceCookie, 'GET', `/api/accounts/${aliceAcctId}`, { profileId: ALICE.profile })
    ).json()) as { balance: number };
    expect(aliceAcctAfter.balance).toBe(1050);
  });
});
