/**
 * Every answer that names a session, by its id and end key, says no cache may keep it
 * (Cache-Control: no-store): GET /api/auth/me, and the sign-in answers of a password, a 2FA code,
 * a passkey and an emailed code.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { createAuthenticator } from './helpers/software-authenticator';
import { signUpConfirmed } from './helpers/sign-up';
import { createLoginCode, newCodeHandle } from '../src/login-codes';
import { issueLoginCodeCookie } from '../src/routes/email-code';
import { currentStep, totpCode } from '../src/totp';

const BASE = 'https://api.example.com';
const ORIGIN = 'http://localhost:3800';
const RP_ID = 'localhost';
const EMAIL = 'no-store@example.test';
const PASSWORD = 'correct horse battery staple';

function cookieValue(res: Response, name: string): string | null {
  for (const c of res.headers.getSetCookie()) {
    if (c.startsWith(`${name}=`)) return c.split(';')[0]!;
  }
  return null;
}

const post = (path: string, body?: unknown, cookie?: string | null) =>
  SELF.fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body ?? {}),
  });

const login = () => post('/api/auth/login', { email: EMAIL, password: PASSWORD });

/** The answer names a session, and says no cache keeps it. */
async function namesASessionUnstored(res: Response): Promise<string> {
  expect(res.status, await res.clone().text()).toBe(200);
  const body = (await res.json()) as { session_id?: unknown; end_key?: unknown };
  expect(typeof body.session_id).toBe('string');
  expect(typeof body.end_key).toBe('string');
  expect(res.headers.get('Cache-Control')).toBe('no-store');
  return cookieValue(res, 'fm_session')!;
}

beforeEach(async () => {
  for (const t of [
    'webauthn_credentials',
    'recovery_codes',
    'totp_credentials',
    'login_codes',
    'auth_sessions',
    'rate_limits',
    'auth_logs',
    'profiles',
    'users',
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
  await signUpConfirmed(BASE, EMAIL, PASSWORD);
});

describe('Cache-Control: no-store', () => {
  it('on a password sign-in, and on GET /api/auth/me', async () => {
    const session = await namesASessionUnstored(await login());
    const me = await SELF.fetch(`${BASE}/api/auth/me`, { headers: { Cookie: session } });
    await namesASessionUnstored(me);
  });

  it('on the 2FA code that finishes a sign-in', async () => {
    const session = cookieValue(await login(), 'fm_session')!;
    const setup = (await (await post('/api/auth/2fa/setup', {}, session)).json()) as {
      secret: string;
    };
    const code = await totpCode(setup.secret, currentStep());
    expect((await post('/api/auth/2fa/enable', { code }, session)).status).toBe(200);

    const challenged = await login();
    expect(((await challenged.json()) as { twofaRequired?: boolean }).twofaRequired).toBe(true);
    const challenge = cookieValue(challenged, 'fm_2fa')!;
    // The next step's code: the one enable spent is not taken twice.
    const next = await totpCode(setup.secret, currentStep() + 1);
    await namesASessionUnstored(await post('/api/auth/2fa/verify', { code: next }, challenge));
  });

  it('on a passkey sign-in', async () => {
    const session = cookieValue(await login(), 'fm_session')!;
    const regOptions = await post('/api/auth/passkeys/register/options', {}, session);
    const { challenge } = (await regOptions.json()) as { challenge: string };
    const authenticator = await createAuthenticator();
    const attestation = await authenticator.register(challenge, ORIGIN, RP_ID);
    const registered = await post(
      '/api/auth/passkeys/register/verify',
      { response: attestation, name: 'Test device' },
      `${session}; ${cookieValue(regOptions, 'fm_webauthn')}`
    );
    expect(registered.status).toBe(200);

    const options = await post('/api/auth/passkeys/login/options');
    const assertion = await authenticator.authenticate(
      ((await options.json()) as { challenge: string }).challenge,
      ORIGIN,
      RP_ID
    );
    await namesASessionUnstored(
      await post(
        '/api/auth/passkeys/login/verify',
        { response: assertion },
        cookieValue(options, 'fm_webauthn')
      )
    );
  });

  it('on an emailed code sign-in', async () => {
    const user = await env.DB.prepare('SELECT id FROM users WHERE email = ?')
      .bind(EMAIL)
      .first<{ id: number }>();
    const handle = newCodeHandle();
    const { code } = await createLoginCode(env, user!.id, EMAIL, handle);
    const ceremony = issueLoginCodeCookie(env, handle).split(';')[0]!;
    await namesASessionUnstored(
      await post('/api/auth/email-code/verify', { email: EMAIL, code }, ceremony)
    );
  });
});
