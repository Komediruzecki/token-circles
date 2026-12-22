/**
 * Creates that count once, however often they are sent (src/once.ts, shared/once.ts). A second send
 * after an answer that never came used to add the same money twice.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { sweepOnceKeys } from '../src/once';
import { dbThatRefuses, realDb, withDb } from './helpers/racing-db';
import { sessionCookie } from './helpers/session';

const USER = 8760;
const OTHER = 8761;
const PROFILE = 87600;
const OTHER_PROFILE = 87610;
const KEY = '6f1d2c3b-4a59-4e68-8c77-0123456789ab';
let cookie = '';
let otherCookie = '';
let goal = 0;

const row = <T>(sql: string, ...args: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...args)
    .first<T>();

beforeEach(async () => {
  for (const id of [USER, OTHER]) {
    await env.DB.prepare('DELETE FROM once_keys WHERE user_id = ?').bind(id).run();
    await env.DB.prepare('DELETE FROM profiles WHERE user_id = ?').bind(id).run();
    await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
    await env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan) VALUES (?, ?, 'password', 1, 'advanced')"
    )
      .bind(id, `once-${id}@example.com`)
      .run();
  }
  await env.DB.batch([
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Home')").bind(
      PROFILE,
      USER
    ),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Theirs')").bind(
      OTHER_PROFILE,
      OTHER
    ),
  ]);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
  otherCookie = (await sessionCookie(OTHER, 'password', env)).split(';')[0]!;
  const made = await post('/api/savings-goals', { name: 'Boat', target_amount: 1000 }, null);
  goal = ((await made.json()) as { id: number }).id;
});

interface Sender {
  cookie: string;
  profile: number;
}

function request(path: string, body: unknown, key: string | null, who: Sender): Request {
  return new Request(`https://example.com${path}`, {
    method: 'POST',
    headers: {
      Cookie: who.cookie,
      'Content-Type': 'application/json',
      'X-Profile-Id': String(who.profile),
      ...(key === null ? {} : { 'Idempotency-Key': key }),
    },
    body: JSON.stringify(body),
  });
}

const post = (
  path: string,
  body: unknown,
  key: string | null = KEY,
  who: Sender = { cookie, profile: PROFILE }
): Promise<Response> => SELF.fetch(request(path, body, key, who));

const contribution = (amount: number) =>
  request(`/api/savings-goals/${goal}/contribute`, { amount }, KEY, { cookie, profile: PROFILE });

const contribute = (amount: number, key: string | null = KEY) =>
  post(`/api/savings-goals/${goal}/contribute`, { amount }, key);

const saved = async () =>
  (await row<{ current_amount: number }>(
    'SELECT current_amount FROM savings_goals WHERE id = ?',
    goal
  ))!.current_amount;

/** The key as a first send leaves it that has not ended, sent at `sentAt`. */
const leaveOpen = (sentAt: number) =>
  env.DB.prepare(
    'UPDATE once_keys SET status = NULL, answer = NULL, sent_at = ? WHERE user_id = ? AND key = ?'
  )
    .bind(sentAt, USER, KEY)
    .run();

const kept = () =>
  row<{ status: number | null; answer: string | null }>(
    'SELECT status, answer FROM once_keys WHERE user_id = ? AND key = ?',
    USER,
    KEY
  );

describe('a create sent again with its key', () => {
  it('counts once, and is answered with what the first one saved', async () => {
    const first = await contribute(50);
    expect(first.status).toBe(200);
    expect(first.headers.get('Idempotency-Replayed')).toBeNull();
    const again = await contribute(50);
    expect(again.status).toBe(200);
    expect(again.headers.get('Idempotency-Replayed')).toBe('true');
    expect(await again.json()).toEqual(await first.json());
    expect(await saved()).toBe(50);
  });

  it('counts each time with a key of its own, or with none', async () => {
    await contribute(50);
    await contribute(50, '7f1d2c3b-4a59-4e68-8c77-0123456789ab');
    await contribute(50, null);
    await contribute(50, null);
    expect(await saved()).toBe(200);
  });

  it('counts once when both sends arrive together', async () => {
    const answers = await Promise.all([contribute(50), contribute(50), contribute(50)]);
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200]);
    expect(await saved()).toBe(50);
  });

  it('is saved with its answer kept even when nobody waits for it any more', async () => {
    // A client that disconnects may have its Worker stopped (Cloudflare, Workers limits). What was
    // handed to waitUntil still runs: here only that is waited for, never the response.
    const running: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (work: Promise<unknown>) => void running.push(work),
      passThroughOnException: () => {},
      props: {},
    } as unknown as ExecutionContext;
    void worker.fetch(contribution(50), env, ctx);
    await vi.waitFor(() => expect(running.length).toBeGreaterThan(0), { timeout: 5000 });
    await Promise.all(running);
    expect(await kept()).toMatchObject({ status: 200 });
    expect((await contribute(50)).headers.get('Idempotency-Replayed')).toBe('true');
    expect(await saved()).toBe(50);
  });

  it('adds no second goal, loan or bill', async () => {
    const creates: [string, unknown, string][] = [
      ['/api/savings-goals', { name: 'Bike', target_amount: 300 }, 'savings_goals'],
      [
        '/api/loans',
        {
          name: 'Sofa',
          principal: 900,
          interest_rate: 5,
          term_months: 12,
          start_date: '2026-01-01',
        },
        'loans',
      ],
      [
        '/api/bills',
        { name: 'Water', amount: 20, due_date: '2026-12-28', frequency: 'monthly', type: 'bill' },
        'bills',
      ],
    ];
    for (const [i, [path, body, table]] of creates.entries()) {
      const key = `${i}f1d2c3b-4a59-4e68-8c77-0123456789ab`;
      const count = async () =>
        (await row<{ n: number }>(
          `SELECT COUNT(*) AS n FROM ${table} WHERE profile_id = ?`,
          PROFILE
        ))!.n;
      const before = await count();
      const first = await post(path, body, key);
      expect(first.ok, `${path} ${await first.clone().text()}`).toBe(true);
      const again = await post(path, body, key);
      expect(again.headers.get('Idempotency-Replayed'), path).toBe('true');
      expect(await count(), path).toBe(before + 1);
    }
  });
});

