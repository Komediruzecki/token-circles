/**
 * A change to a goal, a category or a budget goes to the profile that owns it, at the level its
 * owner shares it.
 *
 * With several profiles selected, the Goals, Categories and Budgets pages list every selected
 * profile's rows, and the app names the row's own profile on each change (X-Profile-Id: the row's
 * `profile_id`, frontend/src/core/apiProfileScope.ts). The Worker checks the person's level on that
 * profile with the household code every write goes through (getProfileId, worker/src/profile.ts):
 * View and edit takes the change, View only and Totals only refuse it in words that say why, and a
 * profile the person no longer reaches is refused too. Nothing ever lands on the person's own
 * profile instead, where a goal, a category and a budget of the same name and amount wait.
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

const PASSWORD = 'correct horse battery staple';
const OWNER = { id: 9970, email: 'owner-rows@example.com', profile: 99701 };
const MEMBER = { id: 9971, email: 'member-rows@example.com', profile: 99711 };
/** Each profile's twin rows: one category, one goal and one March budget, of one name and amount. */
const ROWS: Record<number, { category: number; goal: number; budget: number }> = {
  [OWNER.profile]: { category: 99721, goal: 99731, budget: 99741 },
  [MEMBER.profile]: { category: 99722, goal: 99732, budget: 99742 },
};
const OWNERS = ROWS[OWNER.profile]!;
const MEMBERS = ROWS[MEMBER.profile]!;
const MONTH = '2026-03';

type Level = 'private' | 'household_summary' | 'household_view' | 'household_shared';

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
  householdId: number;
}

/** The owner's household with the member in it. */
async function household(): Promise<Household> {
  const ownerCookie = await signIn(OWNER.email);
  const memberCookie = await signIn(MEMBER.email);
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
  return { ownerCookie, memberCookie, householdId };
}

/** The owner picks `level` for their profile, as the picker in Settings does. */
async function share(h: Household, level: Level) {
  const res = await req(h.ownerCookie, 'PUT', `/api/profiles/${OWNER.profile}/visibility`, {
    body: { visibility: level, household_id: level === 'private' ? null : h.householdId },
  });
  expect(res.status, await res.clone().text()).toBe(200);
}

/** A profile's twin rows as stored, read below the API. */
async function stored(profile: number) {
  const own = ROWS[profile]!;
  const category = await env.DB.prepare(
    'SELECT profile_id, name, color FROM categories WHERE id = ?'
  )
    .bind(own.category)
    .first();
  const goal = await env.DB.prepare(
    'SELECT profile_id, name, current_amount FROM savings_goals WHERE id = ?'
  )
    .bind(own.goal)
    .first();
  const budget = await env.DB.prepare(
    'SELECT profile_id, amount, rollover_enabled FROM budgets WHERE id = ?'
  )
    .bind(own.budget)
    .first();
  const budgets = await env.DB.prepare('SELECT COUNT(*) AS n FROM budgets WHERE profile_id = ?')
    .bind(profile)
    .first<{ n: number }>();
  return { category, goal, budget, budgets: budgets?.n ?? 0 };
}

/** One profile's rows exactly as seeded. */
const AS_SEEDED = (profile: number) => ({
  category: { profile_id: profile, name: 'Sample Groceries', color: '#aa5500' },
  goal: { profile_id: profile, name: 'Sample Rainy Day', current_amount: 0 },
  budget: { profile_id: profile, amount: 200, rollover_enabled: 0 },
  budgets: 1,
});

async function expectUntouched(profile: number) {
  expect(await stored(profile), `profile ${profile}`).toEqual(AS_SEEDED(profile));
}

