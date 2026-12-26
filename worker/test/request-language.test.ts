/**
 * The language a request is answered in (worker/src/request-language.ts): the one its X-Language
 * header names, when this Worker has it, and English for everything else. What is asked for here is
 * a month's name (GET /api/bills/calendar), which every language writes its own way.
 *
 * Every person, amount and address here is invented.
 */
import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { language } from '../../shared/i18n/languages';
import { testText } from '../../shared/i18n/testLanguage';
import { mailSamples } from '../scripts/mail-samples';
import { inLanguage } from '../src/request-language';
import { issueTwofaChallengeCookie } from '../src/twofa';
import { weekOneDay7Content } from '../src/weekOne';
import { sessionCookie } from './helpers/session';

const USER = 7901;
const PROFILE = 7911;
const FOOD = 7921;

const vars = env as unknown as Record<string, string | undefined>;
const environment = vars.APP_ENV;
const realFetch = globalThis.fetch;
let cookie = '';

async function removeRows(): Promise<void> {
  await env.DB.batch(
    ['transactions', 'budgets', 'bills', 'categories', 'accounts', 'settings']
      .map((table) => env.DB.prepare(`DELETE FROM ${table} WHERE profile_id = ${PROFILE}`))
      .concat(
        env.DB.prepare('DELETE FROM rate_limits'),
        env.DB.prepare(`DELETE FROM profiles WHERE id = ${PROFILE}`),
        env.DB.prepare(`DELETE FROM users WHERE id = ${USER}`)
      )
  );
}

beforeEach(async () => {
  await removeRows();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan, email_verified) VALUES (?, 'language@example.com', 'password', 1, 'advanced', 1)"
    ).bind(USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Main')").bind(
      PROFILE,
      USER
    ),
  ]);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
});

afterEach(async () => {
  vars.APP_ENV = environment;
  delete vars.RESEND_API_KEY;
  globalThis.fetch = realFetch;
  vi.useRealTimers();
  await removeRows();
});

/** Sends as the person's app does, in a language it names, or in none. */
function send(path: string, asked?: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Cookie', cookie);
  headers.set('X-Profile-Id', String(PROFILE));
  if (asked !== undefined) headers.set('X-Language', asked);
  if (init.body) headers.set('Content-Type', 'application/json');
  return SELF.fetch(`https://example.com${path}`, { ...init, headers });
}

/** What the bill calendar calls November 2026. */
async function november(asked?: string): Promise<string> {
  const res = await send('/api/bills/calendar?year=2026&month=11', asked);
  expect(res.status, `in ${asked ?? 'no language'}`).toBe(200);
  return ((await res.json()) as { monthLabel: string }).monthLabel;
}

const ENGLISH = 'November 2026';
const CROATIAN = 'studeni 2026.';

