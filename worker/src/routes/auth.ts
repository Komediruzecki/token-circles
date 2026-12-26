import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv, Env } from '../index';
import * as db from '../db';
import { deviceLabel } from '../deviceLabel';
import { mailZone, rememberZoneAndLanguage, requestTimeZone } from '../local-date';
import {
  authenticateRequest,
  clearedAccess,
  clearedWorthSaying,
  clearUnconfirmedAccess,
  emailUnconfirmed,
  requireAuth,
  requireAuthEvenUnconfirmed,
  verifyGoogleIdToken,
  signState,
  verifyState,
  isAllowedReturnTo,
  clearedGoogleStateCookie,
  GOOGLE_CALLBACK_PATH,
  GOOGLE_STATE_COOKIE_TTL_SECONDS,
  googleStateCookie,
  newGoogleBrowserNonce,
  startedInThisBrowser,
  resolveGoogleUser,
  issueSession,
  newSessionEndKey,
  issueSessionCookie,
  endSession,
  moveSessionCookie,
  sendSession,
  hashPassword,
  verifyPassword,
  boundTo,
  TOKEN_TTL_SECONDS,
  type AuthUser,
} from '../auth';
import { sendMail } from '../email';
import { cancelEmailChange, pendingEmailChange, sendEmailChangeLink } from '../email-change';
import {
  clearedMarker,
  confirmWithOwnLink,
  EMAIL_LINK_COLUMNS,
  EMAIL_LINK_FINISH_PATH,
  linkExpired,
  markedLink,
  markerFor,
  spendLink,
  type EmailLink,
  type SpentLink,
} from '../email-link';
import {
  CONFIRM_LINKS_PER_HOUR,
  confirmLinksMailed,
  createEmailVerification,
  firstConfirmLink,
  randomToken,
  sha256Hex,
  verifyLink,
  VERIFY_TOKEN_TTL_HOURS,
} from '../email-verification';
import {
  renderAccountExists,
  renderConfirmEmail,
  renderEmailVerification,
  renderPasswordReset,
} from '../emailTemplates';
import { claimWelcomeOnConfirm, welcomeAfterAnswer, welcomeClaimed } from '../welcome';
import { defaultCategoryInserts } from '../profileData';
import { clearRateLimit, enforce, clientIp, rateLimit } from '../ratelimit';
import { requireProof } from '../reauth';

/** A session's end key, as newSessionEndKey makes it: 64 hex digits. */
const END_KEY = /^[0-9a-f]{64}$/;

/** End-session sends per address an hour: one device's resends (5 s doubling to a minute) and room. */
const END_SESSION_LIMIT = 120;
import { getTotpForLogin, issueTwofaChallengeCookie } from '../twofa';
import { logAuthEvent } from '../authlog';
import { captchaRejection, verifyTurnstileDetailed } from '../turnstile';
import { mailOriginsWithApp } from '../reminders';
import { ACCOUNT_ANSWERS } from '../../../shared/accountAnswers.messages';
import { CAPTCHA_ACTIONS } from '../../../shared/captchaActions';
import { NOT_FOUND } from '../../../shared/notFound.messages';
import { checkSignInTry, coverNextTry, endLoginCheck, useUpLoginChecks } from '../login-check';
import {
  carriesSignupMarker,
  clearedSignupMarker,
  signupMarker,
  signupMarkerFor,
} from '../signup-marker';
import { refusalOf } from '../../../shared/refusal';
import {
  addressProblems,
  noProblems,
  registrationProblems,
  resetPasswordProblems,
  signInProblems,
} from '../../../shared/signInSchema';

// A fixed, valid-format PBKDF2 hash (the same 100k cost as a freshly minted real one) that no
// password matches. Login verifies against this when the account or its hash is absent, so the
// response time is the same whether or not the email is registered — closing the user-enumeration
// timing oracle. Kept in lock-step with PBKDF2_ITERATIONS in auth.ts so the dummy verify costs the
// same as a real one — and, critically, stays within the Workers PBKDF2 100k cap (a 600k dummy
// made login throw for non-existent accounts instead of returning 401). A test compares the two.
export const DUMMY_PASSWORD_HASH = `pbkdf2$100000$${'A'.repeat(22)}$${'A'.repeat(43)}`;

// How long a password-reset magic link stays valid. Tune freely (a few hours is the
// safe default; raise toward 24–72h if you want links to survive longer email delays).
const RESET_TOKEN_TTL_HOURS = 2;

// Google Sign-In (server-side code flow) + session endpoints. The token is set as
// an httpOnly cookie, so the browser never handles it directly.
export const authRoutes = new Hono<AppEnv>();

// 1) Kick off login: redirect to Google with a signed state carrying returnTo, and leave the
// cookie that the callback checks against the state (GOOGLE_STATE_COOKIE in auth.ts).
authRoutes.get('/api/auth/google/start', async (c) => {
  const { GOOGLE_CLIENT_ID, JWT_SECRET } = c.env;
  if (!GOOGLE_CLIENT_ID || !JWT_SECRET)
    return c.json({ error: 'Google login not configured' }, 500);

  const url = new URL(c.req.url);
  const returnTo = url.searchParams.get('returnTo') || c.env.CORS_ORIGIN || url.origin;
  if (!isAllowedReturnTo(returnTo, c.env)) return c.json({ error: 'Invalid returnTo' }, 400);

  const browser = await newGoogleBrowserNonce();
  const state = await signState(
    { returnTo, ts: Date.now(), browser: browser.hash },
    JWT_SECRET,
    c.env.APP_ENV
  );
  const redirectUri = `${url.origin}${GOOGLE_CALLBACK_PATH}`;
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.searchParams.set('client_id', GOOGLE_CLIENT_ID);
  auth.searchParams.set('redirect_uri', redirectUri);
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('scope', 'openid email profile');
  auth.searchParams.set('state', state);
  auth.searchParams.set('prompt', 'select_account');
  return new Response(null, {
    status: 302,
    headers: {
      Location: auth.toString(),
      'Set-Cookie': googleStateCookie(browser.nonce, GOOGLE_STATE_COOKIE_TTL_SECONDS, c.env),
    },
  });
});

// The cookie the start route left belongs to that start, and only that start's callback clears
// it: once the browser check has passed, every answer clears it, an error answer included. An
// answer before that (a refused state, another start's state) leaves it for the callback it
// belongs to; it expires on its own with the state.
const ownGoogleStateCookie = new WeakSet<Request>();
authRoutes.use(GOOGLE_CALLBACK_PATH, async (c, next) => {
  await next();
  if (ownGoogleStateCookie.has(c.req.raw)) {
    c.res.headers.append('Set-Cookie', clearedGoogleStateCookie(c.env));
  }
});

