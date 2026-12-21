/**
 * Households hardening from the 16 Dec release review (docs: FINDINGS H-S1, H-S2, H-S4, H-S5,
 * H-N2, H-N3, H-N5, H-N7):
 * - the inviter hears about every join, by mail and in Activity;
 * - one invited address gets at most a few invite mails a day;
 * - household names that look alike count as the same name, on create and on accept;
 * - the HH-105 replay guard, the #798 SQL guard and the inbox expiry filter each have a test that
 *   fails when they are taken out;
 * - the household routes that send no mail are rate limited;
 * - the MCP people tools name no profile another account owns (HH-207);
 * - a View only read of the savings goals writes nothing.
 *
 * Every person, household, address and amount here is invented.
 */
import { createExecutionContext, env, SELF, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import worker, { type Env } from '../src/index';
import { hashPassword } from '../src/auth';
import { mintApiToken } from '../src/apitoken';
import { sha256Hex } from '../src/email-verification';
import {
  householdNameKey,
  normalizeHouseholdName,
  validateHouseholdName,
} from '../../shared/householdSchema';
import { dbWithStep, realDb, withDb } from './helpers/racing-db';

const PASSWORD = 'correct horse battery staple';
const ANA = { id: 9960, email: 'ana-harden@example.test', username: 'Ana H', profile: 99601 };
const BEN = { id: 9961, email: 'ben-harden@example.test', username: 'Ben H', profile: 99611 };
const LUKA = { id: 9962, email: 'luka-harden@example.test', username: 'Luka H', profile: 99621 };
const NORA_ADDRESS = 'nora-harden@example.test';

const APP = 'https://app.example.test';
const API = 'https://api.example.test';
const MAIL_ENV = {
  ...(env as unknown as Env),
  CORS_ORIGIN: APP,
  APP_ORIGINS: APP,
  API_PUBLIC_ORIGIN: API,
  ABOUT_ORIGIN: 'https://about.example.test',
  RESEND_API_KEY: 'rk_test',
} as Env;

interface SentMail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

const realFetch = globalThis.fetch;
let sentMails: SentMail[] = [];
let resendStatus = 200;
const cookies = new Map<number, string>();

async function clearDb() {
  for (const t of [
    'household_invites',
    'household_members',
    'savings_goals',
    'people',
    'transactions',
    'categories',
    'api_tokens',
    'auth_sessions',
    'auth_logs',
    'rate_limits',
    'profiles',
    'households',
    'users',
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
}

async function signIn(email: string): Promise<string> {
  const res = await SELF.fetch('https://api.example.com/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  expect(res.status).toBe(200);
  return res.headers.get('Set-Cookie')!.split(';')[0]!;
}

/** A request through the Worker with mail configured, so the test sees what it sends. */
async function call(
  user: { id: number },
  method: string,
  path: string,
  body?: unknown,
  extra?: Record<string, string>
): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(`${API}${path}`, {
      method,
      headers: {
        Origin: APP,
        Cookie: cookies.get(user.id)!,
        'CF-Connecting-IP': '203.0.113.90',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(extra ?? {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    MAIL_ENV,
    ctx
  );
  await waitOnExecutionContext(ctx);
  return res;
}

/** A request through SELF, so a test can swap the Worker's database (racing-db's withDb). */
function req(user: { id: number }, method: string, path: string, body?: unknown) {
  return SELF.fetch(`https://api.example.com${path}`, {
    method,
    headers: {
      Cookie: cookies.get(user.id)!,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function newHousehold(user: { id: number }, name: string): Promise<number> {
  const r = await call(user, 'POST', '/api/households', { name });
  expect(r.status).toBe(201);
  return ((await r.json()) as { id: number }).id;
}

async function invite(
  user: { id: number },
  householdId: number,
  email: string,
  role = 'member'
): Promise<number> {
  const r = await call(user, 'POST', `/api/households/${householdId}/invites`, { email, role });
  expect(r.status).toBe(201);
  return ((await r.json()) as { id: number }).id;
}

async function isMember(householdId: number, userId: number): Promise<boolean> {
  const row = await env.DB.prepare(
    'SELECT 1 AS ok FROM household_members WHERE household_id = ? AND user_id = ?'
  )
    .bind(householdId, userId)
    .first();
  return row !== null;
}

/** A RegExp-shaped matcher that matches only the `n`th statement `re` matches. */
function nthMatch(re: RegExp, n: number): RegExp {
  let seen = 0;
  return { test: (sql: string) => re.test(sql) && ++seen === n } as unknown as RegExp;
}

beforeEach(async () => {
  await clearDb();
  sentMails = [];
  resendStatus = 200;
  cookies.clear();
  const hash = await hashPassword(PASSWORD);
  for (const u of [ANA, BEN, LUKA]) {
    await env.DB.prepare(
      "INSERT INTO users (id, email, username, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, ?, ?, ?, 'password', 1, 1, 'ultimate')"
    )
      .bind(u.id, u.email, u.username, hash)
      .run();
    await env.DB.prepare(
      "INSERT INTO profiles (id, user_id, name, visibility) VALUES (?, ?, ?, 'private')"
    )
      .bind(u.profile, u.id, `${u.username} own profile`)
      .run();
    cookies.set(u.id, await signIn(u.email));
  }
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('api.resend.com')) {
      if (resendStatus >= 400) {
        return new Response('{"message":"upstream failure"}', { status: resendStatus });
      }
      sentMails.push(JSON.parse(String(init?.body ?? '{}')) as SentMail);
      return new Response('{"id":"re_harden"}', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return realFetch(input as RequestInfo, init);
  }) as typeof fetch;
});

afterEach(async () => {
  globalThis.fetch = realFetch;
  await clearDb();
});

describe('H-S1: the inviter hears about every join', () => {
  it('mails the inviter, naming the address that joined and linking to the household members', async () => {
    const hid = await newHousehold(ANA, 'Linden 4');
    const inviteId = await invite(ANA, hid, BEN.email);
    sentMails = [];

    const accepted = await call(BEN, 'POST', `/api/households/invites/${inviteId}/accept`);
    expect(accepted.status).toBe(200);

    expect(sentMails).toHaveLength(1);
    const mail = sentMails[0]!;
    expect(mail.to).toBe(ANA.email);
    expect(mail.subject).toBe('Someone joined your Token Circles household');
    const link = `${APP}/#settings?tab=household&amp;household=${hid}`;
    expect(mail.html).toContain(link);
    expect(mail.text).toContain(`${APP}/#settings?tab=household&household=${hid}`);
    for (const body of [mail.html, mail.text]) {
      expect(body).toContain(BEN.email);
      expect(body).toContain('Linden 4');
      // The joiner chose their username; the mail names them by the address they confirmed.
      expect(body).not.toContain(BEN.username);
    }
  });

  it('tells the inviter when the legacy token route is used too', async () => {
    const hid = await newHousehold(ANA, 'Token Flat');
    const rawToken = 'b'.repeat(48);
    await env.DB.prepare(
      "INSERT INTO household_invites (household_id, invited_email, role, token_hash, invited_by, expires_at) VALUES (?, ?, 'member', ?, ?, datetime('now', '+2 days'))"
    )
      .bind(hid, BEN.email, await sha256Hex(rawToken), ANA.id)
      .run();

    const accepted = await call(BEN, 'POST', '/api/households/invites/accept', {
      token: rawToken,
    });
    expect(accepted.status).toBe(200);
    expect(sentMails.map((m) => [m.to, m.subject])).toEqual([
      [ANA.email, 'Someone joined your Token Circles household'],
    ]);
  });

  it('keeps the join when the notice cannot be sent', async () => {
    const hid = await newHousehold(ANA, 'Outage Flat');
    const inviteId = await invite(ANA, hid, BEN.email);
    resendStatus = 500;
    expect((await call(BEN, 'POST', `/api/households/invites/${inviteId}/accept`)).status).toBe(
      200
    );
    expect(await isMember(hid, BEN.id)).toBe(true);
  });

  it("lists the join in the inviter's Activity, for the inviter only, until the person is removed", async () => {
    const hid = await newHousehold(ANA, 'Linden 4');
    const inviteId = await invite(ANA, hid, BEN.email, 'admin');
    expect((await call(BEN, 'POST', `/api/households/invites/${inviteId}/accept`)).status).toBe(
      200
    );

    const joins = (await (await call(ANA, 'GET', '/api/households/joins')).json()) as Array<
      Record<string, unknown>
    >;
    expect(joins).toEqual([
      expect.objectContaining({
        invite_id: inviteId,
        household_id: hid,
        household_name: 'Linden 4',
        user_id: BEN.id,
        username: BEN.username,
        email: BEN.email,
        role: 'admin',
      }),
    ]);
    expect(typeof joins[0]!.joined_at).toBe('string');

    // The person who joined and an outsider see nothing.
    expect(await (await call(BEN, 'GET', '/api/households/joins')).json()).toEqual([]);
    expect(await (await call(LUKA, 'GET', '/api/households/joins')).json()).toEqual([]);

    // Removing the person clears the entry: there is nothing left to act on.
    expect((await call(ANA, 'DELETE', `/api/households/${hid}/members/${BEN.id}`)).status).toBe(
      200
    );
    expect(await (await call(ANA, 'GET', '/api/households/joins')).json()).toEqual([]);
  });

  it('drops a join from Activity after two weeks', async () => {
    const hid = await newHousehold(ANA, 'Linden 4');
    const inviteId = await invite(ANA, hid, BEN.email);
    expect((await call(BEN, 'POST', `/api/households/invites/${inviteId}/accept`)).status).toBe(
      200
    );
    await env.DB.prepare(
      "UPDATE household_invites SET accepted_at = datetime('now', '-15 days') WHERE id = ?"
    )
      .bind(inviteId)
      .run();
    expect(await (await call(ANA, 'GET', '/api/households/joins')).json()).toEqual([]);
  });
});

describe('H-S2: one invited address gets at most five invite mails a day', () => {
  it('refuses the sixth invite to one address in a day, across inviters', async () => {
    const anaHouse = await newHousehold(ANA, 'Ana Cap House');
    const benHouse = await newHousehold(BEN, 'Ben Cap House');
    const lukaHouse = await newHousehold(LUKA, 'Luka Cap House');
    const sendTo = (user: { id: number }, hid: number, ip: string) =>
      call(
        user,
        'POST',
        `/api/households/${hid}/invites`,
        { email: NORA_ADDRESS },
        {
          'CF-Connecting-IP': ip,
        }
      );
    // The hourly per-address cap (3) is older; move its window on to reach the daily one.
    const nextHour = () =>
      env.DB.prepare(
        "UPDATE rate_limits SET reset_at = 0 WHERE bucket LIKE 'household-invite-target:%'"
      ).run();

    for (let i = 0; i < 3; i++)
      expect((await sendTo(ANA, anaHouse, '198.51.100.21')).status).toBe(201);
    expect((await sendTo(ANA, anaHouse, '198.51.100.21')).status).toBe(429);
    await nextHour();
    for (let i = 0; i < 2; i++)
      expect((await sendTo(BEN, benHouse, '198.51.100.22')).status).toBe(201);
    const sixth = await sendTo(BEN, benHouse, '198.51.100.22');
    expect(sixth.status).toBe(429);
    expect(sixth.headers.get('Retry-After')).toBeTruthy();
    await nextHour();
    expect((await sendTo(LUKA, lukaHouse, '198.51.100.23')).status).toBe(429);

    expect(sentMails.filter((m) => m.to === NORA_ADDRESS)).toHaveLength(5);
  });
});

describe('H-S4: household names that look alike are the same name', () => {
  it('normalises a name: NFKC, no format characters, one space, trimmed', () => {
    expect(normalizeHouseholdName('Linden  Street')).toBe('Linden Street');
    expect(normalizeHouseholdName('Ｈｏｍｅ')).toBe('Home');
    expect(normalizeHouseholdName('Ho​me')).toBe('Home');
    expect(normalizeHouseholdName('‮Home⁦')).toBe('Home');
    expect(normalizeHouseholdName(' \tHome \n Flat ')).toBe('Home Flat');
    expect(validateHouseholdName('  Linden   Street ')).toEqual({
      ok: true,
      name: 'Linden Street',
    });
    expect(validateHouseholdName('​‍')).toEqual({
      ok: false,
      error: 'Household name is required',
    });
    expect(householdNameKey('ＨＯＭＥ ')).toBe(householdNameKey('home'));
  });

  it('refuses look-alike names on create and stores the normalised name', async () => {
    await newHousehold(ANA, 'Home');
    for (const name of ['Ｈｏｍｅ', 'Ho​me', 'HOME', ' Home  ']) {
      expect((await call(ANA, 'POST', '/api/households', { name })).status, name).toBe(409);
    }
    const hid = await newHousehold(ANA, 'Linden  ​Street');
    expect((await call(ANA, 'POST', '/api/households', { name: 'Linden Street' })).status).toBe(
      409
    );
    const stored = await env.DB.prepare('SELECT name FROM households WHERE id = ?')
      .bind(hid)
      .first<{ name: string }>();
    expect(stored?.name).toBe('Linden Street');
  });

  it('refuses to join a household whose name matches one you already belong to', async () => {
    // A name stored before normalisation still counts.
    await env.DB.prepare(
      "INSERT INTO households (id, name, created_by) VALUES (99690, 'Shared​ Name', ?)"
    )
      .bind(BEN.id)
      .run();
    await env.DB.prepare(
      "INSERT INTO household_members (household_id, user_id, role) VALUES (99690, ?, 'owner')"
    )
      .bind(BEN.id)
      .run();
    const anaHouse = await newHousehold(ANA, 'shared  name');
    const inviteId = await invite(ANA, anaHouse, BEN.email);

    const refused = await call(BEN, 'POST', `/api/households/invites/${inviteId}/accept`);
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: string }).error).toBe(
      'You already belong to a household named "Shared Name", so you cannot join another one with that name.'
    );
    expect(await isMember(anaHouse, BEN.id)).toBe(false);
    // The invite is not used up: it stays pending until it expires or is declined.
    const row = await env.DB.prepare('SELECT accepted_at FROM household_invites WHERE id = ?')
      .bind(inviteId)
      .first<{ accepted_at: string | null }>();
    expect(row).toEqual({ accepted_at: null });
  });

  it('refuses a join when a same-named household lands between the check and the write', async () => {
    const anaHouse = await newHousehold(ANA, 'Race Name');
    const inviteId = await invite(ANA, anaHouse, BEN.email);

    const racing = dbWithStep(
      realDb,
      /SELECT h\.id, h\.name\s+FROM households h\s+JOIN household_members hm/,
      async () => {
        await realDb.batch([
          realDb
            .prepare("INSERT INTO households (id, name, created_by) VALUES (99691, 'race name', ?)")
            .bind(BEN.id),
          realDb
            .prepare(
              "INSERT INTO household_members (household_id, user_id, role) VALUES (99691, ?, 'owner')"
            )
            .bind(BEN.id),
        ]);
      }
    );
    const res = await withDb(racing.db, () =>
      req(BEN, 'POST', `/api/households/invites/${inviteId}/accept`)
    );
    expect(racing.ran()).toBe(true);
    expect(res.status).toBe(409);
    expect(await isMember(anaHouse, BEN.id)).toBe(false);
  });
});

describe('H-S5: the HH-105 replay guard', () => {
  it('refuses a second accept after the member left (probe P1)', async () => {
    const hid = await newHousehold(ANA, 'Replay Flat');
    const inviteId = await invite(ANA, hid, BEN.email);
    expect((await call(BEN, 'POST', `/api/households/invites/${inviteId}/accept`)).status).toBe(
      200
    );
    expect((await call(BEN, 'DELETE', `/api/households/${hid}/members/${BEN.id}`)).status).toBe(
      200
    );

    const again = await call(BEN, 'POST', `/api/households/invites/${inviteId}/accept`);
    expect(again.status).toBe(409);
    expect(((await again.json()) as { error: string }).error).toBe(
      'Invite has already been accepted'
    );
    expect(await isMember(hid, BEN.id)).toBe(false);
  });

  it('answers a replay as already accepted, not expired, once the invite is past its time', async () => {
    const hid = await newHousehold(ANA, 'Replay Late');
    const inviteId = await invite(ANA, hid, BEN.email);
    expect((await call(BEN, 'POST', `/api/households/invites/${inviteId}/accept`)).status).toBe(
      200
    );
    expect((await call(BEN, 'DELETE', `/api/households/${hid}/members/${BEN.id}`)).status).toBe(
      200
    );
    await env.DB.prepare(
      "UPDATE household_invites SET expires_at = datetime('now', '-1 hour') WHERE id = ?"
    )
      .bind(inviteId)
      .run();

    const again = await call(BEN, 'POST', `/api/households/invites/${inviteId}/accept`);
    expect(again.status).toBe(409);
    expect(((await again.json()) as { error: string }).error).toBe(
      'Invite has already been accepted'
    );
  });

  it('refuses an accept that read the invite before another request accepted it', async () => {
    const hid = await newHousehold(ANA, 'Replay Race');
    const inviteId = await invite(ANA, hid, BEN.email);

    // Another request accepts the invite (and the person leaves again) between this request's
    // read of the invite and its write.
    const racing = dbWithStep(realDb, /FROM household_invites WHERE id = \?$/, async () => {
      await realDb
        .prepare("UPDATE household_invites SET accepted_at = datetime('now') WHERE id = ?")
        .bind(inviteId)
        .run();
    });
    const res = await withDb(racing.db, () =>
      req(BEN, 'POST', `/api/households/invites/${inviteId}/accept`)
    );
    expect(racing.ran()).toBe(true);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe(
      'Invite has already been accepted'
    );
    expect(await isMember(hid, BEN.id)).toBe(false);
  });

  it('keeps the first acceptance time when a stale accept runs after the join', async () => {
    const hid = await newHousehold(ANA, 'Replay Stamp');
    const inviteId = await invite(ANA, hid, BEN.email);
    const firstAccepted = '2026-01-01 00:00:00';

    // Between this request's checks and its write, another request accepts and joins.
    const racing = dbWithStep(
      realDb,
      nthMatch(/^SELECT name FROM households WHERE id = \?$/, 1),
      async () => {
        await realDb.batch([
          realDb
            .prepare('UPDATE household_invites SET accepted_at = ? WHERE id = ?')
            .bind(firstAccepted, inviteId),
          realDb
            .prepare(
              "INSERT INTO household_members (household_id, user_id, role) VALUES (?, ?, 'member')"
            )
            .bind(hid, BEN.id),
        ]);
      }
    );
    const res = await withDb(racing.db, () =>
      req(BEN, 'POST', `/api/households/invites/${inviteId}/accept`)
    );
    expect(racing.ran()).toBe(true);
    expect(res.status).toBe(409);
    const row = await env.DB.prepare('SELECT accepted_at FROM household_invites WHERE id = ?')
      .bind(inviteId)
      .first<{ accepted_at: string }>();
    expect(row?.accepted_at).toBe(firstAccepted);
  });
});

describe('H-S5: the #798 SQL guard on create', () => {
  it('refuses a create when a same-named household lands between the check and the insert (probe P14)', async () => {
    let secondStatus = 0;
    const racing = dbWithStep(
      realDb,
      /SELECT h\.id, h\.name\s+FROM households h\s+JOIN household_members hm/,
      async () => {
        secondStatus = (await req(ANA, 'POST', '/api/households', { name: 'studio x' })).status;
      }
    );
    const first = await withDb(racing.db, () =>
      req(ANA, 'POST', '/api/households', { name: 'Studio X' })
    );
    expect(racing.ran()).toBe(true);
    expect(secondStatus).toBe(201);
    expect(first.status).toBe(409);

    const households = await env.DB.prepare(
      "SELECT h.id, (SELECT COUNT(*) FROM household_members hm WHERE hm.household_id = h.id) AS members FROM households h WHERE LOWER(h.name) = 'studio x'"
    ).all<{ id: number; members: number }>();
    // One household, with its owner in it: no second one and no household left without members.
    expect(households.results.map((h) => h.members)).toEqual([1]);
  });
});

describe('H-N7: the inbox leaves out expired invites', () => {
  it('stops listing an invite once it has expired', async () => {
    const hid = await newHousehold(ANA, 'Inbox Flat');
    const inviteId = await invite(ANA, hid, BEN.email);
    const listed = (await (
      await call(BEN, 'GET', '/api/households/invites/incoming')
    ).json()) as Array<{ id: number }>;
    expect(listed.map((i) => i.id)).toEqual([inviteId]);

    await env.DB.prepare(
      "UPDATE household_invites SET expires_at = datetime('now', '-1 minute') WHERE id = ?"
    )
      .bind(inviteId)
      .run();
    expect(await (await call(BEN, 'GET', '/api/households/invites/incoming')).json()).toEqual([]);
  });
});

describe('H-N5: rate limits on the household routes that send no mail', () => {
  /** Fill a limiter bucket to its cap for the next hour, so the next request is the one over it. */
  const fill = (bucket: string, count: number) =>
    env.DB.prepare('INSERT OR REPLACE INTO rate_limits (bucket, count, reset_at) VALUES (?, ?, ?)')
      .bind(bucket, count, Date.now() + 3_600_000)
      .run();

  it('limits creating households to 10 an hour', async () => {
    for (let i = 0; i < 10; i++) {
      expect((await call(ANA, 'POST', '/api/households', { name: `Burst ${i}` })).status).toBe(201);
    }
    const over = await call(ANA, 'POST', '/api/households', { name: 'Burst 10' });
    expect(over.status).toBe(429);
    expect(over.headers.get('Retry-After')).toBeTruthy();
    // Another account is not affected.
    expect((await call(BEN, 'POST', '/api/households', { name: 'Burst 10' })).status).toBe(201);
  });

  it('limits creating households to 30 a day', async () => {
    await fill(`household-create-user-day:${ANA.id}`, 30);
    expect((await call(ANA, 'POST', '/api/households', { name: 'Day Cap' })).status).toBe(429);
  });

  it('limits accepting and declining together to 30 an hour', async () => {
    for (let i = 0; i < 15; i++) {
      expect(
        (await call(BEN, 'POST', `/api/households/invites/${880000 + i}/decline`)).status
      ).toBe(404);
      expect((await call(BEN, 'POST', `/api/households/invites/${880100 + i}/accept`)).status).toBe(
        404
      );
    }
    expect((await call(BEN, 'POST', '/api/households/invites/880200/decline')).status).toBe(429);
    expect((await call(BEN, 'POST', '/api/households/invites/880201/accept')).status).toBe(429);
    expect(
      (await call(BEN, 'POST', '/api/households/invites/accept', { token: 'c'.repeat(48) })).status
    ).toBe(429);
  });

  it('limits revoking invites to 60 an hour', async () => {
    const hid = await newHousehold(ANA, 'Revoke Burst');
    for (let i = 0; i < 60; i++) {
      expect(
        (await call(ANA, 'DELETE', `/api/households/${hid}/invites/${770000 + i}`)).status
      ).toBe(404);
    }
    expect((await call(ANA, 'DELETE', `/api/households/${hid}/invites/770100`)).status).toBe(429);
  });

  it('limits reading the inbox and the joins list to 600 an hour each', async () => {
    await fill(`household-inbox-user:${BEN.id}`, 600);
    expect((await call(BEN, 'GET', '/api/households/invites/incoming')).status).toBe(429);
    expect((await call(BEN, 'GET', '/api/households/joins')).status).toBe(200);
    await fill(`household-joins-user:${BEN.id}`, 600);
    expect((await call(BEN, 'GET', '/api/households/joins')).status).toBe(429);
  });
});

describe('H-N3: the MCP people tools name no profile another account owns (HH-207)', () => {
  it('names a linked counterpart profile in the app, but not over MCP', async () => {
    // Ana and Ben share a household; Ben shares his profile with it as View and edit, and Ben's
    // profile name is his own business. One transfer between the two profiles is a loan.
    const hid = await newHousehold(ANA, 'Loan House');
    const inviteId = await invite(ANA, hid, BEN.email);
    expect((await call(BEN, 'POST', `/api/households/invites/${inviteId}/accept`)).status).toBe(
      200
    );
    await env.DB.prepare('UPDATE profiles SET name = ? WHERE id = ?')
      .bind('Bens Secret Profile', BEN.profile)
      .run();
    expect(
      (
        await call(BEN, 'PUT', `/api/profiles/${BEN.profile}/visibility`, {
          visibility: 'household_shared',
          household_id: hid,
        })
      ).status
    ).toBe(200);
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO transactions (profile_id, description, amount, amount_local, currency, date, type, transfer_group_id, transfer_role) VALUES (?, 'Lent for rent', 120, 120, 'EUR', '2026-11-02', 'expense', 'hh-loan-1', 'borrowed')"
      ).bind(ANA.profile),
      env.DB.prepare(
        "INSERT INTO transactions (profile_id, description, amount, amount_local, currency, date, type, transfer_group_id, transfer_role) VALUES (?, 'Borrowed for rent', 120, 120, 'EUR', '2026-11-02', 'income', 'hh-loan-1', 'borrowed')"
      ).bind(BEN.profile),
      env.DB.prepare(
        "INSERT INTO people (profile_id, name, name_key, linked_profile_id) VALUES (?, 'Ben', 'ben', ?)"
      ).bind(ANA.profile, BEN.profile),
    ]);

    // The app, signed in, names the linked profile: Ana can read it through the household.
    const inApp = await (
      await call(ANA, 'GET', '/api/people', undefined, { 'X-Profile-Id': String(ANA.profile) })
    ).text();
    expect(inApp).toContain('Bens Secret Profile');

    const { secret } = await mintApiToken(env.DB, ANA.id, {
      name: 'harden-mcp',
      scopes: ['read'],
      defaultProfileId: ANA.profile,
    });
    const mcp = async (name: string, args: Record<string, unknown>) => {
      const res = await SELF.fetch('https://api.example.com/mcp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      });
      const body = (await res.json()) as { result: { isError?: boolean; structuredContent: any } };
      expect(body.result.isError ?? false).toBe(false);
      return body.result.structuredContent;
    };

    const listed = await mcp('list_people', {});
    expect(listed.people).toEqual([
      expect.objectContaining({
        name: 'Ben',
        linked_profile_id: BEN.profile,
        linked_profile_name: null,
      }),
    ]);
    // The balance from Ana's own leg is still there.
    expect(listed.people[0].balances).toEqual([
      expect.objectContaining({ currency: 'EUR', open: 120 }),
    ]);
    expect(JSON.stringify(listed)).not.toContain('Bens Secret Profile');

    const rows = await mcp('get_person_rows', { personName: 'Ben' });
    expect(rows.rows).toHaveLength(1);
    expect(rows.person.linked_profile_name).toBeNull();
    expect(JSON.stringify(rows)).not.toContain('Bens Secret Profile');
  });
});

describe('H-N2: a View only read of the savings goals writes nothing', () => {
  it("returns fresh progress to a View only member and leaves the owner's goal row alone (probe P9)", async () => {
    const hid = await newHousehold(ANA, 'Goals House');
    const inviteId = await invite(ANA, hid, BEN.email);
    expect((await call(BEN, 'POST', `/api/households/invites/${inviteId}/accept`)).status).toBe(
      200
    );
    expect(
      (
        await call(ANA, 'PUT', `/api/profiles/${ANA.profile}/visibility`, {
          visibility: 'household_view',
          household_id: hid,
        })
      ).status
    ).toBe(200);
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO categories (id, profile_id, name, type, color) VALUES (99692, ?, 'Put aside', 'expense', '#22c55e')"
      ).bind(ANA.profile),
      env.DB.prepare(
        "INSERT INTO transactions (profile_id, description, amount, amount_local, date, type, category_id) VALUES (?, 'Put aside', 40, 40, '2026-11-05', 'expense', 99692)"
      ).bind(ANA.profile),
      env.DB.prepare(
        "INSERT INTO savings_goals (id, name, target_amount, current_amount, category_id, profile_id, tracking_start_date) VALUES (99693, 'Bike', 500, 7, 99692, ?, '2026-01-01')"
      ).bind(ANA.profile),
    ]);
    const stored = () =>
      env.DB.prepare('SELECT current_amount FROM savings_goals WHERE id = 99693').first<{
        current_amount: number;
      }>();

    const asMember = await call(BEN, 'GET', '/api/savings-goals', undefined, {
      'X-Profile-Id': String(ANA.profile),
    });
    expect(asMember.status).toBe(200);
    const goals = (await asMember.json()) as Array<{ id: number; current_amount: number }>;
    expect(goals).toEqual([expect.objectContaining({ id: 99693, current_amount: 40 })]);
    expect(await stored()).toEqual({ current_amount: 7 });

    // The owner's own read still brings the stored amount up to date.
    await call(ANA, 'GET', '/api/savings-goals', undefined, {
      'X-Profile-Id': String(ANA.profile),
    });
    expect(await stored()).toEqual({ current_amount: 40 });
  });
});
