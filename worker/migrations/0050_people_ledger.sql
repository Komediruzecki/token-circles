-- L5a: The People Ledger ("Who owes whom" per person).
--
-- Introduces:
--   1. `people` table: per-profile list of people outside (or linked to) the household,
--      keyed case-insensitively per profile by `name_key = lower(trim(name))`.
--   2. `categories.holds_loans` (0 | 1; 1 keeps `exclude_from_totals = 1`).
--   3. `transactions.person_id` (-> people.id) and `transactions.loan_role`
--      ('lent' | 'borrowed' | 'repaid').
--   4. Migration of existing cross-profile household loan legs (`transfer_group_id IS NOT NULL`
--      and `transfer_role IN ('borrowed', 'reimbursement')`) into a dedicated `holds_loans = 1`
--      category per (profile_id, type), leaving ordinary categories (such as a profile's own
--      Reimbursements category that nets expenses) and all their other rows untouched.

CREATE TABLE IF NOT EXISTS people (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  linked_profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (profile_id, name_key)
);
CREATE INDEX IF NOT EXISTS idx_people_profile ON people(profile_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_people_profile_linked ON people(profile_id, linked_profile_id) WHERE linked_profile_id IS NOT NULL;

ALTER TABLE categories ADD COLUMN holds_loans INTEGER NOT NULL DEFAULT 0;

ALTER TABLE transactions ADD COLUMN person_id INTEGER REFERENCES people(id);
ALTER TABLE transactions ADD COLUMN loan_role TEXT CHECK (loan_role IS NULL OR loan_role IN ('lent', 'borrowed', 'repaid'));
CREATE INDEX IF NOT EXISTS idx_transactions_person ON transactions(profile_id, person_id);

-- Step 1: For every profile that has cross-profile borrowed/reimbursement EXPENSE legs
-- and no holds_loans = 1 expense category yet, create one with a non-clashing name.
-- Never matches or modifies existing categories by name.
INSERT INTO categories (name, color, icon, type, parent_id, tax_deductible, exclude_from_totals, holds_loans, profile_id)
SELECT
  CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM categories c WHERE c.profile_id = needed.profile_id AND lower(trim(c.name)) = 'borrowed'
    ) THEN 'Borrowed'
    WHEN NOT EXISTS (
      SELECT 1 FROM categories c WHERE c.profile_id = needed.profile_id AND lower(trim(c.name)) = 'loans'
    ) THEN 'Loans'
    WHEN NOT EXISTS (
      SELECT 1 FROM categories c WHERE c.profile_id = needed.profile_id AND lower(trim(c.name)) = 'loans (household)'
    ) THEN 'Loans (household)'
    ELSE 'Loans (out)'
  END,
  '#f59e0b',
  'arrow-left-right',
  'expense',
  NULL,
  0,
  1,
  1,
  needed.profile_id
FROM (
  SELECT DISTINCT profile_id
  FROM transactions
  WHERE transfer_group_id IS NOT NULL
    AND transfer_role IN ('borrowed', 'reimbursement')
    AND type = 'expense'
) AS needed
WHERE NOT EXISTS (
  SELECT 1 FROM categories c
  WHERE c.profile_id = needed.profile_id AND c.type = 'expense' AND c.holds_loans = 1
);

-- Step 2: Same for INCOME legs (runs after Step 1 so name collision checks see the newly
-- inserted expense loan category in the same profile).
INSERT INTO categories (name, color, icon, type, parent_id, tax_deductible, exclude_from_totals, holds_loans, profile_id)
SELECT
  CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM categories c WHERE c.profile_id = needed.profile_id AND lower(trim(c.name)) = 'borrowed'
    ) THEN 'Borrowed'
    WHEN NOT EXISTS (
      SELECT 1 FROM categories c WHERE c.profile_id = needed.profile_id AND lower(trim(c.name)) = 'loans'
    ) THEN 'Loans'
    WHEN NOT EXISTS (
      SELECT 1 FROM categories c WHERE c.profile_id = needed.profile_id AND lower(trim(c.name)) = 'loans (household)'
    ) THEN 'Loans (household)'
    ELSE 'Loans (in)'
  END,
  '#10b981',
  'refresh-cw',
  'income',
  NULL,
  0,
  1,
  1,
  needed.profile_id
FROM (
  SELECT DISTINCT profile_id
  FROM transactions
  WHERE transfer_group_id IS NOT NULL
    AND transfer_role IN ('borrowed', 'reimbursement')
    AND type = 'income'
) AS needed
WHERE NOT EXISTS (
  SELECT 1 FROM categories c
  WHERE c.profile_id = needed.profile_id AND c.type = 'income' AND c.holds_loans = 1
);

-- Step 3: Move ONLY cross-profile borrowed/reimbursement legs to that profile+type's oldest
-- holds_loans = 1 category. Ordinary rows in Borrowed / Reimbursements stay untouched.
UPDATE transactions
SET category_id = (
  SELECT c.id
  FROM categories c
  WHERE c.profile_id = transactions.profile_id
    AND c.type = transactions.type
    AND c.holds_loans = 1
  ORDER BY c.id ASC
  LIMIT 1
)
WHERE transfer_group_id IS NOT NULL
  AND transfer_role IN ('borrowed', 'reimbursement')
  AND type IN ('expense', 'income')
  AND EXISTS (
    SELECT 1 FROM categories c
    WHERE c.profile_id = transactions.profile_id
      AND c.type = transactions.type
      AND c.holds_loans = 1
  );
