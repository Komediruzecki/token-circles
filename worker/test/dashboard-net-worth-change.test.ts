/**
 * The change under Net Worth counts only the accounts Net Worth sums.
 *
 * The figure is how far the month's entries moved the balances (the contract scenario "the change
 * under Net Worth is how far its balances moved that month" holds both runtimes to it). An entry
 * can still name an account that is gone: transactions.account_id has no foreign key, and accounts
 * with entries could be deleted before the delete was blocked (audit A6). Such an entry moved no
 * balance that is still summed, so it moves no change either. The change comes back in cents.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { sessionCookie } from './helpers/session';

const USER = 86;
const PROFILE = 860;
const GIRO = 8601;
const GONE = 8699;

let cookie = '';

beforeEach(async () => {
  for (const table of ['account_anchors', 'transactions', 'accounts']) {
    await env.DB.prepare(`DELETE FROM ${table} WHERE profile_id = ?`).bind(PROFILE).run();
  }
  await env.DB.prepare('DELETE FROM profiles WHERE id = ?').bind(PROFILE).run();
  await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER).run();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan) VALUES (?, 'net-worth@example.test', 'password', 1, 'advanced')"
    ).bind(USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Main')").bind(
      PROFILE,
      USER
    ),
    env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, currency, balance, starting_balance) VALUES (?, ?, 'Giro', 'giro', 'EUR', 999.7, 1000)"
    ).bind(GIRO, PROFILE),
  ]);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
});

async function expenseOn(account: number, amount: number, date: string): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO transactions (profile_id, description, amount, amount_local, currency, type, date, account_id) VALUES (?, 'card', ?, ?, 'EUR', 'expense', ?, ?)"
  )
    .bind(PROFILE, amount, amount, date, account)
    .run();
}

describe('the change under Net Worth', () => {
  it('leaves out an entry whose account is gone, and comes back in cents', async () => {
    // 0.1 and 0.2 add up to 0.30000000000000004 in floating point.
    await expenseOn(GIRO, 0.1, '2025-03-04');
    await expenseOn(GIRO, 0.2, '2025-03-05');
    await expenseOn(GONE, 50, '2025-03-06');
    const res = await SELF.fetch('https://example.com/api/dashboard?month=3&year=2025', {
      headers: { Cookie: cookie, 'X-Profile-Id': String(PROFILE) },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { balance: number; momBalanceDelta: number | null };
    expect(body.balance).toBe(999.7);
    expect(body.momBalanceDelta).toBe(-0.3);
  });

  it('includes balance-check drift inside the month and does not double-count rows on or before the check', async () => {
    const authHeaders = {
      Cookie: cookie,
      'X-Profile-Id': String(PROFILE),
      'Content-Type': 'application/json',
    };
    await expenseOn(GIRO, 100, '2025-03-05');
    // Save a balance check of 850 on 2025-03-20 (computed 900 -> drift -50).
    const anchorRes = await SELF.fetch(`https://example.com/api/accounts/${GIRO}/anchors`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ as_of_date: '2025-03-20', balance: 850, source: 'you' }),
    });
    expect(anchorRes.status).toBe(201);

    const checkMonth = async (m: number) => {
      const res = await SELF.fetch(`https://example.com/api/dashboard?month=${m}&year=2025`, {
        headers: { Cookie: cookie, 'X-Profile-Id': String(PROFILE) },
      });
      expect(res.status).toBe(200);
      return (await res.json()) as { balance: number; momBalanceDelta: number | null };
    };

    // Feb has no false spike from the migrated opening anchor; Mar reflects -100 expense and -50 drift.
    expect(await checkMonth(2)).toMatchObject({ momBalanceDelta: 0 });
    expect(await checkMonth(3)).toMatchObject({ balance: 850, momBalanceDelta: -150 });

    // Adding an expense on or before the Mar 20 check explains drift without changing balance or Mar delta.
    await expenseOn(GIRO, 20, '2025-03-10');
    await expenseOn(GIRO, 10, '2025-03-20');
    expect(await checkMonth(3)).toMatchObject({ balance: 850, momBalanceDelta: -150 });

    // Adding an expense after the Mar 20 check reduces end-of-month balance and Mar delta.
    await expenseOn(GIRO, 40, '2025-03-25');
    expect(await checkMonth(3)).toMatchObject({ momBalanceDelta: -190 });
  });

  it('counts a cross-month transfer arriving in the current month on its transfer_date', async () => {
    const SAVINGS = 8602;
    await env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, currency, balance, starting_balance) VALUES (?, ?, 'Savings', 'savings', 'EUR', 700, 500)"
    )
      .bind(SAVINGS, PROFILE)
      .run();
    await env.DB.prepare(
      "INSERT INTO transactions (profile_id, description, amount, amount_local, currency, type, date, transfer_date, account_id, transfer_account_id) VALUES (?, 'Move', 200, 200, 'EUR', 'transfer', '2025-02-28', '2025-03-02', ?, ?)"
    )
      .bind(PROFILE, GIRO, SAVINGS)
      .run();

    const febRes = await SELF.fetch('https://example.com/api/dashboard?month=2&year=2025', {
      headers: { Cookie: cookie, 'X-Profile-Id': String(PROFILE) },
    });
    const marRes = await SELF.fetch('https://example.com/api/dashboard?month=3&year=2025', {
      headers: { Cookie: cookie, 'X-Profile-Id': String(PROFILE) },
    });
    expect(((await febRes.json()) as { momBalanceDelta: number }).momBalanceDelta).toBe(-200);
    expect(((await marRes.json()) as { momBalanceDelta: number }).momBalanceDelta).toBe(200);
  });
});
