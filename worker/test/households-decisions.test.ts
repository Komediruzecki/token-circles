/**
 * Two household decisions of 13 Dec 2026.
 *
 * Deleting every transaction in a profile, or resetting its categories, is for the profile's
 * owner only, as resetting all of its data already was. A member with write access still edits
 * and deletes one transaction at a time.
 *
 * Both halves of a transfer stay locked while anyone can still reverse it, which needs write
 * access to every profile holding a half: the link is still connected, for the person who could
 * never reverse it too. Once nobody can (the last person who could write both sides left or was
 * removed, a profile went private or summary only, or the other half is gone), either side may
 * edit or delete their own half. The server then drops the link on both halves, and the other
 * half keeps everything else.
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

/** Alice moves 100 from her account to Bob's, as Borrowed. Balances: 900 and 1100. */
async function aliceLendsBob(alice: string, aliceAccount: number, bobAccount: number) {
  const res = await req(alice, 'POST', '/api/transfers/cross-profile', {
    body: {
      from_profile_id: ALICE.profile,
      from_account_id: aliceAccount,
      to_profile_id: BOB.profile,
      to_account_id: bobAccount,
      amount: 100,
      date: '2026-05-04',
      role: 'borrowed',
      description: 'Boiler repair share',
    },
  });
  expect(res.status).toBe(201);
  return (await res.json()) as {
    transfer_group_id: string;
    from_transaction_id: number;
    to_transaction_id: number;
  };
}

