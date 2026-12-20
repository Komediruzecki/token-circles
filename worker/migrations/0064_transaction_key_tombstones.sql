-- What a deleted transaction's key leaves behind (shared/clientKey.ts): the profile, the key and
-- when the row was deleted. A quick entry waits on its device until Token Circles answers, and goes
-- again with the key it was first sent with (frontend/src/core/entryQueue.ts). When the first send
-- landed and only its answer was lost, the row may be deleted on another device before the resend
-- comes. With no row for the key the resend would store the entry again: a tombstone for the key
-- refuses it with 410 and CLIENT_KEY_DELETED, and the device drops the entry
-- (routes/transactions.ts, core/entrySender.ts).
--
-- transaction_key_tombstones, one row per key a profile deleted
--   profile_id   The profile the row was deleted from.
--   client_key   The deleted row's key. Only rows created with one leave a tombstone: the quick
--                entries and the Transactions form. Imports, recurring and bill payments have none.
--   deleted_at   When the row was deleted, an instant in UTC (ISO 8601). Nothing reads it to decide;
--                it says how old a tombstone is.
--
-- Kept as long as the profile. A waiting entry has no expiry (it waits for as long as its device
-- is offline, and a refused one until the person fixes or drops it), so a tombstone that expired
-- would let an entry older than it come back. A tombstone holds no amount, name or date of the
-- transaction, only a random key: deleting a profile, erasing everything, deleting the account and
-- a restore that replaces the profiles take them all (profileData.ts, backup.ts, the trigger
-- below). Deleting rows keeps them, all of them at once included, and so does clearing a profile's
-- data: an entry that was in the profile before stays out of it.
CREATE TABLE IF NOT EXISTS transaction_key_tombstones (
  profile_id INTEGER NOT NULL,
  client_key TEXT NOT NULL,
  deleted_at TEXT NOT NULL,
  PRIMARY KEY (profile_id, client_key)
);

-- Every path that deletes a row leaves its tombstone: one delete, a selection, all of them, a
-- transfer pair linked into one row, a bill's expense taken back, a profile cleared. Watched by the
-- database rather than written by each route, as migration 0060 watches the bill matcher's inputs,
-- so no write path can forget.
CREATE TRIGGER IF NOT EXISTS transaction_key_tombstones_keep
AFTER DELETE ON transactions
FOR EACH ROW
WHEN OLD.client_key IS NOT NULL
BEGIN
  INSERT OR REPLACE INTO transaction_key_tombstones (profile_id, client_key, deleted_at)
  VALUES (OLD.profile_id, OLD.client_key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;

-- A row stored under a key the profile deleted is refused, whichever path stores it, so a resend
-- racing the route's own check cannot store the entry either. The route answers 410 for it.
CREATE TRIGGER IF NOT EXISTS transaction_key_tombstones_refuse
BEFORE INSERT ON transactions
FOR EACH ROW
WHEN NEW.client_key IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM transaction_key_tombstones
     WHERE profile_id = NEW.profile_id AND client_key = NEW.client_key
  )
BEGIN
  SELECT RAISE(ABORT, 'client_key_deleted');
END;

-- A deleted profile takes its tombstones, whichever path deletes it.
CREATE TRIGGER IF NOT EXISTS transaction_key_tombstones_profile_deleted
AFTER DELETE ON profiles
FOR EACH ROW
BEGIN
  DELETE FROM transaction_key_tombstones WHERE profile_id = OLD.id;
END;