// 2) Google redirect target: exchange code, verify, set session cookie, go home.
authRoutes.get(GOOGLE_CALLBACK_PATH, async (c) => {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, JWT_SECRET } = c.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !JWT_SECRET) {
    return c.json({ error: 'Google login not configured' }, 500);
  }
  const url = new URL(c.req.url);
  const code = url.searchParams.get('code');
  const rawState = url.searchParams.get('state');
  if (!code || !rawState) return c.json({ error: 'Missing code or state' }, 400);

  const state = await verifyState(rawState, JWT_SECRET, c.env.APP_ENV);
  if (!state || !isAllowedReturnTo(state.returnTo, c.env))
    return c.json({ error: 'Invalid state' }, 400);
  // The sign-in finishes in the browser that started it. Any other gets the app back signed out,
  // which shows sign-in, before Google is asked whose account this is: no account, session or
  // mail comes of it.
  if (!(await startedInThisBrowser(c.req.raw, state))) {
    logAuthEvent(c, { event: 'login', outcome: 'denied', reason: 'google_started_elsewhere' });
    return new Response(null, { status: 302, headers: { Location: state.returnTo } });
  }
  ownGoogleStateCookie.add(c.req.raw);

  const redirectUri = `${url.origin}${GOOGLE_CALLBACK_PATH}`;
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) return c.json({ error: 'Token exchange failed' }, 401);
  const tok = (await tokenRes.json()) as { id_token?: string };
  if (!tok.id_token) return c.json({ error: 'No id_token returned' }, 401);

  const claims = await verifyGoogleIdToken(tok.id_token, GOOGLE_CLIENT_ID);
  if (!claims) return c.json({ error: 'Invalid id_token' }, 401);

  const { userId, cleared, tokenVersion, welcome } = await resolveGoogleUser(c.env.DB, claims);
  const signIn = { userId, provider: 'google', tokenVersion };
  // A Google sign-up, or a first sign-in that confirms an address, gets the Welcome once, after
  // the redirect: a mail that fails never holds up the sign-in (welcome.ts).
  if (welcome) welcomeAfterAnswer(c)(userId);
  // Second factor: same rule as password login. The redirect carries ?twofa=1 so the SPA knows
  // to show the code screen instead of treating the return as signed-in.
  if (await getTotpForLogin(c.env, userId)) {
    logAuthEvent(c, { event: 'twofa', outcome: 'ok', reason: 'challenge_issued', userId });
    const dest = new URL(state.returnTo);
    dest.searchParams.set('twofa', '1');
    return new Response(null, {
      status: 302,
      headers: {
        Location: dest.toString(),
        'Set-Cookie': await issueTwofaChallengeCookie(c.env, signIn),
      },
    });
  }
  const sessionCookie = await issueSessionCookie(c.env, signIn, sessionOrigin(c));
  if (!sessionCookie) return c.json({ error: ACCOUNT_ANSWERS.tryAgain }, 409);
  // Joining removed what the account had set up before its address was confirmed: ?cleared=
  // names what (`password,passkeys`), so the app can say so. Joining clears the TOTP too, so this
  // never meets ?twofa=1.
  let location = state.returnTo;
  if (cleared.length > 0) {
    const dest = new URL(state.returnTo);
    dest.searchParams.set('cleared', cleared.join(','));
    location = dest.toString();
  }
  // Build the redirect explicitly so the Set-Cookie lines are guaranteed to ride along.
  const signedIn = new Response(null, { status: 302, headers: { Location: location } });
  sendSession(signedIn.headers, c.env, sessionCookie);
  return signedIn;
});

/** An account as signing up, and sending its confirm link again, look one up. */
interface AccountAtAddress {
  id: number;
  email_verified: number;
  auth_provider: string;
  password_hash: string | null;
}

/** The account at `email`, or null. */
function lookUpAddress(env: Env, email: string): Promise<AccountAtAddress | null> {
  return env.DB.prepare(
    'SELECT id, email_verified, auth_provider, password_hash FROM users WHERE email = ?'
  )
    .bind(email)
    .first<AccountAtAddress>();
}

/**
 * The password a sign-up sent, checked once after its answer whatever the address: against the
 * hash of the account there when that account waits for its confirm link (`waiting`), and against
 * DUMMY_PASSWORD_HASH for every other address (none, a new account, a confirmed one, a Google
 * one), as a sign-in checks an address with no account. Every sign-up does the same work after
 * its answer.
 *
 * A sign-up again with the same password, at an address that still waits for its confirm link,
 * gives the account the hash this sign-up computed. Same password, new salt, so the sign-up's
 * marker (signup-marker.ts) matches the account and the fresh link signs this browser in. The
 * write is bound to the hash it checked and to the address still waiting, so a password set or an
 * address confirmed meanwhile is left as it is. Another password changes nothing.
 */
async function checkSignUpPassword(
  env: Env,
  waiting: AccountAtAddress | null,
  password: string,
  passwordHash: string
): Promise<void> {
  const stored = waiting?.password_hash ?? null;
  const same = await verifyPassword(password, stored ?? DUMMY_PASSWORD_HASH);
  if (!waiting || !stored || !same) return;
  await env.DB.prepare(
    'UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ? AND email_verified = 0'
  )
    .bind(passwordHash, waiting.id, stored)
    .run();
}

/**
 * The account at `email` (`found`), or the one sign-up makes there (`made`, with the token of its
 * first confirm link). The account, its profile and that link are written in one batch, so a
 * failure leaves none of them behind and the work can run again from the start.
 */
async function accountAt(
  env: Env,
  email: string,
  passwordHash: string
): Promise<{ found: AccountAtAddress } | { made: { token: string } }> {
  const found = await lookUpAddress(env, email);
  if (found) return { found };
  const token = randomToken();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (email, password_hash, email_verified, auth_provider) VALUES (?, ?, 0, 'password')"
    ).bind(email, passwordHash),
    env.DB.prepare(
      "INSERT INTO profiles (name, user_id) SELECT 'Personal Profile', id FROM users WHERE email = ?"
    ).bind(email),
    // The profile starts with the default categories (profileData.ts).
    ...defaultCategoryInserts(
      env.DB,
      `SELECT own.id FROM profiles own JOIN users u ON u.id = own.user_id
       WHERE u.email = ? AND own.name = 'Personal Profile'`,
      email
    ),
    await firstConfirmLink(env.DB, email, token),
  ]);
  return { made: { token } };
}

/**
 * The work a sign-up does after its answer. A new address gets an account, with a profile, and
 * Confirm, the mail with the link that opens it; the Welcome comes once the address is confirmed
 * (welcome.ts). A password account waiting for its confirm link gets a fresh one, as Send the link
 * again would mail it, and keeps its password: typed again, the same password is stored with this
 * sign-up's hash. Any other address with an account gets a notice that someone tried, and nothing
 * else changes. Every address has its password checked once, the same way (checkSignUpPassword).
 *
 * `passwordHash` is the hash the route computed before its answer, for the sign-up marker.
 *
 * Finding or making the account runs a second time when the first try fails. A second failure
 * reaches the caller, which logs it: the answer has gone.
 */
async function signUpAfterAnswer(
  env: Env,
  email: string,
  password: string,
  passwordHash: string,
  base: string,
  apiOrigin: string,
  /** The sign-up request's zone, for the year in the mails' footers. */
  requestZone: string
): Promise<void> {
  const account = await accountAt(env, email, passwordHash).catch(() =>
    accountAt(env, email, passwordHash)
  );
  const waiting = 'found' in account && emailUnconfirmed(account.found) ? account.found : null;
  await checkSignUpPassword(env, waiting, password, passwordHash).catch((e: unknown) => {
    console.error('Sign-up could not check the password:', e);
  });
  if (waiting) {
    await mailFreshConfirmLink(env, waiting.id, email, base, apiOrigin, requestZone).catch(
      (e: unknown) => {
        console.error('Confirm link could not be sent again:', e);
      }
    );
    return;
  }
  if ('found' in account) {
    // To the account that has the address: its calendar, else the request's.
    const owner = await env.DB.prepare('SELECT time_zone FROM users WHERE email = ?')
      .bind(email)
      .first<{ time_zone: string | null }>();
    const notice = renderAccountExists({
      ...mailOriginsWithApp(env, base),
      timeZone: mailZone(owner?.time_zone, requestZone),
    });
    await sendMail(env, email, notice.subject, notice.html, { text: notice.text }).catch(
      (e: unknown) => {
        console.error('account-exists notice email failed to send:', e);
      }
    );
    return;
  }
  const confirm = renderConfirmEmail({
    link: verifyLink(apiOrigin, account.made.token, base),
    ttlHours: VERIFY_TOKEN_TTL_HOURS,
    ...mailOriginsWithApp(env, base),
    // A new account has no zone yet: the sign-up request's.
    timeZone: requestZone,
  });
  await sendMail(env, email, confirm.subject, confirm.html, { text: confirm.text }).catch(
    (e: unknown) => {
      console.error('Confirm email failed:', e);
    }
  );
}

