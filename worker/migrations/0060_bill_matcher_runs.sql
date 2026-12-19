-- The bill matcher's last run on each profile (src/billMatching.ts checkBillPayments), so a read
-- whose inputs have not changed since answers what that run answered instead of running it again.
--
-- The matcher runs before every Dashboard and Bills read. With nothing new it reads every imported
-- transaction of the profile and every expense in its window (about 10,000 rows for a profile of
-- 5,000 transactions) to write nothing.
--
-- bill_matcher_runs, one row per profile
--   inputs     Moves on by one at the first write to one of the matcher's inputs after a run began
--              (the triggers below). It never goes back.
--   watching   1 from the moment a run begins until the next write to an input, which sets it to 0.
--              A trigger moves `inputs` on only while it is 1, so an import of 5,000 rows writes
--              this row once, not 5,000 times.
--   ran_inputs The `inputs` a run began on, stored at its end only while `inputs` still holds it: no
--              input was written from the run's start to its end, the run's own writes included. A
--              read takes the answer only while `inputs` still equals it.
--   ran_on     The person's date the run was on. A new day makes waiting charges eligible and
--              payments missed, so another date runs again.
--   ran_build  The Worker build that ran it (src/build-stamp.ts). A deploy runs again.
--   ran_start  Whether autopay could start a bill it had not started on (1) or not (0): the reminder
--              cron says no for a person whose time zone it does not know.
--   answer     JSON: the run's questions (Payments to check, autopay's) and where the profile's
--              imports reach, as the read that skips the run answers them.
--
-- The inputs are watched by the database rather than marked by the routes that write them, so no
-- write path can forget: a route, an import, a restore, the MCP endpoint and a statement run by hand
-- all fire the same triggers. The matcher reads, of the profile: its transactions (the charges,
-- and where its imports reach), the source records that name imported rows, its bills, their
-- payments and the "Not this one" decisions. Any insert, update or delete of one of those rows
-- moves the profile's `inputs` on. An update that moves a row to another profile moves both. The
-- base currency it also reads is only the currency autopay's expense is written in, and a run
-- that writes anything is never kept: its own write moves `inputs` on.
CREATE TABLE IF NOT EXISTS bill_matcher_runs (
  profile_id INTEGER PRIMARY KEY,
  inputs INTEGER NOT NULL DEFAULT 0,
  watching INTEGER NOT NULL DEFAULT 0,
  ran_inputs INTEGER,
  ran_on TEXT,
  ran_build TEXT,
  ran_start INTEGER,
  answer TEXT
);

-- No foreign key: a run on a profile id with no profiles row (an older test fixture, a profile
-- deleted while a read was under way) must not fail the match. A deleted profile takes its row.
CREATE TRIGGER IF NOT EXISTS bill_matcher_runs_when_profile_deleted
AFTER DELETE ON profiles
FOR EACH ROW
BEGIN
  DELETE FROM bill_matcher_runs WHERE profile_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_transactions_insert
AFTER INSERT ON transactions
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id = NEW.profile_id AND watching = 1;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_transactions_update
AFTER UPDATE ON transactions
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id IN (OLD.profile_id, NEW.profile_id) AND watching = 1;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_transactions_delete
AFTER DELETE ON transactions
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id = OLD.profile_id AND watching = 1;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_sources_insert
AFTER INSERT ON transaction_sources
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id = NEW.profile_id AND watching = 1;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_sources_update
AFTER UPDATE ON transaction_sources
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id IN (OLD.profile_id, NEW.profile_id) AND watching = 1;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_sources_delete
AFTER DELETE ON transaction_sources
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id = OLD.profile_id AND watching = 1;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_bills_insert
AFTER INSERT ON bills
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id = NEW.profile_id AND watching = 1;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_bills_update
AFTER UPDATE ON bills
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id IN (OLD.profile_id, NEW.profile_id) AND watching = 1;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_bills_delete
AFTER DELETE ON bills
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id = OLD.profile_id AND watching = 1;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_payments_insert
AFTER INSERT ON bill_payments
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id = NEW.profile_id AND watching = 1;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_payments_update
AFTER UPDATE ON bill_payments
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id IN (OLD.profile_id, NEW.profile_id) AND watching = 1;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_payments_delete
AFTER DELETE ON bill_payments
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id = OLD.profile_id AND watching = 1;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_decisions_insert
AFTER INSERT ON bill_match_decisions
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id = NEW.profile_id AND watching = 1;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_decisions_update
AFTER UPDATE ON bill_match_decisions
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id IN (OLD.profile_id, NEW.profile_id) AND watching = 1;
END;

CREATE TRIGGER IF NOT EXISTS bill_matcher_inputs_decisions_delete
AFTER DELETE ON bill_match_decisions
FOR EACH ROW
BEGIN
  UPDATE bill_matcher_runs SET inputs = inputs + 1, watching = 0
   WHERE profile_id = OLD.profile_id AND watching = 1;
END;
