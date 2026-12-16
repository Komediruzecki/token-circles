/**
 * Migration 0052_forgiven_loans.sql: transactions get `forgives_person_id` (-> people.id) and an
 * index on (profile_id, forgives_person_id). Additive only: rows saved before it forgive no one,
 * `loan_role` keeps its three values, and a row can name the person it forgives. Invented names,
 * amounts and dates.
 */
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import migrationSql from '../migrations/0052_forgiven_loans.sql?raw';

const USER_ID = 98520;
const PROFILE_ID = 98521;

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(PROFILE_ID),
    env.DB.prepare('DELETE FROM people WHERE profile_id = ?').bind(PROFILE_ID),
    env.DB.prepare('DELETE FROM categories WHERE profile_id = ?').bind(PROFILE_ID),
    env.DB.prepare('DELETE FROM profiles WHERE id = ?').bind(PROFILE_ID),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER_ID),
  ]);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, 'mig52@example.test', 'pbkdf2$100000$x$y', 'password', 1, 1, 'free')"
    ).bind(USER_ID),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Mine')").bind(
      PROFILE_ID,
      USER_ID
    ),
    env.DB.prepare(
      "INSERT INTO categories (id, profile_id, name, type, color, icon) VALUES (98531, ?, 'Gifts', 'expense', '#aa5500', 'tag')"
    ).bind(PROFILE_ID),
    env.DB.prepare(
      "INSERT INTO people (id, profile_id, name, name_key) VALUES (98541, ?, 'Ana', 'ana')"
    ).bind(PROFILE_ID),
  ]);
});

describe('migration 0052_forgiven_loans', () => {
  it('adds forgives_person_id to transactions, referencing people, with a profile index', async () => {
    const columns = (
      await env.DB.prepare('PRAGMA table_info(transactions)').all<{
        name: string;
        type: string;
        notnull: number;
        dflt_value: string | null;
      }>()
    ).results;
    expect(columns.find((c) => c.name === 'forgives_person_id')).toMatchObject({
      type: 'INTEGER',
      notnull: 0,
      dflt_value: null,
    });

    const keys = (
      await env.DB.prepare('PRAGMA foreign_key_list(transactions)').all<{
        table: string;
        from: string;
        to: string;
      }>()
    ).results;
    expect(keys).toContainEqual(
      expect.objectContaining({ table: 'people', from: 'forgives_person_id', to: 'id' })
    );

    const indexColumns = (
      await env.DB.prepare('PRAGMA index_info(idx_transactions_forgives_person)').all<{
        name: string;
      }>()
    ).results.map((c) => c.name);
    expect(indexColumns).toEqual(['profile_id', 'forgives_person_id']);
  });

  it('leaves existing rows forgiving no one and stores a row that forgives a person', async () => {
    await env.DB.prepare(
      "INSERT INTO transactions (id, profile_id, category_id, type, amount, amount_local, currency, date, description) VALUES (98551, ?, 98531, 'expense', 25, 25, 'EUR', '2026-05-01', 'Flowers')"
    )
      .bind(PROFILE_ID)
      .run();
    await env.DB.prepare(
      "INSERT INTO transactions (id, profile_id, category_id, type, amount, amount_local, currency, date, description, forgives_person_id) VALUES (98552, ?, 98531, 'expense', 40, 40, 'EUR', '2026-05-20', 'Forgave the rest', 98541)"
    )
      .bind(PROFILE_ID)
      .run();

    const rows = (
      await env.DB.prepare(
        'SELECT id, person_id, loan_role, forgives_person_id FROM transactions WHERE profile_id = ? ORDER BY id'
      )
        .bind(PROFILE_ID)
        .all()
    ).results;
    expect(rows).toEqual([
      { id: 98551, person_id: null, loan_role: null, forgives_person_id: null },
      { id: 98552, person_id: null, loan_role: null, forgives_person_id: 98541 },
    ]);
  });

  it('is additive: no table rebuild and no new loan_role value', () => {
    const statements = migrationSql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatch(/^ALTER TABLE transactions ADD COLUMN forgives_person_id\b/);
    expect(statements[1]).toMatch(/^CREATE INDEX IF NOT EXISTS idx_transactions_forgives_person\b/);
    expect(migrationSql).not.toMatch(/\bDROP\b|\bloan_role\s+TEXT\b/i);
  });
});