// Email + password registration. Anti-enumeration (CR-9): the answer is the same whether or not
// the address already has an account, and it comes before any work on one. Making the account,
// or telling the address's owner that someone tried, happens after the answer
// (signUpAfterAnswer), which tries the account work twice; a failure it cannot get past is
// logged, not answered. No session is set: a password account signs in once its address is
// confirmed. The answer carries the sign-up marker (signup-marker.ts), set the same way for every
// address, so the confirm link opened in this browser signs it in.
authRoutes.post('/api/auth/register', async (c) => {
  const rl = await enforce(c, `register:${clientIp(c)}`, 5, 3600);
  if (rl) return rl;
  if (!c.env.JWT_SECRET) return c.json({ error: 'Auth not configured' }, 500);
  const body = (await c.req.json().catch(() => ({}))) as {
    email?: string;
    password?: string;
    turnstileToken?: string;
  };
  const captcha = await verifyTurnstileDetailed(c, body.turnstileToken, [CAPTCHA_ACTIONS.signIn]);
  if (!captcha.ok) return captchaRejection(c, captcha);
  const email = (body.email ?? '').trim().toLowerCase();
  const password = body.password ?? '';
  // The field each problem is about, in the words the form uses (shared/signInSchema.ts).
  const refused = registrationProblems({ email, password });
  if (!noProblems(refused)) return c.json(refusalOf(refused), 400);
  // Per-email cap (on top of the per-IP cap) so one address can't be email-bombed / junk-registered
  // from rotating IPs. Mirrors forgot-password; the response stays neutral (429 for existing + new).
  const emailRl = await enforce(c, `register-email:${email}`, 3, 3600);
  if (emailRl) return emailRl;
  const base = c.env.CORS_ORIGIN || c.env.APP_ORIGINS?.split(',')[0] || new URL(c.req.url).origin;
  // Hashed before the answer, for every address alike: the marker signs the hash, and nothing is
  // read before the answer, so it takes the same time whether or not the address has an account.
  const passwordHash = await hashPassword(password);
  const marker = await signupMarker(c.env, email, passwordHash);
  if (marker) c.header('Set-Cookie', marker, { append: true });
  c.executionCtx.waitUntil(
    signUpAfterAnswer(
      c.env,
      email,
      password,
      passwordHash,
      base,
      new URL(c.req.url).origin,
      requestTimeZone(c)
    ).catch((e: unknown) => {
      console.error('Sign-up could not make the account:', e);
    })
  );
  return c.json({ ok: true });
});

/** What to remember about the device signing in, so it can be shown back to the user later. */
const sessionOrigin = (c: Context<AppEnv>) => ({
  userAgent: c.req.header('user-agent') ?? null,
  ip: clientIp(c),
});

/**
 * Login throttles. The window is shared; the two limits are not.
 *
 * The IP ceiling is a flood guard on a key that is not a person — CGNAT puts a whole carrier
 * behind one address. The per-account limit is the one that stops guessing at a specific account,
 * and both are cleared on a successful sign-in.
 */
// The limits on typing a password, per network address and per account. Proving who you are with it
// (routes/reauth.ts) counts in the same buckets.
export const LOGIN_WINDOW_SEC = 900;
export const LOGIN_IP_LIMIT = 30;
export const LOGIN_EMAIL_LIMIT = 10;
export const loginIpBucket = (ip: string) => `login:${ip}`;
export const loginAddressBucket = (email: string) => `login-email:${email}`;

/** What a sign-in with a wrong address or password is answered, with 401. */
const WRONG_PASSWORD = {
  get error() {
    return ACCOUNT_ANSWERS.wrongPassword;
  },
};

