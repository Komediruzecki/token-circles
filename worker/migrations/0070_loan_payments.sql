-- A loan's payment history (shared/loanHistory): the transactions a person linked to a loan from
-- the matcher's proposal (GET /api/loans/:id/history), and the ones they said are not the loan's.
-- A bill's payments (bill_payments) allow one charge per due date and one due date per charge, so a
-- split installment, one charge for two, an extra payment, a fee and a payout cannot be stored
-- there; these can. The loan's own bill keeps its payments: the Loans page reads both tables.
--
-- loan_payments
--   profile_id      The loan's profile. The loan, the row and its transaction share it.
--   loan_id         The loan. Deleting the loan deletes its rows (trigger below).
--   transaction_id  The transaction that paid it; NULL when it was paid another way. A transaction
--                   pays one loan, and never a loan and a bill (triggers below). One charge for two
--                   installments in a row is two rows, one per due date, each with its share.
--                   Deleting the transaction deletes its rows, so the date is open again.
--   due_date        YYYY-MM-DD: the installment's due date, or the day an extra payment, fee,
--                   interim interest, premium or payout was due.
--   role            installment, extra, fee, interim, insurance or payout.
--   amount          What counts toward the loan, in the base currency, to the cent.
--   found_by        matcher (the person linked the proposal's pair) or person (they picked it).
--   run_id          The press it was linked in: "Take back these 38" deletes that run's rows.
--   created_at      When it was linked.
--
-- loan_match_decisions: a transaction the person said is not this loan's ("Not this loan"), so the
-- matcher neither offers it again nor asks about it.
--
-- Linking writes rows here only. It never changes a transaction, a bill or a bill payment, so
-- taking a run back is a delete of its rows and leaves the data as it was before. The ids are
-- rowids without AUTOINCREMENT for the same reason: no sqlite_sequence row keeps the run's ids.
CREATE TABLE IF NOT EXISTS loan_payments (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL,
  loan_id INTEGER NOT NULL,
  transaction_id INTEGER,
  due_date TEXT NOT NULL,
  role TEXT NOT NULL
    CHECK (role IN ('installment', 'extra', 'fee', 'interim', 'insurance', 'payout')),
  amount REAL NOT NULL DEFAULT 0,
  found_by TEXT NOT NULL CHECK (found_by IN ('matcher', 'person')),
  run_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_loan_payments_transaction
  ON loan_payments(transaction_id, due_date, role) WHERE transaction_id IS NOT NULL;
-- One "paid another way" per date and role: two devices answering at once count it once.
CREATE UNIQUE INDEX IF NOT EXISTS idx_loan_payments_outside
  ON loan_payments(loan_id, due_date, role) WHERE transaction_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_loan_payments_loan ON loan_payments(loan_id, due_date);
CREATE INDEX IF NOT EXISTS idx_loan_payments_run ON loan_payments(loan_id, run_id);
CREATE INDEX IF NOT EXISTS idx_loan_payments_profile ON loan_payments(profile_id);

CREATE TABLE IF NOT EXISTS loan_match_decisions (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL,
  loan_id INTEGER NOT NULL,
  transaction_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_loan_match_decisions_pair
  ON loan_match_decisions(loan_id, transaction_id);
CREATE INDEX IF NOT EXISTS idx_loan_match_decisions_profile ON loan_match_decisions(profile_id);
CREATE INDEX IF NOT EXISTS idx_loan_match_decisions_transaction
  ON loan_match_decisions(transaction_id);

-- A transaction pays one loan, and a loan or a bill, never both: whichever path writes the row (a
-- route, the bill matcher, a restore, a statement run by hand), the second one is refused. The
-- routes check first and answer 409; these hold when two devices write at once.
CREATE TRIGGER IF NOT EXISTS loan_payments_one_loan_insert
BEFORE INSERT ON loan_payments
FOR EACH ROW WHEN NEW.transaction_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'loan_payments: the transaction pays another loan')
   WHERE EXISTS (SELECT 1 FROM loan_payments
                  WHERE transaction_id = NEW.transaction_id AND loan_id <> NEW.loan_id);
  SELECT RAISE(ABORT, 'loan_payments: the transaction pays a bill')
   WHERE EXISTS (SELECT 1 FROM bill_payments WHERE transaction_id = NEW.transaction_id);
END;

CREATE TRIGGER IF NOT EXISTS loan_payments_one_loan_update
BEFORE UPDATE OF transaction_id, loan_id ON loan_payments
FOR EACH ROW WHEN NEW.transaction_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'loan_payments: the transaction pays another loan')
   WHERE EXISTS (SELECT 1 FROM loan_payments
                  WHERE transaction_id = NEW.transaction_id AND loan_id <> NEW.loan_id
                    AND id <> NEW.id);
  SELECT RAISE(ABORT, 'loan_payments: the transaction pays a bill')
   WHERE EXISTS (SELECT 1 FROM bill_payments WHERE transaction_id = NEW.transaction_id);
END;

CREATE TRIGGER IF NOT EXISTS bill_payments_not_a_loan_payment_insert
BEFORE INSERT ON bill_payments
FOR EACH ROW WHEN NEW.transaction_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'bill_payments: the transaction pays a loan')
   WHERE EXISTS (SELECT 1 FROM loan_payments WHERE transaction_id = NEW.transaction_id);
END;

CREATE TRIGGER IF NOT EXISTS bill_payments_not_a_loan_payment_update
BEFORE UPDATE OF transaction_id ON bill_payments
FOR EACH ROW WHEN NEW.transaction_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'bill_payments: the transaction pays a loan')
   WHERE EXISTS (SELECT 1 FROM loan_payments WHERE transaction_id = NEW.transaction_id);
END;

-- A deleted transaction takes its rows and any "Not this loan" about it with it; a deleted loan
-- takes its own.
CREATE TRIGGER IF NOT EXISTS loan_payments_when_transaction_deleted
AFTER DELETE ON transactions
FOR EACH ROW
BEGIN
  DELETE FROM loan_payments WHERE transaction_id = OLD.id;
  DELETE FROM loan_match_decisions WHERE transaction_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS loan_payments_when_loan_deleted
AFTER DELETE ON loans
FOR EACH ROW
BEGIN
  DELETE FROM loan_payments WHERE loan_id = OLD.id;
  DELETE FROM loan_match_decisions WHERE loan_id = OLD.id;
END;

-- The bill matcher leaves a charge a loan holds alone (src/billMatching.ts), so a loan payment is
-- one of its inputs: a write moves the profile's run on, as a bill payment's does (migration 0060).
CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_loan_payments_insert
AFTER INSERT ON loan_payments
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id = NEW.profile_id AND watching = 1;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_loan_payments_update
AFTER UPDATE ON loan_payments
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id IN (OLD.profile_id, NEW.profile_id) AND watching = 1;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_loan_payments_delete
AFTER DELETE ON loan_payments
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id = OLD.profile_id AND watching = 1;
END;
