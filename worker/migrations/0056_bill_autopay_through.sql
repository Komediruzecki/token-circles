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
-- A bill with autopay on before this migration had it as a label: it starts from the day before the
-- migration runs, so the first read after it records no date already past. A bill that turns autopay
-- on later starts from NULL, and its date is recorded when it falls within the bill's charge window.
ALTER TABLE bills ADD COLUMN autopay_through TEXT;

UPDATE bills SET autopay_through = date('now', '-1 day') WHERE autopay = 1;
