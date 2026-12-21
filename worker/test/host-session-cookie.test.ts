/**
 * The session cookie of a deployed Worker: `__Host-fm_session`, host-only (src/auth.ts).
 *
 * These run the Worker as a deployment runs it, APP_ENV production with a COOKIE_DOMAIN, and read
 * every Set-Cookie line as it is sent. Each way of signing in sets the session under the prefixed
 * name, with exactly its attributes and no Domain, and clears the `fm_session` cookie on
 * COOKIE_DOMAIN that 6.0.0 and before set. Each way of signing out clears both. A browser that
 * still holds only the old cookie stays signed in, and GET /api/auth/me, which the app asks at
 * every start, moves the same token to the new name for what is left of its life. The old cookie
 * goes on a later start, once the new one has come back.
 *
 * Local development keeps `fm_session` (no Secure over http, which `__Host-` needs): every other
 * test in this folder runs as development and expects that name.
 */
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/index';
import { hashPassword, issueSessionCookie, TOKEN_TTL_SECONDS } from '../src/auth';
import { createLoginCode, newCodeHandle } from '../src/login-codes';
import { issueLoginCodeCookie } from '../src/routes/email-code';
import { currentStep, totpCode } from '../src/totp';
import { confirmTotp, enrollTotp } from '../src/twofa';
import { fetchSettled } from './helpers/after-answer';
import { removeAccounts } from './helpers/account-access';
import { createAuthenticator } from './helpers/software-authenticator';

const BASE = 'https://api.example.com';
const APP = 'https://example.com';
const RP_ID = 'example.com';
const DOMAIN = '.example.com';
const PASSWORD = 'host-only-session-password';
const PREFIX = 'host-session-';
const at = (name: string) => `${PREFIX}${name}@example.com`;
const MINE = `SELECT id FROM users WHERE email LIKE '${PREFIX}%'`;
const GOOGLE_SUB = 'google-sub-host-session';
const TOTP_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

const NEW = '__Host-fm_session';
const OLD = 'fm_session';
/** The line that clears the old cookie, exactly: its name, its Domain, Max-Age=0. */
const OLD_CLEARED = `${OLD}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure; Domain=${DOMAIN}`;
/** The line that sets the session under the new name, for `maxAge` seconds. */
const newSession = (maxAge: number | string = TOKEN_TTL_SECONDS) =>
  new RegExp(
    `^__Host-fm_session=([^;]+); Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}; Secure$`
  );
const NEW_CLEARED = `${NEW}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure`;

/** The vars a deployment has, over the test runtime's local-development ones. */
const DEPLOYED: Record<string, string> = {
  APP_ENV: 'production',
  COOKIE_DOMAIN: DOMAIN,
  CORS_ORIGIN: APP,
  APP_ORIGINS: APP,
  TURNSTILE_SECRET: 'test-turnstile-secret',
  GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
  RESEND_API_KEY: 'rk_test',
};
const vars = env as unknown as Record<string, string | undefined>;
const e = env as unknown as Env;
const realFetch = globalThis.fetch;
let saved: Record<string, string | undefined> = {};
let mailed: Array<{ to: string; text: string }> = [];
let ip = 0;
/** Every Set-Cookie line any answer in this file sent. */
const everyLine: string[] = [];

beforeEach(async () => {
  await removeAccounts(MINE);
  await env.DB.prepare('DELETE FROM rate_limits').run();
  saved = Object.fromEntries(Object.keys(DEPLOYED).map((k) => [k, vars[k]]));
  Object.assign(vars, DEPLOYED);
  mailed = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('challenges.cloudflare.com')) {
      return Response.json({
        success: true,
        'error-codes': [],
        hostname: new URL(APP).hostname,
        challenge_ts: new Date().toISOString(),
      });
    }
    if (url.includes('api.resend.com')) {
      mailed.push(JSON.parse(String(init?.body ?? '{}')) as (typeof mailed)[number]);
      return Response.json({ id: 're_1' });
    }
    if (url === 'https://oauth2.googleapis.com/token') {
      return Response.json({ id_token: 'test-id-token' });
    }
    if (url === 'https://www.googleapis.com/oauth2/v3/tokeninfo') {
      return Response.json({
        aud: vars.GOOGLE_CLIENT_ID,
        iss: 'https://accounts.google.com',
        sub: GOOGLE_SUB,
        email: at('google'),
        email_verified: 'true',
        exp: String(Math.floor(Date.now() / 1000) + 3600),
      });
    }
    throw new Error(`Unexpected fetch in a test: ${url}`);
  }) as typeof fetch;
});

