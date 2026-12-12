-- Allow marking categories (e.g., Borrowed, Reimbursements, pass-through buckets) as excluded
-- from income/expense totals and charts by default while keeping account balances untouched.
ALTER TABLE categories ADD COLUMN exclude_from_totals INTEGER NOT NULL DEFAULT 0;
