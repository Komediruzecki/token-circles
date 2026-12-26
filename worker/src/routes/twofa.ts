/**
 * TOTP two-factor auth: enrollment (Settings) and the login-time challenge.
 *
 * Flow: /api/auth/login (or the Google callback) proves the first factor, then — for accounts
 * with a confirmed TOTP credential — sets the short-lived fm_2fa challenge cookie INSTEAD of a
 * session. /api/auth/2fa/verify swaps a valid code (TOTP or recovery) for the real session.
 */
import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { boundTo, issueSession, readCookies, requireAuth, sendSession } from '../auth';
import type { SignIn } from '../auth';
import { logAuthEvent } from '../authlog';
import { clearRateLimit, clientIp, enforce } from '../ratelimit';
import { requireProof } from '../reauth';
import { generateTotpSecret, otpauthUri, verifyTotp } from '../totp';
import {
  TWOFA_COOKIE,
  clearedTwofaCookie,
  disableTotp,
  enrollTotp,
  generateRecoveryCodes,
  getPendingTotpSecret,
  markTotpStepUsed,
  matchSecondFactor,
  totpStatus,
  turnOnTotp,
  verifyTwofaChallenge,
} from '../twofa';
import { ACCOUNT_ANSWERS } from '../../../shared/accountAnswers.messages';
import { refusalOf } from '../../../shared/refusal';
import { SIGN_IN_MESSAGES } from '../../../shared/signInSchema';

const TOTP_ISSUER = 'Token Circles';

/**
 * A code that does not match, signing in, where an authenticator code or a recovery code would
 * do: at the code field, in the words the form uses.
 */
const secondFactorRefused = () => refusalOf({ code: SIGN_IN_MESSAGES.secondFactorRefused });

/**
 * Attempt budget per user: enough for fat fingers, useless for guessing 1e6 codes. One bucket for
 * signing in and for proving who you are (routes/reauth.ts).
 */
export const VERIFY_LIMIT = 10;
export const VERIFY_WINDOW_SEC = 900;
export const secondFactorBucket = (userId: number) => `2fa:${userId}`;

export const twofaRoutes = new Hono<AppEnv>();

twofaRoutes.get('/api/auth/2fa/status', requireAuth, async (c) => {
  return c.json(await totpStatus(c.env, c.get('userId')));
});

// Setting two-step up, turning it on and turning it off need a fresh proof (reauth.ts).
twofaRoutes.post('/api/auth/2fa/setup', requireAuth, requireProof, async (c) => {
  const userId = c.get('userId');
  if ((await totpStatus(c.env, userId)).enabled) {
    return c.json({ error: ACCOUNT_ANSWERS.twoStepsOn }, 409);
  }
  const user = await c.env.DB.prepare('SELECT email FROM users WHERE id = ?')
    .bind(userId)
    .first<{ email: string }>();
  const secret = generateTotpSecret();
  if (!(await enrollTotp(c.env, userId, secret, boundTo(c)))) {
    return c.json({ error: ACCOUNT_ANSWERS.tryAgain }, 409);
  }
  return c.json({
    secret,
    otpauthUri: otpauthUri(secret, user?.email ?? `user-${userId}`, TOTP_ISSUER),
  });
});