// Email + password login.
authRoutes.post('/api/auth/login', async (c) => {
  // It names the session (its id and end key) or the account: no cache keeps it.
  c.header('Cache-Control', 'no-store');
  // Per-IP, and generous: an IP is not a person. A household, an office and an entire mobile
  // carrier behind CGNAT all share one, so this ceiling only exists to stop a flood — the
  // per-account limit below is the one that actually protects an account.
  const ipBucket = loginIpBucket(clientIp(c));
  const rl = await enforce(c, ipBucket, LOGIN_IP_LIMIT, LOGIN_WINDOW_SEC);
  if (rl) {
    logAuthEvent(c, { event: 'login', outcome: 'denied', reason: 'rate_limited_ip' });
    return rl;
  }
  if (!c.env.JWT_SECRET) return c.json({ error: 'Auth not configured' }, 500);
  const body = (await c.req.json().catch(() => ({}))) as {
    email?: string;
    password?: string;
    turnstileToken?: string;
  };
  // A token Cloudflare passes now, or the login check an earlier try left (login-check.ts): a
  // solved check covers the tries after a wrong password for five minutes.
  const check = await checkSignInTry(c, body.turnstileToken);
  if (!check.ok) {
    // The widget goes green and the request is still refused, which reads as the app being broken.
    // Recording the reason is what turns that into a five-second diagnosis.
    logAuthEvent(c, { event: 'login', outcome: 'denied', reason: check.why });
    endLoginCheck(c, check);
    return captchaRejection(c, check.result);
  }
  /** The 401 for a wrong address or password, saying how long the check covers the next try. */
  const refuse = async () => {
    const checkValidForSeconds = await coverNextTry(c, check);
    return c.json(
      checkValidForSeconds === undefined
        ? WRONG_PASSWORD
        : { ...WRONG_PASSWORD, checkValidForSeconds },
      401
    );
  };
  const email = (body.email ?? '').trim().toLowerCase();
  const password = body.password ?? '';
  // Only a field left empty is named. A wrong address or password names neither (below).
  const missing = signInProblems({ email, password });
  if (!noProblems(missing)) return c.json(refusalOf(missing), 400);
  // Per-account throttle (on top of per-IP) so a single account can't be brute-forced from rotating
  // IPs. Mirrors the layered approach used in forgot-password.
  const emailBucket = loginAddressBucket(email);
  const emailRl = await enforce(c, emailBucket, LOGIN_EMAIL_LIMIT, LOGIN_WINDOW_SEC);
  if (emailRl) {
    logAuthEvent(c, { event: 'login', outcome: 'denied', reason: 'rate_limited_email', email });
    return emailRl;
  }
  // token_version is read with the password: the session below is bound to it. So is whether the
  // account waits for its confirm link.
  const user = await c.env.DB.prepare(
    'SELECT id, password_hash, token_version, email_verified, auth_provider FROM users WHERE email = ?'
  )
    .bind(email)
    .first<{
      id: number;
      password_hash: string | null;
      token_version: number;
      email_verified: number;
      auth_provider: string;
    }>();
  // A confirm link this browser opened before signing in (email-link.ts). It is read before the
  // password is checked, whatever the password turns out to be, so a request that carries one
  // does the same work for a wrong password as for a right one.
  const { link: opened } = await markedLink(c.req.raw, c.env, c.env.DB);
  // Always run a verification — against a dummy hash when the account/hash is missing — so login
  // takes the same time regardless of whether the email exists (anti-enumeration). Then branch on
  // the real outcome.
  const passwordOk = await verifyPassword(password, user?.password_hash || DUMMY_PASSWORD_HASH);
  if (!user || !user.password_hash || !passwordOk) {
    logAuthEvent(c, { event: 'login', outcome: 'denied', reason: 'bad_credentials', email });
    return refuse();
  }
  // An account waiting for its confirm link is answered as a wrong password is, after the same
  // work, and its limits are left as a wrong password leaves them: nothing in the answer says the
  // password was right. Unless this browser opened that account's confirm link: then the password
  // and the mailbox are both proved, and the link confirms the address before the sign-in goes on.
  let confirmedNow = false;
  if (emailUnconfirmed(user)) {
    confirmedNow = await confirmWithOwnLink(c.env.DB, user.id, opened, welcomeAfterAnswer(c));
    if (!confirmedNow) {
      logAuthEvent(c, { event: 'login', outcome: 'denied', reason: 'email_unconfirmed', email });
      return refuse();
    }
  }
  // The marker has done its work once the link is spent.
  const finished = confirmedNow ? { emailConfirmed: true } : {};
  const clearMarker = () => {
    if (confirmedNow) c.header('Set-Cookie', clearedMarker(c.env), { append: true });
  };
  // Signing in correctly proves the credentials are right, so it must not spend the budget that
  // exists to stop people guessing them. Without this, ten successful logins in a quarter of an
  // hour — one person with a phone, a tablet and a laptop — locked the account out of its own
  // password. Failures still accumulate exactly as before.
  await Promise.all([clearRateLimit(c.env, ipBucket), clearRateLimit(c.env, emailBucket)]);
  const signIn = { userId: user.id, provider: 'password', tokenVersion: user.token_version };
  // Second factor: the password alone must not buy a session for a 2FA account. The browser
  // gets a short-lived challenge cookie instead; /api/auth/2fa/verify trades it for the session.
  if (await getTotpForLogin(c.env, user.id)) {
    logAuthEvent(c, {
      event: 'twofa',
      outcome: 'ok',
      reason: 'challenge_issued',
      userId: user.id,
      email,
    });
    c.header('Set-Cookie', await issueTwofaChallengeCookie(c.env, signIn));
    clearMarker();
    // The password was right: the check that covered the tries before it has done its work.
    await useUpLoginChecks(c, check);
    return c.json({ twofaRequired: true, ...finished });
  }
  const session = await issueSession(c.env, signIn, sessionOrigin(c));
  if (!session) return c.json({ error: ACCOUNT_ANSWERS.tryAgain }, 409);
  logAuthEvent(c, { event: 'login', outcome: 'ok', userId: user.id, email });
  sendSession(c, c.env, session.cookie);
  clearMarker();
  await useUpLoginChecks(c, check);
  return c.json({
    id: user.id,
    email,
    session_id: session.sessionId,
    end_key: session.endKey,
    ...finished,
  });
});

/**
 * The work a reset request does after its answer: when `email` has an account, end the links it
 * has not used, mint a new one and mail it. A failure here changes no answer; the person asks
 * again.
 */
async function mailResetLinkIfAccount(
  env: Env,
  email: string,
  base: string,
  requestZone: string
): Promise<void> {
  const user = await env.DB.prepare('SELECT id, time_zone FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: number; time_zone: string | null }>();
  if (!user) return;
  // Invalidate any previous unused links for this user, then mint a fresh one.
  await env.DB.prepare('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL')
    .bind(user.id)
    .run();
  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_HOURS * 3_600_000).toISOString();
  await env.DB.prepare(
    'INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)'
  )
    .bind(user.id, tokenHash, expiresAt)
    .run();
  const link = `${base}/#reset-password?token=${token}`;
  const reset = renderPasswordReset({
    link,
    ttlHours: RESET_TOKEN_TTL_HOURS,
    ...mailOriginsWithApp(env, base),
    timeZone: mailZone(user.time_zone, requestZone),
  });
  await sendMail(env, email, reset.subject, reset.html, { text: reset.text });
}

// Forgot password: email a magic reset link. Always returns 200 with no hint about whether
// the account exists (anti-enumeration). Only one active token per user at a time.
authRoutes.post('/api/auth/forgot-password', async (c) => {
  const ipRl = await enforce(c, `forgot-ip:${clientIp(c)}`, 5, 900);
  if (ipRl) return ipRl;
  const body = (await c.req.json().catch(() => ({}))) as {
    email?: string;
    turnstileToken?: string;
  };
  const captcha = await verifyTurnstileDetailed(c, body.turnstileToken, [CAPTCHA_ACTIONS.signIn]);
  if (!captcha.ok) return captchaRejection(c, captcha);
  const email = (body.email ?? '').trim().toLowerCase();
  const refused = addressProblems({ email });
  if (!noProblems(refused)) return c.json(refusalOf(refused), 400);
  // Per-email cap (on top of per-IP) so one address can't be bombed from rotating IPs.
  const emailRl = await enforce(c, `forgot-email:${email}`, 3, 3600);
  if (emailRl) return emailRl;

  // The answer comes first. Looking the address up, minting its link and mailing it come after
  // the answer (mailResetLinkIfAccount), and a failure there is logged, not answered.
  const base = c.env.CORS_ORIGIN || c.env.APP_ORIGINS?.split(',')[0] || new URL(c.req.url).origin;
  c.executionCtx.waitUntil(
    mailResetLinkIfAccount(c.env, email, base, requestTimeZone(c)).catch((e: unknown) => {
      console.error('Password reset link could not be sent:', e);
    })
  );
  return c.json({ ok: true });
});

// Check a reset link without consuming it (lets the reset page show "expired" up front).
authRoutes.get('/api/auth/reset-password', async (c) => {
  const token = c.req.query('token') ?? '';
  if (!token) return c.json({ valid: false });
  // expires_at is written as ISO 8601. datetime(expires_at) and datetime('now') compare the two in
  // one format, and the POST below compares the same way.
  const row = await c.env.DB.prepare(
    "SELECT id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND datetime(expires_at) > datetime('now')"
  )
    .bind(await sha256Hex(token))
    .first();
  return c.json({ valid: !!row });
});

