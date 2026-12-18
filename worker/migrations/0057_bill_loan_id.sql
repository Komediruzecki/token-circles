-- A loan's monthly payment is a bill that names its loan (the Loans page reads the bill's payments
-- as the loan's history). Its type stays 'bill'.
--
-- bills
--   loan_id  The loan of the bill's own profile it pays, or NULL for any other bill. Both runtimes
--            refuse a loan of another profile at this field (400).
--
-- Deleting a loan keeps its payment as a plain bill: the trigger sets loan_id to NULL on every bill
-- that named it, whichever path deletes the loan (DELETE /api/loans/:id, a profile's deletion, a
-- restore). local-first clears it in the same IndexedDB transaction as the delete.
ALTER TABLE bills ADD COLUMN loan_id INTEGER;

CREATE TRIGGER IF NOT EXISTS bills_loan_id_after_loan_delete
AFTER DELETE ON loans
FOR EACH ROW
BEGIN
  UPDATE bills SET loan_id = NULL WHERE loan_id = OLD.id;
END;
