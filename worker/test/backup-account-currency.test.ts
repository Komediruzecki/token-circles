/**
 * What a restore does with an account in another currency than its profile's.
 *
 * Every balance of a profile adds up in the profile's currency, whatever the account's own label says,
 * so the app, the import and Settings take no second one. A file can still hold one: from before that
 * rule, made over the MCP endpoint, or made in a browser, which has one currency for all its profiles.
 * It comes back counting in its profile's currency, with the balance it had, and the answer names it.
 * Local-first's side: frontend/src/core/storage/__tests__/backupAccountCurrency.test.ts.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { sessionCookie } from './helpers/session';

const USER_ID = 6540;
let cookie = '';

beforeEach(async () => {
  for (const t of ['settings', 'accounts', 'rate_limits', 'profiles']) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
  await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER_ID).run();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan) VALUES (?, 'account-currency-backup@example.com', 'password', 1, 'advanced')"
    ).bind(USER_ID),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (65400, ?, 'Current')").bind(
      USER_ID
    ),
  ]);
  cookie = (await sessionCookie(USER_ID, 'password', env)).split(';')[0];
});

const account = (id: number, profile_id: number, name: string, currency?: unknown) => ({
  id,
  profile_id,
  name,
  type: 'giro',
  ...(currency === undefined ? {} : { currency }),
  balance: 1000 + id,
  starting_balance: 1000 + id,
});

function file(over: Record<string, unknown>): Record<string, unknown> {
  return {
    version: '3.0.0',
    export_date: '2026-12-01T00:00:00.000Z',
    storage_mode: 'self-hosted',
    profiles: [
      { id: 1, name: 'Me' },
      { id: 2, name: 'Partner' },
    ],
    categories: [],
    transactions: [],
    accounts: [],
    budgets: [],
    goals: [],
    loans: [],
    settings: {},
    ...over,
  };
}

const setting = (profile_id: number, key: string, value: string) => ({ profile_id, key, value });

async function restore(backup: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await SELF.fetch('https://example.com/api/import', {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-Profile-Id': '65400' },
    body: JSON.stringify(backup),
  });
  const body = (await res.json()) as Record<string, unknown>;
  expect({ status: res.status, error: body.error }).toEqual({ status: 200, error: undefined });
  return body;
}

/** Every account there is now: its profile, its name, its currency and its balance. */
async function stored(): Promise<unknown[][]> {
  const { results } = await env.DB.prepare(
    `SELECT p.name AS profile, a.name, a.currency, a.balance FROM accounts a
       JOIN profiles p ON p.id = a.profile_id WHERE p.user_id = ? ORDER BY a.id`
  )
    .bind(USER_ID)
    .all<Record<string, unknown>>();
  return results.map((row) => [row.profile, row.name, row.currency, row.balance]);
}

const currencies = async () => {
  const { results } = await env.DB.prepare(
    `SELECT p.name, s.value FROM settings s JOIN profiles p ON p.id = s.profile_id
      WHERE p.user_id = ? AND s.key = 'currency' ORDER BY p.id`
  )
    .bind(USER_ID)
    .all<{ name: string; value: string }>();
  return results.map((row) => [row.name, row.value]);
};