// Consume the token, set the new password, revoke other sessions, and sign the user in.
authRoutes.post('/api/auth/reset-password', async (c) => {
  const rl = await enforce(c, `reset:${clientIp(c)}`, 10, 900);
  if (rl) return rl;
  if (!c.env.JWT_SECRET) return c.json({ error: 'Auth not configured' }, 500);
  const body = (await c.req.json().catch(() => ({}))) as { token?: string; password?: string };
  const token = (body.token ?? '').trim();
  const password = body.password ?? '';
  if (!token) return c.json({ error: 'Missing reset token' }, 400);
  const refused = resetPasswordProblems({ password });
  if (!noProblems(refused)) return c.json(refusalOf(refused), 400);

  // Deliberately does NOT filter on `used_at IS NULL`. Whether the link is still unspent is
  // decided by the conditional UPDATE below and nowhere else — two gates for one fact means the
  // read can say yes while the write says no, and the read is the one that is not a claim.
  const row = await c.env.DB.prepare(
    "SELECT id, user_id FROM password_resets WHERE token_hash = ? AND datetime(expires_at) > datetime('now')"
  )
    .bind(await sha256Hex(token))
    .first<{ id: number; user_id: number }>();
  if (!row) return c.json({ error: ACCOUNT_ANSWERS.resetLink }, 400);

  // Spend the token, and only if it is still unspent. This is the gate. It used to be a read
  // (`used_at IS NULL` in the SELECT) followed by an unconditional write, so two requests carrying
  // the same link — a mail client prefetching it while the person clicks, a forwarded message —
  // both passed the read and both set a password, with no way to say which one won.
  const claimed = await c.env.DB.prepare(
    "UPDATE password_resets SET used_at = datetime('now') WHERE id = ? AND used_at IS NULL"
  )
    .bind(row.id)
    .run();
  if ((claimed.meta.changes ?? 0) === 0) {
    return c.json({ error: ACCOUNT_ANSWERS.resetLink }, 400);
  }

  const passwordHash = await hashPassword(password);
  // One batch, so the password change and the retiring of the account's other pending links
  // either both happen or neither does. They used to be separate awaited writes: a failure
  // between them left live reset links pointing at an account whose password had just changed.
  const clearing = clearUnconfirmedAccess(c.env.DB, row.user_id);
  const results = await c.env.DB.batch([
    // On an account whose address was not confirmed yet, every way in that was set up before goes
    // first (clearUnconfirmedAccess), the old password with it. It has to come before the write
    // below: that write confirms the address, after which these do nothing, and it sets the new
    // password, which has to be the one that stays. A confirmed account keeps everything it has.
    ...clearing,
    // The account's welcome, claimed while its address is unconfirmed (welcome.ts).
    claimWelcomeOnConfirm(c.env.DB, row.user_id),
    // Set the password, mark the email verified (they proved control), and bump token_version
    // to revoke every previously issued session.
    c.env.DB.prepare(
      'UPDATE users SET password_hash = ?, email_verified = 1, token_version = token_version + 1 WHERE id = ?'
    ).bind(passwordHash, row.user_id),
    // A new password starts over: no session's proof of who it is outlives it (reauth.ts).
    c.env.DB.prepare('UPDATE auth_sessions SET proved_at = NULL WHERE user_id = ?').bind(
      row.user_id
    ),
    c.env.DB.prepare('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL').bind(
      row.user_id
    ),
  ]);
  // Do NOT auto-login: send the user back to the sign-in screen to log in with the new
  // password (avoids a half-authenticated state). The token_version bump above already
  // revoked any existing sessions. `cleared` names what else went, if anything, so the app can
  // say what.
  const cleared = clearedWorthSaying(clearedAccess(results), 'reset');
  if (welcomeClaimed(results[clearing.length])) welcomeAfterAnswer(c)(row.user_id);
  return c.json(cleared.length > 0 ? { ok: true, cleared } : { ok: true });
});

// ── Email verification ─────────────────────────────────────────────────────────────────────────

/**
 * The confirm link, opened without its account's session in the browser that signed up, while
 * that sign-up's marker lasts (signup-marker.ts): it confirms the address and signs in, with no
 * password asked. Null when the link asks for the password instead, as it does anywhere else.
 *
 * It signs in only when every one of these holds: it is a confirm link; its account is a password
 * account that still waits for it; the account's address is the one the link was mailed to; the
 * account asks for no second factor, which a password sign-in would ask for; and the browser
 * carries a marker for that address and the account's current password hash.
 *
 * Spending the link is the claim, as on every other path (spendLink). The session is bound to
 * the token_version read before it (issueSessionCookie), so one that moved on in between gets the
 * confirmed address and no session: the person signs in as usual.
 *
 * `replacing` is this browser's session of another account, if the request carried one. The new
 * session cookie takes its place, so that session ends first, by its row, as signing out ends it
 * (POST /api/auth/logout). That account's sessions elsewhere stay as they are.
 */
async function signInFromSignUp(
  c: Context<AppEnv>,
  link: EmailLink,
  replacing: AuthUser | null
): Promise<{ spent: SpentLink; session: string | null } | null> {
  if (link.purpose !== 'confirm' || !carriesSignupMarker(c.req.raw)) return null;
  const account = await c.env.DB.prepare(
    'SELECT email, password_hash, token_version, email_verified, auth_provider FROM users WHERE id = ?'
  )
    .bind(link.user_id)
    .first<{
      email: string | null;
      password_hash: string | null;
      token_version: number;
      email_verified: number;
      auth_provider: string;
    }>();
  if (!account || !emailUnconfirmed(account) || !account.password_hash) return null;
  if ((account.email ?? '').toLowerCase() !== link.email.toLowerCase()) return null;
  if (await getTotpForLogin(c.env, link.user_id)) return null;
  if (!(await signupMarkerFor(c.req.raw, c.env, link.email, account.password_hash))) return null;
  const spent = await spendLink(c.env.DB, link, welcomeAfterAnswer(c));
  if (spent !== 'confirmed') return { spent, session: null };
  if (replacing?.sessionId !== undefined) {
    await c.env.DB.prepare('DELETE FROM auth_sessions WHERE id = ? AND user_id = ?')
      .bind(replacing.sessionId, replacing.userId)
      .run();
  }
  const session = await issueSessionCookie(
    c.env,
    { userId: link.user_id, provider: 'password', tokenVersion: account.token_version },
    sessionOrigin(c)
  );
  if (session) {
    logAuthEvent(c, {
      event: 'login',
      outcome: 'ok',
      reason: 'confirm_link',
      userId: link.user_id,
      email: link.email,
    });
  }
  return { spent, session };
}

