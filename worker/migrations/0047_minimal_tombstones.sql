-- What a deleted imported row leaves behind. Deleting one transaction, or a selection, keeps the
-- row's source records, marked deleted, so the next import leaves the row out (migration 0045).
-- Such a record, a tombstone, now keeps only the columns matching and the list of deleted rows
-- read, and clears the rest (shared/transactionSources.ts TOMBSTONE_CLEARED):
--
-- Kept         kind, source_ref, external_id: the external-id pass (an id matches within its
--              connection); raw_fingerprint, occurrence: the raw pass (a hash of the line, never
--              the line); posted_date, raw_description, raw_currency, raw_account, raw_amount: the
--              key pass, the pending-booking pass and the list; state: the pending-booking pass;
--              import_id, row_number: the list, and undoing the import (it removes the batch's
--              sources by import_id); side, status, created_at, updated_at: bookkeeping.
-- Cleared      raw_row (the row as the source gave it), raw_type and raw_category (its Type and
--              Category cells) and raw_counterparty (the other party it named). The matcher reads
--              none of them for a deleted source, and the list shows none of them.
--
-- "Delete all transactions", undoing an import, clearing a profile and deleting a profile remove
-- the sources instead (routes/transactions.ts, routes/import-logs.ts, profileData.ts), so importing
-- again brings the rows back.
DROP TRIGGER IF EXISTS transaction_sources_keep_when_deleted;

CREATE TRIGGER IF NOT EXISTS transaction_sources_keep_when_deleted
AFTER DELETE ON transactions
FOR EACH ROW
BEGIN
  UPDATE transaction_sources
     SET status = 'deleted', transaction_id = NULL, raw_row = NULL, raw_type = '',
         raw_category = '', raw_counterparty = '', updated_at = datetime('now')
   WHERE transaction_id = OLD.id;
END;

-- The tombstones of rows deleted before this migration, cleared the same way. updated_at stays:
-- it says when the row was deleted.
UPDATE transaction_sources
   SET raw_row = NULL, raw_type = '', raw_category = '', raw_counterparty = ''
 WHERE status = 'deleted'
   AND (raw_row IS NOT NULL OR raw_type <> '' OR raw_category <> '' OR raw_counterparty <> '');
