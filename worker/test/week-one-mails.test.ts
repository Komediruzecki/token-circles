/**
 * The week-one mails (weekOne.ts): day 2 only while nothing is imported, day 7 only after an
 * import, each inside its window of days after the address was confirmed, neither twice, to every
 * confirmed account whatever its plan, and to none that stopped them or existed before them.
 *
 * Day 0 is the account's Welcome claim (reminder_dedup 'welcome'), seeded here with the sent_at
 * each case needs. The clock is a fixed instant years ahead, so no other test file's account,
 * whose claim carries the real time, ever falls in a window. It is 09:30 UTC, the 09:00 hour on the
 * clock of an account with no zone, which the run sends to (src/mailHour.ts).
 */
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renderWeekOneDay2, renderWeekOneDay7, renderWelcome } from '../src/emailTemplates';
import { runWeekOneMails, WEEK_ONE, WEEK_ONE_CRON } from '../src/weekOne';
import { FAKE_SENDER_TEXT, FAKE_SENDER_VARS, fakeSenderIn } from './helpers/fake-sender';
import { offOrigins } from './helpers/mail-links';

const NOW = new Date('2030-06-15T09:30:00Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FIRST_ID = 97100;

/** An instant as SQLite writes it. */
const sqlite = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
}

const realFetch = globalThis.fetch;
let mails: Mail[] = [];
/** How Resend answers: a status, or 'throw' for a network failure. */
let resend: number | 'throw' = 200;
/** Every request made to Resend for an account of this file, taken or not. */
let attempts = 0;
/** Runs while Resend takes a mail, before it answers: a change landing mid-run. */
let whileSending: ((to: string) => Promise<void>) | null = null;
let nextId = FIRST_ID;
const mine: number[] = [];
/** Each account's one category, which its entries are filed under unless a row says otherwise. */
const categoryOf = new Map<number, number>();

async function removeAccounts(): Promise<void> {
  if (mine.length === 0) return;
  const ids = mine.join(', ');
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM transactions WHERE profile_id IN (${ids})`),
    env.DB.prepare(`DELETE FROM bills WHERE profile_id IN (${ids})`),
    env.DB.prepare(`DELETE FROM loans WHERE profile_id IN (${ids})`),
    env.DB.prepare(`DELETE FROM categories WHERE profile_id IN (${ids})`),
    env.DB.prepare(`DELETE FROM reminder_dedup WHERE user_id IN (${ids})`),
    env.DB.prepare(`DELETE FROM reminder_sends WHERE user_id IN (${ids})`),
    env.DB.prepare(`DELETE FROM profiles WHERE id IN (${ids})`),
    env.DB.prepare(`DELETE FROM users WHERE id IN (${ids})`),
  ]);
  mine.length = 0;
  categoryOf.clear();
}

interface AccountOptions {
  /** How long before NOW the address was confirmed; null for no Welcome claim at all. */
  confirmedAgo?: number | null;
  plan?: string;
  provider?: 'password' | 'google';
  verified?: 0 | 1;
  unsubscribed?: 0 | 1;
  weekOne?: 0 | 1;
}

/** A new account with one profile of the same id, confirmed `confirmedAgo` before NOW. */
async function account(opts: AccountOptions = {}): Promise<{ id: number; email: string }> {
  const id = nextId++;
  mine.push(id);
  const email = `week-one-${id}@example.com`;
  const provider = opts.provider ?? 'password';
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO users (id, email, password_hash, auth_provider, provider_id, email_verified,
                          token_version, plan, notifications_unsubscribed, week_one_mails)
       VALUES (?, ?, 'pbkdf2$100000$x$y', ?, ?, ?, 1, ?, ?, ?)`
    ).bind(
      id,
      email,
      provider,
      provider === 'google' ? `google-sub-${id}` : null,
      opts.verified ?? 1,
      opts.plan ?? 'free',
      opts.unsubscribed ?? 0,
      opts.weekOne ?? 1
    ),
    env.DB.prepare('INSERT INTO profiles (id, user_id, name) VALUES (?, ?, ?)').bind(
      id,
      id,
      `Week one ${id}`
    ),
  ]);
  categoryOf.set(id, await category(id));
  const ago = opts.confirmedAgo === undefined ? 2 * DAY : opts.confirmedAgo;
  if (ago !== null) {
    await env.DB.prepare(
      "INSERT INTO reminder_dedup (user_id, dedup_key, sent_at) VALUES (?, 'welcome', ?)"
    )
      .bind(id, sqlite(NOW.getTime() - ago))
      .run();
  }
  return { id, email };
}