/** Every change the app makes to these rows, sent by the member as the rows' own profile. */
function everyChange(h: Household) {
  const as = { profileId: OWNER.profile };
  const m = h.memberCookie;
  return [
    req(m, 'PUT', `/api/savings-goals/${OWNERS.goal}`, { ...as, body: { name: 'Renamed' } }),
    req(m, 'POST', `/api/savings-goals/${OWNERS.goal}/contribute`, { ...as, body: { amount: 5 } }),
    req(m, 'DELETE', `/api/savings-goals/${OWNERS.goal}`, as),
    req(m, 'PUT', `/api/categories/${OWNERS.category}`, { ...as, body: { color: '#225588' } }),
    req(m, 'DELETE', `/api/categories/${OWNERS.category}`, as),
    req(m, 'POST', `/api/budgets/allocate?month=${MONTH}`, {
      ...as,
      body: { category_id: OWNERS.category, amount: 250, period: 'monthly' },
    }),
    req(m, 'PUT', `/api/budgets/${OWNERS.budget}/rollover`, {
      ...as,
      body: { rollover_enabled: true },
    }),
    req(m, 'PUT', `/api/budgets/${OWNERS.budget}`, { ...as, body: { amount: 250 } }),
    req(m, 'DELETE', `/api/budgets/${OWNERS.budget}`, as),
  ];
}

beforeEach(async () => {
  for (const t of [
    'household_invites',
    'household_members',
    'transaction_tags',
    'transactions',
    'savings_goals',
    'bills',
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
  for (const u of [OWNER, MEMBER]) {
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
    const own = ROWS[u.profile]!;
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO categories (id, profile_id, name, type, color, icon) VALUES (?, ?, 'Sample Groceries', 'expense', '#aa5500', 'tag')"
      ).bind(own.category, u.profile),
      env.DB.prepare(
        "INSERT INTO savings_goals (id, profile_id, name, target_amount, current_amount) VALUES (?, ?, 'Sample Rainy Day', 1500, 0)"
      ).bind(own.goal, u.profile),
      env.DB.prepare(
        "INSERT INTO budgets (id, profile_id, category_id, amount, period, start_date, rollover_enabled) VALUES (?, ?, ?, 200, 'monthly', ?, 0)"
      ).bind(own.budget, u.profile, own.category, `${MONTH}-01`),
    ]);
  }
});

