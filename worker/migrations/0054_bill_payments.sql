-- Bill payments: one row for each date a bill is paid for, and what paid it (the subscription and
-- loan payment tracking plan, section 5.1). Mark paid links a charge, records "Paid outside the
-- app", or writes an expense; undo removes the row.
--
-- bill_payments
--   profile_id      The bill's profile. The bill, the row and its transaction share it.
--   bill_id         The bill. Deleting the bill deletes its rows.
--   occurrence      The due date the payment covers, YYYY-MM-DD (shared/billSchedule.ts
--                   occurrenceOf). One row per date: a second Mark paid for it is refused.
--   transaction_id  The transaction that paid it, NULL for one paid outside the app. One row per
--                   transaction: a charge pays one date of one bill. Deleting the transaction
--                   deletes the row, so the date is open again.
--   kind            'matched' (the matcher linked it), 'confirmed' (a person linked the charge or
--                   said yes), 'outside' (paid outside the app, no transaction) or 'recorded' (the
--                   app wrote the expense: Mark paid with "Also add it to my transactions", or a
--                   Mark paid from before this migration).
--   amount          What was paid, in the base currency.
--   paid_date       The day it counts as paid on (shared/billSchedule.ts paidDateFor). The bill's
--                   last_paid_date is the latest row's, kept in step by the triggers below, so the
--                   schedule, older clients and the reminder mail read it as before.
--   created_at      When the row was made.
--
-- bill_match_decisions: a charge the person said is not this bill's ("Not this one"), so the same
-- question never comes back. Written from the payments matcher on.
--
-- The bill's payment columns from migration 0053 are read-only from here on: the backfill below
-- moves what they hold into rows and clears them. They stay, as the schema stays additive: a
-- Worker put back during a restore still reads and writes them (docs/deploy-update-pipeline.md).
CREATE TABLE IF NOT EXISTS bill_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  bill_id INTEGER NOT NULL,
  occurrence TEXT NOT NULL,
  transaction_id INTEGER,
  kind TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  paid_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_bill_payments_occurrence
  ON bill_payments(bill_id, occurrence);
CREATE UNIQUE INDEX IF NOT EXISTS idx_bill_payments_transaction
  ON bill_payments(transaction_id) WHERE transaction_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bill_payments_profile ON bill_payments(profile_id);

CREATE TABLE IF NOT EXISTS bill_match_decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  bill_id INTEGER NOT NULL,
  transaction_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_bill_match_decisions_pair
  ON bill_match_decisions(bill_id, transaction_id);
CREATE INDEX IF NOT EXISTS idx_bill_match_decisions_profile ON bill_match_decisions(profile_id);
CREATE INDEX IF NOT EXISTS idx_bill_match_decisions_transaction
  ON bill_match_decisions(transaction_id);