interface Tx {
  date: string;
  amount?: number;
  type?: string;
  imported?: boolean;
  categoryId?: number | null;
  /** How long before NOW the row was written; by default, long before. */
  createdAgo?: number;
}

/** A category of the profile's, by its id. */
async function category(profileId: number): Promise<number> {
  const made = await env.DB.prepare(
    "INSERT INTO categories (name, type, profile_id) VALUES ('Sample groceries', 'expense', ?)"
  )
    .bind(profileId)
    .run();
  return Number(made.meta.last_row_id);
}

async function transactions(profileId: number, rows: Tx[]): Promise<void> {
  // A profile added beside an account's own gets a category on its first entries.
  if (!categoryOf.has(profileId)) categoryOf.set(profileId, await category(profileId));
  await env.DB.batch(
    rows.map((row) =>
      env.DB.prepare(
        `INSERT INTO transactions (description, amount, date, type, category_id, currency, profile_id, import_id, created_at)
         VALUES ('Sample entry', ?, ?, ?, ?, 'EUR', ?, ?, ?)`
      ).bind(
        row.amount ?? 12.5,
        row.date,
        row.type ?? 'expense',
        row.categoryId === undefined ? categoryOf.get(profileId)! : row.categoryId,
        profileId,
        row.imported === false ? null : 'import-sample',
        sqlite(NOW.getTime() - (row.createdAgo ?? 400 * DAY))
      )
    )
  );
}

const imported = (id: number) => transactions(id, [{ date: '2030-05-02' }]);

const run = (now = NOW, limit?: number) => runWeekOneMails(WEEK_ONE_CRON, env, now, limit);

const mailsTo = (email: string) => mails.filter((m) => m.to === email);

const claimed = async (id: number, key: string) =>
  (await env.DB.prepare('SELECT 1 FROM reminder_dedup WHERE user_id = ? AND dedup_key = ?')
    .bind(id, key)
    .first()) !== null;

beforeEach(async () => {
  await removeAccounts();
  (env as unknown as Record<string, string>).RESEND_API_KEY = 'rk_test';
  mails = [];
  resend = 200;
  attempts = 0;
  whileSending = null;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('api.resend.com')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as Mail;
      if (!String(body.to).startsWith('week-one-')) {
        return new Response('{"id":"re_other"}', {
          headers: { 'Content-Type': 'application/json' },
        });
      }
      attempts += 1;
      if (resend === 'throw') throw new Error('network down');
      if (resend !== 200) return new Response('{"message":"no"}', { status: resend });
      mails.push(body);
      await whileSending?.(body.to);
      return new Response('{"id":"re_1"}', { headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(input as RequestInfo, init);
  }) as typeof fetch;
});

afterEach(async () => {
  globalThis.fetch = realFetch;
  delete (env as unknown as Record<string, string>).RESEND_API_KEY;
  await removeAccounts();
});

