/**
 * Proving who you are, signed in: what POST /api/auth/reauth takes, and what leads up to it. A
 * proof that holds is kept on the session (src/reauth.ts), where the requests that change the
 * account look for it.
 *
 * - `passkey`: POST /api/auth/reauth/options hands out a challenge for this session, and the
 *   passkey's answer to it is the proof. Two-step is not asked, as at sign-in: a passkey the
 *   device has checked its person for is two factors already.
 * - `password`, and with two-step on the authenticator's code (or a recovery code) beside it.
 * - `email`, for an account with neither a password nor a passkey: POST
 *   /api/auth/reauth/email-code mails a 6-digit code to the address the account has now. With
 *   two-step on it needs that code too, as signing in with an emailed code does.
 *
 * Every limit is the sign-in's own, in the sign-in's own buckets, so a try here is one fewer
 * there. A proof that holds clears the counts on the account, as signing in does, but not the
 * count on the network address: no captcha is asked here.
 *
 * A proof that did not hold is answered 403 REAUTH_REFUSED. A 401 is the session itself. When
 * there are two things to get right, both are always checked, and the answer is the same whichever
 * was wrong; the log says which.
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import { generateAuthenticationOptions } from '@simplewebauthn/server';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import type { AppEnv, Env } from '../index';
import { requireAuth, verifyPassword } from '../auth';
import { logAuthEvent } from '../authlog';
import { sendMail } from '../email';
import { renderProofCode } from '../emailTemplates';
import { mailZone, requestTimeZone } from '../local-date';
import {
  countProofTry,
  createProofCode,
  LOGIN_CODE_TTL_MINUTES,
  matchProofCode,
  spendLoginCode,
} from '../login-codes';
import { clearRateLimit, clientIp, enforce } from '../ratelimit';
import {
  keepProof,
  newProofChallenge,
  readProofChallenge,
  useUpProofChallenge,
  type ProofFor,
} from '../reauth';
import { mailOriginsWithApp } from '../reminders';
import { matchSecondFactor } from '../twofa';
import { ACCOUNT_ANSWERS } from '../../../shared/accountAnswers.messages';
import {
  REAUTH_REFUSED,
  REAUTH_REQUIRED,
  REAUTH_WORDS,
  reauthMethods,
  type ReauthMethod,
} from '../../../shared/reauth';
import { refusalOf } from '../../../shared/refusal';
import type { FieldErrors } from '../../../shared/refusal';
import { noProblems, SIGN_IN_MESSAGES } from '../../../shared/signInSchema';
import {
  DUMMY_PASSWORD_HASH,
  LOGIN_EMAIL_LIMIT,
  LOGIN_IP_LIMIT,
  LOGIN_WINDOW_SEC,
  loginAddressBucket,
  loginIpBucket,
} from './auth';
import { codeAddressLimit, codeRequestIpLimit, codeVerifyIpLimit } from './email-code';
import {
  checkAssertion,
  keepUse,
  passkeyOptionsLimit,
  passkeyVerifyLimit,
  rpConfig,
  transportsOf,
  type CredentialRow,
} from './passkeys';
import { secondFactorBucket, VERIFY_LIMIT, VERIFY_WINDOW_SEC } from './twofa';

export const reauthRoutes = new Hono<AppEnv>();

/** The account behind the request, and what it can prove itself with. */
interface Prover {
  userId: number;
  email: string | null;
  passwordHash: string | null;
  twoStep: boolean;
  methods: ReauthMethod[];
}

