-- Multi-user households, profile visibility, and cross-profile transfers (Plan C).
--
-- Phase 1: households, household_members, household_invites, plus profiles.household_id
--          and profiles.visibility ('private' | 'household_shared' | 'household_summary').
-- Phase 2: transactions.transfer_group_id and transactions.transfer_role
--          ('standard' | 'borrowed' | 'reimbursement') for balanced cross-profile transfers
--          and automatic netting in combined household views.

CREATE TABLE IF NOT EXISTS households (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS household_members (
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (household_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_household_members_user ON household_members(user_id);

CREATE TABLE IF NOT EXISTS household_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  invited_email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  token_hash TEXT NOT NULL UNIQUE,
  invited_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_household_invites_household ON household_invites(household_id);
CREATE INDEX IF NOT EXISTS idx_household_invites_email ON household_invites(invited_email);

ALTER TABLE profiles ADD COLUMN household_id INTEGER REFERENCES households(id);
ALTER TABLE profiles ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private';
CREATE INDEX IF NOT EXISTS idx_profiles_household ON profiles(household_id);

ALTER TABLE transactions ADD COLUMN transfer_group_id TEXT;
ALTER TABLE transactions ADD COLUMN transfer_role TEXT;
CREATE INDEX IF NOT EXISTS idx_transactions_transfer_group ON transactions(transfer_group_id);
