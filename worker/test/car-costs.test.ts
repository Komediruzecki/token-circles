/**
 * `/api/calculator/car-costs` on the Worker: who may read and change a profile's cars, whose year a
 * car's first registration is checked against, and a restored backup.
 *
 * The contract scenario (shared/contract/scenarios/carCosts.ts) holds what both runtimes answer.
 * Every name and amount here is invented.
 */
import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyCarPlan } from '../../shared/carCosts/plan';
import { HOUSEHOLD_ACCESS, SUMMARY_ONLY } from '../../shared/householdAccess';
import { sessionCookie } from './helpers/session';

const PATH = '/api/calculator/car-costs';
const OWNER = { id: 9721, profile: 97210 };
const MEMBER = { id: 9722, profile: 97220 };
const HOUSEHOLD = 97200;
const CAR = { ...emptyCarPlan(), name: 'Hatchback', worth: 9500, worthOn: '2026-06-01' };

let owner = '';
let member = '';

const cookieOf = async (user: number) =>
  (await sessionCookie(user, 'password', env)).split(';')[0]!;

beforeEach(async () => {
  for (const t of [
    'settings',
    'household_members',
    'rate_limits',
    'profiles',
    'households',
    'users',
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
  for (const user of [OWNER, MEMBER]) {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO users (id, email, auth_provider, email_verified, token_version, plan) VALUES (?, ?, 'password', 1, 1, 'ultimate')"
      ).bind(user.id, `car-${user.id}@example.com`),
      env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Me')").bind(
        user.profile,
        user.id
      ),
    ]);
  }
  await env.DB.prepare("INSERT INTO households (id, name, created_by) VALUES (?, 'Birch', ?)")
    .bind(HOUSEHOLD, OWNER.id)
    .run();
  for (const user of [OWNER, MEMBER]) {
    await env.DB.prepare(
      'INSERT INTO household_members (household_id, user_id, role) VALUES (?, ?, ?)'
    )
      .bind(HOUSEHOLD, user.id, user === OWNER ? 'owner' : 'member')
      .run();
  }
  owner = await cookieOf(OWNER.id);
  member = await cookieOf(MEMBER.id);
});

afterEach(() => {
  vi.useRealTimers();
});

