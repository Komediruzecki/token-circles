/**
 * Where a profile's imports reach (src/billMatching.ts importedDays), as missed payments and
 * autopay read it: a row with a blank import_id was not imported, as local-first reads it
 * (frontend/src/core/storage/idb.ts _importedDaysInTx). Invented values.
 */
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { importedDays } from '../src/billMatching';

const USER = 6271;
const PROFILE = 62710;

async function removeRows(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM profiles WHERE id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER),
  ]);
}

beforeEach(async () => {
  await removeRows();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version) VALUES (?, 'blank-import@example.com', 'password', 1)"
    ).bind(USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Mine')").bind(
      PROFILE,
      USER
    ),
  ]);
});

afterEach(removeRows);

describe('importedDays', () => {
  it('reads a blank import_id as not imported, and a stamped one as imported', async () => {
    await env.DB.prepare(
      "INSERT INTO transactions (profile_id, description, amount, type, date, import_id) VALUES (?, 'Typed in', 12, 'expense', '2026-11-20', '')"
    )
      .bind(PROFILE)
      .run();
    expect((await importedDays(env.DB, PROFILE)).profile).toBeNull();

    await env.DB.prepare(
      "INSERT INTO transactions (profile_id, description, amount, type, date, import_id) VALUES (?, 'From the bank', 12, 'expense', '2026-11-02', 'import-1')"
    )
      .bind(PROFILE)
      .run();
    expect((await importedDays(env.DB, PROFILE)).profile).toBe('2026-11-02');
  });
});
