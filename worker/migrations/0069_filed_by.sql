-- Who filed a transaction under its category, the app or the person (shared/filedBy.ts). Until now
-- a category a statement's keyword rule guessed read the same as one the person picked, and
-- nothing stored could tell them apart later.
--
--   filed_by           What the app filed the row by: history, keyword, word, payee or accepted.
--   filed_category_id  The category it chose.
--   filed_at           When, as an ISO instant. Every row one import or one press filed has the
--                      same one.
--
-- The row is the app's own filing only while category_id is still filed_category_id. Empty, or
-- once the two differ, its category is the person's. Rows from before this migration have none and
-- so count as the person's, the ones a keyword rule filed included.
--
-- No foreign key on filed_category_id: it records a choice and points at nothing the app reads
-- through. Every path that removes a category or moves it into another keeps it in step
-- (worker/src/profileData.ts).
ALTER TABLE transactions ADD COLUMN filed_by TEXT;
ALTER TABLE transactions ADD COLUMN filed_category_id INTEGER;
ALTER TABLE transactions ADD COLUMN filed_at TEXT;
