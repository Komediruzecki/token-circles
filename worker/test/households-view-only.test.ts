/**
 * The four ways a profile's owner shares it with the household, and what each gives a member.
 *
 *   Private        only the owner
 *   Totals only    `household_summary`: totals and charts
 *   View only      `household_view`: every record, no change
 *   View and edit  `household_shared`: every record, and changes to them
 *
 * maff, 13 Dec 2026: "view (read only), then read and write, then totals only as a special share".
 * The access matrix is checked where the Worker decides it (canAccessProfile) and through the routes
 * the app calls. A write the member may not make is refused with words that say why
 * (shared/householdAccess.ts). The actions that empty a whole profile stay with its owner.
 *
 * Every name, address and amount here is invented.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  PROFILE_GONE_REFUSAL,
  SUMMARY_ONLY_REFUSAL,
  TOTALS_ONLY_WRITE_REFUSAL,
  VIEW_ONLY_REFUSAL,
} from '../../shared/householdAccess';
import { hashPassword } from '../src/auth';
import { canAccessProfile, type ProfileAccessMode } from '../src/profile';

const PASSWORD = 'correct horse battery staple';
const OWNER = { id: 9950, email: 'owner-view@example.com', profile: 99501 };
const MEMBER = { id: 9951, email: 'member-view@example.com', profile: 99511 };
const OUTSIDER = { id: 9952, email: 'outsider-view@example.com', profile: 99521 };
const OWNER_ACCOUNT = 99581;
const MEMBER_ACCOUNT = 99582;
const KETTLE = 99591;
const NOT_YOURS = PROFILE_GONE_REFUSAL;

type Level = 'private' | 'household_summary' | 'household_view' | 'household_shared';
const LEVELS: readonly Level[] = [
  'private',
  'household_summary',
  'household_view',
  'household_shared',
];
const MODES: readonly ProfileAccessMode[] = ['summary', 'read', 'write'];

/** What a household member may do on the owner's profile at each level. */
const MEMBER_MAY: Record<Level, Record<ProfileAccessMode, boolean>> = {
  private: { summary: false, read: false, write: false },
  household_summary: { summary: true, read: false, write: false },
  household_view: { summary: true, read: true, write: false },
  household_shared: { summary: true, read: true, write: true },
};

async function signIn(email: string): Promise<string> {
  const res = await SELF.fetch('https://api.example.com/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  expect(res.status).toBe(200);
  return res.headers.get('Set-Cookie')!.split(';')[0]!;
}

function req(
  cookie: string,
  method: string,
  path: string,
  opts?: { body?: unknown; profileId?: number }
) {
  const headers: Record<string, string> = { Cookie: cookie };
  if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts?.profileId !== undefined) headers['X-Profile-Id'] = String(opts.profileId);
  return SELF.fetch(`https://api.example.com${path}`, {
    method,
    headers,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

const errorOf = async (res: Response) => ((await res.json()) as { error?: string }).error;

interface Household {
  ownerCookie: string;
  memberCookie: string;
  outsiderCookie: string;
  householdId: number;
}

/** The owner's household with the member in it; the outsider stays out of it. */
async function household(): Promise<Household> {
  const ownerCookie = await signIn(OWNER.email);
  const memberCookie = await signIn(MEMBER.email);
  const outsiderCookie = await signIn(OUTSIDER.email);
  const created = await req(ownerCookie, 'POST', '/api/households', {
    body: { name: 'Birch Sample House' },
  });
  expect(created.status).toBe(201);
  const householdId = ((await created.json()) as { id: number }).id;
  const invite = await req(ownerCookie, 'POST', `/api/households/${householdId}/invites`, {
    body: { email: MEMBER.email, role: 'member' },
  });
  expect(invite.status).toBe(201);
  const inviteId = ((await invite.json()) as { id: number }).id;
  expect(
    (await req(memberCookie, 'POST', `/api/households/invites/${inviteId}/accept`)).status
  ).toBe(200);
  return { ownerCookie, memberCookie, outsiderCookie, householdId };
}

/** The owner picks `level` for their profile, as the picker in Settings does. */
async function share(h: Household, level: Level, profileId = OWNER.profile, cookie?: string) {
  const res = await req(cookie ?? h.ownerCookie, 'PUT', `/api/profiles/${profileId}/visibility`, {
    body: { visibility: level, household_id: level === 'private' ? null : h.householdId },
  });
  expect(res.status, await res.clone().text()).toBe(200);
  expect(((await res.json()) as { visibility: string }).visibility).toBe(level);
}

beforeEach(async () => {
  for (const t of [
    'household_invites',
    'household_members',
    'transaction_tags',
    'transactions',
    'budgets',
    'categories',
    'accounts',
    'settings',
    'auth_sessions',
    'auth_logs',
    'rate_limits',
    'user_state',
    'profiles',
    'households',
    'users',
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
  const hash = await hashPassword(PASSWORD);
  for (const u of [OWNER, MEMBER, OUTSIDER]) {
    await env.DB.prepare(
      "INSERT INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, ?, ?, 'password', 1, 1, 'ultimate')"
    )
      .bind(u.id, u.email, hash)
      .run();
    await env.DB.prepare(
      "INSERT INTO profiles (id, user_id, name, visibility) VALUES (?, ?, ?, 'private')"
    )
      .bind(u.profile, u.id, `Own ${u.id}`)
      .run();
  }
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, balance, currency) VALUES (?, ?, 'Sample Current', 'checking', 1000, 'EUR')"
    ).bind(OWNER_ACCOUNT, OWNER.profile),
    env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, balance, currency) VALUES (?, ?, 'Sample Purse', 'checking', 500, 'EUR')"
    ).bind(MEMBER_ACCOUNT, MEMBER.profile),
    env.DB.prepare(
      "INSERT INTO transactions (id, profile_id, description, amount, amount_local, date, type) VALUES (?, ?, 'Sample Kettle', 123, 123, '2026-11-02', 'expense')"
    ).bind(KETTLE, OWNER.profile),
  ]);
});

