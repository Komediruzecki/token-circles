/**
 * Every person-facing mail goes out at 09:00 on the person's own clock (maff, 20 December 2026: so
 * people can sleep without interruptions). The triggers fire every hour on UTC, and each run sends
 * to the people whose clock is in its 09:00 hour, read from the zone their app last sent
 * (users.time_zone), or UTC's without one. The weekly budget alert goes on their Monday, the
 * spending report on their 1st and 15th, the week-one mails on the first such hour they are due.
 *
 * Kolkata is UTC+5:30 and Kathmandu UTC+5:45, so their 09:00 hour starts at half and three
 * quarters past a UTC hour. Kiritimati (UTC+14) and Pago Pago (UTC-11) are a day apart: each one's
 * 09:00 falls on another UTC date than its own. Invented names, addresses, amounts and dates only.
 */
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wallClockIn } from '../../shared/calendarDate';
import { fireHours, MAIL_TRIGGERS, fireScheduled } from './helpers/mail-clock';

const KOLKATA = 8971;
const KATHMANDU = 8972;
const KIRITIMATI = 8973;
const PAGO_PAGO = 8974;
const NOWHERE = 8975;
const PEOPLE = [KOLKATA, KATHMANDU, KIRITIMATI, PAGO_PAGO, NOWHERE];
const ZONES: Record<number, string | null> = {
  [KOLKATA]: 'Asia/Kolkata',
  [KATHMANDU]: 'Asia/Kathmandu',
  [KIRITIMATI]: 'Pacific/Kiritimati',
  [PAGO_PAGO]: 'Pacific/Pago_Pago',
  [NOWHERE]: null,
};
/** New accounts in their first week, on the Free plan: one in Kolkata, one with no zone. */
const NEW_KOLKATA = 8976;
const NEW_NOWHERE = 8977;
const NEW = [NEW_KOLKATA, NEW_NOWHERE];
const FOOD = 89700;

const profileOf = (person: number) => person * 10;
const emailOf = (person: number) => `local-hour-${person}@example.com`;
const USERS = [...PEOPLE, ...NEW].join(', ');
const PROFILES = PEOPLE.map(profileOf).join(', ');

type Kind = 'bills' | 'budget' | 'report' | 'day2' | 'other';
interface Sent {
  to: string;
  kind: Kind;
  subject: string;
  text: string;
  /** The instant the Worker handed it to Resend (the fake clock). */
  at: number;
}
let mailed: Sent[] = [];

const kindOf = (subject: string): Kind =>
  subject.startsWith('Budget alert')
    ? 'budget'
    : subject.startsWith('Your spending report')
      ? 'report'
      : subject === 'How to get a year of statements out of your bank'
        ? 'day2'
        : /^Your first week|^Welcome|^Confirm/.test(subject)
          ? 'other'
          : 'bills';