describe('a key', () => {
  it('is let go of when the create is refused, so the next press is a first one', async () => {
    expect((await contribute(-5)).status).toBeGreaterThanOrEqual(400);
    expect(await kept()).toBeNull();
    expect((await contribute(50)).headers.get('Idempotency-Replayed')).toBeNull();
    expect(await saved()).toBe(50);
  });

  it('sent with another amount is refused, and adds nothing', async () => {
    await contribute(50);
    const other = await contribute(60);
    expect(other.status).toBe(422);
    expect(await saved()).toBe(50);
  });

  it("is one account's: another account's create with the same key goes through", async () => {
    await contribute(50);
    const theirs = await post('/api/savings-goals', { name: 'Theirs', target_amount: 10 }, KEY, {
      cookie: otherCookie,
      profile: OTHER_PROFILE,
    });
    expect(theirs.ok).toBe(true);
    expect(theirs.headers.get('Idempotency-Replayed')).toBeNull();
    expect(((await theirs.json()) as { name?: string }).name ?? 'Theirs').toBe('Theirs');
  });

  it('whose first send is still being handled says so, and adds nothing', async () => {
    await contribute(50);
    await leaveOpen(Date.now());
    const waiting = await contribute(50);
    expect(waiting.status).toBe(409);
    expect(((await waiting.json()) as { code: string }).code).toBe('STILL_SAVING');
    expect(await saved()).toBe(50);
  });

  it('whose first send ended without a word says it once, and then the person decides', async () => {
    await contribute(50);
    await leaveOpen(Date.now() - 2 * 60_000);
    const unknown = await contribute(50);
    expect(unknown.status).toBe(409);
    expect(await unknown.json()).toEqual({
      error:
        "Token Circles can't tell whether this was saved. Check whether it's there before you try again.",
      code: 'END_UNKNOWN',
    });
    expect(await saved()).toBe(50);
    expect((await contribute(50)).status).toBe(200);
    expect(await saved()).toBe(100);
  });

  it('that could not be written down stops the create: nothing runs that might count twice', async () => {
    const { db, refused } = dbThatRefuses(realDb, /INSERT INTO once_keys/, 1);
    const answer = await withDb(db, () => contribute(50));
    expect(refused()).toBe(1);
    expect(answer.status).toBe(500);
    expect(await saved()).toBe(0);
    await contribute(50);
    await contribute(50);
    expect(await saved()).toBe(50);
  });

  it('whose answer could not be kept is not run again without a word', async () => {
    const { db, refused } = dbThatRefuses(realDb, /UPDATE once_keys/, 1);
    expect((await withDb(db, () => contribute(50))).status).toBe(200);
    expect(refused()).toBe(1);
    expect((await contribute(50)).status).toBe(409);
    expect(await saved()).toBe(50);
  });

  it('for a profile that is not there gets the route’s own answer', async () => {
    const wanted = { name: 'Nowhere', target_amount: 10 };
    const who = { cookie, profile: 999_999 };
    const plain = await post('/api/savings-goals', wanted, null, who);
    const keyed = await post('/api/savings-goals', wanted, KEY, who);
    expect(keyed.status).toBe(plain.status);
    expect(keyed.status).toBeLessThan(500);
  });

  it('never keeps the answer of a route that hands out a secret', async () => {
    const token = await post('/api/account/api-tokens', { name: 'Script', scopes: ['read'] });
    expect(token.status).toBeLessThan(500);
    expect(await kept()).toBeNull();
  });

  it('goes with the profile the create went to, and with no other', async () => {
    const second = PROFILE + 1;
    await env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Work')")
      .bind(second, USER)
      .run();
    await contribute(50);
    await post('/api/savings-goals', { name: 'Desk', target_amount: 10 }, `${KEY}2`, {
      cookie,
      profile: second,
    });
    const keys = async () =>
      (
        await env.DB.prepare('SELECT key FROM once_keys WHERE user_id = ? ORDER BY key')
          .bind(USER)
          .all<{ key: string }>()
      ).results.map((one) => one.key);
    expect(await keys()).toEqual([KEY, `${KEY}2`]);
    const gone = await SELF.fetch(`https://example.com/api/profiles/${second}`, {
      method: 'DELETE',
      headers: { Cookie: cookie, 'X-Profile-Id': String(PROFILE) },
    });
    expect(gone.ok, await gone.text()).toBe(true);
    expect(await keys()).toEqual([KEY]);
  });

  it('goes after a day, and with everything else the person erases', async () => {
    await contribute(50);
    await sweepOnceKeys(env);
    expect(await kept()).not.toBeNull();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 25 * 3_600_000);
    await sweepOnceKeys(env);
    vi.restoreAllMocks();
    expect(await kept()).toBeNull();

    await contribute(50);
    const cleared = await SELF.fetch('https://example.com/api/clear-all', {
      method: 'DELETE',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    });
    expect(cleared.status).toBe(200);
    expect(await kept()).toBeNull();
  });
});
