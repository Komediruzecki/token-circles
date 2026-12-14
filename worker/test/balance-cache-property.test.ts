/**
 * The stored balance stays equal to the balance anchors and rows give (shared/balanceAnchors.ts),
 * whatever order rows are written in: random creates, edits, deletes and bulk changes, some dated
 * on or before an anchor and some after it, some transfers arriving on a later day. Each write
 * goes through the routes; after each one, every account's stored balance is checked against the
 * one worked out from scratch. Invented accounts, dates and amounts only.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { sessionCookie } from './helpers/session';
import { anchorsByAccount, computedBalance, rowEffects } from '../../shared/balanceAnchors';
import type { AnchorLike, LedgerRow } from '../../shared/balanceAnchors';
import { recomputeBalancesForAccounts } from '../src/recompute-balances';

const UID = 9520;
const PID = 9521;
const EVERYDAY = 95201;
const SAVINGS = 95202;
const CASH = 95203;
const ACCOUNTS = [EVERYDAY, SAVINGS, CASH];
const DAYS = [
  '2026-10-01',
  '2026-10-13',
  '2026-10-14',
  '2026-10-15',
  '2026-11-20',
  '2026-11-30',
  '2026-12-01',
  '2026-12-10',
];

let cookie = '';

/** A small seeded generator, so a failure replays. */
function generator(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)],
    amount: () => Math.round((1 + next() * 400) * 100) / 100,
    chance: (p: number) => next() < p,
  };
}

function call(method: string, path: string, body?: unknown): Promise<Response> {
  return SELF.fetch(`https://example.com${path}`, {
    method,
    headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-Profile-Id': String(PID) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function rows(): Promise<Array<LedgerRow & { id: number }>> {
  return (
    await env.DB.prepare('SELECT * FROM transactions WHERE profile_id = ? ORDER BY id')
      .bind(PID)
      .all<LedgerRow & { id: number }>()
  ).results;
}

/** Every account's stored balance against the one anchors and rows give. */
async function expectCacheEqualsComputed(step: string): Promise<void> {
  const accounts = (
    await env.DB.prepare('SELECT id, balance, starting_balance FROM accounts WHERE profile_id = ?')
      .bind(PID)
      .all<{ id: number; balance: number; starting_balance: number }>()
  ).results;
  const anchors = anchorsByAccount(
    (
      await env.DB.prepare('SELECT * FROM account_anchors WHERE profile_id = ?')
        .bind(PID)
        .all<AnchorLike>()
    ).results
  );
  const effects = (await rows()).flatMap((row) => rowEffects(row));
  for (const account of accounts) {
    const expected = computedBalance(
      anchors.get(account.id) ?? [],
      effects.filter((e) => e.accountId === account.id),
      account.starting_balance
    );
    expect(account.balance, `${step}: account ${account.id}`).toBeCloseTo(expected, 2);
  }
}

beforeEach(async () => {
  for (const table of [
    'account_anchors',
    'transactions',
    'accounts',
    'settings',
    'profiles',
    'users',
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
  const account = (id: number, name: string, balance: number) =>
    env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, currency, balance, starting_balance) VALUES (?, ?, ?, 'giro', 'EUR', ?, ?)"
    ).bind(id, PID, name, balance, balance);
  const anchor = (account: number, day: string, balance: number) =>
    env.DB.prepare(
      "INSERT INTO account_anchors (profile_id, account_id, as_of_date, balance, currency, source) VALUES (?, ?, ?, ?, 'EUR', 'you')"
    ).bind(PID, account, day, balance);
  const transfer = (amount: number, date: string, transferDate: string) =>
    env.DB.prepare(
      `INSERT INTO transactions (profile_id, description, type, amount, amount_local, currency, date,
          transfer_date, account_id, transfer_account_id)
       VALUES (?, 'Move to savings', 'transfer', ?, ?, 'EUR', ?, ?, ?, ?)`
    ).bind(PID, amount, amount, date, transferDate, EVERYDAY, SAVINGS);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, email_verified, token_version, plan) VALUES (?, 'cache-property@example.com', 'password', 1, 1, 'free')"
    ).bind(UID),
    env.DB.prepare("INSERT INTO profiles (id, name, user_id) VALUES (?, 'Cache', ?)").bind(
      PID,
      UID
    ),
    env.DB.prepare(
      "INSERT INTO settings (key, value, profile_id) VALUES ('currency', 'EUR', ?)"
    ).bind(PID),
    account(EVERYDAY, 'Everyday', 1250),
    account(SAVINGS, 'Savings', 500),
    account(CASH, 'Cash', 50),
    anchor(EVERYDAY, '2026-10-14', 1300),
    anchor(SAVINGS, '2026-11-30', 480),
    // Transfers that left on one day and arrived on the next, across Savings' anchor.
    transfer(100, '2026-11-30', '2026-12-01'),
    transfer(40, '2026-11-29', '2026-11-30'),
  ]);
  await recomputeBalancesForAccounts(env.DB, ACCOUNTS);
  cookie = (await sessionCookie(UID, 'password', env)).split(';')[0];
});

describe('the stored balance after random writes', () => {
  it.each([[11], [29], [47]])(
    'equals the computed one after every write (seed %i)',
    async (seed) => {
      const random = generator(seed);
      await expectCacheEqualsComputed('start');
      for (let step = 0; step < 40; step++) {
        const existing = await rows();
        const op = existing.length === 0 ? 'create' : random.pick(OPERATIONS);
        let res: Response;
        if (op === 'create') {
          const transfer = random.chance(0.3);
          const from = random.pick(ACCOUNTS);
          const to = random.pick(ACCOUNTS.filter((a) => a !== from));
          res = await call('POST', '/api/transactions', {
            description: 'Example row',
            amount: random.amount(),
            date: random.pick(DAYS),
            type: transfer ? 'transfer' : random.pick(['expense', 'income']),
            account_id: from,
            ...(transfer ? { transfer_account_id: to } : {}),
          });
        } else if (op === 'edit') {
          const row = random.pick(existing);
          const change = random.pick(['amount', 'date', 'type', 'account'] as const);
          const body: Record<string, unknown> =
            change === 'amount'
              ? { amount: random.amount() }
              : change === 'date'
                ? { date: random.pick(DAYS) }
                : change === 'type' && row.type !== 'transfer'
                  ? { type: row.type === 'income' ? 'expense' : 'income' }
                  : {
                      account_id: random.pick(
                        ACCOUNTS.filter(
                          (a) => a !== row.account_id && a !== row.transfer_account_id
                        )
                      ),
                    };
          res = await call('PUT', `/api/transactions/${row.id}`, body);
        } else if (op === 'delete') {
          res = await call('DELETE', `/api/transactions/${random.pick(existing).id}`);
        } else if (op === 'bulk-delete') {
          const ids = [random.pick(existing).id, random.pick(existing).id];
          res = await call('PUT', '/api/transactions/bulk', { ids, action: 'delete' });
        } else {
          const plain = existing.filter((row) => row.type !== 'transfer');
          if (plain.length === 0) continue;
          const ids = [random.pick(plain).id, random.pick(plain).id];
          res = await call('PUT', '/api/transactions/bulk', {
            ids,
            data: { type: random.pick(['expense', 'income']) },
          });
        }
        // A refusal (an edit the rules turn down) writes nothing; either way the balance holds.
        expect([200, 201, 400], `${op} at step ${step}`).toContain(res.status);
        await expectCacheEqualsComputed(`${op} at step ${step}`);
      }
    }
  );
});

const OPERATIONS = ['create', 'create', 'edit', 'edit', 'delete', 'bulk-delete', 'bulk-type'];
