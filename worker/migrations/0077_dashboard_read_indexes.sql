-- Migration 0077: two reads the Dashboard runs on every load find their rows by an index.
--
-- The month's change in net worth needs the rows of a few weeks, by the date of either half: a
-- transfer's second half can have its own day (transfer_date, 0046). Nothing could look that day
-- up, so the read went through every row the profile has. The money lent between a household's
-- profiles (transfer_role, 0043) was looked for the same way.
--
-- Both indexes hold only the rows that have the value, so an entry that is not such a transfer
-- writes nothing to them.

CREATE INDEX IF NOT EXISTS idx_transactions_transfer_date
  ON transactions(profile_id, transfer_date) WHERE transfer_date IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_transfer_role
  ON transactions(profile_id, transfer_role) WHERE transfer_role IS NOT NULL;
