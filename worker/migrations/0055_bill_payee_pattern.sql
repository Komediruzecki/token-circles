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
--   replaced_kind,       What the row was before the bank's charge took it over: 'outside', with
--   replaced_amount,     the amount and the day it was paid outside the app. Undoing the charge
--   replaced_paid_date   puts those back, so the bill reads "Paid outside the app" again. NULL on
--                        every other row.
ALTER TABLE bills ADD COLUMN payee_pattern TEXT;
ALTER TABLE bills ADD COLUMN amount_min REAL;
ALTER TABLE bills ADD COLUMN amount_max REAL;
ALTER TABLE bill_payments ADD COLUMN replaced_kind TEXT;
ALTER TABLE bill_payments ADD COLUMN replaced_amount REAL;
ALTER TABLE bill_payments ADD COLUMN replaced_paid_date TEXT;

CREATE TRIGGER IF NOT EXISTS bill_payments_paid_date_after_update
AFTER UPDATE OF paid_date, transaction_id ON bill_payments
FOR EACH ROW
BEGIN
  UPDATE bills
     SET last_paid_date = (SELECT max(paid_date) FROM bill_payments WHERE bill_id = NEW.bill_id)
   WHERE id = NEW.bill_id;
END;