afterEach(async () => {
  globalThis.fetch = realFetch;
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete vars[k];
    else vars[k] = v;
  }
  vi.useRealTimers();
  await removeAccounts(MINE);
});

/** A request the way the app's page sends it, from a network address of its own. */
async function send(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string | null } = {}
): Promise<Response> {
  ip += 1;
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.88.${ip >> 8}.${ip & 255}` };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (init.cookie) headers.Cookie = init.cookie;
  const res = await fetchSettled(`${BASE}${path}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers,
    redirect: 'manual',
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  everyLine.push(...res.headers.getSetCookie());
  return res;
}

const linesOf = (res: Response) => res.headers.getSetCookie();
const named = (res: Response, name: string) =>
  linesOf(res).filter((line) => line.startsWith(`${name}=`));
/** The `name=value` a browser sends back for a line. */
const pairOf = (line: string) => line.split(';')[0]!;

/** A confirmed password account; its id. */
async function account(name: string): Promise<number> {
  const row = await env.DB.prepare(
    `INSERT INTO users (email, password_hash, auth_provider, email_verified) VALUES (?, ?, 'password', 1) RETURNING id`
  )
    .bind(at(name), await hashPassword(PASSWORD))
    .first<{ id: number }>();
  return row!.id;
}

/** A session token for `userId`, as this deployment issues it. */
async function tokenFor(userId: number, onEnv: Env = e): Promise<string> {
  const row = await env.DB.prepare('SELECT token_version FROM users WHERE id = ?')
    .bind(userId)
    .first<{ token_version: number }>();
  const line = await issueSessionCookie(onEnv, {
    userId,
    provider: 'password',
    tokenVersion: row!.token_version,
  });
  return pairOf(line!).split('=').slice(1).join('=');
}

const passwordSignIn = (email: string) =>
  send('/api/auth/login', { body: { email, password: PASSWORD, turnstileToken: 'good' } });

/** Each way of signing in, run to the answer that sets the session. */
const SIGN_IN_WAYS: Record<string, () => Promise<Response>> = {
  async password() {
    await account('password');
    return passwordSignIn(at('password'));
  },
  async 'e-mail code'() {
    const userId = await account('code');
    const handle = newCodeHandle();
    const { code } = await createLoginCode(env, userId, at('code'), handle);
    return send('/api/auth/email-code/verify', {
      body: { email: at('code'), code },
      cookie: pairOf(issueLoginCodeCookie(e, handle)),
    });
  },
  async 'two-step code'() {
    const userId = await account('twofa');
    await enrollTotp(e, userId, TOTP_SECRET);
    await confirmTotp(e, userId);
    const first = await passwordSignIn(at('twofa'));
    expect(((await first.json()) as { twofaRequired?: boolean }).twofaRequired).toBe(true);
    expect(named(first, NEW)).toEqual([]);
    const challenge = named(first, 'fm_2fa')[0]!;
    return send('/api/auth/2fa/verify', {
      body: { code: await totpCode(TOTP_SECRET, currentStep()) },
      cookie: pairOf(challenge),
    });
  },
  async passkey() {
    const userId = await account('passkey');
    const session = `${NEW}=${await tokenFor(userId)}`;
    const regOptions = await send('/api/auth/passkeys/register/options', {
      body: {},
      cookie: session,
    });
    expect(regOptions.status).toBe(200);
    const reg = (await regOptions.json()) as { challenge: string };
    const authenticator = await createAuthenticator();
    const attestation = await authenticator.register(reg.challenge, APP, RP_ID);
    const registered = await send('/api/auth/passkeys/register/verify', {
      body: { response: attestation, name: 'Test device' },
      cookie: `${session}; ${pairOf(named(regOptions, 'fm_webauthn')[0]!)}`,
    });
    expect(registered.status).toBe(200);
    const loginOptions = await send('/api/auth/passkeys/login/options', { body: {} });
    const login = (await loginOptions.json()) as { challenge: string };
    const assertion = await authenticator.authenticate(login.challenge, APP, RP_ID);
    return send('/api/auth/passkeys/login/verify', {
      body: { response: assertion },
      cookie: pairOf(named(loginOptions, 'fm_webauthn')[0]!),
    });
  },
  async Google() {
    const start = await send(`/api/auth/google/start?returnTo=${encodeURIComponent(APP)}`);
    expect(start.status).toBe(302);
    const state = new URL(start.headers.get('Location')!).searchParams.get('state')!;
    const query = new URLSearchParams({ state, code: 'test-code' });
    const res = await send(`/api/auth/google/callback?${query}`, {
      cookie: pairOf(named(start, 'fm_google_state')[0]!),
    });
    expect(res.status).toBe(302);
    return res;
  },
  async 'confirm link'() {
    const signUp = await send('/api/auth/register', {
      body: { email: at('confirm'), password: PASSWORD, turnstileToken: 'good' },
    });
    expect(signUp.status).toBe(200);
    const mail = mailed.find((m) => m.to === at('confirm') && m.text.includes('verify-email'));
    const token = /verify-email\?token=([0-9a-f]+)/.exec(mail?.text ?? '')?.[1];
    expect(token, 'a confirm link').toBeDefined();
    const res = await send(`/api/auth/verify-email?token=${token}`, {
      cookie: pairOf(named(signUp, 'fm_signup')[0]!),
    });
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toContain('signed_in=1');
    return res;
  },
};

