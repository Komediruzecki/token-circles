/**
 * Secretless household email invites, in-app pending inbox, revocation, decline,
 * rate limiting, sender-departure invalidation, and concurrency invariants.
 *
 * Every person, household and address here is invented.
 */
import { createExecutionContext, env, SELF, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import worker, { type Env } from '../src/index';
import { hashPassword } from '../src/auth';
import { sha256Hex } from '../src/email-verification';
import { sweepExpiredHouseholdInvites } from '../src/routes/households';
import { sessionCookie, unconfirmedSessionCookie } from './helpers/session';

const PASSWORD = 'correct horse battery staple';
const ALICE = { id: 9700, email: 'alice-inv@example.test', username: 'Alice', profile: 97001 };
const BOB = { id: 9701, email: 'bob-inv@example.test', username: 'Bob', profile: 97011 };
const CHARLIE = {
  id: 9702,
  email: 'charlie-inv@example.test',
  username: 'Charlie',
  profile: 97021,
};
const UNVERIFIED = {
  id: 9703,
  email: 'unverified-inv@example.test',
  username: 'Unverified',
  profile: 97031,
};

const APP = 'https://app.example.test';
const ABOUT = 'https://about.example.test';
const API = 'https://api.example.test';

const MAIL_ENV = {
  ...(env as unknown as Env),
  CORS_ORIGIN: APP,
  APP_ORIGINS: APP,
  API_PUBLIC_ORIGIN: API,
  ABOUT_ORIGIN: ABOUT,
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

async function clearDb() {
  for (const t of [
    'household_invites',
    'household_members',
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

async function callWithMail(
  cookie: string,
  method: string,
  path: string,
  body?: unknown
): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(`${API}${path}`, {
      method,
      headers: {
        Origin: APP,
        Cookie: cookie,
        'CF-Connecting-IP': '203.0.113.42',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    MAIL_ENV,
    ctx
  );
  await waitOnExecutionContext(ctx);
  return res;
}

function req(
  cookie: string,
  method: string,
  path: string,
  body?: unknown,
  extraHeaders?: Record<string, string>
) {
  return SELF.fetch(`https://api.example.com${path}`, {
    method,
    headers: {
      Cookie: cookie,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(extraHeaders ?? {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(async () => {
  await clearDb();
  sentMails = [];
  resendStatus = 200;
  const hash = await hashPassword(PASSWORD);
  for (const u of [ALICE, BOB, CHARLIE]) {
    await env.DB.prepare(
      "INSERT INTO users (id, email, username, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, ?, ?, ?, 'password', 1, 1, 'ultimate')"
    )
      .bind(u.id, u.email, u.username, hash)
      .run();
    await env.DB.prepare(
      "INSERT INTO profiles (id, user_id, name, visibility) VALUES (?, ?, ?, 'private')"
    )
      .bind(u.profile, u.id, `${u.username} Personal`)
      .run();
  }
  // Google user whose email_verified flag is 0 (tests defense-in-depth verified email check).
  await env.DB.prepare(
    "INSERT INTO users (id, email, username, auth_provider, provider_id, email_verified, token_version, plan) VALUES (?, ?, ?, 'google', 'g-unverified', 0, 1, 'free')"
  )
    .bind(UNVERIFIED.id, UNVERIFIED.email, UNVERIFIED.username)
    .run();
  await env.DB.prepare(
    "INSERT INTO profiles (id, user_id, name, visibility) VALUES (?, ?, ?, 'private')"
  )
    .bind(UNVERIFIED.profile, UNVERIFIED.id, 'Unverified Personal')
    .run();

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('api.resend.com')) {
      if (resendStatus >= 400) {
        return new Response('{"message":"upstream failure"}', { status: resendStatus });
      }
      sentMails.push(JSON.parse(String(init?.body ?? '{}')) as SentMail);
      return new Response('{"id":"re_hh_1"}', {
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

describe('secretless household email invites and in-app inbox', () => {
  it('emails a secretless notice with no inviter-typed text, keeps a fixed subject, and exposes no token', async () => {
    const aliceCookie = (await sessionCookie(ALICE.id, 'password', MAIL_ENV)).split(';')[0]!;
    // A household name written as a phishing line (probe P10) must not reach the invited address.
    const hRes = await callWithMail(aliceCookie, 'POST', '/api/households', {
      name: 'Urgent: verify at evil.example now <script>',
    });
    expect(hRes.status).toBe(201);
    const { id: householdId } = (await hRes.json()) as { id: number };

    const invRes = await callWithMail(
      aliceCookie,
      'POST',
      `/api/households/${householdId}/invites`,
      {
        email: BOB.email,
        role: 'admin',
      }
    );
    expect(invRes.status).toBe(201);
    const payload = (await invRes.json()) as Record<string, unknown>;
    expect(payload.email_sent).toBe(true);
    expect(payload.role).toBe('admin');
    expect(payload.invited_email).toBe(BOB.email);
    expect('token' in payload).toBe(false);

    expect(sentMails).toHaveLength(1);
    const mail = sentMails[0]!;
    expect(mail.to).toBe(BOB.email);
    // Fixed subject prevents arbitrary user text in the Subject header.
    expect(mail.subject).toBe("You're invited to a Token Circles household");
    // H-S2: neither the household name nor the username the inviter typed is in the mail; the
    // inviter's confirmed address is.
    for (const body of [mail.html, mail.text]) {
      expect(body).not.toContain('evil.example');
      expect(body).not.toContain('script');
      expect(body).not.toContain(ALICE.username);
      expect(body).toContain(ALICE.email);
    }
    expect(mail.html).toContain(`${APP}/#settings?tab=household`);
    expect(mail.text).toContain(`${APP}/#settings?tab=household`);
    expect(mail.html).not.toContain('token=');
    expect(mail.text).not.toContain('token=');
  });

  it('does not leak whether an invited email already has an account and supports post-signup acceptance', async () => {
    const aliceCookie = (await sessionCookie(ALICE.id, 'password', MAIL_ENV)).split(';')[0]!;
    const { id: householdId } = (await (
      await callWithMail(aliceCookie, 'POST', '/api/households', { name: 'Linden 4' })
    ).json()) as { id: number };

    const existingRes = await callWithMail(
      aliceCookie,
      'POST',
      `/api/households/${householdId}/invites`,
      { email: BOB.email, role: 'member' }
    );
    const futureEmail = 'brandnew-partner@example.test';
    const brandNewRes = await callWithMail(
      aliceCookie,
      'POST',
      `/api/households/${householdId}/invites`,
      { email: futureEmail, role: 'member' }
    );

    expect(existingRes.status).toBe(201);
    expect(brandNewRes.status).toBe(201);
    const existingBody = (await existingRes.json()) as Record<string, unknown>;
    const brandNewBody = (await brandNewRes.json()) as Record<string, unknown>;
    expect(Object.keys(existingBody).sort()).toEqual(Object.keys(brandNewBody).sort());
    expect(sentMails).toHaveLength(2);

    // Brand-new user later signs up and verifies their email -> pending invite is waiting in-app.
    const hash = await hashPassword(PASSWORD);
    const newUserId = 9710;
    await env.DB.prepare(
      "INSERT INTO users (id, email, username, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, ?, 'Dana', ?, 'password', 1, 1, 'free')"
    )
      .bind(newUserId, futureEmail, hash)
      .run();
    await env.DB.prepare(
      "INSERT INTO profiles (id, user_id, name, visibility) VALUES (97101, ?, 'Dana Personal', 'private')"
    )
      .bind(newUserId)
      .run();

    const danaCookie = await signIn(futureEmail);
    const incoming = (await (
      await req(danaCookie, 'GET', '/api/households/invites/incoming')
    ).json()) as Array<{ id: number; household_name: string; invited_by_label: string }>;
    expect(incoming).toHaveLength(1);
    expect(incoming[0]).toMatchObject({
      id: brandNewBody.id,
      household_name: 'Linden 4',
      invited_by_label: 'Alice',
    });

    const acc = await req(danaCookie, 'POST', `/api/households/invites/${incoming[0]!.id}/accept`);
    expect(acc.status).toBe(200);
    expect(await (await req(danaCookie, 'GET', '/api/households/invites/incoming')).json()).toEqual(
      []
    );
  });

  it('refuses unverified accounts from viewing, accepting, or declining invites', async () => {
    const aliceCookie = await signIn(ALICE.email);
    const unverifiedCookie = (
      await unconfirmedSessionCookie(UNVERIFIED.id, 'google', env as unknown as Env)
    ).split(';')[0]!;

    const { id: householdId } = (await (
      await req(aliceCookie, 'POST', '/api/households', { name: 'Verified Gate' })
    ).json()) as { id: number };
    const { id: inviteId } = (await (
      await req(aliceCookie, 'POST', `/api/households/${householdId}/invites`, {
        email: UNVERIFIED.email,
      })
    ).json()) as { id: number };

    const incoming = await req(unverifiedCookie, 'GET', '/api/households/invites/incoming');
    expect(incoming.status).toBe(200);
    expect(await incoming.json()).toEqual([]);

    expect(
      (await req(unverifiedCookie, 'POST', `/api/households/invites/${inviteId}/accept`)).status
    ).toBe(403);
    expect(
      (await req(unverifiedCookie, 'POST', `/api/households/invites/${inviteId}/decline`)).status
    ).toBe(403);

    // Unverified account is also rejected (403) on the legacy token accept endpoint.
    const rawToken = 'u'.repeat(48);
    const tokenHash = await sha256Hex(rawToken);
    await env.DB.prepare(
      "INSERT INTO household_invites (household_id, invited_email, role, token_hash, invited_by, expires_at) VALUES (?, ?, 'member', ?, ?, datetime('now', '+2 days'))"
    )
      .bind(householdId, UNVERIFIED.email, tokenHash, ALICE.id)
      .run();
    expect(
      (await req(unverifiedCookie, 'POST', '/api/households/invites/accept', { token: rawToken }))
        .status
    ).toBe(403);
  });

  it('supports invitee decline, owner revoke, and hides invite ids from non-targets (404)', async () => {
    const aliceCookie = await signIn(ALICE.email);
    const bobCookie = await signIn(BOB.email);
    const charlieCookie = await signIn(CHARLIE.email);

    const { id: householdId } = (await (
      await req(aliceCookie, 'POST', '/api/households', { name: 'Cedar 2' })
    ).json()) as { id: number };

    // Invite Bob -> Charlie gets 404 on both accept and decline (no id enumeration).
    const { id: bobInviteId } = (await (
      await req(aliceCookie, 'POST', `/api/households/${householdId}/invites`, {
        email: BOB.email,
      })
    ).json()) as { id: number };

    expect(
      (await req(charlieCookie, 'POST', `/api/households/invites/${bobInviteId}/accept`)).status
    ).toBe(404);
    expect(
      (await req(charlieCookie, 'POST', `/api/households/invites/${bobInviteId}/decline`)).status
    ).toBe(404);

    // Bob declines -> invite is deleted and cannot be accepted later.
    expect(
      (await req(bobCookie, 'POST', `/api/households/invites/${bobInviteId}/decline`)).status
    ).toBe(200);
    expect(
      (await req(bobCookie, 'POST', `/api/households/invites/${bobInviteId}/accept`)).status
    ).toBe(404);

    // Invite Charlie -> non-member (Bob) cannot revoke (404), Alice revokes cleanly -> Charlie gets 404.
    const { id: charlieInviteId } = (await (
      await req(aliceCookie, 'POST', `/api/households/${householdId}/invites`, {
        email: CHARLIE.email,
      })
    ).json()) as { id: number };

    expect(
      (await req(bobCookie, 'DELETE', `/api/households/${householdId}/invites/${charlieInviteId}`))
        .status
    ).toBe(404);

    expect(
      (
        await req(
          aliceCookie,
          'DELETE',
          `/api/households/${householdId}/invites/${charlieInviteId}`
        )
      ).status
    ).toBe(200);

    expect(
      (await req(charlieCookie, 'POST', `/api/households/invites/${charlieInviteId}/accept`)).status
    ).toBe(404);
    expect(
      await (await req(charlieCookie, 'GET', '/api/households/invites/incoming')).json()
    ).toEqual([]);
  });

  it('cancels pending invites when the sender leaves or is removed (HH-108)', async () => {
    const aliceCookie = await signIn(ALICE.email);
    const bobCookie = await signIn(BOB.email);
    const charlieCookie = await signIn(CHARLIE.email);

    const { id: householdId } = (await (
      await req(aliceCookie, 'POST', '/api/households', { name: 'Pine 8' })
    ).json()) as { id: number };

    // Bob joins as admin.
    const { id: bobInvId } = (await (
      await req(aliceCookie, 'POST', `/api/households/${householdId}/invites`, {
        email: BOB.email,
        role: 'admin',
      })
    ).json()) as { id: number };
    expect(
      (await req(bobCookie, 'POST', `/api/households/invites/${bobInvId}/accept`)).status
    ).toBe(200);

    // Bob (admin) invites Charlie.
    const { id: charlieInvId } = (await (
      await req(bobCookie, 'POST', `/api/households/${householdId}/invites`, {
        email: CHARLIE.email,
        role: 'member',
      })
    ).json()) as { id: number };
    expect(
      (await (
        await req(charlieCookie, 'GET', '/api/households/invites/incoming')
      ).json()) as unknown[]
    ).toHaveLength(1);

    // Alice removes Bob -> Bob's pending invite to Charlie is automatically voided.
    expect(
      (await req(aliceCookie, 'DELETE', `/api/households/${householdId}/members/${BOB.id}`)).status
    ).toBe(200);

    expect(
      await (await req(charlieCookie, 'GET', '/api/households/invites/incoming')).json()
    ).toEqual([]);
    expect(
      (await req(charlieCookie, 'POST', `/api/households/invites/${charlieInvId}/accept`)).status
    ).toBe(404);
  });

  it('replaces duplicate pending invites to the same email instead of stacking duplicates', async () => {
    const aliceCookie = await signIn(ALICE.email);
    const bobCookie = await signIn(BOB.email);

    const { id: householdId } = (await (
      await req(aliceCookie, 'POST', '/api/households', { name: 'Birch 5' })
    ).json()) as { id: number };

    const first = (await (
      await req(aliceCookie, 'POST', `/api/households/${householdId}/invites`, {
        email: BOB.email,
        role: 'member',
      })
    ).json()) as { id: number };

    const second = (await (
      await req(aliceCookie, 'POST', `/api/households/${householdId}/invites`, {
        email: BOB.email,
        role: 'admin',
      })
    ).json()) as { id: number };

    expect(second.id).not.toBe(first.id);
    // Older invite is gone; only the refreshed admin invite remains.
    expect(
      (await req(bobCookie, 'POST', `/api/households/invites/${first.id}/accept`)).status
    ).toBe(404);

    const incoming = (await (
      await req(bobCookie, 'GET', '/api/households/invites/incoming')
    ).json()) as Array<{ id: number; role: string }>;
    expect(incoming).toHaveLength(1);
    expect(incoming[0]).toMatchObject({ id: second.id, role: 'admin' });
  });

  it('enforces sender-before-target rate limits, canonicalizes +tag/trailing-dot, and blocks victim bucket poisoning', async () => {
    const aliceCookie = await signIn(ALICE.email);
    const bobCookie = await signIn(BOB.email);
    const { id: aliceHouseId } = (await (
      await req(aliceCookie, 'POST', '/api/households', { name: 'Rate Test Alice' })
    ).json()) as { id: number };
    const { id: bobHouseId } = (await (
      await req(bobCookie, 'POST', '/api/households', { name: 'Rate Test Bob' })
    ).json()) as { id: number };

    // +tag and trailing-dot variations share one per-target bucket (3/hour).
    const variants = [
      'target-cap+1@example.test',
      'target-cap+2@example.test',
      'TARGET-CAP+3@example.test.',
    ];
    for (const email of variants) {
      const r = await req(
        aliceCookie,
        'POST',
        `/api/households/${aliceHouseId}/invites`,
        { email },
        { 'CF-Connecting-IP': '198.51.100.10' }
      );
      expect(r.status).toBe(201);
    }
    const fourthVariant = await req(
      aliceCookie,
      'POST',
      `/api/households/${aliceHouseId}/invites`,
      { email: 'target-cap@example.test' },
      { 'CF-Connecting-IP': '198.51.100.10' }
    );
    expect(fourthVariant.status).toBe(429);
    expect(fourthVariant.headers.get('Retry-After')).toBeTruthy();

    // Remaining 6 calls consume Alice's 10/hour sender budget (4 already used above).
    for (let i = 0; i < 6; i++) {
      const r = await req(
        aliceCookie,
        'POST',
        `/api/households/${aliceHouseId}/invites`,
        { email: `friend${i}@example.test` },
        { 'CF-Connecting-IP': '198.51.100.10' }
      );
      expect(r.status).toBe(201);
    }

    // Alice is now exhausted: firing 5 blocked invites at an innocent victim MUST fail at Alice's
    // sender cap BEFORE incrementing the victim's target bucket (no cross-user DoS).
    const victimEmail = 'innocent-victim@example.test';
    for (let i = 0; i < 5; i++) {
      const blocked = await req(
        aliceCookie,
        'POST',
        `/api/households/${aliceHouseId}/invites`,
        { email: victimEmail },
        { 'CF-Connecting-IP': '198.51.100.10' }
      );
      expect(blocked.status).toBe(429);
    }

    // Legitimate owner Bob (separate IP) can still invite the victim immediately.
    const bobInviteVictim = await req(
      bobCookie,
      'POST',
      `/api/households/${bobHouseId}/invites`,
      { email: victimEmail },
      { 'CF-Connecting-IP': '198.51.100.11' }
    );
    expect(bobInviteVictim.status).toBe(201);
  });

  it('enforces role boundaries, cross-household revoke isolation, inviter demotion, existing-member 409, email hygiene, and expired sweep', async () => {
    const aliceCookie = await signIn(ALICE.email);
    const bobCookie = await signIn(BOB.email);
    const charlieCookie = await signIn(CHARLIE.email);

    const { id: aliceHouseId } = (await (
      await req(aliceCookie, 'POST', '/api/households', { name: 'Alpha Flat' })
    ).json()) as { id: number };
    const { id: bobHouseId } = (await (
      await req(bobCookie, 'POST', '/api/households', { name: 'Beta Flat' })
    ).json()) as { id: number };

    // Reject angle brackets, control chars, and BiDi format chars in invite emails.
    for (const bad of [
      'bad<tag>@example.test',
      'bad\u0007bell@example.test',
      'bad\u202ebidi@example.test',
    ]) {
      expect(
        (await req(aliceCookie, 'POST', `/api/households/${aliceHouseId}/invites`, { email: bad }))
          .status
      ).toBe(400);
    }

    // Bob joins Alpha Flat as regular 'member'.
    const { id: bobInvId } = (await (
      await req(aliceCookie, 'POST', `/api/households/${aliceHouseId}/invites`, {
        email: BOB.email,
        role: 'member',
      })
    ).json()) as { id: number };
    expect(
      (await req(bobCookie, 'POST', `/api/households/invites/${bobInvId}/accept`)).status
    ).toBe(200);

    // Inviting an existing member returns 409.
    expect(
      (
        await req(aliceCookie, 'POST', `/api/households/${aliceHouseId}/invites`, {
          email: BOB.email,
        })
      ).status
    ).toBe(409);

    // Revoking or declining an already-accepted invite returns 404 and leaves the accepted row intact.
    expect(
      (await req(aliceCookie, 'DELETE', `/api/households/${aliceHouseId}/invites/${bobInvId}`))
        .status
    ).toBe(404);
    expect(
      (await req(bobCookie, 'POST', `/api/households/invites/${bobInvId}/decline`)).status
    ).toBe(404);
    const acceptedRow = await env.DB.prepare(
      'SELECT accepted_at FROM household_invites WHERE id = ?'
    )
      .bind(bobInvId)
      .first<{ accepted_at: string | null }>();
    expect(acceptedRow?.accepted_at).toBeTruthy();

    // Alice invites Charlie to Alpha Flat.
    const { id: charlieInvId } = (await (
      await req(aliceCookie, 'POST', `/api/households/${aliceHouseId}/invites`, {
        email: CHARLIE.email,
      })
    ).json()) as { id: number };

    // Regular member Bob gets 403 on POST /invites and DELETE /invites/:inviteId, and sees pending_invites: [].
    expect(
      (
        await req(bobCookie, 'POST', `/api/households/${aliceHouseId}/invites`, {
          email: 'nope@example.test',
        })
      ).status
    ).toBe(403);
    expect(
      (await req(bobCookie, 'DELETE', `/api/households/${aliceHouseId}/invites/${charlieInvId}`))
        .status
    ).toBe(403);
    const bobHouses = (await (await req(bobCookie, 'GET', '/api/households')).json()) as Array<{
      id: number;
      pending_invites: unknown[];
    }>;
    const alphaAsBob = bobHouses.find((h) => h.id === aliceHouseId);
    expect(alphaAsBob?.pending_invites).toEqual([]);

    // Cross-household revoke IDOR: Bob (owner of Beta Flat) cannot delete Alpha Flat's invite via Beta's URL.
    expect(
      (await req(bobCookie, 'DELETE', `/api/households/${bobHouseId}/invites/${charlieInvId}`))
        .status
    ).toBe(404);
    expect(
      (await (
        await req(charlieCookie, 'GET', '/api/households/invites/incoming')
      ).json()) as unknown[]
    ).toHaveLength(1);

    // Inviter demoted from admin to member: their pending invite disappears from incoming & households and returns 410.
    await env.DB.prepare(
      "UPDATE household_members SET role = 'admin' WHERE household_id = ? AND user_id = ?"
    )
      .bind(aliceHouseId, BOB.id)
      .run();
    const { id: demotedInvId } = (await (
      await req(bobCookie, 'POST', `/api/households/${aliceHouseId}/invites`, {
        email: CHARLIE.email,
      })
    ).json()) as { id: number };
    await env.DB.prepare(
      "UPDATE household_members SET role = 'member' WHERE household_id = ? AND user_id = ?"
    )
      .bind(aliceHouseId, BOB.id)
      .run();
    expect(
      await (await req(charlieCookie, 'GET', '/api/households/invites/incoming')).json()
    ).toEqual([]);
    const aliceHouses = (await (await req(aliceCookie, 'GET', '/api/households')).json()) as Array<{
      id: number;
      pending_invites: Array<{ id: number }>;
    }>;
    expect(aliceHouses.find((h) => h.id === aliceHouseId)?.pending_invites).toEqual([]);
    expect(
      (await req(charlieCookie, 'POST', `/api/households/invites/${demotedInvId}/accept`)).status
    ).toBe(410);

    // Cron sweep deletes expired unaccepted invites while preserving active & accepted invites.
    const activeTokenHash = await sha256Hex('x'.repeat(48));
    const expiredTokenHash = await sha256Hex('y'.repeat(48));
    await env.DB.prepare(
      "INSERT INTO household_invites (household_id, invited_email, role, token_hash, invited_by, expires_at) VALUES (?, 'active@example.test', 'member', ?, ?, datetime('now', '+2 days'))"
    )
      .bind(aliceHouseId, activeTokenHash, ALICE.id)
      .run();
    await env.DB.prepare(
      "INSERT INTO household_invites (household_id, invited_email, role, token_hash, invited_by, expires_at) VALUES (?, 'expired@example.test', 'member', ?, ?, datetime('now', '-2 hours'))"
    )
      .bind(aliceHouseId, expiredTokenHash, ALICE.id)
      .run();

    await sweepExpiredHouseholdInvites(env as unknown as Env);
    const remainingEmails = await env.DB.prepare(
      'SELECT invited_email FROM household_invites ORDER BY invited_email'
    ).all<{ invited_email: string }>();
    expect(remainingEmails.results.map((r) => r.invited_email)).toEqual([
      'active@example.test',
      BOB.email,
    ]);
  });

  it('handles concurrent double-accept atomically and stays resilient when Resend fails', async () => {
    const aliceCookie = (await sessionCookie(ALICE.id, 'password', MAIL_ENV)).split(';')[0]!;
    const bobCookie = await signIn(BOB.email);

    const { id: householdId } = (await (
      await callWithMail(aliceCookie, 'POST', '/api/households', { name: 'Race Flat' })
    ).json()) as { id: number };

    // Simulate Resend outage -> invite still persists in-app with email_sent: false.
    resendStatus = 500;
    const invRes = await callWithMail(
      aliceCookie,
      'POST',
      `/api/households/${householdId}/invites`,
      {
        email: BOB.email,
      }
    );
    expect(invRes.status).toBe(201);
    const inv = (await invRes.json()) as { id: number; email_sent: boolean };
    expect(inv.email_sent).toBe(false);

    // Concurrent accepts: exactly one succeeds (200) and the other gets 409.
    const [r1, r2] = await Promise.all([
      req(bobCookie, 'POST', `/api/households/invites/${inv.id}/accept`),
      req(bobCookie, 'POST', `/api/households/invites/${inv.id}/accept`),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);

    // Strict integer param parsing rejects trailing garbage.
    expect(
      (await req(bobCookie, 'POST', `/api/households/invites/${inv.id}abc/accept`)).status
    ).toBe(400);
  });

  it('keeps legacy token accept working with verified email and single-use guarantees', async () => {
    const aliceCookie = await signIn(ALICE.email);
    const bobCookie = await signIn(BOB.email);
    const charlieCookie = await signIn(CHARLIE.email);

    const { id: householdId } = (await (
      await req(aliceCookie, 'POST', '/api/households', { name: 'Legacy Flat' })
    ).json()) as { id: number };

    const rawToken = 'a'.repeat(48);
    const tokenHash = await sha256Hex(rawToken);
    await env.DB.prepare(
      "INSERT INTO household_invites (household_id, invited_email, role, token_hash, invited_by, expires_at) VALUES (?, ?, 'member', ?, ?, datetime('now', '+2 days'))"
    )
      .bind(householdId, BOB.email, tokenHash, ALICE.id)
      .run();

    // Wrong account still gets 403.
    expect(
      (await req(charlieCookie, 'POST', '/api/households/invites/accept', { token: rawToken }))
        .status
    ).toBe(403);

    // Target account succeeds once and replay returns 409.
    expect(
      (await req(bobCookie, 'POST', '/api/households/invites/accept', { token: rawToken })).status
    ).toBe(200);
    expect(
      (await req(bobCookie, 'POST', '/api/households/invites/accept', { token: rawToken })).status
    ).toBe(409);
  });

  it('prevents a user from creating duplicate household names (case-insensitive) while allowing other users the same name', async () => {
    const aliceCookie = await signIn(ALICE.email);
    const bobCookie = await signIn(BOB.email);

    const first = await req(aliceCookie, 'POST', '/api/households', { name: 'Home' });
    expect(first.status).toBe(201);
    const { id: aliceHomeId } = (await first.json()) as { id: number };

    // Same user cannot create "home" or "  HOME  ".
    for (const dup of ['home', '  HOME  ', 'Home']) {
      const res = await req(aliceCookie, 'POST', '/api/households', { name: dup });
      expect(res.status).toBe(409);
      const body = (await res.json()) as { error: string };
      expect(body.error).toContain('already belong to a household');
    }

    // Another unrelated user CAN still create their own "Home".
    const bobOwn = await req(bobCookie, 'POST', '/api/households', { name: 'Home' });
    expect(bobOwn.status).toBe(201);

    // If Charlie joins Alice's "Home", Charlie also cannot create another "home".
    const charlieCookie = await signIn(CHARLIE.email);
    const inv = (await (
      await req(aliceCookie, 'POST', `/api/households/${aliceHomeId}/invites`, {
        email: CHARLIE.email,
      })
    ).json()) as { id: number };
    expect(
      (await req(charlieCookie, 'POST', `/api/households/invites/${inv.id}/accept`)).status
    ).toBe(200);
    expect((await req(charlieCookie, 'POST', '/api/households', { name: 'home' })).status).toBe(
      409
    );

    // Unicode diacritics case-folding matches client behavior (SQLite LOWER only folds ASCII).
    expect((await req(aliceCookie, 'POST', '/api/households', { name: 'Kuća' })).status).toBe(201);
    expect((await req(aliceCookie, 'POST', '/api/households', { name: 'KUĆA' })).status).toBe(409);

    // Concurrent duplicate creates resolve to one 201 and one 409.
    const [r1, r2] = await Promise.all([
      req(bobCookie, 'POST', '/api/households', { name: 'Studio' }),
      req(bobCookie, 'POST', '/api/households', { name: 'studio' }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
  });
});