/** How many retirement plans the owner's profile has on record. */
async function savedPlans(): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM settings WHERE key = 'retirement_settings' AND profile_id = ?"
  )
    .bind(OWNER.profile)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

describe('the access each level gives', () => {
  it.each(LEVELS)(
    '%s: the owner keeps everything, a member gets the level, an outsider nothing',
    async (level) => {
      const h = await household();
      await share(h, level);
      for (const mode of MODES) {
        expect(await canAccessProfile(env.DB, OWNER.id, OWNER.profile, mode), `owner ${mode}`).toBe(
          true
        );
        expect(
          await canAccessProfile(env.DB, MEMBER.id, OWNER.profile, mode),
          `member ${mode}`
        ).toBe(MEMBER_MAY[level][mode]);
        expect(
          await canAccessProfile(env.DB, OUTSIDER.id, OWNER.profile, mode),
          `outsider ${mode}`
        ).toBe(false);
      }
    }
  );
});

describe('a profile shared as View only', () => {
  it('shows the member every record, through the routes the app reads', async () => {
    const h = await household();
    await share(h, 'household_view');

    const list = await req(h.memberCookie, 'GET', '/api/transactions', {
      profileId: OWNER.profile,
    });
    expect(list.status).toBe(200);
    expect(JSON.stringify(await list.json())).toContain('Sample Kettle');

    const profiles = (await (await req(h.memberCookie, 'GET', '/api/profiles')).json()) as {
      id: number;
      visibility: string;
      is_owner: number;
    }[];
    expect(profiles.find((p) => p.id === OWNER.profile)).toMatchObject({
      visibility: 'household_view',
      is_owner: 0,
    });

    const households = (await (await req(h.memberCookie, 'GET', '/api/households')).json()) as {
      profiles: { id: number; visibility: string; is_owner: boolean }[];
    }[];
    expect(households[0]!.profiles).toContainEqual(
      expect.objectContaining({ id: OWNER.profile, visibility: 'household_view', is_owner: false })
    );
  });

  it('refuses every write by the member, with words that say why and what to ask for', async () => {
    const h = await household();
    await share(h, 'household_view');
    const asMember = (method: string, path: string, body?: unknown) =>
      req(h.memberCookie, method, path, { body, profileId: OWNER.profile });

    const writes = [
      await asMember('POST', '/api/transactions', {
        description: 'Sample Teapot',
        amount: 30,
        date: '2026-11-03',
        type: 'expense',
      }),
      await asMember('PUT', `/api/transactions/${KETTLE}`, {
        description: 'Sample Kettle, renamed',
        amount: 123,
        date: '2026-11-02',
        type: 'expense',
      }),
      await asMember('DELETE', `/api/transactions/${KETTLE}`),
      await asMember('POST', '/api/categories', { name: 'Sample Hobby', type: 'expense' }),
      await asMember('POST', '/api/tags', { name: 'Sample Tag', color: '#3b82f6' }),
      await asMember('PATCH', '/api/retirement/settings', { monthlyIncome: 1370 }),
    ];
    for (const res of writes) {
      expect(res.status).toBe(403);
      expect(await errorOf(res)).toBe(VIEW_ONLY_REFUSAL);
    }
    const kettle = await env.DB.prepare('SELECT description FROM transactions WHERE id = ?')
      .bind(KETTLE)
      .first<{ description: string }>();
    expect(kettle?.description).toBe('Sample Kettle');
    const added = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM transactions WHERE description = 'Sample Teapot'"
    ).first<{ n: number }>();
    expect(added?.n).toBe(0);
    expect(await savedPlans()).toBe(0);
  });

  it('answers the member the budget alerts as the owner gets them', async () => {
    const h = await household();
    await share(h, 'household_view');
    const ym = `${new Date().getUTCFullYear()}-${String(new Date().getUTCMonth() + 1).padStart(2, '0')}`;
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO categories (id, profile_id, name, type, color) VALUES (99571, ?, 'Sample Groceries', 'expense', '#ef4444')"
      ).bind(OWNER.profile),
      env.DB.prepare(
        "INSERT INTO budgets (category_id, amount, period, start_date, profile_id) VALUES (99571, 200, 'monthly', ?, ?)"
      ).bind(`${ym}-01`, OWNER.profile),
      env.DB.prepare(
        "INSERT INTO transactions (profile_id, description, amount, amount_local, date, type, category_id) VALUES (?, 'Sample market', 190, 190, ?, 'expense', 99571)"
      ).bind(OWNER.profile, `${ym}-02`),
    ]);
    const asOwner = await req(h.ownerCookie, 'GET', '/api/budgets/alerts?threshold=80', {
      profileId: OWNER.profile,
    });
    const asMember = await req(h.memberCookie, 'GET', '/api/budgets/alerts?threshold=80', {
      profileId: OWNER.profile,
    });
    expect(asMember.status).toBe(200);
    const memberBody = (await asMember.json()) as { alerts: unknown[]; totals?: unknown };
    expect(memberBody.alerts).toHaveLength(1);
    expect(memberBody.totals).toBeUndefined();
    expect(memberBody).toEqual(await asOwner.json());
  });
});