describe('rows of a profile shared as View and edit', () => {
  it("take the member's every change in their own profile, and leave the member's twins alone", async () => {
    const h = await household();
    await share(h, 'household_shared');
    const as = { profileId: OWNER.profile };
    const m = h.memberCookie;

    // Goals: edit, add funds.
    const edit = await req(m, 'PUT', `/api/savings-goals/${OWNERS.goal}`, {
      ...as,
      body: { name: 'Sample Roof Fund' },
    });
    expect(edit.status, await edit.clone().text()).toBe(200);
    const paid = await req(m, 'POST', `/api/savings-goals/${OWNERS.goal}/contribute`, {
      ...as,
      body: { amount: 40.5 },
    });
    expect(paid.status, await paid.clone().text()).toBe(200);

    // Categories: the editor's read and its person-rows count, then an edit.
    expect((await req(m, 'GET', `/api/categories/${OWNERS.category}`, as)).status).toBe(200);
    const counted = await req(m, 'GET', `/api/categories/${OWNERS.category}/person-rows`, as);
    expect(counted.status).toBe(200);
    expect(await counted.json()).toEqual({ count: 0 });
    const recolored = await req(m, 'PUT', `/api/categories/${OWNERS.category}`, {
      ...as,
      body: { color: '#225588' },
    });
    expect(recolored.status, await recolored.clone().text()).toBe(200);

    // Budgets: allocate changes the month's budget, then the rollover switch.
    const allocated = await req(m, 'POST', `/api/budgets/allocate?month=${MONTH}`, {
      ...as,
      body: { category_id: OWNERS.category, amount: 250, period: 'monthly' },
    });
    expect(allocated.status, await allocated.clone().text()).toBe(200);
    expect(((await allocated.json()) as { id: number }).id).toBe(OWNERS.budget);
    const rolled = await req(m, 'PUT', `/api/budgets/${OWNERS.budget}/rollover`, {
      ...as,
      body: { rollover_enabled: true },
    });
    expect(rolled.status, await rolled.clone().text()).toBe(200);

    expect(await stored(OWNER.profile)).toEqual({
      category: { profile_id: OWNER.profile, name: 'Sample Groceries', color: '#225588' },
      goal: { profile_id: OWNER.profile, name: 'Sample Roof Fund', current_amount: 40.5 },
      budget: { profile_id: OWNER.profile, amount: 250, rollover_enabled: 1 },
      budgets: 1,
    });
    await expectUntouched(MEMBER.profile);

    // And the deletes.
    for (const res of [
      await req(m, 'DELETE', `/api/budgets/${OWNERS.budget}`, as),
      await req(m, 'DELETE', `/api/savings-goals/${OWNERS.goal}`, as),
      await req(m, 'DELETE', `/api/categories/${OWNERS.category}`, as),
    ]) {
      expect(res.status, await res.clone().text()).toBe(200);
    }
    expect(await stored(OWNER.profile)).toEqual({
      category: null,
      goal: null,
      budget: null,
      budgets: 0,
    });
    await expectUntouched(MEMBER.profile);
  });

  it("still find nothing when the change names the member's own profile", async () => {
    const h = await household();
    await share(h, 'household_shared');
    const own = { profileId: MEMBER.profile };
    const m = h.memberCookie;
    for (const res of [
      await req(m, 'PUT', `/api/savings-goals/${OWNERS.goal}`, { ...own, body: { name: 'X' } }),
      await req(m, 'POST', `/api/savings-goals/${OWNERS.goal}/contribute`, {
        ...own,
        body: { amount: 5 },
      }),
      await req(m, 'PUT', `/api/categories/${OWNERS.category}`, { ...own, body: { name: 'X' } }),
      await req(m, 'DELETE', `/api/categories/${OWNERS.category}`, own),
      await req(m, 'PUT', `/api/budgets/${OWNERS.budget}/rollover`, {
        ...own,
        body: { rollover_enabled: true },
      }),
      await req(m, 'DELETE', `/api/budgets/${OWNERS.budget}`, own),
    ]) {
      expect(res.status).toBe(404);
    }
    // An allocation names the category, which is not the member's own profile's.
    const allocated = await req(m, 'POST', `/api/budgets/allocate?month=${MONTH}`, {
      ...own,
      body: { category_id: OWNERS.category, amount: 250, period: 'monthly' },
    });
    expect(allocated.status).toBe(400);
    await expectUntouched(OWNER.profile);
    await expectUntouched(MEMBER.profile);
  });
});

describe('rows of a profile the member may not change', () => {
  it.each([
    ['household_view', VIEW_ONLY_REFUSAL],
    ['household_summary', TOTALS_ONLY_WRITE_REFUSAL],
    ['private', PROFILE_GONE_REFUSAL],
  ] as const)('%s: every change is refused in words that say why', async (level, words) => {
    const h = await household();
    await share(h, level);
    for (const res of await Promise.all(everyChange(h))) {
      expect(res.status, res.url).toBe(403);
      expect(await errorOf(res)).toBe(words);
    }
    await expectUntouched(OWNER.profile);
    await expectUntouched(MEMBER.profile);
  });

  it('shows a View only category to the editor, and keeps a Totals only one to its totals', async () => {
    const h = await household();
    await share(h, 'household_view');
    const asOwner = { profileId: OWNER.profile };
    const path = `/api/categories/${OWNERS.category}`;
    expect((await req(h.memberCookie, 'GET', path, asOwner)).status).toBe(200);
    await share(h, 'household_summary');
    const totals = await req(h.memberCookie, 'GET', path, asOwner);
    expect(totals.status).toBe(403);
    expect(await errorOf(totals)).toBe(SUMMARY_ONLY_REFUSAL);
  });
});

