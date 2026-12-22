-- The words and payees the app remembers when it files imported rows (shared/filing/remembered.ts).
-- They live in category_mappings beside the Auto-categorize dialog's joined texts, which keep
-- working as they did: every row stored before this migration is `joined`.
--
--   match                What the entry matches by: `joined` (the dialog's text, autoCategorize.ts),
--                        `word` (whole words of a row's text) or `payee` (a row's cleaned text).
--   direction            A word's or payee's direction: `expense` or `income`. Null for joined.
--   action               `file`: rows go under category_id. `ask`: a payee's rows stay open, and
--                        category_id is null.
--   stopped_at           When a word's first contradiction stopped it: a row that holds it, whose
--                        category the person chose and is another one. Null while it files.
--   stopped_by           That row's payee, as its rows write it.
--   stopped_category_id  The category the person chose for it. No foreign key, as filed_category_id
--                        has none: deleting the category empties it, merging moves it
--                        (worker/src/profileData.ts).
--
-- Ask me has no category, so category_id has to allow null. SQLite cannot drop a NOT NULL in place,
-- so the table is made again with the same ids, and its indexes with it. Nothing references it.
CREATE TABLE category_mappings_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  pattern TEXT NOT NULL,
  category_id INTEGER,
  confidence REAL NOT NULL DEFAULT 0.9,
  use_count INTEGER DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  match TEXT NOT NULL DEFAULT 'joined' CHECK (match IN ('joined', 'word', 'payee')),
  direction TEXT CHECK (direction IS NULL OR direction IN ('expense', 'income')),
  action TEXT NOT NULL DEFAULT 'file' CHECK (action IN ('file', 'ask')),
  stopped_at TEXT,
  stopped_by TEXT,
  stopped_category_id INTEGER,
  FOREIGN KEY (profile_id) REFERENCES profiles(id),
  FOREIGN KEY (category_id) REFERENCES categories(id),
  CHECK (category_id IS NOT NULL OR (match = 'payee' AND action = 'ask'))
);

-- A row whose profile or category is gone matched nothing (the dialog lists a mapping only with its
-- category) and would fail the new table's foreign keys, so it is not carried over.
INSERT INTO category_mappings_new (id, profile_id, pattern, category_id, confidence, use_count, created_at)
  SELECT id, profile_id, pattern, category_id, confidence, use_count, created_at FROM category_mappings
   WHERE profile_id IN (SELECT id FROM profiles) AND category_id IN (SELECT id FROM categories);

DROP TABLE category_mappings;
ALTER TABLE category_mappings_new RENAME TO category_mappings;

CREATE INDEX IF NOT EXISTS idx_mappings_profile ON category_mappings(profile_id);
CREATE INDEX IF NOT EXISTS idx_mappings_pattern ON category_mappings(pattern);
-- One entry per word or payee and direction: saving it again changes that one.
CREATE UNIQUE INDEX IF NOT EXISTS idx_mappings_remembered
  ON category_mappings(profile_id, match, direction, pattern) WHERE match IN ('word', 'payee');
