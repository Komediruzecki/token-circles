/**
 * The account asks again who it is before it changes (src/reauth.ts).
 *
 * auth_sessions.proved_at says when a session last proved who it is: its sign-in, or
 * POST /api/auth/reauth since. It counts for ten minutes. Every request in GUARDED needs a fresh
 * one of its own session and answers 403 REAUTH_REQUIRED without it, having changed nothing;
 * reading, and everything that only takes a way in away, never asks (NEVER_ASKS).
 */
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../src/auth';
import { mintApiToken } from '../src/apitoken';
import { createLoginCode, LOGIN_CODE_MAX_ATTEMPTS, newCodeHandle } from '../src/login-codes';
import { DUMMY_PASSWORD_HASH } from '../src/routes/auth';
import { issueLoginCodeCookie } from '../src/routes/email-code';
import { currentStep, totpCode } from '../src/totp';
import { confirmTotp, enrollTotp, storeRecoveryCodes } from '../src/twofa';
import { REAUTH_REQUIRED, REAUTH_WORDS } from '../../shared/reauth';
import { SIGN_IN_MESSAGES } from '../../shared/signInSchema';
import { fetchSettled, fetchUnsettled } from './helpers/after-answer';
import { dbWithStep, realDb, withDb } from './helpers/racing-db';
import { sessionCookie } from './helpers/session';
import { createAuthenticator, type SoftwareAuthenticator } from './helpers/software-authenticator';

const BASE = 'https://api.example.com';
const ORIGIN = 'http://localhost:3800';
const RP_ID = 'localhost';
const UID = 7410;
const OTHER = 7411;
const EMAIL = 'ask-again@example.com';
const OTHER_EMAIL = 'ask-again-other@example.com';
const NEW_EMAIL = 'ask-again-new@example.com';
const PASSWORD = 'a-password-made-for-this-test';
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
/** A time after which a proof no longer counts, and one at which it still does, in seconds. */
const TOO_OLD = 601;
const STILL_FRESH = 595;

interface Mail {
  to: string;
  subject: string;
  text: string;
}

const realFetch = globalThis.fetch;
let sent: Mail[] = [];
/** The mail service's answer; a test holds or fails it. */
let mailAnswer: () => Promise<Response>;
let ip = 0;

/** A signed-in session: its cookie, and its row's id. */
interface Session {
  cookie: string;
  id: string;
}

async function session(user = UID): Promise<Session> {
  const cookie = (await sessionCookie(user)).split(';')[0]!;
  const payload = cookie.split('=')[1]!.split('.')[1]!;
  const { sid } = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as {
    sid: string;
  };
  return { cookie, id: sid };
}

/** `it`'s proof made `seconds` old, or taken away. */
async function age(it: Session, seconds: number | null): Promise<void> {
  await env.DB.prepare(`UPDATE auth_sessions SET proved_at = datetime('now', ?) WHERE id = ?`)
    .bind(seconds === null ? null : `-${seconds} seconds`, it.id)
    .run();
}

/** Whether the session's proof was made within the last minute. */
const provedNow = async (it: Session) =>
  (
    await env.DB.prepare(
      `SELECT COALESCE(proved_at > datetime('now', '-60 seconds'), 0) AS fresh
         FROM auth_sessions WHERE id = ?`
    )
      .bind(it.id)
      .first<{ fresh: number }>()
  )?.fresh === 1;

