-- The body a transaction's key was first sent with, as shared/bodyFingerprint.ts reads it: SHA-256
-- over canonical JSON without the key. A key sent again with the same body is answered with the
-- row it stored (a resend after a lost answer); with another body it is refused with 422 and that
-- row's id (routes/transactions.ts), so a correction made before Save was pressed again is never
-- dropped. Rows stored before this column have none and are answered as before.
ALTER TABLE transactions ADD COLUMN client_key_fingerprint TEXT;