describe('the write refusals at the other levels', () => {
  it('tells a Totals only member why, and still refuses their reads of single records', async () => {
    const h = await household();
    await share(h, 'household_summary');
    const write = await req(h.memberCookie, 'POST', '/api/transactions', {
      body: { description: 'Sample Teapot', amount: 30, date: '2026-11-03', type: 'expense' },
      profileId: OWNER.profile,
    });
    expect(write.status).toBe(403);
    expect(await errorOf(write)).toBe(TOTALS_ONLY_WRITE_REFUSAL);
    const plan = await req(h.memberCookie, 'PATCH', '/api/retirement/settings', {
      body: { monthlyIncome: 1370 },
      profileId: OWNER.profile,
    });
    expect(plan.status).toBe(403);
    expect(await errorOf(plan)).toBe(TOTALS_ONLY_WRITE_REFUSAL);
    expect(await savedPlans()).toBe(0);
    const read = await req(h.memberCookie, 'GET', '/api/transactions', {
      profileId: OWNER.profile,
    });
    expect(read.status).toBe(403);
    expect(await errorOf(read)).toBe(SUMMARY_ONLY_REFUSAL);
  });

  it('lets a View and edit member write one record, and leaves emptying the profile to its owner', async () => {
    const h = await household();
    await share(h, 'household_shared');
    const added = await req(h.memberCookie, 'POST', '/api/transactions', {
      body: { description: 'Sample Teapot', amount: 30, date: '2026-11-03', type: 'expense' },
      profileId: OWNER.profile,
    });
    expect(added.status).toBe(200);
    const emptied = await req(h.memberCookie, 'DELETE', '/api/transactions', {
      profileId: OWNER.profile,
    });
    expect(emptied.status).toBe(403);
    const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM transactions WHERE profile_id = ?')
      .bind(OWNER.profile)
      .first<{ n: number }>();
    expect(left?.n).toBe(2);
  });

  it('gives a private profile and an outsider one answer, saying nothing of the profile', async () => {
    const h = await household();
    await share(h, 'private');
    for (const cookie of [h.memberCookie, h.outsiderCookie]) {
      const write = await req(cookie, 'POST', '/api/transactions', {
        body: { description: 'Sample Teapot', amount: 30, date: '2026-11-03', type: 'expense' },
        profileId: OWNER.profile,
      });
      expect(write.status).toBe(403);
      expect(await errorOf(write)).toBe(NOT_YOURS);
    }
    await share(h, 'household_view');
    const outsider = await req(h.outsiderCookie, 'POST', '/api/transactions', {
      body: { description: 'Sample Teapot', amount: 30, date: '2026-11-03', type: 'expense' },
      profileId: OWNER.profile,
    });
    expect(await errorOf(outsider)).toBe(NOT_YOURS);
  });
});