const row = (id: number) =>
  env.DB.prepare('SELECT * FROM transactions WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();

const balance = async (accountId: number) =>
  (
    await env.DB.prepare('SELECT balance FROM accounts WHERE id = ?')
      .bind(accountId)
      .first<{ balance: number }>()
  )?.balance;

/** The other half after the link is dropped: the same row, with no group and no role. */
function unlinked(before: Record<string, unknown>) {
  return { ...before, transfer_group_id: null, transfer_role: null };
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

describe('a transfer half while someone can still reverse the transfer', () => {
  it('stays locked, and reversing stays the way to undo it', async () => {
    const { alice, aliceAccount, bobAccount } = await household();
    const transfer = await aliceLendsBob(alice, aliceAccount, bobAccount);

    const del = await req(alice, 'DELETE', `/api/transactions/${transfer.from_transaction_id}`, {
      profileId: ALICE.profile,
    });
    expect(del.status).toBe(409);
    const edit = await req(alice, 'PUT', `/api/transactions/${transfer.from_transaction_id}`, {
      profileId: ALICE.profile,
      body: { amount: 60 },
    });
    expect(edit.status).toBe(409);
    const bulk = await req(alice, 'PUT', '/api/transactions/bulk', {
      profileId: ALICE.profile,
      body: { ids: [transfer.from_transaction_id], action: 'delete' },
    });
    expect(bulk.status).toBe(409);

    expect((await row(transfer.to_transaction_id))?.transfer_group_id).toBe(
      transfer.transfer_group_id
    );
    expect([await balance(aliceAccount), await balance(bobAccount)]).toEqual([900, 1100]);
  });

  it('stays locked for a member who cannot reverse it, while someone else can', async () => {
    // Alice's profile is private, so Bob writes only his own half and can never reverse the
    // transfer. Alice can, so the link is still connected and Bob's half is locked too.
    const { alice, bob, aliceAccount, bobAccount } = await household();
    const transfer = await aliceLendsBob(alice, aliceAccount, bobAccount);

    const del = await req(bob, 'DELETE', `/api/transactions/${transfer.to_transaction_id}`, {
      profileId: BOB.profile,
    });
    expect(del.status).toBe(409);
    const edit = await req(bob, 'PUT', `/api/transactions/${transfer.to_transaction_id}`, {
      profileId: BOB.profile,
      body: { amount: 60 },
    });
    expect(edit.status).toBe(409);

    expect((await row(transfer.from_transaction_id))?.transfer_group_id).toBe(
      transfer.transfer_group_id
    );
    expect([await balance(aliceAccount), await balance(bobAccount)]).toEqual([900, 1100]);
  });
});

describe('a transfer half once nobody can reverse the transfer', () => {
  it('can be deleted after the other person leaves, and the other half only loses its link', async () => {
    const { alice, bob, householdId, aliceAccount, bobAccount } = await household();
    const transfer = await aliceLendsBob(alice, aliceAccount, bobAccount);
    const bobHalf = await row(transfer.to_transaction_id);
    expect(
      (await req(bob, 'DELETE', `/api/households/${householdId}/members/${BOB.id}`)).status
    ).toBe(200);

    const del = await req(alice, 'DELETE', `/api/transactions/${transfer.from_transaction_id}`, {
      profileId: ALICE.profile,
    });
    expect(del.status).toBe(200);
    expect(await row(transfer.from_transaction_id)).toBeNull();
    expect(await row(transfer.to_transaction_id)).toEqual(unlinked(bobHalf!));
    expect([await balance(aliceAccount), await balance(bobAccount)]).toEqual([1000, 1100]);
  });

  it('can be edited after the owner removes the other person, and the link goes from both', async () => {
    const { alice, householdId, aliceAccount, bobAccount } = await household();
    const transfer = await aliceLendsBob(alice, aliceAccount, bobAccount);
    const bobHalf = await row(transfer.to_transaction_id);
    expect(
      (await req(alice, 'DELETE', `/api/households/${householdId}/members/${BOB.id}`)).status
    ).toBe(200);

    const edit = await req(alice, 'PUT', `/api/transactions/${transfer.from_transaction_id}`, {
      profileId: ALICE.profile,
      body: { amount: 60 },
    });
    expect(edit.status).toBe(200);
    const aliceHalf = await row(transfer.from_transaction_id);
    expect(aliceHalf).toMatchObject({ amount: 60, transfer_group_id: null, transfer_role: null });
    expect(await row(transfer.to_transaction_id)).toEqual(unlinked(bobHalf!));
    expect([await balance(aliceAccount), await balance(bobAccount)]).toEqual([940, 1100]);
  });

  it.each(['private', 'household_summary'])(
    'can be deleted once the other profile goes %s',
    async (visibility) => {
      const { alice, bob, householdId, aliceAccount, bobAccount } = await household();
      const transfer = await aliceLendsBob(alice, aliceAccount, bobAccount);
      const bobHalf = await row(transfer.to_transaction_id);
      const changed = await req(bob, 'PUT', `/api/profiles/${BOB.profile}/visibility`, {
        body: { visibility, household_id: visibility === 'private' ? null : householdId },
      });
      expect(changed.status).toBe(200);

      const del = await req(alice, 'DELETE', `/api/transactions/${transfer.from_transaction_id}`, {
        profileId: ALICE.profile,
      });
      expect(del.status).toBe(200);
      expect(await row(transfer.to_transaction_id)).toEqual(unlinked(bobHalf!));
      expect([await balance(aliceAccount), await balance(bobAccount)]).toEqual([1000, 1100]);
    }
  );

  it('frees the other side the same way', async () => {
    const { alice, bob, householdId, aliceAccount, bobAccount } = await household();
    const transfer = await aliceLendsBob(alice, aliceAccount, bobAccount);
    const aliceHalf = await row(transfer.from_transaction_id);
    expect(
      (await req(bob, 'DELETE', `/api/households/${householdId}/members/${BOB.id}`)).status
    ).toBe(200);

    const del = await req(bob, 'DELETE', `/api/transactions/${transfer.to_transaction_id}`, {
      profileId: BOB.profile,
    });
    expect(del.status).toBe(200);
    expect(await row(transfer.from_transaction_id)).toEqual(unlinked(aliceHalf!));
    expect([await balance(aliceAccount), await balance(bobAccount)]).toEqual([900, 1000]);
  });

  it('lets a bulk delete and a bulk edit through, and drops the link', async () => {
    const { alice, bob, householdId, aliceAccount, bobAccount } = await household();
    const lent = await aliceLendsBob(alice, aliceAccount, bobAccount);
    const again = await aliceLendsBob(alice, aliceAccount, bobAccount);
    const bobHalves = [await row(lent.to_transaction_id), await row(again.to_transaction_id)];
    expect(
      (await req(bob, 'DELETE', `/api/households/${householdId}/members/${BOB.id}`)).status
    ).toBe(200);

    const edited = await req(alice, 'PUT', '/api/transactions/bulk', {
      profileId: ALICE.profile,
      body: { ids: [again.from_transaction_id], action: 'update', data: { type: 'income' } },
    });
    expect(edited.status).toBe(200);
    const deleted = await req(alice, 'PUT', '/api/transactions/bulk', {
      profileId: ALICE.profile,
      body: { ids: [lent.from_transaction_id], action: 'delete' },
    });
    expect(deleted.status).toBe(200);

    expect(await row(lent.to_transaction_id)).toEqual(unlinked(bobHalves[0]!));
    expect(await row(again.to_transaction_id)).toEqual(unlinked(bobHalves[1]!));
    expect(await row(again.from_transaction_id)).toMatchObject({
      type: 'income',
      transfer_group_id: null,
      transfer_role: null,
    });
    // 1000, less two transfers of 100, the first deleted (+100) and the second turned into
    // income of 100 (+200). Bob keeps both incoming amounts.
    expect([await balance(aliceAccount), await balance(bobAccount)]).toEqual([1100, 1200]);
  });

  it('can be deleted when the other half is gone', async () => {
    const { alice, aliceAccount, bobAccount } = await household();
    const transfer = await aliceLendsBob(alice, aliceAccount, bobAccount);
    // What a wipe without the unlink left behind before the households review.
    await env.DB.prepare('DELETE FROM transactions WHERE id = ?')
      .bind(transfer.to_transaction_id)
      .run();

    const del = await req(alice, 'DELETE', `/api/transactions/${transfer.from_transaction_id}`, {
      profileId: ALICE.profile,
    });
    expect(del.status).toBe(200);
    expect(await balance(aliceAccount)).toBe(1000);
  });

  it('frees both halves once the last person who could reverse it loses access', async () => {
    // Only Alice can reverse this one: Bob cannot write her private profile. When Bob takes his
    // profile private, Alice loses write access to his half, and nobody can reverse it.
    const { alice, bob, aliceAccount, bobAccount } = await household();
    const transfer = await aliceLendsBob(alice, aliceAccount, bobAccount);
    const aliceHalf = await row(transfer.from_transaction_id);
    expect(
      (
        await req(bob, 'PUT', `/api/profiles/${BOB.profile}/visibility`, {
          body: { visibility: 'private', household_id: null },
        })
      ).status
    ).toBe(200);

    const edit = await req(bob, 'PUT', `/api/transactions/${transfer.to_transaction_id}`, {
      profileId: BOB.profile,
      body: { amount: 60 },
    });
    expect(edit.status).toBe(200);
    expect(await row(transfer.to_transaction_id)).toMatchObject({
      amount: 60,
      transfer_group_id: null,
      transfer_role: null,
    });
    expect(await row(transfer.from_transaction_id)).toEqual(unlinked(aliceHalf!));

    const del = await req(alice, 'DELETE', `/api/transactions/${transfer.from_transaction_id}`, {
      profileId: ALICE.profile,
    });
    expect(del.status).toBe(200);
    expect([await balance(aliceAccount), await balance(bobAccount)]).toEqual([1000, 1060]);
  });
});

// Source records (migration 0045) through the same decisions: a deleted half keeps its sources,
// marked deleted, so its row stays out of the next import; a freed half is edited, not deleted,
// so its sources stay as they were; the owner's Delete all marks every source deleted. Restoring
// a deleted source takes the write access deleting a transaction takes.
describe('source records through the household decisions', () => {
  /** A source as an import writes it beside a row, for a half no import wrote. */
  async function plantSource(profileId: number, transactionId: number, description: string) {
    await env.DB.prepare(
      `INSERT INTO transaction_sources
         (profile_id, transaction_id, kind, posted_date, raw_amount, raw_description, raw_account,
          status)
       VALUES (?, ?, 'csv', '2026-05-04', -100, ?, 'Statement', 'active')`
    )
      .bind(profileId, transactionId, description)
      .run();
  }

  const sourcesOf = async (profileId: number) =>
    (
      await env.DB.prepare(
        'SELECT transaction_id, status, raw_description FROM transaction_sources WHERE profile_id = ? ORDER BY id'
      )
        .bind(profileId)
        .all<{ transaction_id: number | null; status: string; raw_description: string }>()
    ).results;

  /** Bob imports two rows into his own profile, each with its source. */
  async function bobImports(bob: string) {
    const res = await req(bob, 'POST', '/api/import/execute', {
      profileId: BOB.profile,
      body: {
        rows: [
          ['2026-05-06', 'Window cleaner', '-40', 'Bob Giro'],
          ['2026-05-07', 'Bike lock', '-25', 'Bob Giro'],
        ],
        mapping: { date: 0, description: 1, amount: 2, means_of_payment: 3 },
        defaultCurrency: 'EUR',
      },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ imported: 2 });
  }

  it("deleting a freed half marks that half's sources deleted, and the other half keeps its own", async () => {
    const { alice, bob, householdId, aliceAccount, bobAccount } = await household();
    const transfer = await aliceLendsBob(alice, aliceAccount, bobAccount);
    await plantSource(ALICE.profile, transfer.from_transaction_id, 'Lent to Bob');
    await plantSource(BOB.profile, transfer.to_transaction_id, 'From Alice');
    expect(
      (await req(bob, 'DELETE', `/api/households/${householdId}/members/${BOB.id}`)).status
    ).toBe(200);

    const del = await req(alice, 'DELETE', `/api/transactions/${transfer.from_transaction_id}`, {
      profileId: ALICE.profile,
    });
    expect(del.status).toBe(200);
    expect(await sourcesOf(ALICE.profile)).toEqual([
      { transaction_id: null, status: 'deleted', raw_description: 'Lent to Bob' },
    ]);
    // Bob's half lost only its link: it is still his transaction, and its source still names it.
    expect(await sourcesOf(BOB.profile)).toEqual([
      {
        transaction_id: transfer.to_transaction_id,
        status: 'active',
        raw_description: 'From Alice',
      },
    ]);
  });

  it('a half freed by an edit keeps its sources, and so does the other half', async () => {
    const { alice, householdId, aliceAccount, bobAccount } = await household();
    const transfer = await aliceLendsBob(alice, aliceAccount, bobAccount);
    await plantSource(ALICE.profile, transfer.from_transaction_id, 'Lent to Bob');
    await plantSource(BOB.profile, transfer.to_transaction_id, 'From Alice');
    expect(
      (await req(alice, 'DELETE', `/api/households/${householdId}/members/${BOB.id}`)).status
    ).toBe(200);

    const edit = await req(alice, 'PUT', `/api/transactions/${transfer.from_transaction_id}`, {
      profileId: ALICE.profile,
      body: { amount: 60 },
    });
    expect(edit.status).toBe(200);
    expect(await sourcesOf(ALICE.profile)).toEqual([
      {
        transaction_id: transfer.from_transaction_id,
        status: 'active',
        raw_description: 'Lent to Bob',
      },
    ]);
    expect(await sourcesOf(BOB.profile)).toEqual([
      {
        transaction_id: transfer.to_transaction_id,
        status: 'active',
        raw_description: 'From Alice',
      },
    ]);
  });

  it("the owner's Delete all removes every source; a member's refused one changes none", async () => {
    const { alice, bob } = await household();
    await bobImports(bob);

    expect(
      (await req(alice, 'DELETE', '/api/transactions', { profileId: BOB.profile })).status
    ).toBe(403);
    expect((await sourcesOf(BOB.profile)).map((s) => s.status)).toEqual(['active', 'active']);

    expect((await req(bob, 'DELETE', '/api/transactions', { profileId: BOB.profile })).status).toBe(
      200
    );
    // Deleting every row forgets where they came from, so the next import brings them back.
    expect(await sourcesOf(BOB.profile)).toEqual([]);
  });

  it('restoring takes the write access a delete takes: a member with it may, summary only may not', async () => {
    const { alice, bob, householdId } = await household();
    await bobImports(bob);
    const { results: bobsRows } = await env.DB.prepare(
      'SELECT id FROM transactions WHERE profile_id = ? ORDER BY id'
    )
      .bind(BOB.profile)
      .all<{ id: number }>();
    expect(
      (
        await req(bob, 'PUT', '/api/transactions/bulk', {
          profileId: BOB.profile,
          body: { ids: bobsRows.map((row) => row.id), action: 'delete' },
        })
      ).status
    ).toBe(200);
    const [first] = (
      (await (
        await req(alice, 'GET', '/api/transaction-sources/deleted', { profileId: BOB.profile })
      ).json()) as { sources: Array<{ id: number }> }
    ).sources;

    // Alice writes Bob's shared profile, as she may delete one of his transactions.
    const restored = await req(alice, 'POST', '/api/transaction-sources/restore', {
      profileId: BOB.profile,
      body: { ids: [first.id] },
    });
    expect(restored.status).toBe(200);
    expect(await restored.json()).toEqual({ restored: 1 });

    // Summary only: no write access, so no restore, and the list stays closed too.
    expect(
      (
        await req(bob, 'PUT', `/api/profiles/${BOB.profile}/visibility`, {
          body: { visibility: 'household_summary', household_id: householdId },
        })
      ).status
    ).toBe(200);
    const refused = await req(alice, 'POST', '/api/transaction-sources/restore', {
      profileId: BOB.profile,
      body: { all: true },
    });
    expect(refused.status).toBe(403);
    expect(
      (await req(alice, 'GET', '/api/transaction-sources/deleted', { profileId: BOB.profile }))
        .status
    ).toBe(403);
    expect((await sourcesOf(BOB.profile)).map((s) => s.status)).toEqual(['deleted']);
  });
});
