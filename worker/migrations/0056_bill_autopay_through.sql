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

-- bill_payments
--   replaced_account_id  The account the expense autopay wrote was on, kept when the bank's
--                        charge takes that payment's place (beside 0055's replaced_kind,
--                        replaced_amount and replaced_paid_date). When the charge is undone or
--                        deleted and autopay's payment comes back, its expense is written again
--                        on that account at the payment's own amount, whatever the bill says now,
--                        and the column is cleared.
ALTER TABLE bill_payments ADD COLUMN replaced_account_id INTEGER;

-- Who imports (worker/src/billMatching.ts importedDays): the latest day of an imported row on each
-- account, read on every bills read. This index holds only the rows an import stamped.
CREATE INDEX IF NOT EXISTS idx_transactions_imported
  ON transactions(profile_id, account_id, date) WHERE import_id IS NOT NULL;

-- A deleted transaction takes its payments with it (migration 0054), except a row the bank's
-- charge took over (migration 0055 for one made outside the app): it goes back to the payment it
-- remembers. One that was autopay's comes back as an 'autopay' row with no transaction, and the
-- next read of the profile's bills writes its expense again, as autopay first wrote it
-- (worker/src/billMatching.ts), so deleting the charge or undoing its import leaves the date paid
-- and nothing missing from the account. The charge is gone, so no "Not this one" is kept for it.
DROP TRIGGER IF EXISTS bill_payments_when_transaction_deleted;
CREATE TRIGGER bill_payments_when_transaction_deleted
AFTER DELETE ON transactions
FOR EACH ROW
BEGIN
  UPDATE bill_payments
     SET kind = 'outside', transaction_id = NULL, amount = COALESCE(replaced_amount, 0),
         paid_date = replaced_paid_date,
         replaced_kind = NULL, replaced_amount = NULL, replaced_paid_date = NULL
   WHERE transaction_id = OLD.id AND kind IN ('matched', 'confirmed') AND replaced_kind = 'outside'
     AND replaced_paid_date IS NOT NULL;
  UPDATE bill_payments
     SET kind = 'autopay', transaction_id = NULL, amount = COALESCE(replaced_amount, 0),
         paid_date = replaced_paid_date,
         replaced_kind = NULL, replaced_amount = NULL, replaced_paid_date = NULL
   WHERE transaction_id = OLD.id AND kind IN ('matched', 'confirmed') AND replaced_kind = 'autopay'
     AND replaced_paid_date IS NOT NULL;
  DELETE FROM bill_payments WHERE transaction_id = OLD.id;
  DELETE FROM bill_match_decisions WHERE transaction_id = OLD.id;
END;
