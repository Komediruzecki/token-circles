/**
 * The year in a mail's footer is the recipient's (emailTemplates.ts, MailOrigins.timeZone), in the
 * mails a request sends as well as in the crons' reminders. 10:30 UTC on 31 December 2026 is 00:30
 * on New Year's Day on Kiritimati (UTC+14) and 23:30 on the 30th in Pago Pago (UTC-11), so a
 * footer on UTC's year says 2026 to a person who is already in 2027.
 *
 * A mail to an account takes the zone stored with it (users.time_zone), whoever asked for the
 * mail: a reset link or a login code goes to the account holder, a household invite to the person
 * invited. An account whose app never sent a zone, or an address with no account yet, takes the
 * request's (X-Time-Zone). Every person, household and address here is invented.
 */
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from '../src/index';
import { mailWelcome } from '../src/welcome';
import { sessionCookie } from './helpers/session';

const KIRITIMATI = 'Pacific/Kiritimati';
const PAGO_PAGO = 'Pacific/Pago_Pago';
const NEW_YEARS_EVE_UTC = new Date('2026-12-31T10:30:00Z');

const HOLDER = {
  id: 9861,
  name: 'Example Holder',
  email: 'year-holder@example.test',
  profile: 98611,
};
const INVITER = {
  id: 9862,
  name: 'Example Inviter',
  email: 'year-inviter@example.test',
  profile: 98621,
};

const APP = 'https://app.example.test';
const API = 'https://api.example.test';
const MAIL_ENV = {
  ...(env as unknown as Env),
  CORS_ORIGIN: APP,
  APP_ORIGINS: APP,
  API_PUBLIC_ORIGIN: API,
  RESEND_API_KEY: 'rk_test',
} as Env;

const realFetch = globalThis.fetch;
let mailed: Array<{ to: string | string[]; subject: string; text: string }> = [];

/** The year the footer of a mail says. */
const footerYear = (text: string | undefined): string | undefined =>
  /© (\d{4}) Token Circles/.exec(text ?? '')?.[1];

async function clearDb(): Promise<void> {
  for (const t of [
    'household_invites',
    'household_members',
    'households',
    'login_codes',
    'password_resets',
    'auth_sessions',
    'auth_logs',
    'rate_limits',
    'profiles',
    'users',
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
}

async function seed(person: typeof HOLDER, timeZone: string | null): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO users (id, email, username, password_hash, auth_provider, email_verified, token_version, plan, time_zone) VALUES (?, ?, ?, 'x', 'password', 1, 1, 'ultimate', ?)"
  )
    .bind(person.id, person.email, person.name, timeZone)
    .run();
  await env.DB.prepare(
    "INSERT INTO profiles (id, user_id, name, visibility) VALUES (?, ?, 'Example Personal', 'private')"
  )
    .bind(person.profile, person.id)
    .run();
}

/** A request to the Worker, back once the mail it sends after its answer has gone. */
async function send(
  method: string,
  path: string,
  body: unknown,
  headers: Record<string, string> = {}
): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(`${API}${path}`, {
      method,
      headers: {
        Origin: APP,
        'CF-Connecting-IP': '203.0.113.86',
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(body),
    }),
    MAIL_ENV,
    ctx
  );
  await waitOnExecutionContext(ctx);
  return res;
}

beforeEach(async () => {
  await clearDb();
  mailed = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.includes('api.resend.com')) return realFetch(input as RequestInfo, init);
    mailed.push(JSON.parse(String(init?.body ?? '{}')) as (typeof mailed)[number]);
    return new Response('{"id":"re_year_1"}', { headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
});

afterEach(async () => {
  globalThis.fetch = realFetch;
  vi.useRealTimers();
  await clearDb();
});

describe('the year in a mail sent from a request', () => {
  it('is the account holder’s in a reset link, asked for from another zone', async () => {
    await seed(HOLDER, KIRITIMATI);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NEW_YEARS_EVE_UTC);
    const res = await send(
      'POST',
      '/api/auth/forgot-password',
      { email: HOLDER.email },
      { 'X-Time-Zone': PAGO_PAGO }
    );
    expect(res.status).toBe(200);
    expect(mailed).toHaveLength(1);
    expect(footerYear(mailed[0]!.text)).toBe('2027');
  });

  it('is the request’s in a login code to an account whose app never sent a zone', async () => {
    await seed(HOLDER, null);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NEW_YEARS_EVE_UTC);
    await send(
      'POST',
      '/api/auth/email-code/request',
      { email: HOLDER.email },
      { 'X-Time-Zone': KIRITIMATI }
    );
    // With no zone anywhere, UTC's year: still 2026.
    await send('POST', '/api/auth/email-code/request', { email: HOLDER.email });
    expect(mailed.map((mail) => footerYear(mail.text))).toEqual(['2027', '2026']);
  });

  it('is the invited person’s in a household invite, sent from Pago Pago', async () => {
    await seed(INVITER, PAGO_PAGO);
    await seed(HOLDER, KIRITIMATI);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NEW_YEARS_EVE_UTC);
    const cookie = (await sessionCookie(INVITER.id, 'password', MAIL_ENV)).split(';')[0]!;
    const asInviter = { Cookie: cookie, 'X-Time-Zone': PAGO_PAGO };
    const made = await send('POST', '/api/households', { name: 'Example Home' }, asInviter);
    expect(made.status).toBe(201);
    const { id } = (await made.json()) as { id: number };
    const invited = await send(
      'POST',
      `/api/households/${id}/invites`,
      { email: HOLDER.email, role: 'admin' },
      asInviter
    );
    expect(invited.status).toBe(201);
    expect(mailed).toHaveLength(1);
    expect(footerYear(mailed[0]!.text)).toBe('2027');
  });

  it('is the request’s in the welcome mail of an account the app has not given a zone yet', async () => {
    await seed(HOLDER, null);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NEW_YEARS_EVE_UTC);
    await mailWelcome(MAIL_ENV, HOLDER.id, APP, KIRITIMATI);
    expect(mailed).toHaveLength(1);
    expect(footerYear(mailed[0]!.text)).toBe('2027');
  });
});
