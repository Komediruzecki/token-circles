/**
 * Regression suite for household authorization boundaries, single-leg cross-profile transfer
 * protection, currency matching, account/profile reset isolation, backup transfer-group hygiene,
 * and server-side transaction list filtering (`tagId`, `exclude_excluded`, `net_transfers`,
 * `uncategorised`, `sort=amount_abs`).
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/auth';

const PASSWORD = 'correct horse battery staple';
const ALICE = { id: 9700, email: 'alice-int@example.com', profile: 97001 };
const BOB = { id: 9701, email: 'bob-int@example.com', profile: 97011 };
const CHARLIE = { id: 9702, email: 'charlie-int@example.com', profile: 97021 };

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

async function setupHouseholdWithSharedAndSummary() {
  const aliceCookie = await signIn(ALICE.email);
  const bobCookie = await signIn(BOB.email);

  const hId = (
    (await (
      await req(aliceCookie, 'POST', '/api/households', { body: { name: 'Shared Home' } })
    ).json()) as { id: number }
  ).id;

  const invToken = (
    (await (
      await req(aliceCookie, 'POST', `/api/households/${hId}/invites`, {
        body: { email: BOB.email, role: 'member' },
      })
    ).json()) as { token: string }
  ).token;

  expect(
    (
      await req(bobCookie, 'POST', '/api/households/invites/accept', {
        body: { token: invToken },
      })
    ).status
  ).toBe(200);

  const jointId = (
    (await (
      await req(aliceCookie, 'POST', '/api/profiles', { body: { name: 'Joint' } })
    ).json()) as { id: number }
  ).id;
  const summaryId = (
    (await (
      await req(aliceCookie, 'POST', '/api/profiles', { body: { name: 'Summary Only' } })
    ).json()) as { id: number }
  ).id;

  expect(
    (
      await req(aliceCookie, 'PUT', `/api/profiles/${jointId}/visibility`, {
        body: { visibility: 'household_shared', household_id: hId },
      })
    ).status
  ).toBe(200);
  expect(
    (
      await req(aliceCookie, 'PUT', `/api/profiles/${summaryId}/visibility`, {
        body: { visibility: 'household_summary', household_id: hId },
      })
    ).status
  ).toBe(200);

  return { aliceCookie, bobCookie, hId, jointId, summaryId };
}

beforeEach(async () => {
  for (const t of [
    'household_invites',
    'household_members',
    'transaction_tags',
    'tag_rules',
    'tags',
    'transactions',
    'bills',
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

describe('household access boundaries and destructive route isolation', () => {
  it('prevents DELETE /api/transactions from resetting another household profile balance', async () => {
    const { aliceCookie, bobCookie, summaryId } = await setupHouseholdWithSharedAndSummary();

    const acctRes = await req(aliceCookie, 'POST', '/api/accounts', {
      profileId: summaryId,
      body: { name: 'Alice Summary Bank', type: 'giro', balance: 100, currency: 'EUR' },
    });
    expect(acctRes.status).toBe(200);
    const aliceAcctId = ((await acctRes.json()) as { id: number }).id;

    // Add a +400 income so live balance (500) differs from starting_balance (100).
    expect(
      (
        await req(aliceCookie, 'POST', '/api/transactions', {
          profileId: summaryId,
          body: {
            description: 'Salary',
            amount: 400,
            date: '2026-04-01',
            type: 'income',
            account_id: aliceAcctId,
            currency: 'EUR',
          },
        })
      ).status
    ).toBe(200);

    // Bob invokes DELETE /api/transactions on his own profile while passing Alice's profile in X-Profile-Ids.
    const wipe = await req(bobCookie, 'DELETE', '/api/transactions', {
      profileId: BOB.profile,
      profileIds: [BOB.profile, summaryId],
    });
    expect(wipe.status).toBe(200);

    // Alice's balance MUST remain 500 (never reset to starting_balance 100).
    const after = (await (
      await req(aliceCookie, 'GET', `/api/accounts/${aliceAcctId}`, { profileId: summaryId })
    ).json()) as { balance: number };
    expect(after.balance).toBe(500);
  });

  it('restricts DELETE /api/profile/data strictly to the profile owner', async () => {
    const { aliceCookie, bobCookie, jointId } = await setupHouseholdWithSharedAndSummary();

    const acctRes = await req(aliceCookie, 'POST', '/api/accounts', {
      profileId: jointId,
      body: { name: 'Joint Checking', type: 'giro', balance: 750, currency: 'EUR' },
    });
    expect(acctRes.status).toBe(200);

    // Bob has household_shared write access, but MUST NOT be allowed to wipe the owner's profile.
    const bobWipe = await req(bobCookie, 'DELETE', '/api/profile/data', { profileId: jointId });
    expect(bobWipe.status).toBe(403);

    const accountsAfterBob = (await (
      await req(aliceCookie, 'GET', '/api/accounts', { profileId: jointId })
    ).json()) as Array<{ name: string }>;
    expect(accountsAfterBob.map((a) => a.name)).toContain('Joint Checking');

    // Alice (owner) CAN wipe her own profile.
    const aliceWipe = await req(aliceCookie, 'DELETE', '/api/profile/data', {
      profileId: jointId,
    });
    expect(aliceWipe.status).toBe(200);
  });

  it('restricts household_summary profiles to aggregates and blocks raw-record routes with 403', async () => {
    const { aliceCookie, bobCookie, summaryId } = await setupHouseholdWithSharedAndSummary();

    const acctId = (
      (await (
        await req(aliceCookie, 'POST', '/api/accounts', {
          profileId: summaryId,
          body: { name: 'Private Savings', type: 'savings', balance: 1200, currency: 'EUR' },
        })
      ).json()) as { id: number }
    ).id;
    const catId = (
      (await (
        await req(aliceCookie, 'POST', '/api/categories', {
          profileId: summaryId,
          body: { name: 'Household Supplies', type: 'expense', color: '#59d2a2', icon: 'cart' },
        })
      ).json()) as { id: number }
    ).id;
    expect(
      (
        await req(aliceCookie, 'POST', '/api/transactions', {
          profileId: summaryId,
          body: {
            description: 'Sensitive Merchant Description',
            amount: 125,
            date: '2026-04-10',
            type: 'expense',
            category_id: catId,
            account_id: acctId,
            currency: 'EUR',
          },
        })
      ).status
    ).toBe(200);

    // Raw record endpoints MUST reject household_summary with 403.
    expect(
      (await req(bobCookie, 'GET', '/api/transactions', { profileId: summaryId })).status
    ).toBe(403);
    expect(
      (await req(bobCookie, 'GET', '/api/transactions', { profileIds: [summaryId] })).status
    ).toBe(403);
    expect((await req(bobCookie, 'GET', '/api/accounts', { profileId: summaryId })).status).toBe(
      403
    );
    expect(
      (await req(bobCookie, 'GET', '/api/import-rules', { profileId: summaryId })).status
    ).toBe(403);
    expect(
      (await req(bobCookie, 'GET', '/api/export/transactions', { profileIds: [summaryId] })).status
    ).toBe(403);
    expect(
      (
        await req(bobCookie, 'GET', '/api/reports/tax-summary?year=2026', {
          profileIds: [summaryId],
        })
      ).status
    ).toBe(403);

    // Aggregate endpoints STILL include household_summary totals, without leaking raw records!
    const dashRes = await req(bobCookie, 'GET', '/api/dashboard?year=2026&month=4', {
      profileIds: [summaryId],
    });
    expect(dashRes.status).toBe(200);
    const dash = (await dashRes.json()) as {
      totalExpenses: number;
      balance: number;
      recentTransactions: unknown[];
      upcomingBills: unknown[];
    };
    expect(dash.totalExpenses).toBe(125);
    expect(dash.balance).toBe(1075);
    expect(dash.recentTransactions).toEqual([]);
    expect(dash.upcomingBills).toEqual([]);

    const netWorthRes = await req(bobCookie, 'GET', '/api/dashboard/net-worth', {
      profileIds: [summaryId],
    });
    expect(netWorthRes.status).toBe(200);
    const netWorth = (await netWorthRes.json()) as { totalNetWorth: number; accounts: unknown[] };
    expect(netWorth.totalNetWorth).toBe(1075);
    expect(netWorth.accounts).toEqual([]);

    const plRes = await req(bobCookie, 'GET', '/api/reports/pl-summary?year=2026', {
      profileIds: [summaryId],
    });
    expect(plRes.status).toBe(200);
    const pl = (await plRes.json()) as { expenses: { total: number } };
    expect(pl.expenses.total).toBe(125);
  });

  it('scopes orphan household cleanup to the deleting user and blocks stale visibility links', async () => {
    const aliceCookie = await signIn(ALICE.email);
    const charlieCookie = await signIn(CHARLIE.email);

    // Create an unrelated household owned by Charlie, then simulate a broken orphan state
    // (no rows in household_members while a profile still references the household).
    const chId = (
      (await (
        await req(charlieCookie, 'POST', '/api/households', { body: { name: 'Charlie House' } })
      ).json()) as { id: number }
    ).id;
    await env.DB.prepare(
      "UPDATE profiles SET household_id = ?, visibility = 'household_shared' WHERE id = ?"
    )
      .bind(chId, CHARLIE.profile)
      .run();
    await env.DB.prepare('DELETE FROM household_members WHERE household_id = ?').bind(chId).run();

    // Charlie can no longer link a profile to chId (membership check enforced atomically).
    const staleLink = await req(
      charlieCookie,
      'PUT',
      `/api/profiles/${CHARLIE.profile}/visibility`,
      {
        body: { visibility: 'household_shared', household_id: chId },
      }
    );
    expect(staleLink.status).toBe(403);

    // Alice deletes her own account — MUST NOT fail due to Charlie's unrelated broken household.
    const delAlice = await req(aliceCookie, 'DELETE', '/api/account', {
      body: { confirm: 'delete' },
    });
    expect(delAlice.status).toBe(200);
  });
});

describe('cross-profile transfer integrity, currency matching, and backup restore hygiene', () => {
  it('rejects cross-currency transfers with 400 and rejects single-leg edits/deletes with 409', async () => {
    const { aliceCookie, jointId } = await setupHouseholdWithSharedAndSummary();

    const eurAcct = (
      (await (
        await req(aliceCookie, 'POST', '/api/accounts', {
          profileId: ALICE.profile,
          body: { name: 'Alice EUR', type: 'giro', balance: 1000, currency: 'EUR' },
        })
      ).json()) as { id: number }
    ).id;
    const jointEurAcct = (
      (await (
        await req(aliceCookie, 'POST', '/api/accounts', {
          profileId: jointId,
          body: { name: 'Joint EUR', type: 'giro', balance: 200, currency: 'EUR' },
        })
      ).json()) as { id: number }
    ).id;
    const usdAcct = (
      (await (
        await req(aliceCookie, 'POST', '/api/accounts', {
          profileId: jointId,
          body: { name: 'Joint USD', type: 'giro', balance: 500, currency: 'EUR' },
        })
      ).json()) as { id: number }
    ).id;
    // Set the destination test account to USD so cross-currency rejection is exercised directly.
    await env.DB.prepare("UPDATE accounts SET currency = 'USD' WHERE id = ?").bind(usdAcct).run();

    // Cross-currency EUR -> USD transfer MUST be rejected with 400.
    const badCurr = await req(aliceCookie, 'POST', '/api/transfers/cross-profile', {
      body: {
        from_profile_id: ALICE.profile,
        from_account_id: eurAcct,
        to_profile_id: jointId,
        to_account_id: usdAcct,
        amount: 100,
        date: '2026-04-01',
        description: 'Currency mismatch',
        role: 'borrowed',
      },
    });
    expect(badCurr.status).toBe(400);

    // Explicit mismatched currency field MUST also be rejected with 400.
    const badExplicit = await req(aliceCookie, 'POST', '/api/transfers/cross-profile', {
      body: {
        from_profile_id: ALICE.profile,
        from_account_id: eurAcct,
        to_profile_id: jointId,
        to_account_id: jointEurAcct,
        amount: 100,
        currency: 'USD',
        date: '2026-04-01',
        description: 'Explicit currency mismatch',
        role: 'borrowed',
      },
    });
    expect(badExplicit.status).toBe(400);

    // Same-currency EUR -> EUR succeeds.
    const okRes = await req(aliceCookie, 'POST', '/api/transfers/cross-profile', {
      body: {
        from_profile_id: ALICE.profile,
        from_account_id: eurAcct,
        to_profile_id: jointId,
        to_account_id: jointEurAcct,
        amount: 300,
        date: '2026-04-02',
        description: 'Rent float',
        role: 'borrowed',
      },
    });
    expect(okRes.status).toBe(201);
    const created = (await okRes.json()) as {
      transfer_group_id: string;
      from_transaction_id: number;
      to_transaction_id: number;
    };

    // Normal transaction alongside the transfer leg (to prove bulk delete is all-or-nothing).
    const normalTx = (
      (await (
        await req(aliceCookie, 'POST', '/api/transactions', {
          profileId: ALICE.profile,
          body: {
            description: 'Coffee',
            amount: 5,
            date: '2026-04-03',
            type: 'expense',
            account_id: eurAcct,
            currency: 'EUR',
          },
        })
      ).json()) as { id: number }
    ).id;

    // Single-leg DELETE -> 409.
    expect(
      (
        await req(aliceCookie, 'DELETE', `/api/transactions/${created.from_transaction_id}`, {
          profileId: ALICE.profile,
        })
      ).status
    ).toBe(409);

    // Single-leg PUT changing amount -> 409.
    expect(
      (
        await req(aliceCookie, 'PUT', `/api/transactions/${created.from_transaction_id}`, {
          profileId: ALICE.profile,
          body: { amount: 999 },
        })
      ).status
    ).toBe(409);

    // Single-leg PUT changing only notes -> 200 (safe metadata).
    expect(
      (
        await req(aliceCookie, 'PUT', `/api/transactions/${created.from_transaction_id}`, {
          profileId: ALICE.profile,
          body: { notes: 'Checked on statement' },
        })
      ).status
    ).toBe(200);

    // Bulk DELETE containing a transfer leg -> 409, and leaves the normal transaction intact.
    expect(
      (
        await req(aliceCookie, 'PUT', '/api/transactions/bulk', {
          profileId: ALICE.profile,
          body: { action: 'delete', ids: [normalTx, created.from_transaction_id] },
        })
      ).status
    ).toBe(409);
    expect(
      (
        await req(aliceCookie, 'GET', `/api/transactions/${normalTx}`, {
          profileId: ALICE.profile,
        })
      ).status
    ).toBe(200);

    // Bulk UPDATE changing type on a transfer leg -> 409.
    expect(
      (
        await req(aliceCookie, 'PUT', '/api/transactions/bulk', {
          profileId: ALICE.profile,
          body: { action: 'update', ids: [created.from_transaction_id], data: { type: 'income' } },
        })
      ).status
    ).toBe(409);

    // Reversing via the atomic group endpoint still works cleanly.
    expect(
      (
        await req(
          aliceCookie,
          'DELETE',
          `/api/transfers/cross-profile/${created.transfer_group_id}`
        )
      ).status
    ).toBe(200);
  });

  it('strips forged transfer_group_id during backup restore so another user transfer cannot be hijacked', async () => {
    const aliceCookie = await signIn(ALICE.email);
    const bobCookie = await signIn(BOB.email);

    // Export Bob's backup and plant a forged transfer_group_id in a single-profile transaction.
    const bobAcct = (
      (await (
        await req(bobCookie, 'POST', '/api/accounts', {
          profileId: BOB.profile,
          body: { name: 'Bob Bank', type: 'giro', balance: 100, currency: 'EUR' },
        })
      ).json()) as { id: number }
    ).id;
    expect(
      (
        await req(bobCookie, 'POST', '/api/transactions', {
          profileId: BOB.profile,
          body: {
            description: 'Plant leg',
            amount: 50,
            date: '2026-04-05',
            type: 'expense',
            account_id: bobAcct,
            currency: 'EUR',
          },
        })
      ).status
    ).toBe(200);

    const backup = (await (await req(bobCookie, 'GET', '/api/export')).json()) as {
      transactions: Array<Record<string, unknown>>;
    };
    const victimGroupId = 'victim-group-uuid-1234';
    backup.transactions[0]!.transfer_group_id = victimGroupId;
    backup.transactions[0]!.transfer_role = 'borrowed';

    const restoreRes = await req(bobCookie, 'POST', '/api/import', { body: backup });
    expect(restoreRes.status).toBe(200);

    const planted = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM transactions WHERE transfer_group_id = ?'
    )
      .bind(victimGroupId)
      .first<{ n: number }>();
    expect(planted?.n).toBe(0);
    expect(aliceCookie).toBeTruthy();
  });
});

describe('server-side transaction filters, reports netting, and tags summary parity', () => {
  it('filters GET /api/transactions by tagId, exclude_excluded, net_transfers, uncategorised, and amount_abs sort', async () => {
    const { aliceCookie, jointId } = await setupHouseholdWithSharedAndSummary();

    const aliceAcct = (
      (await (
        await req(aliceCookie, 'POST', '/api/accounts', {
          profileId: ALICE.profile,
          body: { name: 'Alice Bank', type: 'giro', balance: 2000, currency: 'EUR' },
        })
      ).json()) as { id: number }
    ).id;
    const jointAcct = (
      (await (
        await req(aliceCookie, 'POST', '/api/accounts', {
          profileId: jointId,
          body: { name: 'Joint Bank', type: 'giro', balance: 500, currency: 'EUR' },
        })
      ).json()) as { id: number }
    ).id;

    const foodCat = (
      (await (
        await req(aliceCookie, 'POST', '/api/categories', {
          profileId: ALICE.profile,
          body: { name: 'Groceries', type: 'expense', color: '#59d2a2', icon: 'cart' },
        })
      ).json()) as { id: number }
    ).id;
    const excludedCat = (
      (await (
        await req(aliceCookie, 'POST', '/api/categories', {
          profileId: ALICE.profile,
          body: {
            name: 'Investments',
            type: 'expense',
            color: '#6366f1',
            icon: 'trending-up',
            exclude_from_totals: true,
          },
        })
      ).json()) as { id: number }
    ).id;
    const tagId = (
      (await (
        await req(aliceCookie, 'POST', '/api/tags', {
          profileId: ALICE.profile,
          body: { name: 'Trip', color: '#f59e0b' },
        })
      ).json()) as { id: number }
    ).id;

    // 1) Normal expense 80 (tagged Trip)
    const tx1 = (
      (await (
        await req(aliceCookie, 'POST', '/api/transactions', {
          profileId: ALICE.profile,
          body: {
            description: 'Hotel',
            amount: 80,
            date: '2026-04-05',
            type: 'expense',
            category_id: foodCat,
            account_id: aliceAcct,
            currency: 'EUR',
          },
        })
      ).json()) as { id: number }
    ).id;
    await req(aliceCookie, 'PUT', `/api/transactions/${tx1}/tags`, {
      profileId: ALICE.profile,
      body: { tagIds: [tagId] },
    });

    // 2) Excluded-category expense 400 (also tagged Trip)
    const tx2 = (
      (await (
        await req(aliceCookie, 'POST', '/api/transactions', {
          profileId: ALICE.profile,
          body: {
            description: 'ETF Purchase',
            amount: 400,
            date: '2026-04-06',
            type: 'expense',
            category_id: excludedCat,
            account_id: aliceAcct,
            currency: 'EUR',
          },
        })
      ).json()) as { id: number }
    ).id;
    await req(aliceCookie, 'PUT', `/api/transactions/${tx2}/tags`, {
      profileId: ALICE.profile,
      body: { tagIds: [tagId] },
    });

    // 3) Uncategorised expense 25
    await req(aliceCookie, 'POST', '/api/transactions', {
      profileId: ALICE.profile,
      body: {
        description: 'Mystery Cash',
        amount: 25,
        date: '2026-04-07',
        type: 'expense',
        account_id: aliceAcct,
        currency: 'EUR',
      },
    });

    // 4) Cross-profile transfer 500 Alice -> Joint
    expect(
      (
        await req(aliceCookie, 'POST', '/api/transfers/cross-profile', {
          body: {
            from_profile_id: ALICE.profile,
            from_account_id: aliceAcct,
            to_profile_id: jointId,
            to_account_id: jointAcct,
            amount: 500,
            date: '2026-04-08',
            description: 'Household float',
            role: 'borrowed',
          },
        })
      ).status
    ).toBe(201);

    // Combined view with exclude_excluded=1 & net_transfers=1 & sort=amount_abs&order=desc&limit=1
    const traced = (await (
      await req(
        aliceCookie,
        'GET',
        '/api/transactions?type=expense&exclude_excluded=1&net_transfers=1&sort=amount_abs&order=desc&limit=1',
        { profileIds: [ALICE.profile, jointId] }
      )
    ).json()) as { rows: Array<{ description: string; amount: number }>; total: number };
    expect(traced.total).toBe(2); // Hotel (80) + Mystery Cash (25); ETF (400) excluded, float (500) netted
    expect(traced.rows).toHaveLength(1);
    expect(traced.rows[0]!.description).toBe('Hotel');

    // tagId + exclude_excluded=1
    const taggedOnly = (await (
      await req(aliceCookie, 'GET', `/api/transactions?tagId=${tagId}&exclude_excluded=1`, {
        profileId: ALICE.profile,
      })
    ).json()) as { rows: Array<{ description: string }>; total: number };
    expect(taggedOnly.total).toBe(1);
    expect(taggedOnly.rows[0]!.description).toBe('Hotel');

    // uncategorised=1
    const uncat = (await (
      await req(aliceCookie, 'GET', '/api/transactions?uncategorised=1', {
        profileId: ALICE.profile,
      })
    ).json()) as { rows: Array<{ description: string }>; total: number };
    expect(uncat.total).toBe(1);
    expect(uncat.rows[0]!.description).toBe('Mystery Cash');

    // Reports pl-summary & tax-summary net cross-profile transfers in combined view!
    const pl = (await (
      await req(aliceCookie, 'GET', '/api/reports/pl-summary?year=2026', {
        profileIds: [ALICE.profile, jointId],
      })
    ).json()) as { income: { total: number }; expenses: { total: number } };
    expect(pl.income.total).toBe(0);
    expect(pl.expenses.total).toBe(80); // only categorized, non-excluded, non-netted expense

    const tax = (await (
      await req(aliceCookie, 'GET', '/api/reports/tax-summary?year=2026', {
        profileIds: [ALICE.profile, jointId],
      })
    ).json()) as { totalExpenses: number };
    expect(tax.totalExpenses).toBe(80);

    // Tags summary excludes excluded-category spending by default and includes it with include_excluded=1.
    const tagSummaryDefault = (await (
      await req(aliceCookie, 'GET', '/api/tags/summary', { profileId: ALICE.profile })
    ).json()) as Array<{ id: number; expense: number }>;
    expect(tagSummaryDefault.find((t) => t.id === tagId)?.expense).toBe(80);

    const tagSummaryIncl = (await (
      await req(aliceCookie, 'GET', '/api/tags/summary?include_excluded=1', {
        profileId: ALICE.profile,
      })
    ).json()) as Array<{ id: number; expense: number }>;
    expect(tagSummaryIncl.find((t) => t.id === tagId)?.expense).toBe(480);
  });
});
