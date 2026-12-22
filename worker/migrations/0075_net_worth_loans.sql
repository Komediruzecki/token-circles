-- Net worth counts what is still owed on loans, and what a home or a car is worth
-- (shared/netWorth.ts). A home or a car is an account of type 'property': its balance is its value,
-- and a new value is a balance check (account_anchors) on its day. No new table: both runtimes keep
-- the type, the flags and the link on the rows they already have.
--
-- loans
--   in_net_worth         1: what the loan still owes counts against net worth. 0: left out.
--                        NULL: not answered yet. Every loan saved before this migration is NULL and
--                        does not count until the person answers, so nobody's figure drops
--                        overnight. A loan saved from now on is 1 unless the body sends 0.
--   property_account_id  The property account the loan paid for (a home, a car), in the loan's own
--                        profile; NULL for none. A property can have several loans, a loan one
--                        property. While the property is left out of net worth, its loans are
--                        too. Deleting the account clears it (trigger below).
--
-- accounts
--   in_net_worth         Read for a property account only: 0 leaves the property, and every loan
--                        that names it, out of net worth. 1, the default, counts it. Every other
--                        type counts as it always has.
ALTER TABLE loans ADD COLUMN in_net_worth INTEGER;
ALTER TABLE loans ADD COLUMN property_account_id INTEGER;
ALTER TABLE accounts ADD COLUMN in_net_worth INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_loans_property_account
  ON loans(property_account_id) WHERE property_account_id IS NOT NULL;

-- A deleted account is no loan's property any more.
CREATE TRIGGER IF NOT EXISTS loans_property_when_account_deleted
AFTER DELETE ON accounts
FOR EACH ROW
BEGIN
  UPDATE loans SET property_account_id = NULL WHERE property_account_id = OLD.id;
END;