async function removeRows(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM transactions WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM budgets WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM categories WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM bill_payments WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM bills WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM settings WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM reminder_dedup WHERE user_id IN (${USERS})`),
    env.DB.prepare(`DELETE FROM reminder_sends WHERE user_id IN (${USERS})`),
    env.DB.prepare(`DELETE FROM profiles WHERE id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM users WHERE id IN (${USERS})`),
  ]);
}

const realFetch = globalThis.fetch;

beforeEach(async () => {
  await removeRows();
  const statements: D1PreparedStatement[] = [];
  for (const person of PEOPLE) {
    const pid = profileOf(person);
    statements.push(
      env.DB.prepare(
        "INSERT INTO users (id, email, auth_provider, token_version, plan, email_verified, time_zone) VALUES (?, ?, 'password', 1, 'advanced', 1, ?)"
      ).bind(person, emailOf(person), ZONES[person]),
      env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Main')").bind(
        pid,
        person
      ),
      env.DB.prepare(
        `INSERT INTO settings (key, value, profile_id) VALUES
           ('email_notifications', 'true', ?1), ('email_bills_reminders', 'true', ?1),
           ('email_budget_alerts', 'true', ?1), ('email_spending_report', 'true', ?1)`
      ).bind(pid),
      env.DB.prepare(
        "INSERT INTO categories (id, profile_id, name, type, color) VALUES (?, ?, 'Example Food', 'expense', '#F97316')"
      ).bind(FOOD + person, pid)
    );
  }
  await env.DB.batch(statements);
  vi.useFakeTimers({ toFake: ['Date'] });
  (env as unknown as Record<string, string>).RESEND_API_KEY = 'rk_test';
  mailed = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('api.resend.com')) {
      const body = JSON.parse(String(init?.body ?? '{}'));
      for (const to of [body.to].flat() as string[]) {
        mailed.push({
          to,
          kind: kindOf(body.subject),
          subject: body.subject,
          text: body.text ?? '',
          at: Date.now(),
        });
      }
      return new Response('{"id":"re_1"}', { headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(input as RequestInfo, init);
  }) as typeof fetch;
});

afterEach(async () => {
  globalThis.fetch = realFetch;
  delete (env as unknown as Record<string, string>).RESEND_API_KEY;
  vi.useRealTimers();
  await removeRows();
});

/** The person's wall clock at `at`, as YYYY-MM-DDTHH:MM. */
const localTime = (person: number, at: number) =>
  wallClockIn(ZONES[person] ?? 'UTC', new Date(at))
    .toISOString()
    .slice(0, 16);

const mailsTo = (person: number, kind: Kind) =>
  mailed.filter((m) => m.to === emailOf(person) && m.kind === kind);

/** When each `kind` mail to `person` went, on their clock. */
const sentLocal = (person: number, kind: Kind) =>
  mailsTo(person, kind).map((m) => localTime(person, m.at));

/** When each `kind` mail to `person` went, as a UTC instant. */
const sentUtc = (person: number, kind: Kind) =>
  mailsTo(person, kind).map((m) => new Date(m.at).toISOString());

/** The bill line's day count in each bills mail to `person`. */
const dueWords = (person: number) =>
  mailsTo(person, 'bills').map((m) => /Example Rent: €640\.00\. ([^(]*) \(/.exec(m.text)?.[1]);

async function billDueOn(due: string): Promise<void> {
  await env.DB.batch(
    PEOPLE.map((person) =>
      env.DB.prepare(
        "INSERT INTO bills (profile_id, name, amount, frequency, due_date, is_active, type) VALUES (?, 'Example Rent', 640, 'monthly', ?, 1, 'bill')"
      ).bind(profileOf(person), due)
    )
  );
}

/** A Food budget of 100 for March 2027 with 95 spent on `spentOn`, for everyone. */
async function marchFoodBudget(spentOn = '2027-03-02'): Promise<void> {
  const statements: D1PreparedStatement[] = [];
  for (const person of PEOPLE) {
    const pid = profileOf(person);
    statements.push(
      env.DB.prepare(
        "INSERT INTO budgets (profile_id, category_id, amount, period, start_date) VALUES (?, ?, 100, 'monthly', '2027-03-01')"
      ).bind(pid, FOOD + person),
      env.DB.prepare(
        "INSERT INTO transactions (profile_id, description, amount, amount_local, currency, type, date, category_id) VALUES (?, 'Example market', 95, 95, 'EUR', 'expense', ?, ?)"
      ).bind(pid, spentOn, FOOD + person)
    );
  }
  await env.DB.batch(statements);
}

async function dedupKeys(person: number, prefix: string): Promise<string[]> {
  const rows = await env.DB.prepare(
    'SELECT dedup_key FROM reminder_dedup WHERE user_id = ? AND dedup_key LIKE ? ORDER BY dedup_key'
  )
    .bind(person, `${prefix}%`)
    .all<{ dedup_key: string }>();
  return rows.results.map((r) => r.dedup_key);
}

describe('the bills mail, in the person’s 09:00 hour', () => {
  it('reaches Kolkata (+5:30) and Kathmandu (+5:45) once a day, in their 09:00 hour', async () => {
    await billDueOn('2027-03-14');
    await fireHours('2027-03-09T00:00:00Z', '2027-03-12T00:00:00Z', ['bills']);

    // The bills trigger fires at ten past every UTC hour: 09:40 in Kolkata, 09:55 in Kathmandu.
    expect(sentLocal(KOLKATA, 'bills')).toEqual([
      '2027-03-09T09:40',
      '2027-03-10T09:40',
      '2027-03-11T09:40',
    ]);
    expect(sentLocal(KATHMANDU, 'bills')).toEqual([
      '2027-03-09T09:55',
      '2027-03-10T09:55',
      '2027-03-11T09:55',
    ]);
    expect(sentUtc(KATHMANDU, 'bills')[0]).toBe('2027-03-09T04:10:00.000Z');
    expect(dueWords(KOLKATA)).toEqual(['In 5 days', 'In 4 days', 'In 3 days']);
    expect(dueWords(KATHMANDU)).toEqual(['In 5 days', 'In 4 days', 'In 3 days']);
  });

  it('reaches Kiritimati (+14) and Pago Pago (-11) once on each of their own days', async () => {
    await billDueOn('2027-03-14');
    await fireHours('2027-03-09T00:00:00Z', '2027-03-12T00:00:00Z', ['bills']);

    // Kiritimati's 09:00 is 19:00 UTC the day before; Pago Pago's is 20:00 UTC the same day.
    expect(sentUtc(KIRITIMATI, 'bills')).toEqual([
      '2027-03-09T19:10:00.000Z',
      '2027-03-10T19:10:00.000Z',
      '2027-03-11T19:10:00.000Z',
    ]);
    expect(sentLocal(KIRITIMATI, 'bills')).toEqual([
      '2027-03-10T09:10',
      '2027-03-11T09:10',
      '2027-03-12T09:10',
    ]);
    expect(dueWords(KIRITIMATI)).toEqual(['In 4 days', 'In 3 days', 'In 2 days']);

    expect(sentUtc(PAGO_PAGO, 'bills')).toEqual([
      '2027-03-09T20:10:00.000Z',
      '2027-03-10T20:10:00.000Z',
      '2027-03-11T20:10:00.000Z',
    ]);
    expect(sentLocal(PAGO_PAGO, 'bills')).toEqual([
      '2027-03-09T09:10',
      '2027-03-10T09:10',
      '2027-03-11T09:10',
    ]);
    expect(dueWords(PAGO_PAGO)).toEqual(['In 5 days', 'In 4 days', 'In 3 days']);
  });

  it('reaches a person whose app never sent a zone at 09:00 UTC', async () => {
    await billDueOn('2027-03-14');
    await fireHours('2027-03-09T00:00:00Z', '2027-03-12T00:00:00Z', ['bills']);

    expect(sentUtc(NOWHERE, 'bills')).toEqual([
      '2027-03-09T09:10:00.000Z',
      '2027-03-10T09:10:00.000Z',
      '2027-03-11T09:10:00.000Z',
    ]);
    expect(dueWords(NOWHERE)).toEqual(['In 5 days', 'In 4 days', 'In 3 days']);
  });

  it('sends nothing new when an hour is fired again, on time or late', async () => {
    await billDueOn('2027-03-14');
    await fireHours('2027-03-09T00:00:00Z', '2027-03-10T00:00:00Z', ['bills']);
    const once = mailed.length;
    expect(once).toBe(PEOPLE.length);

    // The same events again, and again run 50 minutes after they were scheduled for.
    await fireHours('2027-03-09T00:00:00Z', '2027-03-10T00:00:00Z', ['bills']);
    await fireHours('2027-03-09T00:00:00Z', '2027-03-10T00:00:00Z', ['bills'], 50 * 60_000);
    expect(mailed.length).toBe(once);
  });

  it('keys each mail on the person’s date', async () => {
    await billDueOn('2027-03-14');
    await fireHours('2027-03-09T00:00:00Z', '2027-03-10T00:00:00Z', ['bills']);
    // Kiritimati's mail went at 19:10 UTC on the 9th, on its 10th.
    expect(await dedupKeys(KIRITIMATI, 'bills:')).toEqual(['bills:2027-03-10']);
    expect(await dedupKeys(PAGO_PAGO, 'bills:')).toEqual(['bills:2027-03-09']);
  });
});

describe('the budget alert, at 09:00 on the person’s Monday', () => {
  it('goes once, on each person’s own Monday, keyed on that date', async () => {
    await marchFoodBudget();
    // Saturday 6 to Wednesday 10 March 2027; the Monday is the 8th.
    await fireHours('2027-03-06T00:00:00Z', '2027-03-10T00:00:00Z', ['budget']);

    expect(sentLocal(KOLKATA, 'budget')).toEqual(['2027-03-08T09:50']);
    expect(sentLocal(KATHMANDU, 'budget')).toEqual(['2027-03-08T09:05']);
    expect(sentLocal(KIRITIMATI, 'budget')).toEqual(['2027-03-08T09:20']);
    expect(sentLocal(PAGO_PAGO, 'budget')).toEqual(['2027-03-08T09:20']);
    expect(sentUtc(NOWHERE, 'budget')).toEqual(['2027-03-08T09:20:00.000Z']);
    // Kiritimati's Monday 09:20 is Sunday 19:20 UTC: the key is its date, not UTC's.
    expect(sentUtc(KIRITIMATI, 'budget')).toEqual(['2027-03-07T19:20:00.000Z']);
    for (const person of PEOPLE) {
      expect(await dedupKeys(person, 'budget:'), String(person)).toEqual(['budget:2027-03-08']);
    }

    await fireHours('2027-03-06T00:00:00Z', '2027-03-10T00:00:00Z', ['budget']);
    expect(mailed.filter((m) => m.kind === 'budget')).toHaveLength(PEOPLE.length);
  });
});

describe('the spending report, at 09:00 on the person’s 1st and 15th', () => {
  it('goes once on each person’s own 1st and 15th, keyed on their half-month', async () => {
    await marchFoodBudget('2027-02-20');
    await fireHours('2027-02-27T00:00:00Z', '2027-03-03T00:00:00Z', ['report']);
    await fireHours('2027-03-13T00:00:00Z', '2027-03-17T00:00:00Z', ['report']);

    expect(sentLocal(KOLKATA, 'report')).toEqual(['2027-03-01T09:10', '2027-03-15T09:10']);
    expect(sentLocal(KATHMANDU, 'report')).toEqual(['2027-03-01T09:25', '2027-03-15T09:25']);
    expect(sentUtc(KIRITIMATI, 'report')).toEqual([
      '2027-02-28T19:40:00.000Z',
      '2027-03-14T19:40:00.000Z',
    ]);
    expect(sentUtc(PAGO_PAGO, 'report')).toEqual([
      '2027-03-01T20:40:00.000Z',
      '2027-03-15T20:40:00.000Z',
    ]);
    expect(sentUtc(NOWHERE, 'report')).toEqual([
      '2027-03-01T09:40:00.000Z',
      '2027-03-15T09:40:00.000Z',
    ]);
    for (const person of PEOPLE) {
      expect(mailsTo(person, 'report').map((m) => m.subject)).toEqual([
        'Your spending report, 2027-02-01 to 2027-03-01',
        'Your spending report, 2027-02-15 to 2027-03-15',
      ]);
      expect(await dedupKeys(person, 'report:')).toEqual([
        'report:2027-03-H1',
        'report:2027-03-H2',
      ]);
    }

    await fireHours('2027-03-13T00:00:00Z', '2027-03-17T00:00:00Z', ['report']);
    expect(mailed.filter((m) => m.kind === 'report')).toHaveLength(2 * PEOPLE.length);
  });
});

describe('every mail, on the person’s clock', () => {
  it('goes in the 09:00 hour only: never between 21:00 and 08:00', async () => {
    await billDueOn('2027-03-09');
    await marchFoodBudget('2027-03-01');
    // Two UTC days around Monday 1 March, every trigger.
    await fireHours('2027-02-28T00:00:00Z', '2027-03-02T12:00:00Z');

    const kinds = new Set(mailed.map((m) => m.kind));
    expect([...kinds].sort()).toEqual(['bills', 'budget', 'report']);
    for (const m of mailed) {
      const person = PEOPLE.find((p) => emailOf(p) === m.to)!;
      expect(localTime(person, m.at).slice(11, 13), `${m.kind} to ${person}`).toBe('09');
    }
  });
});

describe('the week-one mail, at 09:00 on the person’s clock', () => {
  beforeEach(async () => {
    // Confirmed at 12:00 UTC on 9 March 2027, nothing imported: the day-2 mail is due from 12:00
    // UTC on the 11th.
    const statements: D1PreparedStatement[] = [];
    for (const [person, zone] of [
      [NEW_KOLKATA, 'Asia/Kolkata'],
      [NEW_NOWHERE, null],
    ] as const) {
      statements.push(
        env.DB.prepare(
          "INSERT INTO users (id, email, auth_provider, token_version, plan, email_verified, time_zone) VALUES (?, ?, 'password', 1, 'free', 1, ?)"
        ).bind(person, emailOf(person), zone),
        env.DB.prepare(
          "INSERT INTO reminder_dedup (user_id, dedup_key, sent_at) VALUES (?, 'welcome', '2027-03-09 12:00:00')"
        ).bind(person)
      );
    }
    await env.DB.batch(statements);
  });

  it('sends day 2 in the first 09:00 hour it is due, once', async () => {
    await fireHours('2027-03-11T00:00:00Z', '2027-03-14T00:00:00Z', ['weekOne']);
    await fireHours('2027-03-11T00:00:00Z', '2027-03-14T00:00:00Z', ['weekOne']);

    // 03:30 UTC on the 12th is 09:00 in Kolkata; 09:30 UTC on the 11th was before it was due.
    expect(
      mailed.filter((m) => m.to === emailOf(NEW_KOLKATA)).map((m) => new Date(m.at).toISOString())
    ).toEqual(['2027-03-12T03:30:00.000Z']);
    expect(
      mailed.filter((m) => m.to === emailOf(NEW_NOWHERE)).map((m) => new Date(m.at).toISOString())
    ).toEqual(['2027-03-12T09:30:00.000Z']);
  });

  it('sends nothing on a trigger that is not its own', async () => {
    for (const name of ['bills', 'budget', 'report'] as const) {
      await fireScheduled(MAIL_TRIGGERS[name].cron, Date.parse('2027-03-12T03:30:00Z'));
    }
    expect(mailed.filter((m) => m.kind === 'day2')).toEqual([]);
  });
});
