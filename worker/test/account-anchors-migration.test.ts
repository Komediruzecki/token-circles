/**
 * Migration 0048 on accounts that already have rows: each gets one migrated anchor, on its
 * starting date or the day before its first row when that is earlier, worth its stored balance
 * less every row, so no balance anyone sees changes. Brokerage accounts start with the drift check
 * off. Invented accounts, dates and amounts only.
 */
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { anchorsByAccount, computedBalance, rowEffects } from '../../shared/balanceAnchors';
import type { LedgerRow } from '../../shared/balanceAnchors';
import { recomputeBalancesForAccounts } from '../src/recompute-balances';

const USER_ID = 9480;
const PROFILE_ID = 9481;

/** The statements of migration 0048 that write data, as the migration runner applies them. */
function migrationStatement(start: string): string {
  const migration = env.TEST_MIGRATIONS.find((m) => m.name.startsWith('0048_'));
  const statement = migration?.queries.find((q) => q.trimStart().startsWith(start));
  if (!statement) throw new Error(`migration 0048 has no statement starting ${start}`);
  return statement;
}

interface AccountSpec {
  name: string;
  type?: string;
  balance: number;
  starting_balance: number;
  starting_date: string | null;
}

async function account(spec: AccountSpec): Promise<number> {
  const res = await env.DB.prepare(
    `INSERT INTO accounts (name, type, currency, balance, starting_balance, starting_date, profile_id)
     VALUES (?, ?, 'EUR', ?, ?, ?, ?)`
  )
    .bind(
      spec.name,
      spec.type ?? 'giro',
      spec.balance,
      spec.starting_balance,
      spec.starting_date,
      PROFILE_ID
    )
    .run();
  return Number(res.meta.last_row_id);
}

