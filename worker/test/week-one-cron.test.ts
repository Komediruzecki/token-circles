/**
 * The week-one mails go out from the Worker's own scheduled handler, on their own trigger
 * (WEEK_ONE_CRON, half past every UTC hour) and on no other: an invocation has a budget of D1
 * queries, and the reminders and the daily job spend from theirs. Each run sends to the accounts
 * in their 09:00 hour (src/mailHour.ts); this account's zone puts the event's instant in it. Both
 * deployed environments declare the trigger in wrangler.jsonc.
 */
import {
  createExecutionContext,
  createScheduledController,
  env,
  waitOnExecutionContext,
} from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import worker, { type Env } from '../src/index';
import { WEEK_ONE_CRON } from '../src/weekOne';
import { BILLS_CRON, BUDGET_CRON, DAILY_CRON, REPORT_CRON } from '../src/mailHour';
import { zoneAtNine } from '../scripts/time-machine';
import { wrangler } from './helpers/wrangler-config';

const ID = 97500;
const EMAIL = 'week-one-cron-97500@example.com';
const realFetch = globalThis.fetch;
let mailed: string[] = [];
/** The instant each test fires at by default, fixed so the zone below holds for all of it. */
let AT = 0;

async function remove(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM reminder_dedup WHERE user_id = ?').bind(ID),
    env.DB.prepare('DELETE FROM profiles WHERE id = ?').bind(ID),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(ID),
  ]);
}

beforeEach(async () => {
  await remove();
  AT = Date.now();
  // A confirmed Free account two days into its first week, with nothing imported: due day 2.
  await env.DB.batch([
    // In the zone where the clock reads 09 now, and so a whole number of days from now.
    env.DB.prepare(
      `INSERT INTO users (id, email, auth_provider, email_verified, token_version, plan, time_zone)
       VALUES (?, ?, 'password', 1, 1, 'free', ?)`
    ).bind(ID, EMAIL, zoneAtNine(AT)),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Week one cron')").bind(
      ID,
      ID
    ),
    env.DB.prepare(
      "INSERT INTO reminder_dedup (user_id, dedup_key, sent_at) VALUES (?, 'welcome', datetime('now', '-2 days', '-1 hour'))"
    ).bind(ID),
  ]);
  (env as unknown as Record<string, string>).RESEND_API_KEY = 'rk_test';
  mailed = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('api.resend.com')) {
      const to = String((JSON.parse(String(init?.body ?? '{}')) as { to: string }).to);
      if (to === EMAIL) mailed.push(to);
      return new Response('{"id":"re_1"}', { headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(input as RequestInfo, init);
  }) as typeof fetch;
});

afterEach(async () => {
  globalThis.fetch = realFetch;
  delete (env as unknown as Record<string, string>).RESEND_API_KEY;
  await remove();
});

/** The Worker's own scheduled handler, run for `cron`, as the event scheduled for `at`. */
async function fire(cron: string, at: number = AT): Promise<void> {
  const ctx = createExecutionContext();
  await worker.scheduled(
    createScheduledController({ cron, scheduledTime: at }),
    env as unknown as Env,
    ctx
  );
  await waitOnExecutionContext(ctx);
}

describe('the week-one trigger', () => {
  it('is half past every UTC hour', () => {
    expect(WEEK_ONE_CRON).toBe('30 * * * *');
  });

  it('sends a due day-2 mail from the scheduled handler', async () => {
    await fire(WEEK_ONE_CRON);
    expect(mailed).toEqual([EMAIL]);
  });

  // The run counts each window from the instant its event was scheduled for, not from the moment
  // the handler happens to run: a late invocation sends what the run on time would have, and a run
  // fired locally for a chosen instant (/cdn-cgi/handler/scheduled?time=) sees that instant.
  it('counts the windows from the time its event was scheduled for', async () => {
    const DAY = 86_400_000;
    // Confirmed an hour ago: not due now, due once two days have passed.
    await env.DB.prepare(
      "UPDATE reminder_dedup SET sent_at = datetime('now', '-1 hour') WHERE user_id = ? AND dedup_key = 'welcome'"
    )
      .bind(ID)
      .run();
    await fire(WEEK_ONE_CRON, AT + 2 * DAY);
    expect(mailed).toEqual([EMAIL]);
  });

  it('sends nothing to an account whose clock is not in its 09:00 hour', async () => {
    await fire(WEEK_ONE_CRON, AT + 3_600_000);
    await fire(WEEK_ONE_CRON, AT - 3_600_000);
    expect(mailed).toEqual([]);
  });

  it('sends nothing for an event scheduled before the mail was due', async () => {
    // Due now (two days and an hour in), but not yet a day before now.
    await fire(WEEK_ONE_CRON, AT - 86_400_000);
    expect(mailed).toEqual([]);
  });

  it('is the only trigger that does', async () => {
    for (const cron of [DAILY_CRON, BILLS_CRON, BUDGET_CRON, REPORT_CRON]) await fire(cron);
    expect(mailed).toEqual([]);
  });

  it('is declared for dev and for prod', () => {
    const config = wrangler();
    for (const name of ['dev', 'prod']) {
      expect(config.env[name]?.triggers?.crons, name).toContain(WEEK_ONE_CRON);
    }
  });
});
