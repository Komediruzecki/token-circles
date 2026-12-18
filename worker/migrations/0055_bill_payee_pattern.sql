-- Charges pay bills on their own (shared/billMatcher.ts): what a bill keeps so the matcher finds
-- its charges, and a trigger for the one write the matcher makes in place.
--
-- bills
--   payee_pattern  The words its bank charges carry for the payee, as shared/payeeText.ts payeeKey
--                  writes them ('bramble lettings'). NULL until the first charge a person links
--                  whose text names the bill by none of its words; the bill's name words find its
--                  charges until then.
--   amount_min,    The range an amount that varies stays in ("Amount varies"). Both or neither:
--   amount_max     with neither, a charge within 5% or 0.50 of the amount fits.
--
-- A payment made outside the app takes the bank's charge when it arrives: the matcher updates
-- that row in place (transaction_id, kind, amount, paid_date) rather than deleting it and adding
-- another, so its id stays what an Undo toast named. The bill's last_paid_date follows the update,
-- as it follows an insert and a delete (migration 0054).
--
-- bill_payments
--   replaced_kind,       What the date's payment was before the bank's charge took its place, by
--   replaced_amount,     the matcher or by Mark paid: 'outside', with the amount and the day it
--   replaced_paid_date   was paid outside the app. Undoing the charge, or deleting it, puts those
--                        back, so the bill reads "Paid outside the app" again. NULL on every other
--                        row.
--   by_payee_pattern     1 on a `matched` row only the bill's payee words found: its charge names
--                        the bill by none of its name's words when the matcher links it. Forgetting
--                        the payee (POST /api/bills/:id/forget-payee) takes back those rows and no
--                        others, whatever the bill is called by then. 0 on every other row.
ALTER TABLE bills ADD COLUMN payee_pattern TEXT;
ALTER TABLE bills ADD COLUMN amount_min REAL;
ALTER TABLE bills ADD COLUMN amount_max REAL;
ALTER TABLE bill_payments ADD COLUMN replaced_kind TEXT;
ALTER TABLE bill_payments ADD COLUMN replaced_amount REAL;
ALTER TABLE bill_payments ADD COLUMN replaced_paid_date TEXT;
ALTER TABLE bill_payments ADD COLUMN by_payee_pattern INTEGER NOT NULL DEFAULT 0;

CREATE TRIGGER IF NOT EXISTS bill_payments_paid_date_after_update
AFTER UPDATE OF paid_date, transaction_id ON bill_payments
FOR EACH ROW
BEGIN
  UPDATE bills
     SET last_paid_date = (SELECT max(paid_date) FROM bill_payments WHERE bill_id = NEW.bill_id)
   WHERE id = NEW.bill_id;
END;

-- A deleted transaction takes its payments with it (migration 0054), except a row whose charge
-- took the place of a payment made outside the app: that row goes back to the outside payment
-- it remembers, so deleting the charge or undoing its import leaves the bill paid as it was. The
-- charge is gone, so no "Not this one" is kept for it.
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
  DELETE FROM bill_payments WHERE transaction_id = OLD.id;
  DELETE FROM bill_match_decisions WHERE transaction_id = OLD.id;
END;