describe('the X-Language header', () => {
  it('answers in the language it names', async () => {
    expect(await november('en')).toBe(ENGLISH);
    expect(await november('hr')).toBe(CROATIAN);
    expect(await november('en-XA')).toBe('⟦Ñöṽéɱƀéŕ 2026⟧');
  });

  it.each([
    ['no language', undefined],
    ['a language there is no text in', 'tlh'],
    ['nothing', ''],
    ['a list, as a browser keeps one', 'hr-HR,hr;q=0.9'],
    ['the test language by half its name', 'en-xa'],
    ['a long line of nonsense', 'x'.repeat(4000)],
  ])('answers in English when it names %s', async (_what, asked) => {
    expect(await november(asked)).toBe(ENGLISH);
  });

  it('is what counts, never the browser’s own languages', async () => {
    const res = await send('/api/bills/calendar?year=2026&month=11', undefined, {
      headers: { 'Accept-Language': 'hr-HR,hr;q=0.9' },
    });
    expect(((await res.json()) as { monthLabel: string }).monthLabel).toBe(ENGLISH);
  });

  it.each([['production'], [undefined], ['staging']])(
    'finds English alone on a Worker whose APP_ENV is %s',
    async (name) => {
      vars.APP_ENV = name;
      expect(await november('hr')).toBe(ENGLISH);
      expect(await november('en-XA')).toBe(ENGLISH);
    }
  );

  it('keeps each request in its own language when many are answered at once', async () => {
    const asked = Array.from({ length: 24 }, (_, i) => ['hr', 'en', undefined][i % 3]);
    const answered = await Promise.all(asked.map((one) => november(one)));
    expect(answered).toEqual(asked.map((one) => (one === 'hr' ? CROATIAN : ENGLISH)));
    // Nothing of it stays behind for what no request asked for, as a cron.
    expect(language()).toBe('en');
  });

  it('is allowed by the CORS preflight from the app origin', async () => {
    const res = await SELF.fetch('https://example.com/api/bills/calendar', {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:3800',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'x-language, x-profile-id, x-time-zone',
      },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Headers')?.toLowerCase()).toContain('x-language');
  });
});

describe('a refusal', () => {
  const said = async (path: string, asked: string | undefined, init?: RequestInit) => {
    const res = await send(path, asked, init);
    expect(res.status).toBeGreaterThanOrEqual(400);
    return ((await res.json()) as { error: string }).error;
  };
  const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
  const users = (set: string) =>
    env.DB.prepare(`UPDATE users SET ${set} WHERE id = ?`).bind(USER).run();
  const SIGN_IN = post({ email: 'nobody@example.com', password: 'example-password' });

  // The two objects every request shares, and one of each kind of answer the account's routes have.
  it.each<[string, string, string, RequestInit?, string?]>([
    ['a wrong password', 'Invalid email or password', '/api/auth/login', SIGN_IN],
    [
      'an address not confirmed',
      'Confirm your email address to use this account. Open the link we emailed you.',
      '/api/bills',
      undefined,
      'email_verified = 0',
    ],
    ['a household not joined', 'Household not found', '/api/households/79/invites', post({})],
    [
      'what a plan leaves out',
      'API access is a paid feature. Upgrade to Basic or higher to create API tokens.',
      '/api/account/api-tokens',
      post({ name: 'Example' }),
      "plan = 'free'",
    ],
    [
      'a test mail there is nothing for',
      'No bills due within the next week',
      '/api/notifications/test-email',
      post({ type: 'bills' }),
    ],
  ])('for %s is in the language of the request', async (_what, english, path, init, set) => {
    if (set !== undefined) await users(set);
    expect(await said(path, 'en-XA', init)).toBe(testText(english));
    expect(await said(path, undefined, init)).toBe(english);
  });
});

describe('the language an account keeps (users.language)', () => {
  const kept = async () =>
    env.DB.prepare('SELECT language, time_zone FROM users WHERE id = ?')
      .bind(USER)
      .first<{ language: string | null; time_zone: string | null }>();

  /** The app starts: it asks who is signed in, from a zone, in a language. */
  const start = async (asked?: string, zone?: string) => {
    const res = await send('/api/auth/me', asked, {
      headers: zone === undefined ? {} : { 'X-Time-Zone': zone },
    });
    expect(res.status).toBe(200);
  };

  it('is none until the app says one', async () => {
    await start();
    expect(await kept()).toEqual({ language: null, time_zone: null });
  });

  it('is the one the app last started in, and its calendar beside it', async () => {
    await start('hr', 'Europe/Zagreb');
    expect(await kept()).toEqual({ language: 'hr', time_zone: 'Europe/Zagreb' });
    await start('en', 'Asia/Tokyo');
    expect(await kept()).toEqual({ language: 'en', time_zone: 'Asia/Tokyo' });
  });

  it('changes with either of the two alone', async () => {
    await start('hr', 'Europe/Zagreb');
    await start('en');
    expect(await kept()).toEqual({ language: 'en', time_zone: 'Europe/Zagreb' });
    await start(undefined, 'Asia/Tokyo');
    expect(await kept()).toEqual({ language: 'en', time_zone: 'Asia/Tokyo' });
  });

  it('stays as it is when the app asks for one there is no text in, or for the test language', async () => {
    await start('hr');
    await start('tlh');
    await start('en-XA');
    expect(await kept()).toMatchObject({ language: 'hr' });
  });

  it('is English on production, which has nothing else', async () => {
    vars.APP_ENV = 'production';
    await start('hr');
    expect(await kept()).toMatchObject({ language: null });
    await start('en');
    expect(await kept()).toMatchObject({ language: 'en' });
  });
});

describe('a mail', () => {
  /** What Resend was handed for a preview asked for in a language. */
  async function preview(type: string, asked?: string): Promise<unknown> {
    // Six previews an hour is what a person gets.
    await env.DB.prepare('DELETE FROM rate_limits').run();
    let mail: Record<string, unknown> | undefined;
    vars.RESEND_API_KEY = 'rk_test';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.includes('api.resend.com')) return realFetch(input as RequestInfo, init);
      mail = JSON.parse(String(init?.body ?? '{}'));
      return new Response('{"id":"re_1"}', { headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
    const res = await send('/api/notifications/test-email', asked, {
      method: 'POST',
      body: JSON.stringify({ type }),
    });
    expect(res.status, `${type} in ${asked ?? 'no language'}`).toBe(200);
    expect(mail, type).toBeDefined();
    return { subject: mail!.subject, text: mail!.text, html: mail!.html };
  }

  it('is English when the app asks for it in another language', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-20T11:00:00Z'));
    cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO categories (id, profile_id, name, type, color) VALUES (?, ?, 'Example Food', 'expense', '#F97316')"
      ).bind(FOOD, PROFILE),
      env.DB.prepare(
        "INSERT INTO budgets (profile_id, category_id, amount, period, start_date) VALUES (?, ?, 1200.5, 'monthly', '2026-11-01')"
      ).bind(PROFILE, FOOD),
      env.DB.prepare(
        "INSERT INTO transactions (profile_id, description, amount, amount_local, currency, type, date, category_id) VALUES (?, 'Example market', 1180.4, 1180.4, 'EUR', 'expense', '2026-11-12', ?)"
      ).bind(PROFILE, FOOD),
      env.DB.prepare(
        "INSERT INTO bills (profile_id, name, amount, frequency, due_date, is_active, type) VALUES (?, 'Example Rent', 1640, 'monthly', '2026-11-22', 1, 'bill')"
      ).bind(PROFILE),
    ]);
    for (const type of ['basic', 'spending', 'budget', 'bills']) {
      const english = await preview(type);
      expect(await preview(type, 'hr'), type).toEqual(english);
      expect(await preview(type, 'en-XA'), type).toEqual(english);
    }
  });

  it('is English in any request, whichever mail it is', () => {
    const read = () => mailSamples().map((sample) => [sample.name, sample.render()]);
    const english = read();
    expect(inLanguage('hr', read)).toEqual(english);
    expect(inLanguage('en-XA', read)).toEqual(english);
  });

  it('has its next step in English too, which the app words in its own language', async () => {
    await env.DB.prepare(
      "INSERT INTO transactions (profile_id, description, amount, amount_local, currency, type, date, import_id) VALUES (?, 'Example market', 20, 20, 'EUR', 'expense', '2026-11-12', 'example-import')"
    )
      .bind(PROFILE)
      .run();
    const read = () => weekOneDay7Content(env, USER, new Date('2026-11-20T11:00:00Z'), 'UTC');
    const english = {
      title: 'Import a year of statements',
      reason: '0 of 12 months tracked. A month counts once it holds 3 entries.',
      hash: '#import/bank',
      label: 'Import',
    };
    expect((await read())?.step).toEqual(english);
    expect((await inLanguage('en-XA', read))?.step).toEqual(english);
  });
});

