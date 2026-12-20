/**
 * The hour the person-facing mails go out in: 09:00 to 09:59 on the person's own clock, so nobody
 * is woken by one (maff, 20 December 2026). The bills mail, the weekly budget alert, the
 * half-monthly spending report and the week-one mails all keep to it.
 *
 * Cron Triggers fire on UTC. Each mail has an hourly trigger of its own (wrangler.jsonc
 * triggers.crons), at a minute past every UTC hour, and each run sends to the people whose clock
 * reads 09 at the instant its event was scheduled for. Hourly instants are an hour apart and a
 * local 09:00 hour is an hour long, so every local day has exactly one run in it, whatever the
 * zone's offset (:30 and :45 included) and on the days the clocks change, which no zone does in
 * its 09:00 hour (test/mail-hour.test.ts walks a year of them).
 *
 * A run reads the distinct zones stored (users.time_zone, indexed by migration 0065), keeps the
 * ones whose clock is at 09, and selects only the people in those. A person whose app never sent a
 * zone, or sent one this runtime does not know, is on UTC's clock, as zoneOf reads them
 * (reminders.ts).
 *
 * Each mail is in its own trigger and so its own invocation, as the four crons before were: an
 * invocation may make 1,000 D1 queries on Workers Paid, and a person's mails do not share one.
 * Minute 0 is left to the daily job (`0 8 * * *`, sweeps and sheet syncs), so no two triggers
 * ever fall on the same minute.
 */
import type { Env } from './index';
import * as db from './db';
import { calendarDateIn, isTimeZone, wallClockIn } from '../../shared/calendarDate';

/** The hour of the person's clock every person-facing mail goes in: 09:00 to 09:59. */
export const MAIL_HOUR = 9;

/** The hourly trigger of each reminder mail (wrangler.jsonc). The week-one mails': weekOne.ts. */
export const BILLS_CRON = '10 * * * *';
export const BUDGET_CRON = '20 * * * *';
export const REPORT_CRON = '40 * * * *';

/** The daily job: sweeps and sheet syncs (index.ts scheduled, import-sync.ts). Not a mail. */
export const DAILY_CRON = '0 8 * * *';

/** The zone a stored users.time_zone stands for: itself, or UTC for none or an unknown name. */
export const zoneOfStored = (stored: unknown): string => (isTimeZone(stored) ? stored : 'UTC');

/** True when `timeZone`'s clock is in the mail hour at the instant `at`. */
export function inMailHour(timeZone: string, at: Date): boolean {
  return wallClockIn(timeZone, at).getUTCHours() === MAIL_HOUR;
}

/**
 * The people a run sends to, by their stored zone: the stored names whose clock is in the mail
 * hour, and whether people with no zone are (when UTC's is).
 */
export interface MailHourZones {
  stored: string[];
  none: boolean;
}

export const noZones = (z: MailHourZones): boolean => z.stored.length === 0 && !z.none;

/**
 * The stored zones in the mail hour at `at`, from one read of users.time_zone's index. `onDate`
 * keeps only the zones whose date then passes it, such as a Monday for the budget alert.
 */
export async function zonesInMailHour(
  env: Env,
  at: Date,
  onDate: (date: string) => boolean = () => true
): Promise<MailHourZones> {
  const rows = await db.all<{ zone: string }>(
    env.DB,
    'SELECT DISTINCT time_zone AS zone FROM users WHERE time_zone IS NOT NULL'
  );
  const due = (zone: string) => inMailHour(zone, at) && onDate(calendarDateIn(zone, at));
  return {
    stored: rows.map((r) => r.zone).filter((stored) => due(zoneOfStored(stored))),
    none: due('UTC'),
  };
}

/**
 * The SQL condition on a users.time_zone column (`column`, such as `u.time_zone`) that holds for
 * the people in `zones`, and its two parameters. One JSON parameter for the names, as db.inList
 * does, so any number of them fits D1's 100 bound parameters.
 */
export function mailHourSql(
  column: string,
  zones: MailHourZones
): { sql: string; params: unknown[] } {
  return {
    sql: `(${column} IN (SELECT value FROM json_each(?)) OR (? = 1 AND ${column} IS NULL))`,
    params: [JSON.stringify(zones.stored), zones.none ? 1 : 0],
  };
}