async function proverOf(c: Context<AppEnv>): Promise<Prover> {
  const userId = c.get('userId');
  const row = await c.env.DB.prepare(
    `SELECT email, password_hash,
            EXISTS (SELECT 1 FROM webauthn_credentials WHERE user_id = u.id) AS has_passkey,
            EXISTS (SELECT 1 FROM totp_credentials
                     WHERE user_id = u.id AND confirmed_at IS NOT NULL) AS has_two_factor
       FROM users u WHERE id = ?`
  )
    .bind(userId)
    .first<{
      email: string | null;
      password_hash: string | null;
      has_passkey: number;
      has_two_factor: number;
    }>();
  const email = row?.email ?? null;
  const passwordHash = row?.password_hash ?? null;
  return {
    userId,
    email,
    passwordHash,
    twoStep: !!row?.has_two_factor,
    methods: reauthMethods({
      email,
      has_password: passwordHash !== null,
      has_passkey: row?.has_passkey,
    }),
  };
}

/** The session the proof is for, or the sentence to answer when the token names none. */
function proofFor(c: Context<AppEnv>): ProofFor | null {
  const sessionId = c.get('sessionId');
  return sessionId === undefined ? null : { userId: c.get('userId'), sessionId };
}

/** The proof did not hold: logged with `reason`, answered with `said` or at its one field. */
function refuse(c: Context<AppEnv>, reason: string, said: string | FieldErrors): Response {
  logAuthEvent(c, { event: 'reauth', outcome: 'denied', reason, userId: c.get('userId') });
  const refusal = typeof said === 'string' ? { error: said } : refusalOf(said);
  return c.json({ ...refusal, code: REAUTH_REFUSED }, 403);
}

/** Too many tries: the limiter's own answer, logged. */
function limited(c: Context<AppEnv>, answer: Response): Response {
  logAuthEvent(c, {
    event: 'reauth',
    outcome: 'denied',
    reason: 'rate_limited',
    userId: c.get('userId'),
  });
  return answer;
}

/** The proof held: kept on the session, unless the account has moved on meanwhile. */
async function accept(
  c: Context<AppEnv>,
  who: ProofFor,
  method: ReauthMethod,
  clears: readonly string[] = []
): Promise<Response> {
  if (!(await keepProof(c, who.sessionId))) return c.json({ error: ACCOUNT_ANSWERS.tryAgain }, 409);
  await Promise.all(clears.map((bucket) => clearRateLimit(c.env, bucket)));
  logAuthEvent(c, { event: 'reauth', outcome: 'ok', reason: method, userId: who.userId });
  return c.json({ ok: true });
}

interface Body {
  method?: unknown;
  password?: unknown;
  emailCode?: unknown;
  code?: unknown;
  response?: unknown;
}
const text = (value: unknown) => (typeof value === 'string' ? value : '');

reauthRoutes.post('/api/auth/reauth', requireAuth, async (c) => {
  const who = proofFor(c);
  if (!who) return c.json(REAUTH_REQUIRED, 403);
  const body = (await c.req.json().catch(() => ({}))) as Body;
  switch (body.method) {
    case 'password':
      return withPassword(c, who, body);
    case 'email':
      return withEmailedCode(c, who, body);
    case 'passkey':
      return withPasskey(c, who, body);
    default:
      return c.json({ error: 'Send a method: password, passkey or email.' }, 400);
  }
});

async function withPassword(c: Context<AppEnv>, who: ProofFor, body: Body): Promise<Response> {
  const ipRl = await enforce(c, loginIpBucket(clientIp(c)), LOGIN_IP_LIMIT, LOGIN_WINDOW_SEC);
  if (ipRl) return limited(c, ipRl);
  const prover = await proverOf(c);
  const password = text(body.password);
  const code = text(body.code).trim();
  const missing = left({
    password: password === '' && SIGN_IN_MESSAGES.password,
    code: prover.twoStep && code === '' && SIGN_IN_MESSAGES.secondFactor,
  });
  if (!noProblems(missing)) return c.json(refusalOf(missing), 400);
  // Both counts go up on every try, whichever half is wrong: a limit reached says nothing either.
  const buckets = [loginAddressBucket(prover.email ?? `user ${who.userId}`)];
  const addressRl = await enforce(c, buckets[0]!, LOGIN_EMAIL_LIMIT, LOGIN_WINDOW_SEC);
  if (addressRl) return limited(c, addressRl);
  if (prover.twoStep) {
    const codeRl = await countSecondFactorTry(c, who, buckets);
    if (codeRl) return codeRl;
  }
  // The work of a real check whether or not the account has a password, as at sign-in, and the
  // code is checked whether or not the password was right.
  const passwordOk = await verifyPassword(password, prover.passwordHash || DUMMY_PASSWORD_HASH);
  const factor = prover.twoStep ? await matchSecondFactor(c.env, who.userId, code) : null;
  const said = prover.twoStep ? REAUTH_WORDS.passwordAndCode : { password: REAUTH_WORDS.password };
  if (!prover.passwordHash || !passwordOk) return refuse(c, 'bad_password', said);
  if (prover.twoStep && !(await factor?.spend())) return refuse(c, 'bad_code', said);
  return accept(c, who, 'password', buckets);
}

