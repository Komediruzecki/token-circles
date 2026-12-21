/**
 * The four short-lived values the Worker signs for a sign-in under way each sign with a key of
 * their own, derived from JWT_SECRET per use and per deployment (src/derived-key.ts): the 2FA
 * challenge (twofa.ts), Google's OAuth state (auth.ts), the passkey ceremony (routes/passkeys.ts)
 * and an email link's marker (email-link.ts). A value of the right shape signed with any other key
 * is refused: JWT_SECRET itself (a session's key, a capability's, and the one all four used
 * before), the key of another use, or the same use's key on another deployment.
 *
 * Each format is signed here by hand with the key a case names, so a format whose verify still
 * accepted another key fails its own case. The first case of each signs with the right key, so a
 * mistake in the hand signing fails too, rather than every refusal passing for the wrong reason.
 */
import { env } from 'cloudflare:test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { b64urlEncode, hmacKey, verifyState } from '../src/auth';
import { derivedHmacKey } from '../src/derived-key';
import { EMAIL_LINK_COOKIE, markedLink } from '../src/email-link';
import type { Env } from '../src/index';
import { readCeremony, WEBAUTHN_COOKIE } from '../src/routes/passkeys';
import { verifyTwofaChallenge } from '../src/twofa';

const vars = env as unknown as Env;
const encoder = new TextEncoder();
const nowSeconds = () => Math.floor(Date.now() / 1000);

const LABELS = {
  twofa: 'token-circles twofa-challenge v1',
  state: 'token-circles oauth-state v1',
  ceremony: 'token-circles passkey-ceremony v1',
  marker: 'token-circles email-link-marker v1',
  loginCheck: 'token-circles login-check v1',
  signupMarker: 'token-circles signup-marker v1',
} as const;
type Use = 'twofa' | 'state' | 'ceremony' | 'marker';

const LINK_ID = 99_401;
const LINK_HASH = 'ab'.repeat(32);

const mac = async (key: CryptoKey, bytes: string) =>
  b64urlEncode(await crypto.subtle.sign('HMAC', key, encoder.encode(bytes)));
const json = (value: unknown) => b64urlEncode(encoder.encode(JSON.stringify(value)));
const withCookie = (name: string, value: string) =>
  new Request('https://example.com/api/auth/x', { headers: { Cookie: `${name}=${value}` } });

/** Each format: a genuine-looking value signed with `key`, and whether the Worker takes it. */
const FORMATS: Record<
  Use,
  { sign: (key: CryptoKey) => Promise<string>; takes: (raw: string) => Promise<boolean> }
> = {
  twofa: {
    async sign(key) {
      const payload = json({ userId: 42, provider: 'password', v: 7, exp: nowSeconds() + 60 });
      return `${payload}.${await mac(key, payload)}`;
    },
    takes: async (raw) => (await verifyTwofaChallenge(raw, vars)) !== null,
  },
  state: {
    async sign(key) {
      const body = json({
        returnTo: 'https://app.example.com',
        ts: Date.now(),
        browser: 'c'.repeat(64),
      });
      return `${body}.${await mac(key, body)}`;
    },
    takes: async (raw) => (await verifyState(raw, vars.JWT_SECRET!, vars.APP_ENV)) !== null,
  },
  ceremony: {
    async sign(key) {
      const payload = json({ challenge: 'd'.repeat(43), purpose: 'auth', exp: nowSeconds() + 60 });
      return `${payload}.${await mac(key, payload)}`;
    },
    takes: async (raw) =>
      (await readCeremony(withCookie(WEBAUTHN_COOKIE, raw), vars, 'auth')) !== null,
  },
  marker: {
    async sign(key) {
      const exp = nowSeconds() + 60;
      return `${LINK_ID}.${exp}.${LINK_HASH}.${await mac(key, `email-link.${LINK_ID}.${exp}.${LINK_HASH}`)}`;
    },
    takes: async (raw) =>
      (await markedLink(withCookie(EMAIL_LINK_COOKIE, raw), vars, vars.DB)).link !== null,
  },
};

beforeAll(async () => {
  await vars.DB.prepare('DELETE FROM email_verifications WHERE id = ?').bind(LINK_ID).run();
  await vars.DB.prepare(
    `INSERT INTO email_verifications (id, user_id, email, token_hash, expires_at, purpose)
     VALUES (?, 99401, 'keys@example.test', ?, '2099-01-01T00:00:00.000Z', 'confirm')`
  )
    .bind(LINK_ID, LINK_HASH)
    .run();
});

afterAll(async () => {
  await vars.DB.prepare('DELETE FROM email_verifications WHERE id = ?').bind(LINK_ID).run();
});

describe.each(Object.keys(FORMATS) as Use[])('the %s', (use) => {
  const format = FORMATS[use];
  const own = (appEnv = vars.APP_ENV) => derivedHmacKey(vars.JWT_SECRET!, LABELS[use], appEnv);

  it('signed with its own key on this deployment, is taken', async () => {
    expect(await format.takes(await format.sign(await own()))).toBe(true);
  });

  it('signed with JWT_SECRET itself, as before and as a session or a capability is, is refused', async () => {
    expect(await format.takes(await format.sign(await hmacKey(vars.JWT_SECRET!)))).toBe(false);
  });

  it('signed with its own key on another deployment given the same JWT_SECRET, is refused', async () => {
    expect(vars.APP_ENV).not.toBe('production');
    expect(await format.takes(await format.sign(await own('production')))).toBe(false);
  });

  it.each((Object.keys(LABELS) as (keyof typeof LABELS)[]).filter((other) => other !== use))(
    'signed with the key of the %s, is refused',
    async (other) => {
      const key = await derivedHmacKey(vars.JWT_SECRET!, LABELS[other], vars.APP_ENV);
      expect(await format.takes(await format.sign(key))).toBe(false);
    }
  );
});

describe('a value one use signed, presented as another', () => {
  it('a payload both a 2FA challenge and a passkey ceremony could read is taken only as the one it was signed for', async () => {
    // Every field either reads, so only the key tells them apart.
    const payload = json({
      userId: 42,
      provider: 'password',
      v: 7,
      challenge: 'd'.repeat(43),
      purpose: 'auth',
      exp: nowSeconds() + 60,
    });
    const signedAs = async (use: Use) =>
      `${payload}.${await mac(await derivedHmacKey(vars.JWT_SECRET!, LABELS[use], vars.APP_ENV), payload)}`;
    const asChallenge = await signedAs('twofa');
    const asCeremony = await signedAs('ceremony');

    expect(await verifyTwofaChallenge(asChallenge, vars)).not.toBeNull();
    expect(await readCeremony(withCookie(WEBAUTHN_COOKIE, asChallenge), vars, 'auth')).toBeNull();
    expect(
      await readCeremony(withCookie(WEBAUTHN_COOKIE, asCeremony), vars, 'auth')
    ).not.toBeNull();
    expect(await verifyTwofaChallenge(asCeremony, vars)).toBeNull();
  });
});