/** Send a request, and wait for what its route does after its answer. Each from its own address. */
function call(
  method: string,
  path: string,
  body?: unknown,
  cookie?: string,
  headers: Record<string, string> = {}
): Promise<Response> {
  return fetchSettled(`${BASE}${path}`, {
    method,
    headers: {
      'CF-Connecting-IP': `10.74.${ip >> 8}.${ip & 255}`,
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const reauth = (it: Session, body: unknown, extra = '') =>
  call('POST', '/api/auth/reauth', body, `${it.cookie}${extra}`);
const byPassword = (it: Session, password: string, code?: string) =>
  reauth(it, { method: 'password', password, ...(code === undefined ? {} : { code }) });
const byEmail = (it: Session, emailCode: string, code?: string) =>
  reauth(it, { method: 'email', emailCode, ...(code === undefined ? {} : { code }) });

function cookieValue(res: Response, name: string): string | null {
  for (const line of res.headers.getSetCookie()) {
    if (line.startsWith(`${name}=`)) return line.split(';')[0]!;
  }
  return null;
}

/** Add a passkey the way Settings does, with a session whose proof is fresh. */
async function addPasskey(it: Session): Promise<SoftwareAuthenticator> {
  const options = await call('POST', '/api/auth/passkeys/register/options', {}, it.cookie);
  expect(options.status).toBe(200);
  const { challenge } = (await options.json()) as { challenge: string };
  const authenticator = await createAuthenticator();
  const added = await call(
    'POST',
    '/api/auth/passkeys/register/verify',
    { response: await authenticator.register(challenge, ORIGIN, RP_ID), name: 'Test device' },
    `${it.cookie}; ${cookieValue(options, 'fm_webauthn')}`
  );
  expect(added.status).toBe(200);
  return authenticator;
}

/** The challenge a passkey signs to prove who it is on `it`. */
async function proofChallenge(it: Session): Promise<string> {
  const res = await call('POST', '/api/auth/reauth/options', {}, it.cookie);
  expect(res.status).toBe(200);
  return ((await res.json()) as { challenge: string }).challenge;
}

async function byPasskey(
  it: Session,
  authenticator: SoftwareAuthenticator,
  opts: { counter?: number; userVerified?: boolean } = {}
): Promise<Response> {
  const challenge = await proofChallenge(it);
  return reauth(it, {
    method: 'passkey',
    response: await authenticator.authenticate(challenge, ORIGIN, RP_ID, opts),
  });
}

const turnOnTwoStep = async (user = UID) => {
  await enrollTotp(env, user, SECRET);
  await confirmTotp(env, user);
};
const freshCode = () => totpCode(SECRET, currentStep());
/** Six digits no step near now has. */
async function wrongCode(): Promise<string> {
  const near = await Promise.all([-2, -1, 0, 1, 2].map((d) => totpCode(SECRET, currentStep() + d)));
  for (const code of ['000000', '111111', '222222', '333333', '444444', '555555']) {
    if (!near.includes(code)) return code;
  }
  throw new Error('no wrong code left');
}

/** An account with no password and no passkey: Google, or a code by email. */
const dropPassword = () =>
  env.DB.prepare(
    "UPDATE users SET password_hash = NULL, auth_provider = 'google', provider_id = 'g-7410' WHERE id = ?"
  )
    .bind(UID)
    .run();

/** The code in the newest mail to `to`. */
function mailedCode(to = EMAIL): string {
  const mail = sent.filter((m) => m.to === to).at(-1);
  const found = /\b(\d{6})\b/.exec(mail?.subject ?? '');
  expect(found, `a code in ${JSON.stringify(mail?.subject)}`).not.toBeNull();
  return found![1]!;
}
const askForCode = (it: Session) =>
  call('POST', '/api/auth/reauth/email-code', undefined, it.cookie);

const reasons = async () =>
  (
    await env.DB.prepare(
      "SELECT outcome, reason FROM auth_logs WHERE event = 'reauth' AND user_id = ? ORDER BY id"
    )
      .bind(UID)
      .all<{ outcome: string; reason: string | null }>()
  ).results.map((row) => `${row.outcome}:${row.reason ?? ''}`);

const MINE = `(${UID}, ${OTHER})`;
const TABLES = [
  'api_tokens',
  'auth_logs',
  'auth_sessions',
  'email_verifications',
  'login_codes',
  'password_resets',
  'profiles',
  'recovery_codes',
  'totp_credentials',
  'webauthn_credentials',
];

async function wipe(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM rate_limits'),
    ...TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE user_id IN ${MINE}`)),
    env.DB.prepare(`DELETE FROM users WHERE id IN ${MINE}`),
  ]);
}

/** Everything the guarded requests could change, as it stands. The sessions without their proof. */
async function standing(): Promise<Record<string, unknown>> {
  const rows: Record<string, unknown> = {};
  for (const table of TABLES.filter((t) => t !== 'auth_logs' && t !== 'auth_sessions')) {
    rows[table] = (
      await env.DB.prepare(`SELECT * FROM ${table} WHERE user_id IN ${MINE}`).all()
    ).results;
  }
  rows.sessions = (
    await env.DB.prepare(`SELECT id FROM auth_sessions WHERE user_id IN ${MINE} ORDER BY id`).all()
  ).results;
  rows.users = (await env.DB.prepare(`SELECT * FROM users WHERE id IN ${MINE}`).all()).results;
  return rows;
}

beforeEach(async () => {
  ip += 1;
  await wipe();
  const hash = await hashPassword(PASSWORD);
  await env.DB.batch(
    [
      [UID, EMAIL],
      [OTHER, OTHER_EMAIL],
    ].flatMap(([id, email]) => [
      env.DB.prepare(
        `INSERT INTO users (id, email, password_hash, email_verified, auth_provider, plan, subscription_status)
         VALUES (?, ?, ?, 1, 'password', 'basic', 'active')`
      ).bind(id, email, hash),
      env.DB.prepare('INSERT INTO profiles (name, user_id) VALUES (?, ?)').bind('Home', id),
    ])
  );
  (env as unknown as Record<string, string>).RESEND_API_KEY = 'rk_test';
  sent = [];
  mailAnswer = () =>
    Promise.resolve(
      new Response('{"id":"re_1"}', { headers: { 'Content-Type': 'application/json' } })
    );
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('api.resend.com')) {
      sent.push(JSON.parse(String(init?.body ?? '{}')) as Mail);
      return mailAnswer();
    }
    return realFetch(input as RequestInfo, init);
  }) as typeof fetch;
});

afterEach(async () => {
  vi.restoreAllMocks();
  globalThis.fetch = realFetch;
  delete (env as unknown as Record<string, string>).RESEND_API_KEY;
  await wipe();
});

interface Asked {
  method: string;
  path: string;
  body?: unknown;
  /** More cookies than the session's. */
  extra?: string;
}

/**
 * Every request that needs a fresh proof: what it takes to be ready for one, made with the proof
 * still fresh, the request itself, and what it answers once it is allowed.
 */
const GUARDED: readonly {
  name: string;
  done: number;
  request: (it: Session) => Asked | Promise<Asked>;
}[] = [
  {
    name: 'asking for another email address',
    done: 200,
    request: () => ({
      method: 'PUT',
      path: '/api/notifications/settings',
      body: { email: NEW_EMAIL },
    }),
  },
  {
    name: 'deleting the account',
    done: 200,
    request: () => ({ method: 'DELETE', path: '/api/account', body: { confirm: 'delete' } }),
  },
  {
    name: 'making an API token',
    done: 201,
    request: () => ({
      method: 'POST',
      path: '/api/account/api-tokens',
      body: { name: 'Sheet sync', scopes: ['read'] },
    }),
  },
  {
    name: 'starting to set two-step up',
    done: 200,
    request: () => ({ method: 'POST', path: '/api/auth/2fa/setup', body: {} }),
  },
  {
    name: 'turning two-step on',
    done: 200,
    request: async () => {
      await enrollTotp(env, UID, SECRET);
      return { method: 'POST', path: '/api/auth/2fa/enable', body: { code: await freshCode() } };
    },
  },
  {
    name: 'turning two-step off',
    done: 200,
    request: async () => {
      await turnOnTwoStep();
      return { method: 'POST', path: '/api/auth/2fa/disable', body: {} };
    },
  },
  {
    name: 'starting to add a passkey',
    done: 200,
    request: () => ({ method: 'POST', path: '/api/auth/passkeys/register/options', body: {} }),
  },
  {
    name: 'adding a passkey',
    done: 200,
    request: async (it) => {
      const options = await call('POST', '/api/auth/passkeys/register/options', {}, it.cookie);
      const { challenge } = (await options.json()) as { challenge: string };
      const authenticator = await createAuthenticator();
      return {
        method: 'POST',
        path: '/api/auth/passkeys/register/verify',
        body: { response: await authenticator.register(challenge, ORIGIN, RP_ID) },
        extra: `; ${cookieValue(options, 'fm_webauthn')}`,
      };
    },
  },
  {
    name: 'removing a passkey',
    done: 200,
    request: async (it) => {
      await addPasskey(it);
      const row = await env.DB.prepare('SELECT id FROM webauthn_credentials WHERE user_id = ?')
        .bind(UID)
        .first<{ id: string }>();
      return { method: 'DELETE', path: `/api/auth/passkeys/${row!.id}` };
    },
  },
  {
    name: 'ending every session',
    done: 200,
    request: () => ({ method: 'POST', path: '/api/auth/logout-all' }),
  },
];

const send = (it: Session, asked: Asked) =>
  call(asked.method, asked.path, asked.body, `${it.cookie}${asked.extra ?? ''}`);

describe.each(GUARDED)('$name', ({ request, done }) => {
  it('is refused without a proof, and changes nothing', async () => {
    const it = await session();
    const asked = await request(it);
    await age(it, null);
    const before = await standing();
    const res = await send(it, asked);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: 'Sign in again to do this.',
      code: 'REAUTH_REQUIRED',
    });
    expect(await standing()).toEqual(before);
    expect(sent).toEqual([]);
  });

  it('is refused with a proof ten minutes and a second old', async () => {
    const it = await session();
    const asked = await request(it);
    await age(it, TOO_OLD);
    const res = await send(it, asked);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual(REAUTH_REQUIRED);
  });

  it('is done with a fresh proof', async () => {
    const it = await session();
    const asked = await request(it);
    await age(it, STILL_FRESH);
    expect((await send(it, asked)).status).toBe(done);
  });

  it("is refused with another session's proof", async () => {
    const it = await session();
    const elsewhere = await session();
    const asked = await request(it);
    // Turning two-step on ends the other sessions, so what `request` did may have ended this one.
    await age(it, null);
    await age(elsewhere, 0);
    expect(await provedNow(elsewhere)).toBe(true);
    const res = await send(it, asked);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual(REAUTH_REQUIRED);
  });

  it('is never done with an API token', async () => {
    const it = await session();
    const asked = await request(it);
    const { secret } = await mintApiToken(env.DB, UID, {
      name: 'Every scope',
      scopes: ['read', 'write', 'import'],
    });
    const before = await standing();
    const res = await call(asked.method, asked.path, asked.body, undefined, {
      Authorization: `Bearer ${secret}`,
    });
    expect(res.status).toBe(401);
    expect(await standing()).toEqual(before);
  });
});

/** What never asks, from a session with no proof at all. */
const NEVER_ASKS: readonly { name: string; request: (it: Session) => Asked | Promise<Asked> }[] = [
  { name: 'reading who is signed in', request: () => ({ method: 'GET', path: '/api/auth/me' }) },
  { name: 'reading the devices', request: () => ({ method: 'GET', path: '/api/auth/sessions' }) },
  { name: 'reading the passkeys', request: () => ({ method: 'GET', path: '/api/auth/passkeys' }) },
  { name: 'reading two-step', request: () => ({ method: 'GET', path: '/api/auth/2fa/status' }) },
  {
    name: 'reading the API tokens',
    request: () => ({ method: 'GET', path: '/api/account/api-tokens' }),
  },
  {
    name: 'saving the mail switches with the address as it is',
    request: () => ({
      method: 'PUT',
      path: '/api/notifications/settings',
      body: { email: ` ${EMAIL.toUpperCase()} `, budgetAlerts: false },
    }),
  },
  {
    name: 'saving the mail switches alone',
    request: () => ({
      method: 'PUT',
      path: '/api/notifications/settings',
      body: { budgetAlerts: false },
    }),
  },
  {
    name: 'cancelling a waiting email change',
    request: () => ({ method: 'DELETE', path: '/api/auth/email-change' }),
  },
  {
    name: 'revoking an API token',
    request: async () => {
      const { id } = await mintApiToken(env.DB, UID, { name: 'Old', scopes: ['read'] });
      return { method: 'DELETE', path: `/api/account/api-tokens/${id}` };
    },
  },
  {
    name: 'ending one session',
    request: async () => ({
      method: 'DELETE',
      path: `/api/auth/sessions/${(await session()).id}`,
    }),
  },
  { name: 'signing out', request: () => ({ method: 'POST', path: '/api/auth/logout' }) },
];

describe('what never asks', () => {
  it.each(NEVER_ASKS)('$name', async ({ request }) => {
    const it = await session();
    const asked = await request(it);
    await age(it, null);
    expect((await send(it, asked)).status).toBe(200);
  });
});

describe('where a proof comes from', () => {
  it('a sign-in is one', async () => {
    const res = await call('POST', '/api/auth/login', { email: EMAIL, password: PASSWORD });
    expect(res.status).toBe(200);
    const { session_id: id } = (await res.json()) as { session_id: string };
    expect(await provedNow({ cookie: '', id })).toBe(true);
  });

  it('a new password takes it away from every session', async () => {
    const it = await session();
    const elsewhere = await session();
    expect(await provedNow(it)).toBe(true);
    await call('POST', '/api/auth/forgot-password', { email: EMAIL });
    const token = /#reset-password\?token=([A-Za-z0-9_-]+)/.exec(sent.at(-1)!.text)![1];
    const res = await call('POST', '/api/auth/reset-password', {
      token,
      password: 'another-password-for-this-test',
    });
    expect(res.status).toBe(200);
    const left = await env.DB.prepare(
      'SELECT COUNT(*) AS n, COUNT(proved_at) AS proved FROM auth_sessions WHERE user_id = ?'
    )
      .bind(UID)
      .first<{ n: number; proved: number }>();
    expect(left).toEqual({ n: 2, proved: 0 });
    expect(await provedNow(elsewhere)).toBe(false);
  });

  it('signing out everywhere leaves none', async () => {
    const it = await session();
    await session();
    expect((await call('POST', '/api/auth/logout-all', undefined, it.cookie)).status).toBe(200);
    const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM auth_sessions WHERE user_id = ?')
      .bind(UID)
      .first<{ n: number }>();
    expect(left?.n).toBe(0);
  });

  it('needs a session, and an API token is none', async () => {
    const { secret } = await mintApiToken(env.DB, UID, { name: 'All', scopes: ['write'] });
    const bearer = { Authorization: `Bearer ${secret}` };
    const body = { method: 'password', password: PASSWORD };
    for (const [path, sentBody] of [
      ['/api/auth/reauth', body],
      ['/api/auth/reauth/options', {}],
      ['/api/auth/reauth/email-code', {}],
    ] as const) {
      expect((await call('POST', path, sentBody)).status).toBe(401);
      expect((await call('POST', path, sentBody, undefined, bearer)).status).toBe(401);
    }
  });

  it('is not kept once the account has moved on since the request was checked', async () => {
    const it = await session();
    await age(it, null);
    // The account's token_version moves between the session check and the write of the proof.
    const racing = dbWithStep(realDb, /FROM auth_sessions WHERE id = \? AND user_id = \?/, () =>
      realDb
        .prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?')
        .bind(UID)
        .run()
    );
    const res = await withDb(racing.db, () => byPassword(it, PASSWORD));
    expect(racing.ran()).toBe(true);
    expect(res.status).toBe(409);
    expect(await provedNow(it)).toBe(false);
  });
});

describe('what the account can prove itself with (GET /api/auth/me)', () => {
  const me = async (it: Session) =>
    (await (await call('GET', '/api/auth/me', undefined, it.cookie)).json()) as Record<
      string,
      unknown
    >;

  it('says whether it has a password, a passkey and two-step', async () => {
    const it = await session();
    expect(await me(it)).toMatchObject({ has_password: 1, has_passkey: 0, has_two_factor: 0 });
    await addPasskey(it);
    await enrollTotp(env, UID, SECRET);
    // Set up but not turned on: a sign-in does not ask for it, and neither does a proof.
    expect(await me(it)).toMatchObject({ has_passkey: 1, has_two_factor: 0 });
    await confirmTotp(env, UID);
    await dropPassword();
    expect(await me(it)).toMatchObject({ has_password: 0, has_passkey: 1, has_two_factor: 1 });
  });
});

describe('with a password', () => {
  it('the right one proves this session, and only this one', async () => {
    const it = await session();
    const elsewhere = await session();
    await age(it, null);
    await age(elsewhere, null);
    const res = await byPassword(it, PASSWORD);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(await provedNow(it)).toBe(true);
    expect(await provedNow(elsewhere)).toBe(false);
    expect(await reasons()).toEqual(['ok:password']);
  });

  it('a wrong one is said at its field, and proves nothing', async () => {
    const it = await session();
    await age(it, null);
    const res = await byPassword(it, 'not-the-password');
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: REAUTH_WORDS.password,
      fields: { password: REAUTH_WORDS.password },
      code: 'REAUTH_REFUSED',
    });
    expect(await provedNow(it)).toBe(false);
    expect(await reasons()).toEqual(['denied:bad_password']);
  });

  it('left empty, it is asked for and counts as no try', async () => {
    const it = await session();
    const res = await byPassword(it, '');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: SIGN_IN_MESSAGES.password,
      fields: { password: SIGN_IN_MESSAGES.password },
    });
    const tries = await env.DB.prepare('SELECT COUNT(*) AS n FROM rate_limits WHERE bucket = ?')
      .bind(`login-email:${EMAIL}`)
      .first<{ n: number }>();
    expect(tries?.n).toBe(0);
  });

  it('wrong five times, then right', async () => {
    const it = await session();
    await age(it, null);
    for (let i = 0; i < 5; i++) {
      expect((await byPassword(it, `wrong-${i}`)).status).toBe(403);
    }
    expect((await byPassword(it, PASSWORD)).status).toBe(200);
    expect(await provedNow(it)).toBe(true);
  });

  it("spends the sign-in's tries, and the sign-in spends its", async () => {
    const it = await session();
    for (let i = 0; i < 5; i++) {
      expect((await byPassword(it, `wrong-${i}`)).status).toBe(403);
      const login = await call('POST', '/api/auth/login', { email: EMAIL, password: `wrong-${i}` });
      expect(login.status).toBe(401);
    }
    // Ten wrong ones on the account in all: neither takes the right one now.
    expect((await byPassword(it, PASSWORD)).status).toBe(429);
    const login = await call('POST', '/api/auth/login', { email: EMAIL, password: PASSWORD });
    expect(login.status).toBe(429);
  });

  it("counts on the sign-in's limit per network address, which a proof does not clear", async () => {
    const it = await session();
    expect((await byPassword(it, PASSWORD)).status).toBe(200);
    const row = await env.DB.prepare('SELECT count FROM rate_limits WHERE bucket = ?')
      .bind(`login:10.74.${ip >> 8}.${ip & 255}`)
      .first<{ count: number }>();
    expect(row?.count).toBe(1);
    const account = await env.DB.prepare('SELECT count FROM rate_limits WHERE bucket = ?')
      .bind(`login-email:${EMAIL}`)
      .first();
    expect(account).toBeNull();
  });

  it('an account without one is answered as a wrong one, after the same work', async () => {
    await dropPassword();
    const it = await session();
    await age(it, null);
    const derived = vi.spyOn(crypto.subtle, 'deriveBits');
    const res = await byPassword(it, PASSWORD);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toBe(REAUTH_WORDS.password);
    expect(derived).toHaveBeenCalledTimes(1);
    expect(DUMMY_PASSWORD_HASH).toContain('100000');
    expect(await provedNow(it)).toBe(false);
  });
});

describe('with a password and two-step on', () => {
  it('needs the code too, once', async () => {
    await turnOnTwoStep();
    const it = await session();
    await age(it, null);
    const missing = await byPassword(it, PASSWORD);
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({
      error: SIGN_IN_MESSAGES.secondFactor,
      fields: { code: SIGN_IN_MESSAGES.secondFactor },
    });
    expect(await provedNow(it)).toBe(false);

    const code = await freshCode();
    expect((await byPassword(it, PASSWORD, code)).status).toBe(200);
    expect(await provedNow(it)).toBe(true);
    // Spent: the same code proves nothing a second time.
    await age(it, null);
    expect((await byPassword(it, PASSWORD, code)).status).toBe(403);
  });

  it('takes a recovery code, which is then spent', async () => {
    await turnOnTwoStep();
    await storeRecoveryCodes(env, UID, ['AAAAA-BBBBB']);
    const it = await session();
    await age(it, null);
    expect((await byPassword(it, PASSWORD, 'aaaaa bbbbb')).status).toBe(200);
    await age(it, null);
    expect((await byPassword(it, PASSWORD, 'AAAAA-BBBBB')).status).toBe(403);
  });

  it('says the same for a wrong password, a wrong code and both, after the same work', async () => {
    await turnOnTwoStep();
    const it = await session();
    await age(it, null);
    const wrong = await wrongCode();
    const answers: unknown[] = [];
    const work: unknown[] = [];
    for (const [password, code] of [
      ['not-the-password', await freshCode()],
      [PASSWORD, wrong],
      ['not-the-password', wrong],
    ] as const) {
      const derived = vi.spyOn(crypto.subtle, 'deriveBits');
      const signed = vi.spyOn(crypto.subtle, 'sign');
      const res = await byPassword(it, password, code);
      answers.push([res.status, await res.json()]);
      work.push([derived.mock.calls.length, signed.mock.calls.length > 0]);
      derived.mockRestore();
      signed.mockRestore();
    }
    expect(answers).toEqual(
      Array(3).fill([403, { error: REAUTH_WORDS.passwordAndCode, code: 'REAUTH_REFUSED' }])
    );
    expect(work).toEqual(Array(3).fill([1, true]));
    expect(await reasons()).toEqual([
      'denied:bad_password',
      'denied:bad_code',
      'denied:bad_password',
    ]);
  });

  it('a right code beside a wrong password is not spent', async () => {
    await turnOnTwoStep();
    const it = await session();
    await age(it, null);
    const code = await freshCode();
    expect((await byPassword(it, 'not-the-password', code)).status).toBe(403);
    expect((await byPassword(it, PASSWORD, code)).status).toBe(200);
  });

  it("spends the second step's tries whatever the password was", async () => {
    await turnOnTwoStep();
    const it = await session();
    for (let i = 0; i < 3; i++) await byPassword(it, 'not-the-password', '000000');
    const row = await env.DB.prepare('SELECT count FROM rate_limits WHERE bucket = ?')
      .bind(`2fa:${UID}`)
      .first<{ count: number }>();
    expect(row?.count).toBe(3);
  });
});

describe('with a passkey', () => {
  it('proves this session, with no code asked although two-step is on', async () => {
    const it = await session();
    const authenticator = await addPasskey(it);
    await turnOnTwoStep();
    await age(it, null);
    const res = await byPasskey(it, authenticator, { counter: 7 });
    expect(res.status).toBe(200);
    expect(await provedNow(it)).toBe(true);
    const row = await env.DB.prepare(
      'SELECT counter, last_used_at FROM webauthn_credentials WHERE user_id = ?'
    )
      .bind(UID)
      .first<{ counter: number; last_used_at: string | null }>();
    expect(row?.counter).toBe(7);
    expect(row?.last_used_at).not.toBeNull();
    expect(await reasons()).toEqual(['ok:passkey']);
  });

  it("offers the browser this account's passkeys alone", async () => {
    const it = await session();
    const mine = await addPasskey(it);
    await addPasskey(await session(OTHER));
    const res = await call('POST', '/api/auth/reauth/options', {}, it.cookie);
    const options = (await res.json()) as {
      allowCredentials: { id: string }[];
      userVerification: string;
    };
    const { rawId } = await mine.authenticate('x', ORIGIN, RP_ID);
    expect(options.allowCredentials.map((c) => c.id)).toEqual([rawId]);
    expect(options.userVerification).toBe('required');
  });

  it('works in two tabs at once', async () => {
    const it = await session();
    const authenticator = await addPasskey(it);
    await age(it, null);
    const first = await proofChallenge(it);
    const second = await proofChallenge(it);
    for (const challenge of [first, second]) {
      const response = await authenticator.authenticate(challenge, ORIGIN, RP_ID);
      expect((await reauth(it, { method: 'passkey', response })).status).toBe(200);
    }
  });

  it('answers every failure alike', async () => {
    const it = await session();
    const elsewhere = await session();
    const authenticator = await addPasskey(it);
    const others = await addPasskey(await session(OTHER));
    await age(it, null);
    const response = async (
      by: SoftwareAuthenticator,
      challenge: string,
      opts: { counter?: number; userVerified?: boolean } = {}
    ) => ({ method: 'passkey', response: await by.authenticate(challenge, ORIGIN, RP_ID, opts) });

    // A passkey that keeps no count (0, as a synced one does): nothing but the challenge itself
    // says it was used.
    const used = await response(authenticator, await proofChallenge(it), { counter: 0 });
    expect((await reauth(it, used)).status).toBe(200);
    await age(it, null);

    const kinds: Record<string, unknown> = {
      'used already': used,
      'made for another session': await response(authenticator, await proofChallenge(elsewhere)),
      'not made here': await response(authenticator, 'bm90LW1hZGUtaGVyZQ'),
      "another account's passkey": await response(others, await proofChallenge(it)),
      'no passkey of ours': await response(await createAuthenticator(), await proofChallenge(it)),
      'not verified on the device': await response(authenticator, await proofChallenge(it), {
        userVerified: false,
      }),
      'no answer at all': { method: 'passkey' },
      nonsense: { method: 'passkey', response: { rawId: 'x', response: {} } },
    };
    for (const [kind, body] of Object.entries(kinds)) {
      const res = await reauth(it, body);
      expect([res.status, await res.json()], kind).toEqual([
        403,
        { error: REAUTH_WORDS.passkey, code: 'REAUTH_REFUSED' },
      ]);
      expect(await provedNow(it), kind).toBe(false);
    }
    expect(await reasons()).toContain('denied:passkey_challenge_used');

    // A counter that went back is told apart in the log, and only there.
    await env.DB.prepare('UPDATE webauthn_credentials SET counter = 9 WHERE user_id = ?')
      .bind(UID)
      .run();
    const back = await byPasskey(it, authenticator, { counter: 3 });
    expect(await back.json()).toEqual({ error: REAUTH_WORDS.passkey, code: 'REAUTH_REFUSED' });
    expect((await reasons()).at(-1)).toBe('denied:passkey_counter_regression');
  });

  it('is refused once its challenge has run out', async () => {
    const it = await session();
    const authenticator = await addPasskey(it);
    await age(it, null);
    const response = await authenticator.authenticate(await proofChallenge(it), ORIGIN, RP_ID);
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 301_000);
    const res = await reauth(it, { method: 'passkey', response });
    vi.restoreAllMocks();
    expect(res.status).toBe(403);
    expect(await provedNow(it)).toBe(false);
  });

  it('one made for signing in proves nothing here, and one made here signs nobody in', async () => {
    const it = await session();
    const authenticator = await addPasskey(it);
    await age(it, null);

    const login = await call('POST', '/api/auth/passkeys/login/options', {});
    const { challenge } = (await login.json()) as { challenge: string };
    const ceremony = cookieValue(login, 'fm_webauthn')!;
    const forSignIn = await authenticator.authenticate(challenge, ORIGIN, RP_ID);
    const here = await reauth(it, { method: 'passkey', response: forSignIn }, `; ${ceremony}`);
    expect(here.status).toBe(403);
    expect(await provedNow(it)).toBe(false);

    const proof = await authenticator.authenticate(await proofChallenge(it), ORIGIN, RP_ID);
    const there = await call(
      'POST',
      '/api/auth/passkeys/login/verify',
      { response: proof },
      ceremony
    );
    expect(there.status).toBe(401);
    expect(cookieValue(there, 'fm_session')).toBeNull();
    // Neither of those spent it: here, where it was made, it proves the session.
    expect((await reauth(it, { method: 'passkey', response: proof })).status).toBe(200);
  });

  it('an account with none is told so', async () => {
    const it = await session();
    expect((await call('POST', '/api/auth/reauth/options', {}, it.cookie)).status).toBe(400);
  });

  it("counts on the sign-in's limits", async () => {
    const it = await session();
    const authenticator = await addPasskey(it);
    await byPasskey(it, authenticator);
    const rows = await env.DB.prepare(
      "SELECT bucket FROM rate_limits WHERE bucket LIKE 'passkey-%-ip:%' ORDER BY bucket"
    ).all<{ bucket: string }>();
    const address = `10.74.${ip >> 8}.${ip & 255}`;
    expect(rows.results.map((r) => r.bucket)).toEqual([
      `passkey-options-ip:${address}`,
      `passkey-verify-ip:${address}`,
    ]);
  });
});

describe('with a code by email, for an account with no password and no passkey', () => {
  beforeEach(async () => {
    await dropPassword();
  });

  it('goes to the address the account has, says what it is for, and proves this session', async () => {
    const it = await session();
    await age(it, null);
    const asked = await askForCode(it);
    expect(asked.status).toBe(200);
    expect(await asked.json()).toEqual({ ok: true });
    expect(sent.map((m) => m.to)).toEqual([EMAIL]);
    expect(`${sent[0]!.subject} ${sent[0]!.text}`).not.toMatch(/sign-in code/i);
    expect((await byEmail(it, mailedCode())).status).toBe(200);
    expect(await provedNow(it)).toBe(true);
    // Once.
    await age(it, null);
    expect((await byEmail(it, mailedCode())).status).toBe(403);
    expect(await reasons()).toEqual(['ok:email', 'denied:bad_email_code']);
  });

  it('a code that came late still works after a newer one was asked for', async () => {
    const it = await session();
    await age(it, null);
    await askForCode(it);
    const first = mailedCode();
    await askForCode(it);
    expect((await byEmail(it, first)).status).toBe(200);
  });

  it('answers at once although the mail service has not', async () => {
    const it = await session();
    let release: (answer: Response) => void = () => undefined;
    mailAnswer = () => new Promise((resolve) => (release = resolve));
    const request = fetchUnsettled(`${BASE}/api/auth/reauth/email-code`, {
      method: 'POST',
      headers: { Cookie: it.cookie },
    });
    expect((await request.answer).status).toBe(200);
    await vi.waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    release(new Response('{"id":"re_1"}', { headers: { 'Content-Type': 'application/json' } }));
    await request.settled();
    expect((await byEmail(it, mailedCode())).status).toBe(200);
  });

  it('a mail that fails changes no answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const it = await session();
    mailAnswer = () => Promise.resolve(new Response('{}', { status: 500 }));
    expect((await askForCode(it)).status).toBe(200);
  });

  it("is refused on another session, and past the code's ten minutes", async () => {
    const it = await session();
    const elsewhere = await session();
    await age(it, null);
    await age(elsewhere, null);
    await askForCode(it);
    const code = mailedCode();
    const res = await byEmail(elsewhere, code);
    expect([res.status, await res.json()]).toEqual([
      403,
      {
        error: SIGN_IN_MESSAGES.emailCodeRefused,
        fields: { emailCode: SIGN_IN_MESSAGES.emailCodeRefused },
        code: 'REAUTH_REFUSED',
      },
    ]);
    expect(await provedNow(elsewhere)).toBe(false);
    await env.DB.prepare(
      "UPDATE login_codes SET expires_at = datetime('now', '-1 seconds') WHERE user_id = ?"
    )
      .bind(UID)
      .run();
    expect((await byEmail(it, code)).status).toBe(403);
  });

  it('is refused once the account has moved to another address', async () => {
    const it = await session();
    await age(it, null);
    await askForCode(it);
    const code = mailedCode();
    await env.DB.prepare('UPDATE users SET email = ? WHERE id = ?').bind(NEW_EMAIL, UID).run();
    expect((await byEmail(it, code)).status).toBe(403);
  });

  it(`burns after ${LOGIN_CODE_MAX_ATTEMPTS} wrong tries, as a sign-in code does`, async () => {
    const it = await session();
    await age(it, null);
    await askForCode(it);
    const code = mailedCode();
    const wrong = code === '000000' ? '000001' : '000000';
    for (let i = 0; i < LOGIN_CODE_MAX_ATTEMPTS; i++) {
      expect((await byEmail(it, wrong)).status).toBe(403);
    }
    expect((await byEmail(it, code)).status).toBe(403);
  });

  it("has the sign-in codes' limit: three an hour to one address, both kinds together", async () => {
    const it = await session();
    await call('POST', '/api/auth/email-code/request', { email: EMAIL });
    expect((await askForCode(it)).status).toBe(200);
    expect((await askForCode(it)).status).toBe(200);
    expect((await askForCode(it)).status).toBe(429);
    expect(sent).toHaveLength(3);
  });

  it('one made for signing in proves nothing here, and one made here signs nobody in', async () => {
    const it = await session();
    await age(it, null);
    const handle = newCodeHandle();
    const { code: forSignIn } = await createLoginCode(env, UID, EMAIL, handle);
    const ceremony = issueLoginCodeCookie(env, handle).split(';')[0]!;
    const here = await reauth(it, { method: 'email', emailCode: forSignIn }, `; ${ceremony}`);
    expect(here.status).toBe(403);
    expect(await provedNow(it)).toBe(false);

    await askForCode(it);
    const proof = mailedCode();
    for (const held of [ceremony, `fm_logincode=${it.id}`, 'fm_logincode=null']) {
      const there = await call(
        'POST',
        '/api/auth/email-code/verify',
        { email: EMAIL, code: proof },
        held
      );
      expect(there.status).toBe(401);
      expect(cookieValue(there, 'fm_session')).toBeNull();
    }
    // Asking for one left the other alone: both still work where they were made.
    expect((await byEmail(it, proof)).status).toBe(200);
    const signedIn = await call(
      'POST',
      '/api/auth/email-code/verify',
      { email: EMAIL, code: forSignIn },
      ceremony
    );
    expect(signedIn.status).toBe(200);
  });

  it('needs the second step too when it is on, and says the same whichever was wrong', async () => {
    await turnOnTwoStep();
    const it = await session();
    await age(it, null);
    await askForCode(it);
    const code = mailedCode();
    const missing = await byEmail(it, code);
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { fields: object }).fields).toEqual({
      code: SIGN_IN_MESSAGES.secondFactor,
    });
    const answers: unknown[] = [];
    for (const [emailCode, app] of [
      [code, await wrongCode()],
      [code === '000000' ? '000001' : '000000', await freshCode()],
    ] as const) {
      const res = await byEmail(it, emailCode, app);
      answers.push([res.status, await res.json()]);
    }
    expect(answers).toEqual(
      Array(2).fill([403, { error: REAUTH_WORDS.bothCodes, code: 'REAUTH_REFUSED' }])
    );
    // Neither try spent the code that was right.
    expect((await byEmail(it, code, await freshCode())).status).toBe(200);
  });
});

describe('a code by email, for an account that has something better', () => {
  it('is not mailed, and proves nothing', async () => {
    const it = await session();
    await age(it, null);
    // Mailed while the account had no password; it has one again by the time the code is typed.
    const { password_hash: hash } = (await env.DB.prepare(
      'SELECT password_hash FROM users WHERE id = ?'
    )
      .bind(UID)
      .first<{ password_hash: string }>())!;
    await dropPassword();
    await askForCode(it);
    const code = mailedCode();
    await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(hash, UID).run();

    expect((await askForCode(it)).status).toBe(400);
    expect(sent).toHaveLength(1);
    expect((await byEmail(it, code)).status).toBe(403);
    expect(await provedNow(it)).toBe(false);
  });

  it('nor for an account whose passkey is all it has', async () => {
    const it = await session();
    await addPasskey(it);
    await dropPassword();
    expect((await askForCode(it)).status).toBe(400);
    expect(sent).toEqual([]);
  });

  it('nor for one with no address to mail', async () => {
    const it = await session();
    await dropPassword();
    await env.DB.prepare('UPDATE users SET email = NULL WHERE id = ?').bind(UID).run();
    const res = await askForCode(it);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(REAUTH_REQUIRED.error);
  });
});

describe('a body that names no way', () => {
  it('is a 400', async () => {
    const it = await session();
    for (const body of [{}, { method: 'google' }, { password: PASSWORD }]) {
      expect((await reauth(it, body)).status).toBe(400);
    }
  });
});