describe('a refusal', () => {
  /** What `PUT /api/settings` says is wrong. */
  async function refused(body: unknown, asked?: string): Promise<unknown> {
    const res = await send('/api/settings', asked, { method: 'PUT', body: JSON.stringify(body) });
    expect(res.status).toBeGreaterThanOrEqual(400);
    return ((await res.json()) as { fields?: unknown }).fields;
  }

  it('is in the language of the request, when a check answers it', async () => {
    const english = 'Choose light or dark.';
    expect(await refused({ theme: 'blue' })).toEqual({ theme: english });
    expect(await refused({ theme: 'blue' }, 'en-XA')).toEqual({ theme: testText(english) });
    // No Croatian for it yet.
    expect(await refused({ theme: 'blue' }, 'hr')).toEqual({ theme: english });
  });

  it('is in the language of the request, when a route throws it', async () => {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO settings (key, value, profile_id) VALUES ('currency', 'EUR', ?)"
      ).bind(PROFILE),
      env.DB.prepare(
        "INSERT INTO accounts (profile_id, name, type, currency, balance, starting_balance) VALUES (?, 'Example', 'giro', 'EUR', 0, 0)"
      ).bind(PROFILE),
    ]);
    const inTest = testText(
      'The base currency stays {currency} once you have accounts or transactions.'
    ).replace('{currency}', 'EUR');
    expect(await refused({ currency: 'USD' }, 'en-XA')).toEqual({ currency: inTest });
  });

  it.each([
    [
      'a code by email',
      '/api/auth/email-code/verify',
      "That code didn't work. Check the newest email, or send a new code.",
    ],
    ['a second factor', '/api/auth/2fa/verify', "That code didn't match. Check it and try again."],
  ])('of %s is made anew for each request', async (_what, path, english) => {
    const signIn = { userId: USER, provider: 'password', tokenVersion: 1 };
    cookie = (await issueTwofaChallengeCookie(env, signIn)).split(';')[0]!;
    const says = async (asked?: string) => {
      const body = JSON.stringify({ email: 'language@example.com', code: '000000' });
      const res = await send(path, asked, { method: 'POST', body });
      expect(res.status).toBe(401);
      return res.json();
    };
    const inWords = (words: string) => ({ error: words, fields: { code: words } });
    // The first answer is not the one the next request gets.
    expect(await says('en-XA')).toEqual(inWords(testText(english)));
    expect(await says()).toEqual(inWords(english));
    expect(await says('en-XA')).toEqual(inWords(testText(english)));
  });
});
