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
import {
  SUMMARY_ONLY_REFUSAL,
  TOTALS_ONLY_WRITE_REFUSAL,
  VIEW_ONLY_REFUSAL,
} from '../../shared/householdAccess';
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
    expect(await write.json()).toMatchObject({ error: VIEW_ONLY_REFUSAL });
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
    expect(await read.json()).toMatchObject({ error: SUMMARY_ONLY_REFUSAL });
    const write = await send(member, 'PUT', PATH, OWNER.profile, { cars: [] });
    expect(write.status).toBe(403);
    expect(await write.json()).toMatchObject({ error: TOTALS_ONLY_WRITE_REFUSAL });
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
});