describe('while an editor is open', () => {
  it.each([
    ['household_view', VIEW_ONLY_REFUSAL],
    ['household_summary', TOTALS_ONLY_WRITE_REFUSAL],
    ['private', PROFILE_GONE_REFUSAL],
  ] as const)(
    'a share narrowed to %s refuses the saves that were opened under View and edit',
    async (level, words) => {
      const h = await household();
      await share(h, 'household_shared');
      const as = { profileId: OWNER.profile };
      const opened = await req(h.memberCookie, 'GET', `/api/categories/${OWNERS.category}`, as);
      expect(opened.status).toBe(200);

      await share(h, level);
      for (const res of [
        await req(h.memberCookie, 'PUT', `/api/categories/${OWNERS.category}`, {
          ...as,
          body: { color: '#225588' },
        }),
        await req(h.memberCookie, 'PUT', `/api/savings-goals/${OWNERS.goal}`, {
          ...as,
          body: { name: 'Sample Roof Fund' },
        }),
        await req(h.memberCookie, 'POST', `/api/budgets/allocate?month=${MONTH}`, {
          ...as,
          body: { category_id: OWNERS.category, amount: 250, period: 'monthly' },
        }),
      ]) {
        expect(res.status).toBe(403);
        expect(await errorOf(res)).toBe(words);
      }
      await expectUntouched(OWNER.profile);
      await expectUntouched(MEMBER.profile);
    }
  );

  it('removing the member from the household refuses every save', async () => {
    const h = await household();
    await share(h, 'household_shared');
    const removed = await req(
      h.ownerCookie,
      'DELETE',
      `/api/households/${h.householdId}/members/${MEMBER.id}`
    );
    expect(removed.status, await removed.clone().text()).toBe(200);
    for (const res of await Promise.all(everyChange(h))) {
      expect(res.status).toBe(403);
      expect(await errorOf(res)).toBe(PROFILE_GONE_REFUSAL);
    }
    await expectUntouched(OWNER.profile);
    await expectUntouched(MEMBER.profile);
  });

  it("deleting the owner's profile refuses every save, and nothing lands on the member's", async () => {
    const h = await household();
    await share(h, 'household_shared');
    // A second profile, so the owner may delete the shared one.
    const spare = await req(h.ownerCookie, 'POST', '/api/profiles', { body: { name: 'Spare' } });
    expect(spare.status, await spare.clone().text()).toBe(201);
    const deleted = await req(h.ownerCookie, 'DELETE', `/api/profiles/${OWNER.profile}`);
    expect(deleted.status, await deleted.clone().text()).toBe(200);

    for (const res of await Promise.all(everyChange(h))) {
      expect(res.status).toBe(403);
      expect(await errorOf(res)).toBe(PROFILE_GONE_REFUSAL);
    }
    await expectUntouched(MEMBER.profile);
  });

  it('rows deleted meanwhile are not found, and their twins are left alone', async () => {
    const h = await household();
    await share(h, 'household_shared');
    const as = { profileId: OWNER.profile };
    for (const path of [
      `/api/budgets/${OWNERS.budget}`,
      `/api/savings-goals/${OWNERS.goal}`,
      `/api/categories/${OWNERS.category}`,
    ]) {
      expect((await req(h.ownerCookie, 'DELETE', path, as)).status).toBe(200);
    }
    const m = h.memberCookie;
    for (const res of [
      await req(m, 'PUT', `/api/savings-goals/${OWNERS.goal}`, { ...as, body: { name: 'X' } }),
      await req(m, 'POST', `/api/savings-goals/${OWNERS.goal}/contribute`, {
        ...as,
        body: { amount: 5 },
      }),
      await req(m, 'PUT', `/api/categories/${OWNERS.category}`, { ...as, body: { name: 'X' } }),
      await req(m, 'PUT', `/api/budgets/${OWNERS.budget}/rollover`, {
        ...as,
        body: { rollover_enabled: true },
      }),
      await req(m, 'DELETE', `/api/budgets/${OWNERS.budget}`, as),
    ]) {
      expect(res.status).toBe(404);
    }
    await expectUntouched(MEMBER.profile);
  });
});