describe('day 2', () => {
  it('goes to a confirmed Free account two days after it confirmed, with nothing imported', async () => {
    const a = await account({ plan: 'free', confirmedAgo: 2 * DAY });
    await run();

    const [mail, ...rest] = mailsTo(a.email);
    expect(rest).toHaveLength(0);
    expect(mail!.subject).toBe('How to get a year of statements out of your bank');
    expect(await claimed(a.id, WEEK_ONE.day2.key)).toBe(true);
    // Not a reminder: nothing counts against a plan's monthly reminders.
    const sends = await env.DB.prepare('SELECT 1 FROM reminder_sends WHERE user_id = ?')
      .bind(a.id)
      .first();
    expect(sends).toBeNull();
  });

  it('carries its own stop link, in the footer and as one-click headers', async () => {
    const a = await account();
    await run();

    const [mail] = mailsTo(a.email);
    const token = (await env.DB.prepare('SELECT unsubscribe_token FROM users WHERE id = ?')
      .bind(a.id)
      .first<{ unsubscribe_token: string }>())!.unsubscribe_token;
    const stop = `http://localhost:8787/api/notifications/unsubscribe?token=${token}&list=week-one`;
    expect(mail!.headers).toEqual({
      'List-Unsubscribe': `<${stop}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
    expect(mail!.text).toContain(`Stop first-week mails: ${stop}`);
    expect(mail!.html).toContain(stop.replace('&', '&amp;'));
  });

  it("offers each bank's steps as the quieter second button, on the about site's article", async () => {
    const a = await account();
    await run();

    const [mail] = mailsTo(a.email);
    // The address comes from the app's one list of articles (shared/articles.ts).
    const steps = 'https://about.tokencircles.com/articles/getting-a-year-out-of-your-bank/';
    expect(mail!.html).toMatch(
      /<a class="tc-btn" href="[^"]+\/#import\/bank"[^>]*>Import statements<\/a>/
    );
    // The mail is about a year from the bank: its button and its picture open the Bank imports
    // tab (review M4), not the page's first tab, Google Sheets.
    expect(mail!.text).toContain('Import statements: http://localhost:3800/#import/bank');
    expect(mail!.html).toMatch(/<a href="[^"]+\/#import\/bank" style="display:block">/);
    const second = /<a class="tc-btn2" href="([^"]+)"[^>]*>([^<]+)<\/a>/.exec(mail!.html);
    expect(second?.slice(1)).toEqual([steps, 'Steps for your bank']);
    expect(mail!.text).toContain(`Steps for your bank: ${steps}`);
  });

  it('goes to a paid account the same way', async () => {
    const a = await account({ plan: 'advanced' });
    await run();
    expect(mailsTo(a.email)).toHaveLength(1);
  });

  it('never goes once anything is imported, in any profile', async () => {
    const a = await account();
    await imported(a.id);
    const b = await account();
    await env.DB.prepare('INSERT INTO profiles (id, user_id, name) VALUES (?, ?, ?)')
      .bind(b.id + 50, b.id, `Second ${b.id}`)
      .run();
    mine.push(b.id + 50);
    await imported(b.id + 50);
    await run();

    expect(mailsTo(a.email)).toHaveLength(0);
    expect(mailsTo(b.email)).toHaveLength(0);
    expect(await claimed(a.id, WEEK_ONE.day2.key)).toBe(false);
  });

  it('still goes when the only entries were typed in by hand', async () => {
    const a = await account();
    await transactions(a.id, [{ date: '2030-06-01', imported: false }]);
    await run();
    expect(mailsTo(a.email)).toHaveLength(1);
  });

  it('waits a full two days, and gives up after five', async () => {
    const early = await account({ confirmedAgo: 2 * DAY - 60_000 });
    const late = await account({ confirmedAgo: 5 * DAY });
    const lastChance = await account({ confirmedAgo: 5 * DAY - 60_000 });
    await run();

    expect(mailsTo(early.email)).toHaveLength(0);
    expect(mailsTo(late.email)).toHaveLength(0);
    expect(mailsTo(lastChance.email)).toHaveLength(1);
  });
});

describe('day 7', () => {
  it('goes a week after confirming, once something is imported', async () => {
    const a = await account({ confirmedAgo: 7 * DAY });
    await imported(a.id);
    await run();

    const [mail, ...rest] = mailsTo(a.email);
    expect(rest).toHaveLength(0);
    expect(mail!.subject).toBe('Your first week in Token Circles');
    expect(mail!.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(await claimed(a.id, WEEK_ONE.day7.key)).toBe(true);
  });

  it('never goes without an import, and day 2 does not either by then', async () => {
    const a = await account({ confirmedAgo: 7 * DAY });
    await transactions(a.id, [{ date: '2030-06-01', imported: false }]);
    await run();
    expect(mailsTo(a.email)).toHaveLength(0);
  });

  it('waits the full week, and gives up after ten days', async () => {
    const early = await account({ confirmedAgo: 7 * DAY - 60_000 });
    const late = await account({ confirmedAgo: 10 * DAY });
    const lastChance = await account({ confirmedAgo: 10 * DAY - 60_000 });
    for (const a of [early, late, lastChance]) await imported(a.id);
    await run();

    expect(mailsTo(early.email)).toHaveLength(0);
    expect(mailsTo(late.email)).toHaveLength(0);
    expect(mailsTo(lastChance.email)).toHaveLength(1);
  });

  it('says what the week found in counts, from the imports, and never an amount', async () => {
    const a = await account({ confirmedAgo: 7 * DAY });
    await transactions(a.id, [
      { date: '2030-04-03', amount: 4321.98 },
      { date: '2030-04-09', amount: 8765.43 },
      { date: '2030-04-21', amount: 1234.56, categoryId: null },
      { date: '2030-05-02', amount: 2468.13 },
      { date: '2030-05-11', amount: 1357.91, type: 'income' },
      { date: '2030-05-19', amount: 9753.12, type: 'transfer', categoryId: null },
      { date: '2030-06-01', amount: 3141.59, imported: false },
    ]);
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO bills (profile_id, name, amount, frequency, due_date, is_active, type) VALUES (?, 'Sample stream', 9876.54, 'monthly', '2030-06-20', 1, 'subscription')"
      ).bind(a.id),
      env.DB.prepare(
        "INSERT INTO bills (profile_id, name, amount, frequency, due_date, is_active, type) VALUES (?, 'Sample old', 11, 'monthly', '2030-06-20', 0, 'bill')"
      ).bind(a.id),
      env.DB.prepare(
        "INSERT INTO bills (profile_id, name, amount, frequency, due_date, is_active, type) VALUES (?, 'Sample rent', 7654.32, 'monthly', '2030-06-02', 1, 'bill')"
      ).bind(a.id),
    ]);
    await run();

    const [mail] = mailsTo(a.email);
    // The stop link's token is random hex, which could hold any four digits.
    const token = (await env.DB.prepare('SELECT unsubscribe_token FROM users WHERE id = ?')
      .bind(a.id)
      .first<{ unsubscribe_token: string }>())!.unsubscribe_token;
    const parts = [mail!.subject, mail!.html, mail!.text].map((part) => part.replaceAll(token, ''));
    // Six came in by an import; April and May hold three each, June one.
    expect(mail!.text).toContain('Entries imported: 6');
    expect(mail!.text).toContain('Months tracked: 2 of 12');
    // One count in one word for both kinds on Bills, as setup's done step and Bills say it
    // (review M12): a paused one is not tracked.
    expect(mail!.text).toContain('Regular payments on Bills: 2');
    expect(mail!.text).not.toMatch(/Subscriptions you track|Bills you track/);
    // One of the six entries that take a category has none: the transfer does not count.
    expect(mail!.text).toContain('Entries without a category: 1');
    expect(mail!.text).toContain('Import the rest of your year');
    expect(mail!.text).toContain('2 of 12 months tracked.');
    expect(mail!.text).toContain('Open Import: http://localhost:3800/#import/bank');
    for (const part of parts) {
      for (const amount of ['4321', '4,321', '8765', '8,765', '1234', '1,234', '2468', '1357']) {
        expect(part).not.toContain(amount);
      }
      for (const amount of ['9753', '3141', '9876', '9,876', '7654', '7,654']) {
        expect(part).not.toContain(amount);
      }
      expect(part).not.toMatch(/[€$£]|EUR/);
    }
  });

  it("counts the year's months up to the account holder's today, not UTC's", async () => {
    // Kiritimati's 09:30 on 1 July is 19:30 UTC on 30 June: the window there is July and the
    // twelve months before it, from July 2029. On UTC's date it would run from June 2029 and take
    // June 2029 in.
    const late = new Date('2030-06-30T19:30:00Z');
    const a = await account({ confirmedAgo: NOW.getTime() - (late.getTime() - 7 * DAY) });
    await env.DB.prepare("UPDATE users SET time_zone = 'Pacific/Kiritimati' WHERE id = ?")
      .bind(a.id)
      .run();
    await transactions(a.id, [
      { date: '2029-06-04' },
      { date: '2029-06-12' },
      { date: '2029-06-20' },
      { date: '2029-07-03' },
      { date: '2029-07-11' },
      { date: '2029-07-19' },
      { date: '2030-06-03' },
      { date: '2030-06-11' },
      { date: '2030-06-19' },
    ]);
    await run(late);

    expect(mailsTo(a.email)[0]!.text).toContain('Months tracked: 2 of 12');
  });

  it('reads the profile that holds the most imports', async () => {
    const a = await account({ confirmedAgo: 7 * DAY });
    const other = a.id + 50;
    await env.DB.prepare('INSERT INTO profiles (id, user_id, name) VALUES (?, ?, ?)')
      .bind(other, a.id, `Second ${a.id}`)
      .run();
    mine.push(other);
    await imported(a.id);
    await transactions(other, [
      { date: '2030-03-01' },
      { date: '2030-03-02' },
      { date: '2030-03-03' },
    ]);
    await run();
    expect(mailsTo(a.email)[0]!.text).toContain('Entries imported: 3');
  });
});

describe('neither twice', () => {
  it('sends each once, however often the job runs', async () => {
    const a = await account({ confirmedAgo: 2 * DAY });
    await run();
    await run();
    await run(new Date(NOW.getTime() + DAY));
    await Promise.all([
      run(new Date(NOW.getTime() + 2 * DAY)),
      run(new Date(NOW.getTime() + 2 * DAY)),
    ]);
    expect(mailsTo(a.email)).toHaveLength(1);
  });

  it('sends day 2 and then day 7 to an account that imports in between', async () => {
    const a = await account({ confirmedAgo: 2 * DAY });
    await run();
    await imported(a.id);
    await run(new Date(NOW.getTime() + 5 * DAY));
    await run(new Date(NOW.getTime() + 6 * DAY));
    expect(mailsTo(a.email).map((m) => m.subject)).toEqual([
      'How to get a year of statements out of your bank',
      'Your first week in Token Circles',
    ]);
  });

  it('only on the daily cron', async () => {
    const a = await account();
    await runWeekOneMails('0 9 * * 1', env, NOW);
    expect(mailsTo(a.email)).toHaveLength(0);
  });
});

describe('who gets none', () => {
  it('an account that unsubscribed from every mail', async () => {
    const a = await account({ unsubscribed: 1 });
    const b = await account({ unsubscribed: 1, confirmedAgo: 7 * DAY });
    await imported(b.id);
    await run();
    expect(mailsTo(a.email)).toHaveLength(0);
    expect(mailsTo(b.email)).toHaveLength(0);
  });

  it('an account that switched them off', async () => {
    const a = await account({ weekOne: 0 });
    const b = await account({ weekOne: 0, confirmedAgo: 7 * DAY });
    await imported(b.id);
    await run();
    expect(mailsTo(a.email)).toHaveLength(0);
    expect(mailsTo(b.email)).toHaveLength(0);
  });

  it('a password account still waiting for its confirm link', async () => {
    const a = await account({ verified: 0 });
    await run();
    expect(mailsTo(a.email)).toHaveLength(0);
  });

  it('an account with no Welcome claim, so no day it confirmed', async () => {
    const a = await account({ provider: 'google', verified: 0, confirmedAgo: null });
    await run();
    expect(mailsTo(a.email)).toHaveLength(0);
  });

  it('an account that existed before migration 0040', async () => {
    const before = await account({ confirmedAgo: 2 * DAY });
    const beforeImported = await account({ confirmedAgo: 7 * DAY });
    await imported(beforeImported.id);

    // The migration, run as the deploy runs it. It marks every account there is, so the rows it
    // adds for other test files' accounts are taken out again.
    const marked = async () =>
      new Set(
        (
          await env.DB.prepare(
            "SELECT user_id || ':' || dedup_key AS row FROM reminder_dedup WHERE dedup_key LIKE 'week-one:%'"
          ).all<{ row: string }>()
        ).results.map((r) => r.row)
      );
    const was = await marked();
    const migration = env.TEST_MIGRATIONS.find((m) => m.name.startsWith('0040_'));
    expect(migration, 'migration 0040').toBeDefined();
    for (const query of migration!.queries) await env.DB.prepare(query).run();
    for (const row of await marked()) {
      const [id, ...key] = row.split(':');
      if (!was.has(row) && !mine.includes(Number(id))) {
        await env.DB.prepare('DELETE FROM reminder_dedup WHERE user_id = ? AND dedup_key = ?')
          .bind(Number(id), key.join(':'))
          .run();
      }
    }
    const after = await account({ confirmedAgo: 2 * DAY });

    await run();
    expect(mailsTo(before.email)).toHaveLength(0);
    expect(mailsTo(beforeImported.email)).toHaveLength(0);
    expect(mailsTo(after.email)).toHaveLength(1);
  });
});

describe('when Resend does not take a mail', () => {
  it('gives the claim back on a refusal, and stops the run on a 429', async () => {
    const first = await account({ confirmedAgo: 3.5 * DAY });
    const second = await account({ confirmedAgo: 3 * DAY });
    resend = 429;
    expect(await run()).toEqual({ day2: 0, day7: 0 });
    // The first refusal ends the run: the second account is not tried.
    expect(attempts).toBe(1);
    expect(await claimed(first.id, WEEK_ONE.day2.key)).toBe(false);
    expect(await claimed(second.id, WEEK_ONE.day2.key)).toBe(false);

    // The rest go in the next day's 09:00 hour.
    resend = 200;
    await run(new Date(NOW.getTime() + DAY));
    expect(mailsTo(first.email)).toHaveLength(1);
    expect(mailsTo(second.email)).toHaveLength(1);
  });

  it('keeps the claim when the mail may have gone: a 5xx or a network failure', async () => {
    const a = await account({ confirmedAgo: 2 * DAY });
    const b = await account({ confirmedAgo: 2 * DAY });
    resend = 500;
    await run(NOW, 1);
    resend = 'throw';
    await run(NOW, 1);
    expect(await claimed(a.id, WEEK_ONE.day2.key)).toBe(true);
    expect(await claimed(b.id, WEEK_ONE.day2.key)).toBe(true);

    resend = 200;
    await run(new Date(NOW.getTime() + DAY));
    expect(mails).toHaveLength(0);
  });
});

describe('the batch', () => {
  it('sends at most the limit a run, oldest first, and the rest next time', async () => {
    const oldest = await account({ confirmedAgo: 4 * DAY });
    const middle = await account({ confirmedAgo: 3 * DAY });
    const newest = await account({ confirmedAgo: 2 * DAY });
    expect(await run(NOW, 2)).toEqual({ day2: 2, day7: 0 });
    expect(mails.map((m) => m.to)).toEqual([oldest.email, middle.email]);
    await run(new Date(NOW.getTime() + DAY), 2);
    expect(mailsTo(newest.email)).toHaveLength(1);
  });
});

describe('the day-2 mail itself', () => {
  // Review M14: the welcome and day 2 said the same two YNAB sentences word for word. The welcome
  // names the file that imports (a register export, not the plan file beside it in the same
  // download); day 2 is about getting a year out of a bank.
  it('leaves the YNAB file to the welcome, which names it', () => {
    const { html, text } = renderWeekOneDay2();
    expect(text).toMatch(/Sparkasse import as they are\. Any other CSV or Excel file works/);
    expect(html + text).not.toContain('YNAB');
    expect(renderWelcome().text).toContain(
      'So does the Register file in a YNAB plan export, with its accounts and transfers.'
    );
  });
});

describe("the links in the first-week mails, on this deployment's origins", () => {
  // The wordmark, "Open the app", the footer and the bank article pointed at production from dev
  // and from a self-hosted Worker (A20). The app and the API are wrangler.jsonc's local vars.
  const ABOUT = 'https://about.example.test';
  const vars = env as unknown as Record<string, string | undefined>;
  afterEach(() => {
    delete vars.ABOUT_ORIGIN;
  });

  it('day 2 and day 7 link only to the app, the about site and the API they are sent from', async () => {
    vars.ABOUT_ORIGIN = ABOUT;
    const day2 = await account({ confirmedAgo: 3 * DAY });
    const day7 = await account({ confirmedAgo: 7 * DAY });
    await imported(day7.id);
    await run();
    const origins = [vars.CORS_ORIGIN!, ABOUT, vars.API_PUBLIC_ORIGIN!];
    for (const a of [day2, day7]) {
      const [mail] = mailsTo(a.email);
      expect(mail).toBeDefined();
      expect(offOrigins(mail!, origins)).toEqual([]);
      expect(mail!.html).toContain(`href="${ABOUT}/terms"`);
    }
    expect(mailsTo(day2.email)[0]!.html).toContain(
      `href="${ABOUT}/articles/getting-a-year-out-of-your-bank/"`
    );
  });
});

describe("the sender's legal name and postal address in the first-week mails", () => {
  // The deployment's PUBLIC_COMPANY_* vars, made up here, as the deploy passes the real ones.
  const vars = env as unknown as Record<string, string | undefined>;
  afterEach(() => {
    for (const name of Object.keys(FAKE_SENDER_VARS)) delete vars[name];
  });

  it('day 2 and day 7 print them above the reason and the stop link, in the HTML and the text', async () => {
    Object.assign(vars, FAKE_SENDER_VARS);
    const day2 = await account({ confirmedAgo: 3 * DAY });
    const day7 = await account({ confirmedAgo: 7 * DAY });
    await imported(day7.id);
    await run();
    for (const a of [day2, day7]) {
      const [mail] = mailsTo(a.email);
      expect(mail, a.email).toBeDefined();
      expect(fakeSenderIn(mail!)).toEqual({ html: true, text: true });
      // The stop link is still the text twin's last line, the sender above the reason before it.
      const lines = mail!.text.split('\n');
      expect(lines.at(-1)).toMatch(/^Stop first-week mails: \S+list=week-one/);
      expect(lines.at(-2)).toMatch(/^You are getting this because/);
      expect(lines.at(-3)).toBe('');
      expect(lines.slice(-5, -3).join('\n')).toBe(FAKE_SENDER_TEXT);
      expect(lines.at(-6)).toBe('hello@tokencircles.com');
    }
  });
});

describe('the entries without a category the day-7 mail counts', () => {
  it('counts one under a category the profile no longer has, as Transactions lists it', async () => {
    // Before #384 (July 2026), deleting a category left its entries pointing at it.
    const a = await account({ confirmedAgo: 7 * DAY });
    const gone = await category(a.id);
    await env.DB.prepare('DELETE FROM categories WHERE id = ?').bind(gone).run();
    await transactions(a.id, [
      { date: '2030-05-02' },
      { date: '2030-05-03', categoryId: gone },
      { date: '2030-05-04', categoryId: null },
      { date: '2030-05-05', categoryId: gone, type: 'transfer' },
    ]);
    await run();
    expect(mailsTo(a.email)[0]!.text).toContain('Entries without a category: 2');
  });

  it("counts one under another profile's category as without one, as circle 1 does", async () => {
    const a = await account({ confirmedAgo: 7 * DAY });
    const b = await account({ confirmedAgo: 30 * DAY });
    await transactions(a.id, [
      { date: '2030-05-02' },
      { date: '2030-05-03', categoryId: categoryOf.get(b.id)! },
    ]);
    await run();
    expect(mailsTo(a.email)[0]!.text).toContain('Entries without a category: 1');
  });
});

// Review M11: the mail read "Your first import is in." to an account that brought in a year five
// days before, with the A year badge and its first print. It says what came in, in counts the
// Worker can make itself, and the first import only while that is news.
describe('what the day-7 mail says came in', () => {
  /** Three entries in each month from `from`, `n` months on, all imported `createdAgo` before NOW. */
  const months = (from: string, n: number, createdAgo = 5 * DAY): Tx[] => {
    const rows: Tx[] = [];
    let [y, m] = from.split('-').map(Number);
    for (let i = 0; i < n; i++) {
      const month = `${y}-${String(m).padStart(2, '0')}`;
      for (const day of ['02', '12', '22']) rows.push({ date: `${month}-${day}`, createdAgo });
      if (++m > 12) [y, m] = [y + 1, 1];
    }
    return rows;
  };

  it('says a year that came in, with the badge and the print the app shows for it', async () => {
    const a = await account({ confirmedAgo: 7 * DAY });
    await transactions(a.id, months('2029-06', 12));
    await run();
    const [mail] = mailsTo(a.email);
    expect(mail!.text).toContain(
      'You brought in a year: 36 entries, the A year badge and your first print.'
    );
    expect(mail!.text).not.toContain('Your first import is in.');
    expect(mail!.text).toContain('Months tracked: 12 of 12');
  });

  it('says a year without the badge when its twelve months are not in a row', async () => {
    const a = await account({ confirmedAgo: 7 * DAY });
    // June to November, then January to June: twelve of the last thirteen, December missing.
    await transactions(a.id, [...months('2029-06', 6), ...months('2030-01', 6)]);
    await run();
    const [mail] = mailsTo(a.email);
    expect(mail!.text).toContain('You brought in a year: 36 entries.');
    expect(mail!.text).not.toMatch(/badge|print/);
  });

  it('counts no print a month that has not begun would finish', async () => {
    const a = await account({ confirmedAgo: 7 * DAY });
    // June 2029, then August to June: twelve of the last thirteen. July 2030 is put in early: it
    // would make the run from August twelve, but it has not begun.
    await transactions(a.id, [
      ...months('2029-06', 1),
      ...months('2029-08', 11),
      ...months('2030-07', 1),
    ]);
    await run();
    const [mail] = mailsTo(a.email);
    expect(mail!.text).toContain('You brought in a year: 39 entries.');
    expect(mail!.text).not.toMatch(/badge|print/);
  });

  it('says the first import is in while that is news, and not five days on', async () => {
    const recent = await account({ confirmedAgo: 7 * DAY });
    await transactions(recent.id, months('2030-04', 2, DAY));
    const older = await account({ confirmedAgo: 7 * DAY });
    await transactions(older.id, months('2030-04', 2, 5 * DAY));
    await run();
    expect(mailsTo(recent.email)[0]!.text).toContain('Your first import is in.');
    expect(mailsTo(older.email)[0]!.text).not.toContain('Your first import is in.');
    for (const a of [recent, older]) {
      expect(mailsTo(a.email)[0]!.text).toContain(
        'Here is the week in counts; the amounts stay in the app.'
      );
      expect(mailsTo(a.email)[0]!.text).not.toContain('brought in a year');
    }
  });
});

describe('the day-7 mail itself', () => {
  const counts = {
    entriesImported: 1284,
    firstImportNew: false,
    monthsTracked: 12,
    prints: 0,
    bills: 0,
    uncategorised: 0,
  };

  it('names the prints a longer run made, and keeps the year without one', () => {
    expect(renderWeekOneDay7({ counts: { ...counts, prints: 2 }, step: null }).text).toContain(
      'You brought in a year: 1,284 entries, the A year badge and 2 prints.'
    );
    expect(renderWeekOneDay7({ counts, step: null }).text).toContain(
      'You brought in a year: 1,284 entries. Here is the week in counts'
    );
    const short = renderWeekOneDay7({ counts: { ...counts, monthsTracked: 4 }, step: null });
    expect(short.text).toContain('Here is the week in counts; the amounts stay in the app.');
    expect(short.text).not.toMatch(/brought in|first import is in/);
  });

  it('leaves out a count of nothing, and the step when none applies', () => {
    const { text } = renderWeekOneDay7({ counts, step: null });
    expect(text).toContain('Entries imported: 1,284');
    expect(text).toContain('Months tracked: 12 of 12');
    expect(text).not.toMatch(
      /Regular payments|Subscriptions you track|Bills you track|without a category/
    );
    expect(text).not.toContain('One next step');
  });

  // One count of months everywhere (review M8): of the twelve a year needs, as the app counts
  // them. The window is this month and the twelve before it, so a count can reach 13: it never
  // reads "13 of 12", nor "of the last 13" beside the app's "of 12".
  it('counts the months tracked of the twelve a year needs, and no more', () => {
    const mail = renderWeekOneDay7({ counts: { ...counts, monthsTracked: 13 }, step: null });
    expect(mail.text).toContain('Months tracked: 12 of 12');
    expect(mail.html).toContain('12 of 12 months tracked, from 1,284 imported entries.');
    for (const part of [mail.subject, mail.html, mail.text]) {
      expect(part).not.toMatch(/of the last 13|13 of 12/);
    }
    const one = renderWeekOneDay7({ counts: { ...counts, monthsTracked: 1 }, step: null });
    expect(one.html).toContain('1 of 12 months tracked, from 1,284 imported entries.');
  });

  it('says what came in when no month is tracked yet', () => {
    const mail = renderWeekOneDay7({
      counts: { ...counts, monthsTracked: 0, entriesImported: 2 },
      step: null,
    });
    expect(mail.html).toContain('Your first import brought in 2 entries.');
  });
});

describe('a change that lands while a run is under way', () => {
  // The run reads who is due once, then sends one by one. Each claim reads the account again, so a
  // stop or an import that lands after the query and before that account's turn is seen.
  async function dueTwo(): Promise<[{ id: number; email: string }, { id: number; email: string }]> {
    const first = await account({ confirmedAgo: 4 * DAY });
    const second = await account({ confirmedAgo: 3 * DAY });
    return [first, second];
  }

  it('sends nothing to an account that switched them off meanwhile', async () => {
    const [first, second] = await dueTwo();
    whileSending = async (to) => {
      if (to === first.email) {
        await env.DB.prepare('UPDATE users SET week_one_mails = 0 WHERE id = ?')
          .bind(second.id)
          .run();
      }
    };
    await run();
    expect(mails.map((m) => m.to)).toEqual([first.email]);
    expect(await claimed(second.id, WEEK_ONE.day2.key)).toBe(false);
  });

  it('sends nothing to an account that unsubscribed meanwhile', async () => {
    const [first, second] = await dueTwo();
    whileSending = async (to) => {
      if (to === first.email) {
        await env.DB.prepare('UPDATE users SET notifications_unsubscribed = 1 WHERE id = ?')
          .bind(second.id)
          .run();
      }
    };
    await run();
    expect(mails.map((m) => m.to)).toEqual([first.email]);
  });

  it('sends no day 2 to an account that imported meanwhile', async () => {
    const [first, second] = await dueTwo();
    whileSending = async (to) => {
      if (to === first.email) await imported(second.id);
    };
    await run();
    expect(mails.map((m) => m.to)).toEqual([first.email]);
    expect(await claimed(second.id, WEEK_ONE.day2.key)).toBe(false);
  });
});

describe('who the run picks', () => {
  // With room for one, an account the mail cannot go to must not take the place of one it can.
  it('passes over an older account that switched them off or unsubscribed', async () => {
    await account({ confirmedAgo: 4 * DAY, weekOne: 0 });
    await account({ confirmedAgo: 4 * DAY - HOUR, unsubscribed: 1 });
    const due = await account({ confirmedAgo: 3 * DAY });
    expect(await run(NOW, 1)).toEqual({ day2: 1, day7: 0 });
    expect(mails.map((m) => m.to)).toEqual([due.email]);
  });

  it('passes over an older account whose condition does not hold, for each mail', async () => {
    const importedOlder = await account({ confirmedAgo: 4 * DAY });
    await imported(importedOlder.id);
    const day2 = await account({ confirmedAgo: 3 * DAY });
    await account({ confirmedAgo: 9 * DAY });
    const day7 = await account({ confirmedAgo: 8 * DAY });
    await imported(day7.id);
    expect(await run(NOW, 1)).toEqual({ day2: 1, day7: 1 });
    expect(mails.map((m) => m.to)).toEqual([day2.email, day7.email]);
  });
});