// The emailed confirm link. A top-level navigation, so the outcome comes back to the app as a
// fragment (#everified=1 / #everified_error=…) the way the Google callback does — there is no
// page to render here and nothing for the user to type.
//
// Two kinds of link land here (migration 0031): one confirms the address the account has, the
// other moves the account to the address it was mailed to. The second adds `change=1` to every
// answer that names its outcome, so the app can say which happened.
//
// Either kind is spent with its own account's session. The session cookie is SameSite=Lax on this
// API's host, so it reaches this origin on a top-level navigation from a mail client. A confirm
// link is also spent, and signs in, in the browser that signed up, while its sign-up marker lasts
// (signInFromSignUp): the answer adds `signed_in=1`. Opened anywhere
// else, the link stays unspent, the answer is `signin_required`, and the browser keeps a marker
// that finishes the link once its account signs in there: a password sign-in spends a confirm
// link itself (POST /api/auth/login), and the app finishes any other link after a sign-in
// (email-link.ts, POST /api/auth/email-link/finish).
authRoutes.get('/api/auth/verify-email', async (c) => {
  const rl = await enforce(c, `verify-email:${clientIp(c)}`, 30, 60);
  if (rl) return rl;
  const base = c.env.CORS_ORIGIN || c.env.APP_ORIGINS?.split(',')[0] || new URL(c.req.url).origin;
  const requested = c.req.query('returnTo') ?? '';
  const returnTo = isAllowedReturnTo(requested, c.env) ? requested : base;
  const back = (fragment: string) =>
    new Response(null, { status: 302, headers: { Location: `${returnTo}/#${fragment}` } });
  const fail = (reason: string, change = false) =>
    back(`everified_error=${encodeURIComponent(reason)}${change ? '&change=1' : ''}`);

  const token = c.req.query('token') ?? '';
  if (!token) return fail('missing_token');
  // The read finds the token; spendLink's conditional UPDATE decides whether it is still
  // spendable, so a read that says yes can never disagree with the write.
  const link = await c.env.DB.prepare(
    `SELECT ${EMAIL_LINK_COLUMNS} FROM email_verifications WHERE token_hash = ?`
  )
    .bind(await sha256Hex(token))
    .first<EmailLink>();
  // One message for an unknown token and one for an already-used one would let a caller probe
  // token state, so both land here.
  if (!link) return fail('invalid_or_used');
  const change = link.purpose === 'change';
  const auth = await authenticateRequest(c.req.raw, c.env);
  if (auth.user?.userId !== link.user_id) {
    // No session, or another account's: the link waits for its own account to sign in here.
    // Unless no sign-in can complete it: the account is gone, or the link is spent or expired.
    const owner = await c.env.DB.prepare('SELECT 1 AS found FROM users WHERE id = ?')
      .bind(link.user_id)
      .first();
    if (!owner || link.used_at !== null) return fail('invalid_or_used');
    if (linkExpired(link)) return fail('expired', change);
    const fromSignUp = await signInFromSignUp(c, link, auth.user);
    if (fromSignUp?.spent === 'confirmed') {
      const signedIn = back(fromSignUp.session ? 'everified=1&signed_in=1' : 'everified=1');
      if (fromSignUp.session) sendSession(signedIn.headers, c.env, fromSignUp.session);
      signedIn.headers.append('Set-Cookie', clearedSignupMarker(c.env));
      return signedIn;
    }
    if (fromSignUp?.spent === 'invalid') return fail('invalid_or_used');
    if (fromSignUp) return fail(fromSignUp.spent);
    const asked = fail('signin_required', change);
    asked.headers.append('Set-Cookie', await markerFor(c.env, link));
    return asked;
  }
  const spent = await spendLink(c.env.DB, link, welcomeAfterAnswer(c));
  if (spent === 'confirmed') return back('everified=1');
  if (spent === 'changed') return back('everified=1&change=1');
  if (spent === 'email_taken') return fail('email_taken', true);
  if (spent === 'invalid') return fail('invalid_or_used');
  return fail(spent, change);
});

/** What POST /api/auth/email-link/finish answers. */
type EmailLinkOutcome = 'confirmed' | 'changed' | 'email_taken' | 'server_error' | 'none';

// Finish the link this browser opened without its account's session (verify-email above). The
// app calls this once someone signs in. The link finishes only for its own account's session,
// and only while it is unspent and unexpired; the answer says what happened, for the app to show.
//
// The marker stays for another account's session, so signing out and in to the right account
// still finishes the link. Every other answer clears it: the link finished, or it never can.
//
// An account waiting for its confirm link reaches this route: finishing the link is how a session
// it already had (one from before, or a passkey's) confirms its address.
authRoutes.post(EMAIL_LINK_FINISH_PATH, requireAuthEvenUnconfirmed, async (c) => {
  const rl = await enforce(c, `email-link-finish:${clientIp(c)}`, 30, 60);
  if (rl) return rl;
  const { link, carried } = await markedLink(c.req.raw, c.env, c.env.DB);
  const done = (outcome: EmailLinkOutcome, change = false) => {
    if (carried) c.header('Set-Cookie', clearedMarker(c.env));
    return c.json({ outcome, change });
  };
  if (!link) return done('none');
  const change = link.purpose === 'change';
  if (link.user_id !== c.get('userId')) return c.json({ outcome: 'other_account', change });
  // A spent or expired link is left exactly as it is.
  if (link.used_at !== null || linkExpired(link)) return done('none');
  const spent = await spendLink(c.env.DB, link, welcomeAfterAnswer(c));
  if (spent === 'expired' || spent === 'invalid') return done('none');
  return done(spent, change);
});

/**
 * An address as GET /api/auth/email-link names it: the first character of the part before the
 * last `@`, three dots whatever that part's length, then `@` and the whole domain, as in
 * `k•••@example.com`.
 */
export function maskedAddress(email: string): string {
  const at = email.lastIndexOf('@');
  const local = at === -1 ? email : email.slice(0, at);
  const domain = at === -1 ? '' : email.slice(at + 1);
  return `${Array.from(local)[0] ?? ''}•••@${domain}`;
}

// What the link this browser opened waits for, for the page that finishes a sign-up there: the
// address of a confirm link, unspent and unexpired, whose account still waits for it, read from
// the browser's marker (email-link.ts). `{ waiting: null }` for anything else. The address goes
// out as maskedAddress writes it, enough for the person to tell which of their addresses it is;
// the page asks for the address and its password. It checks no password and spends nothing: the
// sign-in the page sends (POST /api/auth/login) confirms the address as it always has.
authRoutes.get('/api/auth/email-link', async (c) => {
  const rl = await enforce(c, `email-link-read:${clientIp(c)}`, 30, 60);
  if (rl) return rl;
  const nothing = () => c.json({ waiting: null });
  const { link } = await markedLink(c.req.raw, c.env, c.env.DB);
  if (!link || link.purpose !== 'confirm' || link.used_at !== null || linkExpired(link)) {
    return nothing();
  }
  const account = await c.env.DB.prepare(
    'SELECT email, email_verified, auth_provider FROM users WHERE id = ?'
  )
    .bind(link.user_id)
    .first<{ email: string | null; email_verified: number; auth_provider: string }>();
  if (!account || !emailUnconfirmed(account)) return nothing();
  if ((account.email ?? '').toLowerCase() !== link.email.toLowerCase()) return nothing();
  return c.json({ waiting: 'confirm', email: maskedAddress(link.email) });
});

/**
 * The work a signed-out "Send the link again" does after its answer: when `email` belongs to a
 * password account waiting for its confirm link, mail it a fresh link (mailFreshConfirmLink). An
 * address with no account, a confirmed one and a Google account's get nothing.
 */
async function mailConfirmLinkIfWaiting(
  env: Env,
  email: string,
  base: string,
  apiOrigin: string,
  requestZone: string
): Promise<void> {
  const user = await lookUpAddress(env, email);
  if (!user || !emailUnconfirmed(user)) return;
  await mailFreshConfirmLink(env, user.id, email, base, apiOrigin, requestZone);
}

/**
 * Mint a fresh confirm link for account `userId`, which retires the ones it had, and mail it. For
 * the ways of asking that answer before they look the address up: once the address has had its
 * confirm links for the hour (CONFIRM_LINKS_PER_HOUR), nothing is minted or mailed, and the link
 * it has keeps working. Their answer has gone, the same either way.
 */
