-- Undo for Mark paid.
--
-- A bill keeps what its latest payment changed, so the payment can be undone exactly: from the
-- "Marked paid" toast, or later from the bill's editor. One payment is kept, the latest; undoing it
-- clears these and puts `last_paid_date` back.
--
-- payment_transaction_id      the expense the payment is recorded by
-- payment_wrote_transaction   1 when marking paid wrote that expense (an undo deletes it), 0 when
--                             the payment took an expense already there (an undo leaves it);
--                             NULL when the bill has no payment to undo
-- payment_previous_paid_date  last_paid_date before the payment, which an undo restores
--
-- Additive only: three nullable columns, NULL on every bill until it is next marked paid.

ALTER TABLE bills ADD COLUMN payment_transaction_id INTEGER;
ALTER TABLE bills ADD COLUMN payment_wrote_transaction INTEGER;
ALTER TABLE bills ADD COLUMN payment_previous_paid_date TEXT;