describe('every way of signing in', () => {
  for (const [way, signIn] of Object.entries(SIGN_IN_WAYS)) {
    it(`${way}: sets ${NEW} host-only and clears the old cookie on its Domain`, async () => {
      const res = await signIn();

      const set = named(res, NEW);
      expect(set, 'one line for the new name').toHaveLength(1);
      expect(set[0]).toMatch(newSession());
      expect(named(res, OLD), 'the old cookie, cleared').toEqual([OLD_CLEARED]);
      for (const line of linesOf(res)) {
        if (line !== OLD_CLEARED)
          expect(line, 'no other line has a Domain').not.toMatch(/domain=/i);
      }
      const me = await send('/api/auth/me', { cookie: pairOf(set[0]!) });
      expect(me.status).toBe(200);
    });
  }
});

describe('every way of signing out', () => {
  const signedIn = async (name: string) => {
    const userId = await account(name);
    const token = await tokenFor(userId);
    return { userId, token, cookie: `${NEW}=${token}; ${OLD}=${token}` };
  };
  const SIGN_OUT_WAYS: Record<
    string,
    (s: Awaited<ReturnType<typeof signedIn>>) => Promise<Response>
  > = {
    'sign out': (s) => send('/api/auth/logout', { body: {}, cookie: s.cookie }),
    'sign out everywhere': (s) => send('/api/auth/logout-all', { body: {}, cookie: s.cookie }),
    async 'end this session from the device list'(s) {
      const list = await send('/api/auth/sessions', { cookie: s.cookie });
      const { sessions } = (await list.json()) as { sessions: { id: string; current: boolean }[] };
      const mine = sessions.find((row) => row.current)!;
      return send(`/api/auth/sessions/${mine.id}`, { method: 'DELETE', cookie: s.cookie });
    },
    'delete the account': (s) =>
      send('/api/account', { method: 'DELETE', body: { confirm: 'delete' }, cookie: s.cookie }),
  };

  for (const [way, signOut] of Object.entries(SIGN_OUT_WAYS)) {
    it(`${way}: clears both names`, async () => {
      const s = await signedIn(way.replace(/\W+/g, '-'));

      const res = await signOut(s);

      expect(res.status).toBe(200);
      expect(named(res, NEW)).toEqual([NEW_CLEARED]);
      expect(named(res, OLD)).toEqual([OLD_CLEARED]);
    });
  }
});