function send(
  cookie: string,
  method: string,
  path: string,
  profile: number,
  body?: unknown,
  zone?: string
) {
  return SELF.fetch(`https://api.example.com${path}`, {
    method,
    headers: {
      Cookie: cookie,
      'Content-Type': 'application/json',
      'X-Profile-Id': String(profile),
      ...(zone ? { 'X-Time-Zone': zone } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const share = (visibility: string) =>
  env.DB.prepare('UPDATE profiles SET visibility = ?, household_id = ? WHERE id = ?')
    .bind(visibility, HOUSEHOLD, OWNER.profile)
    .run();

describe('a shared profile’s cars', () => {
  beforeEach(async () => {
    expect((await send(owner, 'PUT', PATH, OWNER.profile, { cars: [CAR] })).status).toBe(200);
  });

  it('are read and left alone by someone who may view', async () => {
    await share('household_view');
    const read = await send(member, 'GET', PATH, OWNER.profile);
    expect(await read.json()).toEqual({ cars: [CAR] });
    const write = await send(member, 'PUT', PATH, OWNER.profile, { cars: [] });
    expect(write.status).toBe(403);
    expect(await write.json()).toMatchObject({ error: HOUSEHOLD_ACCESS.viewOnly });
    expect(await (await send(owner, 'GET', PATH, OWNER.profile)).json()).toEqual({ cars: [CAR] });
  });

  it('are changed by someone who may edit', async () => {
    await share('household_shared');
    const write = await send(member, 'PUT', PATH, OWNER.profile, { cars: [] });
    expect(write.status).toBe(200);
    expect(await (await send(owner, 'GET', PATH, OWNER.profile)).json()).toEqual({ cars: [] });
  });

  it('are not told to someone who sees totals only', async () => {
    await share('household_summary');
    const read = await send(member, 'GET', PATH, OWNER.profile);
    expect(read.status).toBe(403);
    expect(await read.json()).toMatchObject({
      error: HOUSEHOLD_ACCESS.summaryOnly,
      code: SUMMARY_ONLY,
    });
    const write = await send(member, 'PUT', PATH, OWNER.profile, { cars: [] });
    expect(write.status).toBe(403);
    expect(await write.json()).toMatchObject({ error: HOUSEHOLD_ACCESS.totalsOnly });
  });
});

describe('what a shared profile’s entries say about a car', () => {
  const today = new Date();
  const lastMonths = [1, 2, 3].map((back) =>
    new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 10))
      .toISOString()
      .slice(0, 10)
  );
  const both = JSON.stringify([MEMBER.profile, OWNER.profile]);

  beforeEach(async () => {
    for (const table of ['loan_payments', 'transactions', 'categories', 'bills', 'loans']) {
      await env.DB.prepare(`DELETE FROM ${table}`).run();
    }
    await env.DB.prepare(
      "INSERT INTO categories (id, profile_id, name, type) VALUES (97, ?, 'Fuel', 'expense')"
    )
      .bind(OWNER.profile)
      .run();
    for (const date of lastMonths) {
      for (const amount of [40, 50, 60]) {
        await env.DB.prepare(
          "INSERT INTO transactions (profile_id, type, date, amount, category_id, description) VALUES (?, 'expense', ?, ?, 97, 'Fuel')"
        )
          .bind(OWNER.profile, date, amount)
          .run();
      }
    }
    await env.DB.prepare(
      "INSERT INTO bills (profile_id, name, amount, due_date, frequency) VALUES (?, 'Car Insurance', 30, '2026-01-15', 'monthly')"
    )
      .bind(OWNER.profile)
      .run();
  });

  const read = (profile: number, profiles?: string) =>
    SELF.fetch(`https://api.example.com${PATH}/entries`, {
      headers: {
        Cookie: member,
        'X-Profile-Id': String(profile),
        ...(profiles ? { 'X-Profile-Ids': profiles } : {}),
      },
    });

  it('is summed for someone who may view them', async () => {
    await share('household_view');
    const found = await read(MEMBER.profile, both);
    expect(await found.json()).toMatchObject({
      months: [...lastMonths].reverse().map((date) => date.slice(0, 7)),
      groups: [{ category: 97, entries: 9, cents: [15000, 15000, 15000] }],
      bills: [{ name: 'Car Insurance', cents: 36000 }],
    });
  });

  it('leaves an entry linked to a loan to the loan', async () => {
    await share('household_view');
    await env.DB.prepare(
      "INSERT INTO loans (id, profile_id, name, principal, interest_rate, start_date, term_months) VALUES (41, ?, 'Car Loan', 12000, 0, '2026-01-01', 60)"
    )
      .bind(OWNER.profile)
      .run();
    const entry = await env.DB.prepare(
      'SELECT id FROM transactions WHERE profile_id = ? AND amount = 60 AND date = ?'
    )
      .bind(OWNER.profile, lastMonths[0])
      .first<{ id: number }>();
    await env.DB.prepare(
      "INSERT INTO loan_payments (profile_id, loan_id, transaction_id, due_date, role, amount, found_by, run_id) VALUES (?, 41, ?, ?, 'installment', 60, 'person', 'test')"
    )
      .bind(OWNER.profile, entry!.id, lastMonths[0])
      .run();
    const found = await read(MEMBER.profile, both);
    expect(await found.json()).toMatchObject({
      groups: [{ category: 97, entries: 8, cents: [15000, 15000, 9000] }],
      loans: [{ id: 41, spent: 6000 }],
    });
  });

  it('is not told to someone who sees totals only, or who shares nothing', async () => {
    const nothing = { months: [], groups: [], categories: [], bills: [], loans: [], pay: null };
    // Private: the id is dropped, and the person reads their own.
    expect(await (await read(MEMBER.profile, both)).json()).toEqual(nothing);
    await share('household_summary');
    expect(await (await read(MEMBER.profile, both)).json()).toEqual(nothing);
    const alone = await read(OWNER.profile);
    expect(alone.status).toBe(403);
    expect(await alone.json()).toMatchObject({
      error: HOUSEHOLD_ACCESS.summaryOnly,
      code: SUMMARY_ONLY,
    });
  });
});

describe('the year a car was first registered', () => {
  it('may be the person’s own, when UTC is still in the year before', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T23:30:00Z') });
    owner = await cookieOf(OWNER.id);
    const cars = [{ registeredYear: 2027 }];
    expect((await send(owner, 'PUT', PATH, OWNER.profile, { cars }, 'Asia/Tokyo')).status).toBe(
      200
    );
    expect((await send(owner, 'PUT', PATH, OWNER.profile, { cars }, 'Etc/UTC')).status).toBe(400);
  });
});

describe('a local-first backup’s cars', () => {
  it('are restored under their profiles', async () => {
    const theirs = { ...CAR, name: 'Estate' };
    const res = await send(owner, 'POST', '/api/import', OWNER.profile, {
      version: '3.0.0',
      storage_mode: 'serverless',
      profiles: [
        { id: 1, name: 'First', created_at: '2026-01-01' },
        { id: 2, name: 'Second', created_at: '2026-01-01' },
      ],
      settings: {
        currency: 'EUR',
        'car_costs:1': { cars: [CAR] },
        'car_costs:2': { cars: [theirs] },
      },
      settingsRows: [
        { key: 'car_costs:1', value: JSON.stringify({ cars: [CAR] }), profile_id: 1 },
        { key: 'car_costs:2', value: JSON.stringify({ cars: [theirs] }), profile_id: 2 },
      ],
    });
    expect(res.status, await res.clone().text()).toBe(200);
    const { results } = await env.DB.prepare('SELECT id, name FROM profiles WHERE user_id = ?')
      .bind(OWNER.id)
      .all<{ id: number; name: string }>();
    const id = Object.fromEntries(results.map((row) => [row.name, row.id]));
    expect(await (await send(owner, 'GET', PATH, id.First!)).json()).toEqual({ cars: [CAR] });
    expect(await (await send(owner, 'GET', PATH, id.Second!)).json()).toEqual({ cars: [theirs] });
  });

  it('keep naming their categories, bills and loans, which get new ids', async () => {
    const picks = [
      { from: 'category', id: 12, part: 'energy' },
      { from: 'rest', id: 13, part: null },
      { from: 'bill', id: 12, part: 'insurance' },
      { from: 'loan', id: 12, part: 'loan' },
      { from: 'seen', id: 'parking', part: 'parking' },
    ];
    const at = { profile_id: 1, created_at: '2026-01-01' };
    const res = await send(owner, 'POST', '/api/import', OWNER.profile, {
      version: '3.0.0',
      storage_mode: 'serverless',
      profiles: [{ id: 1, name: 'First', created_at: '2026-01-01' }],
      categories: [
        { ...at, id: 12, name: 'Fuel', type: 'expense', color: '#aa5500', icon: 'tag' },
        { ...at, id: 13, name: 'Transportation', type: 'expense', color: '#aa5500', icon: 'tag' },
      ],
      bills: [
        {
          ...at,
          id: 12,
          name: 'Car Insurance',
          amount: 30,
          due_date: '2026-01-15',
          frequency: 'monthly',
        },
      ],
      loans: [
        {
          ...at,
          id: 12,
          name: 'Car Loan',
          principal: 9000,
          interest_rate: 5,
          term_months: 36,
          start_date: '2026-01-01',
        },
      ],
      settingsRows: [
        {
          key: 'car_costs:1',
          value: JSON.stringify({ cars: [{ ...CAR, picks }] }),
          profile_id: 1,
        },
      ],
    });
    expect(res.status, await res.clone().text()).toBe(200);
    const profile = await env.DB.prepare(
      "SELECT id FROM profiles WHERE user_id = ? AND name = 'First'"
    )
      .bind(OWNER.id)
      .first<{ id: number }>();
    const idOf = async (table: string, name: string) =>
      (await env.DB.prepare(`SELECT id FROM ${table} WHERE profile_id = ? AND name = ?`)
        .bind(profile!.id, name)
        .first<{ id: number }>())!.id;
    const saved = await (
      await send(owner, 'GET', PATH, profile!.id)
    ).json<{
      cars: { picks: unknown[] }[];
    }>();
    const fuel = await idOf('categories', 'Fuel');
    expect(fuel).not.toBe(12);
    expect(saved.cars[0]!.picks).toEqual([
      { from: 'category', id: fuel, part: 'energy' },
      { from: 'rest', id: await idOf('categories', 'Transportation'), part: null },
      { from: 'bill', id: await idOf('bills', 'Car Insurance'), part: 'insurance' },
      { from: 'loan', id: await idOf('loans', 'Car Loan'), part: 'loan' },
      { from: 'seen', id: 'parking', part: 'parking' },
    ]);
  });
});
