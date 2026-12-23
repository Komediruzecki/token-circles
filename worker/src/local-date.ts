import type { Context, MiddlewareHandler } from 'hono';
import { calendarDateIn, isTimeZone, wallClockIn } from '../../shared/calendarDate';
import { addCalendarMonths } from '../../shared/calendarMonths';
import { HttpError } from './http';
import type { AppEnv } from './index';
import { languageToKeep } from './request-language';

// The person's calendar, for a Worker whose clock is UTC.
//
// workerd runs on UTC whatever the host's zone is, so `new Date().toISOString().slice(0, 10)` and
// `new Date().getMonth()` are the UTC date and month. East of UTC that date is still yesterday for
// the first hours of every local day (00:00-02:00 in CEST); west of UTC it is already tomorrow
// every evening. The app dates what a person enters with their own calendar, so a range that
// ended on the UTC date left today's transactions out of the monthly totals, and a bill marked
// paid at 00:30 was stamped with yesterday.
//
// The app sends its IANA zone on every request (frontend/src/core/apiFetch.ts). The middleware
// keeps it when this runtime knows the zone and ignores it otherwise. A signed-in request without
// a usable one (an API token, the MCP endpoint, a signed upload, an app older than the header)
// reads the zone the person's app last sent (users.time_zone), which the check that let it in has
// already read with the account (fallBackToStoredZone). UTC's calendar only when there is neither.
//
// Not for instants. A timestamp (created_at, an expiry, a rate-limit window) is the same instant
// everywhere and stays `new Date()`.

export const TIME_ZONE_HEADER = 'X-Time-Zone';

const FALLBACK_ZONE = 'UTC';

/** Reads X-Time-Zone once per request into `timeZone`, when it names a zone this runtime knows. */
export const readTimeZone: MiddlewareHandler<AppEnv> = async (c, next) => {
  const sent = c.req.header(TIME_ZONE_HEADER);
  if (isTimeZone(sent)) c.set('timeZone', sent);
  await next();
};

/**
 * For a request that sent no zone this runtime knows: `stored`, the zone the person's app last
 * sent (users.time_zone), as the check that let the request in read it with the account. Called by
 * the session check, the API token check and the signed-upload check. A zone the request sent
 * always wins, and a stored one this runtime does not know is left out.
 */
export function fallBackToStoredZone(c: Context<AppEnv>, stored: string | null | undefined): void {
  if (c.get('timeZone') === undefined && isTimeZone(stored)) c.set('timeZone', stored);
}

/**
 * The zone this request's calendar is in: the one it sent, else the one the person's app last
 * sent, else UTC.
 */
export function requestTimeZone(c: Context<AppEnv>): string {
  return c.get('timeZone') ?? FALLBACK_ZONE;
}

/** The zone a mail to an account is written in: the one its app last sent, else `fallback`. */
export function mailZone(stored: string | null | undefined, fallback: string): string {
  return isTimeZone(stored) ? stored : fallback;
}

/**
 * The zone a mail to an account is written in, for the year in its footer and any date it names:
 * the one that account's app last sent (users.time_zone), else the request's (requestTimeZone). An
 * address with no account, as an invite to someone new, reads the request's.
 */
export async function mailZoneFor(
  c: Context<AppEnv>,
  account: { id?: number | null; email?: string | null }
): Promise<string> {
  const row = account.id
    ? await c.env.DB.prepare('SELECT time_zone FROM users WHERE id = ?')
        .bind(account.id)
        .first<{ time_zone: string | null }>()
    : account.email
      ? await c.env.DB.prepare('SELECT time_zone FROM users WHERE lower(email) = lower(?)')
          .bind(account.email)
          .first<{ time_zone: string | null }>()
      : null;
  return mailZone(row?.time_zone, requestTimeZone(c));
}

/**
 * Keeps the zone and the language the app sent on the caller's user row (users.time_zone, migration
 * 0056, and users.language, 0079), for what has no request to read them from. The crons read each
 * person's date from the zone, for the reminder mails and the week-one mails; the mails will be in
 * the language once they are translated. GET /api/auth/me keeps both on every start of the app, and
 * the bills reads keep them too. A request that names no zone this runtime knows, or no language
 * this Worker has, leaves the stored one as it is. One statement for the two, which writes only
 * when one of them changed.
 */
export async function rememberZoneAndLanguage(c: Context<AppEnv>): Promise<void> {
  const sent = c.req.header(TIME_ZONE_HEADER);
  const zone = isTimeZone(sent) ? sent : null;
  const language = languageToKeep(c);
  const userId = c.get('userId');
  if ((zone === null && language === null) || !userId) return;
  await c.env.DB.prepare(
    `UPDATE users
        SET time_zone = COALESCE(?1, time_zone), language = COALESCE(?2, language)
      WHERE id = ?3
        AND (time_zone IS NOT COALESCE(?1, time_zone) OR language IS NOT COALESCE(?2, language))`
  )
    .bind(zone, language, userId)
    .run();
}

/**
 * The zone of the person who owns profile `profileId`, for work no request asks for (the sheet-sync
 * cron, email-in): the one their app last sent, or UTC when it never sent one.
 */
export async function ownersZone(DB: D1Database, profileId: number): Promise<string> {
  const owner = await DB.prepare(
    'SELECT u.time_zone FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.id = ?'
  )
    .bind(profileId)
    .first<{ time_zone: string | null }>();
  return isTimeZone(owner?.time_zone) ? owner.time_zone : FALLBACK_ZONE;
}

/** Today on the person's calendar, YYYY-MM-DD. */
export function localToday(c: Context<AppEnv>): string {
  return calendarDateIn(requestTimeZone(c));
}

/** This month on the person's calendar, YYYY-MM. */
export function localMonth(c: Context<AppEnv>): string {
  return localToday(c).slice(0, 7);
}

/**
 * The 1st of the first of `months` whole months that end with this one, on the person's calendar,
 * YYYY-MM-DD: 12 in December 2026 is 2026-01-01. `months` as a request sent it, read as parseInt
 * reads it; a 400 when it holds no number at all.
 */
export function localMonthsBack(c: Context<AppEnv>, months: string | number): string {
  const count = parseInt(String(months), 10);
  if (!Number.isInteger(count)) throw new HttpError(400, 'months must be a number of months');
  return addCalendarMonths(`${localMonth(c)}-01`, 1 - count);
}

/**
 * The person's wall clock now, as a Date whose fields hold it. workerd's Date is UTC, so
 * getFullYear(), getMonth() and getDate(), and setMonth()/setDate() arithmetic, all run on the
 * person's calendar, and toISOString().slice(0, 10) is their date. It is a drop-in for the
 * `new Date()` a route used to read "today" or "this month" from.
 *
 * It is the current instant only in UTC. Never store it as a timestamp or compare it with one.
 */
export function localNow(c: Context<AppEnv>): Date {
  return wallClockIn(requestTimeZone(c));
}