describe('the picker', () => {
  it('takes View only, and names the four levels when it refuses another', async () => {
    const h = await household();
    await share(h, 'household_view');
    const stored = await env.DB.prepare(
      'SELECT visibility, household_id FROM profiles WHERE id = ?'
    )
      .bind(OWNER.profile)
      .first<{ visibility: string; household_id: number }>();
    expect(stored).toEqual({ visibility: 'household_view', household_id: h.householdId });

    const refused = await req(h.ownerCookie, 'PUT', `/api/profiles/${OWNER.profile}/visibility`, {
      body: { visibility: 'household_read', household_id: h.householdId },
    });
    expect(refused.status).toBe(400);
    expect(await errorOf(refused)).toBe(
      'Visibility must be "private", "household_summary", "household_view" or "household_shared"'
    );

    const byMember = await req(h.memberCookie, 'PUT', `/api/profiles/${OWNER.profile}/visibility`, {
      body: { visibility: 'household_shared', household_id: h.householdId },
    });
    expect(byMember.status).toBe(404);
  });
});

describe('a transfer between a member and a View only profile', () => {
  /** A transfer from the member's own profile into the owner's, made while it was View and edit. */
  async function transferBetween(h: Household) {
    await share(h, 'household_shared');
    const made = await req(h.memberCookie, 'POST', '/api/transfers/cross-profile', {
      body: {
        from_profile_id: MEMBER.profile,
        from_account_id: MEMBER_ACCOUNT,
        to_profile_id: OWNER.profile,
        to_account_id: OWNER_ACCOUNT,
        amount: 40,
        date: '2026-11-04',
        role: 'standard',
      },
      profileId: MEMBER.profile,
    });
    expect(made.status, await made.clone().text()).toBe(201);
    return (await made.json()) as {
      transfer_group_id: string;
      to_transaction_id: number;
    };
  }

  it('is no longer the member to reverse, so the owner may remove their half', async () => {
    const h = await household();
    const transfer = await transferBetween(h);
    const removeOwnersHalf = () =>
      req(h.ownerCookie, 'DELETE', `/api/transactions/${transfer.to_transaction_id}`, {
        profileId: OWNER.profile,
      });

    // While the member writes both profiles, they can reverse it: both halves stay locked. (The
    // owner never writes the member's private profile, so the owner cannot reverse it.)
    expect((await removeOwnersHalf()).status).toBe(409);

    // The owner's profile goes View only: the member can no longer write it, nor reverse the
    // transfer, and nobody else writes both profiles, so the owner's half is theirs again.
    await share(h, 'household_view');
    const reverse = await req(
      h.memberCookie,
      'DELETE',
      `/api/transfers/cross-profile/${transfer.transfer_group_id}`,
      { profileId: MEMBER.profile }
    );
    expect(reverse.status).toBe(403);
    expect((await removeOwnersHalf()).status).toBe(200);
  });
});
