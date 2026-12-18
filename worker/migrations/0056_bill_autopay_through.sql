-- Autopay records the payment (the subscription and loan payment tracking plan, decision D4): on a
-- bill's due date, a bill with autopay on gets the expense Mark paid would write, with a payment row
-- of kind 'autopay' (shared/billAutopay.ts). The bank's charge takes that row's place when it comes
-- (shared/billMatcher.ts). bill_payments.kind has no CHECK constraint (migration 0054), so the new
-- kind needs no change there.
--
-- bills
--   autopay_through  The last due date autopay recorded, YYYY-MM-DD, or NULL. Autopay records only
--                    a date later than this one, so a payment it recorded that the person undid or
--                    deleted is not recorded again on the next read.
--
-- A bill with autopay on before this migration had it as a label. It keeps NULL, which autopay reads
-- as not started: the first read of the profile's bills sets it to the day before that read's date,
-- on the person's calendar (shared/billAutopay.ts autopayStart), so no date already past is
-- recorded. The migration runs on UTC and knows no one's calendar, so it sets no date itself. A bill
-- added with autopay on, or that turns it on later, starts from the day before that day.
--
-- users
--   time_zone  The IANA zone the app last sent (X-Time-Zone, worker/src/local-date.ts), or NULL.
--              The bills reminder cron has no request to read a calendar from: it records autopay
--              on the person's date with this one, and on UTC's without it.
ALTER TABLE bills ADD COLUMN autopay_through TEXT;

ALTER TABLE users ADD COLUMN time_zone TEXT;
