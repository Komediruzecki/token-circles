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

`frontend/src/__tests__/calendarDates.test.ts` reads the TypeScript syntax tree of all three
folders, and the SQL in their strings and in new migrations, for the shapes below, and fails on any
line it does not list. It reads the tree, not the text, so a chain over several lines, `?.slice`, a
name holding the ISO text, a template or a comment before the code is still the same shape. Every
exemption names one line and why: `INSTANTS` for a value that is a moment, `UTC_CARRIERS` for a
helper that carries y/m/d through UTC on purpose. Nothing exempts a file: a new line in a carrier
module is checked like any other. Fix the code. Do not add an exemption to make a failure go away
unless the value really is an instant, and say why in the entry.

## The app (frontend/)

The browser's zone is the person's, so the device's local clock is their calendar.

- **Today and this month:** `localToday()` and `localMonth()` from `frontend/src/utils/period.ts`.
  One helper, built from `getFullYear()`, `getMonth()` and `getDate()`. Do not write another.
- **A Date to YYYY-MM-DD:** `isoDate(d)`, the same local getters.
- **An instant to the day it fell on:** `dayOfMoment(stamp)` from `shared/dateFormat.ts`, or its
  month with `dayOfMoment(stamp).slice(0, 7)`. `created_at.slice(0, 10)` is the UTC date: an invite
  sent at 00:30 in Zagreb reads as yesterday's, and a goal made at 00:30 on 1 August reads as
  July's.
- **A helper that cuts its argument** (`dayOf`, `monthOf`: `value.slice(0, 10)`) is for date-only
  strings. Handed an instant it returns UTC's day, however far the call is from the cut. Read the
  instant first. The guard follows these helpers by name.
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
  listed line by line in the guard's `UTC_CARRIERS`. Anywhere else they are a date read off UTC.

## Shared code (shared/)

It runs in both runtimes, and the runtime's own zone is the person's only in the app.

- **An instant to the day it fell on:** in this runtime's zone, `dayOfMoment(value)` from
  `shared/dateFormat.ts`; in the person's zone on the Worker, `dayOfInstant(value, timeZone)` from
  `shared/calendarDate.ts`. Both read D1's `'YYYY-MM-DD HH:MM:SS'` as UTC and return a bare
  `YYYY-MM-DD` as it is.
- **Shared logic that reads an instant takes the reader** from its caller, and reads the runtime's
  zone without one: `shared/billMissed.ts` takes `dayOfInstant` in `MissedInput` for a bill's
  `created_at` and the moment a payment was recorded. The Worker passes
  `(value) => dayOfInstant(value, zone)` with `requestTimeZone(c)`, or the person's
  `users.time_zone` in the reminder cron; the app passes none. A reader, not a zone, so the app
  does not import `calendarDate.ts`, which it has no use for: in #896 an import there made a new
  shared chunk that the entry chunk had to name.

## The Worker (worker/), its crons and its mails

workerd's clock is UTC whatever the host says, so there is no local zone: `new Date().getMonth()`
on the Worker is UTC's month. Each person's date comes from their own zone, worked out per
person.

- **The zone:** the app sends its IANA zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`)
  as `X-Time-Zone` on every request (`frontend/src/core/apiFetch.ts`). `readTimeZone` keeps it for
  the request, and `rememberZoneAndLanguage` stores it in `users.time_zone` (migration 0056) on every
  start of the app (`GET /api/auth/me`) and on bills reads. A zone the runtime does not know, or
  an offset such as `+02:00`, is ignored.
- **A request that sends no zone** (an API token, the MCP endpoint, a signed upload, an app older
  than the header) reads the stored one: the session check, `requireToken` and the upload check
  call `fallBackToStoredZone` with the account they read. UTC's calendar only for a person whose
  app never sent a zone. A test that wants UTC's calendar clears `users.time_zone` first.
- **In a route:** `localToday(c)`, `localMonth(c)`, `localMonthsBack(c, n)`, `requestTimeZone(c)`
  from `worker/src/local-date.ts`. An instant to its day:
  `dayOfInstant(stamp, requestTimeZone(c))` from `shared/calendarDate.ts`.
- **A day that every reader must agree on** is stamped once, not worked out per request. A goal's
  start day (`tracking_start_date`) is stamped when it is made, in its maker's zone
  (`checkGoalCreate` with `localToday(c)`). Goal recalc reads the stamp and never the requester's
  zone, so two household members, or an API client in another zone, get the same amount. A goal
  without a stamp (made before the column, or blanked in an edit) gets the day it was made on its
  owner's calendar (`users.time_zone`, UTC without one) at its next recalc
  (`worker/src/recalc-goals.ts`); the app stamps it on the device's calendar.
- **In a cron or a mail:** there is no request. Read `users.time_zone` with the user row and use
  `calendarDateIn(zone, now)` from `shared/calendarDate.ts`; UTC's calendar only for a person
  whose app never sent a zone. `reminders.ts` (`zoneOf`) and `weekOne.ts` do this per person, and
  an import nobody watches (the sheet-sync cron, email-in) passes `ownersZone(DB, profileId)` to
  `executeImport` as its `timeZone`.
- **Mails:** pass the recipient's zone as `timeZone` with the mail origins (`MailOrigins` in
  `emailTemplates.ts`). The footer's year and any instant the mail names (a payment retry) are on
  their calendar. A mail to an account uses that account's stored zone, and the request's when it
  has none: `mailZone(stored, requestTimeZone(c))`, or `mailZoneFor(c, { id })` and
  `mailZoneFor(c, { email })` to look it up. A reset link or a login code goes to the account
  holder, whoever asked for it, and a household invite or the joined notice goes to someone other
  than the person asking. A mail to an address with no account yet (the sign-up confirm) uses the
  request's zone. From 10:00 UTC on 31 December a mail to Kiritimati carries the new year.
- **Every person-facing mail goes in the person's 09:00 hour** (`worker/src/mailHour.ts`): the
  bills mail, the budget alert on their Monday, the spending report on their 1st and 15th, and the
  week-one mails. Each has an hourly trigger at its own minute past every UTC hour; a run reads the
  distinct `users.time_zone` values (indexed), keeps the zones whose clock reads 09 at the event's
  `scheduledTime`, and selects only the people in those. Every local day has exactly one such run,
  on :30 and :45 offsets and on the days the clocks change (`worker/test/mail-hour.test.ts`). A new
  mail that a cron sends to people joins this: never a fixed UTC hour, which is someone's night.
- **Every mail's dedup key is the person's date:** `bills:${today}`, `budget:${today}` (their
  Monday) and `report:YYYY-MM-H1|H2` from their today, in `reminders.ts`. Keyed on the UTC day of
  the run, the old 08:00 UTC bills run landed twice on one Anchorage day when the clocks went back
  and sent the mail twice, and none landed on the day they went forward.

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
