-- "Forgive the rest" (design spec 10.6, open question 2).
--
-- A forgive row is ordinary spending that closes what a person owes you: an expense in an
-- ordinary category, on no account, that names the person here. `person_id` and `loan_role`
-- stay NULL on it, so the rules for rows outside a loan category are unchanged, and the
-- transaction form (which sends `person_id: null` for every such row) cannot clear the link.
-- Deleting the row opens the loan again.
--
-- Additive only: `loan_role` gets no new value, as its CHECK constraint would need a table rebuild.

ALTER TABLE transactions ADD COLUMN forgives_person_id INTEGER REFERENCES people(id);
CREATE INDEX IF NOT EXISTS idx_transactions_forgives_person ON transactions(profile_id, forgives_person_id);