async function mailFreshConfirmLink(
  env: Env,
  userId: number,
  email: string,
  base: string,
  apiOrigin: string,
  /** The asking request's zone: the account's own is used when its app has sent one. */
  requestZone: string
): Promise<void> {
  const budget = await rateLimit(env, confirmLinksMailed(email), CONFIRM_LINKS_PER_HOUR, 3600);
  if (!budget.ok) return;
  const token = await createEmailVerification(env.DB, userId, email);
  const account = await env.DB.prepare('SELECT time_zone FROM users WHERE id = ?')
    .bind(userId)
    .first<{ time_zone: string | null }>();
  const mail = renderEmailVerification({
    link: verifyLink(apiOrigin, token, base),
    ttlHours: VERIFY_TOKEN_TTL_HOURS,
    ...mailOriginsWithApp(env, base),
    timeZone: mailZone(account?.time_zone, requestZone),
  });
  await sendMail(env, email, mail.subject, mail.html, { text: mail.text });
}

// Send the confirm link again, signed out: from Check your inbox after signing up, and from the
// sign-in form when a password sign-in is refused. It takes an address, and the answer is the same
// for every address, whether it has no account, a confirmed one, a Google account or one waiting
// for its link: the work comes after the answer (mailConfirmLinkIfWaiting). Its limits and captcha
// are a reset request's, with buckets of its own, and they run before anything looks at the
// address.
authRoutes.post('/api/auth/verify-email/resend', async (c) => {
  const ipRl = await enforce(c, `confirm-resend-ip:${clientIp(c)}`, 5, 900);
  if (ipRl) return ipRl;
  const body = (await c.req.json().catch(() => ({}))) as {
    email?: string;
    turnstileToken?: string;
  };
  const captcha = await verifyTurnstileDetailed(
    c,
    body.turnstileToken,
    // Check your inbox, and the sign-in forms' confirm step (one widget for all their modes).
    [CAPTCHA_ACTIONS.confirmLink, CAPTCHA_ACTIONS.signIn]
  );
  if (!captcha.ok) return captchaRejection(c, captcha);
  const email = (body.email ?? '').trim().toLowerCase();
  const refused = addressProblems({ email });
  if (!noProblems(refused)) return c.json(refusalOf(refused), 400);
  const emailRl = await enforce(c, `confirm-resend-email:${email}`, 3, 3600);
  if (emailRl) return emailRl;

  const base = c.env.CORS_ORIGIN || c.env.APP_ORIGINS?.split(',')[0] || new URL(c.req.url).origin;
  c.executionCtx.waitUntil(
    mailConfirmLinkIfWaiting(
      c.env,
      email,
      base,
      new URL(c.req.url).origin,
      requestTimeZone(c)
    ).catch((e: unknown) => {
      console.error('Confirm link could not be sent again:', e);
    })
  );
  return c.json({ ok: true });
});

// Send the confirm link again. Authenticated, so unlike forgot-password there is no address to
// keep secret — the caller has already proved the account is theirs, and a 429 can be shown.
// An account waiting for its confirm link reaches it: this is the Confirm your email screen's
// "Send the link again".
authRoutes.post('/api/auth/resend-verification', requireAuthEvenUnconfirmed, async (c) => {
  const userId = c.get('userId');
  const user = await c.env.DB.prepare('SELECT email, email_verified FROM users WHERE id = ?')
    .bind(userId)
    .first<{ email: string | null; email_verified: number }>();
  if (!user) return c.json({ error: NOT_FOUND.user }, 404);
  if (!user.email) return c.json({ error: ACCOUNT_ANSWERS.noEmail }, 400);
  // Not an error: the address is confirmed, which is what the caller wanted.
  if (user.email_verified) return c.json({ ok: true, alreadyVerified: true });
  // No limit per network address, unlike the signed-out ways of asking: the session decides the
  // address, so this route mails nobody but the account's own address, whoever calls it. That
  // address has two limits: its requests here, and the links it was mailed in the hour (below).
  const emailRl = await enforce(c, `resend-verification:${user.email}`, 3, 3600);
  if (emailRl) return emailRl;
  // The links this address has had in the hour, by every way of asking (mailFreshConfirmLink).
  // Only this account's own session reads the answer, so the limit can be said.
  const mailedRl = await enforce(c, confirmLinksMailed(user.email), CONFIRM_LINKS_PER_HOUR, 3600);
  if (mailedRl) return mailedRl;

  const base = c.env.CORS_ORIGIN || c.env.APP_ORIGINS?.split(',')[0] || new URL(c.req.url).origin;
  const token = await createEmailVerification(c.env.DB, userId, user.email, 'confirm', boundTo(c));
  if (token === null) return c.json({ error: ACCOUNT_ANSWERS.tryAgain }, 409);
  const link = verifyLink(new URL(c.req.url).origin, token, base);
  const mail = renderEmailVerification({
    link,
    ttlHours: VERIFY_TOKEN_TTL_HOURS,
    ...mailOriginsWithApp(c.env, base),
    // The account's own request: its zone, or the one its app last sent.
    timeZone: requestTimeZone(c),
  });
  await sendMail(c.env, user.email, mail.subject, mail.html, { text: mail.text });
  return c.json({ ok: true });
});

// Send the link for the account's waiting email change again (email-change.ts). A fresh link,
// which retires the earlier one; it shares its limits with asking for the change, and sends
// nothing once another account has the address (409).
authRoutes.post('/api/auth/email-change/resend', requireAuth, async (c) => {
  const userId = c.get('userId');
  const pendingEmail = await pendingEmailChange(c.env.DB, userId);
  if (!pendingEmail) return c.json({ error: ACCOUNT_ANSWERS.noChangeWaiting }, 404);
  const limited = await sendEmailChangeLink(c, userId, pendingEmail);
  if (limited) return limited;
  return c.json({ ok: true, pendingEmail });
});

// Cancel the account's waiting email change: its link stops working and the address stays.
// Nothing waiting is not an error; the outcome is the same.
authRoutes.delete('/api/auth/email-change', requireAuth, async (c) => {
  await cancelEmailChange(c.env.DB, c.get('userId'));
  return c.json({ ok: true });
});

// Current user. An account waiting for its confirm link reaches it too: email_verified and
// auth_provider ride along, and from them the app shows its Confirm your email screen, with the
// address, instead of the app. billing_account (1 or 0) says whether the account has a billing
// account at Stripe: that screen offers the billing portal, where a subscription is managed or
// cancelled, to an account that has one.
authRoutes.get('/api/auth/me', requireAuthEvenUnconfirmed, async (c) => {
  // It names the session (its id and end key) or the account: no cache keeps it.
  c.header('Cache-Control', 'no-store');
  const userId = c.get('userId');
  // The app asks this on every start, so a session under the cookie's old name moves here.
  moveSessionCookie(c);
  // The app asks this on every start, so the zone and the language it sends are kept here for every
  // account: the reminder and week-one crons read each person's date from the zone (reminders.ts,
  // weekOne.ts). Kept only when one changed, and a failure to keep them never fails the answer.
  try {
    await rememberZoneAndLanguage(c);
  } catch (e) {
    console.error('[auth] keeping the time zone and language failed:', (e as Error).message);
  }
  // has_password: whether a password signs in too. Linking Google keeps the password and sets
  // auth_provider to 'google' (src/auth.ts, where a Google sign-in links an account), and
  // /api/auth/login reads only password_hash, so auth_provider alone cannot say how the account
  // signs in (Settings, Account). has_passkey and has_two_factor go with it: together they say what
  // the account can prove itself with when a change asks who it is (shared/reauth.ts).
  const user = await c.env.DB.prepare(
    `SELECT id, username, email, auth_provider, email_verified,
            stripe_customer_id IS NOT NULL AS billing_account,
            password_hash IS NOT NULL AS has_password,
            EXISTS (SELECT 1 FROM webauthn_credentials WHERE user_id = users.id) AS has_passkey,
            EXISTS (SELECT 1 FROM totp_credentials
                     WHERE user_id = users.id AND confirmed_at IS NOT NULL) AS has_two_factor
       FROM users WHERE id = ?`
  )
    .bind(userId)
    .first();
  // The session's id and end key, when its token has a session (every token since the sessions
  // table): the app keeps both, so a sign-out the Worker did not hear can end this session with the
  // key (POST /api/auth/end-session) and never show it, by the id. A session from before migration
  // 0062 gets its key here.
  const sessionId = c.get('sessionId');
  if (sessionId === undefined) return c.json(user);
  return c.json({ ...user, session_id: sessionId, end_key: await endKeyOf(c.env, sessionId) });
});

