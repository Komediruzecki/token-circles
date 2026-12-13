-- Source records (L1): one row per row an import brought in, kept beside the transaction it became,
-- so the next import recognises the row whatever happened to the transaction since
-- (shared/transactionSources.ts). Duplicate matching used to read the transaction as it is now, so
-- an edited or deleted imported row came back on the next import.
--
-- transaction_id is the transaction the row became. Deleting that transaction keeps the source,
-- with status 'deleted' and transaction_id NULL (the trigger below), so the row stays out of the
-- next import. Undoing an import, clearing a profile and deleting a profile delete the sources
-- instead (routes/import-logs.ts, mcp/tools-import.ts, profileData.ts), so importing again brings
-- the rows back.
--
-- side         'from', 'to' or 'both'. A sheet or ledger row names both accounts; a row of one
--              account's statement records one side: an outflow 'from' it, an inflow 'to' it.
-- kind         'sheet', 'csv', 'v1', 'email', 'mcp', 'bank_api' or 'backfill'.
-- source_ref   The sheet connection, uploaded file name or API token, when known.
-- external_id  The source's own id for the row (a bank's transaction id, a mail's id). It matches
--              only within its own connection: the same kind and source_ref.
-- posted_date, raw_*  The row as it came: the date it was read as, the amount with the sign the
--              row gave it, the currency it was read in, the description, the Means of Payment
--              cell (raw_account), the other party, and the row's cells as JSON (raw_row).
-- raw_fingerprint  A hash of every cell of the row as the source gave it, normalised only for
--              white space and the way a number is written (rawFingerprint). It does not change
--              when the mapping does. NULL on a backfilled source: no row was kept before.
-- occurrence   Which copy of identical lines in its file the row was: 1, 2, 3 in file order,
--              counted before any row was left out. Two equal lines import twice, and the file
--              read again matches each once. NULL where raw_fingerprint is.
-- state        'pending', 'booked' or 'reverted' where the source says; NULL where it does not.
-- status       'active' or 'deleted'.
-- row_number   The row's place among the rows its import was sent, from 1.
--
-- A row matches a source by its external id within the connection, then by raw_fingerprint and
-- occurrence exactly, then by its key. The key leaves a source with the row's own raw_fingerprint
-- to the exact match: a line that finds no stored copy at its occurrence is one more identical
-- line, so a new row. No key is stored: both runtimes compute a row's key from these columns with
-- one function (sourceKey), so the backfill below needs no copy of that normalisation in SQL.
CREATE TABLE IF NOT EXISTS transaction_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  transaction_id INTEGER,
  side TEXT NOT NULL DEFAULT 'both',
  kind TEXT NOT NULL,
  source_ref TEXT,
  external_id TEXT,
  posted_date TEXT NOT NULL DEFAULT '',
  raw_amount REAL NOT NULL DEFAULT 0,
  raw_currency TEXT NOT NULL DEFAULT '',
  raw_description TEXT NOT NULL DEFAULT '',
  raw_account TEXT NOT NULL DEFAULT '',
  raw_counterparty TEXT NOT NULL DEFAULT '',
  raw_row TEXT,
  raw_fingerprint TEXT,
  occurrence INTEGER,
  state TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  import_id TEXT,
  row_number INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

-- One source per external id within a connection. A source_ref of NULL counts as '', so two NULLs
-- are one connection here, as the planner reads them.
CREATE UNIQUE INDEX IF NOT EXISTS idx_transaction_sources_external
  ON transaction_sources(profile_id, kind, IFNULL(source_ref, ''), external_id)
  WHERE external_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_transaction_sources_profile ON transaction_sources(profile_id);
CREATE INDEX IF NOT EXISTS idx_transaction_sources_transaction
  ON transaction_sources(transaction_id);
CREATE INDEX IF NOT EXISTS idx_transaction_sources_profile_import
  ON transaction_sources(profile_id, import_id);

-- Every path that deletes a transaction keeps its sources, marked deleted: a row deleted by hand,
-- in bulk, with every transaction of a profile (Delete all transactions), or as one half of a
-- transfer. An account cannot be deleted while transactions name it, so its rows go one of these
-- ways first.
CREATE TRIGGER IF NOT EXISTS transaction_sources_keep_when_deleted
AFTER DELETE ON transactions
FOR EACH ROW
BEGIN
  UPDATE transaction_sources
     SET status = 'deleted', transaction_id = NULL, updated_at = datetime('now')
   WHERE transaction_id = OLD.id;
END;

-- The backfill: every stored transaction with an import id gets one source of kind 'backfill' from
-- its stored columns, keeping its import id, so an imported row edited or deleted after this
-- migration stays as it is on the next import. Rows typed in the app get none. A transaction whose
-- profile is gone is left out (the foreign key would refuse it), and one that has a source already
-- is too, so the statement can run twice and add nothing the second time.
-- shared/transactionSources.ts backfillSourceOf is the same rule for local-first.
INSERT INTO transaction_sources (
  profile_id, transaction_id, side, kind, source_ref, external_id, posted_date, raw_amount,
  raw_currency, raw_description, raw_account, raw_counterparty, raw_row, state, status, import_id,
  row_number, created_at, updated_at
)
SELECT
  t.profile_id,
  t.id,
  'both',
  'backfill',
  NULL,
  NULL,
  IFNULL(t.date, ''),
  IFNULL(t.amount, 0),
  IFNULL(t.currency, ''),
  IFNULL(t.description, ''),
  IFNULL(t.means_of_payment, ''),
  -- Who was paid for an expense, who paid for an income (sourceCounterparty).
  IIF(
    t.type = 'income',
    IFNULL(NULLIF(TRIM(t.payor), ''), IFNULL(TRIM(t.beneficiary), '')),
    IFNULL(NULLIF(TRIM(t.beneficiary), ''), IFNULL(TRIM(t.payor), ''))
  ),
  NULL,
  NULL,
  'active',
  t.import_id,
  NULL,
  IFNULL(t.created_at, datetime('now')),
  datetime('now')
FROM transactions t
WHERE t.import_id IS NOT NULL
  AND t.import_id <> ''
  AND EXISTS (SELECT 1 FROM profiles p WHERE p.id = t.profile_id)
  AND NOT EXISTS (SELECT 1 FROM transaction_sources s WHERE s.transaction_id = t.id);