async function withEmailedCode(c: Context<AppEnv>, who: ProofFor, body: Body): Promise<Response> {
  const ipRl = await codeVerifyIpLimit(c);
  if (ipRl) return limited(c, ipRl);
  const prover = await proverOf(c);
  const emailCode = text(body.emailCode).trim();
  const code = text(body.code).trim();
  const missing = left({
    emailCode: emailCode === '' && SIGN_IN_MESSAGES.emailCode,
    code: prover.twoStep && code === '' && SIGN_IN_MESSAGES.secondFactor,
  });
  if (!noProblems(missing)) return c.json(refusalOf(missing), 400);
  const buckets: string[] = [];
  if (prover.twoStep) {
    const codeRl = await countSecondFactorTry(c, who, buckets);
    if (codeRl) return codeRl;
  }
  const said = prover.twoStep
    ? REAUTH_WORDS.bothCodes
    : { emailCode: SIGN_IN_MESSAGES.emailCodeRefused };
  // Only for an account with nothing better, also when a code from before it had is still live.
  const email = prover.methods.includes('email') ? (prover.email ?? '') : '';
  const row = await matchProofCode(c.env, who.sessionId, email, emailCode);
  const factor = prover.twoStep ? await matchSecondFactor(c.env, who.userId, code) : null;
  if (row === null || (prover.twoStep && factor === null)) {
    await countProofTry(c.env, who.sessionId, email);
    return refuse(c, row === null ? 'bad_email_code' : 'bad_code', said);
  }
  if (!(await spendLoginCode(c.env, row))) return refuse(c, 'bad_email_code', said);
  if (factor && !(await factor.spend())) return refuse(c, 'bad_code', said);
  return accept(c, who, 'email', buckets);
}

async function withPasskey(c: Context<AppEnv>, who: ProofFor, body: Body): Promise<Response> {
  const rl = await passkeyVerifyLimit(c);
  if (rl) return limited(c, rl);
  const rp = rpConfig(c.env);
  if (!rp) return c.json({ error: 'Auth not configured' }, 500);
  const response = (body.response ?? {}) as AuthenticationResponseJSON;
  // One of this account's passkeys: any other is as unknown as one that does not exist.
  const row = await c.env.DB.prepare(
    'SELECT id, public_key, counter, transports FROM webauthn_credentials WHERE id = ? AND user_id = ?'
  )
    .bind(text(response.rawId), who.userId)
    .first<CredentialRow>();
  if (!row) return refuse(c, 'passkey_unknown', REAUTH_WORDS.passkey);
  let challengeId: string | null = null;
  const checked = await checkAssertion(rp, row, response, async (challenge) => {
    challengeId = await readProofChallenge(c.env, who, challenge);
    return challengeId !== null;
  });
  if (!checked.ok) return refuse(c, checked.why, REAUTH_WORDS.passkey);
  // Once: a second answer to the same challenge proves nothing.
  if (challengeId === null || !(await useUpProofChallenge(c.env, challengeId))) {
    return refuse(c, 'passkey_challenge_used', REAUTH_WORDS.passkey);
  }
  await keepUse(c.env, row.id, checked.counter);
  return accept(c, who, 'passkey');
}