/** This session's end key, given one now if it has none (a session from before migration 0062). */
async function endKeyOf(env: Env, sessionId: string): Promise<string | null> {
  const held = await env.DB.prepare('SELECT end_key FROM auth_sessions WHERE id = ?')
    .bind(sessionId)
    .first<{ end_key: string | null }>();
  if (held === null) return null;
  if (held.end_key !== null) return held.end_key;
  await env.DB.prepare('UPDATE auth_sessions SET end_key = ? WHERE id = ? AND end_key IS NULL')
    .bind(newSessionEndKey(), sessionId)
    .run();
  // Read back: of two answers giving it a key at once, the one written stands.
  const given = await env.DB.prepare('SELECT end_key FROM auth_sessions WHERE id = ?')
    .bind(sessionId)
    .first<{ end_key: string | null }>();
  return given?.end_key ?? null;
}

/**
 * Sign out THIS device: clear the cookie, leave every other session alone.
 *
 * It used to bump `token_version`, which revokes every JWT the account has ever been issued — so
 * signing out on a laptop silently signed the same person out on their phone and tablet too. The
 * button that calls this is labelled "Logout", next to nothing that suggests it reaches other
 * devices, and being ejected from a session you are actively using reads as the app breaking.
 *
 * The cookie is httpOnly, so clearing it ends the session for this browser. The JWT stays
 * technically valid until it expires, which is the standing trade-off for a stateless token —
 * and the case that trade-off is wrong for (a session you believe is stolen) is exactly what
 * /api/auth/logout-all is for.
 *
 * An account waiting for its confirm link reaches it: the Confirm your email screen signs out.
 */
/**
 * End one session by its end key, with no cookie. A sign-out the Worker did not hear (sent while it
 * was not answering) is written down on the device with this session's id and end key, and sent
 * here until it lands (frontend core/pendingSignOut.ts). The key is the capability: random, answered
 * only to its own session (its sign-in's answer and /api/auth/me) and never listed, unlike the id,
 * which GET /api/auth/sessions lists to every session of the account (migration 0062). It ends this
 * session and nothing else. It never sends Set-Cookie, as the browser may hold a newer session by
 * now, and it answers ok whether or not the row was still there.
 */
authRoutes.post('/api/auth/end-session', async (c) => {
  const rl = await enforce(c, `end-session:${clientIp(c)}`, END_SESSION_LIMIT, 3600);
  if (rl) return rl;
  const body = (await c.req.json().catch(() => null)) as { end_key?: unknown } | null;
  const key = body?.end_key;
  if (typeof key !== 'string' || !END_KEY.test(key)) {
    return c.json({ error: 'Send the end_key of the session to end.' }, 400);
  }
  await c.env.DB.prepare('DELETE FROM auth_sessions WHERE end_key = ?').bind(key).run();
  logAuthEvent(c, { event: 'logout', outcome: 'ok', reason: 'end_session' });
  return c.json({ ok: true });
});

authRoutes.post('/api/auth/logout', requireAuthEvenUnconfirmed, async (c) => {
  const sessionId = c.get('sessionId');
  // Deleting the row is what actually ends it — clearing the cookie only ends it for a browser
  // that cooperates. A token issued before the sessions table existed has no row to delete and
  // simply ages out; "sign out everywhere" is what revokes those.
  if (sessionId !== undefined) {
    await c.env.DB.prepare('DELETE FROM auth_sessions WHERE id = ? AND user_id = ?')
      .bind(sessionId, c.get('userId'))
      .run();
  }
  logAuthEvent(c, { event: 'logout', outcome: 'ok', userId: c.get('userId') });
  endSession(c, c.env);
  return c.json({ ok: true });
});

/**
 * Where this account is signed in. The current device is flagged rather than hidden — seeing
 * yourself in the list is how you know the list is the whole truth.
 *
 * Bounded by the token lifetime. A session row outlives the token that points at it — nothing
 * rewrites `exp`, and the sweep that removes the row runs on a cron — so listing the table
 * unfiltered showed devices that had been signed out by the clock weeks ago, mixed in with the
 * live ones and impossible to tell apart. `last_seen_at` cannot answer this: it says when the
 * session was last used, not when it expires, and a token issued seven days ago and used a minute
 * ago is dead either way.
 */
authRoutes.get('/api/auth/sessions', requireAuth, async (c) => {
  const rows = await db.all<{
    id: string;
    provider: string | null;
    user_agent: string | null;
    ip: string | null;
    created_at: string;
    last_seen_at: string;
  }>(
    c.env.DB,
    `SELECT id, provider, user_agent, ip, created_at, last_seen_at
     FROM auth_sessions
     WHERE user_id = ? AND created_at > datetime('now', ?)
     ORDER BY last_seen_at DESC`,
    c.get('userId'),
    `-${TOKEN_TTL_SECONDS} seconds`
  );
  const current = c.get('sessionId');
  return c.json({
    sessions: rows.map((row) => ({
      id: row.id,
      device: deviceLabel(row.user_agent),
      provider: row.provider,
      ip: row.ip,
      created_at: row.created_at,
      last_seen_at: row.last_seen_at,
      current: row.id === current,
    })),
  });
});

/** End one device. Scoped to the caller's own sessions — an id alone is not authority. */
authRoutes.delete('/api/auth/sessions/:id', requireAuth, async (c) => {
  const id = c.req.param('id');
  const res = await c.env.DB.prepare('DELETE FROM auth_sessions WHERE id = ? AND user_id = ?')
    .bind(id, c.get('userId'))
    .run();
  if ((res.meta.changes ?? 0) === 0) return c.json({ error: NOT_FOUND.session }, 404);
  logAuthEvent(c, {
    event: 'logout',
    outcome: 'ok',
    reason: id === c.get('sessionId') ? 'this_device' : 'other_device',
    userId: c.get('userId'),
  });
  // Ending the session you are asking from should also clear your own cookie.
  if (id === c.get('sessionId')) endSession(c, c.env);
  return c.json({ ok: true });
});

/** Sign out everywhere: bump token_version, which revokes every JWT issued for this account. */
authRoutes.post('/api/auth/logout-all', requireAuth, requireProof, async (c) => {
  const userId = c.get('userId');
  // Both: the rows end every device that has one, and the token_version bump is the only thing
  // that can reach a token issued before the sessions table existed.
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM auth_sessions WHERE user_id = ?').bind(userId),
    c.env.DB.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').bind(
      userId
    ),
  ]);
  logAuthEvent(c, { event: 'logout', outcome: 'ok', reason: 'all_devices', userId });
  endSession(c, c.env);
  return c.json({ ok: true });
});