-- Each bill's latest payment as a row, and the payment before it that migration 0053 kept so an
-- undo could put its date back. The date each is filed under is worked out as shared/billSchedule.ts
-- coveredDate does: the month's date, the anniversary within 30 days after the payment or else the
-- one before, or the step it fell due on. A stepped bill paid more than a step before its first due
-- date paid none of its dates: that payment is filed under the first day of the step it was made in,
-- the step it pays up. The expense migration 0053 named goes with the
-- latest: recorded when Mark paid wrote it, confirmed when it took one already there. Without one,
-- a row starts as paid outside the app, and the next statement looks for Mark paid's expense. When
-- both payments cover one date (the bill's frequency changed in between), the latest keeps it.
INSERT OR IGNORE INTO bill_payments
  (profile_id, bill_id, occurrence, transaction_id, kind, amount, paid_date)
WITH paid AS (
  SELECT b.id AS bill_id, b.profile_id, b.amount, substr(b.last_paid_date, 1, 10) AS day,
         CASE WHEN b.payment_wrote_transaction IS NOT NULL AND EXISTS (
                SELECT 1 FROM transactions t
                 WHERE t.id = b.payment_transaction_id AND t.profile_id = b.profile_id)
              THEN b.payment_transaction_id END AS tx_id,
         b.payment_wrote_transaction AS wrote, 1 AS latest,
         b.frequency, b.due_date, b.day_of_month, b.last_paid_date AS last_paid
    FROM bills b
   WHERE date(substr(b.last_paid_date, 1, 10)) = substr(b.last_paid_date, 1, 10)
  UNION ALL
  SELECT b.id, b.profile_id, b.amount, substr(b.payment_previous_paid_date, 1, 10), NULL, NULL, 0,
         b.frequency, b.due_date, b.day_of_month, b.last_paid_date
    FROM bills b
   WHERE b.payment_wrote_transaction IS NOT NULL
     AND date(substr(b.payment_previous_paid_date, 1, 10)) = substr(b.payment_previous_paid_date, 1, 10)
),
timing AS (
  SELECT p.*,
         CASE WHEN lower(trim(coalesce(p.frequency, ''))) IN ('daily', 'weekly', 'biweekly', 'yearly')
              THEN lower(trim(p.frequency)) ELSE 'monthly' END AS freq,
         CASE WHEN date(substr(p.due_date, 1, 10)) = substr(p.due_date, 1, 10)
              THEN substr(p.due_date, 1, 10) END AS first_due
    FROM paid p
),
days AS (
  SELECT t.*,
         CASE WHEN t.first_due IS NOT NULL THEN CAST(substr(t.first_due, 9, 2) AS INTEGER)
              WHEN t.day_of_month BETWEEN 1 AND 31 AND t.day_of_month = CAST(t.day_of_month AS INTEGER)
              THEN CAST(t.day_of_month AS INTEGER)
              ELSE 1 END AS bill_day,
         coalesce(substr(t.first_due, 6, 2), '01') AS bill_month,
         CASE t.freq WHEN 'daily' THEN 1 WHEN 'weekly' THEN 7 WHEN 'biweekly' THEN 14 END AS step,
         -- A stepped bill's dates count from its first due date, else its last payment.
         coalesce(t.first_due,
                  CASE WHEN date(substr(t.last_paid, 1, 10)) = substr(t.last_paid, 1, 10)
                       THEN substr(t.last_paid, 1, 10) END,
                  t.day) AS anchor,
         date(t.day, '+30 days') AS reach
    FROM timing t
),
years AS (
  SELECT d.*,
         printf('%04d-%s-01', CAST(substr(d.reach, 1, 4) AS INTEGER), d.bill_month) AS this_start,
         printf('%04d-%s-01', CAST(substr(d.reach, 1, 4) AS INTEGER) - 1, d.bill_month) AS last_start
    FROM days d
),
dated AS (
  SELECT y.*,
         CASE
           WHEN y.step IS NOT NULL THEN
             CASE
               WHEN y.day >= y.anchor THEN date(y.anchor, '+' ||
                 (CAST((julianday(y.day) - julianday(y.anchor)) / y.step AS INTEGER) * y.step) || ' days')
               WHEN y.day >= date(y.anchor, '-' || y.step || ' days') THEN y.anchor
               ELSE date(y.anchor, '-' ||
                 (CAST((julianday(y.anchor) - julianday(y.day) + y.step - 1) / y.step AS INTEGER) * y.step) || ' days')
             END
           WHEN y.freq = 'yearly' THEN
             CASE
               WHEN date(y.this_start, '+' || (min(y.bill_day,
                      CAST(strftime('%d', date(y.this_start, '+1 month', '-1 day')) AS INTEGER)) - 1) || ' days') <= y.reach
               THEN date(y.this_start, '+' || (min(y.bill_day,
                      CAST(strftime('%d', date(y.this_start, '+1 month', '-1 day')) AS INTEGER)) - 1) || ' days')
               ELSE date(y.last_start, '+' || (min(y.bill_day,
                      CAST(strftime('%d', date(y.last_start, '+1 month', '-1 day')) AS INTEGER)) - 1) || ' days')
             END
           ELSE date(y.day, 'start of month', '+' || (min(y.bill_day,
                  CAST(strftime('%d', date(y.day, 'start of month', '+1 month', '-1 day')) AS INTEGER)) - 1) || ' days')
         END AS occurrence
    FROM years y
)
SELECT d.profile_id, d.bill_id, d.occurrence, d.tx_id,
       CASE WHEN d.tx_id IS NULL THEN 'outside' WHEN d.wrote = 0 THEN 'confirmed' ELSE 'recorded' END,
       coalesce((SELECT coalesce(t.amount_local, t.amount) FROM transactions t WHERE t.id = d.tx_id),
                d.amount),
       d.day
  FROM dated d
 WHERE d.occurrence IS NOT NULL
 ORDER BY d.latest DESC, d.bill_id;

-- Mark paid's expense, for a payment migration 0053 did not name: the bill's name, the day, the
-- amount, the bill's account or none, and no other row's already. Of two such expenses (a payment
-- recorded twice), the first is the payment's and the other stays as it is.
UPDATE OR IGNORE bill_payments
   SET transaction_id = (
         SELECT min(t.id) FROM transactions t, bills b
          WHERE b.id = bill_payments.bill_id AND t.profile_id = bill_payments.profile_id
            AND t.type = 'expense' AND t.description = b.name
            AND substr(t.date, 1, 10) = bill_payments.paid_date
            AND round(t.amount, 2) = round(b.amount, 2)
            AND (t.account_id IS b.account_id OR t.account_id IS NULL)
            AND NOT EXISTS (SELECT 1 FROM bill_payments x WHERE x.transaction_id = t.id))
 WHERE transaction_id IS NULL;

UPDATE bill_payments
   SET kind = 'recorded',
       amount = (SELECT coalesce(t.amount_local, t.amount) FROM transactions t
                  WHERE t.id = bill_payments.transaction_id)
 WHERE kind = 'outside' AND transaction_id IS NOT NULL;

-- What migration 0053 kept is in rows now; nothing writes these columns again.
UPDATE bills
   SET payment_transaction_id = NULL,
       payment_wrote_transaction = NULL,
       payment_previous_paid_date = NULL
 WHERE payment_transaction_id IS NOT NULL
    OR payment_wrote_transaction IS NOT NULL
    OR payment_previous_paid_date IS NOT NULL;

-- A deleted transaction takes its row with it, so the date it paid is open again, and any "Not
-- this one" about it.
CREATE TRIGGER IF NOT EXISTS bill_payments_when_transaction_deleted
AFTER DELETE ON transactions
FOR EACH ROW
BEGIN
  DELETE FROM bill_payments WHERE transaction_id = OLD.id;
  DELETE FROM bill_match_decisions WHERE transaction_id = OLD.id;
END;

-- A deleted bill takes its rows and its decisions with it.
CREATE TRIGGER IF NOT EXISTS bill_payments_when_bill_deleted
AFTER DELETE ON bills
FOR EACH ROW
BEGIN
  DELETE FROM bill_payments WHERE bill_id = OLD.id;
  DELETE FROM bill_match_decisions WHERE bill_id = OLD.id;
END;

-- The bill's last_paid_date follows its latest row: set when a row is added, put back to the one
-- before when a row goes (none left: NULL), whoever adds or removes it.
CREATE TRIGGER IF NOT EXISTS bill_payments_paid_date_after_insert
AFTER INSERT ON bill_payments
FOR EACH ROW
BEGIN
  UPDATE bills
     SET last_paid_date = (SELECT max(paid_date) FROM bill_payments WHERE bill_id = NEW.bill_id)
   WHERE id = NEW.bill_id;
END;

CREATE TRIGGER IF NOT EXISTS bill_payments_paid_date_after_delete
AFTER DELETE ON bill_payments
FOR EACH ROW
BEGIN
  UPDATE bills
     SET last_paid_date = (SELECT max(paid_date) FROM bill_payments WHERE bill_id = OLD.bill_id)
   WHERE id = OLD.bill_id;
END;