/** The fields that were left empty, each with what to enter. */
function left(fields: Record<string, string | false>): FieldErrors {
  return Object.fromEntries(
    Object.entries(fields).filter((entry): entry is [string, string] => entry[1] !== false)
  );
}

/** One more try at the second step, in the bucket signing in has: its 429, or null. */
async function countSecondFactorTry(
  c: Context<AppEnv>,
  who: ProofFor,
  buckets: string[]
): Promise<Response | null> {
  const bucket = secondFactorBucket(who.userId);
  buckets.push(bucket);
  const rl = await enforce(c, bucket, VERIFY_LIMIT, VERIFY_WINDOW_SEC);
  return rl ? limited(c, rl) : null;
}

// The challenge for a passkey, and which passkeys the account has, so the browser offers those.
reauthRoutes.post('/api/auth/reauth/options', requireAuth, async (c) => {
  const rl = await passkeyOptionsLimit(c);
  if (rl) return rl;
  const who = proofFor(c);
  if (!who) return c.json(REAUTH_REQUIRED, 403);
  const rp = rpConfig(c.env);
  if (!rp || !c.env.JWT_SECRET) return c.json({ error: 'Auth not configured' }, 500);
  const { results: held } = await c.env.DB.prepare(
    'SELECT id, transports FROM webauthn_credentials WHERE user_id = ? ORDER BY created_at'
  )
    .bind(who.userId)
    .all<Pick<CredentialRow, 'id' | 'transports'>>();
  if (held.length === 0) return c.json({ error: ACCOUNT_ANSWERS.noPasskey }, 400);
  return c.json(
    await generateAuthenticationOptions({
      rpID: rp.id,
      challenge: await newProofChallenge(c.env, who),
      allowCredentials: held.map((row) => ({ id: row.id, transports: transportsOf(row) })),
      userVerification: 'required',
    })
  );
});

/** Mint a proof code for `who` and mail it to `email`, after the answer. */
async function mailProofCode(
  env: Env,
  who: ProofFor,
  email: string,
  base: string,
  requestZone: string
): Promise<void> {
  const account = await env.DB.prepare('SELECT time_zone FROM users WHERE id = ?')
    .bind(who.userId)
    .first<{ time_zone: string | null }>();
  const { code } = await createProofCode(env, who.userId, email, who.sessionId);
  const mail = renderProofCode({
    code,
    ttlMinutes: LOGIN_CODE_TTL_MINUTES,
    ...mailOriginsWithApp(env, base),
    timeZone: mailZone(account?.time_zone, requestZone),
  });
  await sendMail(env, email, mail.subject, mail.html, { text: mail.text });
}

// A code to the address the account has now, for an account with no password and no passkey. The
// answer comes first, as for a sign-in code: a slow mail service holds up nobody, and a failure is
// logged. The person asks again.
reauthRoutes.post('/api/auth/reauth/email-code', requireAuth, async (c) => {
  const ipRl = await codeRequestIpLimit(c);
  if (ipRl) return ipRl;
  const who = proofFor(c);
  if (!who) return c.json(REAUTH_REQUIRED, 403);
  const { email, methods } = await proverOf(c);
  if (methods.length === 0) return c.json(REAUTH_REQUIRED, 400);
  if (!methods.includes('email') || !email) {
    return c.json({ error: ACCOUNT_ANSWERS.noEmailCode }, 400);
  }
  const addressRl = await codeAddressLimit(c, email);
  if (addressRl) return addressRl;
  const base = c.env.CORS_ORIGIN || c.env.APP_ORIGINS?.split(',')[0] || new URL(c.req.url).origin;
  c.executionCtx.waitUntil(
    mailProofCode(c.env, who, email, base, requestTimeZone(c)).catch((e: unknown) => {
      console.error('Proof code could not be sent:', e);
    })
  );
  return c.json({ ok: true });
});