describe("an account a file has in another currency than its profile's", () => {
  it("comes back in its profile's, with its balance, and is named", async () => {
    const answer = await restore(
      file({
        // An id written as text is the same profile, as everywhere else in a file.
        settingsRows: [
          setting(1, 'currency', 'EUR'),
          { ...setting(2, 'currency', 'CHF'), profile_id: '2' },
        ],
        accounts: [
          account(1, 1, 'Everyday', 'EUR'),
          account(2, 1, ' Dollar savings ', 'USD'),
          account(3, 2, 'Joint', 'CHF'),
          account(4, 2, 'Trip', 'eur'),
        ],
      })
    );
    expect(await stored()).toEqual([
      ['Me', 'Everyday', 'EUR', 1001],
      ['Me', ' Dollar savings ', 'EUR', 1002],
      ['Partner', 'Joint', 'CHF', 1003],
      ['Partner', 'Trip', 'CHF', 1004],
    ]);
    expect(answer.accounts_relabelled).toEqual([
      { name: 'Dollar savings', profile: 'Me', from: 'USD', to: 'EUR' },
      { name: 'Trip', profile: 'Partner', from: 'EUR', to: 'CHF' },
    ]);
  });

  it("without a currency, or with words that are none, takes its profile's, and nothing is said", async () => {
    const answer = await restore(
      file({
        settingsRows: [setting(1, 'currency', 'EUR')],
        accounts: [account(1, 1, 'Everyday'), account(2, 1, 'Cash', 'Euro')],
      })
    );
    expect((await stored()).map((row) => row[2])).toEqual(['EUR', 'EUR']);
    expect(answer.accounts_relabelled).toEqual([]);
  });

  it('reads a file written by hand: ids as text, small letters, a currency given twice', async () => {
    const answer = await restore(
      file({
        profiles: [
          { id: 1, name: 'Me' },
          { id: '2', name: 'Partner' },
        ],
        settingsRows: [
          setting(1, 'currency', 'EUR'),
          setting(1, 'currency', 'usd'),
          setting(2, 'currency', 'chf'),
        ],
        accounts: [
          account(1, 1, 'Everyday', 'USD'),
          { ...account(2, 2, 'Till', 'EUR'), profile_id: '2' },
        ],
      })
    );
    expect(await currencies()).toEqual([
      ['Me', 'USD'],
      ['Partner', 'CHF'],
    ]);
    expect((await stored()).map((row) => row[2])).toEqual(['USD', 'CHF']);
    expect(answer.accounts_relabelled).toEqual([
      { name: 'Till', profile: 'Partner', from: 'EUR', to: 'CHF' },
    ]);
  });

  // The app shows such a profile in the currency its screen showed before, and the first one chosen
  // becomes every account's. A restore that chose euros named another than the screen showed.
  it('of a profile that never chose one, says what it said, and the choice stays open', async () => {
    const answer = await restore(
      file({
        settingsRows: [setting(1, 'currency', 'USD'), setting(2, 'currency', '')],
        accounts: [
          account(1, 1, 'Everyday', 'USD'),
          account(2, 2, 'Till', 'usd'),
          account(3, 2, 'Cash', 'EUR'),
          account(4, 2, 'Box'),
        ],
      })
    );
    expect((await stored()).map((row) => row[2])).toEqual(['USD', 'USD', 'EUR', 'EUR']);
    expect(await currencies()).toEqual([['Me', 'USD']]);
    expect(answer.accounts_relabelled).toEqual([]);
  });

  it('of a profile whose stored currency is none, says what it said too', async () => {
    const answer = await restore(
      file({
        settingsRows: [setting(1, 'currency', 'Dollars')],
        accounts: [account(1, 1, 'Everyday', 'USD')],
      })
    );
    expect((await stored()).map((row) => row[2])).toEqual(['USD']);
    expect(await currencies()).toEqual([]);
    expect(answer.accounts_relabelled).toEqual([]);
  });
});

describe("a browser's file, which has one currency for all its profiles", () => {
  it('gives it to every profile, also when the file has no row for each', async () => {
    const answer = await restore(
      file({
        storage_mode: 'serverless',
        settings: { currency: 'USD', theme: 'dark' },
        accounts: [account(1, 1, 'Everyday', 'USD'), account(2, 2, 'Joint', 'USD')],
      })
    );
    expect(await currencies()).toEqual([
      ['Me', 'USD'],
      ['Partner', 'USD'],
    ]);
    expect((await stored()).map((row) => row[2])).toEqual(['USD', 'USD']);
    expect(answer.accounts_relabelled).toEqual([]);
  });

  it('gives it to a profile whose own row is blank', async () => {
    const answer = await restore(
      file({
        storage_mode: 'serverless',
        settings: { currency: 'USD' },
        settingsRows: [
          setting(1, 'currency', 'USD'),
          setting('2' as unknown as number, 'currency', ''),
        ],
        accounts: [account(1, 1, 'Everyday', 'USD'), account(2, 2, 'Joint', 'EUR')],
      })
    );
    expect(await currencies()).toEqual([
      ['Me', 'USD'],
      ['Partner', 'USD'],
    ]);
    expect((await stored()).map((row) => row[2])).toEqual(['USD', 'USD']);
    expect(answer.accounts_relabelled).toEqual([
      { name: 'Joint', profile: 'Partner', from: 'EUR', to: 'USD' },
    ]);
  });

  it('names an account made there in a profile that came from an account in another one', async () => {
    const answer = await restore(
      file({
        storage_mode: 'serverless',
        settings: { currency: 'EUR' },
        settingsRows: [setting(1, 'currency', 'EUR'), setting(2, 'currency', 'USD')],
        accounts: [
          account(1, 1, 'Everyday', 'EUR'),
          account(2, 2, 'Till', 'USD'),
          account(3, 2, 'Cash box', 'EUR'),
        ],
      })
    );
    expect((await stored()).map((row) => row[2])).toEqual(['EUR', 'USD', 'USD']);
    expect(answer.accounts_relabelled).toEqual([
      { name: 'Cash box', profile: 'Partner', from: 'EUR', to: 'USD' },
    ]);
  });
});
