-- Linked transfers (L2): a move recorded by both accounts is one transfer row holding both rows'
-- source records, and a pair the matcher is not sure of waits for a person (shared/transferLinks.ts,
-- shared/importPlan.ts step 5).
--
-- transactions.transfer_date  The day the money reached transfer_account_id, when it is not `date`
--              (a top-up the wallet shows a day before the bank books it, a move that lands days
--              later). NULL when the two are the same day.
-- transactions.transfer_reconciled, transfer_reconciled_at  The arriving leg's own cleared state:
--              each leg of one transfer keeps its own date, cleared state and source record.
--              Balance checks (L3) read them; nothing sets them yet.
-- transaction_sources.raw_type, raw_category  The Type and Category cells as the row gave them.
--              Unlinking rebuilds the second row from its source with the rules of the day, and
--              these two say what the row was.
ALTER TABLE transactions ADD COLUMN transfer_date TEXT;
ALTER TABLE transactions ADD COLUMN transfer_reconciled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE transactions ADD COLUMN transfer_reconciled_at TEXT;
ALTER TABLE transaction_sources ADD COLUMN raw_type TEXT NOT NULL DEFAULT '';
ALTER TABLE transaction_sources ADD COLUMN raw_category TEXT NOT NULL DEFAULT '';

-- A pair of rows that may be one move, and what was decided about it.
--
-- kind         'pair' (two rows of one move), 'card_wallet' (a card top-up the bank booked to one
--              wallet and another wallet recorded arriving) or 'waiting' (a single leg waiting for
--              its other half; not written yet).
-- status       'open' (waiting for a person), 'linked' (the pair is one transfer: every link the
--              import or a person makes is recorded, so unlinking knows the second row),
--              'kept_apart' (never proposed again) or 'dismissed' (closed without a decision; it
--              comes back when the proposal changes).
-- first_*      The row that is kept when the pair links: its transaction and its source.
-- second_*     The other row. Once linked, second_transaction_id is the kept transaction too.
--              Deleting a transaction clears its id here and leaves the decision in place.
-- pair_key     The two source ids, the smaller first: "12:40". One record per pair.
-- proposed_*   The transfer linking makes: from, to (NULL for a card top-up nobody picked a
--              wallet for), amount, currency, the day it left, the day it arrived when that
--              differs, and the description.
-- reason       Why the pair waits, in words.
-- detail       JSON: the reasons by code, the days between the rows, the wallets a card top-up
--              could have reached, and for a linked pair the kept row as it was before linking,
--              which unlinking puts back.
CREATE TABLE IF NOT EXISTS transfer_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'pair',
  status TEXT NOT NULL DEFAULT 'open',
  first_transaction_id INTEGER,
  first_source_id INTEGER,
  second_transaction_id INTEGER,
  second_source_id INTEGER,
  pair_key TEXT NOT NULL,
  proposed_from_account_id INTEGER,
  proposed_to_account_id INTEGER,
  proposed_amount REAL NOT NULL DEFAULT 0,
  proposed_currency TEXT NOT NULL DEFAULT '',
  proposed_date TEXT NOT NULL DEFAULT '',
  proposed_transfer_date TEXT,
  proposed_description TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_at TEXT,
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_transfer_reviews_pair
  ON transfer_reviews(profile_id, pair_key);
CREATE INDEX IF NOT EXISTS idx_transfer_reviews_status ON transfer_reviews(profile_id, status);
CREATE INDEX IF NOT EXISTS idx_transfer_reviews_first ON transfer_reviews(first_transaction_id);
CREATE INDEX IF NOT EXISTS idx_transfer_reviews_second ON transfer_reviews(second_transaction_id);

-- A deleted transaction takes the open items that name it with it (there is no pair left to
-- decide) and leaves every decision in place, without its id.
CREATE TRIGGER IF NOT EXISTS transfer_reviews_when_transaction_deleted
AFTER DELETE ON transactions
FOR EACH ROW
BEGIN
  DELETE FROM transfer_reviews
   WHERE status = 'open'
     AND (first_transaction_id = OLD.id OR second_transaction_id = OLD.id);
  UPDATE transfer_reviews SET first_transaction_id = NULL WHERE first_transaction_id = OLD.id;
  UPDATE transfer_reviews SET second_transaction_id = NULL WHERE second_transaction_id = OLD.id;
END;
