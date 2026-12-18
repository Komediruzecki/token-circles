-- The key the app sends a quick entry with (frontend/src/core/entryQueue.ts). An entry that got
-- no answer waits on the device and is sent again once there is a connection, with the same key;
-- if the first send was saved and only its answer was lost, the route finds the row by its key and
-- answers with it instead of storing the entry twice (routes/transactions.ts).
--
-- One row per key in a profile. A row stored without a key (every other create, an import, a
-- recurring or bill payment) is left out of the index.
ALTER TABLE transactions ADD COLUMN client_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_profile_client_key
  ON transactions (profile_id, client_key)
  WHERE client_key IS NOT NULL;