twofaRoutes.post('/api/auth/2fa/enable', requireAuth, requireProof, async (c) => {
  const userId = c.get('userId');
  const { code } = (await c.req.json().catch(() => ({}))) as { code?: string };
  const secret = await getPendingTotpSecret(c.env, userId);
  if (!secret) return c.json({ error: ACCOUNT_ANSWERS.noTwoStepSetup }, 400);
  const matched = await verifyTotp(secret, code ?? '');
  if (matched === null) {
    logAuthEvent(c, { event: 'twofa', outcome: 'denied', reason: 'enable_bad_code', userId });
    return c.json(refusalOf({ code: SIGN_IN_MESSAGES.appCodeRefused }), 401);
  }
  const recoveryCodes = generateRecoveryCodes();
  if (!(await turnOnTotp(c.env, boundTo(c), recoveryCodes))) {
    return c.json({ error: ACCOUNT_ANSWERS.tryAgain }, 409);
  }
  await markTotpStepUsed(c.env, userId, matched);
  // Every session that predates enrollment got in on one factor; an intruder the user is
  // enrolling AGAINST would otherwise keep their foothold. Only the enrolling session survives.
  const sessionId = c.get('sessionId');
  await (
    sessionId
      ? c.env.DB.prepare('DELETE FROM auth_sessions WHERE user_id = ? AND id != ?').bind(
          userId,
          sessionId
        )
      : c.env.DB.prepare('DELETE FROM auth_sessions WHERE user_id = ?').bind(userId)
  ).run();
  logAuthEvent(c, { event: 'twofa', outcome: 'ok', reason: 'enabled', userId });
  // The only time the raw codes ever exist outside the user's copy — they are stored hashed.
  return c.json({ recoveryCodes });
});

// No code here: the proof asked for the second factor, or was a passkey (routes/reauth.ts).
twofaRoutes.post('/api/auth/2fa/disable', requireAuth, requireProof, async (c) => {
  const userId = c.get('userId');
  if (!(await totpStatus(c.env, userId)).enabled) {
    return c.json({ error: ACCOUNT_ANSWERS.twoStepsOff }, 400);
  }
  await disableTotp(c.env, userId);
  logAuthEvent(c, { event: 'twofa', outcome: 'ok', reason: 'disabled', userId });
  return c.json({ ok: true });
});

// Pre-session on purpose: the caller holds the fm_2fa challenge cookie, not a session.
twofaRoutes.post('/api/auth/2fa/verify', async (c) => {
  // It names the session (its id and end key) or the account: no cache keeps it.
  c.header('Cache-Control', 'no-store');
  if (!c.env.JWT_SECRET) return c.json({ error: 'Auth not configured' }, 500);
  // Try every value the browser sent (cookie identity is name+Domain+Path — see readCookies).
  let challenge: SignIn | null = null;
  for (const raw of readCookies(c.req.raw, TWOFA_COOKIE)) {
    challenge = await verifyTwofaChallenge(raw, c.env);
    if (challenge) break;
  }
  if (!challenge) {
    logAuthEvent(c, { event: 'twofa', outcome: 'denied', reason: 'challenge_missing' });
    return c.json({ error: ACCOUNT_ANSWERS.signInExpiredPassword }, 401);
  }
  const { userId } = challenge;
  const bucket = secondFactorBucket(userId);
  const rl = await enforce(c, bucket, VERIFY_LIMIT, VERIFY_WINDOW_SEC);
  if (rl) {
    logAuthEvent(c, { event: 'twofa', outcome: 'denied', reason: 'rate_limited', userId });
    return rl;
  }
  const { code } = (await c.req.json().catch(() => ({}))) as { code?: string };
  const factor = await matchSecondFactor(c.env, userId, code ?? '');
  if (!(await factor?.spend())) {
    logAuthEvent(c, { event: 'twofa', outcome: 'denied', reason: 'bad_code', userId });
    return c.json(secondFactorRefused(), 401);
  }
  await clearRateLimit(c.env, bucket);
  const user = await c.env.DB.prepare('SELECT email FROM users WHERE id = ?')
    .bind(userId)
    .first<{ email: string }>();
  // Bound to the token_version the first factor read: the challenge carries it.
  const session = await issueSession(c.env, challenge, {
    userAgent: c.req.header('user-agent') ?? null,
    ip: clientIp(c),
  });
  // Spent either way: a challenge whose account moved on can never succeed.
  c.header('Set-Cookie', clearedTwofaCookie(c.env), { append: true });
  if (!session) return c.json({ error: ACCOUNT_ANSWERS.tryAgain }, 409);
  logAuthEvent(c, { event: 'twofa', outcome: 'ok', reason: 'verified', userId });
  sendSession(c, c.env, session.cookie);
  return c.json({
    id: userId,
    email: user?.email ?? null,
    session_id: session.sessionId,
    end_key: session.endKey,
  });
});