async function tx(row: Partial<LedgerRow> & { amount: number; date: string }): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO transactions (description, amount, amount_local, date, type, account_id,
        transfer_account_id, transfer_date, currency, profile_id)
     VALUES ('Example row', ?, ?, ?, ?, ?, ?, ?, 'EUR', ?)`
  )
    .bind(
      row.amount,
      row.amount_local ?? null,
      row.date,
      row.type ?? 'expense',
      row.account_id ?? null,
      row.transfer_account_id ?? null,
      row.transfer_date ?? null,
      PROFILE_ID
    )
    .run();
}

async function stored() {
  const accounts = (
    await env.DB.prepare(
      'SELECT id, name, balance, starting_balance, drift_check FROM accounts WHERE profile_id = ? ORDER BY id'
    )
      .bind(PROFILE_ID)
      .all<{
        id: number;
        name: string;
        balance: number;
        starting_balance: number;
        drift_check: number;
      }>()
  ).results;
  const anchors = (
    await env.DB.prepare('SELECT * FROM account_anchors WHERE profile_id = ? ORDER BY id')
      .bind(PROFILE_ID)
      .all<{
        id: number;
        account_id: number;
        as_of_date: string;
        balance: number;
        source: string;
      }>()
  ).results;
  const rows = (
    await env.DB.prepare('SELECT * FROM transactions WHERE profile_id = ?')
      .bind(PROFILE_ID)
      .all<LedgerRow>()
  ).results;
  return { accounts, anchors, rows };
}

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM account_anchors WHERE profile_id = ?').bind(PROFILE_ID).run();
  await env.DB.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(PROFILE_ID).run();
  await env.DB.prepare('DELETE FROM accounts WHERE profile_id = ?').bind(PROFILE_ID).run();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO users (id, email, auth_provider, token_version) VALUES (?, 'anchors-migration@example.com', 'password', 1)"
    ).bind(USER_ID),
    env.DB.prepare(
      "INSERT OR IGNORE INTO profiles (id, name, user_id) VALUES (?, 'Anchors', ?)"
    ).bind(PROFILE_ID, USER_ID),
  ]);
});

describe('migration 0048 on accounts with rows', () => {
  it('writes one migrated anchor each and changes no balance', async () => {
    // Everyday: started 1,000.00 on 1 Oct, then -25.00 and +300.00, and a running total that
    // drifted 3.00 from its own rows (1,278.00, where its rows make 1,275.00).
    const everyday = await account({
      name: 'Everyday',
      balance: 1278 - 100,
      starting_balance: 1000,
      starting_date: '2026-10-01',
    });
    // Savings: no starting date; its only row is a transfer that left Everyday on 30 Nov and
    // arrived on 1 Dec.
    const savings = await account({
      name: 'Savings',
      balance: 600,
      starting_balance: 500,
      starting_date: null,
    });
    // Wallet: a starting date later than its first row.
    const wallet = await account({
      name: 'Wallet',
      type: 'cash',
      balance: 160,
      starting_balance: 200,
      starting_date: '2026-12-01',
    });
    // Pot: no row yet, a starting date.
    const pot = await account({
      name: 'Pot',
      type: 'savings',
      balance: 50,
      starting_balance: 50,
      starting_date: '2026-09-01',
    });
    // Spare: neither a row nor a starting date.
    const spare = await account({
      name: 'Spare',
      balance: 0,
      starting_balance: 0,
      starting_date: null,
    });
    // Float: neither a row nor a starting date, and a stored balance apart from its starting
    // balance, as older data could hold one.
    const float = await account({
      name: 'Float',
      balance: 75,
      starting_balance: 0,
      starting_date: null,
    });
    // Broker: a brokerage account, its row in another currency.
    const broker = await account({
      name: 'Broker',
      type: 'ib',
      balance: 2092.5,
      starting_balance: 2000,
      starting_date: null,
    });

    await tx({ account_id: everyday, amount: 25, date: '2026-10-20' });
    await tx({ account_id: everyday, type: 'income', amount: 300, date: '2026-11-05' });
    await tx({
      account_id: everyday,
      transfer_account_id: savings,
      type: 'transfer',
      amount: 100,
      date: '2026-11-30',
      transfer_date: '2026-12-01',
    });
    await tx({ account_id: wallet, amount: 40, date: '2026-11-15' });
    await tx({
      account_id: broker,
      type: 'income',
      amount: 100,
      amount_local: 92.5,
      date: '2026-10-14',
    });

    const before = await stored();
    await env.DB.prepare('UPDATE accounts SET drift_check = 1 WHERE profile_id = ?')
      .bind(PROFILE_ID)
      .run();
    await env.DB.prepare(migrationStatement('UPDATE accounts SET drift_check')).run();
    await env.DB.prepare(migrationStatement('INSERT INTO account_anchors')).run();
    await env.DB.prepare(migrationStatement('UPDATE accounts SET starting_balance')).run();
    const after = await stored();

    expect(after.anchors.map((a) => [a.account_id, a.as_of_date, a.source])).toEqual([
      [everyday, '2026-10-01', 'migrated'],
      [savings, '2026-11-30', 'migrated'],
      [wallet, '2026-11-14', 'migrated'],
      [pot, '2026-09-01', 'migrated'],
      [broker, '2026-10-13', 'migrated'],
    ]);
    const anchorOf = new Map(after.anchors.map((a) => [a.account_id, a.balance]));
    expect(anchorOf.get(everyday)).toBeCloseTo(1003, 6);
    expect(anchorOf.get(savings)).toBeCloseTo(500, 6);
    expect(anchorOf.get(wallet)).toBeCloseTo(200, 6);
    expect(anchorOf.get(pot)).toBeCloseTo(50, 6);
    expect(anchorOf.get(broker)).toBeCloseTo(2000, 6);
    expect(anchorOf.has(spare)).toBe(false);
    expect(anchorOf.has(float)).toBe(false);
    // An account with no anchor counts from its starting balance, which takes up the stored
    // balance where the two had come apart. No other starting balance moves.
    expect(after.accounts.map((a) => [a.name, a.starting_balance])).toEqual(
      before.accounts.map((a) => [a.name, a.name === 'Float' ? 75 : a.starting_balance])
    );

    // No stored balance changed, and each is the balance its anchor and rows give.
    expect(after.accounts.map((a) => a.balance)).toEqual(before.accounts.map((a) => a.balance));
    const anchors = anchorsByAccount(after.anchors);
    for (const a of after.accounts) {
      const effects = after.rows.flatMap((r) => rowEffects(r)).filter((e) => e.accountId === a.id);
      expect(
        computedBalance(anchors.get(a.id) ?? [], effects, a.starting_balance),
        a.name
      ).toBeCloseTo(a.balance, 2);
    }
    // Refreshing every cache from anchors and rows changes nothing either.
    await recomputeBalancesForAccounts(
      env.DB,
      after.accounts.map((a) => a.id)
    );
    const refreshed = await stored();
    for (const [i, a] of refreshed.accounts.entries()) {
      expect(a.balance, a.name).toBeCloseTo(before.accounts[i].balance, 2);
    }

    // The drift check is off for the brokerage only.
    expect(after.accounts.map((a) => [a.name, a.drift_check])).toEqual([
      ['Everyday', 1],
      ['Savings', 1],
      ['Wallet', 1],
      ['Pot', 1],
      ['Spare', 1],
      ['Float', 1],
      ['Broker', 0],
    ]);

    // The fixture's count of accounts whose opening differs from starting_balance: Everyday's
    // running total had drifted from its own rows.
    const differing = after.anchors.filter((a) => {
      const acct = after.accounts.find((x) => x.id === a.account_id)!;
      return Math.abs(a.balance - acct.starting_balance) >= 0.005;
    });
    expect(differing.map((a) => a.account_id)).toEqual([everyday]);
  });

  it('gives no anchor to an account whose first row has a date it cannot read', async () => {
    // Its rows make 90.00 from its starting balance; its stored balance says 80.00.
    const odd = await account({
      name: 'Odd',
      balance: 80,
      starting_balance: 100,
      starting_date: null,
    });
    await tx({ account_id: odd, amount: 10, date: '14/10/2026' });
    await env.DB.prepare(migrationStatement('INSERT INTO account_anchors')).run();
    await env.DB.prepare(migrationStatement('UPDATE accounts SET starting_balance')).run();
    const { anchors, accounts } = await stored();
    expect(anchors).toEqual([]);
    expect(accounts[0].starting_balance).toBeCloseTo(90, 6);
    expect(accounts[0].balance).toBeCloseTo(80, 6);
    await recomputeBalancesForAccounts(env.DB, [odd]);
    expect((await stored()).accounts[0].balance).toBeCloseTo(80, 2);
  });
});
