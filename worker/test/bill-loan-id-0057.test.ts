/**
 * Migration 0057: a loan has one payment bill, held by the database itself, not only by the
 * routes' check (POST/PUT /api/bills answer 400 at loan_id first). The partial unique index lets
 * any number of bills name no loan. Invented names and amounts only.
 */
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const PROFILE_ID = 9571;

function bill(name: string, loanId: number | null) {
  return env.DB.prepare(
    `INSERT INTO bills (profile_id, name, amount, frequency, due_date, type, loan_id)
     VALUES (?, ?, 640, 'monthly', '2026-12-10', 'bill', ?)`
  )
    .bind(PROFILE_ID, name, loanId)
    .run();
}

describe('bills.loan_id', () => {
  it('names a loan on one bill at most', async () => {
    await bill('Car loan', 5701);
    await expect(bill('Car loan again', 5701)).rejects.toThrow(/UNIQUE constraint failed/);
    const { results } = await env.DB.prepare('SELECT name FROM bills WHERE loan_id = 5701').all();
    expect(results).toEqual([{ name: 'Car loan' }]);
  });

  it('may be empty on any number of bills', async () => {
    await bill('Water', null);
    await bill('Power', null);
    const row = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM bills WHERE profile_id = ? AND loan_id IS NULL'
    )
      .bind(PROFILE_ID)
      .first<{ n: number }>();
    expect(row?.n).toBe(2);
  });

  it('is free again once the bill that named the loan lets it go', async () => {
    const first = await bill('Home loan', 5702);
    await env.DB.prepare('UPDATE bills SET loan_id = NULL WHERE id = ?')
      .bind(first.meta.last_row_id)
      .run();
    await bill('Home loan, new bill', 5702);
    const { results } = await env.DB.prepare('SELECT name FROM bills WHERE loan_id = 5702').all();
    expect(results).toEqual([{ name: 'Home loan, new bill' }]);
  });
});
