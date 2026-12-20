---
name: calendar-dates
description: The rules for calendar dates in Token Circles, the app, the Worker, its crons and its mails. A calendar date (today, a due date, a month, a day boundary, a reminder, a missed payment) is the person's own date and is never read off UTC. Read BEFORE writing or reviewing anything that makes, parses, compares, counts or shows a date, a month or a day count, in frontend/, worker/ or shared/, including SQL that names 'now'. Each rule here is a shipped bug that came back more than once.
---

# Calendar dates in Token Circles

A calendar date is the date on the person's calendar. At 00:30 in Zagreb it is already the 8th
while UTC is still on the 7th; from 13:00 every day in Pago Pago (UTC-11), UTC is already on
tomorrow; Kiritimati (UTC+14) is a day ahead of UTC for fourteen hours of every UTC day. A date
read off UTC is a day out for most of the world for part of every day, and nobody notices in
review, because the author's clock was on the same day as UTC when they ran it.

Instants are different. `created_at`, `updated_at`, an expiry, a log stamp, the moment a cron
fires: those are UTC ISO timestamps (or D1's `'YYYY-MM-DD HH:MM:SS'`, also UTC) and stay that
way. Shown to a person, an instant is shown in their zone.

`frontend/src/__tests__/calendarDates.test.ts` reads the source of all three folders for the
shapes below and fails on any it does not list. Fix the code. Do not add to its lists to make a
failure go away unless the value really is an instant; say why in the entry.

## The app (frontend/)

The browser's zone is the person's, so the device's local clock is their calendar.

- **Today and this month:** `localToday()` and `localMonth()` from `frontend/src/utils/period.ts`.
  One helper, built from `getFullYear()`, `getMonth()` and `getDate()`. Do not write another.
- **A Date to YYYY-MM-DD:** `isoDate(d)`, the same local getters.
- **An instant to the day it fell on:** `localDayOf(stamp)` from `frontend/src/utils/localDay.ts`.
  `created_at.slice(0, 10)` is the UTC date: an invite sent at 00:30 in Zagreb reads as
  yesterday's.
- **Never** `toISOString().slice(0, 10)`, `.slice(0, 7)` or `.split('T')[0]` for a date. That is
  UTC's date.
- **Never** store `new Date(y, m, d).toISOString()`. Local midnight east of UTC is the evening
  before in UTC, so the stored date is the day before. Store the `YYYY-MM-DD` string.

## Date-only strings stay strings

`'2026-12-20'` is a day, not a moment. Keep it a string, compare it as a string, and do
arithmetic on its year, month and day.

- **Never** `new Date('2026-12-20')` or `Date.parse('2026-12-20')`. A date-only string parses as
  midnight UTC, which west of UTC is the 19th: the renewal orbit put a subscription due on the
  20th on day 19 in Pago Pago.
- To read one: `calendarDay(value)` from `shared/dateFormat.ts` (year, month, day, validated),
  or `parseLocalDate(value)` from `utils/period.ts` when a local Date is really needed.
- To show one: `formatDate(value, style)` from `shared/dateFormat.ts`. To show an instant:
  `formatMoment(value)`.
- **An imported cell that is an instant** with an offset (`2026-12-19T23:30:00Z`) is dated the day
  it falls on in the importing person's zone: `readImportDate(cell, timeZone)` in
  `shared/importDate.ts`. The app passes no zone and reads the device's, which is the person's; the
  Worker passes the request's or the profile owner's (`ImportPlanOptions.timeZone`). A date and
  time with no offset is the wall clock as written.

## Day and month arithmetic

All in `shared/calendarMonths.ts`, on `YYYY-MM-DD` strings, with no Date and no zone, so both
runtimes and every test get the same answer:

| Need                                | Use                                     |
| ----------------------------------- | --------------------------------------- |
| a day later or earlier              | `addDays(date, n)`                      |
| days from one date to another       | `daysBetween(from, to)`                 |
| a month later, kept to the last day | `addCalendarMonths(date, n)`            |
| a monthly rule's next date          | `nextMonthlyDate`, `nextOccurrence`     |
| a YYYY-MM moved by months           | `shiftMonth(month, n)`                  |
| days in a month                     | `daysInMonth(year, month)`              |
| the weekday                         | `weekdayOf(date)`, 0 for Sunday         |
| a day count, to sort or compare     | `dayNumber(date)`, `dateOfDayNumber(n)` |

- **Never** add or divide by 86,400,000 ms (`86_400_000`, `24 * 60 * 60 * 1000`, a `DAY_MS`). A
  local day across a DST change is 23 or 25 hours: a day added lands at 23:00 the day before or at
  01:00, and a count divides into a fraction.
- **Never** `setMonth(getMonth() + 1)`, `setUTCMonth` or `setFullYear(getFullYear() + 1)`. 31
  January plus a month is 3 March that way, and 29 February plus a year is 1 March. Month arithmetic clamps to the month's last day: 31 January plus a month is 28 February,
  and the rule goes back to the 31st after it.
- `Date.UTC` and the `getUTC*` fields belong to the helpers that carry y/m/d through UTC midnight,
  listed in the guard's HELPERS. Anywhere else they are a date read off UTC.

## The Worker (worker/), its crons and its mails

workerd's clock is UTC whatever the host says, so there is no local zone: `new Date().getMonth()`
on the Worker is UTC's month. Each person's date comes from their own zone, worked out per
person.

- **The zone:** the app sends its IANA zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`)
  as `X-Time-Zone` on every request (`frontend/src/core/apiFetch.ts`). `readTimeZone` keeps it for
  the request, and `rememberTimeZone` stores it in `users.time_zone` (migration 0056) on every
  start of the app (`GET /api/auth/me`) and on bills reads. A zone the runtime does not know, or
  an offset such as `+02:00`, is ignored.
- **A request that sends no zone** (an API token, the MCP endpoint, a signed upload, an app older
  than the header) reads the stored one: the session check, `requireToken` and the upload check
  call `fallBackToStoredZone` with the account they read. UTC's calendar only for a person whose
  app never sent a zone. A test that wants UTC's calendar clears `users.time_zone` first.
- **In a route:** `localToday(c)`, `localMonth(c)`, `localMonthsBack(c, n)`, `requestTimeZone(c)`
  from `worker/src/local-date.ts`. An instant to its day: `dayOfInstant(stamp, zone)`.
- **In a cron or a mail:** there is no request. Read `users.time_zone` with the user row and use
  `calendarDateIn(zone, now)` from `shared/calendarDate.ts`; UTC's calendar only for a person
  whose app never sent a zone. `reminders.ts` (`zoneOf`) and `weekOne.ts` do this per person, and
  an import nobody watches (the sheet-sync cron, email-in) passes `ownersZone(DB, profileId)` to
  `executeImport` as its `timeZone`.
- **Mails:** pass the recipient's zone as `timeZone` with the mail origins. The footer's year and
  any instant the mail names (a payment retry) are on their calendar.
- **A key that names a cron run** (the reminder dedup keys) is the UTC day the run fires on
  (`runDay` in `reminders.ts`). That is an instant, not anyone's date: keyed on the person's date,
  a re-fire that crossed their midnight would send twice.

## SQL

SQLite's `date('now')`, `CURRENT_DATE`, `datetime('now')` and `strftime(..., 'now')` are UTC.

- **Never** compare them with a stored calendar date (`date`, `due_date`, `*_date`, `*_on`). Bind
  the person's date from JS instead: `WHERE due_date < ?` with `localToday(c)`.
- `datetime('now')` is right for an instant column: `created_at = datetime('now')`,
  `expires_at > datetime('now')`.
- **Never** `substr(created_at, 1, 10)` or `date(created_at)` for a day. That is UTC's day of the
  instant; read the instant and convert it in the person's zone.

## Testing this

A date bug only shows when the UTC calendar and the person's disagree, so pin both the zone and
the instant, and prove the pin took.

- **The app (Node, jsdom):** Node honours `process.env.TZ` changed at runtime. Set it at the top
  of the file and restore it in `afterAll`, or inside one test with `try/finally`. Fake only Date
  (`vi.useFakeTimers({ toFake: ['Date'] })`), since fake-indexeddb needs real timers. Assert the
  pin: `expect(new Date().getTimezoneOffset()).toBe(-840)` for Kiritimati.
- **The Worker (workerd):** the zone is always UTC there. Send `X-Time-Zone` on the request, or
  set `users.time_zone` for a cron, and fake the instant with `vi.setSystemTime`. A session
  cookie minted before a fake jump of years has run out: mint it after.
- **Zones to cover:** `Pacific/Kiritimati` (UTC+14) and `Pacific/Pago_Pago` (UTC-11), one on each
  side; `Europe/Zagreb` at 00:30 local; and a DST change day (Zagreb goes forward on 28 March
  2027 and back on 31 October 2027).
- **Fail first:** run the new test against the code before the fix and see it fail, for the date
  reason and not a typo.

## Reviewing a diff

- A `toISOString()` cut to 10, 7 or 4 characters, a `.split('T')`, a `getUTC*` or `Date.UTC`: is
  it an instant? If it is a date, it is a bug.
- A `new Date(` around a string: is the string date-only?
- A `new Date()` in `worker/` or `shared/` read with `getFullYear`, `getMonth` or `getDate`: that
  is UTC's calendar.
- A ms constant for a day, or a month moved with a setter.
- SQL with `'now'` next to a date column.
- A cron, a mail or a scheduled job that reads "today": whose zone?
