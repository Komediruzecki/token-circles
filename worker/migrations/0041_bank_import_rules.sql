-- Account-synced bank import categorization and transfer rules per profile.
-- Stored as a profile-scoped JSON spec (version 1, mode 'extend' | 'replace') so personal rules
-- layer cleanly on top of built-in defaults across browser UI, /api/v1/import, and MCP tools.
CREATE TABLE IF NOT EXISTS bank_import_rules (
  profile_id INTEGER PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  base_group TEXT NOT NULL DEFAULT 'croatian',
  mode TEXT NOT NULL DEFAULT 'extend',
  notes TEXT NOT NULL DEFAULT '',
  category_rules_json TEXT NOT NULL DEFAULT '[]',
  transfer_rules_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
