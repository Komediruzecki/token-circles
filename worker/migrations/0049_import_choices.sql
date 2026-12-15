-- The choices an import of a Google Sheet made, remembered for that sheet (F4,
-- shared/importChoices.ts). Every import of the sheet writes them, saved sheet or not, and the
-- next import of it starts from them: Map columns, a saved sheet's Sync and Fetch & preview, Add a
-- sheet and the daily sync.
--
-- import_choices        One per profile per sheet tab.
--   sheet_id            The spreadsheet's id, from its link (/d/<id>).
--   tab                 The tab's gid, from the link; '0' when the link names none.
--   mapping             JSON: each field's column, by header name; '' for a field left unmapped.
--   category_types      JSON: the type of each value in the category and account columns.
--   picked_types        JSON: the values whose type the person picked by hand.
--   account_types       JSON: the type of each account the import may make, by name.
--   account_balances    JSON: the starting balance of each, by name.
--   account_balance_dates  JSON: the starting date of each, by name.
--   start_date          The tracking start date, YYYY-MM-DD, or '' for none.
--   handling            JSON: the handling the person picked on the preview, nothing else.
--   check_reason        Why the next import of the sheet opens Map columns first: 'deleted' (Delete
--                       all transactions or Clear Profile Data took its rows) or 'removed' (its
--                       saved sheet was removed). NULL once an import has run since. The daily sync
--                       leaves a sheet with one alone (worker/src/import-sync.ts).
--
-- Kept apart from import_sources: removing a saved sheet, Delete all transactions and Clear
-- Profile Data keep them, and mark them to check. Deleting the profile deletes them
-- (worker/src/profileData.ts).
CREATE TABLE IF NOT EXISTS import_choices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  sheet_id TEXT NOT NULL,
  tab TEXT NOT NULL DEFAULT '0',
  mapping TEXT NOT NULL DEFAULT '{}',
  category_types TEXT NOT NULL DEFAULT '{}',
  picked_types TEXT NOT NULL DEFAULT '[]',
  account_types TEXT NOT NULL DEFAULT '{}',
  account_balances TEXT NOT NULL DEFAULT '{}',
  account_balance_dates TEXT NOT NULL DEFAULT '{}',
  start_date TEXT NOT NULL DEFAULT '',
  handling TEXT NOT NULL DEFAULT '{}',
  check_reason TEXT CHECK (check_reason IS NULL OR check_reason IN ('deleted', 'removed')),
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
  UNIQUE (profile_id, sheet_id, tab)
);
CREATE INDEX IF NOT EXISTS idx_import_choices_profile ON import_choices(profile_id);
