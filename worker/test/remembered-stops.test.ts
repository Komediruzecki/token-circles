/**
 * Two writes that each contradict a remembered word at once, as two devices would: the word keeps
 * the first contradiction, whichever finishes writing second (src/remembered.ts recordStops). The
 * local-first twin is frontend/src/core/storage/__tests__/rememberedStops.test.ts. Invented names.
 */
import { env } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';
import { chosenRow } from '../../shared/filing/remembered';
import { recordStops, stopWordsSoftly } from '../src/remembered';

const PROFILE_ID = 7401;
const CATEGORY_ID = 7402;
const tx = (description: string) => ({
  type: 'expense',
  date: '2026-11-05',
  description,
  beneficiary: '',
  payor: '',
  amount: 12,
});

describe('a word two writes contradict at once', () => {
  it('keeps the first contradiction', async () => {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO users (id, email) VALUES (7400, ?)').bind(
        'remembered-stops@example.test'
      ),
      env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, 7400, 'Me')").bind(
        PROFILE_ID
      ),
      env.DB.prepare(
        "INSERT INTO categories (id, profile_id, name, type) VALUES (?, ?, 'Eating out', 'expense')"
      ).bind(CATEGORY_ID, PROFILE_ID),
      env.DB.prepare(
        `INSERT INTO category_mappings (id, profile_id, pattern, category_id, confidence, match, direction)
         VALUES (7403, ?, 'konoba', ?, 1, 'word', 'expense')`
      ).bind(PROFILE_ID, CATEGORY_ID),
    ]);
    const fun = { id: 5, name: 'Fun' };
    await Promise.all([
      recordStops(env.DB, PROFILE_ID, [chosenRow(tx('KONOBA VINO'), fun)]),
      recordStops(env.DB, PROFILE_ID, [chosenRow(tx('KONOBA MORE'), fun)]),
    ]);
    const row = await env.DB.prepare(
      'SELECT stopped_by FROM category_mappings WHERE id = 7403'
    ).first();
    expect(row).toEqual({ stopped_by: 'Konoba Vino' });
  });
});

describe('a save on a profile that remembers no live word', () => {
  it('asks one indexed question and reads nothing more', async () => {
    const prepared = vi.spyOn(env.DB, 'prepare');
    await stopWordsSoftly(env.DB, 7499, [[1, null]]);
    expect(prepared.mock.calls.map(([sql]) => sql.replace(/\s+/g, ' ').trim())).toEqual([
      expect.stringMatching(
        /^SELECT 1 AS ok FROM category_mappings WHERE profile_id = \? .* LIMIT 1$/
      ),
    ]);
    prepared.mockRestore();
  });
});