describe('a browser signed in before the new name', () => {
  const DAY = 24 * 60 * 60;

  it('stays signed in with the old cookie alone, and /me moves the same token for what is left of it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T09:00:00Z'));
    const userId = await account('moved');
    const token = await tokenFor(userId);
    vi.setSystemTime(new Date('2026-12-22T09:00:00Z'));

    const res = await send('/api/auth/me', { cookie: `${OLD}=${token}` });

    expect(res.status).toBe(200);
    expect(((await res.json()) as { id: number }).id).toBe(userId);
    const set = named(res, NEW);
    expect(set).toHaveLength(1);
    // Two of its seven days are gone: five are left, and the token is the one it had.
    expect(set[0]).toMatch(newSession(TOKEN_TTL_SECONDS - 2 * DAY));
    expect(newSession(TOKEN_TTL_SECONDS - 2 * DAY).exec(set[0]!)![1]).toBe(token);
    // The old one stays until the new one comes back.
    expect(named(res, OLD)).toEqual([]);
  });

  it('any other route takes the old cookie alone, and moves nothing', async () => {
    const userId = await account('other-route');
    const res = await send('/api/auth/sessions', { cookie: `${OLD}=${await tokenFor(userId)}` });

    expect(res.status).toBe(200);
    expect(linesOf(res)).toEqual([]);
  });

  it('with both names, and the new one good: /me clears the old one and sets nothing', async () => {
    const userId = await account('both');
    const token = await tokenFor(userId);

    const res = await send('/api/auth/me', { cookie: `${OLD}=${token}; ${NEW}=${token}` });

    expect(res.status).toBe(200);
    expect(named(res, NEW)).toEqual([]);
    expect(named(res, OLD)).toEqual([OLD_CLEARED]);
  });

  it('a dead old cookie beside a good new one: signed in, and the old one cleared', async () => {
    const userId = await account('dead-old');
    const res = await send('/api/auth/me', {
      cookie: `${OLD}=not.a.valid.jwt; ${NEW}=${await tokenFor(userId)}`,
    });

    expect(res.status).toBe(200);
    expect(named(res, NEW)).toEqual([]);
    expect(named(res, OLD)).toEqual([OLD_CLEARED]);
  });

  it('a dead new cookie beside a good old one: signed in, and the good token moved over it', async () => {
    const userId = await account('dead-new');
    const token = await tokenFor(userId);

    const res = await send('/api/auth/me', { cookie: `${NEW}=not.a.valid.jwt; ${OLD}=${token}` });

    expect(res.status).toBe(200);
    const set = named(res, NEW);
    expect(set).toHaveLength(1);
    expect(pairOf(set[0]!)).toBe(`${NEW}=${token}`);
    expect(named(res, OLD)).toEqual([]);
  });

  it('two accounts, one under each name: the new name wins, whatever the order sent', async () => {
    const oldAccount = await account('under-old');
    const newAccount = await account('under-new');
    const cookie = `${OLD}=${await tokenFor(oldAccount)}; ${NEW}=${await tokenFor(newAccount)}`;

    const res = await send('/api/auth/me', { cookie });

    expect(res.status).toBe(200);
    expect(((await res.json()) as { id: number }).id).toBe(newAccount);
    expect(named(res, NEW)).toEqual([]);
    expect(named(res, OLD)).toEqual([OLD_CLEARED]);
  });
});

describe("a neighbouring deployment's fm_session on the shared parent domain", () => {
  // Another deployment signs with its own secret, so its token never verifies here.
  const neighbour = async (userId: number) =>
    tokenFor(userId, { ...e, JWT_SECRET: 'a-neighbouring-deployments-secret' });

  it('beside our own new cookie: signed in, and nothing moves to the new name', async () => {
    const userId = await account('neighbour-new');
    const res = await send('/api/auth/me', {
      cookie: `${OLD}=${await neighbour(userId)}; ${NEW}=${await tokenFor(userId)}`,
    });

    expect(res.status).toBe(200);
    expect(named(res, NEW)).toEqual([]);
  });

  it('sent before our own old cookie: signed in with ours, and ours is the token moved', async () => {
    const userId = await account('neighbour-old');
    const own = await tokenFor(userId);

    const res = await send('/api/auth/me', {
      cookie: `${OLD}=${await neighbour(userId)}; ${OLD}=${own}`,
    });

    expect(res.status).toBe(200);
    const set = named(res, NEW);
    expect(set).toHaveLength(1);
    expect(pairOf(set[0]!)).toBe(`${NEW}=${own}`);
  });

  it('alone: signed out, and no cookie is set', async () => {
    const userId = await account('neighbour-only');
    const res = await send('/api/auth/me', { cookie: `${OLD}=${await neighbour(userId)}` });

    expect(res.status).toBe(401);
    expect(linesOf(res)).toEqual([]);
  });
});

describe('no cookie the API sets has a Domain', () => {
  it('the ceremonies: login code, two-step challenge, passkey challenge, Google state, sign-up and link markers', async () => {
    const userId = await account('ceremonies');
    await enrollTotp(e, userId, TOTP_SECRET);
    await confirmTotp(e, userId);
    const sent = [
      await send('/api/auth/email-code/request', {
        body: { email: at('ceremonies'), turnstileToken: 'good' },
      }),
      await passwordSignIn(at('ceremonies')),
      await send('/api/auth/passkeys/login/options', { body: {} }),
      await send(`/api/auth/google/start?returnTo=${encodeURIComponent(APP)}`),
      await send('/api/auth/register', {
        body: { email: at('marker'), password: PASSWORD, turnstileToken: 'good' },
      }),
    ];
    const names = sent.flatMap(linesOf).map((line) => line.split('=')[0]);
    expect(names).toEqual(
      expect.arrayContaining([
        'fm_logincode',
        'fm_2fa',
        'fm_webauthn',
        'fm_google_state',
        'fm_signup',
      ])
    );
    // Plus every line this file's other answers sent: sign-ins, sign-outs and /me.
    expect(everyLine.length).toBeGreaterThan(sent.length);
    for (const line of everyLine) {
      if (line !== OLD_CLEARED) expect(line).not.toMatch(/domain=/i);
    }
  });
});
