/**
 * A loan's payment history on the Worker (migration 0070, src/routes/loanHistory.ts): taking a run
 * back leaves the database as it was, a transaction pays a loan or a bill and never both whichever
 * path writes it, the bill matcher leaves a loan's charge alone, the proposal is on the person's
 * date far from UTC, and it stays fast for an account of 6,000 transactions and a loan of 30
 * years. Invented bank, names and amounts.
 */
import { env, SELF } from 'cloudflare:test';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { addCalendarMonths, addDays } from '../../shared/calendarMonths';
import { sessionCookie } from './helpers/session';

const USER = 8861;
const PROFILE = 88610;
const KIRITIMATI = 'Pacific/Kiritimati';
const TEXT = 'BANKA PRIMJER KREDIT 4471-02';

let cookie = '';
let account = 0;
let loan = 0;
let charges: number[] = [];

const DB = () => env.DB;

async function send(method: string, path: string, body?: unknown, zone = 'Europe/Zagreb') {
  const res = await SELF.fetch(`https://example.com${path}`, {
    method,
    headers: {
      Cookie: cookie,
      'X-Time-Zone': zone,
      'X-Profile-Id': String(PROFILE),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}

async function seed(): Promise<void> {
  await DB().batch([
    DB()
      .prepare(
        "INSERT INTO users (id, email, auth_provider, token_version, plan) VALUES (?, 'loan-history@example.com', 'password', 1, 'advanced')"
      )
      .bind(USER),
    DB()
      .prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Me')")
      .bind(PROFILE, USER),
    DB()
      .prepare("INSERT INTO settings (key, value, profile_id) VALUES ('currency', 'EUR', ?)")
      .bind(PROFILE),
  ]);
  account = Number(
    (
      await DB()
        .prepare(
          "INSERT INTO accounts (profile_id, name, type, currency, balance) VALUES (?, 'Everyday', 'giro', 'EUR', 0)"
        )
        .bind(PROFILE)
        .run()
    ).meta.last_row_id
  );
  cookie = await sessionCookie(USER);
}

async function clear(): Promise<void> {
  for (const table of [
    'loan_payments',
    'loan_match_decisions',
    'bill_payments',
    'bill_match_decisions',
    'bill_matcher_runs',
    'bills',
    'transactions',
    'loans',
  ]) {
    await DB().prepare(`DELETE FROM ${table} WHERE profile_id = ?`).bind(PROFILE).run();
  }
}

/** A 30-year loan from 2016, its 132 installments to the cent, and `filler` other rows. */
async function seedLoan(filler: number): Promise<void> {
  loan = Number(
    (
      await DB()
        .prepare(
          `INSERT INTO loans (profile_id, name, principal, interest_rate, start_date, term_months, bank_rounding, repayment_type)
           VALUES (?, 'Home loan', 90000, 3.5, '2016-01-10', 360, 1, 'annuity')`
        )
        .bind(PROFILE)
        .run()
    ).meta.last_row_id
  );
  const rows: { d: string; t: string; a: number; ty: string }[] = [];
  for (let m = 0; m < 132; m++) {
    rows.push({ d: addCalendarMonths('2016-01-10', m), t: TEXT, a: 404.14, ty: 'expense' });
  }
  const fillers = [
    'CORNER GROCER',
    'FUEL STOP 21',
    'BAKERY LANE',
    'PHARMACY 9',
    'STAN PRIMJER NAJAM',
  ];
  for (let n = 0; rows.length < 132 + filler; n++) {
    const salary = n % 60 === 0;
    rows.push({
      d: addDays('2016-01-01', n % 4000),
      t: salary ? 'SALARY SAMPLE CO' : fillers[n % fillers.length]!,
      a: salary ? 2400 : n % fillers.length === 4 ? 404 : 5 + (n % 90),
      ty: salary ? 'income' : 'expense',
    });
  }
  for (let i = 0; i < rows.length; i += 1000) {
    await DB()
      .prepare(
        `INSERT INTO transactions (profile_id, description, amount, type, date, currency, amount_local, account_id)
         SELECT ?, json_extract(value, '$.t'), json_extract(value, '$.a'), json_extract(value, '$.ty'),
                json_extract(value, '$.d'), 'EUR', json_extract(value, '$.a'), ?
           FROM json_each(?)`
      )
      .bind(PROFILE, account, JSON.stringify(rows.slice(i, i + 1000)))
      .run();
  }
  charges = (
    await DB()
      .prepare('SELECT id FROM transactions WHERE profile_id = ? AND description = ? ORDER BY date')
      .bind(PROFILE, TEXT)
      .all<{ id: number }>()
  ).results.map((row) => row.id);
}

/** Every table's rows, in rowid order, as one value: the database as it stands. */
async function dump(): Promise<Record<string, unknown[]>> {
  const tables = (
    await DB()
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%' ORDER BY name"
      )
      .all<{ name: string }>()
  ).results.map((row) => row.name);
  const out: Record<string, unknown[]> = {};
  for (const name of tables) {
    const hasRowid = name !== 'sqlite_sequence';
    out[name] = (
      await DB()
        .prepare(`SELECT * FROM "${name}"${hasRowid ? ' ORDER BY rowid' : ' ORDER BY name'}`)
        .all()
    ).results;
  }
  return out;
}

beforeAll(seed);
afterEach(async () => {
  vi.useRealTimers();
  await clear();
});
afterAll(async () => {
  await clear();
  await DB().batch([
    DB().prepare('DELETE FROM accounts WHERE profile_id = ?').bind(PROFILE),
    DB().prepare('DELETE FROM settings WHERE profile_id = ?').bind(PROFILE),
    DB().prepare('DELETE FROM profiles WHERE id = ?').bind(PROFILE),
    DB().prepare('DELETE FROM auth_sessions WHERE user_id = ?').bind(USER),
    DB().prepare('DELETE FROM users WHERE id = ?').bind(USER),
  ]);
});

describe('loan history on the Worker', () => {
  it('stays fast for 6,000 transactions and a loan of 30 years', async () => {
    await seedLoan(6000 - 132);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-22T10:00:00Z');
    const latest = charges[charges.length - 1]!;
    await DB()
      .prepare(
        `INSERT INTO loan_payments (profile_id, loan_id, transaction_id, due_date, role, amount, found_by, run_id)
         VALUES (?, ?, ?, '2026-12-10', 'installment', 404.14, 'person', 'seed')`
      )
      .bind(PROFILE, loan, latest)
      .run();
    const times: number[] = [];
    let body: any = null;
    // Alone it takes about 50 ms, and 135 with every core busy (the whole suite). The budget leaves
    // room for that and still fails a matcher that got ten times slower. The fastest of nine, since
    // a busy machine only ever adds to a run.
    for (let i = 0; i < 9; i++) {
      const started = performance.now();
      const res = await send('GET', `/api/loans/${loan}/history`);
      times.push(performance.now() - started);
      expect(res.status).toBe(200);
      body = res.body;
    }
    times.sort((a, b) => a - b);
    const fastest = times[0]!;
    console.log(
      `GET /api/loans/:id/history, 6,000 rows, 360 months: fastest ${fastest.toFixed(1)} ms, all ${times.map((t) => t.toFixed(1)).join(' ')}`
    );
    expect(body.counts).toMatchObject({ due: 132, linked: 1, found: 131, not_found: 0 });
    expect(fastest).toBeLessThan(400);
  });

  it('takes a run back to the database as it was, byte for byte', async () => {
    await seedLoan(200);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-22T10:00:00Z');
    const latest = charges[charges.length - 1]!;
    const first = await send('POST', `/api/loans/${loan}/payments`, {
      links: [
        { transaction_id: latest, due_date: '2026-12-10', role: 'installment', amount: 404.14 },
      ],
    });
    expect(first.status).toBe(201);
    const proposal = (await send('GET', `/api/loans/${loan}/history`)).body;
    const before = await dump();
    const run = await send('POST', `/api/loans/${loan}/payments`, {
      links: [
        ...proposal.found.map((l: any) => ({ ...l, found_by: 'matcher' })),
        {
          transaction_id: null,
          due_date: '2016-01-10',
          role: 'fee',
          amount: 150,
          found_by: 'person',
        },
      ],
    });
    expect(run.status).toBe(201);
    expect(run.body.linked).toBe(proposal.found.length + 1);
    expect((await dump()).loan_payments).toHaveLength(proposal.found.length + 2);
    const back = await send('DELETE', `/api/loans/${loan}/payments/runs/${run.body.run_id}`);
    expect(back.status).toBe(200);
    const after = await dump();
    expect(Object.keys(after)).toEqual(Object.keys(before));
    for (const table of Object.keys(before)) expect(after[table], table).toEqual(before[table]);
  });

  it('refuses a transaction for a loan and a bill, or for two loans, on every path', async () => {
    await seedLoan(10);
    const [a, b] = charges;
    await DB()
      .prepare(
        `INSERT INTO loan_payments (profile_id, loan_id, transaction_id, due_date, role, amount, found_by, run_id)
         VALUES (?, ?, ?, '2016-01-10', 'installment', 404.14, 'person', 'r1')`
      )
      .bind(PROFILE, loan, a)
      .run();
    const bill = Number(
      (
        await DB()
          .prepare(
            "INSERT INTO bills (profile_id, name, amount, frequency, day_of_month, due_date, is_active, type) VALUES (?, 'Home loan', 404.14, 'monthly', 10, '2016-01-10', 1, 'bill')"
          )
          .bind(PROFILE)
          .run()
      ).meta.last_row_id
    );
    // A bill payment of the loan's charge, by hand or by the matcher's statement.
    await expect(
      DB()
        .prepare(
          `INSERT INTO bill_payments (profile_id, bill_id, occurrence, transaction_id, kind, amount, paid_date)
           VALUES (?, ?, '2016-01-10', ?, 'matched', 404.14, '2016-01-10')`
        )
        .bind(PROFILE, bill, a)
        .run()
    ).rejects.toThrow(/pays a loan/);
    // A second loan for the same charge.
    await expect(
      DB()
        .prepare(
          `INSERT INTO loan_payments (profile_id, loan_id, transaction_id, due_date, role, amount, found_by, run_id)
           VALUES (?, ?, ?, '2016-01-10', 'installment', 404.14, 'person', 'r2')`
        )
        .bind(PROFILE, loan + 1000, a)
        .run()
    ).rejects.toThrow(/pays another loan/);
    // A loan payment of a charge a bill holds.
    await DB()
      .prepare(
        `INSERT INTO bill_payments (profile_id, bill_id, occurrence, transaction_id, kind, amount, paid_date)
         VALUES (?, ?, '2016-02-10', ?, 'confirmed', 404.14, '2016-02-10')`
      )
      .bind(PROFILE, bill, b)
      .run();
    await expect(
      DB()
        .prepare(
          `INSERT INTO loan_payments (profile_id, loan_id, transaction_id, due_date, role, amount, found_by, run_id)
           VALUES (?, ?, ?, '2016-02-10', 'installment', 404.14, 'person', 'r3')`
        )
        .bind(PROFILE, loan, b)
        .run()
    ).rejects.toThrow(/pays a bill/);
    // Paid another way once per date and role, whichever device writes it.
    const outside = DB().prepare(
      `INSERT INTO loan_payments (profile_id, loan_id, transaction_id, due_date, role, amount, found_by, run_id)
       VALUES (?, ?, NULL, '2016-03-10', 'installment', 404.14, 'person', ?)`
    );
    await outside.bind(PROFILE, loan, 'r4').run();
    await expect(outside.bind(PROFILE, loan, 'r5').run()).rejects.toThrow(/UNIQUE/);
    // The routes say so in words.
    const linked = await send('POST', `/api/loans/${loan}/payments`, {
      links: [{ transaction_id: b, due_date: '2016-02-10', role: 'installment', amount: 404.14 }],
    });
    expect(linked).toMatchObject({
      status: 409,
      body: { error: 'That transaction already pays a bill.' },
    });
    const marked = await send('POST', `/api/bills/${bill}/mark-paid`, { transactionId: a });
    expect(marked.status).toBe(409);
  });

  it("leaves a loan's charge out of the bill matcher", async () => {
    await seedLoan(10);
    const latest = charges[charges.length - 1]!;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-12T10:00:00Z');
    await DB()
      .prepare(
        `INSERT INTO loan_payments (profile_id, loan_id, transaction_id, due_date, role, amount, found_by, run_id)
         VALUES (?, ?, ?, '2026-12-10', 'installment', 404.14, 'person', 'r1')`
      )
      .bind(PROFILE, loan, latest)
      .run();
    await DB()
      .prepare(
        "INSERT INTO bills (profile_id, name, amount, frequency, day_of_month, due_date, is_active, type, payee_pattern) VALUES (?, 'Home loan', 404.14, 'monthly', 10, '2026-12-10', 1, 'bill', 'banka primjer kredit')"
      )
      .bind(PROFILE)
      .run();
    expect((await send('GET', '/api/bills')).status).toBe(200);
    const paid = await DB()
      .prepare('SELECT COUNT(*) AS n FROM bill_payments WHERE transaction_id = ?')
      .bind(latest)
      .first<{ n: number }>();
    expect(paid!.n).toBe(0);
  });

  it("proposes on the person's date, a day ahead of UTC", async () => {
    await seedLoan(10);
    vi.useFakeTimers({ toFake: ['Date'] });
    // 11:00 on 31 December in UTC is 01:00 on 1 January in Kiritimati.
    vi.setSystemTime('2026-12-31T11:00:00Z');
    const kept = cookie;
    cookie = await sessionCookie(USER);
    const reply = await send('GET', `/api/loans/${loan}/history`, undefined, KIRITIMATI);
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    const there = reply.body;
    const here = (await send('GET', `/api/loans/${loan}/history`, undefined, 'UTC')).body;
    expect(there.today).toBe('2027-01-01');
    expect(here.today).toBe('2026-12-31');
    expect(there.due[there.due.length - 1].due_date).toBe('2026-12-10');
    cookie = kept;
  });
});
