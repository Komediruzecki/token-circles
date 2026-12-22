/**
 * The profile list says each profile's base currency (`GET /api/profiles`), so every device shows
 * a profile's amounts in it (frontend/src/core/shownCurrency.ts).
 *
 * Before, the list left it out and only the browser it was picked in knew it: a profile in dollars
 * read in euros on any other device, and what was added there was filed in euros.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { sessionCookie } from './helpers/session';

const USER_ID = 6430;
const EURO = 64300;
const DOLLAR = 64301;
const NONE = 64302;
let cookie = '';

beforeEach(async () => {
  for (const t of ['accounts', 'settings', 'rate_limits', 'profiles']) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
  await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER_ID).run();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan) VALUES (?, 'profile-currency@example.com', 'password', 1, 'free')"
    ).bind(USER_ID),
    env.DB.prepare(
      "INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Home'), (?, ?, 'Work'), (?, ?, 'New')"
    ).bind(EURO, USER_ID, DOLLAR, USER_ID, NONE, USER_ID),
    env.DB.prepare(
      "INSERT INTO settings (key, value, profile_id) VALUES ('currency', 'EUR', ?), ('currency', 'usd', ?), ('locale', 'en-US', ?)"
    ).bind(EURO, DOLLAR, NONE),
  ]);
  cookie = (await sessionCookie(USER_ID, 'password', env)).split(';')[0];
});

async function currencies(): Promise<Record<string, unknown>> {
  const res = await SELF.fetch('https://example.com/api/profiles', { headers: { Cookie: cookie } });
  expect(res.status).toBe(200);
  const rows = (await res.json()) as { name: string; currency: unknown }[];
  return Object.fromEntries(rows.map((row) => [row.name, row.currency]));
}

describe("each profile's base currency in the profile list", () => {
  it('is the one stored for it, in capitals, and null for a profile without one', async () => {
    expect(await currencies()).toEqual({ Home: 'EUR', Work: 'USD', New: null });
  });

  it('is there from the moment it is saved', async () => {
    const saved = await SELF.fetch('https://example.com/api/settings', {
      method: 'PUT',
      headers: {
        Cookie: cookie,
        'Content-Type': 'application/json',
        'X-Profile-Id': String(NONE),
      },
      body: JSON.stringify({ currency: 'gbp' }),
    });
    expect(saved.status).toBe(200);
    expect(await currencies()).toMatchObject({ Home: 'EUR', Work: 'USD', New: 'GBP' });
  });
});
